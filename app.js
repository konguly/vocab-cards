/* 單字記憶卡 — spaced-repetition vocabulary PWA
 * All data lives on this device (IndexedDB). No server.
 */
'use strict';

/* ================= constants ================= */
const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR;
// 5 秒 → 25 秒 → 2 分 → 10 分 → 1 小時 → 5 小時 → 1 天 → 6 天 → ×2.5 (15 天, 38 天, 95 天…)
const BASE_STEPS = [5 * SEC, 25 * SEC, 2 * MIN, 10 * MIN, HOUR, 5 * HOUR, DAY, 6 * DAY];
function intervalFor(step) {
  if (step < BASE_STEPS.length) return BASE_STEPS[step];
  const days = 6 * Math.pow(2.5, step - BASE_STEPS.length + 1);
  return Math.round(days) * DAY;
}
const MASTER_STEP = 8; // reached once a card has passed the 6-day interval
const NEW_START = 2; // 新字第一次按「會」從 2 分鐘那關開始
const EASE_START = 2.5, EASE_MIN = 1.3, EASE_MAX = 3.5;
const GRADES = [
  { g: 0, key: 'again', sym: '✕', label: '不會', cls: 'x' },
  { g: 1, key: 'hard', sym: '△', label: '模糊', cls: 'h' },
  { g: 2, key: 'good', sym: '✓', label: '會', cls: 'v' },
  { g: 3, key: 'easy', sym: '★', label: '簡單', cls: 'e' },
];
const clampEase = e => Math.min(EASE_MAX, Math.max(EASE_MIN, Math.round(e * 100) / 100));
function fuzz(ms) {
  if (ms < DAY) return ms;
  return Math.round(ms * (0.95 + Math.random() * 0.1) / MIN) * MIN; // ±5%
}
/** 計算按下某個評分後的排程（不改動原資料）。p 為 undefined 代表新字。 */
function schedule(p, g) {
  const ease0 = p?.e ?? EASE_START;
  let ease = ease0;
  if (g === 1) ease -= 0.15;
  if (g === 3) ease += 0.15;
  if (!p) { // 新字
    if (g === 0) return { s: 1, ivl: intervalFor(0), ease: clampEase(ease) };
    if (g === 1) return { s: NEW_START, ivl: intervalFor(NEW_START - 1), ease: clampEase(ease) };
    if (g === 2) return { s: NEW_START + 1, ivl: intervalFor(NEW_START), ease: clampEase(ease) };
    return { s: MASTER_STEP, ivl: intervalFor(MASTER_STEP - 1), ease: clampEase(ease) }; // 簡單：直接 6 天
  }
  const s = p.s;
  if (s < MASTER_STEP) { // 學習階段：固定關卡
    if (g === 0) return { s: 1, ivl: intervalFor(0), ease: clampEase(ease) };
    if (g === 1) return { s, ivl: intervalFor(Math.max(0, s - 1)), ease: clampEase(ease) };
    if (g === 2) return { s: s + 1, ivl: intervalFor(s), ease: clampEase(ease) };
    if (s >= MASTER_STEP - 1) return { s: MASTER_STEP, ivl: intervalFor(MASTER_STEP - 1) * 1.3, ease: clampEase(ease) };
    const idx = Math.min(s + 2, MASTER_STEP - 1);
    return { s: idx + 1, ivl: intervalFor(idx), ease: clampEase(ease) };
  }
  // 已熟記（≥6 天）：每個字有自己的倍數
  const prev = p.ivl || intervalFor(s - 1);
  if (g === 0) return { s: 6, ivl: 10 * MIN, ease: clampEase(ease0 - 0.2), lapse: true }; // 10 分鐘後重學，之後從 1 天接回去
  if (g === 1) return { s: s + 1, ivl: Math.max(prev * 1.2, prev + DAY), ease: clampEase(ease) };
  if (g === 2) return { s: s + 1, ivl: prev * ease0, ease: clampEase(ease) };
  return { s: s + 1, ivl: prev * ease0 * 1.3, ease: clampEase(ease) };
}
function fmtIvl(ms) {
  if (ms < MIN) return Math.round(ms / SEC) + '秒';
  if (ms < HOUR) return Math.round(ms / MIN) + '分';
  if (ms < DAY) return Math.round(ms / HOUR) + '小時';
  const d = ms / DAY;
  if (d < 60) return Math.round(d) + '天';
  if (d < 365) return Math.round(d / 30) + '個月';
  return (d / 365).toFixed(1) + '年';
}
const DAY_START_HOUR = 4; // a "day" runs 04:00 → 04:00
const SLOTS = [
  { k: 'm', name: '早上', from: 4, to: 11 },
  { k: 'n', name: '中午', from: 11, to: 17 },
  { k: 'e', name: '晚上', from: 17, to: 28 },
];
const COLORS = ['#2f6f5e', '#3f6fb5', '#b5523f', '#8a5fb0', '#c08a1e', '#2a8c9c', '#c0507a', '#5a6b3a'];
const NAMES = new Set(['tom', 'mary', 'john', 'jack', 'ken', 'bill', 'jim', 'bob', 'mike', 'tony', 'lucy', 'jane', 'alice', 'kate', 'nancy', 'betty', 'ann', 'emi', 'meg', 'paul', 'fred', 'linda', 'judy', 'george', 'susan', 'dan', 'jeff', 'roger', 'nick', 'emily', 'sam', 'tim', 'david', 'peter']);

/* ================= tiny IndexedDB key-value store ================= */
const DB = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('vocab-cards', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { this.db = r.result; res(this.db); };
      r.onerror = () => rej(r.error);
    });
  },
  async get(k, dflt) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const q = db.transaction('kv').objectStore('kv').get(k);
      q.onsuccess = () => res(q.result === undefined ? dflt : q.result);
      q.onerror = () => rej(q.error);
    });
  },
  async set(k, v) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', 'readwrite');
      t.objectStore('kv').put(v, k);
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
  },
  async del(k) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', 'readwrite');
      t.objectStore('kv').delete(k);
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
  },
};

