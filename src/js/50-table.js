// ===================== СТОЛ: раскладка и анимации =====================
// Каждая карта на экране — элемент с ключом: id карты (видимые карты), dk* (колода), ds* (бито), o{игрок}-{i} (рубашки
// в руках соперников). Раскладка geom() считает, где лежит каждый ключ; reconcile() переставляет элементы и
// анимирует перелёт (откуда карта пришла — по событиям партии: из колоды, из руки соперника, со стола…) и переворот.
// Размеры считаются под экран: iPhone стоя и боком, iPad, Mac.

const AR = 1006 / 711;  // высота карты к ширине (карта с тёмным бортиком вокруг золотой рамки)
const R = { ord: null, els: new Map(), lastEv: 0, sel: null, g: null, v: null, drag: null, pend: null, banQ: [], banOn: false, firstShown: '', overShown: '' };

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// небольшой «живой» поворот карты на столе — по её id, чтобы не прыгал от перерисовки
const jit = (s, k) => { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return ((h % 1000) / 1000 - 0.5) * k; };

function insets() {
  const cs = getComputedStyle(document.documentElement);
  const g = (n) => parseFloat(cs.getPropertyValue(n)) || 0;
  return { t: g('--sat'), r: g('--sar'), b: g('--sab'), l: g('--sal') };
}
// соперники по кругу: следующий за мной — слева
function others(v) {
  const n = v.players.length, out = [];
  for (let k = 1; k < n; k++) out.push((v.me + k) % n);
  return out;
}
// порядок карт в руке — как разложил сам игрок (перетаскиванием внутри руки); новые карты встают справа.
// Хранится на устройстве (hpd:hord) для этой партии; карта, которую забрали со стола, возвращается на своё место.
function handOrder(v) {
  const gid = v.size + '|' + v.trump;
  let st = R.ord && R.ord.g === gid ? R.ord : store.get('hord', null);
  if (!st || st.g !== gid || !Array.isArray(st.o)) st = { g: gid, o: [] };
  let grew = false;
  for (const c of v.hand) if (!st.o.includes(c)) { st.o.push(c); grew = true; }
  R.ord = st;
  if (grew) store.set('hord', st);
  return st.o.filter((c) => v.hand.includes(c));
}
// новый порядок руки (список карт руки) — запомнить
function setHandOrder(v, list) {
  const st = R.ord;
  st.o = list.concat(st.o.filter((c) => !list.includes(c)));
  store.set('hord', st);
}

// ---------- раскладка ----------
// рука в два ряда — только когда в один ряд от карты видно меньше HAND_MIN px (обычно телефон стоя, от 10 карт).
// Порядок тот же: сначала верхний ряд слева направо, потом нижний; карты чуть мельче, верхний ряд выглядывает на HAND_PEEK высоты
const HAND_MIN = 28, HAND_SMALL = 0.88, HAND_PEEK = 0.44;
const handStep = (n, hw, w) => (n > 1 ? Math.min(hw * 0.74, (w - hw * 1.12 - 8) / (n - 1)) : 0);
// веер руки: поворот и опускание i-й карты из n; наклон — до 8°, край опускается не больше FAN_Y ширины карты
const FAN_Y = 0.06;
function fan(n, hw, i) {
  const t = i - (n - 1) / 2, tm = Math.max(0.5, (n - 1) / 2), arc = Math.min(2.4, 16 / Math.max(1, n));
  return { r: t * arc, y: 2 + t * t * Math.min(arc * 0.35, hw * FAN_Y / (tm * tm)) };
}
// на сколько угол крайней карты ниже середины веера — столько места держим под рукой
const fanLow = (hw) => 3 + hw * FAN_Y + hw / 2 * Math.sin(8 * Math.PI / 180);

