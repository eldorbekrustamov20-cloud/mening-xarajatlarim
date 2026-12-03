const UZ_MONTHS = [
  'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
  'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr',
];

const tg = window.Telegram?.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
  if (tg.colorScheme === 'light') {
    document.body.classList.add('theme-light');
  }
} else if (window.matchMedia?.('(prefers-color-scheme: light)').matches) {
  document.body.classList.add('theme-light');
}

const state = {
  month: '',
  today: '',
  meta: null,
  summary: null,
  transactions: [],
  filterType: 'all',
  filterCategory: null,
  search: '',
  editingTx: null,
  modalType: 'expense',
  modalCategory: '',
};

const els = {
  userLabel: document.getElementById('userLabel'),
  monthLabel: document.getElementById('monthLabel'),
  prevMonthBtn: document.getElementById('prevMonthBtn'),
  nextMonthBtn: document.getElementById('nextMonthBtn'),
  balanceValue: document.getElementById('balanceValue'),
  incomeValue: document.getElementById('incomeValue'),
  expenseValue: document.getElementById('expenseValue'),
  budgetText: document.getElementById('budgetText'),
  budgetTrack: document.getElementById('budgetTrack'),
  budgetFill: document.getElementById('budgetFill'),
  editBudgetBtn: document.getElementById('editBudgetBtn'),
  exportBtn: document.getElementById('exportBtn'),
  quickAddForm: document.getElementById('quickAddForm'),
  quickInput: document.getElementById('quickInput'),
  openManualBtn: document.getElementById('openManualBtn'),
  txCountBadge: document.getElementById('txCountBadge'),
  expenseCountLabel: document.getElementById('expenseCountLabel'),
  donutSvgWrap: document.getElementById('donutSvgWrap'),
  categoryBreakdownList: document.getElementById('categoryBreakdownList'),
  dailyChartWrap: document.getElementById('dailyChartWrap'),
  searchInput: document.getElementById('searchInput'),
  transactionsList: document.getElementById('transactionsList'),
  activeCategoryFilter: document.getElementById('activeCategoryFilter'),
  activeCatName: document.getElementById('activeCatName'),
  clearCatFilterBtn: document.getElementById('clearCatFilterBtn'),
  txModal: document.getElementById('txModal'),
  txModalTitle: document.getElementById('txModalTitle'),
  closeTxModal: document.getElementById('closeTxModal'),
  txForm: document.getElementById('txForm'),
  txAmount: document.getElementById('txAmount'),
  txDescription: document.getElementById('txDescription'),
  txCategoryGrid: document.getElementById('txCategoryGrid'),
  deleteTxBtn: document.getElementById('deleteTxBtn'),
  budgetModal: document.getElementById('budgetModal'),
  closeBudgetModal: document.getElementById('closeBudgetModal'),
  budgetForm: document.getElementById('budgetForm'),
  budgetInput: document.getElementById('budgetInput'),
  toast: document.getElementById('toast'),
};

