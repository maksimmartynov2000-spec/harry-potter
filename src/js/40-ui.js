// ===================== ИНТЕРФЕЙС: общее =====================
// Хранилище (ключи hpd:…), настройки, окна, всплывающие строки, смена экранов.

const store = {
  get(k, def) { try { const v = localStorage.getItem('hpd:' + k); return v === null ? def : JSON.parse(v); } catch (e) { return def; } },
  set(k, v) { try { localStorage.setItem('hpd:' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem('hpd:' + k); } catch (e) { /* нет хранилища */ } },
};

const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => [...(el || document).querySelectorAll(s)];

// настройки устройства: имя, сукно стола, звук, порядок карт в руке; и выбор для новой партии
const FELTS = [
  ['gold', 'Золото'], ['g', 'Гриффиндор'], ['s', 'Слизерин'], ['r', 'Когтевран'], ['h', 'Пуффендуй'],
];
const SET = Object.assign({ name: '', felt: 'gold', sound: true, opp: 1, lvl: 3, size: 36 }, store.get('settings', {}));
function saveSettings() { store.set('settings', SET); }

let toastTm = 0;
function toast(text, ms) {
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTm);
  toastTm = setTimeout(() => { el.hidden = true; }, ms || 2400);
}

// ---------- появление экранов и окон: 0,2 с; касания не ждут, при «Уменьшении движения» — сразу ----------
const calmMQ = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
const calm = () => calmMQ.matches;
function appear(el, from) {
  if (el && el.animate && !calm()) el.animate([Object.assign({ opacity: 0 }, from), { opacity: 1, translate: '0 0' }], { duration: 200, easing: 'cubic-bezier(.2,.7,.3,1)' });
}

// ---------- окно снизу (sheet) ----------
let sheetClose = null;
function openSheet(html, opts) {
  opts = opts || {};
  const sh = $('#sheet'), veil = $('#veil');
  sh.className = 'sheet' + (opts.cls ? ' ' + opts.cls : '');
  sh.innerHTML = html;
  sh.hidden = false; veil.hidden = false;
  sh.scrollTop = 0;
  appear(veil, {});
  appear(sh, { translate: opts.cls === 'zoomsh' ? '0 0' : '0 48px' });
  const close = () => {
    if (sheetClose !== close) return;
    sheetClose = null;
    sh.hidden = true; veil.hidden = true; sh.innerHTML = '';
    if (opts.onClose) opts.onClose();
  };
  sheetClose = close;
  veil.onclick = opts.modal ? null : close;
  $$('[data-close]', sh).forEach((b) => b.addEventListener('click', close));
  return { el: sh, close };
}
function closeSheet() { if (sheetClose) sheetClose(); }
const sheetOpen = () => !!sheetClose;
// Esc на компьютере — то же, что касание мимо окна
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetOpen() && !$('.magic')) { e.preventDefault(); closeSheet(); } });

function confirmSheet(title, text, yes, onYes) {
  const s = openSheet(`<h2>${esc(title)}</h2><p>${text}</p><div class="acts"><button class="btn sec" data-close>Отмена</button><button class="btn" id="cfYes">${esc(yes)}</button></div>`);
  $('#cfYes').addEventListener('click', () => { s.close(); onYes(); });
}

const BACK = '<button type="button" class="back" data-back aria-label="Назад"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>';

// ---------- экраны ----------
const App = { screen: '', ctrl: null };
function show(screen, html) {
  App.screen = screen;
  document.body.classList.toggle('ingame', screen === 'game');
  document.body.dataset.felt = SET.felt;
  const app = $('#app'), was = app.dataset.scr || '';
  app.innerHTML = html;
  app._html = null;
  app.dataset.scr = screen;
  // тот же экран рисуется заново (или самый первый) — без проявления
  if (was && was !== screen) appear(app.firstElementChild, { translate: screen === 'game' ? '0 0' : '0 10px' });
  window.scrollTo(0, 0);
  return app;
}
// экран, который обновляется сам (лобби): ничего не поменялось — не трогаем (нажатие не теряется) и отдаём null;
// поменялось — рисуем заново на том же месте прокрутки. owner — чей это экран (пульт)
function reshow(screen, html, owner) {
  const app = $('#app'), same = App.screen === screen && app._html && app._owner === owner;
  if (same && app._html === html) return null;
  const y = same ? window.scrollY : 0;
  show(screen, html);
  app._html = html; app._owner = owner;
  if (y) window.scrollTo(0, y);
  return app;
}
// подписи поверх стола: переписываем, только если текст другой, — кнопка под пальцем остаётся той же
function putHTML(el, h) { if (el._h === h) return false; el._h = h; el.innerHTML = h; return true; }
function onBack(el, fn) { $$('[data-back]', el).forEach((b) => b.addEventListener('click', fn)); }

// переключатель из нескольких кнопок
function segHTML(id, items, cur) {
  return `<div class="seg" id="${id}" role="radiogroup">${items.map(([v, t]) => `<button type="button" role="radio" data-v="${v}" aria-checked="${String(v) === String(cur)}">${esc(t)}</button>`).join('')}</div>`;
}
function bindSeg(id, fn) {
  const el = $('#' + id);
  if (!el) return;
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    $$('button', el).forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    fn(b.dataset.v);
  });
}
const cleanName = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 14);
