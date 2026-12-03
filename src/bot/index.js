import { Bot, InlineKeyboard, InputFile, Keyboard } from 'grammy';
import { getCategoriesForType, getCategoryMeta } from '../constants/categories.js';
import { categorizeTransaction, extractRuleKeyword } from '../services/categorizer.js';
import { parseMessage } from '../services/parser.js';
import {
  escapeHtml,
  formatAmount,
  getLocalDateParts,
  transactionsToCsv,
} from '../utils/format.js';
import { buildMonthlyReportText, buildReportKeyboard, buildTodayReportText } from './reports.js';

function isHttpsUrl(url) {
  return typeof url === 'string' && url.startsWith('https://');
}

function buildMainMenuKeyboard(webappUrl) {
  const kb = new Keyboard()
    .text('📊 Oylik hisobot')
    .text('📅 Bugun')
    .row()
    .text("🧾 So'nggi amallar")
    .text('📥 Excel (CSV)');

  if (isHttpsUrl(webappUrl)) {
    kb.row().webApp('📱 Mini ilovani ochish', webappUrl);
  } else {
    kb.row().text('📱 Mini ilova');
  }

  return kb.resized();
}

function buildTxActionsKeyboard(txId) {
  return new InlineKeyboard()
    .text("✏️ Toifani o'zgartirish", `edit_cat:${txId}`)
    .text("🗑 O'chirish", `del_tx:${txId}`);
}

function buildCategoryPickerKeyboard(txId, type) {
  const categories = getCategoriesForType(type);
  const kb = new InlineKeyboard();
  categories.forEach((cat, idx) => {
    kb.text(`${cat.emoji} ${cat.id}`, `set_cat:${txId}:${cat.id}`);
    if (idx % 2 === 1) kb.row();
  });
  if (categories.length % 2 === 1) kb.row();
  kb.text('⬅️ Orqaga', `back_tx:${txId}`);
  return kb;
}

function formatSingleTxConfirmation(tx, budgetNote = '') {
  const meta = getCategoryMeta(tx.category, tx.type);
  const label = tx.type === 'income' ? '💵 Daromad saqlandi' : '💸 Xarajat saqlandi';
  const sign = tx.type === 'income' ? '+' : '-';

  let text =
    `${label}\n\n` +
    `${meta.emoji} <b>Toifa:</b> ${escapeHtml(tx.category)}\n` +
    `💰 <b>Summa:</b> ${sign}${formatAmount(tx.amount)}\n` +
    `📝 <b>Izoh:</b> ${escapeHtml(tx.description)}`;

  if (budgetNote) {
    text += `\n\n${budgetNote}`;
  }
  return text;
}