function geom(v) {
  const W = window.innerWidth, H = window.innerHeight, ins = insets();
  const x0 = ins.l + 8, x1 = W - ins.r - 8, y0 = Math.max(ins.t, 6) + 2, y1 = H - Math.max(ins.b, 6) - 2;
  const w = x1 - x0, h = y1 - y0;
  const land = W > H * 1.05;
  // подписи растут вместе с экраном: телефон — 1, iPad — около 1,3, компьютер — 1,4
  const ui = clamp(1 + (Math.min(W, H) - 600) / 750, 1, 1.4);
  const G = { W, H, x0, x1, y0, y1, land, ui, nameH: 22 * ui };
  // верх: соперники
  const topH = land ? clamp(h * 0.19, 60, 128 + 60 * (ui - 1)) : clamp(h * 0.14, 84, 156 + 40 * (ui - 1));
  // низ: моя рука и строка с именем
  // кнопки «Беру» и «Забирай» — 44 px; на низком экране строка ниже кнопки: та выступает вверх, под бито
  const barH = land && h < 480 ? 30 : Math.max(46, 34 * ui);
  let hw = Math.min(land ? h * 0.3 / AR : h * 0.205 / AR, w / (land ? 7.5 : 3.6), 150);
  const n1 = v.hand.length, two = n1 > 1 && handStep(n1, hw, w) < HAND_MIN;
  if (two) hw *= HAND_SMALL;
  // ряды руки: сколько карт в каждом
  G.rows = two ? [Math.ceil(n1 / 2), Math.floor(n1 / 2)] : [n1];
  G.peek = two ? hw * AR * HAND_PEEK : 0;
  const handH = hw * AR + G.peek;
  G.top = { x: x0, y: y0, w, h: topH };
  G.handY = Math.min(y1, H - fanLow(hw)) - handH;
  G.bar = { x: x0, y: G.handY - barH, w, h: barH };
  G.hw = hw;
  const mid = { x: x0, y: y0 + topH + 4, w, h: G.bar.y - (y0 + topH + 4) - 4 };
  G.mid = mid;
  // стол: подбираем сетку пар и размер карты; колода и бито — сбоку (боком) или полосой сверху (стоя)
  const n = Math.max(6, v.table.length);
  let best = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    let cw = hw;
    for (let it = 0; it < 4; it++) {
      const dw = cw * 0.78;
      const fw = land ? w - 2 * (dw * 1.55 + 12) : w;
      const fh = land ? mid.h : mid.h - (dw * AR + 14);
      cw = Math.min(fw / (cols * 1.3 + 0.1), fh / (rows * AR * 1.24 + 0.1), hw * 1.1, 170);
    }
    if (!best || cw > best.cw) best = { cols, rows, cw };
  }
  const cw = Math.max(28, best.cw), dw = Math.min(cw * 0.78, hw * 0.9), ch = cw * AR;
  G.cw = cw; G.dw = dw;
  if (land) {
    const colW = dw * 1.55 + 12;
    G.deck = { x: mid.x + 4, y: mid.y + mid.h / 2 - dw * AR / 2 };
    G.disc = { x: mid.x + mid.w - colW + 10, y: mid.y + mid.h / 2 - dw * AR / 2 };
    G.field = { x: mid.x + colW, y: mid.y, w: mid.w - 2 * colW, h: mid.h };
  } else {
    const sh = dw * AR + 14;
    G.deck = { x: mid.x + 6, y: mid.y + 4 };
    G.disc = { x: mid.x + mid.w - dw - 14, y: mid.y + 4 };
    G.field = { x: mid.x, y: mid.y + sh, w: mid.w, h: mid.h - sh };
  }
  // ячейки пар — по центру стола
  const pw = cw * 1.3, ph = ch * 1.24;
  const cols = best.cols;
  const rowsUsed = Math.max(1, Math.ceil(Math.max(v.table.length, 1) / cols));
  const gw = cols * pw, gh = rowsUsed * ph;
  const fx = G.field.x + (G.field.w - gw) / 2, fy = G.field.y + Math.max(0, (G.field.h - gh) / 2);
  G.slot = (i) => {
    const r = Math.floor(i / cols), c = i % cols;
    // неполный последний ряд — тоже по центру
    const inRow = r === rowsUsed - 1 ? v.table.length - r * cols : cols;
    const off = (cols - Math.max(1, inRow)) * pw / 2;
    return { x: fx + off + c * pw + (pw - cw * 1.2) / 2, y: fy + r * ph + (ph - ch * 1.18) / 2 };
  };
  // соперники: места по верху слева направо
  const opp = others(v), sx0 = x0 + 50, sw = (x1 - sx0) / Math.max(1, opp.length);
  const ow = clamp((topH - G.nameH - 8) / AR, 20, 64 * ui);
  G.seats = {};
  opp.forEach((p, i) => { G.seats[p] = { x: sx0 + i * sw, y: y0, w: sw, h: topH, ow, cx: sx0 + i * sw + sw / 2 }; });
  return G;
}

