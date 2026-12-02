/* Anwar Shakir — گھر کا حساب
 * Offline-first household accounts app. Data lives on this device (IndexedDB) and is
 * synced to the owner's own Google Sheet through their private Apps Script web app.
 */
'use strict';
(function () {
  const VERSION = '1.1.0';

  /* ================================================================== */
  /* Small helpers                                                      */
  /* ================================================================== */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
  const raw = (s) => new Raw(s);
  const out = (v) => (v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('') : esc(v));
  function html(strings, ...vals) {
    let s = strings[0];
    for (let i = 0; i < vals.length; i++) s += out(vals[i]) + strings[i + 1];
    return raw(s);
  }
  const pad = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const thisMonth = () => today().slice(0, 7);
  const addMonths = (m, k) => { const [y, mm] = m.split('-').map(Number); const d = new Date(y, mm - 1 + k, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const addDays = (d, k) => { const [y, m, dd] = d.split('-').map(Number); const x = new Date(y, m - 1, dd + k); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
  const MONTHS = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'];
  const mLabel = (m) => { if (!/^\d{4}-\d{2}$/.test(m || '')) return m || ''; const [y, mm] = m.split('-'); return `${MONTHS[+mm - 1]} ${y}`; };
  const mShort = (m) => (/^\d{4}-\d{2}$/.test(m || '') ? MONTHS[+m.split('-')[1] - 1] : '');
  const dLabel = (d) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return d || ''; const [y, m, dd] = d.split('-'); return `${+dd} ${MONTHS[+m - 1]} ${y}`; };
  const digitsToLatin = (s) => String(s).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const parseAmount = (s) => { const n = Number(digitsToLatin(s).replace(/[,\s]/g, '').replace(/[^\d.]/g, '')); return isFinite(n) ? n : 0; };
  const fmt = (n) => { const x = typeof n === 'string' ? parseAmount(n) : Number(n); return (Math.round((x || 0) * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }); };
  const money = (n) => `${S.conf.currency || 'Rs'} ${fmt(n)}`;
  const amt = (n, cls = '') => html`<span class="amt ${cls}">${money(n)}</span>`;
  const sum = (arr, f) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
  const normKey = (k) => String(k || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const prettyKey = (k) => normKey(k).replace(/(.{4})(?=.)/g, '$1-');
  const driveIdOf = (u) => { const m = String(u || '').match(/\/file\/d\/([A-Za-z0-9_-]{10,})/); return m ? m[1] : ''; };
  const firstLine = (s) => String(s || '').split('\n')[0].slice(0, 60);
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const b64url = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64url = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  /* ================================================================== */
  /* Constants                                                          */
  /* ================================================================== */
  const PAID = 'ادا شدہ';
  const UNPAID = 'باقی';
  const OWE = 'دینا ہے';
  const OWED = 'لینا ہے';
  const METHODS = ['نقد', 'بینک', 'JazzCash', 'Easypaisa', 'کارڈ', 'دیگر'];
  const BILL_TYPES = [
    { v: 'بجلی', i: '⚡' }, { v: 'گیس', i: '🔥' }, { v: 'پانی', i: '💧' }, { v: 'انٹرنیٹ', i: '🌐' },
    { v: 'موبائل', i: '📱' }, { v: 'کیبل / ٹی وی', i: '📺' }, { v: 'دیگر', i: '🧾' }
  ];
  const OTHER_CATS = ['سکول / تعلیم', 'ٹرانسپورٹ / پیٹرول', 'کپڑے / جوتے', 'مرمت / گھر', 'تقریب / تحفہ', 'صدقہ / زکوٰۃ', 'گاڑی / موٹر سائیکل', 'دیگر'];
  const billIcon = (t) => (BILL_TYPES.find((b) => b.v === t) || { i: '🧾' }).i;

  const SECTIONS = {
    bills: { label: 'یوٹیلٹی بل', one: 'بل', icon: '⚡', color: '#d97706', bg: '#fef3c7' },
    rent: { label: 'کرایہ مکان', one: 'کرایہ', icon: '🏠', color: '#4f46e5', bg: '#e0e7ff' },
    grocery: { label: 'گروسری', one: 'گروسری', icon: '🛒', color: '#15803d', bg: '#dcfce7' },
    medicine: { label: 'ادویات', one: 'دوائی', icon: '💊', color: '#be123c', bg: '#ffe4e6' },
    other: { label: 'دیگر اخراجات', one: 'دیگر خرچ', icon: '📦', color: '#475569', bg: '#e2e8f0' },
    loans: { label: 'قرض و بقایاجات', one: 'قرض', icon: '🤝', color: '#0369a1', bg: '#e0f2fe' },
    loanpay: { label: 'قرض کی ادائیگیاں', one: 'ادائیگی', icon: '💸', color: '#0369a1', bg: '#e0f2fe' }
  };
  const EXPENSE_SECS = ['bills', 'rent', 'grocery', 'medicine', 'other'];

  const FORMS = {
    bills: [
      { k: 'billType', l: 'بل کی قسم', t: 'chips', opts: BILL_TYPES.map((b) => b.v), req: true, def: 'بجلی' },
      { k: 'month', l: 'بل کا مہینہ', t: 'month', req: true, def: () => thisMonth() },
      { k: 'amount', l: 'رقم (روپے)', t: 'amount', req: true },
      { k: 'dueDate', l: 'آخری تاریخ', t: 'date' },
      { k: 'status', l: 'حالت', t: 'status', def: UNPAID },
      { k: 'paidDate', l: 'ادائیگی کی تاریخ', t: 'date', when: (d) => d.status === PAID },
      { k: 'method', l: 'طریقہ ادائیگی', t: 'chips', opts: METHODS, when: (d) => d.status === PAID },
      { k: 'ref', l: 'ریفرنس / کنزیومر نمبر', t: 'text', ltr: true, suggest: 'ref' },
      { k: 'note', l: 'نوٹ', t: 'textarea' },
      { k: 'images', l: 'بل یا ادائیگی کی تصویر / اسکرین شاٹ', t: 'images' }
    ],
    rent: [
      { k: 'month', l: 'مہینہ', t: 'month', req: true, def: () => thisMonth() },
      { k: 'amount', l: 'رقم (روپے)', t: 'amount', req: true, def: () => lastRentAmount() || '' },
      { k: 'status', l: 'حالت', t: 'status', def: PAID },
      { k: 'paidDate', l: 'ادائیگی کی تاریخ', t: 'date', when: (d) => d.status === PAID, def: () => today() },
      { k: 'method', l: 'طریقہ ادائیگی', t: 'chips', opts: METHODS, when: (d) => d.status === PAID },
      { k: 'note', l: 'نوٹ', t: 'textarea' },
      { k: 'images', l: 'رسید / اسکرین شاٹ', t: 'images' }
    ],
    grocery: [
      { k: 'date', l: 'تاریخ', t: 'date', req: true, def: () => today() },
      { k: 'amount', l: 'رقم (روپے)', t: 'amount', req: true },
      { k: 'shop', l: 'دکان', t: 'text', suggest: 'shop' },
      { k: 'details', l: 'کیا خریدا (تفصیل)', t: 'textarea' },
      { k: 'method', l: 'طریقہ ادائیگی', t: 'chips', opts: METHODS, def: 'نقد' },
      { k: 'images', l: 'رسید / اسکرین شاٹ', t: 'images' }
    ],
    medicine: [
      { k: 'date', l: 'تاریخ', t: 'date', req: true, def: () => today() },
      { k: 'amount', l: 'رقم (روپے)', t: 'amount', req: true },
      { k: 'forWhom', l: 'کس کے لیے', t: 'text', suggest: 'forWhom' },
      { k: 'details', l: 'دوائی / تفصیل', t: 'textarea' },
      { k: 'shop', l: 'میڈیکل اسٹور / ڈاکٹر', t: 'text', suggest: 'shop' },
      { k: 'method', l: 'طریقہ ادائیگی', t: 'chips', opts: METHODS, def: 'نقد' },
      { k: 'images', l: 'نسخہ / رسید / اسکرین شاٹ', t: 'images' }
    ],
    other: [
      { k: 'date', l: 'تاریخ', t: 'date', req: true, def: () => today() },
      { k: 'amount', l: 'رقم (روپے)', t: 'amount', req: true },
      { k: 'category', l: 'خرچ کی قسم', t: 'chips', opts: OTHER_CATS, def: 'دیگر' },
      { k: 'details', l: 'تفصیل', t: 'textarea' },
      { k: 'method', l: 'طریقہ ادائیگی', t: 'chips', opts: METHODS, def: 'نقد' },
      { k: 'images', l: 'رسید / اسکرین شاٹ', t: 'images' }
    ],
    loans: [
      { k: 'direction', l: 'قسم', t: 'direction', req: true, def: OWE },
      { k: 'person', l: 'نام (کس سے / کس کو)', t: 'text', req: true, suggest: 'person' },
      { k: 'amount', l: 'اصل رقم (روپے)', t: 'amount', req: true },
      { k: 'date', l: 'تاریخ', t: 'date', req: true, def: () => today() },
      { k: 'dueDate', l: 'واپسی کی تاریخ', t: 'date' },
      { k: 'note', l: 'نوٹ', t: 'textarea' },
      { k: 'images', l: 'تصویر / اسکرین شاٹ', t: 'images' }
    ],
    loanpay: [
      { k: 'date', l: 'تاریخ', t: 'date', req: true, def: () => today() },
      { k: 'amount', l: 'رقم (روپے)', t: 'amount', req: true },
      { k: 'method', l: 'طریقہ ادائیگی', t: 'chips', opts: METHODS, def: 'نقد' },
      { k: 'note', l: 'نوٹ', t: 'textarea' },
      { k: 'images', l: 'تصویر / اسکرین شاٹ', t: 'images' }
    ]
  };

  const ICONS = {
    home: '<svg viewBox="0 0 24 24"><path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v10h5v-6h4v6h5V10"/></svg>',
    list: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
    loans: '<svg viewBox="0 0 24 24"><path d="M4 8h13l-3-3"/><path d="M20 16H7l3 3"/></svg>',
    chart: '<svg viewBox="0 0 24 24"><path d="M4 20V11M10 20V5M16 20v-6M21 20H3"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/></svg>'
  };

  /* ================================================================== */
  /* State & storage                                                    */
  /* ================================================================== */
  const LS_CONF = 'hisaab.conf';
  const LS_META = 'hisaab.meta';
  const loadJSON = (k, d) => { try { return Object.assign({}, d, JSON.parse(localStorage.getItem(k) || '{}')); } catch (e) { return Object.assign({}, d); } };
  const S = {
    conf: loadJSON(LS_CONF, { url: '', key: '', name: 'Anwar Shakir', currency: 'Rs', skippedSetup: false }),
    meta: loadJSON(LS_META, { lastPull: 0, lastFull: 0, lastSyncAt: 0, trash: [], pinHash: '', pinSalt: '', installDismissed: false }),
    records: new Map(),
    pending: 0,
    view: { name: 'home' },
    month: thisMonth(),
    secFilter: {},
    search: '',
    loanFilter: 'open',
    reportMonth: thisMonth(),
    sync: { state: 'idle', error: '' },
    locked: false,
    hiddenAt: 0
  };
  const saveConf = () => localStorage.setItem(LS_CONF, JSON.stringify(S.conf));
  const saveMeta = () => localStorage.setItem(LS_META, JSON.stringify(S.meta));

  const DB = {
    db: null,
    open() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open('hisaab', 1);
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains('records')) d.createObjectStore('records', { keyPath: 'id' });
          if (!d.objectStoreNames.contains('outbox')) d.createObjectStore('outbox', { keyPath: 'id' });
          if (!d.objectStoreNames.contains('images')) d.createObjectStore('images', { keyPath: 'key' });
        };
        req.onsuccess = () => { DB.db = req.result; resolve(); };
        req.onerror = () => reject(req.error);
      });
    },
    run(store, mode, fn) {
      return new Promise((resolve, reject) => {
        const tx = DB.db.transaction(store, mode);
        const st = tx.objectStore(store);
        let result;
        const r = fn(st);
        if (r) r.onsuccess = () => { result = r.result; };
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    },
    get: (s, k) => DB.run(s, 'readonly', (st) => st.get(k)),
    all: (s) => DB.run(s, 'readonly', (st) => st.getAll()),
    put: (s, v) => DB.run(s, 'readwrite', (st) => st.put(v)),
    del: (s, k) => DB.run(s, 'readwrite', (st) => st.delete(k)),
    count: (s) => DB.run(s, 'readonly', (st) => st.count()),
    clear: (s) => DB.run(s, 'readwrite', (st) => st.clear())
  };

  /* ================================================================== */
  /* Records                                                            */
  /* ================================================================== */
  const recs = (sec) => { const a = []; S.records.forEach((r) => { if (r.section === sec) a.push(r); }); return a; };
  const recMonth = (r) => ((r.section === 'bills' || r.section === 'rent') ? (r.data.month || '') : String(r.data.date || '').slice(0, 7));
  const recDate = (r) => r.data.date || r.data.paidDate || (r.data.month ? r.data.month + '-01' : '');
  const byDateDesc = (a, b) => (recDate(b) || '').localeCompare(recDate(a) || '') || (b.updatedAt - a.updatedAt);

  async function refreshPending() {
    S.pending = await DB.count('outbox');
    renderSyncPill();
  }

  async function saveRecord(section, id, data) {
    const old = id ? S.records.get(id) : null;
    const rec = {
      id: id || uuid(),
      section,
      data,
      updatedAt: Math.max(Date.now(), old ? old.updatedAt + 1 : 0),
      serverTs: old ? old.serverTs || 0 : 0
    };
    S.records.set(rec.id, rec);
    await DB.put('records', rec);
    await DB.put('outbox', { id: rec.id, op: 'upsert', section, updatedAt: rec.updatedAt });
    await refreshPending();
    scheduleSync();
    return rec;
  }

  async function deleteRecord(id) {
    const rec = S.records.get(id);
    if (!rec) return;
    const u = Math.max(Date.now(), rec.updatedAt + 1);
    S.records.delete(id);
    await DB.del('records', id);
    for (const ref of rec.data.images || []) {
      if (ref.startsWith('local:')) await DB.del('images', ref.slice(6));
    }
    await DB.put('outbox', { id, op: 'delete', section: rec.section, updatedAt: u });
    await refreshPending();
    scheduleSync();
  }

  function loanInfo(loan) {
    const pays = recs('loanpay').filter((p) => p.data.loanId === loan.id).sort(byDateDesc);
    const paid = sum(pays, (p) => p.data.amount);
    const total = Number(loan.data.amount) || 0;
    const remaining = Math.max(0, total - paid);
    return { pays, paid, total, remaining, done: total > 0 && remaining <= 0, pct: total ? Math.min(100, (paid / total) * 100) : 0 };
  }

  function lastRentAmount() {
    const r = recs('rent').sort((a, b) => (b.data.month || '').localeCompare(a.data.month || ''))[0];
    return r ? r.data.amount : 0;
  }

  function monthTotals(m) {
    const t = {};
    let total = 0;
    EXPENSE_SECS.forEach((s) => {
      t[s] = sum(recs(s).filter((r) => recMonth(r) === m), (r) => r.data.amount);
      total += t[s];
    });
    return { t, total };
  }

  function suggestions(field) {
    const seen = new Map();
    S.records.forEach((r) => {
      const v = String(r.data[field] || '').trim();
      if (v && (!seen.has(v) || seen.get(v) < r.updatedAt)) seen.set(v, r.updatedAt);
    });
    return Array.from(seen.entries()).sort((a, b) => b[1] - a[1]).slice(0, 25).map((x) => x[0]);
  }

  function recTitle(r) {
    const d = r.data;
    switch (r.section) {
      case 'bills': return `${d.billType || 'بل'} — ${mLabel(d.month)}`;
      case 'rent': return `کرایہ — ${mLabel(d.month)}`;
      case 'grocery': return d.shop || firstLine(d.details) || 'گروسری';
      case 'medicine': return firstLine(d.details) || (d.forWhom ? `دوائی (${d.forWhom})` : 'دوائی');
      case 'other': return d.details ? `${d.category || 'خرچ'} — ${firstLine(d.details)}` : (d.category || 'خرچ');
      case 'loans': return d.person || 'قرض';
      case 'loanpay': return `${d.person || ''} — ادائیگی`;
      default: return '';
    }
  }
  const recIcon = (r) => (r.section === 'bills' ? billIcon(r.data.billType) : SECTIONS[r.section].icon);
  const isOverdue = (r) => r.section === 'bills' && r.data.status !== PAID && r.data.dueDate && r.data.dueDate < today();

  /* ================================================================== */
  /* Google Sheet API & sync                                            */
  /* ================================================================== */
  class ApiError extends Error { constructor(code, msg) { super(msg || code); this.code = code; } }
  const ERRORS = {
    bad_key: 'کنکشن کوڈ غلط ہے۔ ترتیبات میں درست کوڈ لکھیں۔',
    not_setup: 'Google Sheet کا سیٹ اپ مکمل نہیں۔ شیٹ کے مینو سے "سیٹ اپ اور کنکشن کوڈ" چلائیں۔',
    network: 'انٹرنیٹ یا Google تک رسائی نہیں۔ بعد میں خود بخود دوبارہ کوشش ہوگی۔',
    timeout: 'Google نے وقت پر جواب نہیں دیا۔ دوبارہ کوشش ہوگی۔',
    not_json: 'ویب ایپ کا لنک درست نہیں، یا Deploy میں "Who has access: Anyone" نہیں چنا گیا۔',
    http: 'Google سے رابطے میں مسئلہ ہوا۔',
    server: 'شیٹ میں مسئلہ ہوا',
    too_big: 'تصویر بہت بڑی ہے۔'
  };
  const errText = (e) => (e && ERRORS[e.code] ? ERRORS[e.code] + (e.code === 'server' && e.message ? ': ' + e.message : '') : (e && e.message) || 'نامعلوم مسئلہ');

  async function api(action, body, opts) {
    const conf = (opts && opts.conf) || S.conf;
    if (!conf.url || !conf.key) throw new ApiError('not_connected', 'کنکشن موجود نہیں');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), (opts && opts.timeout) || 45000);
    let res;
    try {
      res = await fetch(conf.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({}, body || {}, { action, key: conf.key })),
        redirect: 'follow',
        cache: 'no-store',
        credentials: 'omit',
        signal: ctrl.signal
      });
    } catch (e) {
      throw new ApiError(e && e.name === 'AbortError' ? 'timeout' : 'network');
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new ApiError('http', 'HTTP ' + res.status);
    let j;
    try { j = await res.json(); } catch (e) { throw new ApiError('not_json'); }
    if (!j || !j.ok) throw new ApiError((j && j.error) || 'server', j && j.message);
    return j;
  }

  const Sync = {
    running: false,
    again: false,
    async run(opts) {
      opts = opts || {};
      if (!S.conf.url || !S.conf.key) { S.sync.state = 'idle'; renderSyncPill(); return; }
      if (!navigator.onLine) { S.sync.state = 'offline'; renderSyncPill(); return; }
      if (this.running) { this.again = true; return; }
      this.running = true;
      S.sync.state = 'syncing';
      renderSyncPill();
      let changed = false;
      try {
        for (let round = 0; round < 6; round++) {
          const more = await this.push();
          if (!more) break;
        }
        changed = await this.pull(opts.full);
        S.sync.state = 'ok';
        S.sync.error = '';
        S.meta.lastSyncAt = Date.now();
        saveMeta();
      } catch (e) {
        S.sync.state = e.code === 'network' || e.code === 'timeout' ? 'offline' : 'error';
        S.sync.error = errText(e);
        if (opts.loud) toast(S.sync.error);
      } finally {
        this.running = false;
        await refreshPending();
        if (changed) renderView();
        if (this.again) { this.again = false; setTimeout(() => Sync.run(), 400); }
      }
    },
    async push() {
      const outbox = (await DB.all('outbox')).sort((a, b) => a.updatedAt - b.updatedAt);
      const trash = (S.meta.trash || []).slice(0, 50);
      if (!outbox.length && !trash.length) return false;
      const batch = outbox.slice(0, 40);
      const ops = [];
      for (const o of batch) {
        if (o.op === 'delete') {
          ops.push({ op: 'delete', section: o.section, id: o.id, updatedAt: o.updatedAt });
          continue;
        }
        let rec = S.records.get(o.id);
        if (!rec) { await DB.del('outbox', o.id); continue; }
        rec = await uploadImagesOf(rec);
        if (!rec) continue;
        ops.push({ op: 'upsert', section: rec.section, id: rec.id, updatedAt: rec.updatedAt, data: rec.data });
      }
      if (!ops.length && !trash.length) return outbox.length > batch.length;
      const res = await api('push', { ops, trash });
      for (const r of res.results || []) {
        if (r.status === 'error') continue;
        const sent = ops.find((x) => x.id === r.id);
        const cur = await DB.get('outbox', r.id);
        if (cur && sent && cur.updatedAt === sent.updatedAt) await DB.del('outbox', r.id);
      }
      S.meta.trash = (S.meta.trash || []).filter((t) => trash.indexOf(t) < 0);
      saveMeta();
      return outbox.length > batch.length;
    },
    async pull(full) {
      const wantFull = full || !S.meta.lastFull || Date.now() - S.meta.lastFull > 6 * 3600 * 1000;
      const res = await api('pull', { since: S.meta.lastPull || 0, full: wantFull });
      const pending = new Map((await DB.all('outbox')).map((o) => [o.id, o]));
      let changed = false;
      for (const r of res.records || []) {
        if (!SECTIONS[r.section] || !r.id) continue;
        const local = S.records.get(r.id);
        const p = pending.get(r.id);
        if (p && p.updatedAt > r.updatedAt) continue;
        if (p) { await DB.del('outbox', r.id); pending.delete(r.id); }
        if (local && local.updatedAt === r.updatedAt && local.serverTs === r.serverTs) continue;
        const rec = { id: r.id, section: r.section, data: r.data || {}, updatedAt: r.updatedAt || 0, serverTs: r.serverTs || 0 };
        S.records.set(rec.id, rec);
        await DB.put('records', rec);
        changed = true;
      }
      for (const t of res.tombs || []) {
        const p = pending.get(t.id);
        if (p && p.updatedAt > t.updatedAt) continue;
        if (p) { await DB.del('outbox', t.id); pending.delete(t.id); }
        if (S.records.has(t.id)) { await dropLocal(t.id); changed = true; }
      }
      if (res.ids) {
        const all = new Set();
        Object.keys(res.ids).forEach((k) => (res.ids[k] || []).forEach((id) => all.add(id)));
        const gone = [];
        S.records.forEach((r) => { if (r.serverTs && !all.has(r.id) && !pending.has(r.id)) gone.push(r.id); });
        if (gone.length && gone.length > 10 && gone.length > S.records.size * 0.3) {
          toast('شیٹ میں بہت سے اندراجات نہیں ملے، احتیاطاً اس فون کا ڈیٹا نہیں مٹایا گیا۔ ترتیبات میں "سارا حساب شیٹ میں دوبارہ بھیجیں" استعمال کر سکتے ہیں۔', 9000);
        } else {
          for (const id of gone) { await dropLocal(id); changed = true; }
        }
        S.meta.lastFull = Date.now();
      }
      S.meta.lastPull = res.serverTime || S.meta.lastPull;
      saveMeta();
      return changed;
    }
  };

  async function dropLocal(id) {
    const rec = S.records.get(id);
    S.records.delete(id);
    await DB.del('records', id);
    if (rec) for (const ref of rec.data.images || []) if (ref.startsWith('local:')) await DB.del('images', ref.slice(6));
  }

  const scheduleSync = debounce(() => Sync.run(), 1200);

  /* ================================================================== */
  /* Images                                                             */
  /* ================================================================== */
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
  }
  function base64ToBlob(b64, mime) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime || 'image/jpeg' });
  }

  async function compressImage(file) {
    let src;
    try {
      src = await createImageBitmap(file);
    } catch (e) {
      src = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = URL.createObjectURL(file);
      });
    }
    const w = src.width, h = src.height;
    const scale = Math.min(1, 1600 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    if (src.close) src.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    return blob || file;
  }

  async function uploadImagesOf(rec) {
    const refs = rec.data.images || [];
    if (!refs.some((x) => x.startsWith('local:'))) return rec;
    const map = {};
    for (const ref of refs) {
      if (!ref.startsWith('local:')) continue;
      const lid = ref.slice(6);
      const im = await DB.get('images', lid);
      if (!im) { map[ref] = null; continue; }
      if (!im.url) {
        const data = await blobToBase64(im.blob);
        const r = await api('uploadImage', { localId: lid, mime: im.blob.type || 'image/jpeg', label: im.label || '', data }, { timeout: 120000 });
        im.url = r.url;
        await DB.put('images', { key: 'drive:' + r.id, blob: im.blob });
        await DB.put('images', im);
      }
      map[ref] = im.url;
    }
    const cur = S.records.get(rec.id);
    if (!cur) return null;
    cur.data.images = (cur.data.images || []).map((ref) => (map.hasOwnProperty(ref) ? map[ref] : ref)).filter(Boolean);
    await DB.put('records', cur);
    for (const ref of Object.keys(map)) if (map[ref]) await DB.del('images', ref.slice(6));
    return cur;
  }

  const objectUrls = new Set();
  async function imageUrl(ref) {
    let blob = null;
    if (ref.startsWith('local:')) {
      const im = await DB.get('images', ref.slice(6));
      blob = im && im.blob;
    } else {
      const id = driveIdOf(ref);
      if (!id) return null;
      const im = await DB.get('images', 'drive:' + id);
      if (im) blob = im.blob;
      else if (S.conf.url && navigator.onLine) {
        try {
          const r = await api('getImage', { id }, { timeout: 60000 });
          blob = base64ToBlob(r.data, r.mime);
          await DB.put('images', { key: 'drive:' + id, blob });
        } catch (e) { blob = null; }
      }
    }
    if (!blob) return null;
    const u = URL.createObjectURL(blob);
    objectUrls.add(u);
    return u;
  }
  function revokeUrls() { objectUrls.forEach((u) => URL.revokeObjectURL(u)); objectUrls.clear(); }

  async function hydrateThumbs(root) {
    for (const el of $$('[data-thumb]', root)) {
      const ref = el.getAttribute('data-thumb');
      const u = await imageUrl(ref);
      if (!el.isConnected) continue;
      const ph = $('.ph', el);
      if (u) {
        const img = document.createElement('img');
        img.alt = '';
        img.src = u;
        if (ph) ph.remove();
        el.prepend(img);
      } else if (ph) {
        ph.textContent = navigator.onLine ? 'تصویر نہیں ملی' : 'انٹرنیٹ پر نظر آئے گی';
      }
    }
  }

  /* ================================================================== */
  /* Toasts & modals                                                    */
  /* ================================================================== */
  function toast(msg, ms, action) {
    const root = $('#toast');
    const el = document.createElement('div');
    el.className = 'toast';
    const span = document.createElement('span');
    span.textContent = msg;
    el.appendChild(span);
    if (action) {
      const b = document.createElement('button');
      b.textContent = action.label;
      b.onclick = () => { el.remove(); action.fn(); };
      el.appendChild(b);
    }
    root.appendChild(el);
    setTimeout(() => el.remove(), ms || 2600);
  }

  const modals = [];
  function openModal(content, opts) {
    opts = opts || {};
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = String(content);
    $('#modal-root').appendChild(ov);
    const m = { el: ov, onClose: opts.onClose };
    modals.push(m);
    history.pushState({ modal: true, view: S.view }, '');
    ov.addEventListener('click', (e) => { if (e.target === ov && !opts.sticky) closeModal(); });
    return ov;
  }
  function closeModal() { if (modals.length) history.back(); }
  function popModal() {
    const m = modals.pop();
    if (!m) return;
    m.el.remove();
    if (m.onClose) m.onClose();
  }
  function confirmBox(text, yesLabel, onYes, danger) {
    const ov = openModal(html`<div class="sheet center-dialog"><div class="sheet-body" style="padding-top:18px">
      <div style="font-size:16px">${text}</div></div>
      <div class="sheet-foot"><button class="btn light" data-act="modal-close">واپس</button>
      <button class="btn ${danger ? 'danger' : ''}" data-act="confirm-yes">${yesLabel}</button></div></div>`);
    $('[data-act="confirm-yes"]', ov).addEventListener('click', async (e) => {
      e.stopPropagation();
      closeModal();
      await onYes();
    });
  }

  /* ================================================================== */
  /* Shell & router                                                     */
  /* ================================================================== */
  const appEl = () => $('#app');
  function renderShell() {
    appEl().innerHTML = String(html`
      <header class="topbar">
        <div class="logo"><img src="icon-192.png" alt=""></div>
        <div class="titles"><div class="app-name" id="app-name"></div><div class="app-sub">گھر کا حساب</div></div>
        <button class="sync-pill" id="sync-pill" data-act="sync-now" aria-label="sync"></button>
      </header>
      <main class="view" id="view"></main>
      <div id="fab-slot"></div>
      <nav class="tabbar" id="tabbar">
        ${tabBtn('home', 'ہوم', ICONS.home)}
        ${tabBtn('expenses', 'خرچے', ICONS.list)}
        ${tabBtn('loans', 'قرض', ICONS.loans)}
        ${tabBtn('reports', 'رپورٹ', ICONS.chart)}
        ${tabBtn('settings', 'ترتیبات', ICONS.gear)}
      </nav>`);
  }
  function tabBtn(name, label, icon) {
    return html`<button class="tab" data-act="tab" data-tab="${name}">${raw(icon)}<span>${label}</span></button>`;
  }

  function go(view, replace) {
    S.view = view;
    if (replace) history.replaceState({ view }, '');
    else history.pushState({ view }, '');
    window.scrollTo(0, 0);
    renderView();
  }

  window.addEventListener('popstate', (e) => {
    if (modals.length) { popModal(); return; }
    const st = e.state || {};
    S.view = st.view || { name: 'home' };
    renderView();
  });

  function tabOf(view) {
    if (view.name === 'section') return 'expenses';
    if (view.name === 'loan') return 'loans';
    return view.name;
  }

  function renderSyncPill() {
    const el = $('#sync-pill');
    if (!el) return;
    let cls = 'ok', text = 'محفوظ ✓';
    if (!S.conf.url || !S.conf.key) { cls = 'pending'; text = 'شیٹ سے جڑا نہیں'; }
    else if (S.sync.state === 'syncing') { cls = 'syncing'; text = 'محفوظ ہو رہا ہے'; }
    else if (!navigator.onLine || S.sync.state === 'offline') { cls = S.pending ? 'pending' : 'offline'; text = S.pending ? `${S.pending} انٹرنیٹ کے انتظار میں` : 'آف لائن'; }
    else if (S.sync.state === 'error') { cls = 'error'; text = 'مسئلہ — دبائیں'; }
    else if (S.pending) { cls = 'pending'; text = `${S.pending} باقی`; }
    el.className = 'sync-pill ' + cls;
    el.innerHTML = `<span class="dot"></span><span>${esc(text)}</span>`;
  }

  function renderView() {
    if (!$('#view')) return;
    revokeUrls();
    $('#app-name').textContent = S.conf.name || 'Anwar Shakir';
    const tab = tabOf(S.view);
    $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
    let body = '';
    let fab = '';
    switch (S.view.name) {
      case 'expenses': body = viewExpenses(); break;
      case 'section': body = viewSection(S.view.sec); fab = fabBtn(S.view.sec); break;
      case 'loans': body = viewLoans(); fab = fabBtn('loans'); break;
      case 'loan': body = viewLoan(S.view.id); break;
      case 'reports': body = viewReports(); break;
      case 'settings': body = viewSettings(); break;
      default: body = viewHome(); break;
    }
    $('#view').innerHTML = String(body);
    $('#fab-slot').innerHTML = String(fab);
    renderSyncPill();
    if (S.view.name === 'settings') afterSettings();
  }

  function fabBtn(sec) {
    return html`<button class="fab" data-act="new" data-sec="${sec}"><span class="plus">+</span><span>نیا ${SECTIONS[sec].one}</span></button>`;
  }

  /* ================================================================== */
  /* Views                                                              */
  /* ================================================================== */
  function icBox(sec, icon) {
    const s = SECTIONS[sec];
    return html`<span class="ic" style="background:${s.bg};color:${s.color}">${icon || s.icon}</span>`;
  }

  function itemRow(r, opts) {
    opts = opts || {};
    const d = r.data;
    const tags = [];
    if (r.section === 'bills' || r.section === 'rent') {
      if (d.status === PAID) tags.push(html`<span class="tag paid">ادا شدہ</span>`);
      else if (isOverdue(r)) tags.push(html`<span class="tag overdue">تاریخ گزر گئی</span>`);
      else tags.push(html`<span class="tag unpaid">باقی</span>`);
    }
    const sub = [];
    if (r.section === 'bills') sub.push(d.dueDate ? `آخری تاریخ: ${dLabel(d.dueDate)}` : '');
    else if (r.section === 'rent') sub.push(d.status === PAID && d.paidDate ? `ادا: ${dLabel(d.paidDate)}` : '');
    else sub.push(dLabel(d.date));
    if (r.section === 'medicine' && d.forWhom) sub.push(d.forWhom);
    if (r.section === 'grocery' && d.details) sub.push(firstLine(d.details));
    if (d.method && (r.section !== 'bills' || d.status === PAID)) sub.push(d.method);
    if (opts.showSection) sub.unshift(SECTIONS[r.section].label);
    const imgs = (d.images || []).length;
    const canPay = (r.section === 'bills' || r.section === 'rent') && d.status !== PAID && opts.quickPay !== false;
    return html`<div class="item ${isOverdue(r) ? 'overdue' : ''}" data-act="edit" data-id="${r.id}" role="button" tabindex="0">
      ${icBox(r.section, recIcon(r))}
      <div style="min-width:0"><div class="t">${recTitle(r)}</div>
        <div class="s">${sub.filter(Boolean).map((x) => html`<span>${x}</span>`)}${tags}${imgs ? html`<span class="tag img">📎 ${imgs}</span>` : ''}</div></div>
      <div class="end">${amt(d.amount)}${canPay ? html`<button class="mini-btn" data-act="quick-pay" data-id="${r.id}">ادا کر دیا ✓</button>` : ''}</div>
    </div>`;
  }

  function monthSwitch(m, act) {
    return html`<div class="month-switch">
      <button class="icon-btn" data-act="${act}" data-d="-1" aria-label="پچھلا مہینہ">›</button>
      <div class="m">${mLabel(m)}</div>
      <button class="icon-btn" data-act="${act}" data-d="1" aria-label="اگلا مہینہ">‹</button>
    </div>`;
  }

  function viewHome() {
    const m = S.month;
    const { t, total } = monthTotals(m);
    const prev = monthTotals(addMonths(m, -1)).total;
    const diff = prev ? Math.round(((total - prev) / prev) * 100) : 0;
    const maxT = Math.max(1, ...EXPENSE_SECS.map((s) => t[s]));
    const unpaid = recs('bills').concat(recs('rent')).filter((r) => r.data.status !== PAID)
      .sort((a, b) => (a.data.dueDate || a.data.month + '-28').localeCompare(b.data.dueDate || b.data.month + '-28'));
    const loans = recs('loans').map((l) => ({ l, i: loanInfo(l) })).filter((x) => !x.i.done);
    const owe = sum(loans.filter((x) => x.l.data.direction === OWE), (x) => x.i.remaining);
    const owed = sum(loans.filter((x) => x.l.data.direction === OWED), (x) => x.i.remaining);
    const dueLoans = loans.filter((x) => x.l.data.dueDate && x.l.data.dueDate <= addDays(today(), 7));
    const hasRentNow = recs('rent').some((r) => r.data.month === thisMonth());
    const lastRent = lastRentAmount();
    const recent = Array.from(S.records.values()).filter((r) => r.section !== 'loans')
      .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6);

    const banners = [];
    if (!S.conf.url) {
      banners.push(html`<div class="banner"><span class="grow">حساب ابھی صرف اس فون میں ہے۔ Google Sheet سے جوڑیں تاکہ محفوظ رہے اور باقی فونز پر بھی نظر آئے۔</span><button class="btn" data-act="tab" data-tab="settings">جوڑیں</button></div>`);
    }
    if (deferredInstall && !isStandalone() && !S.meta.installDismissed) {
      banners.push(html`<div class="banner info"><span class="grow">📲 ایپ کو فون/لیپ ٹاپ میں انسٹال کریں، پھر یہ عام ایپ کی طرح کھلے گی۔</span><button class="btn" data-act="install">انسٹال</button><button class="close-x" data-act="install-dismiss" aria-label="بند">×</button></div>`);
    }

    return html`
      ${banners}
      ${monthSwitch(m, 'home-month')}
      <div class="hero">
        <div class="label">${mLabel(m)} کا کل خرچ</div>
        <div class="big">${money(total)}</div>
        <div class="meta">
          ${prev ? html`<span class="chip-lite">پچھلے مہینے سے ${Math.abs(diff)}% ${diff >= 0 ? 'زیادہ' : 'کم'}</span>` : ''}
          ${unpaid.length ? html`<span class="chip-lite">${unpaid.length} ${unpaid.length === 1 ? 'ادائیگی' : 'ادائیگیاں'} باقی</span>` : html`<span class="chip-lite">کوئی بل باقی نہیں ✓</span>`}
        </div>
      </div>

      <div class="card"><div class="bars">
        ${EXPENSE_SECS.map((s) => html`<button class="bar-row" data-act="open-sec" data-sec="${s}">
          ${icBox(s)}
          <div><div class="name">${SECTIONS[s].label}</div><div class="track"><div class="fill" style="width:${((t[s] / maxT) * 100).toFixed(1)}%;background:${SECTIONS[s].color}"></div></div></div>
          ${amt(t[s])}</button>`)}
      </div></div>

      <div class="section-title">نیا اندراج</div>
      <div class="tiles">
        ${['bills', 'rent', 'grocery', 'medicine', 'other', 'loans'].map((s) => html`<button class="tile" data-act="new" data-sec="${s}">
          ${icBox(s)}<span>${SECTIONS[s].one}</span><span class="plus">+ نیا</span></button>`)}
      </div>

      ${(unpaid.length || dueLoans.length || (!hasRentNow && lastRent)) ? html`
        <div class="section-title">توجہ طلب</div>
        <div class="list">
          ${!hasRentNow && lastRent ? html`<div class="banner info" style="margin:0"><span class="grow">${mLabel(thisMonth())} کا کرایہ ابھی درج نہیں ہوا (${money(lastRent)})۔</span><button class="btn" data-act="rent-now">درج کریں</button></div>` : ''}
          ${unpaid.slice(0, 6).map((r) => itemRow(r))}
          ${dueLoans.slice(0, 4).map((x) => loanRow(x.l, x.i))}
        </div>` : ''}

      <div class="section-title">قرض کا خلاصہ <button class="more" data-act="tab" data-tab="loans">سب دیکھیں ←</button></div>
      <div class="stats">
        <div class="stat red"><div class="k">مجھے دینا ہے</div><div class="v">${money(owe)}</div></div>
        <div class="stat green"><div class="k">مجھے لینا ہے</div><div class="v">${money(owed)}</div></div>
      </div>

      ${recent.length ? html`<div class="section-title">حالیہ اندراجات</div><div class="list">${recent.map((r) => (r.section === 'loanpay' ? payRow(r, true) : itemRow(r, { showSection: true, quickPay: false })))}</div>` : html`
        <div class="empty"><div class="big-ic">📒</div>ابھی کوئی اندراج نہیں۔ اوپر "نیا اندراج" سے شروع کریں۔</div>`}
    `;
  }

  function viewExpenses() {
    const m = S.month;
    const { t, total } = monthTotals(m);
    return html`
      ${monthSwitch(m, 'home-month')}
      <div class="stats"><div class="stat"><div class="k">${mLabel(m)} کا کل خرچ</div><div class="v">${money(total)}</div></div></div>
      <div class="list">
        ${EXPENSE_SECS.map((s) => {
          const n = recs(s).filter((r) => recMonth(r) === m).length;
          return html`<div class="item" data-act="open-sec" data-sec="${s}" role="button" tabindex="0">
            ${icBox(s)}<div><div class="t">${SECTIONS[s].label}</div><div class="s">${n} اندراجات</div></div>
            <div class="end">${amt(t[s])}</div></div>`;
        })}
      </div>
      <div class="section-title">نیا اندراج</div>
      <div class="tiles">
        ${EXPENSE_SECS.map((s) => html`<button class="tile" data-act="new" data-sec="${s}">${icBox(s)}<span>${SECTIONS[s].one}</span><span class="plus">+ نیا</span></button>`)}
      </div>`;
  }

  function viewSection(sec) {
    const m = S.month;
    const f = S.secFilter[sec] || 'month';
    const q = S.search.trim();
    let list = recs(sec);
    if (f === 'month') list = list.filter((r) => recMonth(r) === m);
    else if (f === 'unpaid') list = list.filter((r) => r.data.status !== PAID);
    else if (f.startsWith('type:')) list = list.filter((r) => r.data.billType === f.slice(5) && recMonth(r) === m);
    if (q) {
      const ql = q.toLowerCase();
      list = list.filter((r) => JSON.stringify(r.data).toLowerCase().indexOf(ql) >= 0);
    }
    list.sort((a, b) => {
      if (sec === 'bills' || sec === 'rent') {
        const pa = a.data.status === PAID ? 1 : 0, pb = b.data.status === PAID ? 1 : 0;
        if (pa !== pb) return pa - pb;
        return (b.data.month || '').localeCompare(a.data.month || '') || (a.data.billType || '').localeCompare(b.data.billType || '');
      }
      return byDateDesc(a, b);
    });
    const total = sum(list, (r) => r.data.amount);
    const paidSum = sum(list.filter((r) => r.data.status === PAID), (r) => r.data.amount);
    const hasStatus = sec === 'bills' || sec === 'rent';
    const chips = [html`<button class="chip ${f === 'month' ? 'on' : ''}" data-act="sec-filter" data-f="month">${mLabel(m)}</button>`];
    if (hasStatus) chips.push(html`<button class="chip ${f === 'unpaid' ? 'on' : ''}" data-act="sec-filter" data-f="unpaid">صرف باقی</button>`);
    chips.push(html`<button class="chip ${f === 'all' ? 'on' : ''}" data-act="sec-filter" data-f="all">سب</button>`);
    if (sec === 'bills') BILL_TYPES.forEach((b) => chips.push(html`<button class="chip ${f === 'type:' + b.v ? 'on' : ''}" data-act="sec-filter" data-f="type:${b.v}">${b.i} ${b.v}</button>`));
    const needRent = sec === 'rent' && !recs('rent').some((r) => r.data.month === thisMonth()) && lastRentAmount();

    return html`
      <div class="page-head">${icBox(sec)}<div><h2>${SECTIONS[sec].label}</h2><div class="sub">${f === 'all' ? 'تمام اندراجات' : f === 'unpaid' ? 'صرف باقی ادائیگیاں' : mLabel(m)}</div></div></div>
      ${f === 'month' || f.startsWith('type:') ? monthSwitch(m, 'home-month') : ''}
      <div class="chips scroll" style="margin-bottom:10px">${chips}</div>
      <input class="search" type="search" placeholder="تلاش کریں…" value="${S.search}" data-input="search">
      ${needRent ? html`<div class="banner info"><span class="grow">${mLabel(thisMonth())} کا کرایہ (${money(lastRentAmount())}) درج کریں؟</span><button class="btn" data-act="rent-now">درج کریں</button></div>` : ''}
      <div class="stats">
        <div class="stat"><div class="k">کل</div><div class="v">${money(total)}</div></div>
        ${hasStatus ? html`<div class="stat green"><div class="k">ادا شدہ</div><div class="v">${money(paidSum)}</div></div>
          <div class="stat amber"><div class="k">باقی</div><div class="v">${money(total - paidSum)}</div></div>` : html`<div class="stat"><div class="k">اندراجات</div><div class="v">${list.length}</div></div>`}
      </div>
      ${list.length ? html`<div class="list">${list.map((r) => itemRow(r))}</div>` : html`<div class="empty"><div class="big-ic">${SECTIONS[sec].icon}</div>یہاں ابھی کچھ نہیں۔ نیچے "+ نیا ${SECTIONS[sec].one}" دبائیں۔</div>`}
    `;
  }

  function loanRow(l, i) {
    const owe = l.data.direction === OWE;
    const overdue = !i.done && l.data.dueDate && l.data.dueDate < today();
    return html`<div class="item ${overdue ? 'overdue' : ''}" data-act="open-loan" data-id="${l.id}" role="button" tabindex="0">
      ${icBox('loans', owe ? '⬆️' : '⬇️')}
      <div style="min-width:0"><div class="t">${l.data.person}</div>
        <div class="s"><span class="tag ${i.done ? 'done' : owe ? 'owe' : 'owed'}">${i.done ? 'مکمل' : owe ? 'مجھے دینا ہے' : 'مجھے لینا ہے'}</span>
          ${l.data.dueDate ? html`<span>واپسی: ${dLabel(l.data.dueDate)}</span>` : ''}${overdue ? html`<span class="tag overdue">تاریخ گزر گئی</span>` : ''}</div>
        <div class="progress"><div style="width:${i.pct.toFixed(1)}%"></div></div></div>
      <div class="end">${amt(i.remaining)}<span class="small muted">کل ${money(i.total)}</span></div>
    </div>`;
  }

  function payRow(p, showLoan) {
    const loan = S.records.get(p.data.loanId);
    const owe = loan && loan.data.direction === OWE;
    return html`<div class="item" data-act="edit" data-id="${p.id}" role="button" tabindex="0">
      ${icBox('loanpay', owe ? '💸' : '💰')}
      <div style="min-width:0"><div class="t">${showLoan ? (owe ? `${p.data.person} کو ادائیگی` : `${p.data.person} سے وصولی`) : (owe ? 'ادائیگی کی' : 'وصول ہوا')}</div>
        <div class="s"><span>${dLabel(p.data.date)}</span>${p.data.method ? html`<span>${p.data.method}</span>` : ''}${p.data.note ? html`<span>${firstLine(p.data.note)}</span>` : ''}${(p.data.images || []).length ? html`<span class="tag img">📎 ${p.data.images.length}</span>` : ''}</div></div>
      <div class="end">${amt(p.data.amount)}</div></div>`;
  }

  function viewLoans() {
    const all = recs('loans').map((l) => ({ l, i: loanInfo(l) }));
    const open = all.filter((x) => !x.i.done);
    const owe = sum(open.filter((x) => x.l.data.direction === OWE), (x) => x.i.remaining);
    const owed = sum(open.filter((x) => x.l.data.direction === OWED), (x) => x.i.remaining);
    const f = S.loanFilter;
    let list = all;
    if (f === 'open') list = open;
    else if (f === 'owe') list = open.filter((x) => x.l.data.direction === OWE);
    else if (f === 'owed') list = open.filter((x) => x.l.data.direction === OWED);
    else if (f === 'done') list = all.filter((x) => x.i.done);
    list.sort((a, b) => (a.l.data.dueDate || '9999').localeCompare(b.l.data.dueDate || '9999') || byDateDesc(a.l, b.l));
    const chip = (k, label) => html`<button class="chip ${f === k ? 'on' : ''}" data-act="loan-filter" data-f="${k}">${label}</button>`;
    return html`
      <div class="page-head">${icBox('loans')}<div><h2>قرض و بقایاجات</h2><div class="sub">کس سے لینا ہے، کس کو دینا ہے</div></div></div>
      <div class="stats">
        <div class="stat red"><div class="k">مجھے دینا ہے</div><div class="v">${money(owe)}</div></div>
        <div class="stat green"><div class="k">مجھے لینا ہے</div><div class="v">${money(owed)}</div></div>
      </div>
      <div class="chips scroll" style="margin-bottom:10px">${chip('open', 'جاری')}${chip('owe', 'دینا ہے')}${chip('owed', 'لینا ہے')}${chip('done', 'مکمل')}${chip('all', 'سب')}</div>
      ${list.length ? html`<div class="list">${list.map((x) => loanRow(x.l, x.i))}</div>` : html`<div class="empty"><div class="big-ic">🤝</div>کوئی قرض درج نہیں۔ نیچے "+ نیا قرض" دبائیں۔</div>`}
    `;
  }

  function viewLoan(id) {
    const l = S.records.get(id);
    if (!l) return html`<div class="empty">یہ قرض موجود نہیں۔<br><button class="btn" data-act="tab" data-tab="loans">واپس</button></div>`;
    const i = loanInfo(l);
    const owe = l.data.direction === OWE;
    return html`
      <div class="card loan-head">
        <div class="tag ${owe ? 'owe' : 'owed'}">${owe ? 'مجھے دینا ہے (میں نے لیا)' : 'مجھے لینا ہے (میں نے دیا)'}</div>
        <div class="person">${l.data.person}</div>
        <div class="muted small">باقی رقم</div>
        <div class="remain" style="color:${i.done ? 'var(--ok)' : owe ? 'var(--danger)' : 'var(--ok)'}">${money(i.remaining)}</div>
        <div class="progress" style="margin:8px 0 12px"><div style="width:${i.pct.toFixed(1)}%"></div></div>
        <div class="kv">
          <span class="k">اصل رقم</span>${amt(i.total)}
          <span class="k">${owe ? 'ادا کر چکے' : 'وصول ہو چکا'}</span>${amt(i.paid)}
          <span class="k">تاریخ</span><span>${dLabel(l.data.date)}</span>
          ${l.data.dueDate ? html`<span class="k">واپسی کی تاریخ</span><span>${dLabel(l.data.dueDate)}</span>` : ''}
        </div>
        ${l.data.note ? html`<div style="white-space:pre-line;text-align:right;margin-top:8px" class="muted">${l.data.note}</div>` : ''}
      </div>
      <div class="row" style="margin-bottom:14px">
        <button class="btn green" data-act="add-pay" data-id="${l.id}">${owe ? '+ ادائیگی درج کریں' : '+ وصولی درج کریں'}</button>
        <button class="btn light" data-act="edit" data-id="${l.id}">قرض میں تبدیلی</button>
      </div>
      <div class="section-title">${owe ? 'ادائیگیاں' : 'وصولیاں'} (${i.pays.length})</div>
      ${i.pays.length ? html`<div class="list">${i.pays.map((p) => payRow(p, false))}</div>` : html`<div class="empty">ابھی کوئی ${owe ? 'ادائیگی' : 'وصولی'} درج نہیں۔</div>`}
      <div style="margin-top:16px"><button class="btn light block" data-act="tab" data-tab="loans">→ تمام قرض</button></div>
    `;
  }

  function viewReports() {
    const m = S.reportMonth;
    const months = [];
    for (let k = 5; k >= 0; k--) months.push(addMonths(m, -k));
    const totals = months.map((x) => monthTotals(x).total);
    const maxV = Math.max(1, ...totals);
    const { t, total } = monthTotals(m);
    const year = m.slice(0, 4);
    let yearTotal = 0;
    for (let k = 1; k <= 12; k++) yearTotal += monthTotals(`${year}-${pad(k)}`).total;
    const group = (sec, field) => {
      const g = {};
      recs(sec).filter((r) => recMonth(r) === m).forEach((r) => {
        const k = r.data[field] || 'دیگر';
        g[k] = (g[k] || 0) + (Number(r.data.amount) || 0);
      });
      return Object.entries(g).sort((a, b) => b[1] - a[1]);
    };
    const bills = group('bills', 'billType');
    const meds = group('medicine', 'forWhom');
    const others = group('other', 'category');
    const pays = recs('loanpay').filter((p) => recMonth(p) === m);
    const paidOut = sum(pays.filter((p) => (S.records.get(p.data.loanId) || { data: {} }).data.direction === OWE), (p) => p.data.amount);
    const received = sum(pays.filter((p) => (S.records.get(p.data.loanId) || { data: {} }).data.direction === OWED), (p) => p.data.amount);
    const groupCard = (title, rows) => (rows.length ? html`<div class="card"><h3>${title}</h3><div class="kv">${rows.map(([k, v]) => html`<span>${k}</span>${amt(v)}`)}</div></div>` : '');

    return html`
      <div class="page-head"><span class="ic" style="background:var(--brand-soft)">📊</span><div><h2>رپورٹ</h2><div class="sub">ماہانہ اور سالانہ خلاصہ</div></div></div>
      ${monthSwitch(m, 'report-month')}
      <div class="card">
        <h3>پچھلے 6 مہینے</h3>
        <div class="chart">
          ${months.map((x, k) => html`<button class="col ${x === m ? 'on' : ''}" data-act="report-pick" data-m="${x}">
            <span class="v">${totals[k] ? fmt(Math.round(totals[k] / 1000)) + 'k' : ''}</span>
            <span class="b" style="height:${((totals[k] / maxV) * 120).toFixed(0)}px"></span>
            <span class="l">${mShort(x)}</span></button>`)}
        </div>
      </div>
      <div class="hero">
        <div class="label">${mLabel(m)} کا کل خرچ</div>
        <div class="big">${money(total)}</div>
        <div class="meta"><span class="chip-lite">سال ${year} کا کل: ${money(yearTotal)}</span></div>
      </div>
      <div class="card"><h3>حصہ وار</h3><div class="bars">
        ${EXPENSE_SECS.map((s) => html`<div class="bar-row">${icBox(s)}<div><div class="name">${SECTIONS[s].label} <span class="muted small">${total ? Math.round((t[s] / total) * 100) : 0}%</span></div>
          <div class="track"><div class="fill" style="width:${total ? ((t[s] / total) * 100).toFixed(1) : 0}%;background:${SECTIONS[s].color}"></div></div></div>${amt(t[s])}</div>`)}
      </div></div>
      ${groupCard('بل — قسم وار', bills)}
      ${groupCard('ادویات — کس کے لیے', meds)}
      ${groupCard('دیگر اخراجات — قسم وار', others)}
      ${paidOut || received ? html`<div class="card"><h3>قرض کا لین دین (${mLabel(m)})</h3><div class="kv">
        <span>میں نے ادا کیا</span>${amt(paidOut)}<span>مجھے وصول ہوا</span>${amt(received)}</div></div>` : ''}
      <div class="card">
        <h3>ڈاؤن لوڈ اور شیئر</h3>
        <div class="row">
          <button class="btn ghost" data-act="csv" data-scope="${m}">⬇️ ${mLabel(m)} (Excel)</button>
          <button class="btn ghost" data-act="csv" data-scope="all">⬇️ سارا حساب (Excel)</button>
        </div>
        <div style="margin-top:10px"><button class="btn light block" data-act="share-summary">📤 ${mLabel(m)} کا خلاصہ شیئر کریں</button></div>
      </div>
    `;
  }

  /* ---------------- settings ---------------- */
  function viewSettings() {
    const connected = !!(S.conf.url && S.conf.key);
    const last = S.meta.lastSyncAt ? new Date(S.meta.lastSyncAt) : null;
    return html`
      <div class="page-head"><span class="ic" style="background:var(--brand-soft)">⚙️</span><div><h2>ترتیبات</h2><div class="sub">ورژن ${VERSION}</div></div></div>

      <div class="card">
        <h3>نام</h3>
        <div class="field"><input class="input" id="set-name" value="${S.conf.name}" maxlength="40"></div>
        <button class="btn ghost block" data-act="save-name">نام محفوظ کریں</button>
      </div>

      <div class="card" id="conn-card">
        <h3>Google Sheet کنکشن</h3>
        ${connected ? html`<div class="status-box ${S.sync.state === 'error' ? 'bad' : 'ok'}">
            ${S.sync.state === 'error' ? S.sync.error : 'جڑا ہوا ہے ✓'}
            ${last ? html`<div class="small">آخری بار محفوظ: ${dLabel(`${last.getFullYear()}-${pad(last.getMonth() + 1)}-${pad(last.getDate())}`)}، <bdi>${pad(last.getHours())}:${pad(last.getMinutes())}</bdi></div>` : ''}
            ${S.pending ? html`<div class="small">${S.pending} اندراجات بھیجنا باقی</div>` : ''}
          </div>` : html`<div class="status-box info">ابھی جڑا نہیں۔ نیچے ویب ایپ کا لنک اور کنکشن کوڈ لکھیں۔</div>`}
        <div class="field"><label for="set-url">ویب ایپ کا لنک (URL)</label>
          <input class="input ltr" id="set-url" placeholder="https://script.google.com/macros/s/…/exec" value="${S.conf.url}" autocomplete="off" spellcheck="false"></div>
        <div class="field"><label for="set-key">کنکشن کوڈ</label>
          <input class="input ltr" id="set-key" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" value="${S.conf.key ? prettyKey(S.conf.key) : ''}" autocomplete="off" spellcheck="false">
          <div class="hint">یہ کوڈ Google Sheet کے مینو "🏠 Anwar Shakir ← سیٹ اپ اور کنکشن کوڈ" میں ملے گا۔</div></div>
        <div class="row">
          <button class="btn" data-act="save-conn">${connected ? 'تبدیلی محفوظ کریں' : 'جوڑیں'}</button>
          ${connected ? html`<button class="btn ghost" data-act="sync-now">ابھی محفوظ کریں</button>` : ''}
        </div>
      </div>

      ${connected ? html`<div class="card">
        <h3>📱 دوسرا فون یا لیپ ٹاپ جوڑیں</h3>
        <div class="muted small">دوسرے فون کے کیمرے سے یہ QR کوڈ اسکین کریں، ایپ خود جڑ جائے گی۔</div>
        <div style="margin-top:10px"><button class="btn block" data-act="show-qr">QR کوڈ دکھائیں</button></div>
      </div>` : ''}

      <div class="card">
        <h3>🔒 ایپ کا PIN</h3>
        <div class="muted small">ایپ کھولتے وقت 4 ہندسوں کا PIN مانگا جائے گا۔</div>
        <div class="row" style="margin-top:10px">
          <button class="btn ghost" data-act="pin-set">${S.meta.pinHash ? 'PIN بدلیں' : 'PIN لگائیں'}</button>
          ${S.meta.pinHash ? html`<button class="btn danger" data-act="pin-remove">PIN ہٹائیں</button>` : ''}
        </div>
      </div>

      <div class="card">
        <h3>📲 ایپ انسٹال کریں</h3>
        ${isStandalone() ? html`<div class="status-box ok">ایپ انسٹال ہے ✓</div>` : html`
          ${deferredInstall ? html`<button class="btn block" data-act="install">ابھی انسٹال کریں</button>` : ''}
          <ol class="steps small" style="margin-top:8px">
            <li><b>اینڈرائیڈ:</b> Chrome کے اوپر ⋮ مینو ← "Install app" یا "Add to Home screen"</li>
            <li><b>ونڈوز لیپ ٹاپ:</b> Chrome/Edge کے ایڈریس بار میں انسٹال کا نشان ⊕ ← Install</li>
          </ol>`}
      </div>

      <div class="card">
        <h3>💾 بیک اپ</h3>
        <div class="set-row"><div class="k"><div class="t">بیک اپ فائل ڈاؤن لوڈ کریں</div><div class="d">اس فون کا سارا حساب ایک فائل میں</div></div><button class="btn ghost" data-act="backup">ڈاؤن لوڈ</button></div>
        <div class="set-row"><div class="k"><div class="t">بیک اپ فائل سے واپس لائیں</div><div class="d">پرانی بیک اپ فائل منتخب کریں</div></div><button class="btn ghost" data-act="restore">فائل چنیں</button>
          <input type="file" accept="application/json,.json" class="hidden" id="restore-file"></div>
        ${connected ? html`<div class="set-row"><div class="k"><div class="t">سارا حساب شیٹ میں دوبارہ بھیجیں</div><div class="d">اگر شیٹ سے غلطی سے کچھ مٹ گیا ہو</div></div><button class="btn ghost" data-act="repush">بھیجیں</button></div>` : ''}
      </div>

      <div class="card">
        <h3>معلومات</h3>
        <div class="kv small">
          <span class="k">کل اندراجات</span><span class="num">${S.records.size}</span>
          <span class="k">بھیجنا باقی</span><span class="num">${S.pending}</span>
          <span class="k">ڈیٹا کہاں ہے</span><span>اس ڈیوائس اور آپ کی Google Sheet میں</span>
        </div>
      </div>
    `;
  }

  function afterSettings() {
    const inp = $('#restore-file');
    if (inp) inp.addEventListener('change', () => { if (inp.files[0]) importBackup(inp.files[0]); inp.value = ''; });
  }

  /* ================================================================== */
  /* Entry form                                                         */
  /* ================================================================== */
  let F = null;

  function openForm(sec, id, preset) {
    const rec = id ? S.records.get(id) : null;
    const data = {};
    FORMS[sec].forEach((f) => {
      if (rec) data[f.k] = rec.data[f.k];
      else if (f.def !== undefined) data[f.k] = typeof f.def === 'function' ? f.def() : f.def;
    });
    if (rec && sec === 'loanpay') { data.loanId = rec.data.loanId; data.person = rec.data.person; }
    Object.assign(data, preset || {});
    if (!rec && sec === 'loanpay' && preset && preset.loanId) {
      const loan = S.records.get(preset.loanId);
      if (loan) data.person = loan.data.person;
    }
    F = {
      sec, id: rec ? rec.id : null, data,
      images: rec ? (rec.data.images || []).slice() : [],
      origImages: rec ? (rec.data.images || []).slice() : [],
      newLocal: [], errors: {}
    };
    const s = SECTIONS[sec];
    let title = rec ? `${s.one} میں تبدیلی` : `نیا ${s.one}`;
    if (sec === 'loanpay') {
      const loan = S.records.get(data.loanId);
      const owe = loan && loan.data.direction === OWE;
      title = `${data.person || ''} — ${owe ? 'ادائیگی' : 'وصولی'}`;
    }
    const ov = openModal(html`<div class="sheet" role="dialog" aria-modal="true">
      <div class="sheet-head">${icBox(sec)}<h3>${title}</h3><button class="close-x" data-act="modal-close" aria-label="بند کریں">×</button></div>
      <div class="sheet-body" id="form-body"></div>
      <div class="sheet-foot">
        ${rec ? html`<button class="btn danger" data-act="form-delete">حذف</button>` : ''}
        <button class="btn grow" data-act="form-save">محفوظ کریں ✓</button>
      </div></div>`, { sticky: true, onClose: formClosed });
    renderFormBody();
    ov.addEventListener('input', (e) => {
      const t = e.target;
      if (t.name && F) { F.data[t.name] = t.value; const fld = t.closest('.field'); if (fld) fld.classList.remove('invalid'); }
    });
  }

  async function formClosed() {
    if (!F) return;
    if (!F.saved) for (const lid of F.newLocal) await DB.del('images', lid);
    F = null;
    revokeUrls();
  }

  function renderFormBody() {
    const body = $('#form-body');
    if (!body || !F) return;
    const fields = FORMS[F.sec].filter((f) => !f.when || f.when(F.data));
    body.innerHTML = String(html`<form id="entry-form" autocomplete="off" novalidate>${fields.map(fieldHtml)}</form>`);
    hydrateThumbs(body);
    const fi = $('#img-input', body);
    if (fi) fi.addEventListener('change', () => { addImages(fi.files); fi.value = ''; });
  }

  function fieldHtml(f) {
    const v = F.data[f.k];
    const id = 'f_' + f.k;
    const req = f.req ? html` <span class="req">*</span>` : '';
    const invalid = F.errors[f.k] ? 'invalid' : '';
    const err = F.errors[f.k] ? html`<div class="err">${F.errors[f.k]}</div>` : '';
    switch (f.t) {
      case 'amount':
        return html`<div class="field ${invalid}"><label for="${id}">${f.l}${req}</label>
          <input class="input amount" id="${id}" name="${f.k}" inputmode="decimal" placeholder="0" value="${parseAmount(v) ? fmt(v) : ''}">${err}</div>`;
      case 'date':
      case 'month':
        return html`<div class="field ${invalid}"><label for="${id}">${f.l}${req}</label>
          <input class="input" type="${f.t}" id="${id}" name="${f.k}" value="${v || ''}">${err}</div>`;
      case 'text': {
        const list = f.suggest ? suggestions(f.suggest) : [];
        return html`<div class="field ${invalid}"><label for="${id}">${f.l}${req}</label>
          <input class="input ${f.ltr ? 'ltr' : ''}" id="${id}" name="${f.k}" value="${v || ''}" ${list.length ? raw(`list="dl_${f.k}"`) : ''} maxlength="200">
          ${list.length ? html`<datalist id="dl_${f.k}">${list.map((x) => html`<option value="${x}"></option>`)}</datalist>` : ''}${err}</div>`;
      }
      case 'textarea':
        return html`<div class="field"><label for="${id}">${f.l}</label><textarea class="input" id="${id}" name="${f.k}" rows="2" maxlength="2000">${v || ''}</textarea></div>`;
      case 'chips':
        return html`<div class="field ${invalid}"><div class="lbl">${f.l}${req}</div><div class="chips">
          ${f.opts.map((o) => html`<button type="button" class="chip ${v === o ? 'on' : ''}" data-act="pick" data-k="${f.k}" data-v="${o}">${f.k === 'billType' ? billIcon(o) + ' ' : ''}${o}</button>`)}
          </div>${err}</div>`;
      case 'status':
        return html`<div class="field"><div class="lbl">${f.l}</div><div class="seg">
          <button type="button" class="${v !== PAID ? 'on amber' : ''}" data-act="pick" data-k="status" data-v="${UNPAID}">⏳ ابھی باقی ہے</button>
          <button type="button" class="${v === PAID ? 'on green' : ''}" data-act="pick" data-k="status" data-v="${PAID}">✓ ادا کر دیا</button></div></div>`;
      case 'direction':
        return html`<div class="field"><div class="lbl">${f.l}${req}</div><div class="seg">
          <button type="button" class="${v === OWE ? 'on red' : ''}" data-act="pick" data-k="direction" data-v="${OWE}">⬆️ مجھے دینا ہے<br><span class="small">(میں نے قرض لیا)</span></button>
          <button type="button" class="${v === OWED ? 'on green' : ''}" data-act="pick" data-k="direction" data-v="${OWED}">⬇️ مجھے لینا ہے<br><span class="small">(میں نے قرض دیا)</span></button></div></div>`;
      case 'images':
        return html`<div class="field"><div class="lbl">${f.l}</div>
          ${F.images.length ? html`<div class="thumbs">${F.images.map((ref) => html`<div class="thumb" data-thumb="${ref}" data-act="view-img" data-ref="${ref}" role="button"><span class="ph">…</span><button type="button" class="x" data-act="rm-img" data-ref="${ref}" aria-label="ہٹائیں">×</button></div>`)}</div>` : ''}
          <button type="button" class="add-img" data-act="add-img">📷 تصویر / اسکرین شاٹ لگائیں</button>
          <input type="file" id="img-input" accept="image/*" multiple class="hidden">
          <div class="hint">تصویر خود چھوٹی کر کے محفوظ ہوگی، اور انٹرنیٹ ملنے پر آپ کے Google Drive میں چلی جائے گی۔</div></div>`;
      default:
        return '';
    }
  }

  function collectForm() {
    const form = $('#entry-form');
    if (!form || !F) return;
    $$('input[name], textarea[name]', form).forEach((el) => { F.data[el.name] = el.value; });
  }

  async function addImages(files) {
    if (!F || !files || !files.length) return;
    collectForm();
    const label = `${F.data.date || F.data.month || today()} ${SECTIONS[F.sec].label}`;
    for (const file of Array.from(files).slice(0, 8)) {
      if (!/^image\//.test(file.type)) continue;
      try {
        const blob = await compressImage(file);
        const lid = uuid();
        await DB.put('images', { key: lid, blob, label, created: Date.now() });
        F.newLocal.push(lid);
        F.images.push('local:' + lid);
      } catch (e) {
        toast('یہ تصویر نہیں کھل سکی۔');
      }
    }
    renderFormBody();
  }

  function validate() {
    const errs = {};
    FORMS[F.sec].forEach((f) => {
      if (f.when && !f.when(F.data)) return;
      const v = F.data[f.k];
      if (f.t === 'amount') {
        const n = parseAmount(v);
        if (f.req && !(n > 0)) errs[f.k] = 'رقم لکھیں';
      } else if (f.req && !String(v || '').trim()) {
        errs[f.k] = f.t === 'chips' ? 'ایک چنیں' : 'یہ ضروری ہے';
      }
    });
    return errs;
  }

  async function saveForm() {
    collectForm();
    F.errors = validate();
    if (Object.keys(F.errors).length) {
      renderFormBody();
      const bad = $('.field.invalid');
      if (bad) bad.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const data = {};
    FORMS[F.sec].forEach((f) => {
      if (f.when && !f.when(F.data)) { data[f.k] = ''; return; }
      if (f.t === 'amount') data[f.k] = parseAmount(F.data[f.k]);
      else if (f.t === 'images') data[f.k] = F.images.slice();
      else data[f.k] = String(F.data[f.k] == null ? '' : F.data[f.k]).trim();
    });
    if (F.sec === 'loanpay') { data.loanId = F.data.loanId || ''; data.person = F.data.person || ''; }
    if (F.sec === 'loans' && F.id) {
      // keep payment rows readable in the sheet when a name changes
      const old = S.records.get(F.id);
      if (old && old.data.person !== data.person) {
        for (const p of recs('loanpay').filter((x) => x.data.loanId === F.id)) {
          await saveRecord('loanpay', p.id, Object.assign({}, p.data, { person: data.person }));
        }
      }
    }
    for (const ref of F.origImages) {
      if (F.images.indexOf(ref) >= 0) continue;
      if (ref.startsWith('local:')) await DB.del('images', ref.slice(6));
      else { S.meta.trash = (S.meta.trash || []).concat([ref]); saveMeta(); }
    }
    for (const lid of F.newLocal) if (F.images.indexOf('local:' + lid) < 0) await DB.del('images', lid);
    F.saved = true;
    await saveRecord(F.sec, F.id, data);
    closeModal();
    toast(navigator.onLine && S.conf.url ? 'محفوظ ہو گیا ✓' : 'اس فون میں محفوظ ✓ — انٹرنیٹ ملنے پر شیٹ میں چلا جائے گا');
    renderView();
  }

  /* ================================================================== */
  /* Image viewer                                                       */
  /* ================================================================== */
  async function viewImage(ref) {
    const u = await imageUrl(ref);
    if (!u) { toast(navigator.onLine ? 'تصویر نہیں ملی' : 'یہ تصویر انٹرنیٹ ملنے پر نظر آئے گی'); return; }
    const v = document.createElement('div');
    v.className = 'viewer';
    v.innerHTML = String(html`<div class="bar"><button data-v="close">✕ بند کریں</button><button data-v="zoom">🔍 بڑا / چھوٹا</button><a download="tasveer.jpg" href="${u}"><button>⬇️ محفوظ کریں</button></a></div>
      <div class="img-wrap"><img alt="" src="${u}"></div>`);
    document.body.appendChild(v);
    history.pushState({ modal: true, view: S.view }, '');
    const m = { el: v };
    modals.push(m);
    v.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (b && b.dataset.v === 'close') closeModal();
      else if (b && b.dataset.v === 'zoom') v.classList.toggle('zoom');
      else if (e.target.tagName === 'IMG') v.classList.toggle('zoom');
    });
  }

  /* ================================================================== */
  /* Connection, QR, PIN, backup, CSV                                   */
  /* ================================================================== */
  const URL_RE = /^https:\/\/script\.google\.com\/(macros|a\/macros\/[^/]+)\/s\/[A-Za-z0-9_-]{20,}\/exec$/;

  async function connect(url, key, quiet) {
    url = String(url || '').trim();
    key = normKey(key);
    if (!URL_RE.test(url)) { toast('لنک درست نہیں۔ یہ https://script.google.com/macros/s/…/exec جیسا ہونا چاہیے۔', 6000); return false; }
    if (key.length < 16) { toast('کنکشن کوڈ پورا لکھیں۔', 4000); return false; }
    if (!navigator.onLine) { toast('جوڑنے کے لیے انٹرنیٹ ضروری ہے۔', 4000); return false; }
    try {
      await api('ping', {}, { conf: { url, key }, timeout: 30000 });
    } catch (e) {
      toast(errText(e), 7000);
      return false;
    }
    const changed = url !== S.conf.url;
    S.conf.url = url;
    S.conf.key = key;
    S.conf.skippedSetup = true;
    saveConf();
    if (changed) { S.meta.lastPull = 0; S.meta.lastFull = 0; saveMeta(); }
    // everything recorded on this device before connecting goes to the sheet too
    for (const r of S.records.values()) {
      if (!r.serverTs && !(await DB.get('outbox', r.id))) await DB.put('outbox', { id: r.id, op: 'upsert', section: r.section, updatedAt: r.updatedAt });
    }
    if (!quiet) toast('Google Sheet سے جڑ گیا ✓');
    await Sync.run({ full: true, loud: true });
    renderView();
    return true;
  }

  function connectLink() {
    const payload = b64url(JSON.stringify({ u: S.conf.url, k: S.conf.key, n: S.conf.name }));
    return location.origin + location.pathname + '#connect=' + payload;
  }

  function showQR() {
    if (typeof qrcode !== 'function') { toast('QR بنانے والی فائل لوڈ نہیں ہوئی۔'); return; }
    const qr = qrcode(0, 'M');
    qr.addData(connectLink());
    qr.make();
    openModal(html`<div class="sheet center-dialog">
      <div class="sheet-head"><h3>📱 دوسرا فون جوڑیں</h3><button class="close-x" data-act="modal-close">×</button></div>
      <div class="sheet-body">
        <div class="qr-box">${raw(qr.createSvgTag(5, 2))}</div>
        <ol class="steps small" style="margin-top:10px">
          <li>دوسرے فون کا کیمرہ یا Google Lens کھولیں اور یہ QR اسکین کریں۔</li>
          <li>جو لنک آئے اسے Chrome میں کھولیں، ایپ خود جڑ جائے گی۔</li>
          <li>پھر Chrome مینو ⋮ سے "Install app" دبائیں۔</li>
        </ol>
        <div class="status-box bad small">یہ QR کوڈ صرف اپنے گھر کے فون سے اسکین کریں۔ کسی اور کو نہ دکھائیں۔</div>
      </div></div>`);
  }

  async function handleConnectHash() {
    const m = location.hash.match(/^#connect=([A-Za-z0-9_-]+)$/);
    if (!m) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    let p;
    try { p = JSON.parse(unb64url(m[1])); } catch (e) { toast('یہ کنکشن لنک درست نہیں۔'); return; }
    if (!p || !p.u || !p.k) return;
    if (S.conf.url === p.u && S.conf.key === normKey(p.k)) { toast('یہ ڈیوائس پہلے سے جڑی ہوئی ہے ✓'); return; }
    if (p.n && (!S.conf.name || S.conf.name === 'Anwar Shakir')) { S.conf.name = String(p.n).slice(0, 40); saveConf(); }
    confirmBox('اس ڈیوائس کو آپ کی Google Sheet سے جوڑ دیں؟', 'ہاں، جوڑیں', async () => {
      if (await connect(p.u, p.k)) renderView();
    });
  }

  async function sha(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function pinPad(title, onDone, extra) {
    let val = '';
    const el = document.createElement('div');
    el.className = 'lock';
    el.innerHTML = String(html`<img src="icon-192.png" alt="" width="64" height="64" style="border-radius:18px">
      <div style="font-size:19px">${title}</div>
      <div class="dots"><span></span><span></span><span></span><span></span></div>
      <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => html`<button data-n="${n}">${n}</button>`)}<button data-n="back">⌫</button><button data-n="0">0</button><button data-n="cancel" style="font-size:15px;${extra && extra.cancel ? '' : 'visibility:hidden'}">واپس</button></div>
      ${extra && extra.forgot ? html`<button class="link" data-n="forgot">PIN بھول گئے؟</button>` : ''}`);
    document.body.appendChild(el);
    const dots = $$('.dots span', el);
    const paint = () => dots.forEach((d, i) => d.classList.toggle('f', i < val.length));
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-n]');
      if (!b) return;
      const n = b.dataset.n;
      if (n === 'back') val = val.slice(0, -1);
      else if (n === 'cancel') { if (extra && extra.cancel) { el.remove(); extra.cancel(); } return; }
      else if (n === 'forgot') { extra.forgot(el); return; }
      else if (val.length < 4) val += n;
      paint();
      if (val.length === 4) {
        const ok = await onDone(val, el);
        if (ok === false) {
          const d = $('.dots', el);
          d.classList.add('shake');
          setTimeout(() => { d.classList.remove('shake'); val = ''; paint(); }, 380);
        }
      }
    });
    return el;
  }

  function lockApp() {
    if (!S.meta.pinHash || S.locked) return;
    S.locked = true;
    pinPad('PIN لکھیں', async (pin, el) => {
      if ((await sha(S.meta.pinSalt + ':' + pin)) !== S.meta.pinHash) return false;
      el.remove();
      S.locked = false;
      return true;
    }, {
      forgot: (el) => {
        const key = prompt('PIN ہٹانے کے لیے کنکشن کوڈ لکھیں (Google Sheet کے مینو میں ملے گا):');
        if (key && S.conf.key && normKey(key) === S.conf.key) {
          S.meta.pinHash = ''; S.meta.pinSalt = ''; saveMeta();
          el.remove(); S.locked = false;
          toast('PIN ہٹا دیا گیا۔ ترتیبات سے نیا PIN لگا سکتے ہیں۔', 5000);
        } else if (key) {
          toast('کوڈ درست نہیں۔', 4000);
        }
      }
    });
  }

  function setPin() {
    pinPad('نیا PIN لکھیں (4 ہندسے)', async (pin1, el1) => {
      el1.remove();
      pinPad('دوبارہ وہی PIN لکھیں', async (pin2, el2) => {
        if (pin1 !== pin2) { el2.remove(); toast('دونوں PIN ایک جیسے نہیں تھے، دوبارہ کوشش کریں۔'); return true; }
        const salt = uuid();
        S.meta.pinSalt = salt;
        S.meta.pinHash = await sha(salt + ':' + pin1);
        saveMeta();
        el2.remove();
        toast('PIN لگ گیا ✓');
        renderView();
        return true;
      }, { cancel: () => {} });
      return true;
    }, { cancel: () => {} });
  }

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  function exportBackup() {
    const data = { app: 'hisaab', format: 1, name: S.conf.name, exportedAt: new Date().toISOString(), records: Array.from(S.records.values()) };
    download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `hisaab-backup-${today()}.json`);
    toast('بیک اپ فائل ڈاؤن لوڈ ہو گئی ✓');
  }

  async function importBackup(file) {
    let data;
    try { data = JSON.parse(await file.text()); } catch (e) { toast('یہ فائل درست نہیں۔'); return; }
    if (!data || data.app !== 'hisaab' || !Array.isArray(data.records)) { toast('یہ اس ایپ کی بیک اپ فائل نہیں۔'); return; }
    let n = 0;
    for (const r of data.records) {
      if (!r || !SECTIONS[r.section] || typeof r.id !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(r.id) || typeof r.data !== 'object') continue;
      const local = S.records.get(r.id);
      if (local && local.updatedAt >= (r.updatedAt || 0)) continue;
      const clean = { id: r.id, section: r.section, updatedAt: Number(r.updatedAt) || Date.now(), serverTs: 0, data: {} };
      FORMS[r.section].forEach((f) => { clean.data[f.k] = r.data[f.k] == null ? '' : r.data[f.k]; });
      if (r.section === 'loanpay') { clean.data.loanId = String(r.data.loanId || ''); clean.data.person = String(r.data.person || ''); }
      clean.data.images = (Array.isArray(r.data.images) ? r.data.images : []).filter((x) => typeof x === 'string' && driveIdOf(x));
      clean.data.amount = Number(clean.data.amount) || 0;
      S.records.set(clean.id, clean);
      await DB.put('records', clean);
      await DB.put('outbox', { id: clean.id, op: 'upsert', section: clean.section, updatedAt: clean.updatedAt });
      n++;
    }
    await refreshPending();
    toast(`${n} اندراجات واپس آ گئے ✓`, 4000);
    scheduleSync();
    renderView();
  }

  async function repushAll() {
    for (const r of S.records.values()) await DB.put('outbox', { id: r.id, op: 'upsert', section: r.section, updatedAt: r.updatedAt });
    await refreshPending();
    toast('سارا حساب شیٹ میں بھیجا جا رہا ہے…');
    Sync.run({ loud: true });
  }

  function exportCSV(scope) {
    const cell = (v) => {
      let s = String(v == null ? '' : v);
      if (/^[=+\-@]/.test(s)) s = "'" + s;
      return /[",\r\n]/.test(s) || s !== String(v == null ? '' : v) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const rows = [['حصہ', 'تاریخ', 'مہینہ', 'تفصیل', 'رقم', 'حالت / قسم', 'طریقہ ادائیگی', 'کس کے لیے / نام', 'نوٹ', 'تصاویر']];
    const list = Array.from(S.records.values()).filter((r) => scope === 'all' || recMonth(r) === scope).sort(byDateDesc);
    list.forEach((r) => {
      const d = r.data;
      rows.push([
        SECTIONS[r.section].label, d.date || d.paidDate || '', recMonth(r), recTitle(r) + (d.details && r.section !== 'other' ? ' — ' + d.details : ''),
        Number(d.amount) || 0, d.status || d.direction || d.category || d.billType || '', d.method || '', d.forWhom || d.person || '',
        [d.note, d.ref].filter(Boolean).join(' | '), (d.images || []).filter((x) => !x.startsWith('local:')).join(' ')
      ]);
    });
    const csv = '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
    download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `hisaab-${scope === 'all' ? 'all' : scope}.csv`);
    toast('فائل ڈاؤن لوڈ ہو گئی ✓ (Excel میں کھلے گی)');
  }

  async function shareSummary() {
    const m = S.reportMonth;
    const { t, total } = monthTotals(m);
    const lines = [`${S.conf.name} — ${mLabel(m)} کا حساب`, ''];
    EXPENSE_SECS.forEach((s) => { if (t[s]) lines.push(`${SECTIONS[s].icon} ${SECTIONS[s].label}: ${money(t[s])}`); });
    lines.push('', `کل خرچ: ${money(total)}`);
    const text = lines.join('\n');
    if (navigator.share) {
      try { await navigator.share({ title: `${mLabel(m)} کا حساب`, text }); } catch (e) { /* cancelled */ }
    } else {
      try { await navigator.clipboard.writeText(text); toast('خلاصہ کاپی ہو گیا ✓'); } catch (e) { toast('شیئر نہیں ہو سکا'); }
    }
  }

  /* ================================================================== */
  /* Welcome (first run)                                                */
  /* ================================================================== */
  function renderWelcome() {
    appEl().innerHTML = String(html`<div class="welcome">
      <img class="logo-big" src="icon-192.png" alt="">
      <h1>${S.conf.name || 'Anwar Shakir'}</h1>
      <div class="tagline">گھر کا حساب — خرچے، بل، کرایہ، گروسری، ادویات اور قرض</div>
      <div class="card">
        <h3>Google Sheet سے جوڑیں</h3>
        <div class="muted small" style="margin-bottom:8px">آپ کا حساب آپ کے اپنے Google اکاؤنٹ کی شیٹ میں محفوظ رہے گا اور تینوں ڈیوائسز پر ایک جیسا نظر آئے گا۔</div>
        <div class="field"><label for="w-url">ویب ایپ کا لنک (URL)</label><input class="input ltr" id="w-url" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off" spellcheck="false"></div>
        <div class="field"><label for="w-key">کنکشن کوڈ</label><input class="input ltr" id="w-key" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false"></div>
        <button class="btn block" data-act="w-connect">جوڑیں اور شروع کریں</button>
        <div class="hint" style="margin-top:8px">دوسرے فون کو جوڑنا ہو تو پہلے سے جڑی ڈیوائس کی "ترتیبات ← QR کوڈ دکھائیں" اسکین کریں۔</div>
      </div>
      <button class="btn light block" data-act="w-skip">ابھی صرف اس فون پر شروع کریں (بعد میں جوڑیں)</button>
    </div>`);
  }

  function startMain() {
    renderShell();
    renderView();
  }

  /* ================================================================== */
  /* Events                                                             */
  /* ================================================================== */
  const actions = {
    'tab': (el) => {
      const name = el.dataset.tab;
      const view = name === 'expenses' ? { name: 'expenses' } : { name };
      if (name === 'expenses' || name === 'home') S.search = '';
      go(view, S.view.name !== 'home');
    },
    'open-sec': (el) => { S.search = ''; go({ name: 'section', sec: el.dataset.sec }); },
    'open-loan': (el) => go({ name: 'loan', id: el.dataset.id }),
    'new': (el) => openForm(el.dataset.sec, null),
    'edit': (el) => { const r = S.records.get(el.dataset.id); if (r) openForm(r.section, r.id); },
    'add-pay': (el) => openForm('loanpay', null, { loanId: el.dataset.id }),
    'rent-now': () => openForm('rent', null, { month: thisMonth(), amount: lastRentAmount(), status: PAID, paidDate: today() }),
    'quick-pay': async (el) => {
      const r = S.records.get(el.dataset.id);
      if (!r) return;
      await saveRecord(r.section, r.id, Object.assign({}, r.data, { status: PAID, paidDate: r.data.paidDate || today() }));
      toast(`${recTitle(r)} — ادا شدہ ✓`);
      renderView();
    },
    'home-month': (el) => { S.month = addMonths(S.month, Number(el.dataset.d)); renderView(); },
    'report-month': (el) => { S.reportMonth = addMonths(S.reportMonth, Number(el.dataset.d)); renderView(); },
    'report-pick': (el) => { S.reportMonth = el.dataset.m; renderView(); },
    'sec-filter': (el) => { S.secFilter[S.view.sec] = el.dataset.f; renderView(); },
    'loan-filter': (el) => { S.loanFilter = el.dataset.f; renderView(); },
    'sync-now': () => {
      if (!S.conf.url) { go({ name: 'settings' }, S.view.name !== 'home'); return; }
      if (S.sync.state === 'error' && S.sync.error) toast(S.sync.error, 6000);
      Sync.run({ full: true, loud: true });
    },
    'modal-close': () => closeModal(),
    'pick': (el) => {
      if (!F) return;
      collectForm();
      const k = el.dataset.k, v = el.dataset.v;
      F.data[k] = v;
      delete F.errors[k];
      if (k === 'status' && v === PAID && !F.data.paidDate) F.data.paidDate = today();
      renderFormBody();
    },
    'add-img': () => { const fi = $('#img-input'); if (fi) fi.click(); },
    'rm-img': (el, e) => {
      e.stopPropagation();
      collectForm();
      F.images = F.images.filter((x) => x !== el.dataset.ref);
      renderFormBody();
    },
    'view-img': (el) => viewImage(el.dataset.ref),
    'form-save': () => saveForm(),
    'form-delete': () => {
      if (!F || !F.id) return;
      const id = F.id;
      const sec = F.sec;
      const extra = sec === 'loans' ? ' اس قرض کی تمام ادائیگیاں بھی حذف ہو جائیں گی۔' : '';
      confirmBox(`کیا یہ اندراج حذف کر دیں؟${extra}`, 'ہاں، حذف کریں', async () => {
        F.saved = true;
        closeModal();
        if (sec === 'loans') for (const p of recs('loanpay').filter((x) => x.data.loanId === id)) await deleteRecord(p.id);
        await deleteRecord(id);
        toast('حذف ہو گیا');
        if (S.view.name === 'loan' && S.view.id === id) go({ name: 'loans' }, true);
        else renderView();
      }, true);
    },
    'save-name': () => {
      const v = ($('#set-name').value || '').trim().slice(0, 40);
      S.conf.name = v || 'Anwar Shakir';
      saveConf();
      toast('نام محفوظ ✓');
      renderView();
    },
    'save-conn': async (el) => {
      el.disabled = true;
      await connect($('#set-url').value, $('#set-key').value);
      el.disabled = false;
    },
    'show-qr': () => showQR(),
    'pin-set': () => setPin(),
    'pin-remove': () => confirmBox('PIN ہٹا دیں؟', 'ہٹائیں', async () => { S.meta.pinHash = ''; S.meta.pinSalt = ''; saveMeta(); toast('PIN ہٹا دیا'); renderView(); }, true),
    'backup': () => exportBackup(),
    'restore': () => { const i = $('#restore-file'); if (i) i.click(); },
    'repush': () => confirmBox('اس فون کا سارا حساب شیٹ میں دوبارہ بھیج دیں؟ (جو پہلے سے موجود ہے وہ دہرایا نہیں جائے گا)', 'بھیجیں', repushAll),
    'csv': (el) => exportCSV(el.dataset.scope),
    'share-summary': () => shareSummary(),
    'install': async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      try { await deferredInstall.userChoice; } catch (e) { /* ignore */ }
      deferredInstall = null;
      renderView();
    },
    'install-dismiss': () => { S.meta.installDismissed = true; saveMeta(); renderView(); },
    'w-connect': async (el) => {
      el.disabled = true;
      const ok = await connect($('#w-url').value, $('#w-key').value, true);
      el.disabled = false;
      if (ok) { startMain(); toast('Google Sheet سے جڑ گیا ✓'); }
    },
    'w-skip': () => { S.conf.skippedSetup = true; saveConf(); startMain(); }
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const fn = actions[el.dataset.act];
    if (!fn) return;
    if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button') e.preventDefault();
    if (el.dataset.act === 'quick-pay' || el.dataset.act === 'rm-img') e.stopPropagation();
    fn(el, e);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute && e.target.getAttribute('role') === 'button' && e.target.dataset.act) {
      e.preventDefault();
      e.target.click();
    }
  });
  const onSearch = debounce((v) => {
    S.search = v;
    renderView();
    const s = $('.search');
    if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
  }, 300);
  document.addEventListener('input', (e) => { if (e.target.dataset && e.target.dataset.input === 'search') onSearch(e.target.value); });
  document.addEventListener('submit', (e) => e.preventDefault());

  window.addEventListener('online', () => { renderSyncPill(); Sync.run(); });
  window.addEventListener('offline', () => { S.sync.state = 'offline'; renderSyncPill(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { S.hiddenAt = Date.now(); return; }
    if (S.meta.pinHash && S.hiddenAt && Date.now() - S.hiddenAt > 120000) lockApp();
    Sync.run();
  });
  setInterval(() => { if (!document.hidden) Sync.run(); }, 120000);

  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    if ($('#view') && (S.view.name === 'home' || S.view.name === 'settings')) renderView();
  });
  window.addEventListener('appinstalled', () => { deferredInstall = null; toast('ایپ انسٹال ہو گئی ✓'); });


  /* ================================================================== */
  /* Jameel Noori Nastaleeq                                             */
  /* ================================================================== */
  async function loadJameelNoori() {
    try {
      if (!window.FontFace || !document.fonts) return;
      const local = await document.fonts.load('16px JameelNooriLocal', 'گھر کا حساب').catch(() => []);
      if (local && local.length) return; // already installed on this computer
      const parts = await Promise.all(['jn-1.bin', 'jn-2.bin'].map((u) => fetch(u).then((r) => {
        if (!r.ok) throw new Error('font ' + r.status);
        return r.arrayBuffer();
      })));
      const buf = new Uint8Array(parts[0].byteLength + parts[1].byteLength);
      buf.set(new Uint8Array(parts[0]), 0);
      buf.set(new Uint8Array(parts[1]), parts[0].byteLength);
      const face = new FontFace('JameelNoori', buf.buffer, {
        display: 'swap',
        sizeAdjust: '135%',
        unicodeRange: 'U+0600-06FF, U+0750-077F, U+08A0-08FF, U+FB50-FDFF, U+FE70-FEFF, U+200C-200F'
      });
      await face.load();
      document.fonts.add(face);
    } catch (e) {
      // keep the built-in Nastaliq font if anything goes wrong
    }
  }

  /* ================================================================== */
  /* Boot                                                               */
  /* ================================================================== */
  async function boot() {
    try {
      await DB.open();
      const all = await DB.all('records');
      all.forEach((r) => S.records.set(r.id, r));
      S.pending = await DB.count('outbox');
    } catch (e) {
      appEl().innerHTML = '<div class="welcome"><div class="card">اس براؤزر میں ڈیٹا محفوظ کرنے کی اجازت نہیں۔ Chrome کی عام (Incognito نہیں) ونڈو میں کھولیں۔</div></div>';
      return;
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    loadJameelNoori();
    history.replaceState({ view: S.view }, '');
    const hasConnectLink = /^#connect=/.test(location.hash);
    if (!S.conf.url && !S.conf.skippedSetup && !S.records.size && !hasConnectLink) renderWelcome();
    else startMain();
    if (hasConnectLink) {
      if (!$('#view')) startMain();
      handleConnectHash();
    }
    if (S.meta.pinHash) lockApp();
    Sync.run({ full: true });

    if ('serviceWorker' in navigator) {
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js').then((reg) => { reg.update().catch(() => {}); }).catch(() => {});
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController) return;
        toast('ایپ کا نیا ورژن تیار ہے', 15000, { label: 'ابھی کھولیں', fn: () => location.reload() });
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
