// ===================== ОБЛАКО: незаконченная партия с ботами по личному коду (общее — 57-cloud.js) =====================
// Запись — JSON, v: 1:
//   g: партия или null — вид тот же, что у hpd:solo; t — когда в ней последний раз ходил человек (мс);  → остаётся та, в которой ходили последней
//   x: { зерно партии: когда её доиграли или бросили ради новой }  → объединяются; закончена навсегда: поздний ход на старой копии её не оживляет
//   y: { зерно партии: её последний ход, когда вместо неё осталась другая }  → большее; оживает, только если в ней ходили позже
// Чего эта версия не знает, остаётся в записи как было. Настроек, введённых имён, сетевой партии, ключа колоды и ответов на вопросы
// в записи нет: сюда попадает только то, что вернули clWire и soloend. Имя человека вычищается, на другом устройстве — тамошнее.
// Партия цельная: два хода с двух устройств не складываются. Открытую партию облако само не меняет: ходили в другой копии — спрашивает,
// какую продолжить; партия уже закончена — говорит об этом, и ходов она больше не принимает (clAsk).
// На устройстве: hpd:cloud — код и состояние, hpd:cdev — номер устройства для облака (hpd:dev — сетевой, его сюда не отдаём),
// hpd:soloend — законченные партии (x), hpd:sololost — уступившие другой (y), hpd:cseen — какую партию видели в облаке, hpd:cask — вошли по коду, а какую партию продолжить, ещё не выбрано.
const CL_V = 1, CL_END = 60, CL_LOST = 20;
const clT = (G) => G.t || G.at || 0;                                             // в сохранениях до 14-й версии t нет
const clLater = (a, b) => clT(a) > clT(b) || (clT(a) === clT(b) && a.seed === b.seed && a.evn > b.evn);   // после хода человека сходили ещё и боты
const clSame = (a, b) => a.seed === b.seed && clT(a) === clT(b) && a.evn === b.evn;
const clDead = (d, G) => G.seed in d.x || d.y[G.seed] >= clT(G);
const clEnds = () => ({ x: store.get('soloend', null) || {}, y: store.get('sololost', null) || {} });   // отметки этого устройства
let clDoc = null, clTop = 0, clHold = null, clSheet = null, clTm = 0;            // последняя запись; самое позднее время в ней; о чём надо спросить: { g — партия из облака, over — открытая уже закончена }

// ---------- партия на устройстве (пульт — 55-ctrl.js) ----------
// часы на устройствах идут чуть по-разному: ход после того, что уже видели, — всегда позже него
const soloNow = (was) => Math.max(Date.now(), (was || 0) + 1, clTop + 1);
function soloLive() { const G = store.get('solo', null); return gameOk(G) && G.phase !== 'over' ? G : null; }
function soloSave(G) {
  const was = store.get('solo', null);
  if (G.phase === 'over') soloEnd(G);
  if (JSON.stringify(was) !== JSON.stringify(G)) { store.set('solo', G); cloud.touch(); }
}
// партию доиграли или бросили ради новой
function soloEnd(G) {
  const { x } = clEnds();
  if (G.seed in x) return;
  x[G.seed] = soloNow(clT(G));
  store.set('soloend', clTrim(x, CL_END));
  cloud.touch();
}
// вместо этой партии осталась другая
function soloLost(G) {
  const { y } = clEnds();
  if (y[G.seed] >= clT(G)) return;
  y[G.seed] = clT(G);
  store.set('sololost', clTrim(y, CL_LOST));
}
const clTrim = (x, n) => Object.fromEntries(Object.entries(x).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, n));