// где должна лежать каждая карта
function sceneOf(v, G) {
  const S = new Map();
  const put = (k, x, y, w, r, face, z, cls) => S.set(k, { x, y, w, r: r || 0, face: face || null, z: z || 1, cls: cls || '' });
  // колода: несколько рубашек стопкой, козырь под ней поперёк
  const deckN = v.deck;
  if (deckN > 0) {
    const tr = v.trump;
    put(tr, G.deck.x + G.dw * 0.32, G.deck.y, G.dw, 90, tr, 1);
    const layers = deckN > 1 ? Math.min(4, Math.ceil((deckN - 1) / 8)) : 0;
    for (let i = 0; i < layers; i++) put('dk' + i, G.deck.x - i * 1.2, G.deck.y - i * 1.2, G.dw, 0, null, 2 + i, 'deck');
  } else if (v.trump) {
    put('tg', G.deck.x + G.dw * 0.1, G.deck.y, G.dw * 0.8, 0, v.trump, 1, 'ghost');
  }
  // бито
  const dn = v.disc > 0 ? Math.min(6, Math.ceil(v.disc / 5)) : 0;
  for (let i = 0; i < dn; i++) put('ds' + i, G.disc.x + jit('d' + i, 10), G.disc.y + jit('e' + i, 8), G.dw, 12 + jit('r' + i, 40), null, 2 + i, 'disc');
  // стол
  v.table.forEach((p, i) => {
    const s = G.slot(i);
    put(p.a, s.x, s.y, G.cw, jit(p.a, 5), p.a, 10 + i * 2);
    if (p.d) put(p.d, s.x + G.cw * 0.2, s.y + G.cw * AR * 0.18, G.cw, 7 + jit(p.d, 6), p.d, 11 + i * 2);
  });
  // соперники: рубашки веером
  for (const p of others(v)) {
    const st = G.seats[p], n = v.players[p].n, show = Math.min(n, 8);
    const step = Math.min(st.ow * 0.32, (st.w * 0.7 - st.ow) / Math.max(1, show - 1));
    const fw = st.ow + step * (show - 1);
    for (let i = 0; i < show; i++) {
      const t = show > 1 ? i / (show - 1) - 0.5 : 0;
      put(`o${p}-${i}`, st.cx - fw / 2 + i * step, st.y + G.nameH + Math.abs(t) * 4, st.ow, t * 16, null, 2 + i, 'opp');
    }
  }
  // моя рука
  const hand = handOrder(v);
  const hw = G.hw;
  hand.forEach((c, k) => {
    const row = k < G.rows[0] ? 0 : 1, n = G.rows[row], i = row ? k - G.rows[0] : k;
    const step = handStep(n, hw, G.x1 - G.x0), tw = hw + step * (n - 1), f = fan(n, hw, i);
    const lift = c === R.sel ? hw * AR * 0.2 : 0;
    put(c, (G.x0 + G.x1) / 2 - tw / 2 + i * step, G.handY + row * G.peek + f.y - lift, hw, f.r, c, 40 + k, 'mine');
  });
  return S;
}

