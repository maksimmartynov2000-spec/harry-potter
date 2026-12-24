// ===================== СТОЛ: касания и перетаскивание =====================
// Карта из руки: перетащить на стол — ход, подкинуть или перевести; на карту стола — покрыть.
// Карту можно передвинуть внутри руки — так игрок сам раскладывает руку (порядок запоминается, 50-table handOrder).
// Касание карты в руке — выбрать её, потом касание стола или карты на столе; второе касание выбранной — на весь экран.
// Долгое касание любой открытой карты — тоже на весь экран.
// Карты стола тащатся все вместе: в бито или к себе в руку. Касание колоды — взять карту. Касание своей карты на столе — «Забрать».
// Ход не по правилам не проходит: карта возвращается, сверху — короткая причина.

const LONG_MS = 480, MOVE_PX = 8;
let GS = null;   // текущее касание

function doAct(a) {
  const c = App.ctrl;
  if (!c || !c.act) return;
  const r = c.act(a);
  if (r && r.ok === false) refused(r.why);
}
// ход не прошёл: брошенные карты — на место, причина — сверху
function refused(why) {
  if (why) toast(why);
  sfx('no');
  for (const o of R.els.values()) if (o.el._drop) { o.el._drop = null; snapEl(o.el); }
}

function cardKind(v, k) {
  if (v.hand.includes(k)) return 'hand';
  if (v.table.some((p) => p.a === k || p.d === k)) return 'table';
  if (/^dk/.test(k) || (k === v.trump && v.deck > 0)) return 'deck';
  if (/^o\d/.test(k)) return 'opp';
  if (k === 'tg') return 'trump';
  return '';
}
const inRect = (x, y, r, pad) => { pad = pad || 0; return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad; };

function bindTable(tbl) {
  tbl.addEventListener('pointerdown', onDown);
  tbl.addEventListener('contextmenu', (e) => e.preventDefault());
}

function onDown(e) {
  if (GS || !R.v || e.button > 0) return;
  const pop = $('#pop');
  if (pop && !pop.hidden && !e.target.closest('#pop')) { pop.hidden = true; e.preventDefault(); return; }
  if (e.target.closest('#pop, .mebar button, #gMenu, .endov, .banner')) return;
  const v = R.v;
  const cel = e.target.closest('.cd');
  const seat = e.target.closest('.seat');
  GS = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: Date.now(), moved: false };
  if (cel) {
    GS.k = cel.dataset.k; GS.el = cel; GS.kind = cardKind(v, GS.k);
    if (GS.kind === 'opp') { GS.kind = 'seat'; GS.p = +GS.k.slice(1, GS.k.indexOf('-')); }
    // карта ещё летит из колоды в руку: быстрые касания колоды должны брать карты, а не выбирать летящую
    if (GS.kind === 'hand' && cel._flyUntil > performance.now()) {
      const d = R.g && R.g.deck, dw = R.g && R.g.dw;
      if (d && v.deck > 0 && inRect(e.clientX, e.clientY, { left: d.x, top: d.y, right: d.x + dw, bottom: d.y + dw * AR }, 8)) { GS.kind = 'deck'; GS.k = 'dk0'; }
      else GS.kind = 'bg';
    }
  } else if (seat) { GS.kind = 'seat'; GS.p = +seat.dataset.p; }
  else GS.kind = 'bg';
  const face = GS.kind === 'hand' || GS.kind === 'table' || GS.kind === 'trump' || (GS.kind === 'deck' && GS.k === v.trump);
  if (face) GS.lp = setTimeout(() => { if (GS && !GS.moved) { const k = GS.k; endGesture(); zoomCard(k); } }, LONG_MS);
  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  e.preventDefault();
}

function onMove(e) {
  if (!GS || e.pointerId !== GS.id) return;
  e.preventDefault();
  const dx = e.clientX - GS.x0, dy = e.clientY - GS.y0;
  if (!GS.moved && Math.hypot(dx, dy) > MOVE_PX) {
    GS.moved = true;
    clearTimeout(GS.lp);
    startDrag();
  }
  if (!R.drag) return;
  for (const el of R.drag.els) el.style.translate = `${dx}px ${dy}px`;
  hover(e.clientX, e.clientY);
}

