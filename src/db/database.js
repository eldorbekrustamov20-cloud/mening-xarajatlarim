import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { getLocalDateParts } from '../utils/format.js';
import { createPostgresDatabase } from './postgres.js';

export function createSqliteDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      username TEXT,
      first_name TEXT,
      monthly_budget INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('expense', 'income')),
      amount INTEGER NOT NULL CHECK(amount > 0),
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      raw_text TEXT,
      source TEXT NOT NULL DEFAULT 'bot',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tx_user_date
      ON transactions(user_id, created_at);

    CREATE INDEX IF NOT EXISTS idx_tx_user_type_cat
      ON transactions(user_id, type, category);

    CREATE TABLE IF NOT EXISTS category_rules (
      user_id INTEGER NOT NULL,
      keyword TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('expense', 'income')),
      category TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, keyword, type)
    );
  `);

  const stmts = {
    upsertUser: db.prepare(`
      INSERT INTO users (id, username, first_name, created_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        username = COALESCE(excluded.username, users.username),
        first_name = COALESCE(excluded.first_name, users.first_name)
    `),
    getUser: db.prepare('SELECT * FROM users WHERE id = ?'),
    setBudget: db.prepare('UPDATE users SET monthly_budget = ? WHERE id = ?'),
    insertTx: db.prepare(`
      INSERT INTO transactions (user_id, type, amount, category, description, raw_text, source, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `),
    getTxById: db.prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?'),
    updateTxCategory: db.prepare(
      'UPDATE transactions SET category = ? WHERE id = ? AND user_id = ?'
    ),
    updateTx: db.prepare(`
      UPDATE transactions
      SET type = ?, amount = ?, category = ?, description = ?
      WHERE id = ? AND user_id = ?
    `),
    deleteTx: db.prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?'),
    recentTx: db.prepare(`
      SELECT * FROM transactions
      WHERE user_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `),
    txByPrefix: db.prepare(`
      SELECT * FROM transactions
      WHERE user_id = ? AND created_at LIKE ?
      ORDER BY created_at DESC, id DESC
    `),
    txByMonthFiltered: db.prepare(`
      SELECT * FROM transactions
      WHERE user_id = ?
        AND substr(created_at, 1, 7) = ?
        AND (? IS NULL OR type = ?)
        AND (? IS NULL OR category = ?)
      ORDER BY created_at DESC, id DESC
    `),
    totalsByMonth: db.prepare(`
      SELECT type, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
      FROM transactions
      WHERE user_id = ? AND substr(created_at, 1, 7) = ?
      GROUP BY type
    `),
    categoryBreakdown: db.prepare(`
      SELECT category, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
      FROM transactions
      WHERE user_id = ? AND substr(created_at, 1, 7) = ? AND type = ?
      GROUP BY category
      ORDER BY total DESC
    `),
    dailyBreakdown: db.prepare(`
      SELECT substr(created_at, 1, 10) AS day, type, COALESCE(SUM(amount), 0) AS total
      FROM transactions
      WHERE user_id = ? AND substr(created_at, 1, 7) = ?
      GROUP BY day, type
      ORDER BY day ASC
    `),
    upsertRule: db.prepare(`
      INSERT INTO category_rules (user_id, keyword, type, category, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, keyword, type) DO UPDATE SET
        category = excluded.category,
        updated_at = excluded.updated_at
    `),
    getRules: db.prepare(`
      SELECT keyword, category FROM category_rules
      WHERE user_id = ? AND type = ?
      ORDER BY length(keyword) DESC
    `),
  };

  return {
    kind: 'sqlite',
    db,

    async init() {},

    async close() {
      db.close();
    },

    async upsertUser({ id, username = null, firstName = null }) {
      const now = getLocalDateParts().isoLocal;
      stmts.upsertUser.run(id, username, firstName, now);
      return stmts.getUser.get(id);
    },

    async getUser(userId) {
      return stmts.getUser.get(userId) || null;
    },

    async setMonthlyBudget(userId, amount) {
      await this.upsertUser({ id: userId });
      stmts.setBudget.run(Math.max(0, Math.round(amount)), userId);
      return this.getUser(userId);
    },

    async addTransaction({
      userId,
      type = 'expense',
      amount,
      category,
      description,
      rawText = null,
      source = 'bot',
      createdAt = null,
    }) {
      await this.upsertUser({ id: userId });
      const ts = createdAt || getLocalDateParts().isoLocal;
      const result = stmts.insertTx.run(
        userId,
        type,
        Math.round(amount),
        category,
        description,
        rawText,
        source,
        ts
      );
      return stmts.getTxById.get(Number(result.lastInsertRowid), userId);
    },

    async getTransactionById(id, userId) {
      return stmts.getTxById.get(id, userId) || null;
    },

    async updateTransactionCategory(id, userId, category) {
      const info = stmts.updateTxCategory.run(category, id, userId);
      if (info.changes === 0) return null;
      return stmts.getTxById.get(id, userId);
    },

    async updateTransaction(id, userId, { type, amount, category, description }) {
      const info = stmts.updateTx.run(type, Math.round(amount), category, description, id, userId);
      if (info.changes === 0) return null;
      return stmts.getTxById.get(id, userId);
    },

    async deleteTransaction(id, userId) {
      const info = stmts.deleteTx.run(id, userId);
      return info.changes > 0;
    },

    async getRecentTransactions(userId, limit = 10) {
      return stmts.recentTx.all(userId, limit);
    },

    async getTodayTransactions(userId, dateStr = getLocalDateParts().dateStr) {
      return stmts.txByPrefix.all(userId, `${dateStr}%`);
    },

    async getTransactionsByMonth(userId, yearMonth, { type = null, category = null } = {}) {
      return stmts.txByMonthFiltered.all(userId, yearMonth, type, type, category, category);
    },

    async getMonthlySummary(userId, yearMonth) {
      const totalsRows = stmts.totalsByMonth.all(userId, yearMonth);
      let totalExpense = 0;
      let expenseCount = 0;
      let totalIncome = 0;
      let incomeCount = 0;

      for (const row of totalsRows) {
        if (row.type === 'expense') {
          totalExpense = row.total;
          expenseCount = row.count;
        } else if (row.type === 'income') {
          totalIncome = row.total;
          incomeCount = row.count;
        }
      }

      const expenseCategories = stmts.categoryBreakdown.all(userId, yearMonth, 'expense');
      const incomeCategories = stmts.categoryBreakdown.all(userId, yearMonth, 'income');
      const daily = stmts.dailyBreakdown.all(userId, yearMonth);
      const user = await this.getUser(userId);

      return {
        yearMonth,
        totalExpense,
        expenseCount,
        totalIncome,
        incomeCount,
        balance: totalIncome - totalExpense,
        monthlyBudget: user?.monthly_budget || 0,
        expenseCategories,
        incomeCategories,
        daily,
      };
    },

    async upsertCategoryRule(userId, keyword, type, category) {
      const clean = String(keyword || '').trim().toLowerCase();
      if (!clean) return;
      const now = getLocalDateParts().isoLocal;
      stmts.upsertRule.run(userId, clean, type, category, now);
    },

    async getUserCategoryRules(userId, type) {
      return stmts.getRules.all(userId, type);
    },
  };
}

export function createDatabase(dbPathOrConfig) {
  if (typeof dbPathOrConfig === 'string') {
    return createSqliteDatabase(dbPathOrConfig);
  }
  if (dbPathOrConfig?.databaseUrl) {
    return createPostgresDatabase(dbPathOrConfig.databaseUrl);
  }
  return createSqliteDatabase(dbPathOrConfig?.dbPath || './data/xarajat.db');
}