export function createBot({ config, db }) {
  const botOptions = config.telegramApiRoot
    ? { client: { apiRoot: config.telegramApiRoot } }
    : undefined;
  const bot = new Bot(config.botToken, botOptions);

  const ensureUser = async (ctx) => {
    if (!ctx.from) return null;
    return db.upsertUser({
      id: ctx.from.id,
      username: ctx.from.username || null,
      firstName: ctx.from.first_name || null,
    });
  };

  const sendMonthlyReport = async (ctx, yearMonth = getLocalDateParts().yearMonth) => {
    const summary = await db.getMonthlySummary(ctx.from.id, yearMonth);
    const text = buildMonthlyReportText(summary);
    const kb = buildReportKeyboard(yearMonth, config.webappUrl);
    await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
  };

  const sendTodayReport = async (ctx) => {
    const { dateStr } = getLocalDateParts();
    const rows = await db.getTodayTransactions(ctx.from.id, dateStr);
    await ctx.reply(buildTodayReportText(rows, dateStr), { parse_mode: 'HTML' });
  };

  const sendRecentHistory = async (ctx) => {
    const rows = await db.getRecentTransactions(ctx.from.id, 8);
    if (rows.length === 0) {
      await ctx.reply("🧾 Hali amallar yo'q. Masalan: <code>Tushlik 35000</code> deb yozing.", {
        parse_mode: 'HTML',
      });
      return;
    }

    await ctx.reply("🧾 <b>So'nggi 8 ta amal:</b>", { parse_mode: 'HTML' });
    for (const tx of rows) {
      const meta = getCategoryMeta(tx.category, tx.type);
      const sign = tx.type === 'income' ? '+' : '-';
      const datePretty = tx.created_at.slice(0, 16).replace('T', ' ');
      const line = `${meta.emoji} <b>${escapeHtml(tx.description)}</b> — ${sign}${formatAmount(tx.amount)}\n📂 ${escapeHtml(tx.category)} · 🕒 ${datePretty}`;
      await ctx.reply(line, {
        parse_mode: 'HTML',
        reply_markup: buildTxActionsKeyboard(tx.id),
      });
    }
  };

  const sendCsvExport = async (ctx) => {
    const { yearMonth } = getLocalDateParts();
    const rows = await db.getTransactionsByMonth(ctx.from.id, yearMonth);
    if (rows.length === 0) {
      await ctx.reply(`📥 ${yearMonth} oyi uchun eksport qilinadigan ma'lumot topilmadi.`);
      return;
    }
    const csv = transactionsToCsv(rows);
    const buffer = Buffer.from(csv, 'utf-8');
    await ctx.replyWithDocument(new InputFile(buffer, `xarajatlar-${yearMonth}.csv`), {
      caption: `📥 ${yearMonth} oyi uchun barcha amallar (${rows.length} ta)`,
    });
  };

  const sendMiniAppInfo = async (ctx) => {
    if (isHttpsUrl(config.webappUrl)) {
      const kb = new InlineKeyboard().webApp('📱 Mini ilovani ochish', config.webappUrl);
      await ctx.reply('📱 Shaxsiy moliya Mini ilovasini ochish uchun quyidagi tugmani bosing:', {
        reply_markup: kb,
      });
      return;
    }

    await ctx.reply(
      `📱 <b>Mini ilova tayyor!</b>\n\n` +
        `Hozir server mahalliy kompyuterda ishlayapti: <code>http://localhost:${config.port}</code>\n` +
        `Telegram ichida Mini ilova tugma orqali ochilishi uchun HTTPS manzil kerak (masalan, <code>ngrok</code> yoki <code>cloudflared</code> orqali tunnel ochib, <code>.env</code> faylidagi <code>WEBAPP_URL</code> ga yozing).`,
      { parse_mode: 'HTML' }
    );
  };

  bot.command('start', async (ctx) => {
    await ensureUser(ctx);
    const name = escapeHtml(ctx.from?.first_name || "Do'st");
    const kb = buildMainMenuKeyboard(config.webappUrl);

    await ctx.reply(
      `Assalomu alaykum, <b>${name}</b>! 👋\n\n` +
        `Men shaxsiy moliya va xarajatlarni hisoblovchi botman.\n\n` +
        `<b>Qanday ishlaydi?</b> Shunchaki oddiy xabar yozing:\n` +
        `• <code>Tushlik 35000</code>\n` +
        `• <code>Taksi 15000</code>\n` +
        `• <code>+5000000 oylik</code>\n` +
        `• Bir nechta qatorda ham yozish mumkin!\n\n` +
        `Men xarajatlarni avtomatik toifalarga (Ovqat, Transport, Kiyim...) ajrataman va oylik hisobot chiqaraman.\n\n` +
        `<b>Buyruqlar:</b>\n` +
        `/hisobot — Oylik hisobot\n` +
        `/bugun — Bugungi amallar\n` +
        `/tarix — So'nggi amallar\n` +
        `/byudjet 3000000 — Oylik limit o'rnatish\n` +
        `/eksport — Excel (CSV) yuklab olish`,
      { parse_mode: 'HTML', reply_markup: kb }
    );
  });

  bot.command(['yordam', 'help'], async (ctx) => {
    await ctx.reply(
      `📖 <b>Qo'llanma</b>\n\n` +
        `<b>1. Xarajat qo'shish:</b>\n` +
        `• <code>Tushlik 35000</code>\n` +
        `• <code>Kofe 18k</code> yoki <code>Taksi 15 ming</code>\n` +
        `• <code>Ijara 3.5mln</code>\n\n` +
        `<b>2. Daromad qo'shish:</b>\n` +
        `• <code>+5000000 oylik</code>\n` +
        `• <code>Frilans +1200000</code>\n\n` +
        `<b>3. Avtomatik o'rganish:</b>\n` +
        `Agar toifa noto'g'ri aniqlansa, xabar ostidagi <b>"✏️ Toifani o'zgartirish"</b> tugmasini bosing — keyingi safar bot buni eslab qoladi!\n\n` +
        `<b>4. Oylik byudjet:</b>\n` +
        `<code>/byudjet 3000000</code> — oylik limit o'rnatadi (0 yozsangiz o'chadi).`,
      { parse_mode: 'HTML' }
    );
  });

  bot.command(['hisobot', 'report'], async (ctx) => {
    await ensureUser(ctx);
    await sendMonthlyReport(ctx);
  });

  bot.command(['bugun', 'today'], async (ctx) => {
    await ensureUser(ctx);
    await sendTodayReport(ctx);
  });

  bot.command(['tarix', 'history'], async (ctx) => {
    await ensureUser(ctx);
    await sendRecentHistory(ctx);
  });

  bot.command(['eksport', 'export'], async (ctx) => {
    await ensureUser(ctx);
    await sendCsvExport(ctx);
  });

  bot.command(['ilova', 'app'], async (ctx) => {
    await ensureUser(ctx);
    await sendMiniAppInfo(ctx);
  });

  bot.command(['byudjet', 'budget'], async (ctx) => {
    await ensureUser(ctx);
    const arg = (ctx.match || '').replace(/[\s,_]/g, '').trim();
    if (!arg || !/^\d+$/.test(arg)) {
      const user = await db.getUser(ctx.from.id);
      const current = user?.monthly_budget || 0;
      await ctx.reply(
        `🎯 Hozirgi oylik byudjet: <b>${current > 0 ? formatAmount(current) : "o'rnatilmagan"}</b>\n\n` +
          `O'rnatish uchun: <code>/byudjet 3000000</code>\nO'chirish uchun: <code>/byudjet 0</code>`,
        { parse_mode: 'HTML' }
      );
      return;
    }

    const amount = Number(arg);
    await db.setMonthlyBudget(ctx.from.id, amount);
    if (amount === 0) {
      await ctx.reply("🎯 Oylik byudjet limiti o'chirildi.");
    } else {
      await ctx.reply(`🎯 Oylik byudjet limiti <b>${formatAmount(amount)}</b> etib belgilandi!`, {
        parse_mode: 'HTML',
      });
    }
  });

  // Reply keyboard buttons
  bot.hears('📊 Oylik hisobot', async (ctx) => {
    await ensureUser(ctx);
    await sendMonthlyReport(ctx);
  });
  bot.hears('📅 Bugun', async (ctx) => {
    await ensureUser(ctx);
    await sendTodayReport(ctx);
  });
  bot.hears("🧾 So'nggi amallar", async (ctx) => {
    await ensureUser(ctx);
    await sendRecentHistory(ctx);
  });
  bot.hears('📥 Excel (CSV)', async (ctx) => {
    await ensureUser(ctx);
    await sendCsvExport(ctx);
  });
  bot.hears('📱 Mini ilova', async (ctx) => {
    await ensureUser(ctx);
    await sendMiniAppInfo(ctx);
  });

  // Callback queries
  bot.on('callback_query:data', async (ctx) => {
    const data = ctx.callbackQuery.data;
    const userId = ctx.from.id;

    if (data.startsWith('report:')) {
      const yearMonth = data.slice('report:'.length);
      const summary = await db.getMonthlySummary(userId, yearMonth);
      await ctx.editMessageText(buildMonthlyReportText(summary), {
        parse_mode: 'HTML',
        reply_markup: buildReportKeyboard(yearMonth, config.webappUrl),
      });
      await ctx.answerCallbackQuery();
      return;
    }

    if (data.startsWith('edit_cat:')) {
      const txId = Number(data.slice('edit_cat:'.length));
      const tx = await db.getTransactionById(txId, userId);
      if (!tx) {
        await ctx.answerCallbackQuery({ text: 'Amal topilmadi', show_alert: true });
        return;
      }
      await ctx.editMessageReplyMarkup({
        reply_markup: buildCategoryPickerKeyboard(tx.id, tx.type),
      });
      await ctx.answerCallbackQuery();
      return;
    }

    if (data.startsWith('back_tx:')) {
      const txId = Number(data.slice('back_tx:'.length));
      const tx = await db.getTransactionById(txId, userId);
      if (!tx) {
        await ctx.answerCallbackQuery({ text: 'Amal topilmadi', show_alert: true });
        return;
      }
      await ctx.editMessageText(formatSingleTxConfirmation(tx), {
        parse_mode: 'HTML',
        reply_markup: buildTxActionsKeyboard(tx.id),
      });
      await ctx.answerCallbackQuery();
      return;
    }

    if (data.startsWith('set_cat:')) {
      const parts = data.split(':');
      const txId = Number(parts[1]);
      const newCategory = parts.slice(2).join(':');
      const tx = await db.updateTransactionCategory(txId, userId, newCategory);
      if (!tx) {
        await ctx.answerCallbackQuery({ text: 'Amal topilmadi', show_alert: true });
        return;
      }

      const ruleKeyword = extractRuleKeyword(tx.description);
      if (ruleKeyword) {
        await db.upsertCategoryRule(userId, ruleKeyword, tx.type, newCategory);
      }

      await ctx.editMessageText(
        formatSingleTxConfirmation(tx, '✅ <i>Toifa yangilandi va kelajak uchun eslab qolindi.</i>'),
        {
          parse_mode: 'HTML',
          reply_markup: buildTxActionsKeyboard(tx.id),
        }
      );
      await ctx.answerCallbackQuery({ text: `Toifa: ${newCategory}` });
      return;
    }

    if (data.startsWith('del_tx:')) {
      const txId = Number(data.slice('del_tx:'.length));
      const tx = await db.getTransactionById(txId, userId);
      if (!tx) {
        await ctx.answerCallbackQuery({ text: "Allaqachon o'chirilgan", show_alert: true });
        return;
      }
      await db.deleteTransaction(txId, userId);
      await ctx.editMessageText(
        `🗑 <b>O'chirildi:</b> ${escapeHtml(tx.description)} (${formatAmount(tx.amount)})`,
        { parse_mode: 'HTML' }
      );
      await ctx.answerCallbackQuery({ text: "O'chirildi" });
      return;
    }

    await ctx.answerCallbackQuery();
  });

  // Natural text message -> parse & categorize expenses/incomes
  bot.on('message:text', async (ctx) => {
    await ensureUser(ctx);
    const items = parseMessage(ctx.message.text);

    if (items.length === 0) {
      await ctx.reply(
        `🤔 Summani tushuna olmadim.\n\n` +
          `Iltimos, shunday ko'rinishda yozing:\n` +
          `• <code>Tushlik 35000</code>\n` +
          `• <code>Taksi 15000</code>\n` +
          `• <code>+5000000 oylik</code>`,
        { parse_mode: 'HTML' }
      );
      return;
    }

    const saved = [];
    for (const item of items) {
      const { category } = await categorizeTransaction({
        db,
        userId: ctx.from.id,
        description: item.description,
        type: item.type,
        aiConfig: config.ai,
      });

      const tx = await db.addTransaction({
        userId: ctx.from.id,
        type: item.type,
        amount: item.amount,
        category,
        description: item.description,
        rawText: item.rawText,
        source: 'bot',
      });
      saved.push(tx);
    }

    // Check monthly budget threshold if any expense was added
    let budgetNote = '';
    if (saved.some((t) => t.type === 'expense')) {
      const { yearMonth } = getLocalDateParts();
      const summary = await db.getMonthlySummary(ctx.from.id, yearMonth);
      if (summary.monthlyBudget > 0) {
        const pct = Math.round((summary.totalExpense / summary.monthlyBudget) * 100);
        if (pct >= 100) {
          budgetNote = `🚨 <b>Diqqat!</b> Oylik byudjetdan oshdingiz (${pct}%: ${formatAmount(summary.totalExpense)} / ${formatAmount(summary.monthlyBudget)})`;
        } else if (pct >= 80) {
          budgetNote = `⚠️ Oylik byudjetning <b>${pct}%</b> qismi sarflandi (${formatAmount(summary.totalExpense)} / ${formatAmount(summary.monthlyBudget)})`;
        }
      }
    }

    if (saved.length === 1) {
      const tx = saved[0];
      await ctx.reply(formatSingleTxConfirmation(tx, budgetNote), {
        parse_mode: 'HTML',
        reply_markup: buildTxActionsKeyboard(tx.id),
      });
      return;
    }

    // Multiple transactions in one message
    const lines = [`✅ <b>${saved.length} ta amal saqlandi:</b>`, ''];
    let expSum = 0;
    let incSum = 0;
    const kb = new InlineKeyboard();

    for (const tx of saved) {
      const meta = getCategoryMeta(tx.category, tx.type);
      const sign = tx.type === 'income' ? '+' : '-';
      if (tx.type === 'income') incSum += tx.amount;
      else expSum += tx.amount;
      lines.push(
        `${meta.emoji} <b>${escapeHtml(tx.description)}</b> — ${sign}${formatAmount(tx.amount)} <i>(${escapeHtml(tx.category)})</i>`
      );
      if (saved.length <= 5) {
        kb.text(`✏️ ${tx.description.slice(0, 14)}`, `edit_cat:${tx.id}`)
          .text('🗑', `del_tx:${tx.id}`)
          .row();
      }
    }

    lines.push('');
    if (expSum > 0) lines.push(`💸 Jami xarajat: <b>-${formatAmount(expSum)}</b>`);
    if (incSum > 0) lines.push(`💵 Jami daromad: <b>+${formatAmount(incSum)}</b>`);
    if (budgetNote) lines.push('', budgetNote);

    await ctx.reply(lines.join('\n'), {
      parse_mode: 'HTML',
      reply_markup: saved.length <= 5 ? kb : undefined,
    });
  });

  bot.catch((err) => {
    console.error('Bot xatoligi:', err.error || err);
  });

  return bot;
}

export async function configureBotMenu(bot, webappUrl) {
  try {
    await bot.api.setMyCommands([
      { command: 'start', description: 'Botni boshlash va menyu' },
      { command: 'hisobot', description: 'Oylik hisobot' },
      { command: 'bugun', description: 'Bugungi xarajatlar' },
      { command: 'tarix', description: "So'nggi amallar" },
      { command: 'byudjet', description: "Oylik byudjet o'rnatish" },
      { command: 'eksport', description: 'Excel (CSV) yuklab olish' },
      { command: 'ilova', description: 'Mini ilovani ochish' },
      { command: 'yordam', description: "Qo'llanma" },
    ]);

    if (isHttpsUrl(webappUrl)) {
      await bot.api.setChatMenuButton({
        menu_button: {
          type: 'web_app',
          text: 'Moliya',
          web_app: { url: webappUrl },
        },
      });
    }
  } catch (err) {
    console.warn('Bot menyusini sozlashda ogohlantirish:', err.message);
  }
}
