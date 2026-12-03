import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  getCategoriesForType,
  getCategoryMeta,
} from '../constants/categories.js';
import { categorizeTransaction, extractRuleKeyword } from '../services/categorizer.js';
import { parseMessage } from '../services/parser.js';
import { getLocalDateParts, transactionsToCsv } from '../utils/format.js';
import { verifyTelegramInitData } from './telegramAuth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../../public');

const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

export function createWebApp({ config, db, registerExtraRoutes = null }) {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      await db.init();
      res.json({ ok: true, db: db.kind || 'sqlite' });
    })
  );

  if (typeof registerExtraRoutes === 'function') {
    registerExtraRoutes(app, asyncHandler);
  }

  // Auth middleware for all Mini App /api routes
  app.use(
    '/api',
    asyncHandler(async (req, res, next) => {
      await db.init();
      const initData = req.get('X-Telegram-Init-Data') || req.query.initData || '';

      if (initData) {
        const tgUser = verifyTelegramInitData(initData, config.botToken);
        if (!tgUser) {
          return res.status(401).json({ error: 'Telegram autentifikatsiyasi tasdiqlanmadi' });
        }
        await db.upsertUser({
          id: tgUser.id,
          username: tgUser.username,
          firstName: tgUser.firstName,
        });
        req.user = { ...tgUser, isDemo: false };
        return next();
      }

      if (config.allowLocalDemo) {
        await db.upsertUser({
          id: config.demoUserId,
          username: 'demo',
          firstName: 'Mahalliy Demo',
        });
        req.user = {
          id: config.demoUserId,
          username: 'demo',
          firstName: 'Mahalliy Demo',
          isDemo: true,
        };
        return next();
      }

      return res.status(401).json({ error: 'Telegram orqali kiring' });
    })
  );

  app.get(
    '/api/meta',
    asyncHandler(async (req, res) => {
      const { yearMonth, dateStr } = getLocalDateParts();
      const userRow = await db.getUser(req.user.id);
      res.json({
        user: {
          id: req.user.id,
          firstName: req.user.firstName,
          username: req.user.username,
          monthlyBudget: userRow?.monthly_budget || 0,
          isDemo: req.user.isDemo,
        },
        currentMonth: yearMonth,
        today: dateStr,
        categories: {
          expense: EXPENSE_CATEGORIES.map(({ id, emoji, color }) => ({ id, emoji, color })),
          income: INCOME_CATEGORIES.map(({ id, emoji, color }) => ({ id, emoji, color })),
        },
      });
    })
  );

  app.get(
    '/api/summary',
    asyncHandler(async (req, res) => {
      const month = /^\d{4}-\d{2}$/.test(req.query.month || '')
        ? req.query.month
        : getLocalDateParts().yearMonth;

      const summary = await db.getMonthlySummary(req.user.id, month);
      summary.expenseCategories = summary.expenseCategories.map((row) => ({
        ...row,
        ...getCategoryMeta(row.category, 'expense'),
      }));
      summary.incomeCategories = summary.incomeCategories.map((row) => ({
        ...row,
        ...getCategoryMeta(row.category, 'income'),
      }));

      res.json(summary);
    })
  );

  app.get(
    '/api/transactions',
    asyncHandler(async (req, res) => {
      const month = /^\d{4}-\d{2}$/.test(req.query.month || '')
        ? req.query.month
        : getLocalDateParts().yearMonth;
      const type =
        req.query.type === 'expense' || req.query.type === 'income' ? req.query.type : null;
      const category = req.query.category ? String(req.query.category) : null;

      const rows = await db.getTransactionsByMonth(req.user.id, month, { type, category });
      const enriched = rows.map((tx) => {
        const meta = getCategoryMeta(tx.category, tx.type);
        return { ...tx, emoji: meta.emoji, color: meta.color };
      });

      res.json({ month, items: enriched });
    })
  );

  app.post(
    '/api/transactions',
    asyncHandler(async (req, res) => {
      const { rawText, type, amount, category, description } = req.body || {};

      if (typeof rawText === 'string' && rawText.trim()) {
        const parsedItems = parseMessage(rawText);
        if (parsedItems.length === 0) {
          return res.status(400).json({
            error: 'Matndan summa topilmadi. Masalan: "Tushlik 35000" deb yozing.',
          });
        }

        const created = [];
        for (const item of parsedItems) {
          const resCat = await categorizeTransaction({
            db,
            userId: req.user.id,
            description: item.description,
            type: item.type,
            aiConfig: config.ai,
          });
          const tx = await db.addTransaction({
            userId: req.user.id,
            type: item.type,
            amount: item.amount,
            category: resCat.category,
            description: item.description,
            rawText: item.rawText,
            source: 'miniapp',
          });
          const meta = getCategoryMeta(tx.category, tx.type);
          created.push({ ...tx, emoji: meta.emoji, color: meta.color });
        }
        return res.status(201).json({ items: created });
      }

      const cleanType = type === 'income' ? 'income' : 'expense';
      const numAmount = Math.round(Number(amount));
      if (!Number.isFinite(numAmount) || numAmount <= 0) {
        return res.status(400).json({ error: "Summa 0 dan katta bo'lishi kerak" });
      }

      const cleanDesc =
        String(description || '').trim() || (cleanType === 'income' ? 'Daromad' : 'Xarajat');
      const validCategories = getCategoriesForType(cleanType).map((c) => c.id);
      let cleanCategory = category && validCategories.includes(category) ? category : null;

      if (!cleanCategory) {
        const resCat = await categorizeTransaction({
          db,
          userId: req.user.id,
          description: cleanDesc,
          type: cleanType,
          aiConfig: config.ai,
        });
        cleanCategory = resCat.category;
      }

      const tx = await db.addTransaction({
        userId: req.user.id,
        type: cleanType,
        amount: numAmount,
        category: cleanCategory,
        description: cleanDesc,
        source: 'miniapp',
      });
      const meta = getCategoryMeta(tx.category, tx.type);
      return res.status(201).json({ items: [{ ...tx, emoji: meta.emoji, color: meta.color }] });
    })
  );

  app.patch(
    '/api/transactions/:id',
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const existing = await db.getTransactionById(id, req.user.id);
      if (!existing) {
        return res.status(404).json({ error: 'Amal topilmadi' });
      }

      const nextType =
        req.body.type === 'income' || req.body.type === 'expense' ? req.body.type : existing.type;
      const nextAmount =
        req.body.amount !== undefined ? Math.round(Number(req.body.amount)) : existing.amount;
      if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
        return res.status(400).json({ error: "Noto'g'ri summa" });
      }

      const validCategories = getCategoriesForType(nextType).map((c) => c.id);
      const nextCategory =
        req.body.category && validCategories.includes(req.body.category)
          ? req.body.category
          : validCategories.includes(existing.category)
            ? existing.category
            : validCategories[validCategories.length - 1];

      const nextDesc =
        req.body.description !== undefined && String(req.body.description).trim()
          ? String(req.body.description).trim()
          : existing.description;

      const updated = await db.updateTransaction(id, req.user.id, {
        type: nextType,
        amount: nextAmount,
        category: nextCategory,
        description: nextDesc,
      });

      if (req.body.category && req.body.category !== existing.category) {
        const kw = extractRuleKeyword(nextDesc);
        if (kw) await db.upsertCategoryRule(req.user.id, kw, nextType, nextCategory);
      }

      const meta = getCategoryMeta(updated.category, updated.type);
      res.json({ item: { ...updated, emoji: meta.emoji, color: meta.color } });
    })
  );

  app.delete(
    '/api/transactions/:id',
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const deleted = await db.deleteTransaction(id, req.user.id);
      if (!deleted) {
        return res.status(404).json({ error: 'Amal topilmadi' });
      }
      res.json({ ok: true });
    })
  );

  app.put(
    '/api/budget',
    asyncHandler(async (req, res) => {
      const amount = Math.max(0, Math.round(Number(req.body?.monthlyBudget) || 0));
      const user = await db.setMonthlyBudget(req.user.id, amount);
      res.json({ monthlyBudget: user.monthly_budget });
    })
  );

  app.get(
    '/api/export',
    asyncHandler(async (req, res) => {
      const month = /^\d{4}-\d{2}$/.test(req.query.month || '')
        ? req.query.month
        : getLocalDateParts().yearMonth;
      const rows = await db.getTransactionsByMonth(req.user.id, month);
      const csv = transactionsToCsv(rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="xarajatlar-${month}.csv"`);
      res.send(csv);
    })
  );

  if (!config.isVercel) {
    app.use(express.static(PUBLIC_DIR));

    app.get('*', (_req, res) => {
      res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
    });
  } else {
    app.use('/api', (_req, res) => {
      res.status(404).json({ error: 'API endpoint topilmadi' });
    });
  }

  app.use((err, _req, res, _next) => {
    console.error('API xatoligi:', err);
    res.status(500).json({ error: 'Ichki server xatoligi' });
  });

  return app;
}
