// ===================== КОЛОДА: загрузка и расшифровка =====================
// На сайте картинки лежат только зашифрованными (deck/m.bin — для стола, deck/l.bin — крупный просмотр).
// Ключ получается из ответов на два вопроса (03-lock.js) и хранится только на этом устройстве (hpd:dk).
// Гость по Wi‑Fi получает ключ от хозяина по прямому шифрованному соединению — через интернет ключ не передаётся никогда.

const DECK_DIR = 'deck/';
const DECK = { raw: null, meta: null, urls: {}, big: {}, bigP: null, ready: false };

async function deckMeta() {
  if (DECK.meta) return DECK.meta;
  const r = await fetch(DECK_DIR + 'key.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('нет файла колоды');
  DECK.meta = await r.json();
  return DECK.meta;
}
async function deckCheck(raw) {
  const meta = await deckMeta();
  try { return new TextDecoder().decode(await lockOpen(raw, b64d(meta.check))) === LOCK_CHECK; } catch (e) { return false; }
}
// ключ, сохранённый на устройстве, и годится ли он к нынешней колоде
async function deckSavedKey() {
  const k = store.get('dk', '');
  if (!k) return null;
  try { const raw = b64d(k); if (raw.length === 32 && (await deckCheck(raw))) return raw; } catch (e) { /* испорчен */ }
  store.del('dk');
  return null;
}
async function deckUnlock(a, b) {
  const meta = await deckMeta();
  const raw = await lockKey(a, b, b64d(meta.salt), meta.iter);
  if (!(await deckCheck(raw))) return false;
  store.set('dk', b64e(raw));
  DECK.raw = raw;
  return true;
}
// ключ от хозяина (только по Wi‑Fi)
async function deckAccept(b64) {
  try {
    const raw = b64d(String(b64 || ''));
    if (raw.length !== 32 || !(await deckCheck(raw))) return false;
    store.set('dk', b64e(raw));
    DECK.raw = raw;
    if (!DECK.ready) await deckLoad();
    return true;
  } catch (e) { return false; }
}
const deckKeyB64 = () => (DECK.raw ? b64e(DECK.raw) : '');

async function fetchBytes(url, onProgress) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('нет файла ' + url);
  const total = +r.headers.get('content-length') || 0;
  if (!r.body || !r.body.getReader || !onProgress) return new Uint8Array(await r.arrayBuffer());
  const rd = r.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const x = await rd.read();
    if (x.done) break;
    parts.push(x.value); got += x.value.length;
    if (total) onProgress(Math.min(1, got / total));
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const deckType = () => (DECK.meta && DECK.meta.ext === 'svg' ? 'image/svg+xml' : 'image/jpeg');

// onProgress(доля 0…1): скачивание — до 0,8, расшифровка — 0,88, раскладка картинок — до 1
async function deckLoad(onProgress) {
  if (DECK.ready) return true;
  const pr = onProgress || (() => {});
  const bytes = await fetchBytes(DECK_DIR + 'm.bin', (p) => pr(p * 0.8));
  const files = unpackDeck(await lockOpen(DECK.raw, bytes));
  pr(0.88);
  for (const [f, b] of Object.entries(files)) DECK.urls[f.replace(/\.\w+$/, '')] = URL.createObjectURL(new Blob([b], { type: deckType() }));
  // заранее раскодировать картинки — карты не мигают при первом показе
  const us = Object.values(DECK.urls);
  let n = 0;
  await Promise.all(us.map((u) => { const im = new Image(); im.src = u; return (im.decode ? im.decode().catch(() => {}) : Promise.resolve()).then(() => pr(0.88 + 0.12 * (++n / us.length))); }));
  DECK.ready = true;
  return true;
}
// крупные картинки — когда впервые понадобятся
function deckBig() {
  if (!DECK.bigP) {
    DECK.bigP = fetchBytes(DECK_DIR + 'l.bin').then((b) => lockOpen(DECK.raw, b)).then((u) => {
      for (const [f, x] of Object.entries(unpackDeck(u))) DECK.big[f.replace(/\.\w+$/, '')] = URL.createObjectURL(new Blob([x], { type: deckType() }));
    }).catch(() => { DECK.bigP = null; });
  }
  return DECK.bigP;
}
const cardSrc = (c) => DECK.urls[c || 'back'] || '';

// ---------- экран замка ----------
function showLock(next) {
  const el = show('lock', `<div class="page lock"><div class="wrap">
    <div class="crest">${crestSVG()}</div>
    <h1 class="title">Harry Potter</h1>
    <p class="lead">Колода зашифрована. Ответьте на два вопроса — один раз на этом устройстве.</p>
    <form class="panel" id="lkForm" autocomplete="off">
      <div class="field"><label for="lkA">${esc(LOCK_Q[0])}</label><input type="text" id="lkA" autocapitalize="words" spellcheck="false" autocomplete="off"></div>
      <div class="field"><label for="lkB">${esc(LOCK_Q[1])}</label><input type="text" id="lkB" spellcheck="false" autocomplete="off"></div>
      <button class="btn wide" id="lkGo" type="submit">Открыть колоду</button>
      <p class="hint" id="lkSt" role="status"></p>
    </form>
    <div class="mbtns"><button class="btn ghost" id="lkWifi">Присоединиться по Wi‑Fi</button></div>
    <p class="hint center">По Wi‑Fi колоду передаст устройство, на котором она уже открыта.</p>
  </div></div>`);
  let busy = false;
  $('#lkForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const a = $('#lkA').value, b = $('#lkB').value;
    if (!a.trim() || !b.trim()) { $('#lkSt').textContent = 'Нужны оба ответа'; return; }
    busy = true;
    $('#lkGo').disabled = true;
    $('#lkSt').textContent = 'Проверяю…';
    document.activeElement && document.activeElement.blur();
    let ok = false;
    try { ok = await deckUnlock(a, b); } catch (err) { $('#lkSt').textContent = 'Нет связи с сайтом — откройте приложение с интернетом'; busy = false; $('#lkGo').disabled = false; return; }
    busy = false;
    $('#lkGo').disabled = false;
    if (!ok) { $('#lkSt').textContent = 'Не подходит. Попробуйте ещё раз'; sfx('no'); return; }
    openDeck(next);
  });
  $('#lkWifi').onclick = () => wifiGuestJoin(null, true);
  void el;
}

