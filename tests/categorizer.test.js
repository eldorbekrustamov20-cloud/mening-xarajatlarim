import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from '../src/db/database.js';
import { categorizeTransaction, extractRuleKeyword } from '../src/services/categorizer.js';

test('categorizes common Uzbek expenses and incomes by keywords', async () => {
  const db = createDatabase(':memory:');
  try {
    const r1 = await categorizeTransaction({ db, userId: 1, description: 'Tushlik', type: 'expense' });
    assert.equal(r1.category, 'Ovqat');

    const r2 = await categorizeTransaction({ db, userId: 1, description: 'Yandex taksi', type: 'expense' });
    assert.equal(r2.category, 'Transport');

    const r3 = await categorizeTransaction({ db, userId: 1, description: 'Yangi krossovka', type: 'expense' });
    assert.equal(r3.category, 'Kiyim');

    const r4 = await categorizeTransaction({ db, userId: 1, description: 'oylik maosh', type: 'income' });
    assert.equal(r4.category, 'Oylik');

    const r5 = await categorizeTransaction({ db, userId: 1, description: 'Nomalum narsa', type: 'expense' });
    assert.equal(r5.category, 'Boshqa');
  } finally {
    await db.close();
  }
});

test('learns and applies user custom category rules', async () => {
  const db = createDatabase(':memory:');
  try {
    await db.upsertUser({ id: 42, firstName: 'Ali' });
    const kw = extractRuleKeyword('Anvar aka');
    await db.upsertCategoryRule(42, kw, 'expense', 'Transport');

    const res = await categorizeTransaction({
      db,
      userId: 42,
      description: 'Anvar aka',
      type: 'expense',
    });
    assert.equal(res.category, 'Transport');
    assert.equal(res.method, 'user_rule');
  } finally {
    await db.close();
  }
});
