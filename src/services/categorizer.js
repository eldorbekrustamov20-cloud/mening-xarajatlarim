import { getCategoriesForType } from '../constants/categories.js';
import { normalizeText } from '../utils/format.js';

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKeyword(normalizedText, keyword) {
  const normKey = normalizeText(keyword);
  if (!normKey) return false;
  if (normalizedText === normKey) return true;

  const words = normalizedText.split(/\s+/);
  if (!normKey.includes(' ')) {
    if (words.includes(normKey)) return true;
    // Allow prefix match for Uzbek suffixes like "tushlikka", "taksiga", "kafeda"
    if (normKey.length >= 3 && words.some((w) => w.startsWith(normKey))) return true;
    return false;
  }

  const regex = new RegExp(`(^|\\s)${escapeRegex(normKey)}(\\s|$)`, 'i');
  return regex.test(normalizedText) || normalizedText.includes(normKey);
}

export function extractRuleKeyword(description) {
  const norm = normalizeText(description);
  if (!norm) return '';
  // Use first meaningful token (or full short description up to 2 words)
  const words = norm.split(/\s+/).filter((w) => w.length > 1);
  if (words.length === 0) return norm;
  if (words.length <= 2) return words.join(' ');
  return words[0];
}

async function classifyWithAI({ description, type, aiConfig }) {
  if (!aiConfig?.apiKey) return null;

  const categories = getCategoriesForType(type).map((c) => c.id);
  const prompt = `Quyidagi ${type === 'income' ? 'daromad' : 'xarajat'} izohini berilgan toifalardan faqat bittasiga ajrat.
Toifalar: ${categories.join(', ')}
Izoh: "${description}"
Faqat bitta toifa nomini yoz (boshqa matn yozma).`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  try {
    let rawAnswer = '';
    if (aiConfig.provider === 'openai') {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aiConfig.apiKey}`,
        },
        body: JSON.stringify({
          model: aiConfig.model || 'gpt-4o-mini',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0,
          max_tokens: 20,
        }),
        signal: controller.signal,
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      rawAnswer = data?.choices?.[0]?.message?.content || '';
    } else {
      const model = aiConfig.model || 'gemini-2.5-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(aiConfig.apiKey)}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 20 },
        }),
        signal: controller.signal,
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      rawAnswer = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    }

    const cleaned = normalizeText(rawAnswer);
    const matched = categories.find((c) => normalizeText(c) === cleaned || cleaned.includes(normalizeText(c)));
    return matched || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function categorizeTransaction({ db, userId, description, type = 'expense', aiConfig = null }) {
  const normDesc = normalizeText(description);
  const categories = getCategoriesForType(type);
  const defaultCategory = type === 'income' ? 'Boshqa daromad' : 'Boshqa';

  // 1. Check user's learned custom rules first
  if (db && userId) {
    const userRules = await db.getUserCategoryRules(userId, type);
    for (const rule of userRules) {
      if (matchesKeyword(normDesc, rule.keyword)) {
        const valid = categories.some((c) => c.id === rule.category);
        if (valid) {
          return { category: rule.category, method: 'user_rule' };
        }
      }
    }
  }

  // 2. Check built-in keyword dictionary (longest keyword priority)
  const candidates = [];
  for (const cat of categories) {
    for (const kw of cat.keywords) {
      candidates.push({ category: cat.id, keyword: kw, len: kw.length });
    }
  }
  candidates.sort((a, b) => b.len - a.len);

  for (const item of candidates) {
    if (matchesKeyword(normDesc, item.keyword)) {
      return { category: item.category, method: 'keyword' };
    }
  }

  // 3. Optional AI fallback if API key is configured
  if (aiConfig?.apiKey) {
    const aiCategory = await classifyWithAI({ description, type, aiConfig });
    if (aiCategory) {
      return { category: aiCategory, method: 'ai' };
    }
  }

  return { category: defaultCategory, method: 'default' };
}
