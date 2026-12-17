// ===================== ГЕРБ: медальон с рубашки колоды =====================
// Медальон (лев, змея, орёл, барсук) — с рубашки колоды. Рубашка зашифрована вместе с колодой, поэтому настоящий медальон
// появляется только после того, как колода открыта на этом устройстве: его вырезаем из рубашки и храним здесь же (hpd:crest).
// До этого (замок, первая заставка) — нарисованный медальон тех же очертаний: четыре эмали цветов факультетов и звезда.
// crestHTML(live) — разметка; live — с бликом по золоту и свечением края (экран загрузки).

// где медальон на рубашке: центр (x — доля ширины, y — доля высоты) и радиус (доля ширины)
const CREST_CUT = { x: 0.4993, y: 0.495, r: 0.3319 };   // доли рубашки с бортиком (711×1006); до 17.12.2026 — без бортика
let crestN = 0;

function crestStar(cx, cy, R, r, n) {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n, q = i % 2 ? r : R;
    d += (i ? 'L' : 'M') + (cx + q * Math.cos(a)).toFixed(1) + ' ' + (cy + q * Math.sin(a)).toFixed(1);
  }
  return d + 'Z';
}

// нарисованный медальон (viewBox 200×200)
function crestDrawn(id) {
  let beads = '';
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * 2 * Math.PI;
    beads += `<circle cx="${(100 + 88.5 * Math.cos(a)).toFixed(1)}" cy="${(100 + 88.5 * Math.sin(a)).toFixed(1)}" r="2.3"/>`;
  }
  const big = crestStar(100, 100, 17, 4.5, 4), small = crestStar(100, 100, 10, 3.5, 4);
  return `<svg class="hc-svg" viewBox="0 0 200 200" aria-hidden="true"><defs>
    <linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0bf"/><stop offset=".45" stop-color="#ddb257"/><stop offset="1" stop-color="#7d5513"/></linearGradient>
    <linearGradient id="${id}h" x1="1" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#f7dc95"/><stop offset=".5" stop-color="#c99a3d"/><stop offset="1" stop-color="#6e4a10"/></linearGradient>
    <radialGradient id="${id}e" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></radialGradient>
    <clipPath id="${id}c"><circle cx="100" cy="100" r="76"/></clipPath></defs>
    <circle cx="100" cy="100" r="99" fill="url(#${id}g)"/>
    <circle cx="100" cy="100" r="94" fill="url(#${id}h)"/>
    <circle cx="100" cy="100" r="82.5" fill="url(#${id}g)"/>
    <g fill="#fbe7ad" stroke="#6e4a10" stroke-width=".6">${beads}</g>
    <g clip-path="url(#${id}c)">
      <rect x="24" y="24" width="76" height="76" fill="#8e1b21"/><rect x="100" y="24" width="76" height="76" fill="#1c5a37"/>
      <rect x="24" y="100" width="76" height="76" fill="#1f2f66"/><rect x="100" y="100" width="76" height="76" fill="#b07f12"/>
      <rect x="24" y="24" width="152" height="152" fill="url(#${id}e)"/>
      <path d="M100 20V180M20 100H180" stroke="url(#${id}g)" stroke-width="4"/>
    </g>
    <circle cx="100" cy="100" r="76" fill="none" stroke="#5a3c0c" stroke-width="1.6"/>
    <circle cx="100" cy="100" r="98.5" fill="none" stroke="#3a2606" stroke-width="1"/>
    <path d="${big}" fill="url(#${id}g)" stroke="#5a3c0c" stroke-width=".8"/>
    <path d="${small}" transform="rotate(45 100 100)" fill="url(#${id}g)" stroke="#5a3c0c" stroke-width=".6"/>
  </svg>`;
}

function crestHTML(live) {
  const id = 'hc' + ++crestN, img = store.get('crest', '');
  return `<div class="hcrest${live ? ' live' : ''}"><div class="hc-disc">${crestDrawn(id)}${img ? `<img class="hc-img" src="${img}" alt="">` : ''}<i class="hc-shine"></i></div></div>`;
}

// вырезать медальон из картинки рубашки и сохранить на устройстве; q — из какой колоды ('m' — стол, 'l2' — крупная;
// 'l' — крупная до 16.12.2026, вдвое мельче: такой медальон вырезается заново)
async function crestMake(src, q) {
  if (!src) return;
  const im = new Image();
  im.src = src;
  await im.decode();
  const w = im.naturalWidth || 400, h = im.naturalHeight || 566, r = CREST_CUT.r * w;
  const side = Math.min(720, Math.round(2 * r));
  const cv = document.createElement('canvas');
  cv.width = cv.height = side;
  cv.getContext('2d').drawImage(im, CREST_CUT.x * w - r, CREST_CUT.y * h - r, 2 * r, 2 * r, 0, 0, side, side);
  const url = cv.toDataURL('image/jpeg', 0.88);
  store.set('crest', url);
  store.set('crestq', q);
  document.querySelectorAll('.hc-disc').forEach((d) => {
    let x = d.querySelector('.hc-img');
    if (!x) { x = document.createElement('img'); x.className = 'hc-img new'; x.alt = ''; d.insertBefore(x, d.querySelector('.hc-shine')); }
    x.src = url;
  });
}
// крупная рубашка даёт медальон чётче: один раз подгружаем её в фоне
function crestUpgrade() {
  if (store.get('crestq', '') === 'l2' || !DECK.raw) return;
  deckBig().then(() => crestMake(DECK.big.back, 'l2')).catch(() => {});
}
function crestForget() { store.del('crest'); store.del('crestq'); }