// ---------- элементы карт ----------
function mkCard(k) {
  const el = document.createElement('div');
  el.className = 'cd';
  el.dataset.k = k;
  el.innerHTML = `<div class="in"><img class="f" alt="" draggable="false"><img class="b" alt="" draggable="false" src="${cardSrc('back')}"></div>`;
  return el;
}
function applySpec(el, s) {
  el.style.left = s.x + 'px';
  el.style.top = s.y + 'px';
  el.style.width = s.w + 'px';
  el.style.height = s.w * AR + 'px';
  el.style.transform = `rotate(${s.r}deg)`;
  el.style.zIndex = s.z;
  el.className = 'cd' + (s.cls ? ' ' + s.cls : '') + (s.face ? '' : ' down') + (s.face && s.face === R.sel ? ' sel' : '');
  if (s.face) {
    const f = el.firstChild.firstChild;
    const src = cardSrc(s.face);
    if (f.getAttribute('src') !== src) f.src = src;
    el.setAttribute('aria-label', cardName(s.face));
  } else el.removeAttribute('aria-label');
}
const DUR = () => (calm() ? 120 : 330);
// стопка летит волной: каждая следующая карта на WAVE мс позже, но не больше WAVE_MAX — весь перелёт короче 0,6 с
const WAVE = 22, WAVE_MAX = 180;
const waveAt = (i) => (calm() ? 0 : Math.min(i * WAVE, WAVE_MAX));
// анимация с паузой в начале (wait) и, если надо, с тихим хвостом: вся волна заканчивается разом, через R.flyAll мс.
// Пауза и хвост — отрезки самой анимации, а не delay: каждый отдельный старт и финиш заставляет браузер
// пересчитывать стили, а так весь полёт считает видеоускоритель
function play(el, frames, wait, dur, fill) {
  const all = Math.max(R.flyAll || 0, wait + dur), n = frames.length;
  const fr = frames.map((k, i) => ({ ...k, offset: (wait + (k.offset == null ? i / (n - 1) : k.offset) * dur) / all }));
  if (wait) fr.unshift({ ...frames[0], easing: 'linear', offset: 0 });
  if (all > wait + dur) fr.push({ ...frames[n - 1], offset: 1 });
  return el.animate(fr, { duration: all, fill: fill || 'none' });
}
// дальний перелёт: карту чуть приподнимают и мягко кладут — кадр масштаба внутри той же анимации
const LIFT = { scale: '1.07', offset: 0.35, easing: 'ease-in-out' };
const flight = (from, to, ease, far) => (far && !calm()
  ? [{ transform: from, scale: '1', easing: ease }, LIFT, { transform: to, scale: '1' }]
  : [{ transform: from, easing: ease }, { transform: to }]);
// переворот r0 → r1 — на стороне карты, с объёмом
function turnIn(el, r0, r1, wait, dur, fill) {
  const at = (r) => `${calm() ? '' : 'perspective(900px) '}rotateY(${r}deg)`;
  play(el.firstChild, [{ transform: at(r0), easing: 'cubic-bezier(.35,.3,.35,1)' }, { transform: at(r1) }], wait, dur, fill);
}

// положение p карты, которая по раскладке стоит в base
function tfm(base, p) {
  const dx = p.x + p.w / 2 - base.x - base.w / 2, dy = p.y + p.w * AR / 2 - base.y - base.w * AR / 2;
  return `translate(${dx}px,${dy}px) scale(${p.w / base.w}) rotate(${p.r}deg)`;
}
// где карта видна прямо сейчас, если она в полёте (иначе null): новый полёт начинается отсюда, без прыжка
function nowAt(o) {
  const an = o.el._an, s = o.spec;
  if (!an || (an.playState !== 'running' && an.playState !== 'paused')) return null;
  const cs = getComputedStyle(o.el), m = new DOMMatrixReadOnly(cs.transform), up = parseFloat(cs.scale) || 1;   // up — карта приподнята
  const w = s.w * Math.hypot(m.a, m.b) * up;
  return { x: s.x + s.w / 2 + m.e * up - w / 2, y: s.y + s.w * AR / 2 + m.f * up - w * AR / 2, w, r: Math.atan2(m.b, m.a) * 180 / Math.PI, face: s.face };
}
const stopFly = (el) => { if (el._an) { el._an.cancel(); el._an = null; } };
const sameSpot = (a, b) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.r - b.r) < 0.5;

// перелёт: элемент уже стоит в конце пути (b), анимируем из начала (a)
function flyFrom(el, a, b, flip, delay) {
  stopFly(el);
  if (sameSpot(a, b) && !flip) return;
  const wait = delay || 0, dur = DUR() + (flip ? 60 : 0);
  const far = Math.hypot(a.x - b.x, a.y - b.y);
  el._an = play(el, flight(tfm(b, a), tfm(b, b), 'cubic-bezier(.2,.75,.25,1)', far > 120), wait, dur);
  // дальний перелёт — пока летит, касание по ней не считается касанием карты (см. onDown)
  if (far > 40) el._flyUntil = performance.now() + wait + dur;
  if (flip) turnIn(el, 180, 0, wait, dur);
}
// улетает из a в b и исчезает; base — где элемент стоит по раскладке
function flyAway(el, base, a, b, flip, delay) {
  stopFly(el);
  const wait = delay || 0, dur = DUR();
  el.style.zIndex = 90;
  const an = play(el, flight(tfm(base, a), tfm(base, b), 'cubic-bezier(.3,.6,.3,1)', true), wait, dur, 'forwards');
  if (flip) turnIn(el, 0, 180, wait, dur, 'forwards');
  return an.finished.catch(() => 0);
}

