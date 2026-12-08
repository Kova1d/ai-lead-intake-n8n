import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { classifyLocal, classifyWithModel } from '../src/classifier.mjs';
import { training } from '../src/training.mjs';

test('local classifier meets the baseline on separate fixtures', async () => {
  const leads = JSON.parse(await readFile(new URL('./leads.json', import.meta.url), 'utf8'));
  assert.equal(leads.length, 50);
  const examples = new Set(Object.values(training).flat());
  assert.ok(leads.every(lead => !examples.has(lead.text)));
  const predicted = leads.map(lead => classifyLocal(lead.text).category);
  assert.ok(predicted.filter((category, i) => category === leads[i].expected).length >= 45);
  assert.ok(predicted.every((category, i) => category === 'review' || category === leads[i].expected));
});

test('model adapter accepts a valid category and routes invalid output to review', async t => {
  let answer = 'sales';
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ category: answer }) } }] }));
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const config = { url: 'http://127.0.0.1:' + server.address().port, key: 'test-key', model: 'test-model' };
  assert.equal((await classifyWithModel('Запрос цены', config)).category, 'sales');
  answer = 'unknown';
  assert.equal((await classifyWithModel('Запрос', config)).category, 'review');
});
