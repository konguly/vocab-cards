/* ================= 自然發音（A 面的拼讀圖與「發音」按鈕） =================
   拆字資料與音素錄音直接讀「自然發音查詢」網站（同一個網域 konguly.github.io/phonics/），
   那邊修正拆法或重錄音素，這裡自動跟著更新。整字用系統語音（與單字記憶卡其他地方相同的英文語音）。
   注意 iPhone：聲音只能從「點一下」開始；靜音開關要靠一段無聲 <audio> 才能聽到 Web Audio。 */
(function () {
  const BASE = new URL('/phonics/', location.href).href;   // 同網域的 konguly.github.io/phonics/
  const IS_IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const GAP = 450;          // 音素之間的間隔（與自然發音查詢預設相同）
  let DICT = null, PHON_V = '0';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const SP = () => (typeof Speech !== 'undefined' ? Speech : null);   // app.js 的語音設定（const，不在 window 上）

  // ---------- 資料：自然發音查詢的拆字表 ----------
  let readyP = null;
  function ready() {
    if (readyP) return readyP;
    readyP = (async () => {
      try {
        const t = await (await fetch(BASE + 'js/config.js', { cache: 'no-cache' })).text();
        const m = t.match(/PHON_V\s*=\s*'([^']+)'/) || t.match(/AUDIO_V\s*=\s*'([^']+)'/);
        if (m) PHON_V = m[1];
      } catch (e) {}
      try {
        const r = await fetch(BASE + 'data/words.json', { cache: 'no-cache' });   // 沒有變動時只回 304，很快
        if (r.ok) DICT = await r.json();
      } catch (e) {}
      return DICT;
    })();
    readyP.then(d => { if (!d) readyP = null; });   // 下載失敗：下次再試
    return readyP;
  }
  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '').replace(/[^a-z]/g, '');
  // 單字（或片語）→ 每個字的字母組合；有任何一個字查不到（例如縮寫 TV、Mr.）就不顯示
  const partsOf = headword => {
    const parts = String(headword || '').trim().split(/[\s\-–]+/).filter(Boolean);
    if (!parts.length || parts.length > 4) return null;
    if (parts.some(p => /\./.test(p) || /[A-Z].*[A-Z]/.test(p))) return null;   // 縮寫：p.m.、DNA
    return parts.map(norm);
  };
  // 常用字以外的字（約 22 個片語裡的字，例如 conditioning）在依前兩個字母分開的小檔裡
  const shards = new Map(), shardData = {};
  function shard(w) {
    const k = w.slice(0, 2);
    if (!shards.has(k)) shards.set(k, fetch(`${BASE}data/w/${k}.json`, { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})).then(d => (shardData[k] = d)));
    return shards.get(k);
  }
  const lookup = w => (DICT && DICT[w]) || (shardData[w.slice(0, 2)] || {})[w];
  async function find(headword) {
    await ready();
    const ws = partsOf(headword);
    if (!DICT || !ws || ws.some(w => !w)) return null;
    await Promise.all(ws.filter(w => !DICT[w]).map(shard));
    return entryFor(headword);
  }
  function entryFor(headword) {
    const ws = partsOf(headword);
    if (!DICT || !ws) return null;
    const words = [];
    for (const w of ws) {
      const d = w && lookup(w);
      if (!d || !d.s || !d.s.length) return null;
      words.push({ word: w, segs: d.s.map(([text, label, clips, split, start]) => ({ text, label, clips: clips || [], split, start })) });
    }
    return { head: headword, words };
  }

  // ---------- 聲音 ----------
  let ctx = null, tapFresh = false, lastPlay = 0;
  const raw = new Map(), bufs = new Map();     // 原始檔案（重建 AudioContext 後可馬上重新解碼）、解碼後的聲音
  function AC() { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); return ctx; }
  function resetAudio() { try { ctx && ctx.close(); } catch (e) {} ctx = null; bufs.clear(); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx) resetAudio(); });   // 鎖屏回來後舊的 context 可能沒聲音
  window.addEventListener('pageshow', e => { if (e.persisted) resetAudio(); });
  // iPhone 靜音開關：播放一段無聲 <audio>，頁面的聲音就走「媒體」通道
  let el = null;
  function freshEl() {
    const a = document.createElement('audio');
    a.src = BASE + 'audio/silence.wav'; a.loop = true; a.preload = 'auto';
    a.setAttribute('playsinline', ''); a.setAttribute('x-webkit-airplay', 'deny');
    return a;
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { try { el && el.pause(); } catch (e) {} el = null; } });
  if (IS_IOS) try { el = freshEl(); el.load(); } catch (e) {}
  function unmute() {
    try {
      if (navigator.audioSession) { navigator.audioSession.type = 'auto'; navigator.audioSession.type = 'playback'; }
      if (!el) el = freshEl();
      else if (el.paused && el.currentTime > 0) { try { el.pause(); } catch (e) {} el = freshEl(); }
      el.play().catch(() => {});
    } catch (e) {}
  }
  // 必須在點擊的當下呼叫（同步）
  function unlock() {
    tapFresh = true;
    unmute();
    // 系統語音用過之後，iPhone 會把網頁聲音壓低一陣子：換一個新的 AudioContext
    const spoke = ((SP() && SP().lastAt) || 0) > lastPlay;
    if (ctx && (ctx.state === 'interrupted' || ctx.state === 'closed' || (IS_IOS && spoke))) resetAudio();
    if (SP()) SP().unlock();
    const c = AC();
    if (c.state !== 'running') c.resume();
    const s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, 22050); s.connect(c.destination); s.start(0);
  }
  const url = id => `${BASE}audio/phonemes/${id}.mp3?v=${PHON_V}`;
  function bytes(id) {
    const u = url(id);
    if (!raw.has(u)) {
      const p = fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.arrayBuffer(); });
      raw.set(u, p); p.catch(() => raw.delete(u));
    }
    return raw.get(u);
  }
  const decode = b => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('decode timeout')), 3000);
    AC().decodeAudioData(b, x => { clearTimeout(t); res(x); }, e => { clearTimeout(t); rej(e); });
  });
  function buffer(id) {
    const u = url(id);
    if (!bufs.has(u)) {
      const p = bytes(id).then(b => decode(b.slice(0)).catch(() => { resetAudio(); AC().resume(); return decode(b.slice(0)); }));
      bufs.set(u, p); p.catch(() => bufs.delete(u));
    }
    return bufs.get(u);
  }
  let current = null;
  function playBuf(b) {
    return new Promise(res => {
      const c = AC();
      if (c.state !== 'running') c.resume();
      const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination);
      let done = false; const fin = () => { if (!done) { done = true; res(); } };
      s.onended = fin; current = s;
      const t = c.currentTime + (IS_IOS && tapFresh ? 0.15 : 0.02);   // 點擊後的第一聲稍微延後，iPhone 才不會吃掉開頭
      tapFresh = false;
      s.start(t);
      setTimeout(fin, (t - c.currentTime + b.duration) * 1000 + 400);
    });
  }
  // 整字：系統語音（使用者在「語音設定」選的英文語音），唸完才回來
  function speak(text) {
    return new Promise(res => {
      if (!('speechSynthesis' in window)) return res();
      let done = false; const fin = () => { if (!done) { done = true; res(); } };
      try {
        const u = new SpeechSynthesisUtterance(text);
        const v = SP() ? SP().pick('en') : null;
        u.lang = v ? v.lang : 'en-GB'; if (v) u.voice = v;
        u.rate = SP() ? SP().rate('en') : 0.85;
        u.onend = fin; u.onerror = fin;
        if (SP()) SP().lastAt = Date.now();
        speechSynthesis.speak(u);
        setTimeout(fin, 1500 + text.length * 180);
      } catch (e) { fin(); }
    });
  }

  // ---------- 畫面 ----------
  // 與自然發音查詢相同：每個字母組合下方一條底線，a-e 這類分開的組合用上方弧線連起來
  function render(box, E) {
    box.innerHTML = '';
    E.view = [];
    E.words.forEach((W, wi) => {
      const w = W.word, wordEl = document.createElement('span');
      wordEl.className = 'pw';
      const covered = new Array(w.length).fill(false), chunks = [];
      W.segs.forEach((s, k) => {
        if (s.split != null) { chunks.push({ k, start: s.start, end: s.start + 1, split: true }); covered[s.start] = true; }
        else { chunks.push({ k, start: s.start, end: s.start + s.text.length }); for (let i = s.start; i < s.start + s.text.length; i++) covered[i] = true; }
      });
      W.segs.forEach((s, k) => { if (s.split != null && !covered[s.split]) { chunks.push({ k, start: s.split, end: s.split + 1, split: true }); covered[s.split] = true; } });
      for (let i = 0; i < w.length; i++) if (!covered[i]) chunks.push({ k: -1, start: i, end: i + 1 });
      chunks.sort((x, y) => x.start - y.start);
      const letterEl = new Array(w.length), segEls = W.segs.map(() => []);
      for (const ch of chunks) {
        const s = W.segs[ch.k];
        const c = document.createElement('span');
        c.className = 'chunk' + (ch.split ? ' split' : '') + (s && !s.clips.length ? ' silent' : '');
        c.innerHTML = '<span class="letters"></span><span class="ubar"></span>';
        const L = c.firstChild;
        for (let i = ch.start; i < ch.end; i++) { const sp = document.createElement('span'); sp.className = 'l'; sp.textContent = w[i]; L.append(sp); letterEl[i] = sp; }
        if (s) segEls[ch.k].push(c);
        wordEl.append(c);
      }
      W.segs.forEach((s, k) => { if (s.split != null && !segEls[k].some(x => x.contains(letterEl[s.split]))) segEls[k].push(letterEl[s.split]); });
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'arcs');
      wordEl.append(svg);
      box.append(wordEl);
      E.view[wi] = { wordEl, letterEl, segEls, svg, arcEls: W.segs.map(() => null) };
    });
    E.box = box;
    layout(E);
  }
  const cv = document.createElement('canvas').getContext('2d');
  function glyphTop(span) {
    const probe = document.createElement('span');
    probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    span.append(probe);
    const baseline = probe.getBoundingClientRect().top;
    probe.remove();
    const cs = getComputedStyle(span);
    cv.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = cv.measureText(span.textContent || 'x');
    return baseline - (m.actualBoundingBoxAscent != null ? m.actualBoundingBoxAscent : parseFloat(cs.fontSize) * 0.5);
  }
  function layout(E) {
    const box = E.box; if (!box || !box.isConnected) return;
    // 太長放不下：縮小字體（不換行、不被切掉）
    box.style.fontSize = '';
    const avail = box.parentElement.clientWidth - 8, need = box.scrollWidth;
    if (need > avail) box.style.fontSize = Math.max(18, Math.floor(parseFloat(getComputedStyle(box).fontSize) * avail / need)) + 'px';
    E.words.forEach((W, wi) => {
      const V = E.view[wi], br = V.wordEl.getBoundingClientRect(), svg = V.svg;
      svg.setAttribute('viewBox', `0 0 ${br.width} ${br.height}`);
      svg.innerHTML = '';
      const fs = parseFloat(getComputedStyle(box).fontSize);
      W.segs.forEach((s, k) => {
        if (s.split == null) return;
        const A = V.letterEl[s.start], B = V.letterEl[s.split];
        if (!A || !B) return;
        const a = A.getBoundingClientRect(), b = B.getBoundingClientRect();
        const x1 = a.left + a.width / 2 - br.left, x2 = b.left + b.width / 2 - br.left;
        const endY = Math.min(glyphTop(A), glyphTop(B)) - br.top - fs * 0.11;
        let tallest = endY + fs * 0.11;
        for (let i = s.start + 1; i < s.split; i++) tallest = Math.min(tallest, glyphTop(V.letterEl[i]) - br.top);
        const peakY = Math.min(endY - fs * 0.3, tallest - fs * 0.12);
        const h = (endY - peakY) / 0.75;
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        p.setAttribute('d', `M ${x1} ${endY} C ${x1} ${endY - h}, ${x2} ${endY - h}, ${x2} ${endY}`);
        p.setAttribute('stroke-width', Math.max(3, fs * 0.06));
        svg.append(p);
        V.arcEls[k] = p;
      });
    });
  }
  function light(E, wi, k, on) {
    const V = E.view && E.view[wi]; if (!V) return;
    (V.segEls[k] || []).forEach(x => x.classList.toggle('lit', on));
    if (V.arcEls[k]) V.arcEls[k].classList.toggle('lit', on);
  }
  function lightAll(E, on) { E.words.forEach((W, wi) => W.segs.forEach((_, k) => light(E, wi, k, on))); }

  // ---------- 播放：依序唸音素並亮燈，最後整個字亮起、用系統語音唸整字 ----------
  let run = 0, curE = null;
  function stop() {
    run++;
    try { current && current.stop(); } catch (e) {}
    current = null;
    if (curE) { lightAll(curE, false); curE.btn && curE.btn.classList.remove('on'); }
  }
  async function play(E) {
    unlock();                     // 點擊的當下：開聲音、解鎖系統語音
    stop();
    const my = ++run; curE = E;
    if (E.btn) E.btn.classList.add('on');
    try { speechSynthesis.cancel(); } catch (e) {}
    try {
      const all = await Promise.all(E.words.map(W => Promise.all(W.segs.map(s => Promise.all(s.clips.map(buffer))))));
      if (my !== run) return;
      await sleep(100);
      for (let wi = 0; wi < E.words.length; wi++) {
        const W = E.words[wi];
        for (let k = 0; k < W.segs.length; k++) {
          if (!all[wi][k].length) continue;            // 不發音的字母
          light(E, wi, k, true);
          for (const b of all[wi][k]) { await playBuf(b); if (my !== run) return; }
          await sleep(Math.min(250, GAP / 2)); if (my !== run) return;
          light(E, wi, k, false);
          await sleep(GAP - Math.min(250, GAP / 2)); if (my !== run) return;
        }
      }
      lastPlay = Date.now();
      lightAll(E, true);
      await speak(E.head);
      await sleep(400);
    } catch (e) {
      console.error(e);
      if (my === run && typeof toast === 'function') toast('發音載入失敗，請檢查網路後再試一次');
    } finally {
      if (my === run) { lightAll(E, false); if (E.btn) E.btn.classList.remove('on'); lastPlay = Date.now(); }
    }
  }
  // 卡片出現時先下載這個字的音素
  function preload(E) { E.words.forEach(W => W.segs.forEach(s => s.clips.forEach(id => bytes(id).catch(() => {})))); }

  window.addEventListener('resize', () => { if (curView) layout(curView); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (curView) layout(curView); });
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { if (curView) layout(curView); });
  let curView = null;
  function show(box, E) { stop(); render(box, E); curView = E; preload(E); requestAnimationFrame(() => layout(E)); }

  window.Phon = { ready, find, entryFor, show, play, stop, layout };
})();