function formatAmount(n) {
  const num = Math.round(Number(n) || 0);
  const abs = Math.abs(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${num < 0 ? '-' : ''}${abs} so'm`;
}

function formatMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${UZ_MONTHS[m - 1] || ym} ${y}`;
}

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2600);
}

async function api(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (tg?.initData) {
    headers['X-Telegram-Init-Data'] = tg.initData;
  }
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Server xatoligi');
  }
  return data;
}

function renderHero() {
  const s = state.summary;
  if (!s) return;

  els.monthLabel.textContent = formatMonth(state.month);
  const balSign = s.balance > 0 ? '+' : '';
  els.balanceValue.textContent = `${balSign}${formatAmount(s.balance)}`;
  els.incomeValue.textContent = `+${formatAmount(s.totalIncome)}`;
  els.expenseValue.textContent = `-${formatAmount(s.totalExpense)}`;
  els.expenseCountLabel.textContent = `${s.expenseCount} ta`;

  if (s.monthlyBudget > 0) {
    const pct = Math.round((s.totalExpense / s.monthlyBudget) * 100);
    els.budgetText.textContent = `🎯 Byudjet: ${formatAmount(s.totalExpense)} / ${formatAmount(s.monthlyBudget)} (${pct}%)`;
    els.budgetTrack.hidden = false;
    els.budgetFill.style.width = `${Math.min(100, pct)}%`;
    els.budgetFill.className = `progress-fill ${pct >= 100 ? 'danger' : pct >= 80 ? 'warn' : ''}`;
  } else {
    els.budgetText.textContent = '🎯 Oylik byudjet belgilanmagan';
    els.budgetTrack.hidden = true;
  }
}

function renderDonutAndCategories() {
  const s = state.summary;
  if (!s || s.expenseCategories.length === 0) {
    els.donutSvgWrap.innerHTML = `<div class="empty-state">Bu oyda hali xarajatlar yo'q</div>`;
    els.categoryBreakdownList.innerHTML = '';
    return;
  }

  const total = s.totalExpense || 1;
  const size = 180;
  const stroke = 26;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const circles = s.expenseCategories
    .map((cat) => {
      const ratio = cat.total / total;
      const dash = ratio * circumference;
      const circle = `<circle
        cx="${size / 2}" cy="${size / 2}" r="${radius}"
        fill="transparent"
        stroke="${cat.color}"
        stroke-width="${stroke}"
        stroke-dasharray="${dash} ${circumference - dash}"
        stroke-dashoffset="${-offset}"
        transform="rotate(-90 ${size / 2} ${size / 2})"
      />`;
      offset += dash;
      return circle;
    })
    .join('');

  els.donutSvgWrap.innerHTML = `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="transparent" stroke="rgba(148,163,184,0.16)" stroke-width="${stroke}" />
      ${circles}
      <text x="50%" y="46%" text-anchor="middle" fill="currentColor" font-size="11" opacity="0.7">Jami xarajat</text>
      <text x="50%" y="58%" text-anchor="middle" fill="currentColor" font-size="14" font-weight="700">${formatAmount(s.totalExpense).replace(" so'm", '')}</text>
    </svg>
  `;

  els.categoryBreakdownList.innerHTML = s.expenseCategories
    .map((cat) => {
      const pct = Math.round((cat.total / total) * 100);
      return `
        <div class="cat-row" data-category="${cat.category}">
          <div class="cat-row-top">
            <span class="cat-name">
              <span class="cat-dot" style="background:${cat.color}"></span>
              ${cat.emoji} ${cat.category}
            </span>
            <span><strong>${formatAmount(cat.total)}</strong> <span class="muted">(${pct}%)</span></span>
          </div>
          <div class="cat-bar-track">
            <div class="cat-bar-fill" style="width:${pct}%;background:${cat.color}"></div>
          </div>
        </div>
      `;
    })
    .join('');

  els.categoryBreakdownList.querySelectorAll('.cat-row').forEach((row) => {
    row.addEventListener('click', () => {
      state.filterCategory = row.dataset.category;
      state.filterType = 'expense';
      switchTab('transactions');
      renderTransactions();
    });
  });
}

