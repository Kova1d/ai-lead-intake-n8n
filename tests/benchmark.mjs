import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const leads = JSON.parse(await readFile(new URL('./leads.json', import.meta.url), 'utf8'));
const url = process.env.BENCHMARK_WEBHOOK || 'http://127.0.0.1:5678/webhook/lead-intake';
const batch = process.env.BENCHMARK_BATCH || 'bench-' + Date.now();
const serviceOnly = process.argv.includes('--service');
let correct = 0;
let autoRouted = 0;
let falseAutoRoutes = 0;
const mistakes = [];

async function post(endpoint, data) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(20_000),
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + data.id + ': ' + await res.text());
  return res.json();
}

async function send(lead) {
  const input = { id: batch + '-' + lead.id, text: lead.text };
  let result;
  if (serviceOnly) {
    const base = 'http://127.0.0.1:8787/';
    const decision = await post(base + 'classify', input);
    result = await post(base + (decision.category === 'review' ? 'review' : 'crm'), decision);
  } else {
    result = await post(url, input);
  }
  assert.equal(result.id, batch + '-' + lead.id);
  return result;
}

for (const lead of leads) {
  const { category, destination } = await send(lead);
  if (destination === 'crm') autoRouted++;
  const expectedDestination = lead.expected === 'review' ? 'review' : 'crm';
  if (category === lead.expected && destination === expectedDestination) correct++;
  else {
    mistakes.push({ id: lead.id, expected: lead.expected, category, destination });
    if (destination === 'crm') falseAutoRoutes++;
  }
}

const first = await send(leads[0]);
assert.deepEqual(await send(leads[0]), first, 'A repeated request should return the original route');
console.log(JSON.stringify({ mode: serviceOnly ? 'http-service' : 'n8n-webhook', total: leads.length, correct, autoRouted, manualReview: leads.length - autoRouted, falseAutoRoutes, mistakes }, null, 2));
assert.ok(correct >= 45, 'Fewer than 45 expected outcomes');
assert.equal(falseAutoRoutes, 0, 'An incorrect result was sent to the CRM');
