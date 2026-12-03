import { webhookCallback } from 'grammy';
import { config } from '../src/config.js';
import { createDatabase } from '../src/db/database.js';
import { configureBotMenu, createBot } from '../src/bot/index.js';
import { createWebApp } from '../src/server/index.js';

const needsPostgresError = config.isVercel && !config.databaseUrl;

const db = needsPostgresError
  ? null
  : createDatabase({ databaseUrl: config.databaseUrl, dbPath: config.dbPath });

const hasBotToken =
  Boolean(config.botToken) &&
  config.botToken !== 'your_telegram_bot_token_here' &&
  config.botToken.includes(':');

const bot = !needsPostgresError && hasBotToken ? createBot({ config, db }) : null;
const webhookHandler = bot
  ? webhookCallback(bot, 'express', {
      secretToken: config.webhookSecret || undefined,
      timeoutMilliseconds: 10000,
    })
  : null;

const app = needsPostgresError
  ? (await import('express')).default().use((_req, res) => {
      res.status(500).json({
        error:
          'Vercel muhitida DATABASE_URL (yoki POSTGRES_URL) topilmadi. Vercel Storage -> Neon Postgres ulab, qayta deploy qiling.',
      });
    })
  : createWebApp({
      config,
      db,
      registerExtraRoutes: (expressApp, asyncHandler) => {
        // Telegram Webhook endpoint
        expressApp.post(
          '/api/webhook',
          asyncHandler(async (req, res, next) => {
            if (!webhookHandler) {
              return res.status(503).json({ error: 'BOT_TOKEN sozlanmagan' });
            }
            await db.init();
            return webhookHandler(req, res, next);
          })
        );

        // One-click webhook & Mini App menu setup endpoint after deploying to Vercel
        expressApp.all(
          '/api/setup',
          asyncHandler(async (req, res) => {
            if (!bot) {
              return res.status(503).json({ error: 'BOT_TOKEN sozlanmagan' });
            }
            if (config.webhookSecret) {
              const provided = req.query.secret || req.get('X-Setup-Secret') || '';
              if (provided !== config.webhookSecret) {
                return res.status(401).json({ error: "Noto'g'ri secret" });
              }
            }

            await db.init();

            const host = req.get('x-forwarded-host') || req.get('host');
            const proto = req.get('x-forwarded-proto') || 'https';
            const baseUrl = config.webappUrl || `${proto}://${host}`;
            const webhookUrl = `${baseUrl}/api/webhook`;

            await bot.api.setWebhook(webhookUrl, {
              secret_token: config.webhookSecret || undefined,
              drop_pending_updates: false,
            });
            await configureBotMenu(bot, baseUrl);

            res.json({
              ok: true,
              webhookUrl,
              webappUrl: baseUrl,
              message: 'Telegram webhook va Mini App menyusi muvaffaqiyatli ulandi!',
            });
          })
        );
      },
    });

export default app;