/* ================= helpers ================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = () => $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function dayKey(t = Date.now()) {
  const d = new Date(t - DAY_START_HOUR * HOUR);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function dayEnd(t = Date.now()) {
  const d = new Date(t - DAY_START_HOUR * HOUR);
  d.setHours(0, 0, 0, 0);
  return d.getTime() + DAY + DAY_START_HOUR * HOUR;
}
function currentSlot(t = Date.now()) {
  let h = new Date(t).getHours();
  if (h < DAY_START_HOUR) h += 24;
  return SLOTS.find(s => h >= s.from && h < s.to);
}
function fmtClock(sec) {
  sec = Math.max(0, Math.round(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}
function fmtDur(ms) {
  if (ms < MIN) return `${Math.round(ms / SEC)} 秒`;
  if (ms < HOUR) return `${Math.round(ms / MIN)} 分鐘`;
  if (ms < DAY) return `${Math.round(ms / HOUR)} 小時`;
  return `${Math.round(ms / DAY)} 天`;
}
function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}
function initial(name) { return [...(name || '?').trim()][0] || '?'; }

/* ================= speech ================= */
const Speech = {
  voices: [],
  init() {
    if (!('speechSynthesis' in window)) return;
    const load = () => { this.voices = speechSynthesis.getVoices(); };
    load();
    speechSynthesis.onvoiceschanged = load;
  },
  pref() {
    try { return JSON.parse(localStorage.getItem('voicePref') || '{}'); } catch (e) { return {}; }
  },
  setPref(p) { try { localStorage.setItem('voicePref', JSON.stringify({ ...this.pref(), ...p })); } catch (e) {} },
  // 英文只列美國和英國的女聲（Jason 的要求：其他口音、男聲和 Grandma 這類怪聲都不要）。
  // iOS 的語音沒有性別欄位，所以用名字判斷。美國女聲排前面，Samantha 最自然，當預設；英國女聲排後面。
  // 同一組裡越前面越優先，增強版／高品質（如果網頁拿得到）再往前。
  // 一個都沒有時，改列所有英國英文語音，再沒有就列所有英文語音，選單不會空白。
  US_FEMALE: ['Samantha', 'Ava', 'Allison', 'Zoe', 'Susan', 'Nicky', 'Noelle', 'Joelle',
    'Google US English', 'Aria', 'Jenny', 'Michelle', 'Ana', 'Zira', 'Shelley', 'Flo', 'Sandy'],
  UK_FEMALE: ['Serena', 'Kate', 'Stephanie', 'Martha', 'Shelley', 'Flo', 'Sandy',
    'Google UK English Female', 'Hazel', 'Susan', 'Libby', 'Sonia', 'Maisie', 'Mia', 'Bella', 'Abbi', 'Hollie', 'Olivia'],
  femRank(v) {
    const us = /^en[-_]US/i.test(v.lang), gb = /^en[-_](GB|UK)/i.test(v.lang);
    if (!us && !gb) return -1;
    const names = us ? this.US_FEMALE : this.UK_FEMALE;
    const i = names.findIndex(n => new RegExp('\\b' + n + '\\b', 'i').test(v.name));
    if (i < 0) return -1;
    return (us ? 0 : 1000) + (/premium|enhanced|增強|高品質|Natural|Neural/i.test(v.name) ? 0 : 100) + i;
  },
  list(lang) {
    if (lang !== 'en') {
      const zh = this.voices.filter(v => /^(zh|cmn|yue)/i.test(v.lang));
      // Jason 只要美佳（zh-TW）：裝置上有美佳就只列它，沒有才列所有中文語音
      const mj = zh.filter(v => /zh[-_](TW|Hant)/i.test(v.lang) && /美佳|Meijia|Mei-Jia/i.test(v.name));
      return mj.length ? mj : zh;
    }
    const fem = this.voices.filter(v => this.femRank(v) >= 0).sort((a, b) => this.femRank(a) - this.femRank(b));
    // Jason 試聽後只要 Samantha（美國）：裝置上有 Samantha 就只列它，沒有（例如 Android、電腦）才列其他女聲
    const sam = fem.filter(v => /^en[-_]US/i.test(v.lang) && /\bSamantha\b/i.test(v.name));
    if (sam.length) return sam;
    if (fem.length) return fem;
    const gb = this.voices.filter(v => /^en[-_](GB|UK)/i.test(v.lang));
    if (gb.length) return gb;
    return this.voices.filter(v => /^en/i.test(v.lang));
  },
  pick(lang) {
    const v = this.voices, want = this.pref()[lang];
    if (lang === 'en') {
      // 只用選單裡有的聲音：舊設定（例如 Karen en-AU）不在清單內，就改用清單第一個（Samantha 這類最自然的美國女聲）
      const l = this.list('en');
      if (want) { const hit = l.find(x => x.voiceURI === want); if (hit) return hit; }
      return l[0] || null;
    }
    const zl = this.list('zh');
    if (want) { const hit = zl.find(x => x.voiceURI === want); if (hit) return hit; }
    if (zl.length && zl.length < v.filter(x => /^(zh|cmn|yue)/i.test(x.lang)).length) return zl[0];   // 美佳
    const tw = v.filter(x => /zh[-_](TW|Hant)/i.test(x.lang));
    return tw.find(x => /premium|enhanced|增強|高品質|Natural|Online/i.test(x.name)) || tw[0]
      || v.find(x => /zh[-_]HK/i.test(x.lang)) || v.find(x => /^zh/i.test(x.lang));
  },
  rate(lang) { const r = this.pref()[lang + 'Rate']; return r ? +r : (lang === 'en' ? 0.85 : 1); },
  // iOS only allows speech after a tap: call this inside a click handler
  unlock() {
    if (!('speechSynthesis' in window) || this.unlocked) return;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
    this.unlocked = true;
  },
  say(parts, cancel = true) {
    if (!('speechSynthesis' in window)) return;
    if (window.Phon) Phon.stop();
    this.lastAt = Date.now();   // iPhone 用過系統語音後會壓低網頁聲音：發音按鈕下次會換一個新的 AudioContext
    if (cancel) speechSynthesis.cancel();
    for (const [text, lang] of parts) {
      if (!text) continue;
      const u = new SpeechSynthesisUtterance(text);
      const v = this.pick(lang);
      u.lang = v ? v.lang : (lang === 'en' ? 'en-GB' : 'zh-TW');
      if (v) u.voice = v;
      u.rate = this.rate(lang);
      speechSynthesis.speak(u);
    }
  },
};
function zhForSpeech(z) {
  return String(z || '')
    .replace(/\b[a-z]+\.\s*/g, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .split(/[；;]/).slice(0, 2).join('，')
    .replace(/、/g, '，');
}

/* ================= word banks ================= */
const Banks = {
  index: [], cache: {}, pending: {}, customIndex: [],
  async loadIndex() {
    try { this.index = await (await fetch('data/banks.json')).json(); } catch (e) { this.index = []; }
    this.customIndex = await DB.get('custombanks', []);
  },
  all() {
    return [...this.index.map(b => ({ ...b, custom: false })), ...this.customIndex.map(b => ({ ...b, custom: true }))];
  },
  meta(id) { return this.all().find(b => b.id === id); },
  // 內建單字庫：index.json 只有單字清單，詳細資料分成每 150 字一個小檔，需要時才下載
  async fetchJson(url, tries = 3) {
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error(r.status);
        return await r.json();
      } catch (e) {
        if (i >= tries - 1) throw e;
        await new Promise(res => setTimeout(res, 800 * (i + 1)));
      }
    }
  },
  async get(id) {
    if (this.cache[id]) return this.cache[id];
    if (this.pending[id]) return this.pending[id];
    const m = this.meta(id);
    if (!m) return null;
    this.pending[id] = (async () => {
      let data;
      if (m.custom) {
        const d = await DB.get('cb:' + id, { words: [] });
        data = { custom: true, words: d.words.map(w => w.w), entries: new Map(d.words.map(w => [w.w, w])) };
      } else {
        const d = await this.fetchJson(m.file);
        data = { custom: false, words: d.words, chunk: d.chunk, base: m.file.replace(/index\.json$/, ''), chunks: {} };
      }
      data.pos = new Map(data.words.map((w, i) => [w, i]));
      data.lpos = new Map(data.words.map((w, i) => [w.toLowerCase(), i]));
      this.cache[id] = data;
      delete this.pending[id];
      return data;
    })();
    try { return await this.pending[id]; } catch (e) { delete this.pending[id]; throw e; }
  },
  async chunkOf(data, i) {
    const k = Math.floor(i / data.chunk);
    if (!data.chunks[k]) data.chunks[k] = this.fetchJson(`${data.base}c${k}.json`).then(d => new Map(d.words.map(w => [w.w, w])));
    try { return await data.chunks[k]; } catch (e) { delete data.chunks[k]; throw e; }
  },
  async entryIn(data, word, lower = false) {
    if (!data) return null;
    const i = (lower ? data.lpos : data.pos).get(lower ? word.toLowerCase() : word);
    if (i === undefined) return null;
    if (data.custom) return data.entries.get(data.words[i]);
    return (await this.chunkOf(data, i)).get(data.words[i]) || null;
  },
  async entry(bankId, word) {
    const hit = await this.entryIn(await this.get(bankId).catch(() => null), word);
    if (hit) return hit;
    for (const m of this.all()) {
      if (m.id === bankId) continue;
      const e = await this.entryIn(await this.get(m.id).catch(() => null), word);
      if (e) return e;
    }
    return null;
  },
  async builtinEntry(word) {
    for (const m of this.index) {
      const e = await this.entryIn(await this.get(m.id).catch(() => null), word, true);
      if (e) return e;
    }
    return null;
  },
  // 背景先下載目前單字庫的其他小檔，之後就能離線使用
  async prefetch(id) {
    const data = await this.get(id).catch(() => null);
    if (!data || data.custom) return;
    for (let i = 0; i < data.words.length; i += data.chunk) {
      if (S.session && S.session.busy) await new Promise(r => setTimeout(r, 1500));
      await this.chunkOf(data, i).catch(() => {});
    }
  },
  lexCache: {},
  lexKey(word) {
    const w = word.toLowerCase();
    return (/[a-z]/.test(w[0] || '') ? w[0] : '_') + (/[a-z]/.test(w[1] || '') ? w[1] : '_');
  },
  // 預先下載卡片上會用到的字典小檔（例句、同義字、反義字）
  prefetchLex(words) {
    for (const w of words) if (w) this.lexFor(w.toLowerCase().replace(/[’']s$/, ''));
  },
  async lexFor(word) {
    const c = this.lexKey(word);
    if (!this.lexCache[c]) this.lexCache[c] = this.fetchJson(`data/lex/${c}.json`).catch(() => ({ lex: {}, forms: {} }));
    return this.lexCache[c];
  },
  async lexLookup(word) {
    const L = await this.lexFor(word);
    if (L.lex[word]) return { w: word, v: L.lex[word] };
    const lem = L.forms[word];
    if (lem) { const L2 = await this.lexFor(lem); if (L2.lex[lem]) return { w: lem, v: L2.lex[lem] }; }
    return null;
  },
};

/* ---------- word lookup for example popups ---------- */
const onlineCache = new Map();
async function lookupWord(tokenRaw) {
  const tok = tokenRaw.toLowerCase().replace(/’/g, "'").replace(/'s$/, '');
  if (NAMES.has(tok) && /^[A-Z]/.test(tokenRaw)) return { w: tokenRaw, z: '（人名）', e: 'a person\'s name' };
  const cands = [tok];
  const stems = [[/ies$/, 'y'], [/ied$/, 'y'], [/ing$/, ''], [/ing$/, 'e'], [/ed$/, ''], [/ed$/, 'e'], [/d$/, ''], [/es$/, ''], [/s$/, ''], [/ly$/, ''], [/er$/, ''], [/est$/, '']];
  for (const [re, rep] of stems) if (re.test(tok)) cands.push(tok.replace(re, rep));
  for (const c of cands) {
    if (!c) continue;
    const hit = await Banks.lexLookup(c);
    if (hit) return { w: hit.w, z: hit.v[0], e: hit.v[1] };
  }
  const on = await lookupOnline(tok);
  if (on && (on.z || on.e)) return { w: tok, z: on.z, e: on.e };
  return { w: tok, z: '（查無資料）', e: '' };
}
async function lookupOnline(word) {
  if (onlineCache.has(word)) return onlineCache.get(word);
  const out = { z: '', e: '', p: '', x: '' };
  try {
    const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
    if (r.ok) {
      const j = await r.json();
      const m = j[0]?.meanings?.[0];
      if (m) {
        out.p = ({ noun: 'n.', verb: 'v.', adjective: 'adj.', adverb: 'adv.', preposition: 'prep.', conjunction: 'conj.', pronoun: 'pron.', interjection: 'int.' })[m.partOfSpeech] || '';
        out.e = m.definitions?.[0]?.definition || '';
      }
      for (const mm of j[0]?.meanings || []) for (const d of mm.definitions || []) if (!out.x && d.example) out.x = d.example;
    }
  } catch (e) { /* offline */ }
  try {
    const r = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(word)}&langpair=en|zh-TW`);
    if (r.ok) {
      const j = await r.json();
      const t = j?.responseData?.translatedText || '';
      if (t && t.toLowerCase() !== word.toLowerCase() && !/MYMEMORY|QUERY LENGTH/i.test(t)) out.z = t;
    }
  } catch (e) { /* offline */ }
  onlineCache.set(word, out);
  return out;
}

/* ================= account data ================= */
const LOG_FIELDS = ['r', 'c', 'nw', 'sec', 'extra'];
// 修復舊版同步留下的壞紀錄：答對數遺失的日子標記 cu=1（答對率計算時略過那天）
function fixLog(log) {
  for (const d of Object.values(log)) {
    if (!Number.isFinite(d.c) && (d.r || 0) > 0) d.cu = 1;
    for (const f of LOG_FIELDS) if (!Number.isFinite(d[f])) d[f] = 0;
  }
  return log;
}
const Store = {
  accounts: [],
  async loadAccounts() { this.accounts = await DB.get('accounts', []); },
  async saveAccounts() { await DB.set('accounts', this.accounts); },
  acc(id) { return this.accounts.find(a => a.id === id); },
};
class Profile {
  constructor(acc) { this.acc = acc; }
  async load() {
    const id = this.acc.id;
    this.prog = await DB.get('prog:' + id, {});
    this.log = fixLog(await DB.get('log:' + id, {}));
    this.sess = await DB.get('sess:' + id, {});
    return this;
  }
  saveProg() { return DB.set('prog:' + this.acc.id, this.prog); }
  saveLog() { return DB.set('log:' + this.acc.id, this.log); }
  saveSess() { return DB.set('sess:' + this.acc.id, this.sess); }
  today() {
    const k = dayKey();
    const d = this.log[k] || (this.log[k] = {});
    for (const f of LOG_FIELDS) if (!Number.isFinite(d[f])) d[f] = 0;
    return d;
  }
  slotKey(slot = currentSlot()) { return `${dayKey()}|${slot.k}`; }
  slotUsed(slot = currentSlot()) { return this.sess[this.slotKey(slot)] || 0; }
  limitSec() { return (this.acc.minutes || 20) * 60; }
  dueList(now = Date.now()) {
    return Object.entries(this.prog).filter(([, p]) => p.d <= now).sort((a, b) => a[1].d - b[1].d);
  }
  counts() {
    const now = Date.now(), end = dayEnd();
    let learned = 0, mastered = 0, dueNow = 0, dueToday = 0;
    for (const p of Object.values(this.prog)) {
      learned++;
      if (p.s >= MASTER_STEP) mastered++;
      if (p.d <= now) dueNow++;
      if (p.d <= end) dueToday++;
    }
    return { learned, mastered, learning: learned - mastered, dueNow, dueToday };
  }
  newCap() { return Infinity; } // 不限制每日新字數
  answer(entry, bankId, g) {
    const now = Date.now();
    let p = this.prog[entry.w];
    const isNew = !p;
    const r = schedule(p, g);
    if (!p) p = this.prog[entry.w] = { b: bankId, s: 0, d: now, n: 0, l: 0, t: now, f: now };
    const ivl = fuzz(r.ivl);
    p.s = r.s; p.e = r.ease; p.ivl = ivl; p.d = now + ivl;
    if (g === 0 && !isNew) p.l += 1;
    p.n += 1; p.t = now;
    const t = this.today();
    t.r++; if (g > 0) t.c++; if (isNew) t.nw++;
    this.saveProg(); this.saveLog();
    Cloud.dirty();
    return p;
  }
}

/* ================= router / state ================= */
const S = { profile: null, view: 'accounts', session: null };
async function go(view, arg) {
  stopTimer();
  if (S.reloadPending && view !== 'study') { location.reload(); return; }
  closePopup();
  S.view = view;
  window.scrollTo(0, 0);
  if (view === 'accounts') return viewAccounts();
  if (view === 'home') return viewHome();
  if (view === 'progress') return viewProgress(arg);
  if (view === 'study') return viewStudy();
  if (view === 'banks') return viewBankManager();
}

/* ================= views: accounts ================= */
async function viewAccounts() {
  S.profile = null;
  await checkAdmin().catch(() => {});
  const accs = Store.accounts;
  const list = await Promise.all(accs.map(async a => {
    const p = await new Profile(a).load();
    const c = p.counts();
    return { a, c };
  }));
  app().innerHTML = `
    <div class="topbar"><h1>📚 單字記憶卡</h1>
      <button class="iconbtn" id="mTheme" title="深色／淺色" aria-label="深色／淺色">🌓</button>
      <button class="iconbtn" id="mVoice" title="語音設定" aria-label="語音設定">🔊</button>
      <button class="iconbtn" id="mBanks" title="單字庫管理" aria-label="單字庫管理">🗂️</button></div>
    ${list.length ? '' : `<div class="empty card">還沒有帳號。<br>${Cloud.user ? '按下方「新增帳號」開始。' : '請先按下方「☁️ 未登入」用 Email 登入，<br>已經在其他裝置建立的帳號會自動出現。'}</div>`}
    ${dupGroups().map(g => `<div class="card dup"><div>⚠️ 有 ${g.length} 個同名帳號「${esc(g[0].name)}」</div>
      <button class="btn" data-merge="${g.map(a => a.id).join(',')}">合併成一個</button></div>`).join('')}
    ${list.map(({ a, c }) => `
      <div class="account">
        <button class="open" data-open="${a.id}">
          <span class="avatar" style="background:${a.color}">${esc(initial(a.name))}</span>
          <span class="grow"><div class="name">${esc(a.name)} ${a.pin ? '🔒' : ''}</div>
          <div class="meta">已學 ${c.learned} 字 · 待複習 ${c.dueNow}</div></span>
        </button>
        <button class="progress-btn" data-prog="${a.id}">學習進度 ›</button>
      </div>`).join('')}
    <button class="btn block" id="addAcc" style="margin-top:6px">＋ 新增帳號</button>
    <button class="btn secondary block" id="cloudBtn" style="margin-top:10px">${cloudLabel()}</button>
    ${IS_ADMIN ? `<button class="btn secondary block" id="imgTool" style="margin-top:10px">🎨 單字圖片工具</button>` : ''}
    <div class="foot">新增帳號前需要先登入雲端；同一個 Email 底下的帳號，在任何裝置登入都看得到。<br>
      <a href="#" id="about">關於與資料來源</a></div>`;
  $('#addAcc').onclick = () => addAccount();
  $$('[data-merge]').forEach(b => b.onclick = () => mergeAccounts(b.dataset.merge.split(',')));
  $('#cloudBtn').onclick = () => cloudDialog();
  if ($('#imgTool')) $('#imgTool').onclick = () => { stopTimer(); viewImgTool(); };
  $('#mBanks').onclick = () => go('banks');
  $('#mVoice').onclick = () => voiceSettings();
  $('#mTheme').onclick = () => themeSettings();
  $('#about').onclick = e => { e.preventDefault(); showAbout(); };
  $$('[data-open]').forEach(b => b.onclick = () => openAccount(b.dataset.open, 'home'));
  $$('[data-prog]').forEach(b => b.onclick = () => openAccount(b.dataset.prog, 'progress'));
}
const normName = n => (n || '').trim().replace(/\s+/g, ' ').toLowerCase();
function dupGroups() {
  const m = new Map();
  for (const a of Store.accounts) { const k = normName(a.name); if (!m.has(k)) m.set(k, []); m.get(k).push(a); }
  return [...m.values()].filter(g => g.length > 1);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
// 新增帳號：必須先登入雲端，並先同步，才看得到其他裝置建立的帳號
async function addAccount() {
  if (!Cloud.user) {
    if (Cloud.wanted() && !Cloud.err) return toast('雲端連線中，請稍候再按一次');
    toast('新增帳號前請先登入雲端');
    return cloudDialog();
  }
  toast('同步中…');
  while (Cloud.busy) await sleep(200);
  await Cloud.sync(true);
  if (Cloud.err) return toast('無法連上雲端，請檢查網路後再試');
  if (S.view === 'accounts') await viewAccounts();
  editAccount();
}
// 合併同名帳號：保留已學最多的那個，其他帳號的紀錄併入後刪除
async function mergeAccounts(ids) {
  const accs = ids.map(id => Store.acc(id)).filter(Boolean);
  if (accs.length < 2) return;
  for (const a of accs) if (a.pin && !(await askPin(a))) return;
  const ps = await Promise.all(accs.map(a => new Profile(a).load()));
  ps.sort((x, y) => Object.keys(y.prog).length - Object.keys(x.prog).length);
  const [T, ...rest] = ps;
  if (!confirm(`把 ${ps.length} 個「${T.acc.name}」合併成一個？\n同一個字兩邊都學過時，保留最近一次作答的進度；學習時間會相加。合併後多出來的帳號會刪除（其他裝置也會一起更新）。`)) return;
  for (const P of rest) {
    for (const [w, p] of Object.entries(P.prog)) {
      const q = T.prog[w];
      if (!q) T.prog[w] = p;
      else if ((p.t || 0) > (q.t || 0)) T.prog[w] = { ...p, f: Math.min(p.f || p.t || 0, q.f || q.t || 0) || p.f };
    }
    for (const [k, v] of Object.entries(P.log)) {
      const l = T.log[k] || (T.log[k] = {});
      for (const [f, n] of Object.entries(v)) l[f] = f === 'cu' ? Math.max(l[f] || 0, n || 0) : (Number(l[f]) || 0) + (Number(n) || 0);
    }
    for (const [k, n] of Object.entries(P.sess)) T.sess[k] = (T.sess[k] || 0) + (n || 0);
  }
  await T.saveProg(); await T.saveLog(); await T.saveSess();
  T.acc.updated = Date.now(); await Store.saveAccounts();
  const tomb = await DB.get('tombstones', {});
  for (const P of rest) { await deleteLocalAccount(P.acc.id); tomb[P.acc.id] = Date.now(); }
  await DB.set('tombstones', tomb);
  toast('已合併');
  if (Cloud.user) { while (Cloud.busy) await sleep(200); await Cloud.sync(true); }
  go('accounts');
}
async function openAccount(id, view) {
  const a = Store.acc(id);
  if (!a) return;
  if (a.pin) {
    const ok = await askPin(a);
    if (!ok) return;
  }
  S.profile = await new Profile(a).load();
  S.progFrom = view === 'progress' ? 'accounts' : 'home';
  go(view);
}
function askPin(a) {
  return new Promise(res => {
    openModal(`<h3>${esc(a.name)} 的密碼</h3>
      <div class="pin">${[0, 1, 2, 3].map(i => `<input inputmode="numeric" maxlength="1" data-i="${i}" aria-label="第 ${i + 1} 碼">`).join('')}</div>
      <button class="btn block secondary" id="pinCancel">取消</button>`);
    const ins = $$('#modal .pin input');
    ins[0].focus();
    ins.forEach((inp, i) => {
      inp.oninput = () => {
        inp.value = inp.value.replace(/\D/g, '').slice(-1);
        if (inp.value && i < 3) ins[i + 1].focus();
        const code = ins.map(x => x.value).join('');
        if (code.length === 4) {
          if (code === a.pin) { closeModal(); res(true); }
          else { ins.forEach(x => x.value = ''); ins[0].focus(); toast('密碼不正確'); }
        }
      };
      inp.onkeydown = e => { if (e.key === 'Backspace' && !inp.value && i > 0) ins[i - 1].focus(); };
    });
    $('#pinCancel').onclick = () => { closeModal(); res(false); };
  });
}
function editAccount(a) {
  const isNew = !a;
  a = a ? { ...a } : { id: uid(), name: '', color: COLORS[Store.accounts.length % COLORS.length], bank: 'a2b1', newPerDay: 20, minutes: 20, pin: '', created: Date.now() };
  openModal(`<h3>${isNew ? '新增帳號' : '帳號設定'}</h3>
    <label class="field"><span>名字</span><input id="fName" maxlength="20" value="${esc(a.name)}" placeholder="例如：小明"></label>
    <div class="field"><span>顏色</span><div class="colors">${COLORS.map(c => `<button data-c="${c}" style="background:${c}" class="${c === a.color ? 'sel' : ''}" aria-label="顏色"></button>`).join('')}</div></div>
    <label class="field"><span>4 位數密碼（可留空）</span><input id="fPin" inputmode="numeric" maxlength="4" value="${esc(a.pin || '')}" placeholder="不設密碼"></label>
    <button class="btn block" id="fSave">儲存</button>
    ${isNew ? '' : `<button class="btn danger block" id="fDel" style="margin-top:10px">刪除帳號</button>`}
    <button class="btn ghost block" id="fCancel" style="margin-top:6px">取消</button>`);
  $$('#modal .colors button').forEach(b => b.onclick = () => { a.color = b.dataset.c; $$('#modal .colors button').forEach(x => x.classList.toggle('sel', x === b)); });
  $('#fCancel').onclick = closeModal;
  $('#fSave').onclick = async () => {
    const name = $('#fName').value.trim();
    const pin = $('#fPin').value.trim();
    if (!name) return toast('請輸入名字');
    if (pin && !/^\d{4}$/.test(pin)) return toast('密碼要是 4 位數字');
    if (Store.accounts.some(x => x.id !== a.id && normName(x.name) === normName(name))) return toast(`「${name}」已經存在，請直接點選那個帳號，或換一個名字`);
    Object.assign(a, { name, pin, updated: Date.now() });
    const i = Store.accounts.findIndex(x => x.id === a.id);
    if (i >= 0) Store.accounts[i] = a; else Store.accounts.push(a);
    await Store.saveAccounts();
    Cloud.dirty();
    if (S.profile && S.profile.acc.id === a.id) S.profile.acc = a;
    closeModal();
    go(S.profile ? 'home' : 'accounts');
  };
  if (!isNew) {
    $('#fDel').onclick = async () => {
      if (!confirm(`確定刪除「${a.name}」？所有學習紀錄都會刪除（已登入雲端時，其他裝置上的這個帳號也會一起刪除），無法復原。`)) return;
      await deleteLocalAccount(a.id);
      const tomb = await DB.get('tombstones', {}); tomb[a.id] = Date.now(); await DB.set('tombstones', tomb);
      Cloud.dirty();
      closeModal(); go('accounts');
    };
  }
}

function pickFile(accept, cb) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = accept;
  inp.onchange = () => inp.files[0] && cb(inp.files[0]);
  inp.click();
}

/* ================= views: home ================= */
async function viewHome() {
  if (Cloud.user && !Cloud.busy && Date.now() - Cloud.lastSync > 2 * MIN) {
    Cloud.sync().then(ch => { if (ch && S.view === 'home' && !S.session) viewHome(); });
  }
  const P = S.profile, a = P.acc;
  const c = P.counts();
  const t = P.today();
  const banks = Banks.all();
  if (!banks.find(b => b.id === a.bank)) a.bank = banks[0]?.id;
  app().innerHTML = `
    <div class="topbar">
      <button class="iconbtn" id="back" aria-label="返回">‹</button>
      <span class="avatar" style="background:${a.color};width:40px;height:40px;font-size:17px">${esc(initial(a.name))}</span>
      <h2>${esc(a.name)}</h2>
      <button class="iconbtn" id="settings" aria-label="設定">⚙️</button>
    </div>
    <button class="btn block" id="start" style="min-height:58px;font-size:19px;margin-bottom:14px">開始學習</button>
    <div class="card stats">
      <div class="stat"><b>${c.dueNow}</b><span>待複習</span></div>
      <div class="stat"><b>${t.nw}</b><span>今日新學</span></div>
      <div class="stat"><b>${c.mastered}</b><span>已熟記</span></div>
    </div>
    <div class="section-title">選擇要背的單字庫</div>
    <div id="bankList">${banks.map(b => `
      <button class="bank-opt ${b.id === a.bank ? 'sel' : ''}" data-bank="${b.id}">
        <span class="radio"></span>
        <span class="grow"><div class="t">${esc(b.name)} ${b.custom ? '<span class="small muted">（自訂）</span>' : ''}</div>
        <div class="d">${esc(b.desc || '')} · ${b.count} 字</div></span>
      </button>`).join('')}</div>
    <div class="row" style="margin-top:6px">
      <button class="btn secondary grow" id="toProg">📈 學習進度</button>
      <button class="btn secondary grow" id="toBanks">🗂️ 匯入單字</button>
    </div>`;
  $('#back').onclick = () => go('accounts');
  $('#settings').onclick = () => editAccount(a);
  $('#toProg').onclick = () => { S.progFrom = 'home'; go('progress'); };
  $('#toBanks').onclick = () => go('banks');
  const st = $('#start'); if (st) st.onclick = () => { Speech.unlock(); go('study'); };
  $$('[data-bank]').forEach(b => b.onclick = async () => {
    a.bank = b.dataset.bank;
    a.updated = Date.now();
    await Store.saveAccounts();
    Cloud.dirty();
    $$('[data-bank]').forEach(x => x.classList.toggle('sel', x === b));
  });
}

/* ================= views: study ================= */
let timerId = null;
function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } if (S.session) S.profile?.saveSess(); }

async function viewStudy() {
  const P = S.profile;
  S.session = { cur: null, side: 'A', last: null, stats: { r: 0, c: 0, nw: 0 }, secs: 0, newPtr: 0 };
  app().innerHTML = `
    <div class="topbar" style="margin-bottom:8px">
      <button class="iconbtn" id="quit" aria-label="結束">✕</button>
      <h2 style="font-size:17px">${esc(P.acc.name)}</h2>
    </div>
    <div class="queueinfo" id="qinfo"></div>
    <div class="study" id="stage"></div>`;
  $('#quit').onclick = () => finishSession(true);
  timerId = setInterval(tick, 1000);
  await nextCard();
}
function tick() {
  // 只記錄學習時間（給學習進度頁用），不再限制時間
  const P = S.profile, ss = S.session;
  if (!ss || document.visibilityState !== 'visible') return;
  ss.secs++;
  P.today().sec = (P.today().sec || 0) + 1;
  if (ss.secs % 10 === 0) P.saveLog();
  if (ss.side === 'W') updateWaiting();
}
function updateQueueInfo() {
  const P = S.profile, el = $('#qinfo');
  if (!el) return;
  const due = P.dueList().length;
  el.innerHTML = `<span>待複習 <b>${due}</b></span><span>今日新學 <b>${P.today().nw}</b></span><span>本次已答 <b>${S.session.stats.r}</b></span>`;
}
async function pickNew() {
  // 新字從目前單字庫中「還沒學過」的字隨機挑選
  const P = S.profile;
  const bank = await Banks.get(P.acc.bank);
  if (!bank) return null;
  const left = bank.words.filter(w => !P.prog[w]);
  if (!left.length) return null;
  const w = left[Math.floor(Math.random() * left.length)];
  return Banks.entryIn(bank, w);
}
async function nextCard() {
  const P = S.profile, ss = S.session;
  closePopup();
  ss.busy = true;
  // 下載資料超過 0.3 秒就顯示「載入中」
  const loadTimer = setTimeout(() => {
    const st = $('#stage');
    if (st && ss.busy) st.innerHTML = `<div class="flash"><div class="waiting"><div style="font-size:38px">⏳</div><div>載入單字中…</div><div class="small muted">第一次使用或網路較慢時需要幾秒鐘，下載過的單字之後就不用再等。</div></div></div>`;
  }, 300);
  try {
    ss.skip ||= new Set();
    const now = Date.now();
    let due = P.dueList(now).filter(([w]) => !ss.skip.has(w));
    // avoid showing the same card twice in a row when another one is waiting
    if (due.length > 1 && ss.last && due[0][0] === ss.last) due = [due[1], due[0], ...due.slice(2)];
    let entry = null, bankId = null, kind = '';
    while (due.length && !entry) {
      const [w, p] = due.shift();
      entry = await Banks.entry(p.b, w);
      bankId = p.b; kind = 'review';
      if (!entry) ss.skip.add(w); // 找不到這個字（例如自訂單字庫已刪除）：這次先跳過，不刪除紀錄
    }
    if (!entry && P.today().nw < P.newCap()) {
      entry = await pickNew();
      bankId = P.acc.bank; kind = 'new';
    }
    ss.busy = false;
    clearTimeout(loadTimer);
    if (S.session !== ss) return;
    if (!entry) return showWaiting();
    ss.cur = { entry, bankId, kind };
    ss.side = 'A';
    updateQueueInfo();
    renderFront();
    if (!ss.prefetched) { ss.prefetched = true; Banks.prefetch(P.acc.bank); }
  } catch (e) {
    ss.busy = false;
    clearTimeout(loadTimer);
    console.error(e);
    const st = $('#stage');
    if (st) {
      st.innerHTML = `<div class="flash"><div class="waiting"><div style="font-size:38px">📶</div><div>單字資料下載失敗，請檢查網路。</div><button class="btn" id="retry">重試</button></div></div>`;
      $('#retry').onclick = () => nextCard();
    }
  }
}
// 新字和剛學的字（上次間隔不到 1 小時）在 A 面顯示例句幫助理解；記得比較久的字只顯示單字，真正測試是否記得
function showSentenceFor(p) {
  if (!p) return true;
  const last = p.ivl || intervalFor(Math.max(0, (p.s || 1) - 1));
  return last < HOUR;
}
function renderFront(again) {
  // again = 從 B 面回到 A 面再看一次（已經作答過，不能再作答）
  const { entry, kind } = S.session.cur;
  if (again) S.session.side = 'A2';
  const p = S.profile.prog[entry.w];
  // 記錄這次 A 面有沒有隱藏例句：若隱藏了又答「不會／模糊」，B 面要把例句補回來
  if (!again) S.session.hidSent = !!entry.x && !showSentenceFor(p);
  const tag = kind === 'new' ? '<span class="tag new">新字</span>'
    : `<span class="tag review">複習 · 第 ${(p?.s || 0) + 1} 關</span>`;
  $('#stage').innerHTML = `
    <div class="flash">
      ${tag}
      <div class="front">
        <div class="phon hidden" id="phon"></div>
        ${entry.x && showSentenceFor(p)
          ? `<div class="sent" id="sent">${tokenizeExample(entry.x, entry.w, entry.xw)}</div>
        <div class="pos">${esc(entry.p)}</div>
        <div class="hint">點<b style="color:var(--hl)">彩色單字</b>聽發音 · <button class="linkbtn" id="saySent">🔊 聽整句</button> · 點其他字看意思</div>`
          : `<button class="word" id="sayWord">${esc(entry.w)}</button>
        <div class="pos">${esc(entry.p)}</div>
        <div class="hint">🔊 點單字聽發音</div>`}
      </div>
      ${again ? `<div class="navrow">
        <button class="btn secondary" id="toB">B 面 ›</button>
        <button class="btn" id="next">下一張 ›</button>
      </div>` : `<div class="answer">${GRADES.map(G => `
        <button class="${G.cls}" data-g="${G.g}" aria-label="${G.label}">${G.sym}<small>${G.label}</small><em>${fmtIvl(schedule(p, G.g).ivl)}</em></button>`).join('')}
      </div>`}
    </div>`;
  if ($('#sayWord')) { $('#sayWord').onclick = () => Speech.say([[entry.w, 'en']]); fitWord($('#sayWord'), 22); }
  fillPhon(entry);
  if ($('#sent')) {
    $$('#sent .tk').forEach(t => t.onclick = e => {
      e.stopPropagation();
      if (t.classList.contains('hit')) { closePopup(); Speech.say([[entry.w, 'en']]); }
      else showPopup(t);
    });
    $('#saySent').onclick = e => { e.stopPropagation(); Speech.say([[entry.x, 'en']]); };
  }
  if (Pics.has(entry.w)) Pics.get(entry.w);
  else if (Pics.pg(entry)) { const pre = new Image(); pre.src = pictoUrl(entry.pg); }
  setTimeout(() => Banks.prefetchLex([...(entry.x || '').match(/[A-Za-z]+(?:[’'][A-Za-z]+)?/g) || [], ...(entry.sy || []), ...(entry.an || [])]), 400);
  if (again) {
    $('#toB').onclick = () => { S.session.side = 'B'; renderBack(); };
    $('#next').onclick = () => nextCard();
    return;
  }
  setTimeout(() => { if (S.session?.cur?.entry === entry && S.session.side === 'A') Speech.say([[entry.w, 'en']]); }, 150);
  $$('.answer [data-g]').forEach(b => b.onclick = () => answer(+b.dataset.g));
}
// 自然發音：拼讀圖（每個字母組合畫底線）＋「發音」按鈕：依序唸音素、亮燈，最後用系統語音唸整字
// 拆字資料和音素錄音來自自然發音查詢網站；查不到的字（縮寫等）維持原本的樣子
function fillPhon(entry) {
  if (!window.Phon) return;
  Phon.find(entry.w).then(E => {
    const box = $('#phon');
    if (!E || !box || S.session?.cur?.entry !== entry || box.dataset.w === entry.w) return;
    box.dataset.w = entry.w;
    box.innerHTML = `<div class="pword" id="pword" role="button" aria-label="${esc(entry.w)}"></div>
      <button class="pbtn" id="pplay"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>發音</button>`;
    box.classList.remove('hidden');
    // 只顯示單字的卡片：拼讀圖取代原本的大字（點一下一樣唸整字）
    if ($('#sayWord')) $('#sayWord').classList.add('hidden');
    E.btn = $('#pplay');
    Phon.show($('#pword'), E);
    $('#pword').onclick = e => { e.stopPropagation(); closePopup(); Speech.say([[entry.w, 'en']]); };
    E.btn.onclick = e => { e.stopPropagation(); closePopup(); Phon.play(E); };
  }).catch(e => console.error(e));
}
function answer(g) {
  const P = S.profile, ss = S.session;
  if (window.Phon) Phon.stop();
  if (!ss.cur || ss.side !== 'A') return;
  const { entry, bankId, kind } = ss.cur;
  P.answer(entry, bankId, g);
  ss.stats.r++; if (g > 0) ss.stats.c++; if (kind === 'new') ss.stats.nw++;
  ss.last = entry.w;
  if (g >= 2) return nextCard();
  // 不會、模糊：翻到 B 面，念出單字和中文
  ss.side = 'B';
  ss.grade = g;
  renderBack();
  Speech.say([[entry.w, 'en'], [zhForSpeech(entry.z), 'zh']]);
}
const TOPICS = { time: '時間', family: '家人', people: '人與社會', body: '身體', health: '健康', food: '食物與飲料', home: '居家', clothes: '衣物配件', school: '學校與學習', work: '工作與職業', money: '金錢', shopping: '購物', city: '城市與地方', transport: '交通', travel: '旅行', nature: '自然', weather: '天氣與季節', animals: '動物', sports: '運動', fun: '休閒娛樂', media: '媒體與科技', communication: '溝通', feelings: '心情與感受', describe: '描述人事物', colors: '顏色', numbers: '數字', quantity: '數量', shapes: '形狀', position: '位置與方向', movement: '移動', actions: '日常動作', thinking: '思考', society: '社會與政府', science: '科學' };
function tokenizeExample(x, headword, xw) {
  if (xw?.length) headword = xw.join(' ');
  const hw = headword.toLowerCase();
  const parts = hw.split(/\s+/);
  const pre = hw.slice(0, Math.max(3, hw.length - 2));
  const toks = [];
  const re = /[A-Za-z]+(?:[’'][A-Za-z]+)?/g;
  let m;
  while ((m = re.exec(x))) toks.push({ t: m[0], i: m.index, hit: false });
  if (parts.length > 1) {
    for (let i = 0; i + parts.length <= toks.length; i++) {
      if (parts.every((p, j) => toks[i + j].t.toLowerCase() === p)) parts.forEach((_, j) => toks[i + j].hit = true);
    }
  } else {
    for (const k of toks) { const lm = k.t.toLowerCase(); k.hit = lm === hw || (lm.startsWith(pre) && lm.length <= hw.length + 4); }
  }
  let out = '', pos = 0;
  for (const k of toks) {
    out += esc(x.slice(pos, k.i)) + `<span class="tk${k.hit ? ' hit' : ''}" data-t="${esc(k.t)}">${esc(k.t)}</span>`;
    pos = k.i + k.t.length;
  }
  return out + esc(x.slice(pos));
}
function renderBack() {
  const { entry } = S.session.cur;
  const zhParts = String(entry.z || '').split('；').map(s => {
    const m = s.match(/^([a-z]+\.)\s*(.*)$/);
    return m ? `<span class="muted" style="font-size:15px">${m[1]}</span> ${esc(m[2])}` : esc(s);
  }).join('<br>');
  $('#stage').innerHTML = `
    <div class="flash">
      ${S.session.grade === 1 ? '<span class="tag new">再確認一下</span>' : '<span class="tag bad">再記一次</span>'}
      <div class="back" style="margin-top:10px">
        ${Pics.has(entry.w) ? `<div class="pic photo" aria-hidden="true"><img id="picImg" alt=""></div>`
          : Pics.pg(entry) ? `<div class="pic photo" aria-hidden="true"><img id="pgImg" alt="" src="${pictoUrl(entry.pg)}"></div>`
          : entry.em ? `<div class="pic" aria-hidden="true">${entry.em}</div>` : ''}
        <div class="head"><button class="w" id="sayWord">${esc(entry.w)} <span style="font-size:22px">🔊</span></button>
          <span class="pos">${esc(entry.p)}</span>${entry.ph ? `<span class="ph">/${esc(entry.ph)}/</span>` : ''}</div>
        <div class="blk"><div class="lab">中文解釋</div><div class="zh">${zhParts || '—'}</div></div>
        <div class="blk"><div class="lab">ENGLISH</div><div class="en">${esc(entry.e || '—')}</div></div>
        ${S.session.hidSent && entry.x ? `<div class="blk"><div class="lab">例句 <button class="linkbtn" id="sayBSent" style="font-size:13px;padding:0;letter-spacing:0">🔊 聽整句</button></div><div class="example" id="bSent">${tokenizeExample(entry.x, entry.w, entry.xw)}</div></div>` : ''}
        ${entry.co?.length ? `<div class="blk"><div class="lab">常用搭配</div><div class="colls">${entry.co.map(c => `<button class="chip col" data-say="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>` : ''}
        ${entry.pr?.length ? `<div class="blk"><div class="lab">片語</div>${entry.pr.map(([t, z]) => `<button class="phr" data-say="${esc(t)}"><b>${esc(t)}</b>${z ? `<span>${esc(z)}</span>` : ''}</button>`).join('')}</div>` : ''}
        ${entry.tg?.length ? `<div class="blk"><div class="lab">主題字群・${esc(TOPICS[entry.tp] || entry.tp)}</div><div class="colls">${entry.tg.map(w => `<button class="chip tg" data-t="${esc(w)}">${esc(w)}</button>`).join('')}</div></div>` : ''}
        ${(entry.sy?.length || entry.an?.length) ? `<div class="blk synant">
          ${entry.sy?.length ? `<div class="sa"><span class="lab">同義字</span>${entry.sy.map(w => `<button class="chip syn" data-t="${esc(w)}">${esc(w)}</button>`).join('')}</div>` : ''}
          ${entry.an?.length ? `<div class="sa"><span class="lab">反義字</span>${entry.an.map(w => `<button class="chip ant" data-t="${esc(w)}">${esc(w)}</button>`).join('')}</div>` : ''}
        </div>` : ''}
        ${entry.mo?.length ? `<div class="blk"><div class="lab">字首・字根・字尾</div><div class="morph">${entry.mo.map(([t, m, z], i) =>
          `${i ? '<span class="plus">+</span>' : ''}<span class="mo ${t}"><b>${t === 's' ? '-' : ''}${esc(m)}${t === 'p' ? '-' : ''}</b><small>${t === 'p' ? '字首' : t === 's' ? '字尾' : '字根'}${z ? ' · ' + esc(z.split('；')[0]) : ''}</small></span>`).join('')}</div></div>` : ''}
        <div class="navrow nextbtn">
          <button class="btn secondary" id="toA">‹ A 面</button>
          <button class="btn" id="next">下一張 ›</button>
        </div>
      </div>
    </div>`;
  $('#sayWord').onclick = () => Speech.say([[entry.w, 'en'], [zhForSpeech(entry.z), 'zh']]);
  const bw = $('#sayWord'); bw.dataset.text = entry.w + ' 🔊'; fitBackWord(bw);
  $('#next').onclick = () => nextCard();
  $('#toA').onclick = () => { closePopup(); renderFront(true); };
  if (Pics.has(entry.w)) Pics.get(entry.w).then(d => { const im = $('#picImg'); if (im && d) im.src = d; else if (im) im.parentElement.remove(); });
  if (IS_ADMIN && $('.back .pic')) {
    const bad = document.createElement('button');
    bad.className = 'linkbtn'; bad.style.cssText = 'position:absolute;top:66px;right:0;font-size:12px;color:var(--bad)';
    bad.textContent = '✕ 圖不對';
    bad.onclick = async e => {
      e.stopPropagation();
      if (!confirm(`隱藏「${entry.w}」這張圖？所有人都不會再看到，這個字會改列入 ChatGPT 畫圖清單。`)) return;
      try {
        const { fs } = await Cloud.load();
        const id = imgId(entry.w);
        await fs.setDoc(fs.doc(Cloud.db, 'meta', 'imageIndex'), { block: fs.arrayUnion(id), ids: fs.arrayRemove(id) }, { merge: true });
        Pics.block.add(id); Pics.set.delete(id);
        try { localStorage.removeItem('picIndex'); } catch (er) {}
        $('.back .pic')?.remove(); bad.remove(); toast('已隱藏這張圖');
      } catch (er) { toast('失敗：請用管理者 Google 帳號登入'); }
    };
    $('.back').appendChild(bad);
  }
  const pgi = $('#pgImg');
  if (pgi) pgi.onerror = () => { const box = pgi.parentElement; if (entry.em) { box.className = 'pic'; box.textContent = entry.em; } else box.remove(); };
  $$('.synant .chip, .chip.tg').forEach(t => t.onclick = e => { e.stopPropagation(); showPopup(t); });
  if ($('#bSent')) {
    $$('#bSent .tk').forEach(t => t.onclick = e => { e.stopPropagation(); showPopup(t); });
    $('#sayBSent').onclick = e => { e.stopPropagation(); closePopup(); Speech.say([[entry.x, 'en']]); };
  }
  $$('[data-say]').forEach(t => t.onclick = e => { e.stopPropagation(); Speech.say([[t.dataset.say.replace(/\.\.\./g, ''), 'en']]); });
}

/* ---------- 長單字自動縮小字級，不在字中間斷行 ---------- */
function fitWord(el, minPx = 20) {
  if (!el) return;
  el.style.fontSize = '';
  const box = el.parentElement;
  let size = parseFloat(getComputedStyle(el).fontSize);
  // 量最長的一個字（片語可以在空白處換行，但單一個字不可以被拆開）
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:inherit;letter-spacing:inherit';
  el.appendChild(probe);
  const longest = (el.dataset.text || el.textContent).split(/\s+/).sort((a, b) => b.length - a.length)[0] || '';
  probe.textContent = longest;
  const avail = box.clientWidth - 32;
  while (size > minPx && probe.offsetWidth > avail) { size -= 2; el.style.fontSize = size + 'px'; }
  probe.remove();
}

function fitBackWord(el) {
  // B 面：單字要放在圖片左邊的空間裡
  el.style.fontSize = '';
  const head = el.parentElement;
  const avail = head.clientWidth - parseFloat(getComputedStyle(head).paddingRight || 0) - 8;
  let size = parseFloat(getComputedStyle(el).fontSize);
  el.style.whiteSpace = 'nowrap';
  while (size > 20 && el.offsetWidth > avail) { size -= 2; el.style.fontSize = size + 'px'; }
  el.style.whiteSpace = '';
}

/* ---------- popup ---------- */
let popupEl = null, popupFor = null;
async function showPopup(tokEl) {
  closePopup();
  popupFor = tokEl;
  tokEl.classList.add('on');
  const word = tokEl.dataset.t;
  Speech.say([[word, 'en']]);
  popupEl = document.createElement('div');
  popupEl.className = 'popup';
  popupEl.innerHTML = `<div class="pw">${esc(word)}</div><div class="pz">查詢中…</div>`;
  document.body.appendChild(popupEl);
  placePopup();
  const cur = S.session?.cur?.entry;
  const info = cur && tokEl.classList.contains('hit') ? { w: cur.w, z: zhForSpeech(cur.z), e: cur.e } : await lookupWord(word);
  if (popupFor !== tokEl || !popupEl) return;
  const lemma = info.w && info.w.toLowerCase() !== word.toLowerCase() ? `<small>← ${esc(info.w)}</small>` : '';
  popupEl.innerHTML = `<div class="pw">${esc(word)}${lemma}</div><div class="pz">${esc(info.z || '')}</div>${info.e ? `<div class="pe">${esc(info.e)}</div>` : ''}`;
  placePopup();
}
function placePopup() {
  if (!popupEl || !popupFor) return;
  const r = popupFor.getBoundingClientRect();
  const pw = popupEl.offsetWidth, ph = popupEl.offsetHeight;
  let left = r.left + r.width / 2 - pw / 2;
  left = Math.max(12, Math.min(left, window.innerWidth - pw - 12));
  let top = r.top - ph - 12;
  popupEl.classList.toggle('below', top < 8);
  if (top < 8) top = r.bottom + 12;
  popupEl.style.left = left + 'px';
  popupEl.style.top = top + 'px';
  popupEl.style.setProperty('--ax', (r.left + r.width / 2 - left) + 'px');
}
function closePopup() {
  if (popupEl) popupEl.remove();
  popupEl = null;
  if (popupFor) popupFor.classList.remove('on');
  popupFor = null;
}
document.addEventListener('click', e => { if (popupEl && !popupEl.contains(e.target)) closePopup(); });
document.addEventListener('touchmove', () => closePopup(), { passive: true });
window.addEventListener('scroll', () => closePopup(), { passive: true });
window.addEventListener('resize', () => closePopup());

/* ---------- waiting / finish ---------- */
function soonestLearning() {
  const P = S.profile;
  let best = null;
  for (const [w, p] of Object.entries(P.prog)) if (!best || p.d < best[1].d) best = [w, p];
  return best;
}
async function showWaiting() {
  const ss = S.session;
  ss.side = 'W';
  ss.cur = null;
  updateQueueInfo();
  const bk = await Banks.get(S.profile.acc.bank).catch(() => null);
  const bankLeft = bk ? bk.words.some(w => !S.profile.prog[w]) : false;
  const nx = soonestLearning();
  const P = S.profile;
  $('#stage').innerHTML = `
    <div class="flash"><div class="waiting">
      <div style="font-size:42px">☕</div>
      <div id="wMsg"></div>
      <div class="big" id="wCount"></div>
      ${!bankLeft ? `<div class="small muted">這個單字庫的新字都學過了，可以在首頁換一個單字庫。</div>` : ''}
      <button class="btn ghost" id="endNow">結束這次學習</button>
    </div></div>`;
  ss.waitNext = nx;
  updateWaiting();
  $('#endNow').onclick = () => finishSession(true);
}
function updateWaiting() {
  const ss = S.session, nx = ss.waitNext;
  const msg = $('#wMsg'), cnt = $('#wCount');
  if (!msg) return;
  if (!nx) { msg.textContent = '目前沒有要複習的字。'; cnt.textContent = ''; return; }
  const ms = nx[1].d - Date.now();
  if (ms <= 0) return nextCard();
  if (ms > 10 * MIN) {
    msg.innerHTML = `下一張複習卡要 ${fmtDur(ms)} 後才到期。`;
    cnt.textContent = '';
  } else {
    msg.innerHTML = `下一張複習卡「${esc(nx[0])}」<br>倒數`;
    cnt.textContent = fmtClock(ms / 1000);
  }
}
function finishSession(manual) {
  const P = S.profile, ss = S.session;
  stopTimer();
  closePopup();
  if (!ss) return go('home');
  P.saveSess(); P.saveLog();
  Cloud.sync(true);
  const st = ss.stats;
  const rate = st.r ? Math.round(st.c / st.r * 100) : 0;
  const mins = Math.max(1, Math.round(ss.secs / 60));
  S.session = null;
  app().innerHTML = `
    <div class="topbar"><h2>本次學習結束</h2></div>
    <div class="card" style="text-align:center">
      <div style="font-size:54px">${rate >= 80 ? '🌟' : rate >= 50 ? '👍' : '💪'}</div>
      <div class="stats" style="margin-top:10px">
        <div class="stat"><b>${st.r}</b><span>答題數</span></div>
        <div class="stat"><b>${rate}%</b><span>答對率</span></div>
        <div class="stat"><b>${st.nw}</b><span>新字</span></div>
      </div>
      <div class="muted small" style="margin-top:12px">本次學習約 ${mins} 分鐘</div>
    </div>
    <button class="btn block" id="home">回到首頁</button>
    <button class="btn secondary block" id="prog" style="margin-top:10px">看學習進度</button>`;
  $('#home').onclick = () => go('home');
  $('#prog').onclick = () => { S.progFrom = 'home'; go('progress'); };
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' && S.profile) { S.profile.saveSess(); S.profile.saveLog(); }
  // v64：離開 App 時先下載合併再上傳（以前只上傳，會把另一台裝置剛傳的進度整桶蓋掉）
  if (document.visibilityState !== 'visible' && Cloud.user) Cloud.sync(true, S.profile && S.session ? S.profile.acc.id : undefined).catch(() => {});
});

/* ================= views: progress ================= */
async function viewProgress() {
  const P = S.profile, a = P.acc;
  const c = P.counts();
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const k = dayKey(Date.now() - i * DAY);
    days.push({ k, d: P.log[k] || { r: 0, c: 0, nw: 0, sec: 0 } });
  }
  const maxR = Math.max(5, ...days.map(x => x.d.r));
  // streak
  let streak = 0;
  for (let i = 0; i < 400; i++) {
    const k = dayKey(Date.now() - i * DAY);
    if (P.log[k] && P.log[k].r > 0) streak++;
    else if (i > 0) break;
  }
  // forecast next 7 days
  const fc = [];
  const base = dayEnd() - DAY;
  for (let i = 0; i < 7; i++) fc.push(0);
  for (const p of Object.values(P.prog)) {
    const idx = Math.max(0, Math.floor((p.d - base) / DAY));
    if (idx < 7) fc[idx]++;
  }
  const maxF = Math.max(5, ...fc);
  const totalR = Object.values(P.log).reduce((s, d) => s + (d.r || 0), 0);
  const okDays = Object.values(P.log).filter(d => !d.cu);
  const rateR = okDays.reduce((s, d) => s + (d.r || 0), 0);
  const totalC = okDays.reduce((s, d) => s + (d.c || 0), 0);
  const totalSec = Object.values(P.log).reduce((s, d) => s + (d.sec || 0), 0);
  app().innerHTML = `
    <div class="topbar">
      <button class="iconbtn" id="back" aria-label="返回">‹</button>
      <span class="avatar" style="background:${a.color};width:40px;height:40px;font-size:17px">${esc(initial(a.name))}</span>
      <h2>${esc(a.name)} 的學習進度</h2>
    </div>
    <div class="card stats">
      <div class="stat"><b>${c.learned}</b><span>學過的字</span></div>
      <div class="stat"><b>${c.mastered}</b><span>已熟記（≥6 天）</span></div>
      <div class="stat"><b>${streak}</b><span>連續天數</span></div>
    </div>
    <div class="card">
      <div class="kv"><span>今天到期要複習</span><b>${c.dueToday}</b></div>
      <div class="kv"><span>學習中（未滿 6 天）</span><b>${c.learning}</b></div>
      <div class="kv"><span>累計答題 / 答對率</span><b>${totalR} / ${rateR ? Math.round(totalC / rateR * 100) + '%' : '—'}</b></div>
      <div class="kv"><span>累計學習時間</span><b>${Math.round(totalSec / 60)} 分鐘</b></div>
      <div class="kv"><span>今天學習時間</span><b>${Math.round((P.today().sec || 0) / 60)} 分鐘</b></div>
    </div>
    <div class="section-title">最近 14 天答題數</div>
    <div class="card"><div class="chart">${days.map(x => `<div class="col"><em>${x.d.r || ''}</em><i style="height:${x.d.r / maxR * 85}%"></i><span>${+x.k.slice(8)}</span></div>`).join('')}</div></div>
    <div class="section-title">未來 7 天要複習的字</div>
    <div class="card"><div class="chart">${fc.map((n, i) => `<div class="col"><em>${n || ''}</em><i style="height:${n / maxF * 85}%;background:var(--warn)"></i><span>${i === 0 ? '今' : '+' + i}</span></div>`).join('')}</div></div>
    <div class="section-title">各單字庫進度</div>
    <div class="card" id="bankProg"><div class="muted small">計算中…</div></div>
    <div class="section-title">依複習間隔分組的字數</div>
    <div class="card" id="stepProg"></div>`;
  $('#back').onclick = () => go(S.progFrom === 'accounts' ? 'accounts' : 'home');
  // 依目前間隔分組
  const groups = [['1 分鐘內', MIN], ['1 小時內', HOUR], ['1 天內', DAY], ['1–6 天', 6 * DAY + HOUR], ['1–2 週', 15 * DAY], ['2 週–1 個月', 31 * DAY], ['1–3 個月', 93 * DAY], ['3 個月以上', Infinity]];
  const hist = groups.map(() => 0);
  for (const p of Object.values(P.prog)) {
    const iv = p.ivl || intervalFor(Math.max(0, p.s - 1));
    hist[groups.findIndex(([, lim]) => iv < lim)]++;
  }
  const stepRows = groups.map(([lab], i) => hist[i] ? `<div class="kv"><span>${lab}</span><b>${hist[i]}</b></div>` : '').filter(Boolean);
  $('#stepProg').innerHTML = stepRows.join('') || '<div class="muted small">還沒有資料</div>';
  // bank progress (load lazily)
  const rows = [];
  for (const b of Banks.all()) {
    const data = await Banks.get(b.id).catch(() => null);
    if (!data) continue;
    let learned = 0, mastered = 0;
    for (const w of data.words) { const p = P.prog[w]; if (p) { learned++; if (p.s >= MASTER_STEP) mastered++; } }
    rows.push(`<div style="margin-bottom:12px"><div class="row"><b class="grow" style="font-size:15px">${esc(b.name)}</b><span class="small muted">${learned} / ${data.words.length}</span></div>
      <div class="bar"><i style="width:${data.words.length ? learned / data.words.length * 100 : 0}%"></i></div>
      <div class="small muted">已熟記 ${mastered} 字</div></div>`);
    const el = $('#bankProg'); if (!el) return; el.innerHTML = rows.join('');
  }
}

/* ================= views: bank manager / CSV import ================= */
async function viewBankManager() {
  const custom = Banks.customIndex;
  app().innerHTML = `
    <div class="topbar"><button class="iconbtn" id="back" aria-label="返回">‹</button><h2>單字庫管理</h2></div>
    <div class="section-title">內建單字庫（新字隨機出題）</div>
    ${Banks.index.map(b => `<div class="card" style="padding:12px 14px"><b>${esc(b.name)}</b><div class="small muted">${esc(b.desc)} · ${b.count} 字</div></div>`).join('')}
    <div class="section-title">自訂單字庫（所有帳號共用；登入雲端後會同步到其他裝置）</div>
    ${custom.length ? custom.map(b => `<div class="card row" style="padding:12px 14px"><div class="grow"><b>${esc(b.name)}</b><div class="small muted">${b.count} 字 · ${new Date(b.created).toLocaleDateString()}</div></div><button class="btn danger" data-del="${b.id}" style="min-height:40px">刪除</button></div>`).join('') : '<div class="card muted small">還沒有自訂單字庫。</div>'}
    <div class="card">
      <b>匯入 CSV 單字表</b>
      <p class="small muted" style="margin:6px 0 10px">每行一個字。欄位順序：<code>word, pos, 中文, English, 例句</code>。只填第一欄單字也可以，缺少的中文解釋、英文解釋和例句會自動補上（先查內建字庫；查不到時連網查詢）。</p>
      <label class="field"><span>單字庫名稱</span><input id="cbName" placeholder="例如：第 3 課單字"></label>
      <div class="row"><button class="btn grow" id="csv">選擇 CSV 檔</button><button class="btn secondary" id="tpl">下載範本</button></div>
      <div class="log hidden" id="impLog" style="margin-top:12px"></div>
    </div>
`;
  $('#back').onclick = () => go(S.profile ? 'home' : 'accounts');
  $('#tpl').onclick = () => {
    const csv = '﻿word,pos,中文,English,例句\nabandon,v.,放棄、拋棄,to leave someone or something forever,He never abandoned his dream.\ncurious,adj.,,,\nvolcano,,,,\n';
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const l = document.createElement('a'); l.href = url; l.download = '單字表範本.csv'; document.body.appendChild(l); l.click(); l.remove();
  };
  $('#csv').onclick = () => pickFile('.csv,text/csv,text/plain', importCsv);
  $$('[data-del]').forEach(b => b.onclick = async () => {
    const m = Banks.meta(b.dataset.del);
    if (!confirm(`刪除「${m.name}」？已學的進度會保留在帳號裡，但這些字不會再出現。`)) return;
    Banks.customIndex = Banks.customIndex.filter(x => x.id !== m.id);
    await DB.set('custombanks', Banks.customIndex);
    await DB.del('cb:' + m.id);
    delete Banks.cache[m.id];
    const bt = await DB.get('bankTombstones', {}); bt[m.id] = Date.now(); await DB.set('bankTombstones', bt);
    Cloud.dirty();
    go('banks');
  });
}
function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',' || ch === '\t') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.map(r => r.map(c => c.trim())).filter(r => r[0]);
}
async function importCsv(file) {
  const name = ($('#cbName').value || file.name.replace(/\.[^.]+$/, '')).trim();
  const log = $('#impLog');
  log.classList.remove('hidden');
  const say = m => { log.innerHTML += esc(m) + '<br>'; log.scrollTop = 1e9; };
  let rows = parseCsv(await file.text());
  if (rows.length && /^(word|單字|英文)$/i.test(rows[0][0])) rows = rows.slice(1);
  if (!rows.length) return say('檔案裡沒有單字。');
  say(`讀到 ${rows.length} 個字，正在補齊資料…`);
  // built-in lookup table
  const words = [], seen = new Set();
  let online = 0, missing = 0;
  for (const r of rows) {
    const w = r[0];
    if (seen.has(w.toLowerCase())) continue;
    seen.add(w.toLowerCase());
    const e = { w, p: r[1] || '', ph: '', z: r[2] || '', e: r[3] || '', x: r[4] || '', xz: '' };
    const b = await Banks.builtinEntry(w).catch(() => null);
    if (b) {
      e.p ||= b.p; e.ph = b.ph; e.z ||= b.z; e.e ||= b.e;
      if (!e.x) { e.x = b.x; e.xz = b.xz; }
    }
    if (!e.z || !e.e || !e.x) {
      const lx = await Banks.lexLookup(w.toLowerCase());
      if (lx) { e.z ||= lx.v[0]; e.e ||= lx.v[1]; }
    }
    if (!e.z || !e.e || !e.x) {
      const on = await lookupOnline(w);
      online++;
      e.z ||= on.z; e.e ||= on.e; e.p ||= on.p;
      if (!e.x && on.x) e.x = on.x[0].toUpperCase() + on.x.slice(1);
    }
    if (!e.z || !e.e || !e.x) { missing++; say(`⚠️ ${w}：${[!e.z && '中文', !e.e && '英文解釋', !e.x && '例句'].filter(Boolean).join('、')}查不到`); }
    words.push(e);
  }
  const id = 'c' + uid();
  await DB.set('cb:' + id, { id, name, words });
  Banks.customIndex.push({ id, name, desc: '自訂匯入', count: words.length, created: Date.now() });
  await DB.set('custombanks', Banks.customIndex);
  Cloud.dirty();
  say(`✅ 完成！「${name}」共 ${words.length} 字（連網查詢 ${online} 字，${missing} 字資料不完整，可修改 CSV 後重新匯入）。`);
  toast('匯入完成，可在帳號首頁選擇這個單字庫');
  setTimeout(() => S.view === 'banks' && viewBankManager().then(() => {
    const l2 = $('#impLog'); l2.classList.remove('hidden'); l2.innerHTML = log.innerHTML;
  }), 1200);
}

/* ================= about ================= */
function showAbout() {
  openModal(`<h3>關於單字記憶卡</h3>
    <div class="small" style="line-height:1.7">
    <p><b>複習關卡</b>：5 秒 → 25 秒 → 2 分 → 10 分 → 1 小時 → 5 小時 → 1 天 → 6 天，之後每次乘上這個字自己的倍數（起始 2.5，例如 15 天、38 天、95 天）。</p>
    <p><b>四個按鈕</b>（按鈕下方會顯示下次多久後出現）：<br>✕ 不會：翻到背面，5 秒後重來；已熟記的字則 10 分鐘後重學，之後從 1 天接回去，倍數 −0.2。<br>△ 模糊：翻到背面，留在同一關；熟記後間隔 ×1.2，倍數 −0.15。<br>✓ 會：前進一關；新字從 2 分鐘開始。<br>★ 簡單：跳兩關，新字直接排到 6 天後；倍數 +0.15。<br>1 天以上的間隔會隨機加減 5%，避免同一天擠太多字。</p>
    <p><b>資料存放</b>：帳號與學習紀錄存在這台裝置的瀏覽器裡；登入雲端同步後，也會同步到雲端（Firebase），換裝置登入同一個帳號即可接著學。未登入時清除瀏覽器資料會一併刪除。</p>
    <p><b>資料來源</b>：CEFR-J Wordlist（東京外國語大學投野由紀夫研究室）；大考中心《高中英文參考詞彙表》（非營利使用）；Coxhead Academic Word List；ECDICT（MIT 授權）；WordNet 3.0（Princeton）；Tatoeba 例句（CC BY 2.0 FR）；字首字根字尾拆解：MorphoLEX-en（CC BY-NC-SA 4.0）；圖示：系統 emoji，以及 ARASAAC 象形圖（作者 Sergio Palao，來源 ARASAAC https://arasaac.org，擁有者西班牙亞拉岡自治區政府，授權 CC BY-NC-SA 4.0）。部分中英文解釋與例句為自動整理或另行撰寫，可能有疏漏。</p>
    </div>
    <button class="btn block" id="ok">好</button>`);
  $('#ok').onclick = closeModal;
}

/* ================= 深色模式 ================= */
// 'auto' 跟隨手機的深色／淺色設定；選擇存在這台裝置（index.html 一開始就套用，畫面不會先閃白）
function themeSettings() {
  const cur = window.Theme ? Theme.get() : 'auto';
  const opts = [['auto', '📱 跟隨手機設定', '手機切換深色模式時自動跟著變'], ['light', '☀️ 淺色', '白色背景'], ['dark', '🌙 深色', '深色背景，晚上看比較不刺眼']];
  openModal(`<h3>🌓 外觀（這台裝置）</h3>
    ${opts.map(([v, t, d]) => `<button class="bank-opt ${v === cur ? 'sel' : ''}" data-th="${v}"><span class="radio"></span><span><div class="t">${t}</div><div class="d">${d}</div></span></button>`).join('')}
    <button class="btn block" id="thOk" style="margin-top:8px">好</button>`);
  $$('[data-th]').forEach(b => b.onclick = () => {
    if (window.Theme) Theme.set(b.dataset.th);
    $$('[data-th]').forEach(x => x.classList.toggle('sel', x === b));
  });
  $('#thOk').onclick = closeModal;
}

/* ================= voice settings ================= */
function voiceSettings() {
  Speech.voices = 'speechSynthesis' in window ? speechSynthesis.getVoices() : [];
  const cur = { zh: Speech.pick('zh'), en: Speech.pick('en') };
  const opts = lang => {
    const l = Speech.list(lang);
    if (!l.length) return '<option value="">（這台裝置沒有可用的語音）</option>';
    return l.map(v => `<option value="${esc(v.voiceURI)}" ${cur[lang] && cur[lang].voiceURI === v.voiceURI ? 'selected' : ''}>${esc(v.name)}（${esc(v.lang)}）${v.localService ? '' : ' · 線上'}</option>`).join('');
  };
  const rates = (lang) => [0.6, 0.7, 0.8, 0.85, 0.9, 1, 1.1, 1.2].map(r => `<option ${Math.abs(r - Speech.rate(lang)) < .01 ? 'selected' : ''}>${r}</option>`).join('');
  openModal(`<h3>🔊 語音設定（這台裝置）</h3>
    <label class="field"><span>中文語音</span><select id="vZh">${opts('zh')}</select></label>
    <div class="row" style="margin:-6px 0 14px"><label class="grow small muted">語速 <select id="rZh">${rates('zh')}</select></label><button class="btn secondary" id="tZh">試聽</button></div>
    <label class="field"><span>英文語音</span><select id="vEn">${opts('en')}</select></label>
    <div class="row" style="margin:-6px 0 14px"><label class="grow small muted">語速 <select id="rEn">${rates('en')}</select></label><button class="btn secondary" id="tEn">試聽</button></div>
    <p class="small muted">iPhone／iPad 想要更自然的聲音：到「設定 → 輔助使用 → 朗讀內容 → 聲音 → 中文」下載「增強版」或「高品質」語音（例如中文（台灣）的「美佳」），下載後重新開啟這個 App，就會出現在清單裡。英文的增強版聲音（例如 Kate）和 Siri 的聲音，iPhone 的 Safari 都不開放給網頁使用，所以英文只能用這裡列出的聲音。</p>
    <button class="btn block" id="vSave">儲存為預設</button>
    <button class="btn ghost block" id="vCancel" style="margin-top:6px">取消</button>`);
  const test = (lang) => {
    const id = lang === 'zh' ? '#vZh' : '#vEn';
    Speech.setPref({ [lang]: $(id).value, [lang + 'Rate']: $(lang === 'zh' ? '#rZh' : '#rEn').value });
    Speech.say([[lang === 'zh' ? '放棄、拋棄。這是中文語音的試聽。' : 'abandon. He never abandoned his dream.', lang]]);
  };
  const before = Speech.pref();
  $('#tZh').onclick = () => test('zh');
  $('#tEn').onclick = () => test('en');
  $('#vSave').onclick = () => {
    Speech.setPref({ zh: $('#vZh').value, en: $('#vEn').value, zhRate: $('#rZh').value, enRate: $('#rEn').value });
    closeModal(); toast('已儲存語音設定');
  };
  $('#vCancel').onclick = () => { try { localStorage.setItem('voicePref', JSON.stringify(before)); } catch (e) {} closeModal(); };
}

/* ================= cloud sync (Firebase) ================= */
// 網頁版 Firebase 設定本來就是公開的；資料安全由 Firestore 規則保護（每個登入帳號只能讀寫自己的資料）
const FB_CONFIG = {
  apiKey: 'AIzaSyAi0RSRS9yhcNy2NXu4dtHjSkHCYdZHJpM',
  authDomain: 'vocab-cards-4518f.firebaseapp.com',
  projectId: 'vocab-cards-4518f',
  storageBucket: 'vocab-cards-4518f.firebasestorage.app',
  messagingSenderId: '839094454869',
  appId: '1:839094454869:web:8026938b274876b433a2dc',
};
const FB_BASE = 'https://www.gstatic.com/firebasejs/13.4.0/';
function hashStr(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + ':' + s.length; }
const bucketOf = w => { const c = (w[0] || '').toLowerCase(); return c >= 'a' && c <= 'z' ? c : '_'; };

const Cloud = {
  mods: null, user: null, busy: false, lastSync: 0, status: '', pushTimer: null, err: '',
  wanted() { try { return localStorage.getItem('cloudOn') === '1'; } catch (e) { return false; } },
  setWanted(v) { try { v ? localStorage.setItem('cloudOn', '1') : localStorage.removeItem('cloudOn'); } catch (e) {} },
  async load() {
    if (this.mods) return this.mods;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const [a, au] = await Promise.all([import(FB_BASE + 'firebase-app.js'), import(FB_BASE + 'firebase-auth.js')]);
      let fs;
      try { fs = await import(FB_BASE + 'firebase-firestore-lite.js'); } catch (e) { fs = await import(FB_BASE + 'firebase-firestore.js'); }
      const app = a.initializeApp(FB_CONFIG);
      this.auth = au.getAuth(app);
      try { await au.setPersistence(this.auth, au.browserLocalPersistence); } catch (e) {}
      this.db = fs.getFirestore(app);
      this.mods = { au, fs };
      await new Promise(res => {
        let first = true;
        au.onAuthStateChanged(this.auth, u => {
          this.user = u;
          if (first) { first = false; res(); return; }
          refreshCloudUI();
        });
      });
      return this.mods;
    })();
    try { return await this.loading; } catch (e) { this.loading = null; throw e; }
  },
  async init() {
    if (!this.wanted()) return;
    try {
      await this.load();
      refreshCloudUI();
      if (this.user) await this.sync();
    } catch (e) { this.err = '雲端服務載入失敗'; refreshCloudUI(); }
  },
  async signInGoogle() {
    const { au } = await this.load();
    const p = new au.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    await au.signInWithPopup(this.auth, p);
    this.user = this.auth.currentUser;
    this.setWanted(true);
  },
  async signInEmail(email, pw, create) {
    const { au } = await this.load();
    if (create) await au.createUserWithEmailAndPassword(this.auth, email, pw);
    else await au.signInWithEmailAndPassword(this.auth, email, pw);
    this.user = this.auth.currentUser;
    this.setWanted(true);
  },
  async signOut() {
    if (!this.mods) return;
    while (this.busy) await sleep(200);
    await this.sync(true).catch(() => {});
    await this.mods.au.signOut(this.auth);
    this.user = null;
    this.setWanted(false);
    try { localStorage.removeItem('cloudHash'); } catch (e) {}
  },
  hashes() { try { return JSON.parse(localStorage.getItem('cloudHash') || '{}'); } catch (e) { return {}; } },
  saveHashes(h) { try { localStorage.setItem('cloudHash', JSON.stringify(h)); } catch (e) {} },
  // 學習中有變更：60 秒後同步一次。v64：一律先下載合併再上傳，不再只上傳（只上傳會蓋掉另一台裝置剛傳的進度）
  dirty() {
    if (!this.user) return;
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => { if (this.busy) return this.dirty(); this.sync(true, S.profile && S.session ? S.profile.acc.id : undefined).catch(() => {}); }, 60 * 1000);
  },
  // only：只同步這個帳號的進度（學習中每分鐘那次用，少讀一點雲端資料）
  async sync(force, only) {
    if (!this.user || this.busy) return false;
    if (!force && Date.now() - this.lastSync < 30 * 1000) return false;
    this.busy = true; this.err = ''; refreshCloudUI();
    let changed = false;
    try {
      if (!this.mods) await this.load();
      changed = await this.pull(only);
      await this.push(true, only);
      if (!only) this.lastSync = Date.now();
    } catch (e) {
      console.error(e);
      this.err = /permission/i.test(e.code || e.message) ? '沒有權限' : '同步失敗，請檢查網路';
    }
    this.busy = false; refreshCloudUI();
    return changed;
  },
  // v64：下載雲端並合併。
  // - 先把雲端資料全部抓完，再「一次」合併進本機：正在學的帳號直接合併進記憶體裡的進度（S.profile），
  //   不再用舊的讀取結果整個蓋回去（以前同步途中作答的卡片會被蓋回沒答過）。
  // - 記下雲端每一份目前的內容（cloudHash），上傳時只要本機和雲端不同就會上傳，
  //   不會因為「跟上次上傳的一樣」就跳過，雲端缺的進度一定會補回去。
  async pull(only) {
    const { fs } = this.mods, db = this.db, uid = this.user.uid;
    let changed = false;
    const H = this.hashes();
    const tomb = await DB.get('tombstones', {});
    const snap = await fs.getDocs(fs.collection(db, 'users', uid, 'profiles'));
    for (const d of snap.docs) {
      const id = d.id, r = d.data();
      if (only && id !== only) continue;
      const local = Store.acc(id);
      if (r.deleted) {
        H[`m:${id}`] = hashStr('deleted' + (r.updated || 0));
        if (local && (local.updated || 0) <= (r.updated || 0)) { await deleteLocalAccount(id); changed = true; }
        tomb[id] = Math.max(tomb[id] || 0, r.updated || 0);
        continue;
      }
      if (tomb[id] && tomb[id] >= (r.updated || 0)) continue; // 這台裝置刪掉了：之後會上傳刪除
      H[`m:${id}`] = hashStr((r.meta || '') + (r.log || '') + (r.sess || ''));
      const meta = JSON.parse(r.meta || '{}');
      if (!local) { Store.accounts.push(meta); changed = true; }
      else if ((meta.updated || 0) > (local.updated || 0)) { Object.assign(local, meta); changed = true; }
      // 先把這個帳號在雲端的進度全部抓下來（這段要等網路）
      const ps = await fs.getDocs(fs.collection(db, 'users', uid, 'profiles', id, 'prog'));
      const remote = [], seen = new Set();
      for (const b of ps.docs) {
        const j = b.data().j || '{}';
        H[`p:${id}:${b.id}`] = hashStr(j); seen.add(b.id);
        remote.push(JSON.parse(j));
      }
      // 雲端沒有的桶：清掉記錄，下次一定上傳
      for (const k of Object.keys(H)) if (k.startsWith(`p:${id}:`) && !seen.has(k.slice(id.length + 3))) delete H[k];
      const rl = JSON.parse(r.log || '{}'), rs = JSON.parse(r.sess || '{}');
      // 合併：正在學的帳號用記憶體裡的進度（含剛剛的作答），其他帳號讀資料庫
      const live = S.profile && S.profile.acc.id === id ? S.profile : null;
      const prog = live ? live.prog : await DB.get('prog:' + id, {});
      const log = live ? live.log : await DB.get('log:' + id, {});
      const sess = live ? live.sess : await DB.get('sess:' + id, {});
      for (const rp of remote) {
        for (const [w, p] of Object.entries(rp)) {
          if (!prog[w] || (p.t || 0) > (prog[w].t || 0)) { prog[w] = p; changed = true; }
        }
      }
      for (const [k, v] of Object.entries(rl)) {
        const l = log[k] || (log[k] = {});
        for (const [f, n] of Object.entries(v)) if (Number.isFinite(n) && (!Number.isFinite(l[f]) || n > l[f])) { l[f] = n; changed = true; }
      }
      for (const [k, n] of Object.entries(rs)) if ((n || 0) > (sess[k] || 0)) { sess[k] = n; changed = true; }
      fixLog(log);
      await DB.set('prog:' + id, prog); await DB.set('log:' + id, log); await DB.set('sess:' + id, sess);
    }
    this.saveHashes(H);
    await DB.set('tombstones', tomb);
    await Store.saveAccounts();
    if (only) { if (S.profile) { const a = Store.acc(S.profile.acc.id); if (a) S.profile.acc = a; } return changed; }
    // 自訂單字庫
    const bs = await fs.getDocs(fs.collection(db, 'users', uid, 'banks'));
    const btomb = await DB.get('bankTombstones', {});
    const H2 = this.hashes();
    for (const d of bs.docs) {
      const r = d.data();
      H2[`b:${d.id}`] = hashStr(r.deleted ? 'deleted' + (r.updated || 0) : (r.name || '') + (r.words || '[]'));
      if (r.deleted) { // 其他裝置刪除了這個單字庫
        if (Banks.customIndex.find(b => b.id === d.id)) {
          Banks.customIndex = Banks.customIndex.filter(b => b.id !== d.id);
          await DB.del('cb:' + d.id); delete Banks.cache[d.id]; changed = true;
        }
        continue;
      }
      if (btomb[d.id] || Banks.customIndex.find(b => b.id === d.id)) continue;
      const words = JSON.parse(r.words || '[]');
      await DB.set('cb:' + d.id, { id: d.id, name: r.name, words });
      Banks.customIndex.push({ id: d.id, name: r.name, desc: '自訂匯入', count: words.length, created: r.created || Date.now() });
      changed = true;
    }
    this.saveHashes(H2);
    await DB.set('custombanks', Banks.customIndex);
    // v64：不再重新載入整個帳號（會把同步途中的作答蓋掉）；進度已經直接合併進記憶體
    if (S.profile) { const a = Store.acc(S.profile.acc.id); if (a) S.profile.acc = a; }
    return changed;
  },
  async push(fromSync, only) {
    if (!this.user) return;
    if (!this.mods) await this.load();
    const { fs } = this.mods, db = this.db, uid = this.user.uid;
    const H = this.hashes();
    const put = async (key, ref, data, sig) => {
      const h = hashStr(sig);
      if (H[key] === h) return;
      await fs.setDoc(ref, data);
      H[key] = h; this.saveHashes(H);
    };
    for (const a of Store.accounts) {
      const id = a.id;
      if (only && id !== only) continue;
      const live = S.profile && S.profile.acc.id === id ? S.profile : null;   // v64：正在學的帳號用記憶體裡最新的進度
      const prog = live ? live.prog : await DB.get('prog:' + id, {}), log = live ? live.log : await DB.get('log:' + id, {}), sess = live ? live.sess : await DB.get('sess:' + id, {});
      const buckets = {};
      for (const [w, p] of Object.entries(prog)) (buckets[bucketOf(w)] ||= {})[w] = p;
      for (const [b, m] of Object.entries(buckets)) {
        const j = JSON.stringify(m);
        await put(`p:${id}:${b}`, fs.doc(db, 'users', uid, 'profiles', id, 'prog', b), { j }, j);
      }
      const meta = JSON.stringify(a), lj = JSON.stringify(log), sj = JSON.stringify(sess);
      await put(`m:${id}`, fs.doc(db, 'users', uid, 'profiles', id), { meta, log: lj, sess: sj, updated: a.updated || 0 }, meta + lj + sj);
    }
    if (only) return;
    const tomb = await DB.get('tombstones', {});
    for (const [id, t] of Object.entries(tomb)) {
      await put(`m:${id}`, fs.doc(db, 'users', uid, 'profiles', id), { deleted: true, updated: t }, 'deleted' + t);
    }
    const btomb = await DB.get('bankTombstones', {});
    for (const [id, t] of Object.entries(btomb)) {
      await put(`b:${id}`, fs.doc(db, 'users', uid, 'banks', id), { deleted: true, updated: t }, 'deleted' + t);
    }
    for (const b of Banks.customIndex) {
      const d = await DB.get('cb:' + b.id, { words: [] });
      const words = JSON.stringify(d.words);
      if (words.length > 900000) continue; // Firestore 單筆上限約 1 MB
      await put(`b:${b.id}`, fs.doc(db, 'users', uid, 'banks', b.id), { name: b.name, created: b.created || 0, words }, b.name + words);
    }
    if (!fromSync) { this.lastPush = Date.now(); refreshCloudUI(); }
  },
};
async function deleteLocalAccount(id) {
  Store.accounts = Store.accounts.filter(x => x.id !== id);
  await Store.saveAccounts();
  await DB.del('prog:' + id); await DB.del('log:' + id); await DB.del('sess:' + id);
}
function cloudLabel() {
  if (!Cloud.wanted() && !Cloud.user) return '☁️ 未登入';
  if (Cloud.busy) return '☁️ 同步中…';
  if (Cloud.err) return '⚠️ ' + Cloud.err;
  if (!Cloud.user) return '☁️ 未登入';
  if (Cloud.lastSync) { const d = new Date(Cloud.lastSync); return `☁️ 已同步 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; }
  return '☁️ 已登入';
}
function refreshCloudUI() {
  const el = $('#cloudBtn');
  if (el) el.textContent = cloudLabel();
}
function isIOSHomeApp() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  return ios && standalone;
}
function cloudDialog() {
  if (Cloud.user) {
    const u = Cloud.user;
    openModal(`<h3>☁️ 雲端同步</h3>
      <div class="card"><div class="kv"><span>登入帳號</span><b>${esc(u.email || u.displayName || '已登入')}</b></div>
      <div class="kv"><span>上次同步</span><b>${Cloud.lastSync ? new Date(Cloud.lastSync).toLocaleString() : '尚未同步'}</b></div></div>
      <p class="small muted">這台裝置上的所有學習帳號都會同步到這個登入帳號。在別的手機或電腦用同一個帳號登入，就會看到相同的學習紀錄。</p>
      <button class="btn block" id="cSync">立即同步</button>
      <button class="btn secondary block" id="cOut" style="margin-top:10px">登出（這台裝置的資料會保留）</button>
      <button class="btn ghost block" id="cClose" style="margin-top:6px">關閉</button>`);
    $('#cSync').onclick = async () => { closeModal(); toast('同步中…'); const ch = await Cloud.sync(true); toast(Cloud.err || '同步完成'); if (ch && !S.session) go(S.profile ? S.view : 'accounts'); };
    $('#cOut').onclick = async () => { await Cloud.signOut(); closeModal(); toast('已登出'); refreshCloudUI(); };
    $('#cClose').onclick = closeModal;
    return;
  }
  openModal(`<h3>☁️ 登入以同步學習紀錄</h3>
    <p class="small muted" style="margin-top:-6px">登入後，這台裝置上的所有學習帳號會存到雲端；換手機或在電腦上用同一個帳號登入，就能接著學。小朋友不需要自己的帳號，家長登入一次即可。</p>
    ${isIOSHomeApp() ? `<div class="card small notice" style="margin-bottom:12px">iPhone／iPad 從主畫面開啟時，Google 登入視窗無法把登入結果傳回 App，請改用下方的 <b>Email 登入</b>。第一次使用請按「註冊新帳號」，其他裝置也用同一組 Email 和密碼登入。</div>`
      : `<button class="btn block" id="gIn" style="background:#fff;color:#1f2a28;border:1px solid var(--line)"><b style="color:#4285f4">G</b>&nbsp; 用 Google 帳號登入</button>
    <div class="small muted" style="text-align:center;margin:14px 0 8px">或使用 Email</div>`}
    <label class="field"><span>Email</span><input id="eMail" type="email" autocomplete="email" placeholder="you@example.com"></label>
    <label class="field"><span>密碼（至少 6 個字元）</span><input id="ePw" type="password" autocomplete="current-password"></label>
    <div class="row"><button class="btn secondary grow" id="eIn">登入</button><button class="btn secondary grow" id="eNew">註冊新帳號</button></div>
    <div class="small" id="cMsg" style="color:var(--bad);margin-top:8px"></div>
    <button class="btn ghost block" id="cClose" style="margin-top:6px">取消</button>`);
  const msg = m => { $('#cMsg').textContent = m; };
  const after = async () => {
    closeModal(); toast('登入成功，同步中…');
    const ch = await Cloud.sync(true);
    toast(Cloud.err || '同步完成');
    if (!S.session) go(S.profile ? S.view : 'accounts'); else refreshCloudUI();
  };
  const errText = e => ({
    'auth/popup-blocked': '彈出視窗被擋住了，請允許彈出視窗，或改用 Email 登入。',
    'auth/popup-closed-by-user': '登入視窗被關閉了。',
    'auth/cancelled-popup-request': '登入視窗被關閉了。',
    'auth/unauthorized-domain': '這個網址尚未授權使用登入。',
    'auth/invalid-credential': 'Email 或密碼不正確。',
    'auth/wrong-password': 'Email 或密碼不正確。',
    'auth/user-not-found': '找不到這個帳號，請先按「註冊新帳號」。',
    'auth/email-already-in-use': '這個 Email 已經註冊過了，請直接登入。',
    'auth/weak-password': '密碼至少要 6 個字元。',
    'auth/invalid-email': 'Email 格式不正確。',
    'auth/network-request-failed': '網路連線失敗。',
    'auth/operation-not-supported-in-this-environment': '這個環境不支援 Google 登入，請改用 Email 登入。',
  })[e.code] || ('登入失敗：' + (e.code || e.message));
  if ($('#gIn')) $('#gIn').onclick = async () => { msg('連線中…'); try { await Cloud.signInGoogle(); await after(); } catch (e) { msg(errText(e)); } };
  const em = async create => {
    const email = $('#eMail').value.trim(), pw = $('#ePw').value;
    if (!email || !pw) return msg('請輸入 Email 和密碼');
    msg('連線中…');
    try { await Cloud.signInEmail(email, pw, create); await after(); } catch (e) { msg(errText(e)); }
  };
  $('#eIn').onclick = () => em(false);
  $('#eNew').onclick = () => em(true);
  $('#cClose').onclick = closeModal;
}

/* ================= word pictures (drawn with ChatGPT, stored in Firestore) ================= */
// 管理者帳號只存 SHA-256 雜湊，不把 Email 明文放在公開程式裡（真正的權限由 Firestore 規則把關）
const ADMIN_HASH = '350fdc9394728b7cd69f416c11ed5f8f25ea7f80810640134c45ee54b1f1f6de';
let IS_ADMIN = false;
async function checkAdmin() {
  IS_ADMIN = false;
  const em = Cloud.user && Cloud.user.email;
  if (!em || !crypto.subtle) return false;
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(em.toLowerCase()));
  IS_ADMIN = [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('') === ADMIN_HASH;
  return IS_ADMIN;
}
const FS_REST = `https://firestore.googleapis.com/v1/projects/${FB_CONFIG.projectId}/databases/(default)/documents`;
const pictoUrl = id => `https://static.arasaac.org/pictograms/${id}/${id}_300.png`;
const imgId = w => w.toLowerCase().replace(/[^a-z0-9-]/g, '_');
const Pics = {
  set: new Set(), block: new Set(), loaded: false, mem: new Map(),
  pg(e) { return e.pg && !this.block.has(imgId(e.w)) ? e.pg : null; },
  // 圖片清單：不需要登入，直接用公開的 REST API 讀
  async loadIndex(force) {
    try {
      const c = JSON.parse(localStorage.getItem('picIndex') || 'null');
      if (c && !force) { this.set = new Set(c.ids); this.block = new Set(c.block || []); this.loaded = true; if (Date.now() - c.t < 30 * MIN) return; }
    } catch (e) {}
    try {
      const r = await fetch(`${FS_REST}/meta/imageIndex`);
      if (r.status === 404) { this.set = new Set(); this.loaded = true; return; }
      const j = await r.json();
      const ids = (j.fields?.ids?.arrayValue?.values || []).map(v => v.stringValue);
      const block = (j.fields?.block?.arrayValue?.values || []).map(v => v.stringValue);
      this.set = new Set(ids); this.block = new Set(block); this.loaded = true;
      try { localStorage.setItem('picIndex', JSON.stringify({ t: Date.now(), ids, block })); } catch (e) {}
    } catch (e) { /* offline */ }
  },
  has(w) { return this.set.has(imgId(w)); },
  async get(w) {
    const id = imgId(w);
    if (this.mem.has(id)) return this.mem.get(id);
    const p = (async () => {
      const cached = await DB.get('img:' + id);
      if (cached) return cached;
      const r = await fetch(`${FS_REST}/images/${encodeURIComponent(id)}`);
      if (!r.ok) return null;
      const j = await r.json();
      const d = j.fields?.d?.stringValue || null;
      if (d) await DB.set('img:' + id, d);
      return d;
    })().catch(() => null);
    this.mem.set(id, p);
    const v = await p;
    if (!v) this.mem.delete(id);
    return v;
  },
};

/* ---------- 圖片工具（只有管理者看得到） ---------- */
const FUNC_POS = new Set(['prep', 'det', 'pron', 'conj', 'aux', 'art', 'int', 'num']);
const GRAMMAR_WORDS = new Set('be is am are was were been being have has had having do does did done can could will would shall should may might must ought not no yes ok okay mr mrs ms dr etc also too very so just only even then than there here now ever never always often sometimes usually really quite rather much many more most less least such same other another else own'.split(' '));
const IMG_BANK_ORDER = ['a1', 'a2b1', 'b1b2', 'adv'];
function imgSkips() { try { return new Set(JSON.parse(localStorage.getItem('imgSkip') || '[]')); } catch (e) { return new Set(); } }
function addImgSkip(w) { const s = imgSkips(); s.add(imgId(w)); try { localStorage.setItem('imgSkip', JSON.stringify([...s])); } catch (e) {} }
async function nextImgWords(n, bankId) {
  const out = [], skip = imgSkips(), seen = new Set();
  const order = bankId ? [bankId] : IMG_BANK_ORDER;
  for (const id of order) {
    const b = await Banks.get(id).catch(() => null);
    if (!b) continue;
    for (const w of b.words) {
      const k = imgId(w);
      if (seen.has(k) || Pics.has(w) || skip.has(k)) continue;
      seen.add(k);
      const e = await Banks.entryIn(b, w);
      if (!e || e.em || Pics.pg(e)) continue;
      const poses = (e.p || '').replace(/\./g, '').split('/').filter(Boolean);
      if (!poses.length || poses.some(p => FUNC_POS.has(p)) || GRAMMAR_WORDS.has(e.w.toLowerCase())) continue;
      out.push(e);
      if (out.length >= n) return out;
    }
  }
  return out;
}
function imgPrompt(words, grid) {
  const n = grid * grid;
  const cols = grid === 3 ? ['left', 'middle', 'right'] : grid === 2 ? ['left', 'right'] : null;
  const clean = t => String(t || '').replace(/\s+/g, ' ').trim();
  const lines = words.map((e, i) => {
    const r = Math.floor(i / grid) + 1, c = i % grid;
    const pos = `Row ${r}, ${cols ? cols[c] : `column ${c + 1}`}`;
    const def = clean(e.e), ex = clean(e.x);
    return `${i + 1}. ${pos}: "${e.w}"${def ? ` — ${def}` : ''}${ex ? `. Example: ${ex}` : ''}`;
  });
  const extra = words.length < n ? `\nLeave the remaining ${n - words.length} cell(s) at the end blank (plain background only).` : '';
  return `Create one square image divided into an exact ${grid}×${grid} grid: ${grid} rows and ${grid} columns, ${n} equal square cells separated by thin white lines. Keep the grid perfectly even and aligned, with no outer border or margin, and keep each picture fully inside its own cell, so the image can be cut evenly into ${n} pieces.

Style: a simple, bright, colorful flat illustration for young children, with a clean plain background in every cell.
Absolutely no text anywhere in the image: no words, letters, numbers, labels, captions or signs.

Each cell shows the meaning of one English word, so a child can guess the word at a glance. Fill the cells left to right, top to bottom:
${lines.join('\n')}${extra}`;
}
let IT = { grid: 3, words: [], tiles: [], bank: '' };
async function viewImgTool() {
  S.view = 'imgtool';
  if (!(await checkAdmin())) { toast('只有管理者可以使用'); return go('accounts'); }
  await Pics.loadIndex(true);
  app().innerHTML = `
    <div class="topbar"><button class="iconbtn" id="back" aria-label="返回">‹</button><h2>🎨 單字圖片工具</h2></div>
    <div class="card small muted">已有圖片：<b>${Pics.set.size}</b> 個字。步驟：① 複製提示詞貼到 ChatGPT ② 下載 ChatGPT 畫好的圖 ③ 在下面選擇那張圖 ④ 確認切好的格子後按「上傳」。</div>
    <div class="card">
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <label class="small">每張圖 <select id="itGrid"><option value="3" ${IT.grid === 3 ? 'selected' : ''}>3×3（9 個字）</option><option value="2" ${IT.grid === 2 ? 'selected' : ''}>2×2（4 個字）</option></select></label>
        <label class="small">單字庫 <select id="itBank"><option value="">依序（入門→高中）</option>${Banks.index.map(b => `<option value="${b.id}" ${IT.bank === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>
      </div>
      <div id="itWords" class="small" style="margin:10px 0">載入中…</div>
      <textarea id="itPrompt" rows="9" style="width:100%;font-size:13px;border:1px solid var(--line);border-radius:12px;padding:10px" readonly></textarea>
      <button class="btn block" id="itCopy" style="margin-top:8px">① 複製提示詞</button>
    </div>
    <div class="card">
      <button class="btn secondary block" id="itPick">③ 選擇 ChatGPT 畫好的圖</button>
      <div id="itTiles" style="display:grid;gap:8px;margin-top:12px"></div>
      <button class="btn block hidden" id="itSave" style="margin-top:12px">④ 上傳勾選的圖片</button>
      <div class="small" id="itMsg" style="margin-top:8px"></div>
    </div>`;
  $('#back').onclick = () => go('accounts');
  $('#itGrid').onchange = () => { IT.grid = +$('#itGrid').value; refreshImgWords(); };
  $('#itBank').onchange = () => { IT.bank = $('#itBank').value; refreshImgWords(); };
  $('#itCopy').onclick = async () => {
    try { await navigator.clipboard.writeText($('#itPrompt').value); toast('已複製，請貼到 ChatGPT'); }
    catch (e) { $('#itPrompt').select(); toast('請手動全選複製'); }
  };
  $('#itPick').onclick = () => pickFile('image/*', sliceImage);
  $('#itSave').onclick = saveTiles;
  refreshImgWords();
}
async function refreshImgWords() {
  const n = IT.grid * IT.grid;
  $('#itWords').textContent = '載入中…';
  IT.words = await nextImgWords(n, IT.bank);
  IT.tiles = []; $('#itTiles').innerHTML = ''; $('#itSave').classList.add('hidden');
  if (!IT.words.length) { $('#itWords').textContent = '這個範圍的字都已經有圖了 🎉'; $('#itPrompt').value = ''; return; }
  $('#itWords').innerHTML = '本次的字（不適合畫圖的字可按 ✕ 換掉）：<br>' + IT.words.map((e, i) =>
    `<span class="chip syn" style="display:inline-flex;gap:4px;margin:3px 2px">${i + 1}. ${esc(e.w)} <button data-skip="${esc(e.w)}" aria-label="換掉" style="color:var(--bad)">✕</button></span>`).join('');
  $$('[data-skip]').forEach(b => b.onclick = () => { addImgSkip(b.dataset.skip); refreshImgWords(); });
  $('#itPrompt').value = imgPrompt(IT.words, IT.grid);
}
function loadImage(file) {
  return new Promise((res, rej) => { const u = URL.createObjectURL(file); const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = u; });
}
async function sliceImage(file) {
  const im = await loadImage(file);
  const g = IT.grid, W = im.naturalWidth, H = im.naturalHeight;
  const cw = W / g, ch = H / g, inset = 0.04;
  IT.tiles = [];
  for (let r = 0; r < g; r++) for (let c = 0; c < g; c++) {
    const i = r * g + c;
    if (i >= IT.words.length) continue;
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 256, 256);
    const sx = c * cw + cw * inset, sy = r * ch + ch * inset, sw = cw * (1 - 2 * inset), sh = ch * (1 - 2 * inset);
    const side = Math.min(sw, sh);
    ctx.drawImage(im, sx + (sw - side) / 2, sy + (sh - side) / 2, side, side, 0, 0, 256, 256);
    let d = cv.toDataURL('image/webp', 0.75);
    if (!d.startsWith('data:image/webp')) d = cv.toDataURL('image/jpeg', 0.78);
    IT.tiles.push({ w: IT.words[i].w, d, keep: true });
  }
  $('#itTiles').style.gridTemplateColumns = `repeat(${g}, 1fr)`;
  $('#itTiles').innerHTML = IT.tiles.map((t, i) => `<label style="text-align:center;font-size:13px">
      <img src="${t.d}" style="width:100%;border-radius:10px;display:block;border:1px solid var(--line)">
      <input type="checkbox" data-k="${i}" checked> ${esc(t.w)}</label>`).join('');
  $$('[data-k]').forEach(cb => cb.onchange = () => { IT.tiles[+cb.dataset.k].keep = cb.checked; });
  $('#itSave').classList.remove('hidden');
  $('#itMsg').textContent = '請確認每格圖片和單字對得上，不對的取消勾選。';
}
async function saveTiles() {
  const keep = IT.tiles.filter(t => t.keep);
  if (!keep.length) return toast('沒有勾選任何圖片');
  $('#itSave').disabled = true; $('#itMsg').textContent = '上傳中…';
  try {
    const { fs } = await Cloud.load();
    for (const t of keep) {
      await fs.setDoc(fs.doc(Cloud.db, 'images', imgId(t.w)), { w: t.w, d: t.d, t: Date.now() });
      await DB.set('img:' + imgId(t.w), t.d);
    }
    await fs.setDoc(fs.doc(Cloud.db, 'meta', 'imageIndex'), { ids: fs.arrayUnion(...keep.map(t => imgId(t.w))) }, { merge: true });
    keep.forEach(t => Pics.set.add(imgId(t.w)));
    try { localStorage.removeItem('picIndex'); } catch (e) {}
    toast(`已上傳 ${keep.length} 張圖片`);
    viewImgTool();
  } catch (e) {
    console.error(e);
    $('#itSave').disabled = false;
    $('#itMsg').innerHTML = `<span style="color:var(--bad)">上傳失敗：${esc(e.code || e.message)}。請確認是用管理者的 Google 帳號登入。</span>`;
  }
}

/* ================= modal ================= */
function openModal(html) {
  const m = $('#modal');
  m.innerHTML = `<div class="sheet">${html}</div>`;
  m.classList.remove('hidden');
  m.onclick = e => { if (e.target === m) closeModal(); };
}
function closeModal() { const m = $('#modal'); m.classList.add('hidden'); m.innerHTML = ''; }

/* ================= boot ================= */
(async function boot() {
  Speech.init();
  if (window.Phon) setTimeout(() => Phon.ready(), 50);   // 背景下載自然發音的拆字表
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // 有新版本時自動重新整理一次（學習中則等回到首頁再說）
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      if (!S.session) location.reload(); else S.reloadPending = true;
    });
    navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
  }
  await Store.loadAccounts();
  await Banks.loadIndex();
  go('accounts');
  Pics.loadIndex();
  Cloud.init().then(() => { if (S.view === 'accounts' && !S.session) viewAccounts(); });
})();