// ---------- запись ----------
// партия для облака: без введённых имён и без служебного времени стола
function clWire(G) {
  const g = clone(G);
  g.t = clT(G);
  delete g.at;
  g.players.forEach((p) => { if (!p.bot || !BOT_NAMES.includes(p.name)) p.name = ''; });
  return g;
}
// партия из облака: все карты на месте и по одной, роли и числа — настоящие; иначе null
function clGame(g) {
  try {
    if (!gameOk(g) || g.phase !== 'play' || (g.size !== 36 && g.size !== 52) || g.players.length < 2 || g.players.length > 4) return null;
    const n = g.players.length, num = (x) => Number.isInteger(x) && x >= 0, who = (x) => num(x) && x < n, whoN = (x) => x === null || who(x), bool = (x) => typeof x === 'boolean';
    const all = makeDeck(g.size), isC = (c) => all.includes(c), cards = [...g.deck, ...g.disc];
    for (const p of g.players) {
      if (!Array.isArray(p.hand) || !num(p.place) || !['', 'take', 'done'].includes(p.say) || !num(p.bot) || p.bot >= BOT_LVL.length) return null;
      cards.push(...p.hand);
    }
    if (g.players[0].bot || g.players.slice(1).some((p) => !p.bot)) return null;
    const role = (s) => s === undefined || (whoN(s.att) && whoN(s.def));
    for (const q of g.table) { if (!isC(q.a) || !who(q.ap) || !whoN(q.dp) || !role(q.st) || !role(q.tr)) return null; cards.push(q.a); if (q.d !== null) cards.push(q.d); }
    if (cards.length !== g.size || new Set(cards).size !== g.size || !cards.every(isC) || !isC(g.trump) || g.ts !== suitOf(g.trump)) return null;
    if (![g.seed, g.rs, g.rid, g.bitos, g.evn, g.places, g.t].every(num) || !bool(g.started) || !bool(g.open) || !whoN(g.att) || !whoN(g.def) || (g.table.length && (g.att === null || g.def === null))) return null;
    if (g.order.length !== n || new Set(g.order).size !== n || !g.order.every(who)) return null;
    if (!Array.isArray(g.ev) || !g.ev.every((e) => num(e.n) && typeof e.k === 'string' && whoN(e.p) && (e.cs === undefined || (Array.isArray(e.cs) && e.cs.every(isC))) && (e.on === undefined || isC(e.on)))) return null;
    return g;
  } catch (e) { return null; }
}
function clParse(text) {
  const d = JSON.parse(text), obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  if (!obj(d) || !(d.v >= 1)) return null;
  if (d.v > CL_V || (obj(d.g) && d.g.v > GAME_V)) return 'new';
  d.g = obj(d.g) ? clGame(d.g) : null;
  for (const m of ['x', 'y']) d[m] = Object.fromEntries(Object.entries(obj(d[m]) ? d[m] : {}).filter(([k, t]) => /^\d{1,10}$/.test(k) && Number.isFinite(t) && t >= 0));
  return d;
}
const clOpen = () => !!App.ctrl && App.ctrl.kind === 'solo';                     // партия под руками (или открыта из неё, как «Правила»)
const clMine = () => (clOpen() ? (App.ctrl.G.phase !== 'over' ? App.ctrl.G : null) : soloLive());
const clSeen = (g) => { const s = store.get('cseen', null); if (g && (!s || clLater(g, s))) store.set('cseen', { seed: g.seed, t: clT(g), evn: g.evn }); };
// запись + партия с этого устройства
function clJoin(was) {
  if (clHold && was) return was;                                                 // ждём ответа, какую продолжить
  const d = Object.assign({ v: CL_V, g: null, x: {}, y: {} }, was), end = clEnds(), L = clMine();
  for (const m of ['x', 'y']) { d[m] = Object.assign({}, d[m]); for (const s in end[m]) if (!(d[m][s] >= end[m][s])) d[m][s] = end[m][s]; }
  const lost = (G) => { if (!clDead(d, G)) d.y[G.seed] = clT(G); };
  let g = d.g && !clDead(d, d.g) ? d.g : null;
  if (L && !clDead(d, L)) {
    if (!g || clLater(L, g)) { if (g && g.seed !== L.seed) lost(g); g = clWire(L); } else if (g.seed !== L.seed) lost(L);
  }
  d.g = g; d.x = clTrim(d.x, CL_END); d.y = clTrim(d.y, CL_LOST);
  clSeen(g);
  return d;
}
// поставить партию из облака на устройство
function clAdopt(g, was) {
  if (was && was.seed !== g.seed) soloLost(was);
  const G = clone(g);
  G.at = 0;
  G.players.forEach((p, i) => { p.name = p.bot ? (BOT_NAMES.includes(p.name) ? p.name : 'Бот ' + i) : SET.name || 'Вы'; });
  return store.set('solo', G);
}
function clTake(d) {
  const r = { any: false, full: false };
  clDoc = d;
  if (!d) { store.del('cask'); return r; }
  clTop = Math.max(0, d.g ? clT(d.g) : 0, ...Object.values(d.x), ...Object.values(d.y));
  const L = clMine(), open = clOpen(), g = d.g && !clDead(d, d.g) && !clDead(clEnds(), d.g) ? d.g : null, gone = !!L && clDead(d, L);
  // открытую партию доиграли или бросили на другом устройстве
  if (open && gone && (L.seed in d.x || !g)) { clHold = { g, over: true }; clAsk(); return r; }
  const s = store.get('cseen', null), ask = !!g && !!L && !clSame(g, L) && ((!!clHold && !clHold.over) || (open ? (!s || clT(g) > s.t || clT(g) > clT(L)) && !(g.seed === L.seed && clT(g) === clT(L)) : !gone && g.seed !== L.seed && !!store.get('cask', 0)));
  if (ask) { clHold = { g, over: false }; clAsk(); return r; }                                    // на другом устройстве ходили — а здесь партия открыта; или первый вход
  if (clHold) { clHold = null; if (clSheet) clSheet.close(); }
  store.del('cask');
  if (open) return r;                                                            // открытую партию под руками не меняем
  if (g && (!L || gone || clLater(g, L))) r.any = clAdopt(g, gone ? null : L); else if (gone) { store.del('solo'); r.any = true; } else return r;
  r.full = !r.any;
  clSeen(g);
  return r;
}
// меню открывают после партии: то, что уже пришло из облака, — сразу, без сети
const clSettle = () => { if (clDoc && cloud.on() && !clHold) clTake(clDoc); };
// в облаке — другая живая партия, ещё не показанная здесь (стоим на экране «Конец партии»)
const clOther = (G) => { const g = cloud.on() && clDoc && clDoc.g; return g && g.seed !== G.seed && !clDead(clDoc, g) && !clDead(clEnds(), g) ? g : null; };
// открытая партия уже закончена на другом устройстве: пока не ответили — ни ходов, ни ботов
const clOver = () => !!clHold && clHold.over;

