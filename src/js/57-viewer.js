// ===================== КАРТА НА ВЕСЬ ЭКРАН И ВСЯ КОЛОДА =====================
// viewCards(список, номер) — карта крупно на тёмном фоне, целиком в любой ориентации; листать — свайпом, стрелками на экране или клавишами,
// закрыть — касанием, крестиком или Esc. Увеличить — двумя пальцами, кнопками «−»/«+», двойным касанием, колёсиком или трекпадом (до 4 раз);
// увеличенную карту двигают одним пальцем. Сначала показывается обычная картинка, крупная подменяет её, когда загрузится.
// showDeck() — экран «Колода» из меню: все карты по факультетам и рубашка.

const cardTitle = (c) => { const t = c === 'back' ? 'Рубашка' : cardName(c); return t.charAt(0).toUpperCase() + t.slice(1); };

function viewCards(list, i) {
  list = list.filter((c) => DECK.urls[c]);
  if (!list.length) return;
  i = Math.max(0, Math.min(list.length - 1, i | 0));
  const many = list.length > 1;
  const s = openSheet(`<div class="vw${many ? ' many' : ''}" id="vw">
    <div class="vw-stage" id="vwStage"><img class="vw-img" id="vwImg" alt="" draggable="false"></div>
    <div class="vw-zoom"><button type="button" class="vw-zb" id="vwOut" aria-label="Уменьшить">−</button><button type="button" class="vw-zb" id="vwIn" aria-label="Увеличить">+</button></div>
    ${many ? '<button type="button" class="vw-nav prev" id="vwPrev" aria-label="Предыдущая">‹</button><button type="button" class="vw-nav next" id="vwNext" aria-label="Следующая">›</button>' : ''}
    <button type="button" class="vw-x" data-close aria-label="Закрыть">×</button>
  </div>`, { cls: 'zoomsh', onClose: () => { document.removeEventListener('keydown', onKey); window.removeEventListener('resize', fit); document.removeEventListener('gesturestart', noGesture); clearTimeout(tapT); } });
  const vw = $('#vw'), img = $('#vwImg'), stage = $('#vwStage');
  const srcOf = (c) => DECK.big[c] || cardSrc(c);

  // ---- увеличение: Z.s — во сколько раз, Z.x/Z.y — сдвиг от середины (в пикселях экрана) ----
  const Z = { s: 1, x: 0, y: 0, w: 0, h: 0, W: 0, H: 0 };
  // карта целиком вписывается в свободное место (и стоя, и боком) — размер считаем сами, без процентов высоты
  function fit() {
    const W = stage.clientWidth, H = stage.clientHeight;
    if (!W || !H) return;
    const ar = img.naturalWidth && img.naturalHeight ? img.naturalHeight / img.naturalWidth : AR;
    let w = W, h = W * ar;
    if (h > H) { h = H; w = H / ar; }
    Object.assign(Z, { w, h, W, H });
    img.style.width = w + 'px';
    img.style.height = h + 'px';
    apply(false);
  }
  function apply(anim) {
    Z.s = clamp(Z.s, 1, VW_ZMAX);
    if (Z.s < 1.001) { Z.s = 1; Z.x = 0; Z.y = 0; }
    const mx = Math.max(0, (Z.w * Z.s - Z.W) / 2), my = Math.max(0, (Z.h * Z.s - Z.H) / 2);
    Z.x = clamp(Z.x, -mx, mx);
    Z.y = clamp(Z.y, -my, my);
    img.style.transition = anim ? '' : 'none';
    img.style.transform = Z.s === 1 ? '' : `translate(${Z.x.toFixed(1)}px, ${Z.y.toFixed(1)}px) scale(${Z.s.toFixed(3)})`;
    vw.classList.toggle('zoomed', Z.s > 1);
    $('#vwOut').disabled = Z.s <= 1;
    $('#vwIn').disabled = Z.s >= VW_ZMAX - 0.001;
    img.dataset.z = Z.s.toFixed(2);
  }
  // увеличить до ns так, чтобы точка (px, py) — от середины места под карту — осталась под пальцем
  function zoomAt(ns, px, py, anim) {
    ns = clamp(ns, 1, VW_ZMAX);
    const k = ns / Z.s;
    Z.x = px - (px - Z.x) * k;
    Z.y = py - (py - Z.y) * k;
    Z.s = ns;
    apply(anim);
  }
  const rel = (x, y) => { const r = stage.getBoundingClientRect(); return [x - r.left - r.width / 2, y - r.top - r.height / 2]; };
  const reset = (anim) => { Z.s = 1; Z.x = 0; Z.y = 0; apply(anim); };

  function paint() {
    const c = list[i];
    img.src = srcOf(c);
    img.alt = cardTitle(c);
    // без подписи (решение владельца): только картинка; номер — для проверок
    img.dataset.c = c;
    img.dataset.i = String(i + 1);
    img.dataset.n = String(list.length);
  }
  function go(d) {
    if (!many) return;
    const n = (i + d + list.length) % list.length;
    const from = d > 0 ? 1 : -1;
    i = n;
    reset(false);
    paint();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      img.animate([{ translate: `${from * 40}% 0`, scale: 0.92, opacity: 0 }, { translate: '0 0', scale: 1, opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
    sfx('pick');
  }
  function onKey(e) {
    if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'Escape') s.close();
    else if (e.key === '+' || e.key === '=') zoomAt(Z.s * VW_STEP, 0, 0, true);
    else if (e.key === '-') zoomAt(Z.s / VW_STEP, 0, 0, true);
    else if (e.key === '0') reset(true);
  }
  // Safari: жест двумя пальцами не должен увеличивать всю страницу
  const noGesture = (e) => e.preventDefault();
  document.addEventListener('gesturestart', noGesture);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', fit);
  img.addEventListener('load', fit);
  if (many) {
    $('#vwPrev').onclick = (e) => { e.stopPropagation(); go(-1); };
    $('#vwNext').onclick = (e) => { e.stopPropagation(); go(1); };
  }
  $('#vwIn').onclick = () => zoomAt(Z.s * VW_STEP, 0, 0, true);
  $('#vwOut').onclick = () => zoomAt(Z.s / VW_STEP, 0, 0, true);

  // ---- пальцы: один — листать (или двигать увеличенную), два — увеличивать; двойное касание — крупно/обратно ----
  const pts = new Map();
  let sw = null, pin = null, lastTap = null, tapT = 0;
  const mid = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
  function startOne(e, still) {
    sw = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, t0: Date.now(), pan: Z.s > 1, zx: Z.x, zy: Z.y, still };
  }
  stage.addEventListener('pointerdown', (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* уже отпущен */ }
    if (pts.size === 2) {
      // второй палец — начинаем увеличение, листание отменяем
      if (sw && !sw.pan) apply(false);
      sw = null;
      const m = mid(), [px, py] = rel(m.x, m.y);
      pin = { d0: m.d, s0: Z.s, ux: (px - Z.x) / Z.s, uy: (py - Z.y) / Z.s };
      clearTimeout(tapT);
      lastTap = null;
    } else if (pts.size === 1) startOne(e, false);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pin && pts.size >= 2) {
      const m = mid(), [px, py] = rel(m.x, m.y);
      Z.s = clamp(pin.s0 * m.d / pin.d0, 1, VW_ZMAX);
      Z.x = px - pin.ux * Z.s;
      Z.y = py - pin.uy * Z.s;
      apply(false);
      return;
    }
    if (!sw || e.pointerId !== sw.id) return;
    sw.dx = e.clientX - sw.x;
    sw.dy = e.clientY - sw.y;
    if (sw.pan) { Z.x = sw.zx + sw.dx; Z.y = sw.zy + sw.dy; apply(false); }
    else if (many && !sw.still) { img.style.transition = 'none'; img.style.transform = `translateX(${sw.dx}px) rotate(${sw.dx / 40}deg)`; }
  });
  function lift(e) {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pin) {
      if (pts.size < 2) {
        pin = null;
        if (Z.s < 1.05) reset(true);
        // остался один палец — им можно двигать увеличенную карту
        if (pts.size === 1) { const [id, p] = [...pts.entries()][0]; startOne({ pointerId: id, clientX: p.x, clientY: p.y }, true); }
      }
      return;
    }
    if (!sw || e.pointerId !== sw.id) return;
    const g = sw;
    sw = null;
    if (g.pan) return tapCheck(g, e);
    if (!g.still) apply(true);
    if (many && !g.still && Math.abs(g.dx) > 50) { go(g.dx < 0 ? 1 : -1); return; }
    tapCheck(g, e);
  }
  function tapCheck(g, e) {
    if (g.still || e.type !== 'pointerup' || Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8 || Date.now() - g.t0 > 400) return;
    const now = Date.now();
    if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
      // двойное касание: крупно в этом месте / обратно целиком
      clearTimeout(tapT);
      lastTap = null;
      if (Z.s > 1) reset(true);
      else { const [px, py] = rel(e.clientX, e.clientY); zoomAt(VW_DOUBLE, px, py, true); }
      return;
    }
    lastTap = { t: now, x: e.clientX, y: e.clientY };
    // одно касание по целой карте — закрыть (ждём, не будет ли второго)
    clearTimeout(tapT);
    if (Z.s === 1) tapT = setTimeout(() => { if (sheetOpen() && $('#vwImg') === img && Z.s === 1) s.close(); }, 330);
  }
  stage.addEventListener('pointerup', lift);
  stage.addEventListener('pointercancel', lift);
  // колёсико и жест трекпада на MacBook
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [px, py] = rel(e.clientX, e.clientY);
    zoomAt(Z.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)), px, py, false);
  }, { passive: false });
  paint();
  fit();
  requestAnimationFrame(fit);
  // крупные картинки — подменить, когда придут
  deckBig().then(() => { if (sheetOpen() && $('#vwImg') === img && DECK.big[list[i]]) img.src = DECK.big[list[i]]; });
}
const VW_ZMAX = 4, VW_STEP = 1.6, VW_DOUBLE = 2.5;