// откуда/куда — по событиям партии
function zoneSpec(G, v, zone, p) {
  if (zone === 'deck') return { x: G.deck.x, y: G.deck.y, w: G.dw, r: 0, face: null };
  if (zone === 'disc') return { x: G.disc.x, y: G.disc.y, w: G.dw, r: 14, face: null };
  if (zone === 'table') { const f = G.field; return { x: f.x + f.w / 2 - G.cw / 2, y: f.y + f.h / 2 - G.cw * AR / 2, w: G.cw, r: 0 }; }
  if (zone === 'h') {
    if (p === v.me) return { x: (G.x0 + G.x1) / 2 - G.hw / 2, y: G.handY, w: G.hw, r: 0 };
    const st = G.seats[p];
    if (st) return { x: st.cx - st.ow / 2, y: st.y + G.nameH, w: st.ow, r: 0, face: null };
  }
  return null;
}

function reconcile(v, G, evs, anim) {
  const layer = $('#cards');
  if (!layer) return;
  const S = sceneOf(v, G);
  const src = {}, dst = {}, hidTo = {}, landTo = {};
  for (const e of evs) {
    if (!e.cs) continue;
    for (const c of e.cs) {
      if (c) { if (!src[c]) src[c] = { z: e.from, p: e.p }; dst[c] = { z: e.to, p: e.p }; if (e.from === 'table') landTo[e.to === 'disc' ? 'ds' : 'o' + e.p + '-'] = 1; }
      else if (e.to === 'h' && (e.from === 'deck' || e.from === 'disc')) hidTo[e.p] = e.from;
    }
  }
  const lastDrawP = (() => { for (let i = evs.length - 1; i >= 0; i--) if (evs[i].k === 'draw' && evs[i].from === 'deck') return evs[i].p; return null; })();
  // сначала прочитать, где летящие карты сейчас, потом двигать: иначе браузер пересчитывает страницу на каждой карте
  const cur = new Map();
  if (anim) for (const [k, o] of R.els) { const p = nowAt(o); if (p) cur.set(k, p); }
  let delay = 0, wave = 0;
  R.flyAll = DUR() + waveAt(Math.max(0, Object.values(src).filter((x) => x.z === 'table').length - 1));
  const offTable = (k) => src[k] && src[k].z === 'table';   // стопка со стола — волной
  for (const [k, s] of S) {
    const o = R.els.get(k);
    if (o) {
      // летит туда же — пусть долетает
      if (cur.has(k) && !o.el._drop && sameSpot(o.spec, s) && o.spec.face === s.face) { applySpec(o.el, s); o.spec = s; continue; }
      const prev = o.el._drop || cur.get(k) || o.spec;
      if (!anim) stopFly(o.el);
      if (o.el._drop) { o.el.style.translate = ''; o.el._drop = null; }
      applySpec(o.el, s);
      if (anim) flyFrom(o.el, prev, s, !prev.face && !!s.face, offTable(k) ? waveAt(wave++) : 0);
      o.spec = s;
    } else {
      const el = mkCard(k);
      applySpec(el, s);
      layer.appendChild(el);
      R.els.set(k, { el, spec: s });
      if (!anim) continue;
      let from = null;
      if (src[k]) from = zoneSpec(G, v, src[k].z, src[k].p);
      else if (/^o\d/.test(k)) { const p = +k.slice(1, k.indexOf('-')); if (hidTo[p]) from = zoneSpec(G, v, hidTo[p], null); }
      else if (k === 'tg') from = null;
      if (from) { flyFrom(el, from, s, from.face === null && !!s.face, delay); delay = calm() ? 0 : Math.min(delay + 45, WAVE_MAX); }
      // рубашка, под которую сейчас прилетят карты со стола, проявляется, когда они долетают
      else play(el, [{ opacity: 0 }, { opacity: 1 }], !calm() && landTo[/^ds/.test(k) ? 'ds' : k.slice(0, k.indexOf('-') + 1)] ? DUR() * 0.7 : 0, 140);
    }
  }
  const gone = [], landed = [];
  for (const [k, o] of R.els) {
    if (S.has(k)) continue;
    R.els.delete(k);
    if (!anim) { o.el.remove(); continue; }
    let to = null;
    if (dst[k]) to = zoneSpec(G, v, dst[k].z, dst[k].p);
    else if (k === v.trump && lastDrawP != null) to = zoneSpec(G, v, 'h', lastDrawP);
    if (to && to.face === undefined) to.face = o.spec.face;
    const from = o.el._drop || cur.get(k) || o.spec;
    if (o.el._drop) { o.el.style.translate = ''; o.el._drop = null; }
    if (to) { gone.push(o.el); landed.push(flyAway(o.el, o.spec, from, to, !!o.spec.face && !to.face, offTable(k) ? waveAt(wave++) : 0)); }
    else o.el.remove();
  }
  // улетевшие карты убираем все разом, когда долетит последняя: по одной — это лишняя работа в каждом кадре
  if (gone.length) Promise.all(landed).then(() => gone.forEach((el) => el.remove()));
  R.flyAll = 0;
}

