import { InlineKeyboard } from 'grammy';
import { getCategoryMeta } from '../constants/categories.js';
import {
  buildProgressBar,
  escapeHtml,
  formatAmount,
  formatMonthLabel,
  shiftYearMonth,
} from '../utils/format.js';

export function buildMonthlyReportText(summary) {
  const title = `📊 <b>${escapeHtml(formatMonthLabel(summary.yearMonth))} hisoboti</b>`;
  const lines = [title, ''];

  lines.push(`💵 <b>Daromad:</b> +${formatAmount(summary.totalIncome)} (${summary.incomeCount} ta)`);
  lines.push(`💸 <b>Xarajat:</b> -${formatAmount(summary.totalExpense)} (${summary.expenseCount} ta)`);

  const balancePrefix = summary.balance >= 0 ? '+' : '';
  lines.push(`💰 <b>Qoldiq:</b> ${balancePrefix}${formatAmount(summary.balance)}`);

  if (summary.monthlyBudget > 0) {
    const ratio = summary.totalExpense / summary.monthlyBudget;
    const pct = Math.round(ratio * 100);
    const warn = pct >= 100 ? '🚨 Limit oshdi!' : pct >= 80 ? '⚠️ Limitga yaqin' : '✅ Meʼyorda';
    lines.push(
      `🎯 <b>Oylik byudjet:</b> ${formatAmount(summary.monthlyBudget)} (${pct}% — ${warn})`
    );
    lines.push(`<code>${buildProgressBar(ratio, 14)}</code>`);
  }

  if (summary.expenseCategories.length > 0) {
    lines.push('');
    lines.push('<b>Xarajatlar toifalar bo‘yicha:</b>');
    for (const row of summary.expenseCategories) {
      const meta = getCategoryMeta(row.category, 'expense');
      const ratio = summary.totalExpense > 0 ? row.total / summary.totalExpense : 0;
      const pct = Math.round(ratio * 100);
      lines.push(
        `${meta.emoji} <b>${escapeHtml(row.category)}</b> — ${formatAmount(row.total)} (${pct}%)`
      );
      lines.push(`<code>${buildProgressBar(ratio, 10)}</code>`);
    }
  } else {
    lines.push('');
    lines.push('<i>Bu oyda hali xarajatlar kiritilmagan.</i>');
  }

  if (summary.incomeCategories.length > 0) {
    lines.push('');
    lines.push('<b>Daromad manbalari:</b>');
    for (const row of summary.incomeCategories) {
      const meta = getCategoryMeta(row.category, 'income');
      const pct =
        summary.totalIncome > 0 ? Math.round((row.total / summary.totalIncome) * 100) : 0;
      lines.push(
        `${meta.emoji} <b>${escapeHtml(row.category)}</b> — +${formatAmount(row.total)} (${pct}%)`
      );
    }
  }

  return lines.join('\n');
}

export function buildReportKeyboard(yearMonth, webappUrl) {
  const prevMonth = shiftYearMonth(yearMonth, -1);
  const nextMonth = shiftYearMonth(yearMonth, 1);

  const kb = new InlineKeyboard()
    .text('◀️ Oldingi oy', `report:${prevMonth}`)
    .text('Keyingi oy ▶️', `report:${nextMonth}`);

  if (webappUrl && webappUrl.startsWith('https://')) {
    kb.row().webApp('📱 Mini ilovada ko‘rish', webappUrl);
  }
  return kb;
}

export function buildTodayReportText(rows, dateStr) {
  if (rows.length === 0) {
    return `📅 <b>Bugun (${dateStr})</b>\n\nHali hech qanday xarajat yoki daromad kiritilmagan.\n\n<i>Masalan: "Tushlik 35000" deb yozing.</i>`;
  }

  let expenseSum = 0;
  let incomeSum = 0;
  const lines = [`📅 <b>Bugungi amallar (${dateStr})</b>`, ''];

  for (const tx of rows) {
    const meta = getCategoryMeta(tx.category, tx.type);
    const sign = tx.type === 'income' ? '+' : '-';
    const time = tx.created_at.slice(11, 16);
    if (tx.type === 'income') incomeSum += tx.amount;
    else expenseSum += tx.amount;

    lines.push(
      `${meta.emoji} <b>${escapeHtml(tx.description)}</b> — ${sign}${formatAmount(tx.amount)} <i>(${escapeHtml(tx.category)}, ${time})</i>`
    );
  }

  lines.push('');
  if (incomeSum > 0) lines.push(`💵 Bugungi daromad: <b>+${formatAmount(incomeSum)}</b>`);
  lines.push(`💸 Bugungi xarajat: <b>-${formatAmount(expenseSum)}</b>`);
  return lines.join('\n');
}