function startDrag() {
  const v = R.v;
  if (GS.kind === 'hand') {
    // места карт в руке — для перестановки пальцем
    const order = handOrder(v);
    const slots = order.map((c) => { const o = R.els.get(c); return o ? Object.assign({}, o.spec, { y: o.spec.y + (c === R.sel ? o.spec.w * AR * 0.2 : 0) }) : null; });
    R.drag = { kind: 'hand', k: GS.k, els: [GS.el], order, slots, pv: -1 };
    GS.el.classList.add('drag');
    if (R.sel && R.sel !== GS.k) R.sel = null;
  } else if (GS.kind === 'table') {
    const els = [];
    for (const p of v.table) { for (const c of [p.a, p.d]) if (c && R.els.get(c)) els.push(R.els.get(c).el); }
    R.drag = { kind: 'table', els };
    els.forEach((el) => el.classList.add('drag'));
  } else if (GS.kind === 'deck') {
    // карта из колоды «в руку»: тянем верхнюю рубашку
    const top = [...R.els.keys()].filter((k) => /^dk/.test(k)).sort().pop();
    const src = top ? R.els.get(top).el : GS.el;
    const ghost = src.cloneNode(true);
    ghost.classList.add('drag');
    ghost.style.zIndex = 300;
    $('#cards').appendChild(ghost);
    R.drag = { kind: 'deck', els: [ghost], ghost };
  }
}

function targetAt(x, y) {
  const v = R.v, d = R.drag;
  const zd = $('#zDisc'), zf = $('#zField'), zh = $('#zHand');
  if (d.kind === 'hand') {
    // непокрытая карта на столе под пальцем — покрыть
    for (const p of v.table) {
      if (p.d) continue;
      const o = R.els.get(p.a);
      if (o && inRect(x, y, o.el.getBoundingClientRect(), 6)) return { t: 'cover', on: p.a, el: o.el };
    }
    const mid = R.g.mid;
    if (zf && y < R.g.bar.y + 6 && y > mid.y - 10) return { t: 'play', el: zf };
    // внизу, у руки — переставить карту: встаёт на ближайшее место
    if (y >= R.g.bar.y + 6 && d.slots && d.slots.length > 1 && d.slots.every(Boolean)) {
      // рука в два ряда: палец выше нижнего ряда — ставим в верхний
      const up = R.g.rows[0], low = R.g.rows.length > 1 && y > R.g.handY + R.g.peek;
      let best = 0, bd = Infinity;
      d.slots.forEach((sl, i) => { if (R.g.rows.length > 1 && (i >= up) !== low) return; const dd = Math.abs(sl.x + sl.w / 2 - x); if (dd < bd) { bd = dd; best = i; } });
      return { t: 'order', i: best, el: null };
    }
    return null;
  }
  if (d.kind === 'table') {
    if (zd && inRect(x, y, zd.getBoundingClientRect(), 14)) return { t: 'bito', el: zd };
    if (zh && inRect(x, y, zh.getBoundingClientRect())) return { t: 'take', el: zh };
    return null;
  }
  if (d.kind === 'deck') {
    if (zh && y > R.g.bar.y - 20) return { t: 'draw', el: zh };
    return null;
  }
  return null;
}
function hover(x, y) {
  const t = targetAt(x, y);
  const prev = R.drag.tgt;
  if (prev && prev.el && (!t || prev.el !== t.el)) prev.el.classList.remove('on');
  if (t && t.el) t.el.classList.add('on');
  R.drag.tgt = t;
  if (R.drag.kind === 'hand') previewOrder(R.drag, t && t.t === 'order' ? t.i : -1);
}
// порядок руки, если отпустить карту на место i (-1 — как было)
function orderWith(d, i) {
  if (i < 0) return d.order.slice();
  const list = d.order.filter((c) => c !== d.k);
  list.splice(i, 0, d.k);
  return list;
}
// пока карту тащат вдоль руки, остальные расступаются
function previewOrder(d, i) {
  if (!d.slots || d.pv === i) return;
  d.pv = i;
  orderWith(d, i).forEach((c, j) => {
    const o = R.els.get(c);
    if (c === d.k || !o || !d.slots[j]) return;
    const ns = Object.assign({}, d.slots[j], { face: c });
    if (ns.x === o.spec.x && ns.y === o.spec.y) return;
    const prev = nowAt(o) || o.spec;
    applySpec(o.el, ns);
    flyFrom(o.el, prev, ns, false);
    o.spec = ns;
  });
}

function onUp(e) {
  if (!GS || e.pointerId !== GS.id) return;
  const g = GS;
  endGesture();
  if (R.drag) { drop(e.clientX, e.clientY); return; }
  if (!g.moved && Date.now() - g.t0 < LONG_MS) tap(g, e.clientX, e.clientY);
}
function onCancel(e) {
  if (!GS || e.pointerId !== GS.id) return;
  endGesture();
  if (R.drag) snapBack(R.drag);
}
function endGesture() {
  if (GS) clearTimeout(GS.lp);
  GS = null;
  window.removeEventListener('pointermove', onMove);
  window.removeEventListener('pointerup', onUp);
  window.removeEventListener('pointercancel', onCancel);
}