// ---------- подписи: имена, роли, колода ----------
function seatTag(v, p) {
  const P = v.players[p];
  const tags = [];
  if (P.place) tags.push('<i class="tag out">вышел</i>');
  else if (v.phase === 'play' && v.started) {
    if (p === v.att) tags.push('<i class="tag att">ходит</i>');
    if (p === v.def) tags.push(P.say === 'take' ? (p === v.me ? '<i class="tag say">беру</i>' : '<i class="tag say">берёт</i>') : '<i class="tag def">отбивается</i>');
    else if (P.say === 'done') tags.push('<i class="tag say">забирай</i>');
  }
  if (App.ctrl && App.ctrl.offline && App.ctrl.offline(p)) tags.push('<i class="tag off">нет связи</i>');
  return tags.join('');
}
function labels(v, G) {
  const seats = $('#lblS'), bar = $('#meBar');
  if (!seats) return;
  const turn = awaited(v);
  glow(v, G, turn);
  let h = '';
  for (const p of others(v)) {
    const st = G.seats[p], P = v.players[p];
    h += `<button type="button" class="seat${turn.includes(p) ? ' turn' : ''}" data-p="${p}" style="left:${st.x}px;top:${st.y}px;width:${st.w}px;height:${st.h}px">`
      + `<span class="nm"><b>${esc(P.name)}</b></span>`
      + `<span class="row" style="top:${G.nameH + st.ow * AR * 0.5}px"><span class="cnt">${P.n}</span>${seatTag(v, p)}</span>`
      + '</button>';
  }
  if (v.deck > 0) h += `<span class="dcnt" style="left:${G.deck.x}px;top:${G.deck.y + G.dw * AR + 2}px;width:${G.dw}px">${v.deck}</span>`;
  else if (v.trump) h += `<span class="dcnt" style="left:${G.deck.x}px;top:${G.deck.y + G.dw * AR + 2}px;width:${G.dw}px">козырь</span>`;
  const me = v.players[v.me];
  const iDef = v.def === v.me && v.phase === 'play';
  const canSay = iDef && v.table.some((p) => !p.d) && me.say !== 'take';
  // подкидываю, а отбивающийся сказал «Беру»: «Забирай» — больше не подкидываю
  const canDone = v.phase === 'play' && v.def != null && v.def !== v.me && v.players[v.def].say === 'take'
    && (v.atk || []).includes(v.me) && me.n > 0 && me.say !== 'done';
  $('#tbl').style.setProperty('--ui', G.ui.toFixed(3));
  putHTML(seats, h);
  Object.assign(bar.style, { left: G.bar.x + 'px', top: G.bar.y + 'px', width: G.bar.w + 'px', height: G.bar.h + 'px' });
  bar.classList.toggle('turn', turn.includes(v.me));
  putHTML($('#meNm'), `<b>${esc(me.name)}</b>${seatTag(v, v.me)}`);
  if (putHTML($('#meBtn'), `${canSay ? '<button type="button" class="btn sm" id="gTake">Беру</button>' : ''}${canDone ? '<button type="button" class="btn sm" id="gDone">Забирай</button>' : ''}`)) {
    const tk = $('#gTake'), dn = $('#gDone');
    if (tk) tk.onclick = () => doAct({ t: 'say', s: 'take' });
    if (dn) dn.onclick = () => doAct({ t: 'say', s: 'done' });
  }
}

