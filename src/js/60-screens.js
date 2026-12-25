// ===================== ЭКРАНЫ: меню, новая партия, правила, настройки =====================

const LVL_CHOICE = [1, 2, 3, 4, 5].map((l) => [l, BOT_LVL[l].name]);

function showMenu() {
  if (App.ctrl && App.ctrl.leave) App.ctrl.leave();
  App.ctrl = null;
  clSettle();
  const canSolo = !!soloLive(), net = store.get('net', null);
  const el = show('menu', `<div class="page menu"><div class="wrap">
    <div class="mhead"><div class="crest">${crestHTML()}</div>
    <h1 class="title">Harry Potter</h1>
    <p class="lead center">Дурак подкидной, с переводом</p></div>
    <div class="mbody"><div class="mbtns">
      ${canSolo ? '<button class="btn" id="mCont">Продолжить партию</button>' : ''}
      ${net ? `<button class="btn ${canSolo ? 'sec' : ''}" id="mNet">Вернуться в сетевую игру</button>` : ''}
      <button class="btn ${canSolo || net ? 'sec' : ''}" id="mSolo">Играть с ботами</button>
      <button class="btn sec" id="mWifi">По Wi‑Fi</button>
      <button class="btn sec" id="mInet">По интернету</button>
    </div>
    <div class="links"><button class="lnk" id="mDeck">Колода</button><button class="lnk" id="mRules">Правила</button><button class="lnk" id="mSet">Настройки</button></div></div>
  </div></div>`);
  if ($('#mCont')) $('#mCont').onclick = () => { if (!resumeSolo()) showMenu(); };
  if ($('#mNet')) $('#mNet').onclick = () => netResume();
  $('#mSolo').onclick = () => (canSolo ? confirmSheet('Новая партия?', 'Начатая партия с ботами пропадёт.', 'Новая партия', showNewSolo) : showNewSolo());
  $('#mWifi').onclick = () => netMenu('wifi');
  $('#mInet').onclick = () => netMenu('mqtt');
  $('#mDeck').onclick = () => showDeck(showMenu);
  $('#mRules').onclick = () => showRules(showMenu);
  $('#mSet').onclick = () => showSettings(showMenu);
  void el;
}

function showNewSolo() {
  const known = soloLive();   // эту партию согласились бросить; пока выбирали, из облака могла прийти другая
  const el = show('new', `<div class="page"><div class="wrap">
    <div class="topbar">${BACK}<h1>С ботами</h1></div>
    <div class="panel">
      <div class="field"><label>Соперников</label>${segHTML('nsOpp', [[1, '1'], [2, '2'], [3, '3']], SET.opp)}</div>
      <div class="field"><label>Боты</label>${segHTML('nsLvl', LVL_CHOICE, SET.lvl)}<p class="hint" id="nsLvlT"></p></div>
      <div class="field"><label>Колода</label>${segHTML('nsSize', [[36, '36 карт'], [52, '52 карты']], SET.size)}</div>
    </div>
    <div class="mbtns"><button class="btn" id="nsGo">Начать</button></div>
  </div></div>`);
  onBack(el, showMenu);
  const lvlText = () => { $('#nsLvlT').textContent = LVL_TEXT[SET.lvl] || ''; };
  lvlText();
  bindSeg('nsOpp', (x) => { SET.opp = +x; saveSettings(); });
  bindSeg('nsLvl', (x) => { SET.lvl = +x; saveSettings(); lvlText(); });
  bindSeg('nsSize', (x) => { SET.size = +x; saveSettings(); });
  $('#nsGo').onclick = () => {
    const now = soloLive();
    if (now && !(known && known.seed === now.seed)) confirmSheet('Новая партия?', 'Партия, начатая на другом устройстве, пропадёт. Продолжить её можно из меню.', 'Новая партия', startSolo);
    else startSolo();
  };
}
const LVL_TEXT = {
  1: 'Ходит почти наугад.',
  2: 'Играет просто, иногда ошибается.',
  3: 'Играет аккуратно, в концовке считает карты.',
  4: 'Почти не ошибается, помнит вышедшие карты.',
  5: 'Не ошибается и считает карты до конца.',
};