function renderDailyChart() {
  const s = state.summary;
  if (!s) return;

  const [y, m] = state.month.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const dailyMap = new Map();
  for (const row of s.daily) {
    if (row.type === 'expense') {
      dailyMap.set(Number(row.day.slice(8, 10)), row.total);
    }
  }

  const maxVal = Math.max(1, ...dailyMap.values());
  const hasAny = dailyMap.size > 0;
  if (!hasAny) {
    els.dailyChartWrap.innerHTML = `<div class="empty-state">Grafik uchun xarajat ma'lumotlari yo'q</div>`;
    return;
  }

  const barW = 12;
  const gap = 5;
  const width = daysInMonth * (barW + gap);
  const height = 110;

  let bars = '';
  for (let d = 1; d <= daysInMonth; d++) {
    const val = dailyMap.get(d) || 0;
    const h = val > 0 ? Math.max(6, Math.round((val / maxVal) * 78)) : 3;
    const x = (d - 1) * (barW + gap);
    const yPos = 84 - h;
    const fill = val > 0 ? '#3b82f6' : 'rgba(148,163,184,0.2)';
    bars += `<rect x="${x}" y="${yPos}" width="${barW}" height="${h}" rx="4" fill="${fill}"><title>${d}-kun: ${formatAmount(val)}</title></rect>`;
    if (d === 1 || d % 5 === 0 || d === daysInMonth) {
      bars += `<text x="${x + barW / 2}" y="102" text-anchor="middle" fill="currentColor" opacity="0.55" font-size="9">${d}</text>`;
    }
  }

  els.dailyChartWrap.innerHTML = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${bars}</svg>`;
}

function renderTransactions() {
  els.txCountBadge.textContent = state.transactions.length;

  document.querySelectorAll('.chip').forEach((ch) => {
    ch.classList.toggle('active', ch.dataset.filter === state.filterType);
  });

  if (state.filterCategory) {
    els.activeCategoryFilter.hidden = false;
    els.activeCatName.textContent = state.filterCategory;
  } else {
    els.activeCategoryFilter.hidden = true;
  }

  const q = state.search.trim().toLowerCase();
  const filtered = state.transactions.filter((tx) => {
    if (state.filterType !== 'all' && tx.type !== state.filterType) return false;
    if (state.filterCategory && tx.category !== state.filterCategory) return false;
    if (q && !`${tx.description} ${tx.category}`.toLowerCase().includes(q)) return false;
    return true;
  });

  if (filtered.length === 0) {
    els.transactionsList.innerHTML = `<div class="card empty-state">Hech qanday amal topilmadi</div>`;
    return;
  }

  const groups = new Map();
  for (const tx of filtered) {
    const dateKey = tx.created_at.slice(0, 10);
    if (!groups.has(dateKey)) groups.set(dateKey, []);
    groups.get(dateKey).push(tx);
  }

  const html = [];
  for (const [dateKey, items] of groups.entries()) {
    const label = dateKey === state.today ? `Bugun (${dateKey})` : dateKey;
    const rowsHtml = items
      .map((tx) => {
        const sign = tx.type === 'income' ? '+' : '-';
        const time = tx.created_at.slice(11, 16);
        return `
          <div class="tx-item" data-id="${tx.id}">
            <div class="tx-left">
              <div class="tx-emoji" style="background:${tx.color}22">${tx.emoji}</div>
              <div class="tx-info">
                <div class="tx-desc">${escapeHtml(tx.description)}</div>
                <div class="tx-meta">${escapeHtml(tx.category)} · ${time}</div>
              </div>
            </div>
            <div class="tx-amount ${tx.type}">${sign}${formatAmount(tx.amount)}</div>
          </div>
        `;
      })
      .join('');

    html.push(`<div><div class="tx-group-title">${label}</div><div class="tx-group-items">${rowsHtml}</div></div>`);
  }

  els.transactionsList.innerHTML = html.join('');
  els.transactionsList.querySelectorAll('.tx-item').forEach((el) => {
    el.addEventListener('click', () => {
      const id = Number(el.dataset.id);
      const tx = state.transactions.find((t) => t.id === id);
      if (tx) openTxModal(tx);
    });
  });
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function switchTab(name) {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === name);
  });
  document.getElementById('analyticsTab').classList.toggle('active', name === 'analytics');
  document.getElementById('transactionsTab').classList.toggle('active', name === 'transactions');
}

function renderModalCategories() {
  const list = state.meta?.categories?.[state.modalType] || [];
  if (!list.some((c) => c.id === state.modalCategory)) {
    state.modalCategory = list[0]?.id || '';
  }

  els.txCategoryGrid.innerHTML = list
    .map(
      (cat) => `
      <button type="button" class="cat-pill ${cat.id === state.modalCategory ? 'active' : ''}" data-cat="${cat.id}">
        ${cat.emoji} ${cat.id}
      </button>`
    )
    .join('');

  els.txCategoryGrid.querySelectorAll('.cat-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.modalCategory = btn.dataset.cat;
      renderModalCategories();
    });
  });

  document.querySelectorAll('.type-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.type === state.modalType);
  });
}

function openTxModal(tx = null) {
  state.editingTx = tx;
  if (tx) {
    els.txModalTitle.textContent = 'Amalni tahrirlash';
    state.modalType = tx.type;
    state.modalCategory = tx.category;
    els.txAmount.value = tx.amount;
    els.txDescription.value = tx.description;
    els.deleteTxBtn.hidden = false;
  } else {
    els.txModalTitle.textContent = 'Yangi amal';
    state.modalType = 'expense';
    state.modalCategory = state.meta?.categories?.expense?.[0]?.id || 'Ovqat';
    els.txAmount.value = '';
    els.txDescription.value = '';
    els.deleteTxBtn.hidden = true;
  }
  renderModalCategories();
  els.txModal.hidden = false;
}

async function refreshMonthData() {
  const [summary, txRes] = await Promise.all([
    api(`/api/summary?month=${encodeURIComponent(state.month)}`),
    api(`/api/transactions?month=${encodeURIComponent(state.month)}`),
  ]);
  state.summary = summary;
  state.transactions = txRes.items || [];
  renderHero();
  renderDonutAndCategories();
  renderDailyChart();
  renderTransactions();
}

async function init() {
  try {
    const meta = await api('/api/meta');
    state.meta = meta;
    state.month = meta.currentMonth;
    state.today = meta.today;
    els.userLabel.textContent = meta.user.isDemo
      ? `${meta.user.firstName}`
      : `Salom, ${meta.user.firstName}`;

    await refreshMonthData();
  } catch (err) {
    els.userLabel.textContent = 'Xatolik';
    showToast(err.message);
  }
}

// Event Listeners
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    state.filterType = chip.dataset.filter;
    renderTransactions();
  });
});

els.searchInput.addEventListener('input', (e) => {
  state.search = e.target.value;
  renderTransactions();
});

els.clearCatFilterBtn.addEventListener('click', () => {
  state.filterCategory = null;
  renderTransactions();
});

els.prevMonthBtn.addEventListener('click', async () => {
  state.month = shiftMonth(state.month, -1);
  await refreshMonthData();
});

els.nextMonthBtn.addEventListener('click', async () => {
  state.month = shiftMonth(state.month, 1);
  await refreshMonthData();
});

els.quickAddForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const rawText = els.quickInput.value.trim();
  if (!rawText) return;
  try {
    const res = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ rawText }),
    });
    els.quickInput.value = '';
    const count = res.items?.length || 1;
    const first = res.items?.[0];
    showToast(
      count === 1 && first
        ? `${first.emoji} ${first.category}: ${formatAmount(first.amount)}`
        : `${count} ta amal saqlandi`
    );
    await refreshMonthData();
  } catch (err) {
    showToast(err.message);
  }
});

els.openManualBtn.addEventListener('click', () => openTxModal(null));
els.closeTxModal.addEventListener('click', () => (els.txModal.hidden = true));
els.txModal.addEventListener('click', (e) => {
  if (e.target === els.txModal) els.txModal.hidden = true;
});

document.querySelectorAll('.type-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.modalType = btn.dataset.type;
    renderModalCategories();
  });
});

els.txForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    type: state.modalType,
    amount: Number(els.txAmount.value),
    description: els.txDescription.value.trim(),
    category: state.modalCategory,
  };
  try {
    if (state.editingTx) {
      await api(`/api/transactions/${state.editingTx.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      showToast('Amal yangilandi');
    } else {
      await api('/api/transactions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showToast('Amal saqlandi');
    }
    els.txModal.hidden = true;
    await refreshMonthData();
  } catch (err) {
    showToast(err.message);
  }
});