// чей ход: мягкое сияние на сукне под местом игрока или под моей строкой. Пятна стоят на местах, меняется только прозрачность:
// не мигает, а переходит от одного к другому
function glow(v, G, turn) {
  const el = $('#glow'), box = (x, y, w, h) => `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
  putHTML(el, others(v).map((p) => { const st = G.seats[p], w = Math.min(st.w * 1.3, st.ow * 5), e = st.h * 0.3; return `<i data-p="${p}" style="${box(st.cx - w / 2, st.y - e, w, st.h + 2 * e)}"></i>`; }).join('')
    + `<i class="me" data-p="${v.me}" style="${box(0, G.bar.y - 18, G.W, G.bar.h + 36)}"></i>`);
  for (const i of el.children) i.classList.toggle('on', turn.includes(+i.dataset.p));
}

// зоны для перетаскивания — подсветка
function zones(G) {
  const el = $('#zones');
  if (!el) return;
  const f = G.field;
  el.innerHTML = `<div class="zf" id="zField" style="left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.h}px"></div>`
    + `<div class="zd" id="zDisc" style="left:${G.disc.x - 10}px;top:${G.disc.y - 10}px;width:${G.dw + 20}px;height:${G.dw * AR + 20}px"><span>бито</span></div>`
    + `<div class="zh" id="zHand" style="left:${G.x0}px;top:${G.handY - 10}px;width:${G.x1 - G.x0}px;height:${G.y1 - G.handY + 10}px"></div>`;
}

// ---------- экран партии ----------
function gameShell() {
  show('game', `<div class="tbl" id="tbl">
    <div id="glow" aria-hidden="true"></div><div id="zones"></div><div id="cards"></div><div id="lbl"><div id="lblS"></div><div class="mebar" id="meBar"><span class="nm" id="meNm"></span><span class="mb" id="meBtn"></span></div></div>
    <button type="button" class="gmenu" id="gMenu" aria-label="Меню"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
    <div class="pop" id="pop" hidden></div><div class="banner" id="banner" hidden></div><div class="endov" id="endov" hidden></div>
  </div>`);
  R.els = new Map();
  R.sel = null;
  $('#gMenu').onclick = () => gameMenu();
  bindTable($('#tbl'));
}

// перерисовать партию; force — без анимации (поворот экрана, смена порядка карт)
function renderGame(v, still) {
  if (!v) return;
  if (R.drag) { R.pend = v; return; }   // тащат карту — дорисуем после
  const fresh = App.screen !== 'game' || !$('#tbl');
  if (fresh) { gameShell(); R.lastEv = v.evn; R.overShown = ''; }
  const evs = (v.ev || []).filter((e) => e.n > R.lastEv);
  if (v.evn < R.lastEv) R.lastEv = 0;
  R.lastEv = v.evn;
  if (R.sel && !v.hand.includes(R.sel)) R.sel = null;
  R.v = v;
  const G = geom(v);
  R.g = G;
  reconcile(v, G, evs, !fresh && !still);
  labels(v, G);
  zones(G);
  if (!fresh) for (const e of evs) onEvent(v, e);
  noticeFirst(v);
  if (v.phase === 'over') showOver(v, !fresh && evs.some((e) => e.k === 'over'));
  else $('#endov').hidden = true;
}

// ---------- события: звук и объявления ----------
function pname(v, p) { return p === v.me ? 'Вы' : (v.players[p] ? v.players[p].name : ''); }
function onEvent(v, e) {
  const mine = e.p === v.me;
  switch (e.k) {
    case 'play': case 'transfer': sfx('card'); break;
    case 'cover': sfx('cover'); break;
    case 'draw': sfx('draw'); break;
    case 'bito': sfx('bito'); break;
    case 'take': sfx('take'); break;
    case 'back': sfx('pick'); break;
    case 'say': if ((e.s === 'take' || e.s === 'done') && !mine) sfx('say'); break;
    default: break;
  }
}
function banner(title, sub, kind) {
  R.banQ.push({ title, sub, kind });
  if (!R.banOn) nextBanner();
}
function nextBanner() {
  const b = R.banQ.shift(), el = $('#banner');
  if (!b || !el) { R.banOn = false; return; }
  R.banOn = true;
  el.className = 'banner ' + (b.kind || '');
  el.innerHTML = `<b>${esc(b.title)}</b>${b.sub ? `<span>${esc(b.sub)}</span>` : ''}`;
  el.hidden = false;
  el.animate([{ opacity: 0, transform: 'translate(-50%,-50%) scale(.85)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.3,1.2)' });
  setTimeout(() => {
    const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260 });
    a.onfinish = () => { el.hidden = true; nextBanner(); };
  }, 2300);
}
// кто ходит первым — один раз за партию, когда все набрали по шесть
function noticeFirst(v) {
  if (!v.deal || !v.dealt || v.first == null) return;
  const key = (App.ctrl && App.ctrl.gid ? App.ctrl.gid() : '') + ':' + v.trump;
  if (R.firstShown === key) return;
  R.firstShown = key;
  banner(v.first === v.me ? 'Вы ходите первым' : `Первым ходит ${v.players[v.first].name}`, v.first === v.me ? 'У вас младший козырь' : 'У этого игрока младший козырь', '');
}

// золотые искры вокруг герба: только transform и opacity, один раз
function sparks(n) {
  let h = '';
  for (let i = 0; i < n; i++) {
    const a = (i + Math.random()) / n * 2 * Math.PI, d = 90 + Math.random() * 130;
    h += `<i style="--x:${Math.round(Math.cos(a) * d)}px;--y:${Math.round(Math.sin(a) * d * 0.8 - 20)}px;--s:${(3 + Math.random() * 5).toFixed(1)}px;--d:${(0.1 + Math.random() * 0.6).toFixed(2)}s"></i>`;
  }
  return `<div class="eo-sp" aria-hidden="true">${h}</div>`;
}
// конец партии: победа — герб сияет, искры; дурак — герб притушен, спокойно; ничья — без искр.
// Кнопки работают сразу, анимация — только если партия закончилась на глазах
function showOver(v, fresh) {
  const el = $('#endov');
  const key = (App.ctrl && App.ctrl.gid ? App.ctrl.gid() : '') + ':' + v.evn;
  if (R.overShown === key && !el.hidden) return;   // уже показано: кнопку под пальцем не перерисовываем
  const kind = v.fool == null ? 'draw' : v.fool === v.me ? 'lose' : 'win';
  const live = fresh && R.overShown !== key && !calm();
  let title, sub;
  if (v.fool == null) { title = 'Ничья'; sub = 'Последние карты вышли одновременно'; }
  else if (v.fool === v.me) { title = 'Вы остались дураком'; sub = 'В следующий раз повезёт'; }
  else { title = `Дурак — ${v.players[v.fool].name}`; sub = v.players[v.me].place === 1 ? 'Вы вышли первым' : 'Вы не дурак'; }
  if (fresh && R.overShown !== key) { sfx(v.fool === v.me ? 'lose' : 'win'); }
  R.overShown = key;
  const c = App.ctrl;
  el.className = `endov ${kind}${live ? ' live' : ''}`;
  el.innerHTML = `<div class="endbox"><div class="eo-crest">${crestHTML()}${live && kind === 'win' ? sparks(28) : ''}</div><h2>${esc(title)}</h2><p>${esc(sub)}</p><div class="acts">`
    + (c && c.again ? '<button class="btn" id="eoAgain">Ещё партия</button>' : '<p class="hint">Новую партию начинает хозяин</p>')
    + '<button class="btn sec" id="eoMenu">В меню</button></div></div>';
  el.hidden = false;
  if ($('#eoAgain')) $('#eoAgain').onclick = () => c.again();
  $('#eoMenu').onclick = () => { if (c) c.finish(); showMenu(); };
}

window.addEventListener('resize', () => { if (App.screen === 'game' && R.v) { clearTimeout(R.rt); R.rt = setTimeout(() => renderGame(R.v, true), 60); } });