function showRules(back) {
  const el = show('rules', `<div class="page"><div class="wrap">
    <div class="topbar">${BACK}<h1>Правила</h1></div>
    <div class="panel prose">
      <h2>Подкидной с переводом</h2>
      <p>Колода — 36 карт (от шестёрки) или 52 (от двойки). Масти — четыре факультета. Нижняя карта колоды лежит открыто — это козырь.</p>
      <p>Каждый сам берёт из колоды по шесть карт. Первым ходит тот, у кого младший козырь.</p>
      <p>Ход — карта на стол. Отбивающийся кроет её старшей картой той же масти или козырем. Подкидывать можно карты того же достоинства, что уже лежат на столе. Подкидывают тот, кто ходил, и соседи отбивающегося.</p>
      <p>В первом отбое — не больше пяти карт, потом — не больше шести и не больше, чем карт на руке у отбивающегося.</p>
      <p><b>Перевод.</b> Пока ни одна карта не покрыта, отбивающийся может положить карту того же достоинства — отбиваться тогда следующему. Только картой: показать козырь нельзя.</p>
      <p>Всё покрыто — стол уходит в бито, ходит отбившийся. Не отбился — забирает всё со стола, ходит следующий за ним.</p>
      <p>После круга все добирают до шести: сначала тот, кто ходил, потом остальные по кругу, отбивавшийся — последним.</p>
      <p>Колода кончилась: у кого не осталось карт — вышел. Последний с картами — дурак. Последние карты вышли одновременно — ничья.</p>
      <h2>Как за настоящим столом</h2>
      <p>Само здесь только перемешивание. Карты из колоды каждый берёт сам, сам кладёт, кроет, отправляет стол в бито или забирает себе.</p>
      <p>Ход не по правилам не пройдёт: карта вернётся на место, а сверху появится причина.</p>
      <p>Свою карту можно забрать со стола, пока её не покрыли.</p>
      <p>Бито объявляет тот, кто ходил, или сосед, который подкидывал. Отбивающийся — только когда подкидывать больше некуда.</p>
      <p>Отбивающийся сказал «Беру» — можно подкинуть вдогонку. Больше подкидывать не будете — нажмите «Забирай»: бот заберёт сразу, а не через 2 секунды.</p>
      <h2>Управление</h2>
      <p>Перетащите карту на стол — ход или подкинуть, на карту стола — покрыть. Или коснитесь карты, потом стола.</p>
      <p>Стопку со стола перетащите в бито или к себе. Касание колоды — взять карту.</p>
      <p>Коснитесь выбранной карты ещё раз (или подержите любую открытую карту) — она откроется на весь экран. Листайте свайпом, закрыть — касанием. Увеличить — двумя пальцами, кнопками «−» и «+» или двойным касанием; увеличенную карту можно двигать пальцем. Всю колоду можно посмотреть в меню: «Колода».</p>
      <p>Руку раскладывайте сами: потяните карту вдоль руки — остальные расступятся, отпустите на нужном месте. Новые карты встают справа.</p>
    </div>
  </div></div>`);
  onBack(el, back);
}

function settingsHTML() {
  return `<div class="field"><label for="stName">Ваше имя</label><input type="text" id="stName" maxlength="14" value="${esc(SET.name)}" placeholder="Как вас назвать" autocomplete="off"></div>
    <div class="field"><label>Стол</label><div class="felts" id="stFelt">${FELTS.map(([k, t]) => `<button type="button" class="felt-${k}" data-v="${k}" aria-pressed="${SET.felt === k}"><i></i><span>${t}</span></button>`).join('')}</div></div>
    <div class="field"><label>Звук</label>${segHTML('stSnd', [['1', 'Включён'], ['0', 'Выключен']], SET.sound ? '1' : '0')}</div>`;
}
function bindSettings() {
  $('#stName').addEventListener('input', (e) => { SET.name = cleanName(e.target.value); saveSettings(); });
  $('#stFelt').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    SET.felt = b.dataset.v; saveSettings();
    document.body.dataset.felt = SET.felt;
    $$('button', $('#stFelt')).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });
  bindSeg('stSnd', (x) => { SET.sound = x === '1'; saveSettings(); if (SET.sound) { sndUnlock(); sfx('card'); } });
}
function showSettings(back) {
  const el = show('settings', `<div class="page"><div class="wrap">
    <div class="topbar">${BACK}<h1>Настройки</h1></div>
    <div class="panel">${settingsHTML()}</div>
    ${store.get('dk', '') ? clRowHTML() : ''}
    <div class="panel small"><p class="hint" id="stVer">Версия ${esc(window.__VER || '—')}</p><button class="btn sec" id="stUpd">Проверить обновление</button></div>
    <p class="hint center">Личный фанатский проект, некоммерческий.</p>
  </div></div>`);
  onBack(el, back);
  bindSettings();
  if ($('#stCloud')) { clRow(); $('#stCloud').onclick = clWindow; }
  $('#stUpd').onclick = () => window.__upd && window.__upd.manual();
}

// меню во время партии
function gameMenu() {
  const c = App.ctrl;
  const s = openSheet(`<h2>Меню</h2><div class="gm"><div>${settingsHTML()}</div>
    <div class="gm-b"><div class="mbtns">
      ${c && c.playersSheet ? '<button class="btn sec" id="gmPl">Игроки</button>' : ''}
      <button class="btn sec" id="gmRules">Правила</button>
      <button class="btn sec" id="gmExit">${c && c.kind === 'solo' ? 'В меню (партия сохранится)' : 'Выйти из игры'}</button>
    </div><div class="acts"><button class="btn" data-close>Вернуться к игре</button></div></div></div>`, { cls: 'gmsh', onClose: () => { if (R.v) renderGame(R.v, true); } });
  bindSettings();
  if ($('#gmPl')) $('#gmPl').onclick = () => { s.close(); c.playersSheet(); };
  $('#gmRules').onclick = () => {
    s.close();
    const v = R.v;
    showRules(() => { App.screen = ''; if (App.ctrl) App.update(); else if (v) renderGame(v); });
  };
  $('#gmExit').onclick = () => {
    s.close();
    if (c && c.kind !== 'solo') confirmSheet('Выйти из игры?', c.kind === 'host' ? 'Вы хозяин: без вас партия остановится. Вернуться можно из меню.' : 'Вернуться можно из меню.', 'Выйти', () => { showMenu(); });
    else showMenu();
  };
}