els.deleteTxBtn.addEventListener('click', async () => {
  if (!state.editingTx) return;
  try {
    await api(`/api/transactions/${state.editingTx.id}`, { method: 'DELETE' });
    els.txModal.hidden = true;
    showToast("Amal o'chirildi");
    await refreshMonthData();
  } catch (err) {
    showToast(err.message);
  }
});

els.editBudgetBtn.addEventListener('click', () => {
  els.budgetInput.value = state.summary?.monthlyBudget || '';
  els.budgetModal.hidden = false;
});
els.closeBudgetModal.addEventListener('click', () => (els.budgetModal.hidden = true));
els.budgetModal.addEventListener('click', (e) => {
  if (e.target === els.budgetModal) els.budgetModal.hidden = true;
});

els.budgetForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/budget', {
      method: 'PUT',
      body: JSON.stringify({ monthlyBudget: Number(els.budgetInput.value) || 0 }),
    });
    els.budgetModal.hidden = true;
    showToast('Oylik byudjet yangilandi');
    await refreshMonthData();
  } catch (err) {
    showToast(err.message);
  }
});

els.exportBtn.addEventListener('click', () => {
  const params = new URLSearchParams({ month: state.month });
  if (tg?.initData) params.set('initData', tg.initData);
  window.open(`/api/export?${params.toString()}`, '_blank');
});

init();
