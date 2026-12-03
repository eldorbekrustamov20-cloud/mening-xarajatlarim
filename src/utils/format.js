import { config } from '../config.js';

export const UZ_MONTHS = [
  'Yanvar',
  'Fevral',
  'Mart',
  'Aprel',
  'May',
  'Iyun',
  'Iyul',
  'Avgust',
  'Sentabr',
  'Oktabr',
  'Noyabr',
  'Dekabr',
];

export function formatAmount(amount) {
  const n = Math.round(Number(amount) || 0);
  const absFormatted = Math.abs(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${n < 0 ? '-' : ''}${absFormatted} so'm`;
}

export function getLocalDateParts(date = new Date(), timeZone = config.timezone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      parts[part.type] = part.value;
    }
  }
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    yearMonth: `${parts.year}-${parts.month}`,
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    isoLocal: `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}:${parts.second}`,
  };
}

export function formatMonthLabel(yearMonth) {
  const [y, m] = String(yearMonth).split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return yearMonth;
  return `${UZ_MONTHS[m - 1]} ${y}`;
}

export function shiftYearMonth(yearMonth, delta) {
  const [y, m] = yearMonth.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  const ny = d.getUTCFullYear();
  const nm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${ny}-${nm}`;
}

export function buildProgressBar(ratio, length = 10) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const filled = Math.round(clamped * length);
  return '█'.repeat(filled) + '░'.repeat(length - filled);
}

export function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[ʻʼ’‘`´']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function transactionsToCsv(rows) {
  const header = ['ID', 'Sana', 'Turi', 'Toifa', 'Summa (so\'m)', 'Izoh'];
  const escapeCsv = (val) => {
    const s = String(val ?? '');
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [header.map(escapeCsv).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.id,
        r.created_at.replace('T', ' '),
        r.type === 'income' ? 'Daromad' : 'Xarajat',
        r.category,
        r.amount,
        r.description,
      ]
        .map(escapeCsv)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}
