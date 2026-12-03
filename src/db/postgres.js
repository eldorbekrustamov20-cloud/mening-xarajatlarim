import pg from 'pg';
import { getLocalDateParts } from '../utils/format.js';

const { Pool } = pg;

function normalizeUser(row) {
  if (!row) return null;
  return {
    ...row,
    id: Number(row.id),
    monthly_budget: Number(row.monthly_budget || 0),
  };
}

function normalizeTx(row) {
  if (!row) return null;
  return {
    ...row,
    id: Number(row.id),
    user_id: Number(row.user_id),
    amount: Number(row.amount),
  };
}

export function createPostgresDatabase(connectionString) {
  const isLocal =
    connectionString.includes('localhost') || connectionString.includes('127.0.0.1');

  const pool = new Pool({
    connectionString,
    max: 5,
    ssl: isLocal ? false : { rejectUnauthorized: false },
  });

  let initialized = false;
  let initPromise = null;

  const ensureInit = async () => {
    if (initialized) return;
    if (!initPromise) {
      initPromise = (async () => {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS users (
            id BIGINT PRIMARY KEY,
            username TEXT,
            first_name TEXT,
            monthly_budget BIGINT NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS transactions (
            id BIGSERIAL PRIMARY KEY,
            user_id BIGINT NOT NULL,
            type TEXT NOT NULL CHECK(type IN ('expense', 'income')),
            amount BIGINT NOT NULL CHECK(amount > 0),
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
            user_id BIGINT NOT NULL,
            keyword TEXT NOT NULL,
            type TEXT NOT NULL CHECK(type IN ('expense', 'income')),
            category TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (user_id, keyword, type)
          );
        `);
        initialized = true;
      })();
    }
    await initPromise;
  };

  return {
    kind: 'postgres',

    async init() {
      await ensureInit();
    },

    async close() {
      await pool.end();
    },

    async upsertUser({ id, username = null, firstName = null }) {
      await ensureInit();
      const now = getLocalDateParts().isoLocal;
      const res = await pool.query(
        `
        INSERT INTO users (id, username, first_name, created_at)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT(id) DO UPDATE SET
          username = COALESCE(EXCLUDED.username, users.username),
          first_name = COALESCE(EXCLUDED.first_name, users.first_name)
        RETURNING *
        `,
        [id, username, firstName, now]
      );
      return normalizeUser(res.rows[0]);
    },

    async getUser(userId) {
      await ensureInit();
      const res = await pool.query('SELECT * FROM users WHERE id = $1', [userId]);
      return normalizeUser(res.rows[0]);
    },

    async setMonthlyBudget(userId, amount) {
      await this.upsertUser({ id: userId });
      const res = await pool.query(
        'UPDATE users SET monthly_budget = $1 WHERE id = $2 RETURNING *',
        [Math.max(0, Math.round(amount)), userId]
      );
      return normalizeUser(res.rows[0]);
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
      const res = await pool.query(
        `
        INSERT INTO transactions (user_id, type, amount, category, description, raw_text, source, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING *
        `,
        [userId, type, Math.round(amount), category, description, rawText, source, ts]
      );
      return normalizeTx(res.rows[0]);
    },

    async getTransactionById(id, userId) {
      await ensureInit();
      const res = await pool.query('SELECT * FROM transactions WHERE id = $1 AND user_id = $2', [
        id,
        userId,
      ]);
      return normalizeTx(res.rows[0]);
    },

    async updateTransactionCategory(id, userId, category) {
      await ensureInit();
      const res = await pool.query(
        'UPDATE transactions SET category = $1 WHERE id = $2 AND user_id = $3 RETURNING *',
        [category, id, userId]
      );
      return normalizeTx(res.rows[0]);
    },

    async updateTransaction(id, userId, { type, amount, category, description }) {
      await ensureInit();
      const res = await pool.query(
        `
        UPDATE transactions
        SET type = $1, amount = $2, category = $3, description = $4
        WHERE id = $5 AND user_id = $6
        RETURNING *
        `,
        [type, Math.round(amount), category, description, id, userId]
      );
      return normalizeTx(res.rows[0]);
    },

    async deleteTransaction(id, userId) {
      await ensureInit();
      const res = await pool.query('DELETE FROM transactions WHERE id = $1 AND user_id = $2', [
        id,
        userId,
      ]);
      return res.rowCount > 0;
    },

    async getRecentTransactions(userId, limit = 10) {
      await ensureInit();
      const res = await pool.query(
        `
        SELECT * FROM transactions
        WHERE user_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT $2
        `,
        [userId, limit]
      );
      return res.rows.map(normalizeTx);
    },

    async getTodayTransactions(userId, dateStr = getLocalDateParts().dateStr) {
      await ensureInit();
      const res = await pool.query(
        `
        SELECT * FROM transactions
        WHERE user_id = $1 AND created_at LIKE $2
        ORDER BY created_at DESC, id DESC
        `,
        [userId, `${dateStr}%`]
      );
      return res.rows.map(normalizeTx);
    },

    async getTransactionsByMonth(userId, yearMonth, { type = null, category = null } = {}) {
      await ensureInit();
      const res = await pool.query(
        `
        SELECT * FROM transactions
        WHERE user_id = $1
          AND substr(created_at, 1, 7) = $2
          AND ($3::text IS NULL OR type = $3)
          AND ($4::text IS NULL OR category = $4)
        ORDER BY created_at DESC, id DESC
        `,
        [userId, yearMonth, type, category]
      );
      return res.rows.map(normalizeTx);
    },

    async getMonthlySummary(userId, yearMonth) {
      await ensureInit();
      const [totalsRes, expCatRes, incCatRes, dailyRes, user] = await Promise.all([
        pool.query(
          `
          SELECT type, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
          FROM transactions
          WHERE user_id = $1 AND substr(created_at, 1, 7) = $2
          GROUP BY type
          `,
          [userId, yearMonth]
        ),
        pool.query(
          `
          SELECT category, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
          FROM transactions
          WHERE user_id = $1 AND substr(created_at, 1, 7) = $2 AND type = 'expense'
          GROUP BY category
          ORDER BY total DESC
          `,
          [userId, yearMonth]
        ),
        pool.query(
          `
          SELECT category, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
          FROM transactions
          WHERE user_id = $1 AND substr(created_at, 1, 7) = $2 AND type = 'income'
          GROUP BY category
          ORDER BY total DESC
          `,
          [userId, yearMonth]
        ),
        pool.query(
          `
          SELECT substr(created_at, 1, 10) AS day, type, COALESCE(SUM(amount), 0) AS total
          FROM transactions
          WHERE user_id = $1 AND substr(created_at, 1, 7) = $2
          GROUP BY day, type
          ORDER BY day ASC
          `,
          [userId, yearMonth]
        ),
        this.getUser(userId),
      ]);

      let totalExpense = 0;
      let expenseCount = 0;
      let totalIncome = 0;
      let incomeCount = 0;

      for (const row of totalsRes.rows) {
        if (row.type === 'expense') {
          totalExpense = Number(row.total);
          expenseCount = Number(row.count);
        } else if (row.type === 'income') {
          totalIncome = Number(row.total);
          incomeCount = Number(row.count);
        }
      }

      return {
        yearMonth,
        totalExpense,
        expenseCount,
        totalIncome,
        incomeCount,
        balance: totalIncome - totalExpense,
        monthlyBudget: user?.monthly_budget || 0,
        expenseCategories: expCatRes.rows.map((r) => ({
          category: r.category,
          total: Number(r.total),
          count: Number(r.count),
        })),
        incomeCategories: incCatRes.rows.map((r) => ({
          category: r.category,
          total: Number(r.total),
          count: Number(r.count),
        })),
        daily: dailyRes.rows.map((r) => ({
          day: r.day,
          type: r.type,
          total: Number(r.total),
        })),
      };
    },

    async upsertCategoryRule(userId, keyword, type, category) {
      await ensureInit();
      const clean = String(keyword || '').trim().toLowerCase();
      if (!clean) return;
      const now = getLocalDateParts().isoLocal;
      await pool.query(
        `
        INSERT INTO category_rules (user_id, keyword, type, category, updated_at)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT(user_id, keyword, type) DO UPDATE SET
          category = EXCLUDED.category,
          updated_at = EXCLUDED.updated_at
        `,
        [userId, clean, type, category, now]
      );
    },

    async getUserCategoryRules(userId, type) {
      await ensureInit();
      const res = await pool.query(
        `
        SELECT keyword, category FROM category_rules
        WHERE user_id = $1 AND type = $2
        ORDER BY length(keyword) DESC
        `,
        [userId, type]
      );
      return res.rows;
    },
  };
}
