import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMessage, parseTransactionLine } from '../src/services/parser.js';

test('parses simple expense formats', () => {
  assert.deepEqual(parseTransactionLine('Tushlik 35000'), {
    type: 'expense',
    amount: 35000,
    description: 'Tushlik',
    rawText: 'Tushlik 35000',
  });

  assert.deepEqual(parseTransactionLine('Taksi 15000'), {
    type: 'expense',
    amount: 15000,
    description: 'Taksi',
    rawText: 'Taksi 15000',
  });
});

test('parses formatted numbers and units (k, ming, mln, so\'m)', () => {
  const a = parseTransactionLine("35 000 so'm tushlik");
  assert.equal(a.amount, 35000);
  assert.equal(a.type, 'expense');
  assert.equal(a.description, 'tushlik');

  const b = parseTransactionLine('Taksi 15k');
  assert.equal(b.amount, 15000);

  const c = parseTransactionLine('Ijara 3.5mln');
  assert.equal(c.amount, 3500000);
  assert.equal(c.description, 'Ijara');

  const d = parseTransactionLine('2 ta non 10000');
  assert.equal(d.amount, 10000);
  assert.equal(d.description, '2 ta non');
});

test('parses income messages', () => {
  const a = parseTransactionLine('+5000000 oylik');
  assert.equal(a.type, 'income');
  assert.equal(a.amount, 5000000);
  assert.equal(a.description, 'oylik');

  const b = parseTransactionLine('Frilans +1200000');
  assert.equal(b.type, 'income');
  assert.equal(b.amount, 1200000);
  assert.equal(b.description, 'Frilans');

  const c = parseTransactionLine('Oylik 4500000');
  assert.equal(c.type, 'income');
  assert.equal(c.amount, 4500000);
});

test('parses multiline messages and ignores commands', () => {
  const items = parseMessage('/start\nTushlik 35000\nTaksi 15000\n+200000 bonus');
  assert.equal(items.length, 3);
  assert.equal(items[0].amount, 35000);
  assert.equal(items[1].amount, 15000);
  assert.equal(items[2].type, 'income');
  assert.equal(items[2].amount, 200000);
});
