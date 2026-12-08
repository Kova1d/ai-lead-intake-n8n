import { createServer } from 'node:http';
import { mkdirSync, readFileSync, existsSync, renameSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { categories, classifyLocal, classifyWithModel } from './classifier.mjs';

const env = process.env;
const storage = resolve(env.DATA_DIR || 'data');
mkdirSync(storage, { recursive: true });
const pending = new Map();

function reply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readRequest(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 16_384) return null;
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { return null; }
}

function validLead(input) {
  return input && typeof input.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(input.id)
    && typeof input.text === 'string' && input.text.trim().length > 0 && input.text.length <= 4000;
}

async function writeLead(input, destination) {
  const path = join(storage, input.id + '.json');
  if (existsSync(path)) {
    const existing = JSON.parse(readFileSync(path, 'utf8'));
    return existing.text === input.text ? existing.result : null;
  }
  if (destination === 'crm' && env.CRM_BASE_URL) {
    const crm = new URL(env.CRM_BASE_URL.replace(/\/$/, '') + '/leads/' + encodeURIComponent(input.id));
    const response = await fetch(crm, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...(env.CRM_TOKEN && { Authorization: 'Bearer ' + env.CRM_TOKEN }) },
      body: JSON.stringify({ id: input.id, text: input.text, category: input.category }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('CRM unavailable');
  }
  const result = { id: input.id, category: input.category, destination, reason: input.reason };
  const temporary = join(storage, randomUUID() + '.tmp');
  writeFileSync(temporary, JSON.stringify({ text: input.text, result }, null, 2), { mode: 0o600 });
  renameSync(temporary, path);
  return result;
}

async function writeOnce(input, destination) {
  const previous = pending.get(input.id) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(() => writeLead(input, destination));
  pending.set(input.id, current);
  try { return await current; }
  finally { if (pending.get(input.id) === current) pending.delete(input.id); }
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/health') return reply(res, 200, { ok: true });
    if (req.method !== 'POST' || !['/classify', '/crm', '/review'].includes(req.url)) {
      return reply(res, 404, { error: 'not_found' });
    }
    const input = await readRequest(req);
    if (!validLead(input)) return reply(res, 400, { error: 'invalid_lead' });
    if (req.url === '/classify') {
      const decision = env.LLM_API_KEY && env.LLM_MODEL
        ? await classifyWithModel(input.text, { key: env.LLM_API_KEY, model: env.LLM_MODEL, url: env.LLM_CHAT_URL || 'https://api.openai.com/v1/chat/completions' })
        : classifyLocal(input.text);
      return reply(res, 200, { id: input.id, text: input.text, ...decision });
    }
    const destination = req.url.slice(1);
    if (destination === 'crm' ? !categories.includes(input.category) : input.category !== 'review') {
      return reply(res, 422, { error: 'invalid_destination' });
    }
    const result = await writeOnce(input, destination);
    return result ? reply(res, 200, result) : reply(res, 409, { error: 'id_already_used' });
  } catch {
    reply(res, 502, { error: 'delivery_or_storage_failed' });
  }
});

server.listen(Number(env.LEAD_SERVICE_PORT || 8787), '127.0.0.1', () => console.log('Lead service is listening on loopback'));
