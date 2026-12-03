import { config } from './config.js';
import { createDatabase } from './db/database.js';
import { configureBotMenu, createBot } from './bot/index.js';
import { createWebApp } from './server/index.js';

async function main() {
  const db = createDatabase({ databaseUrl: config.databaseUrl, dbPath: config.dbPath });
  await db.init();
  const app = createWebApp({ config, db });

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`🌐 Mini App server ishga tushdi: http://0.0.0.0:${config.port}`);
    if (config.webappUrl) {
      console.log(`🔗 Mini App tashqi URL: ${config.webappUrl}`);
    }
  });

  let bot = null;
  const hasRealToken =
    config.botToken &&
    config.botToken !== 'your_telegram_bot_token_here' &&
    config.botToken.includes(':');

  if (hasRealToken) {
    bot = createBot({ config, db });
    await bot.api.deleteWebhook({ drop_pending_updates: false }).catch(() => {});
    await configureBotMenu(bot, config.webappUrl);
    bot.start({
      onStart: (botInfo) => {
        console.log(`🤖 Telegram bot ishga tushdi: @${botInfo.username}`);
      },
    }).catch((err) => {
      console.error(
        '❌ Telegram API (api.telegram.org) ga ulanib bo‘lmadi:',
        err?.message || err
      );
      console.error(
        '💡 Maslahat: Kompyuteringizda api.telegram.org bloklangan/sekin bo‘lsa VPN yoqing yoki loyihani Vercel’ga chiqaring.'
      );
    });
  } else {
    console.warn(
      '⚠️ BOT_TOKEN topilmadi yoki namuna qiymatda turibdi. Faqat Mini App web server ishlayapti.\n' +
        '   Botni ishga tushirish uchun .env fayliga haqiqiy BOT_TOKEN yozing.'
    );
  }

  const shutdown = async (signal) => {
    console.log(`\n${signal} qabul qilindi, to'xtatilmoqda...`);
    if (bot) {
      try {
        await bot.stop();
      } catch {
        // Ignore network errors while stopping polling
      }
    }
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Ilovani ishga tushirishda xatolik:', err);
  process.exit(1);
});
