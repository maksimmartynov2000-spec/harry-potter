// ===================== ЗАГРУЗКА: ночное небо, герб и золотое кольцо =====================
// Показывается при каждом запуске. Пока колода расшифровывается и раскладывается, кольцо вокруг герба наполняется золотом,
// на кончике — искра; внизу сменяются фразы. Не быстрее MAGIC_MIN мс (решение владельца: 18 с — в 5 раз дольше первой версии).
// Проверки (tools/check.js) укорачивают загрузку ключом hpd:magicms в localStorage, чтобы не ждать на каждом экране.
// magicStart(min) → { set(доля 0…1), finish() → Promise, когда экран погас }.

const MAGIC_MIN = 18000, MAGIC_SPLASH = 13000;
const magicMs = (ms) => { const t = +store.get('magicms', 0); return t > 0 ? t : ms; };
const MAGIC_LINES = [
  'Зажигаем свечи в Большом зале…',
  'Совы несут колоду…',
  'Распределяющая шляпа раздаёт масти…',
  'Полируем кубок факультетов…',
  'Разжигаем камин в гостиной…',
  'Пуффендуй заваривает чай…',
  'Перемешиваем карты…',
  'Расставляем кресла вокруг стола…',
  'Накрываем стол зелёным сукном…',
];
const MAGIC_R = 92, MAGIC_LEN = 2 * Math.PI * MAGIC_R;

function magicHTML() {
  const rnd = Math.random;
  let stars = '';
  for (let i = 0; i < 70; i++) {
    const s = (0.8 + rnd() * 1.8).toFixed(1);
    stars += `<i style="left:${(rnd() * 100).toFixed(1)}%;top:${(rnd() * 100).toFixed(1)}%;width:${s}px;height:${s}px;animation-delay:${(-rnd() * 4).toFixed(2)}s;animation-duration:${(2.4 + rnd() * 3).toFixed(1)}s"></i>`;
  }
  let motes = '';
  for (let i = 0; i < 16; i++) {
    motes += `<i style="left:${(8 + rnd() * 84).toFixed(1)}%;animation-delay:${(-rnd() * 6).toFixed(2)}s;animation-duration:${(4.5 + rnd() * 3.5).toFixed(1)}s;--dx:${Math.round(rnd() * 60 - 30)}px"></i>`;
  }
  // четыре огонька цветов факультетов кружат вокруг кольца
  const orbit = ['#e0484f', '#3fae6a', '#e8b93a', '#5a7fe0'].map((c, i) => `<i style="--c:${c};--a:${i * 90}deg"></i>`).join('');
  return `<div class="magic" id="magic" role="progressbar" aria-label="Загрузка" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
    <div class="mg-sky">${stars}</div><div class="mg-motes">${motes}</div>
    <div class="mg-core">
      <div class="mg-ring">
        <svg viewBox="0 0 220 220" aria-hidden="true"><defs>
          <linearGradient id="mgAu" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1c2"/><stop offset=".5" stop-color="#e6c06a"/><stop offset="1" stop-color="#a8781f"/></linearGradient></defs>
          <circle cx="110" cy="110" r="${MAGIC_R}" class="mg-track"/>
          <circle cx="110" cy="110" r="${MAGIC_R}" class="mg-arc" id="mgArc" stroke-dasharray="${MAGIC_LEN.toFixed(1)}" stroke-dashoffset="${MAGIC_LEN.toFixed(1)}"/>
          <circle cx="110" cy="110" r="${MAGIC_R + 12}" class="mg-runes"/>
        </svg>
        <div class="mg-tip" id="mgTip"><i></i></div>
        <div class="mg-orbit">${orbit}</div>
        <div class="mg-crest">${crestHTML(true)}</div>
      </div>
      <div class="mg-txt"><h1 class="mg-title">Harry Potter</h1>
      <p class="mg-line" id="mgLine">${MAGIC_LINES[0]}</p>
      <p class="mg-pct" id="mgPct">0 %</p></div>
    </div>
  </div>`;
}

const magicOff = () => { if (!document.querySelector('.magic')) document.documentElement.classList.remove('magic-on'); };

function magicStart(min) {
  min = magicMs(min == null ? MAGIC_MIN : min);
  const step = Math.max(1100, min / MAGIC_LINES.length);
  document.querySelectorAll('.magic').forEach((x) => x.remove());
  const wrap = document.createElement('div');
  wrap.innerHTML = magicHTML();
  const el = wrap.firstElementChild;
  document.body.appendChild(el);
  // фон страницы под заставкой — тоже ночной: на iPhone с экрана «Домой» слой во весь экран
  // может не дотянуться до самого низа, и там проглядывала бы светлая страница
  document.documentElement.classList.add('magic-on');
  const arc = $('#mgArc', el), tip = $('#mgTip', el), line = $('#mgLine', el), pct = $('#mgPct', el);
  const t0 = performance.now();
  let real = 0, shown = 0, ended = false, li = 0, lineAt = t0, raf = 0, resolveEnd = null;
  const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
  function frame(now) {
    const tp = ease(Math.min(1, (now - t0) / min));
    // показываем не больше, чем загружено, и не быстрее, чем идёт время
    const target = Math.min(ended ? 1 : real * 0.97, tp);
    shown += (target - shown) * 0.12;
    if (target - shown < 0.002) shown = target;
    arc.style.strokeDashoffset = (MAGIC_LEN * (1 - shown)).toFixed(1);
    tip.style.transform = `rotate(${(shown * 360 - 90).toFixed(1)}deg)`;
    tip.style.opacity = shown > 0.01 && shown < 0.999 ? 1 : 0;
    const p = Math.round(shown * 100);
    pct.textContent = p + ' %';
    el.setAttribute('aria-valuenow', String(p));
    if (now - lineAt > step && li < MAGIC_LINES.length - 1 && shown < 0.98) {
      lineAt = now;
      li++;
      line.classList.add('out');
      setTimeout(() => { line.textContent = MAGIC_LINES[li]; line.classList.remove('out'); }, 260);
    }
    if (ended && shown >= 0.999) { done(); return; }
    raf = requestAnimationFrame(frame);
  }
  function done() {
    cancelAnimationFrame(raf);
    el.classList.add('full');
    line.textContent = 'Колода готова';
    setTimeout(() => {
      el.classList.add('bye');
      setTimeout(() => { el.remove(); magicOff(); if (resolveEnd) resolveEnd(); }, 620);
    }, 380);
  }
  raf = requestAnimationFrame(frame);
  return {
    el,
    set(p) { real = Math.max(real, Math.min(1, p)); },
    finish() { ended = true; real = 1; return new Promise((r) => { resolveEnd = r; }); },
    // убрать сразу (ошибка загрузки)
    drop() { cancelAnimationFrame(raf); el.remove(); magicOff(); },
  };
}