// загрузка колоды — под экраном загрузки (44-magic.js); меню рисуется под ним и открывается, когда он гаснет
async function openDeck(next) {
  const m = magicStart();
  try {
    await deckLoad((p) => m.set(p));
  } catch (e) {
    m.drop();
    show('lock', `<div class="page lock"><div class="wrap"><h1 class="title">Harry Potter</h1><p class="lead">Колода не загрузилась. Проверьте интернет и откройте приложение ещё раз.</p><div class="mbtns"><button class="btn" id="ldRe">Ещё раз</button></div></div></div>`);
    $('#ldRe').onclick = () => openDeck(next);
    return;
  }
  next();
  await m.finish();
}

// герб: четыре четверти цветами факультетов и золотые «HP» (тот же рисунок, что на значке)
function crestSVG() {
  return `<svg viewBox="0 0 120 140" aria-hidden="true"><defs><clipPath id="cr"><path d="M10 10h100v52c0 36-24 58-50 70C34 120 10 98 10 62z"/></clipPath>
  <linearGradient id="au" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6dd97"/><stop offset="1" stop-color="#b98a2e"/></linearGradient></defs>
  <g clip-path="url(#cr)"><rect x="10" y="10" width="50" height="62" fill="#8e1b21"/><rect x="60" y="10" width="50" height="62" fill="#1c5a37"/><rect x="10" y="72" width="50" height="62" fill="#b8860b"/><rect x="60" y="72" width="50" height="62" fill="#1f2f66"/></g>
  <path d="M10 10h100v52c0 36-24 58-50 70C34 120 10 98 10 62z" fill="none" stroke="url(#au)" stroke-width="5"/>
  <text x="60" y="86" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="46" font-weight="700" fill="url(#au)" stroke="#2a1a05" stroke-width="1.2" paint-order="stroke">HP</text></svg>`;
}
