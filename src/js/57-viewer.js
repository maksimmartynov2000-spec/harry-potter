// ===================== КАРТА НА ВЕСЬ ЭКРАН И ВСЯ КОЛОДА =====================
// viewCards(список, номер) — карта крупно на тёмном фоне; листать — свайпом, стрелками на экране или клавишами,
// закрыть — касанием, крестиком или Esc. Сначала показывается обычная картинка, крупная подменяет её, когда загрузится.
// showDeck() — экран «Колода» из меню: все карты по факультетам и рубашка.

const cardTitle = (c) => { const t = c === 'back' ? 'Рубашка' : cardName(c); return t.charAt(0).toUpperCase() + t.slice(1); };
const cardSub = (c) => (c === 'back' ? 'Колода Ярославы' : artName(c));

function viewCards(list, i) {
  list = list.filter((c) => DECK.urls[c]);
  if (!list.length) return;
  i = Math.max(0, Math.min(list.length - 1, i | 0));
  const many = list.length > 1;
  const s = openSheet(`<div class="vw${many ? ' many' : ''}">
    <div class="vw-stage" id="vwStage"><img class="vw-img" id="vwImg" alt="" draggable="false"></div>
    <div class="vw-cap"><b id="vwName"></b><span id="vwSub"></span>${many ? '<i id="vwN"></i>' : ''}</div>
    ${many ? '<button type="button" class="vw-nav prev" id="vwPrev" aria-label="Предыдущая">‹</button><button type="button" class="vw-nav next" id="vwNext" aria-label="Следующая">›</button>' : ''}
    <button type="button" class="vw-x" data-close aria-label="Закрыть">×</button>
  </div>`, { cls: 'zoomsh', onClose: () => document.removeEventListener('keydown', onKey) });
  const img = $('#vwImg'), stage = $('#vwStage');
  const srcOf = (c) => DECK.big[c] || cardSrc(c);
  function paint() {
    const c = list[i];
    img.src = srcOf(c);
    img.alt = cardTitle(c);
    $('#vwName').textContent = cardTitle(c);
    $('#vwSub').textContent = cardSub(c);
    if (many) $('#vwN').textContent = `${i + 1} / ${list.length}`;
  }
  function go(d) {
    if (!many) return;
    const n = (i + d + list.length) % list.length;
    const from = d > 0 ? 1 : -1;
    i = n;
    paint();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      img.animate([{ transform: `translateX(${from * 40}%) scale(.92)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
    sfx('pick');
  }
  function onKey(e) {
    if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'Escape') s.close();
  }
  document.addEventListener('keydown', onKey);
  if (many) {
    $('#vwPrev').onclick = (e) => { e.stopPropagation(); go(-1); };
    $('#vwNext').onclick = (e) => { e.stopPropagation(); go(1); };
  }
  // свайп: карта едет за пальцем; короткое касание — закрыть
  let sw = null;
  stage.addEventListener('pointerdown', (e) => { sw = { x: e.clientX, y: e.clientY, id: e.pointerId, dx: 0 }; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', (e) => {
    if (!sw || e.pointerId !== sw.id) return;
    sw.dx = e.clientX - sw.x;
    if (many) img.style.transform = `translateX(${sw.dx}px) rotate(${sw.dx / 40}deg)`;
  });
  const up = (e) => {
    if (!sw || e.pointerId !== sw.id) return;
    const { dx } = sw, dy = e.clientY - sw.y;
    sw = null;
    img.style.transform = '';
    if (many && Math.abs(dx) > 50) { go(dx < 0 ? 1 : -1); return; }
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && e.type === 'pointerup') s.close();
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  paint();
  // крупные картинки — подменить, когда придут
  deckBig().then(() => { if (sheetOpen() && $('#vwImg') === img && DECK.big[list[i]]) img.src = DECK.big[list[i]]; });
}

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
