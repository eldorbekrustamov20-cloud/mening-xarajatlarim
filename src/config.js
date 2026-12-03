import 'dotenv/config';
import path from 'node:path';

const isVercel = process.env.VERCEL === '1';
const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '';
const rawWebappUrl = process.env.WEBAPP_URL || (vercelHost ? `https://${vercelHost}` : '');

export const config = {
  isVercel,
  botToken: (process.env.BOT_TOKEN || '').trim(),
  telegramApiRoot: (process.env.TELEGRAM_API_ROOT || '').trim().replace(/\/+$/, ''),
  webappUrl: rawWebappUrl.trim().replace(/\/+$/, ''),
  webhookSecret: (process.env.WEBHOOK_SECRET || '').trim(),
  port: Number(process.env.PORT) || 3000,
  databaseUrl: (process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim(),
  dbPath: path.resolve(process.env.DB_PATH || './data/xarajat.db'),
  timezone: process.env.TZ || 'Asia/Tashkent',
  allowLocalDemo: isVercel
    ? process.env.ALLOW_LOCAL_DEMO === 'true'
    : process.env.ALLOW_LOCAL_DEMO !== 'false',
  demoUserId: Number(process.env.DEMO_USER_ID) || 999999999,
  ai: {
    provider: (process.env.AI_PROVIDER || 'gemini').toLowerCase(),
    apiKey: (process.env.AI_API_KEY || '').trim(),
    model: (process.env.AI_MODEL || 'gemini-2.5-flash').trim(),
  },
};
