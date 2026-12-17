// ===================== ЗАПУСК, САМООБНОВЛЕНИЕ, РАБОТА БЕЗ ИНТЕРНЕТА =====================
// В начале index.html лежит метка сборки <meta name="app-build">. При открытии, при возврате в приложение
// и раз в 10 минут скачиваем начало свежего index.html и сравниваем метки. Нашлась новая сборка:
// если вы ничем не заняты (меню, правила) — перезагружаемся сразу; если идёт партия — плашка «Обновить».
// Партия сохраняется после каждого действия, так что обновление ничего не теряет и после него открывается снова.

(() => {
  'use strict';
  const BUILD = (document.querySelector('meta[name="app-build"]') || {}).content || '';
  window.__BUILD = BUILD;
  // номер версии для людей: «Версия 8»; растёт на 1 с каждым выпуском
  const VER = (document.querySelector('meta[name="app-version"]') || {}).content || '';
  window.__VER = VER;
  const UPD_ON = !!BUILD && BUILD !== 'dev' && /^https?:$/.test(location.protocol);
  const UPD_KEY = 'hpd:upd';
  let updNew = null, updVer = '', updAt = 0, updBusy = false, updGoing = false;

  // «занят»: идёт партия или бой, открыто окно, курсор в поле ввода
  window.appBusy = () => App.screen === 'game' || App.screen === 'lobby' || App.screen === 'lock' || sheetOpen() || !!App.ctrl;
  function isBusy() {
    const a = document.activeElement;
    if (a && (a.matches('input, textarea, select') || a.isContentEditable)) return true;
    try { return !!window.appBusy(); } catch (e) { return false; }
  }
  const updGet = () => { try { return JSON.parse(sessionStorage.getItem(UPD_KEY) || 'null'); } catch (e) { return null; } };
  const updPut = (v) => { try { if (v) sessionStorage.setItem(UPD_KEY, JSON.stringify(v)); else sessionStorage.removeItem(UPD_KEY); } catch (e) { /* нет хранилища */ } };

  async function updCheck(force) {
    if (!UPD_ON || updBusy || updGoing || (!force && Date.now() - updAt < 60000) || navigator.onLine === false) return null;
    updBusy = true; updAt = Date.now();
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const tm = setTimeout(() => ctl && ctl.abort(), 9000);
    let found = null;
    try {
      const r = await fetch(location.pathname + '?upd=' + Date.now(), { cache: 'no-store', headers: { Range: 'bytes=0-4095' }, signal: ctl ? ctl.signal : undefined });
      let txt = '';
      if (r.body && r.body.getReader && typeof TextDecoder === 'function') {
        const rd = r.body.getReader(), dec = new TextDecoder();
        while (txt.length < 16384) {
          const x = await rd.read();
          if (x.done) break;
          txt += dec.decode(x.value, { stream: true });
          if (/name="app-version" content="[^"]*"/.test(txt)) break;   // идёт сразу за app-build
        }
        try { rd.cancel(); } catch (e) { /* уже закрыт */ }
      } else txt = (await r.text()).slice(0, 16384);
      const m = (r.ok || r.status === 206) && txt.match(/name="app-build" content="([^"]+)"/);
      const v = txt.match(/name="app-version" content="([^"]+)"/);
      if (m && m[1] !== BUILD && m[1] !== 'dev') { found = updNew = m[1]; updVer = v ? v[1] : ''; updTick(); }
    } catch (e) { /* нет связи — проверим в следующий раз */ }
    clearTimeout(tm); updBusy = false;
    return found;
  }
  function updTick() {
    if (!updNew || updGoing) return;
    const tried = updGet();
    const looping = tried && tried.to === updNew && tried.n >= 2 && Date.now() - tried.at < 600000;
    if (isBusy() || looping) updBar(true); else updGo();
  }
  function updGo() {
    if (!updNew || updGoing) return;
    updGoing = true;
    const tried = updGet();
    updPut({ to: updNew, at: Date.now(), n: tried && tried.to === updNew ? (tried.n || 0) + 1 : 1 });
    if (App.ctrl && App.ctrl.save) App.ctrl.save();
    // после обновления — сразу обратно в партию
    try { if (App.ctrl) sessionStorage.setItem('hpd:resume', App.ctrl.kind === 'solo' ? 'solo' : 'net'); } catch (e) { /* нет хранилища */ }
    toast('Обновляю приложение…', 2000);
    setTimeout(() => location.replace(location.pathname + '?v=' + encodeURIComponent(updNew) + location.hash), 500);
  }
  function updBar(on) {
    let el = document.getElementById('updbar');
    if (!on) { if (el) el.remove(); return; }
    if (el) return;
    el = document.createElement('div');
    el.id = 'updbar';
    el.setAttribute('role', 'status');
    el.innerHTML = '<span><b>' + (updVer ? 'Вышла версия\u00a0' + esc(updVer) : 'Вышла новая версия') + '</b><small>Партия сохранится</small></span><button type="button" class="btn" data-upd="go">Обновить</button><button type="button" class="x" data-upd="x" aria-label="Позже">✕</button>';
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-upd]');
      if (!b) return;
      if (b.dataset.upd === 'go') updGo(); else { el.remove(); updNew = null; }
    });
    document.body.appendChild(el);
  }
  window.__upd = {
    get build() { return BUILD; }, get ver() { return VER; }, get on() { return UPD_ON; }, get found() { return updNew; },
    check: () => updCheck(true), busy: isBusy,
    async manual() {
      if (!UPD_ON) { toast('Проверка работает только на сайте'); return; }
      toast('Проверяю…', 1200);
      const f = await updCheck(true);
      if (!f) toast('Это последняя версия');
    },
  };

  // перезагрузка от автообновления: без длинной заставки (решение от 17.12.2026)
  let afterUpd = false;
  if (UPD_ON) {
    const was = updGet();
    if (was && was.to === BUILD) { afterUpd = true; updPut(null); setTimeout(() => toast(VER ? 'Обновлено до версии\u00a0' + VER : 'Приложение обновлено'), 500); }
    if (/[?&]v=/.test(location.search) && history.replaceState) { try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* не страшно */ } }
    setTimeout(() => updCheck(true), 1500);
    setInterval(() => { if (document.visibilityState === 'visible') updCheck(); }, 600000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') updCheck(true); });
    window.addEventListener('pageshow', (e) => { if (e.persisted) updCheck(true); });
    window.addEventListener('online', () => updCheck(true));
    // работа без интернета
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  // уходим из приложения — сохранить партию
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && App.ctrl && App.ctrl.save) App.ctrl.save(); });
  window.addEventListener('pagehide', () => { if (App.ctrl && App.ctrl.save) App.ctrl.save(); });

  // запуск: колода (ключ на устройстве или вопросы), потом меню или прерванная обновлением партия
  const route = () => {
    let back = '';
    try { back = sessionStorage.getItem('hpd:resume') || ''; sessionStorage.removeItem('hpd:resume'); } catch (e) { /* нет хранилища */ }
    if (back === 'solo' && resumeSolo()) return;
    if (back === 'net' && store.get('net', null)) { netResume(); return; }
    showMenu();
  };
  document.body.dataset.felt = SET.felt;
  deckSavedKey().then((raw) => {
    if (raw) { DECK.raw = raw; openDeck(route, afterUpd); } else splash(route);
  }).catch(() => splash(route));
  // колода ещё не открыта на этом устройстве: короткая заставка, под ней — вопросы
  function splash(next) {
    const m = magicStart(MAGIC_SPLASH);
    showLock(next);
    m.finish();
  }
})();
