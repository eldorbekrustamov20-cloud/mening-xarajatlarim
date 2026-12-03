import { normalizeText } from '../utils/format.js';

const INCOME_HINT_WORDS = [
  'daromad',
  'kirim',
  'tushum',
  'oylik',
  'maosh',
  'ish haqi',
  'avans',
  'stipendiya',
  'keshbek',
  'cashback',
  'mukofot',
  'premiya',
  'zarplata',
  'salary',
  'даромад',
  'кирим',
  'ойлик',
  'маош',
];

const EXPENSE_OVERRIDE_WORDS = ['chipta', 'bilet', 'tolov', "to'lov", 'berdim', 'oldim emas', 'xarajat'];

const AMOUNT_REGEX =
  /([+-]\s*)?(\d{1,3}(?:[ \u00A0_.,]\d{3})+|\d+(?:[.,]\d+)?)(?:\s*(ming|mln|million|k|m)(?![a-zA-Zа-яА-ЯўқғҳЎҚҒҲ]))?(?:\s*(?:so['ʻʼ’‘`]?m|som|sum|uzs|сўм)(?![a-zA-Zа-яА-ЯўқғҳЎҚҒҲ]))?/gi;

function parseNumericToken(sign, rawNum, unit) {
  let numStr = rawNum.replace(/[\s\u00A0_]/g, '');

  // If formatted like 35,000 or 35.000 (thousand separator) without unit, strip separator.
  if (/^\d{1,3}([.,]\d{3})+$/.test(numStr)) {
    numStr = numStr.replace(/[.,]/g, '');
  } else {
    numStr = numStr.replace(',', '.');
  }

  const base = Number(numStr);
  if (!Number.isFinite(base) || base <= 0) return null;

  let multiplier = 1;
  const u = (unit || '').toLowerCase();
  if (u === 'k' || u === 'ming') multiplier = 1_000;
  else if (u === 'm' || u === 'mln' || u === 'million') multiplier = 1_000_000;

  const value = Math.round(base * multiplier);
  if (!Number.isFinite(value) || value <= 0) return null;

  return {
    sign: sign || null,
    value,
    hasUnit: Boolean(unit),
  };
}

function detectType(sign, normalizedDesc) {
  if (sign === '+') return 'income';
  if (sign === '-') return 'expense';

  const hasExpenseOverride = EXPENSE_OVERRIDE_WORDS.some((w) => normalizedDesc.includes(w));
  if (hasExpenseOverride) return 'expense';

  const words = normalizedDesc.split(/\s+/);
  const hasIncomeHint = INCOME_HINT_WORDS.some((w) => {
    if (w.includes(' ')) return normalizedDesc.includes(w);
    return words.includes(w);
  });

  return hasIncomeHint ? 'income' : 'expense';
}

export function parseTransactionLine(line) {
  const rawText = String(line || '').trim();
  if (!rawText || rawText.startsWith('/')) return null;

  const matches = [];
  let match;
  AMOUNT_REGEX.lastIndex = 0;

  while ((match = AMOUNT_REGEX.exec(rawText)) !== null) {
    const [fullMatch, rawSign, rawNum, unit] = match;
    const sign = rawSign ? rawSign.trim() : null;
    // Ignore numbers glued inside words like "ps5" or "24/7"
    const start = match.index;
    const end = start + fullMatch.length;
    const prevChar = start > 0 ? rawText[start - 1] : ' ';
    const nextChar = end < rawText.length ? rawText[end] : ' ';
    if (/[a-zA-Zа-яА-ЯўқғҳЎҚҒҲ]/.test(prevChar) && !sign) continue;
    if (/[a-zA-Zа-яА-ЯўқғҳЎҚҒҲ]/.test(nextChar)) continue;

    const parsed = parseNumericToken(sign, rawNum, unit);
    if (!parsed) continue;

    const hasCurrency = /so['ʻʼ’‘`]?m|som|sum|uzs|сўм/i.test(fullMatch);
    const isAtEdge = start === 0 || end === rawText.length;

    matches.push({
      ...parsed,
      start,
      end,
      hasCurrency,
      isAtEdge,
    });
  }

  if (matches.length === 0) return null;

  // Choose best candidate: explicit sign/unit/currency > edge position > largest value
  matches.sort((a, b) => {
    const scoreA =
      (a.sign ? 4 : 0) + (a.hasCurrency ? 3 : 0) + (a.hasUnit ? 2 : 0) + (a.isAtEdge ? 1 : 0);
    const scoreB =
      (b.sign ? 4 : 0) + (b.hasCurrency ? 3 : 0) + (b.hasUnit ? 2 : 0) + (b.isAtEdge ? 1 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return b.value - a.value;
  });

  const chosen = matches[0];
  let description = (rawText.slice(0, chosen.start) + ' ' + rawText.slice(chosen.end))
    .replace(/^[\s\-–—:,;]+|[\s\-–—:,;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading generic prefix like "kirim:" or "daromad:" if there's more text after it
  const prefixMatch = description.match(/^(kirim|daromad|xarajat)\s*[:\-]?\s+(.+)$/i);
  let forcedType = null;
  if (prefixMatch) {
    const kw = prefixMatch[1].toLowerCase();
    forcedType = kw === 'xarajat' ? 'expense' : 'income';
    description = prefixMatch[2].trim();
  }

  const normalizedDesc = normalizeText(description || rawText);
  const type = forcedType || detectType(chosen.sign, normalizedDesc);

  if (!description) {
    description = type === 'income' ? 'Daromad' : 'Xarajat';
  }

  return {
    type,
    amount: chosen.value,
    description,
    rawText,
  };
}

export function parseMessage(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items = [];
  for (const line of lines) {
    const parsed = parseTransactionLine(line);
    if (parsed) items.push(parsed);
  }
  return items;
}