// ---------- какую партию продолжить; партия уже закончена ----------
function clWhen(t) {
  if (!t) return '';
  const d = new Date(t), hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5);
  return days === 0 ? 'сегодня в ' + hm : days === 1 ? 'вчера в ' + hm : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) + ' в ' + hm;
}
function clAbout(G) {
  const n = G.players.length - 1, h = G.players[0].hand.length, w = clWhen(clT(G));
  return `${n} ${plural(n, 'соперник', 'соперника', 'соперников')}, в колоде ${G.deck.length}, у вас ${h} ${plural(h, 'карта', 'карты', 'карт')}${w ? '<br>Последний ход — ' + w : ''}`;
}
// окно поверх игры: само не закрывается, Esc — появится снова
function clShow(key, html) {
  if (clSheet) { clSheet.key = ''; clSheet.close(); }
  const S = openSheet(html, { modal: true, onClose: () => { if (clSheet !== S) return; clSheet = null; if (S.key && clHold) clTm = setTimeout(clAsk, 400); } });
  S.key = key; clSheet = S;
  return S;
}
// вместо открытой партии — партия из облака
function clSwap(g, was) {
  const open = clOpen();
  if (open) { clearInterval(App.ctrl.loop); App.ctrl = null; }
  clAdopt(g, was);
  cloud.touch(); cloud.sync({});
  if (open) { App.screen = ''; resumeSolo(); } else clFresh();
}
function clAsk() {
  clearTimeout(clTm);
  if (!clHold) return;
  const free = ['menu', 'settings', 'game'].includes(App.screen) && (!App.ctrl || clOpen()) && !$('.magic') && !R.drag && DECK.ready;
  // заставка, открытое окно, карта в руке, летят карты — чуть позже
  if (!clSheet && (!free || sheetOpen() || (document.getAnimations && document.getAnimations().length))) { clTm = setTimeout(clAsk, 250); return; }
  const { g, over } = clHold, L = clMine();
  if (!L || (over && !clOpen())) { clHold = null; if (clSheet) clSheet.close(); return; }
  const key = [over, g && [g.seed, g.t, g.evn], L.seed, clT(L)].join();
  if (clSheet && clSheet.key === key) return;                                   // уже показано: кнопка под пальцем остаётся той же
  if (over) {
    const S = clShow(key, `<h2>Партия уже закончена</h2><p>Её доиграли или начали новую на другом устройстве.</p>
      <div class="mbtns">${g ? '<button type="button" class="btn" id="coNew">Продолжить новую</button>' : ''}<button type="button" class="btn${g ? ' sec' : ''}" id="coMenu">В меню</button></div>`);
    const done = () => { clHold = null; S.close(); };
    $('#coMenu').onclick = () => { done(); showMenu(); };
    if (g) $('#coNew').onclick = () => { done(); clSeen(g); clSwap(g); };
    return;
  }
  const one = g.seed === L.seed, late = clLater(g, L), pick = (id, t, G, main) => `<button type="button" class="btn${main ? '' : ' sec'} clpick" id="${id}"><b>${t}</b><small>${clAbout(G)}</small></button>`;
  const S = clShow(key, `<h2>Какую партию продолжить?</h2><p>${one ? 'Эту партию продолжили на другом устройстве.' : 'Здесь и в облаке — разные партии.'} Останется та, которую выберете.</p>
    <div class="mbtns">${pick('caCloud', one ? 'С другого устройства' : 'Из облака', g, late)}${pick('caHere', 'С этого устройства', L, !late)}</div>`);
  const done = () => { clHold = null; store.del('cask'); clSeen(g); S.close(); };
  $('#caHere').onclick = () => {
    const G = clMine();
    done();
    if (G) { G.t = soloNow(clT(G)); soloSave(G); }
    cloud.touch(); cloud.sync({});
    clFresh();
  };
  $('#caCloud').onclick = () => {
    const G = clMine();
    done();
    clSwap(g, G);
  };
}

