// ===================== ЗАПУСК, ОБНОВЛЕНИЕ В ФОНЕ, РАБОТА БЕЗ ИНТЕРНЕТА =====================
// Новую версию скачивает sw.js, пока приложением пользуются: ничего не показываем и не перезагружаем под пальцами.
// Скачалась — включается, когда приложение свернули; не успела — когда в него вернулись и ещё не тронули;
// или сама, при следующем запуске. Идёт партия — ждёт. После обновления — тот же экран и прокрутка, без заставки.

(() => {
  'use strict';
  const BUILD = (document.querySelector('meta[name="app-build"]') || {}).content || '';
  // номер версии для людей — целое число: «Версия 12»; растёт на 1 с каждым выпуском. Метка BUILD — только для обновления
  const VER = (document.querySelector('meta[name="app-version"]') || {}).content || '';
  window.__VER = VER;
  const UPD_ON = !!BUILD && BUILD !== 'dev' && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol);
  const sess = {
    get(k) { try { return JSON.parse(sessionStorage.getItem('hpd:' + k) || 'null'); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem('hpd:' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { sessionStorage.removeItem('hpd:' + k); } catch (e) { /* нет хранилища */ } },
  };
  let updNew = '';    // метка скачанной версии, которая ждёт включения
  let updReg = null;

  // «занят»: идёт партия или сбор игроков, вопросы, заставка, открыто окно, колода ещё раскладывается
  window.appBusy = () => !!App.ctrl || ['', 'game', 'lobby', 'wjoin', 'lock'].includes(App.screen) || sheetOpen() || !DECK.ready || !!$('.magic');
  // экран, на который вернуться после обновления (партия сюда не попадает: пока она идёт, обновление ждёт).
  // restore получает данные прежней версии: незнакомое — в меню
  const SCREENS = {
    menu: () => showMenu(),
    new: () => showNewSolo(),
    rules: () => showRules(showMenu),
    settings: () => showSettings(showMenu),
    deck: () => showDeck(showMenu),
    netmenu: (s) => { netMenu(s.mode === 'wifi' ? 'wifi' : 'mqtt'); if ($('#nCode')) $('#nCode').value = Net.normCode(s.code || ''); },
  };
  window.appScreen = {
    save: () => ({ scr: App.screen, mode: $('#nJoinW') ? 'wifi' : 'mqtt', code: $('#nCode') ? $('#nCode').value : '' }),
    restore: (s) => (s && Object.prototype.hasOwnProperty.call(SCREENS, s.scr) ? SCREENS[s.scr](s) : showMenu()),
  };
  function isBusy() {
    const a = document.activeElement;
    if (a && (a.matches('input, textarea, select') || a.isContentEditable)) return true;
    try { return !!window.appBusy(); } catch (e) { return true; } // не поняли, занято ли, — не мешаем
  }

  // какая версия лежит на устройстве — отвечает sw.js
  function updAsk() {
    const c = navigator.serviceWorker.controller;
    if (!c) return;
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => {
      updNew = typeof e.data === 'string' && e.data !== BUILD ? e.data : '';
      if (document.visibilityState !== 'visible') updGo();
    };
    c.postMessage('build', [ch.port2]);
  }
  // Есть ли на сайте версия новее: браузер сверяет короткий sw.js, остальное скачивается, только если она есть.
  // Ответ: true — есть, false — нет, null — проверить не вышло.
  async function updCheck() {
    if (!UPD_ON || navigator.onLine === false) return null;
    try {
      if (updReg) await updReg.update();
      else { updReg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }); updAsk(); }
      return !!(updNew || (updReg.active && (updReg.installing || updReg.waiting)));
    } catch (e) { return null; }
  }
  // адрес без служебной метки
  const query = () => location.search.slice(1).split('&').filter((p) => p && !/^(app-v=|v=\d{4}-\d\d-\d\d(·|%C2%B7))/i.test(p));
  function updGo() {
    if (!updNew || isBusy()) return false;
    const was = sess.get('upd');
    if (was && was.to === updNew && Date.now() - was.at < 600000) return false; // только что пробовали, а версия прежняя: по кругу не ходим
    const back = { screen: window.appScreen.save(), y: Math.round(window.scrollY), at: Date.now() };
    if (!sess.set('back', back) || !sess.set('upd', { to: updNew, at: Date.now() })) return false;
    location.replace(location.pathname + '?' + query().concat('app-v=' + encodeURIComponent(updNew)).join('&') + location.hash);
    return true;
  }
  window.__upd = {
    get build() { return BUILD; }, get ver() { return VER; }, get on() { return UPD_ON; }, get found() { return updNew; },
    check: updCheck, busy: isBusy,
    async manual() {
      if (!UPD_ON) { toast('Проверка работает только на сайте'); return; }
      const r = await updCheck();
      toast(r === null ? 'Не получилось проверить. Есть ли интернет?' : r ? 'Есть новая версия — включится, когда свернёте приложение' : 'Это последняя версия', 3500);
    },
  };

  if (UPD_ON) {
    navigator.serviceWorker.addEventListener('controllerchange', updAsk);
    updCheck();
    // со значка приложение часто не открывается заново, а продолжается с прошлого раза — само за новой версией не сходит
    document.addEventListener('visibilitychange', () => { if (!updGo() && document.visibilityState === 'visible') updCheck(); });
    window.addEventListener('pageshow', (e) => { if (e.persisted && !updGo()) updCheck(); });
    window.addEventListener('online', updCheck);
    setInterval(() => { if (document.visibilityState === 'visible') updCheck(); }, 600000);
  }

  // уходим из приложения — сохранить партию
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && App.ctrl && App.ctrl.save) App.ctrl.save(); });
  window.addEventListener('pagehide', () => { if (App.ctrl && App.ctrl.save) App.ctrl.save(); });

  // обычный запуск: заставка и колода (ключ на устройстве или вопросы), потом меню
  const start = () => deckSavedKey().then((raw) => {
    if (raw) { DECK.raw = raw; openDeck(showMenu); } else splash(showMenu);
  }).catch(() => splash(showMenu));

  // после обновления: сразу прежний экран, колода раскладывается за ним. До её готовности касания не принимаем
  // (доли секунды): партию без колоды открыть нельзя
  async function reopen(back, game) {
    const app = $('#app');
    const draw = () => { window.appScreen.restore(back.screen); window.scrollTo({ top: back.y || 0, behavior: 'instant' }); };
    const hold = (on) => { app.inert = on; app.style.pointerEvents = on ? 'none' : ''; };
    if (!game && store.get('dk', '')) { hold(true); draw(); }
    const raw = await deckSavedKey().catch(() => null);
    if (!raw) { hold(false); showLock(showMenu); return; }
    DECK.raw = raw;
    await openDeck(() => {
      // версии до 12-й обновлялись и посреди партии — вернуться в неё
      if (game === 'solo' && resumeSolo()) return;
      if (game === 'net' && store.get('net', null)) { netResume(); return; }
      if (game || App.screen !== 'menu') draw(); // «Колоде» нужны картинки, а после неудачной загрузки на экране ошибка
    }, true);
    hold(false);
  }

  cloud.start();   // введён личный код — прочитать облако и отправить, что не ушло; без кода в сеть не ходит

  document.body.dataset.felt = SET.felt;
  const back = sess.get('back') || {};
  let game = '';
  try { game = sessionStorage.getItem('hpd:resume') || ''; } catch (e) { /* нет хранилища */ }
  sess.del('back'); sess.del('resume');
  const q = query().join('&');
  if (location.search.slice(1) !== q) { try { history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash); } catch (e) { /* не страшно */ } }
  if (window.appUpdated) reopen(back, game); else start();

  // колода ещё не открыта на этом устройстве: короткая заставка, под ней — вопросы
  function splash(next) {
    const m = magicStart(MAGIC_SPLASH);
    showLock(next);
    m.finish();
  }
})();