// ---------- экран «Колода» ----------
function deckList() {
  const out = [];
  for (const s of SUITS) for (let r = 2; r <= 14; r++) if (DECK.urls[s + r]) out.push(s + r);
  if (DECK.urls.back) out.push('back');
  return out;
}
function showDeck(back) {
  const all = deckList();
  const sec = SUITS.map((s) => {
    const cs = all.filter((c) => c[0] === s);
    if (!cs.length) return '';
    return `<section class="dk-sec"><h2 style="--sc:${SUIT[s].color}"><i></i>${esc(SUIT[s].name)}</h2><div class="dk-grid">${cs.map((c) => `<button type="button" class="dk-card" data-c="${c}" aria-label="${esc(cardTitle(c))}"><img src="${cardSrc(c)}" alt="" loading="lazy" draggable="false"></button>`).join('')}</div></section>`;
  }).join('');
  const el = show('deck', `<div class="page deckpg"><div class="wrap wide">
    <div class="topbar">${BACK}<h1>Колода</h1></div>
    ${sec}
    ${DECK.urls.back ? `<section class="dk-sec"><h2><i></i>Рубашка</h2><div class="dk-grid"><button type="button" class="dk-card" data-c="back" aria-label="Рубашка"><img src="${cardSrc('back')}" alt="" draggable="false"></button></div></section>` : ''}
  </div></div>`);
  onBack(el, back);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('.dk-card');
    if (b) viewCards(all, all.indexOf(b.dataset.c));
  });
}