function snapBack(d) {
  if (d.kind === 'hand') previewOrder(d, -1);
  R.drag = null;
  if (d.tgt && d.tgt.el) d.tgt.el.classList.remove('on');
  for (const el of d.els) {
    const tr = el.style.translate;
    el.classList.remove('drag');
    el.style.translate = '';
    if (d.ghost) { el.remove(); continue; }
    if (tr) el.animate([{ translate: tr }, { translate: '0px 0px' }], { duration: 220, easing: 'cubic-bezier(.3,.7,.3,1)' });
  }
  flushPend();
}
function flushPend() {
  if (R.pend) { const v = R.pend; R.pend = null; renderGame(v); }
}

// карта брошена: запоминаем, где она сейчас, — перерисовка поведёт её отсюда
function drop(x, y) {
  const d = R.drag, t = targetAt(x, y);
  if (!t) { snapBack(d); return; }
  if (d.tgt && d.tgt.el) d.tgt.el.classList.remove('on');
  R.drag = null;
  for (const el of d.els) {
    el.classList.remove('drag');
    if (d.ghost) continue;
    const k = el.dataset.k, o = R.els.get(k);
    if (!o) continue;
    const [tx, ty] = (el.style.translate || '0px 0px').split(' ').map((s) => parseFloat(s) || 0);
    el._drop = Object.assign({}, o.spec, { x: o.spec.x + tx, y: o.spec.y + ty });
    // ответ хозяина не пришёл — вернуть карту на место
    setTimeout(() => { if (el._drop && el.isConnected) { el._drop = null; snapEl(el); } }, 2600);
  }
  if (d.ghost) d.ghost.remove();
  if (t.t === 'order') {
    // карта встала на новое место в руке — запомнить порядок и дорисовать (она долетит от пальца)
    setHandOrder(R.v, orderWith(d, t.i));
    R.sel = null;
    if (R.pend) flushPend(); else renderGame(R.v);
    return;
  }
  if (t.t === 'play') doAct({ t: 'play', c: d.k });
  else if (t.t === 'cover') doAct({ t: 'cover', c: d.k, on: t.on });
  else if (t.t === 'bito') doAct({ t: 'bito' });
  else if (t.t === 'take') doAct({ t: 'take' });
  else if (t.t === 'draw') doAct({ t: 'draw' });
  R.sel = null;
  flushPend();
}
function snapEl(el) {
  const tr = el.style.translate;
  el.style.translate = '';
  if (tr) el.animate([{ translate: tr }, { translate: '0px 0px' }], { duration: 220 });
}

function tap(g, x, y) {
  const v = R.v;
  if (v.phase !== 'play') return;
  if (g.kind === 'hand') {
    // второе касание выбранной карты — на весь экран
    if (R.sel === g.k) { zoomCard(g.k); return; }
    R.sel = g.k;
    sfx('pick');
    renderGame(v);
    return;
  }
  if (g.kind === 'deck') { doAct({ t: 'draw' }); return; }
  if (g.kind === 'table') {
    const pair = v.table.find((p) => p.a === g.k || p.d === g.k);
    if (R.sel && pair && pair.a === g.k && !pair.d) { const c = R.sel; R.sel = null; doAct({ t: 'cover', c, on: g.k }); return; }
    tablePop(v, g.k, pair, x, y);
    return;
  }
  if (g.kind === 'bg' && R.sel) {
    const f = R.g.field;
    if (y > R.g.mid.y - 10 && y < R.g.bar.y && x > f.x - 10 && x < f.x + f.w + 10) { const c = R.sel; R.sel = null; doAct({ t: 'play', c }); return; }
    R.sel = null;
    renderGame(v);
  }
}

// ---------- всплывающие кнопки ----------
function popAt(x, y, items) {
  const el = $('#pop');
  el.innerHTML = items.map((it, i) => `<button type="button" class="btn ${it.cls || ''}" data-i="${i}">${esc(it.t)}</button>`).join('');
  el.hidden = false;
  const W = window.innerWidth, H = window.innerHeight, r = el.getBoundingClientRect();
  el.style.left = clamp(x - r.width / 2, 8, W - r.width - 8) + 'px';
  el.style.top = clamp(y - r.height - 16, 8, H - r.height - 8) + 'px';
  $$('button', el).forEach((b) => b.addEventListener('click', () => { el.hidden = true; items[+b.dataset.i].fn(); }));
}
function tablePop(v, k, pair, x, y) {
  if (!pair) return;
  const owner = pair.a === k ? pair.ap : pair.dp;
  if (owner === v.me && (pair.d === k || !pair.d)) popAt(x, y, [{ t: 'Забрать карту', fn: () => doAct({ t: 'back', c: k }) }]);
}

// ---------- крупный просмотр ----------
// карта из руки — листать всю руку в том порядке, как она лежит; иначе — одна карта
function zoomCard(c) {
  const v = R.v;
  if (v && v.hand.includes(c)) { const h = handOrder(v); viewCards(h, h.indexOf(c)); return; }
  viewCards([c], 0);
}