// ---------- экран ----------
// в меню появилась или пропала «Продолжить партию»; палец на экране — после касания, чтобы кнопка из-под него не ушла
let clDown = false, clLate = false;
for (const [ev, on] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false]]) document.addEventListener(ev, () => { clDown = on; if (!on && clLate) setTimeout(clFresh, 80); }, true);
function clFresh() {
  if (clDown) { clLate = true; return; }
  clLate = false;
  if (App.screen === 'menu' && !sheetOpen()) { const y = window.scrollY; showMenu(); window.scrollTo(0, y); }
}
// редкое — своё: файла с прогрессом в этой игре нет
CLOUD_TXT.size = 'Партия не помещается в облако. Она осталась на устройстве.';
CLOUD_IN.old = 'Этот браузер слишком старый для облака. Партия сохраняется только на этом устройстве.';
const CL_KEY = { dev: 'cdev' };
const cloud = cloudMake({
  app: 'hpd', max: 8000,
  get: (k, def) => store.get(CL_KEY[k] || k, def), del: (k) => store.del(CL_KEY[k] || k),
  set: (k, v) => {
    if (k === 'cloud' && v.code && v.code !== (store.get('cloud', null) || {}).code) { store.set('cask', 1); store.del('cseen'); clHold = null; }   // вошли по коду
    if (k === 'cloud' && !v.code) { clDoc = clHold = null; clTop = 0; store.del('cask'); store.del('cseen'); }                                    // отключили
    store.set(CL_KEY[k] || k, v);
  },
  parse: clParse, text: (d) => JSON.stringify(d), join: clJoin, take: clTake, count: () => 0, less: (d) => d,
  busy: () => !!R.drag, empty: () => !soloLive(), fresh: clFresh
});

// строка в настройках и окно
const CL_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96 6 6 0 0 1 11.5 1.02A4 4 0 0 1 17.5 18.5z"/></svg>';
const clRowHTML = () => `<button type="button" class="panel clrow" id="stCloud">${CL_ICO}<span><b>Прогресс в облаке</b><small id="stCloudT"></small></span><svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>`;
function clRow() {
  const b = $('#stCloud');
  if (!b) { cloud.changed = () => { /* настройки закрыты */ }; return; }
  const [k, tone] = cloud.on() ? cloud.state : ['', ''];
  b.dataset.tone = tone;
  $('#stCloudT').textContent = clHold ? 'Выберите, какую партию продолжить' : k ? CLOUD_TXT[k] : 'Начали на одном устройстве — продолжили на другом';
  cloud.changed = clRow;
}
function clWindow() {
  const s = openSheet('<h2>Прогресс в облаке</h2><div class="cl" id="clBox"></div><p class="hint">В облако уходит только незаконченная партия с ботами. Имя, настройки и колода остаются на устройстве.</p><div class="acts"><button type="button" class="btn sec" data-close>Готово</button></div>', { onClose: clRow });
  const draw = () => cloudBox($('#clBox'), cloud, { ico: CL_ICO, done: (inn) => {
    if (clHold) { s.close(); clAsk(); return; }
    draw();
    if (inn && cloud.got && cloud.got.any) toast(soloLive() ? 'Партия из облака ждёт в меню' : 'Эту партию вы уже доиграли на другом устройстве', 3500);
  } });
  draw();
}
