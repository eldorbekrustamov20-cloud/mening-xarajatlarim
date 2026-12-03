import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createDatabase } from '../src/db/database.js';
import { verifyTelegramInitData } from '../src/server/telegramAuth.js';
import { createWebApp } from '../src/server/index.js';

function signTelegramInitData(userObj, botToken) {
  const authDate = Math.floor(Date.now() / 1000);
  const params = new URLSearchParams({
    auth_date: String(authDate),
    user: JSON.stringify(userObj),
  });
  const pairs = [];
  for (const [k, v] of params.entries()) {
    pairs.push([k, v]);
  }
  pairs.sort(([a], [b]) => a.localeCompare(b));
  const checkStr = pairs.map(([k, v]) => `${k}=${v}`).join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(checkStr).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

test('verifies valid Telegram initData and rejects tampered data', () => {
  const token = '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11';
  const initData = signTelegramInitData({ id: 777, first_name: 'Sardor', username: 'sardor' }, token);

  const verified = verifyTelegramInitData(initData, token);
  assert.equal(verified.id, 777);
  assert.equal(verified.firstName, 'Sardor');

  const tampered = initData.replace('Sardor', 'Hacker');
  assert.equal(verifyTelegramInitData(tampered, token), null);
});

test('Mini App REST API end-to-end flow', async () => {
  const db = createDatabase(':memory:');
  const token = '123456:TEST_TOKEN';
  const config = {
    botToken: token,
    allowLocalDemo: false,
    demoUserId: 999,
    timezone: 'Asia/Tashkent',
    ai: { apiKey: '' },
  };
  const app = createWebApp({ config, db });
  const server = app.listen(0);

  try {
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const initData = signTelegramInitData({ id: 555, first_name: 'Madina' }, token);
    const headers = {
      'Content-Type': 'application/json',
      'X-Telegram-Init-Data': initData,
    };

    // Unauthorized without initData when allowLocalDemo=false
    const unauth = await fetch(`${baseUrl}/api/meta`);
    assert.equal(unauth.status, 401);

    // Create smart-text transactions
    const createRes = await fetch(`${baseUrl}/api/transactions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ rawText: 'Tushlik 35000\nTaksi 15000\n+5000000 oylik' }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.items.length, 3);
    assert.equal(created.items[0].category, 'Ovqat');
    assert.equal(created.items[1].category, 'Transport');
    assert.equal(created.items[2].type, 'income');
    assert.equal(created.items[2].category, 'Oylik');

    // Summary reflects totals
    const summaryRes = await fetch(`${baseUrl}/api/summary`, { headers });
    assert.equal(summaryRes.status, 200);
    const summary = await summaryRes.json();
    assert.equal(summary.totalExpense, 50000);
    assert.equal(summary.totalIncome, 5000000);
    assert.equal(summary.balance, 4950000);

    // Budget update
    const budgetRes = await fetch(`${baseUrl}/api/budget`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ monthlyBudget: 2000000 }),
    });
    assert.equal(budgetRes.status, 200);
    const budgetData = await budgetRes.json();
    assert.equal(budgetData.monthlyBudget, 2000000);

    // Patch transaction category
    const txId = created.items[0].id;
    const patchRes = await fetch(`${baseUrl}/api/transactions/${txId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ category: 'Kiyim' }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.item.category, 'Kiyim');

    // Delete transaction
    const delRes = await fetch(`${baseUrl}/api/transactions/${txId}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(delRes.status, 200);

    // CSV export
    const csvRes = await fetch(`${baseUrl}/api/export`, { headers });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.match(csvText, /Taksi/);
    assert.match(csvText, /oylik/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.close();
  }
});
