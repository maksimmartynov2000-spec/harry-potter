// ===================== СТОЛ: партия «дурака» как в жизни, но честно =====================
// Приложение не водит игроков за руку: раздают, добирают, кладут, кроют, отправляют стол в бито или забирают себе
// сами игроки. Само — только перемешивание. Ход не по правилам просто не проходит: действие возвращает причину отказа.
//
// Правила: подкидной с переводом (переводить можно с первого круга, только выложив карту того же достоинства),
// в первом отбое не больше 5 пар, дальше не больше 6 и не больше, чем карт у отбивающегося; подкидывают соседи
// отбивающегося; первым ходит тот, у кого младший козырь. Круг начинается, когда все добрали карты.
//
// Партия G — простой JSON: сохраняется целиком, по зерну тасуется одинаково.

const GAME_V = 2;
const HAND = 6;

function newGame(opt) {
  const size = opt.size === 52 ? 52 : 36;
  const G = {
    v: GAME_V, seed: opt.seed >>> 0 || newSeed(), rs: 0, size,
    players: opt.players.map((p) => ({ name: p.name, bot: p.bot || 0, hand: [], place: 0, say: '' })),
    deck: [], disc: [], table: [],
    att: null, def: null, started: false, open: false, rid: 0, bitos: 0,
    order: [], ev: [], evn: 0,
    phase: 'play', fool: null, places: 0, at: 0,
  };
  G.rs = G.seed;
  G.deck = shuffleWith(G, makeDeck(size));
  G.trump = G.deck[0];            // нижняя карта колоды лежит лицом вверх
  G.ts = suitOf(G.trump);
  G.order = G.players.map((_, i) => i);
  return G;
}

const gameOk = (G) => !!G && G.v === GAME_V && Array.isArray(G.players) && Array.isArray(G.deck);
const handOf = (G, pid) => G.players[pid].hand;
// в игре: есть карты на руке или в колоде (вышедшие пропускаются при смене ролей)
const inGame = (G, pid) => G.players[pid].hand.length > 0 || G.deck.length > 0;
function nextIn(G, pid) {
  const n = G.players.length;
  for (let k = 1; k <= n; k++) { const q = (pid + k) % n; if (inGame(G, q)) return q; }
  return pid;
}
function prevIn(G, pid) {
  const n = G.players.length;
  for (let k = 1; k <= n; k++) { const q = (pid - k + n) % n; if (inGame(G, q)) return q; }
  return pid;
}
const tableLimit = (G) => (G.bitos === 0 ? 5 : 6);
const uncovered = (G) => G.table.filter((p) => !p.d);
const tableRanks = (G) => { const s = new Set(); for (const p of G.table) { s.add(rankOf(p.a)); if (p.d) s.add(rankOf(p.d)); } return s; };
const tableCards = (G) => { const out = []; for (const p of G.table) { out.push(p.a); if (p.d) out.push(p.d); } return out; };
// кто может подкидывать: тот, кто начал круг, и соседи отбивающегося
function attackers(G) {
  if (G.def == null) return [];
  const s = new Set([G.att, prevIn(G, G.def), nextIn(G, G.def)]);
  s.delete(G.def);
  return [...s];
}
// младший козырь: кто должен ходить первым в партии
function lowestTrumpHolder(G) {
  let best = null, br = 99;
  G.players.forEach((p, i) => { for (const c of p.hand) if (suitOf(c) === G.ts && rankOf(c) < br) { br = rankOf(c); best = i; } });
  return best;
}

function ev(G, e) {
  e.n = ++G.evn;
  G.ev.push(e);
  if (G.ev.length > 40) G.ev.shift();
}
// сколько карт ещё должен добрать игрок перед кругом (по очереди добора, сколько хватит колоды)
function owedNow(G) {
  const owe = {};
  let left = G.deck.length;
  for (const q of G.order) {
    const need = Math.max(0, HAND - G.players[q].hand.length);
    const k = Math.min(need, left);
    if (k > 0) owe[q] = k;
    left -= k;
  }
  return owe;
}
// добор закончен: всем, кому положено, хватило — никто ничего не должен
const drawDone = (G) => Object.keys(owedNow(G)).length === 0;

// ---------- действия ----------
// a: {t:'draw'} | {t:'play', c} | {t:'cover', c, on} | {t:'back', c} | {t:'bito'} | {t:'take'} | {t:'say', s}
//    say: s 'take' — «Беру» (отбивающийся); 'done' — «Забирай» (подкидывающий: больше не подкидываю, можно забирать)
// Ответ: {ok: true} или {ok: false, why: 'почему нельзя'}.
function act(G, pid, a) {
  if (!G || G.phase !== 'play') return { ok: false, why: 'Партия закончена' };
  const P = G.players[pid];
  if (!P || !a) return { ok: false, why: 'Нет такого игрока' };
  G.at = Date.now();
  switch (a.t) {
    case 'draw': return doDraw(G, pid);
    case 'play': return doPlay(G, pid, a.c);
    case 'cover': return doCover(G, pid, a.c, a.on);
    case 'back': return doBack(G, pid, a.c);
    case 'bito': return doBito(G, pid);
    case 'take': return doTake(G, pid);
    case 'say': return doSay(G, pid, a.s);
    default: return { ok: false, why: 'Неизвестное действие' };
  }
}

function doDraw(G, pid) {
  if (!G.deck.length) return { ok: false, why: 'Колода пуста' };
  if (G.table.length) return { ok: false, why: 'Добирают после круга' };
  const hand = handOf(G, pid);
  if (hand.length >= HAND) return { ok: false, why: 'У вас уже ' + HAND + ' ' + plural(HAND, 'карта', 'карты', 'карт') };
  // колоды хватает не всем — карты достаются по очереди добора
  if (!(owedNow(G)[pid] > 0)) return { ok: false, why: 'Сначала добирают те, кто ходил' };
  const c = G.deck.pop();
  hand.push(c);
  ev(G, { k: 'draw', p: pid, from: 'deck', to: 'h', cs: [c], hid: 1 });
  // колода кончилась: кто остался без карт — вышел, роли переходят к оставшимся
  if (!G.deck.length) checkEnd(G);
  return { ok: true, c };
}

// кто начинает круг: в первом круге — у кого младший козырь (если козырей ни у кого нет — кто угодно)
function leaderOf(G) {
  if (G.started) return G.att;
  return lowestTrumpHolder(G);
}

function doPlay(G, pid, c) {
  const hand = handOf(G, pid);
  const i = hand.indexOf(c);
  if (i < 0) return { ok: false, why: 'Этой карты нет на руке' };
  let tr = null, st = null;
  if (!G.table.length) {
    if (!drawDone(G)) return { ok: false, why: 'Сначала все добирают карты' };
    const lead = leaderOf(G);
    if (lead != null && lead !== pid) return { ok: false, why: G.started ? 'Сейчас ходит ' + G.players[lead].name : 'Первым ходит ' + G.players[lead].name + ': у него младший козырь' };
    // новый круг (запоминаем, как было: передумал и забрал карту — всё вернётся)
    st = { att: G.att, def: G.def, started: G.started };
    G.started = true;
    G.att = pid; G.def = nextIn(G, pid);
    G.open = true;
  } else if (pid === G.def) {
    // перевод: та же карта, ничего ещё не покрыто, хватает места и карт у следующего
    const r = rankOf(c);
    const nd = nextIn(G, pid);
    if (G.players[pid].say === 'take') return { ok: false, why: 'Вы уже сказали «Беру»' };
    if (G.table.some((p) => p.d)) return { ok: false, why: 'Переводить можно, пока ничего не покрыто' };
    if (!G.table.every((p) => rankOf(p.a) === r)) return { ok: false, why: 'Перевести можно только картой того же достоинства' };
    if (nd === pid) return { ok: false, why: 'Переводить некому' };
    if (G.table.length + 1 > tableLimit(G)) return { ok: false, why: 'На столе уже ' + tableLimit(G) + ' ' + plural(tableLimit(G), 'карта', 'карты', 'карт') };
    if (handOf(G, nd).length < G.table.length + 1) return { ok: false, why: 'У ' + G.players[nd].name + ' не хватит карт отбиться' };
    tr = { att: G.att, def: G.def };
    G.att = pid; G.def = nd;
  } else {
    if (!attackers(G).includes(pid)) return { ok: false, why: 'Подкидывают только соседи отбивающегося' };
    if (!tableRanks(G).has(rankOf(c))) return { ok: false, why: 'Подкинуть можно только достоинство, которое уже есть на столе' };
    if (G.table.length + 1 > tableLimit(G)) return { ok: false, why: G.bitos === 0 ? 'В первом отбое — не больше 5 карт' : 'Больше 6 карт подкинуть нельзя' };
    if (uncovered(G).length + 1 > handOf(G, G.def).length) return { ok: false, why: 'У ' + G.players[G.def].name + ' больше нет карт' };
  }
  hand.splice(i, 1);
  if (G.players[pid].say === 'done') G.players[pid].say = '';   // сказал «Забирай», но всё же подкинул
  const pair = { a: c, ap: pid, d: null, dp: null };
  if (tr) pair.tr = tr;
  if (st) pair.st = st;
  G.table.push(pair);
  ev(G, { k: tr ? 'transfer' : 'play', p: pid, from: 'h', to: 'table', cs: [c] });
  return { ok: true };
}

function doCover(G, pid, c, on) {
  const hand = handOf(G, pid);
  const i = hand.indexOf(c);
  if (i < 0) return { ok: false, why: 'Этой карты нет на руке' };
  const pair = G.table.find((p) => p.a === on);
  if (!pair) return { ok: false, why: 'Этой карты уже нет на столе' };
  if (pair.d) return { ok: false, why: 'Карта уже покрыта' };
  if (pid !== G.def) return { ok: false, why: 'Кроет тот, кто отбивается' };
  if (G.players[pid].say === 'take') return { ok: false, why: 'Вы уже сказали «Беру»' };
  if (!beats(c, on, G.ts)) return { ok: false, why: suitOf(c) === suitOf(on) ? 'Нужна карта старше' : 'Бить можно старшей картой той же масти или козырем' };
  hand.splice(i, 1);
  pair.d = c; pair.dp = pid;
  ev(G, { k: 'cover', p: pid, from: 'h', to: 'table', cs: [c], on });
  return { ok: true };
}

function doSay(G, pid, s) {
  const P = G.players[pid];
  if (s === 'take') {
    if (pid !== G.def || !G.table.length) return { ok: false, why: 'Сказать «Беру» может только отбивающийся' };
    if (!uncovered(G).length) return { ok: false, why: 'Всё покрыто' };
  }
  if (s === 'done') {
    if (G.def == null || G.players[G.def].say !== 'take') return { ok: false, why: '«Забирай» — когда отбивающийся сказал «Беру»' };
    if (!attackers(G).includes(pid)) return { ok: false, why: '«Забирай» говорят те, кто подкидывает' };
  }
  P.say = s === 'take' || s === 'done' ? s : '';
  ev(G, { k: 'say', p: pid, s: P.say });
  return { ok: true };
}

// передумал: забрать свою карту со стола (покрывающую — всегда, атакующую — пока её не покрыли)
function doBack(G, pid, c) {
  const idx = G.table.findIndex((p) => p.a === c || p.d === c);
  if (idx < 0) return { ok: false, why: 'Этой карты нет на столе' };
  const pair = G.table[idx];
  if (pair.d === c) {
    if (pair.dp !== pid) return { ok: false, why: 'Это не ваша карта' };
    pair.d = null; pair.dp = null;
  } else {
    if (pair.ap !== pid) return { ok: false, why: 'Это не ваша карта' };
    if (pair.d) return { ok: false, why: 'Карту уже покрыли' };
    G.table.splice(idx, 1);
    if (pair.tr) { G.att = pair.tr.att; G.def = pair.tr.def; }
    if (!G.table.length) {
      // круг не начался: роли и очередь — как были
      G.open = false;
      if (pair.st) { G.att = pair.st.att; G.def = pair.st.def; G.started = pair.st.started; }
    }
  }
  handOf(G, pid).push(c);
  ev(G, { k: 'back', p: pid, from: 'table', to: 'h', cs: [c] });
  return { ok: true };
}

function endRound(G, kind, who) {
  const pa = G.att, pd = G.def;
  // очередь добора: начавший круг, потом остальные по кругу, отбивающийся последним
  const n = G.players.length, order = [];
  if (pa != null) for (let k = 0; k < n; k++) { const q = (pa + k) % n; if (q !== pd) order.push(q); }
  if (pd != null) order.push(pd);
  G.order = order.length ? order : G.players.map((_, i) => i);
  for (const p of G.players) p.say = '';
  if (kind === 'bito') {
    G.bitos++;
    G.att = inGame(G, pd) ? pd : nextIn(G, pd);
  } else {
    G.att = nextIn(G, who);
  }
  G.def = nextIn(G, G.att);
  G.rid++;
  G.open = false;
  checkEnd(G);
}

function doBito(G, pid) {
  if (!G.table.length) return { ok: false, why: 'Стол пуст' };
  if (uncovered(G).length) return { ok: false, why: 'Не всё покрыто' };
  // бито объявляет тот, кто ходил (или сосед, который подкидывает); отбивающийся — только когда больше подкинуть нельзя
  const full = G.table.length >= tableLimit(G) || !handOf(G, G.def).length;
  if (pid === G.def ? !full : !attackers(G).includes(pid)) return { ok: false, why: 'Бито объявляет тот, кто ходил' };
  const cs = tableCards(G);
  G.disc.push(...cs);
  G.table = [];
  ev(G, { k: 'bito', p: pid, from: 'table', to: 'disc', cs });
  endRound(G, 'bito', pid);
  return { ok: true };
}

function doTake(G, pid) {
  if (!G.table.length) return { ok: false, why: 'Стол пуст' };
  if (pid !== G.def) return { ok: false, why: 'Забирает тот, кто отбивается' };
  if (!uncovered(G).length) return { ok: false, why: 'Всё покрыто — это бито' };
  const cs = tableCards(G);
  handOf(G, pid).push(...cs);
  G.table = [];
  ev(G, { k: 'take', p: pid, from: 'table', to: 'h', cs });
  endRound(G, 'take', pid);
  return { ok: true };
}

// конец партии: колода и стол пусты, карты остались не больше чем у одного
function checkEnd(G) {
  if (G.deck.length || G.table.length || G.phase !== 'play') return;
  for (const p of G.players) if (!p.hand.length && !p.place) p.place = ++G.places;
  const left = G.players.map((p, i) => i).filter((i) => G.players[i].hand.length);
  if (left.length <= 1) {
    G.phase = 'over';
    G.fool = left.length ? left[0] : null;
    G.att = G.def = null;
    ev(G, { k: 'over', p: G.fool });
    return;
  }
  // вышедшие не ходят и не отбиваются
  if (G.att != null && !inGame(G, G.att)) G.att = nextIn(G, G.att);
  if (G.att != null) G.def = nextIn(G, G.att);
}

// ---------- кого сейчас ждут ----------
// Для подсветки места за столом. Считается по виду игрока и только по открытому: сколько у кого карт, что на столе, чьи
// роли. Карты в руке сюда не заглядывают — чем ходить и что можно побить, подсветка не подсказывает.
function awaited(v) {
  if (v.phase !== 'play') return [];
  if (!v.table.length) {
    const owe = Object.keys(v.owe || {}).map(Number);
    if (owe.length) return owe;                                  // добирают карты
    const lead = v.started ? v.att : v.first;
    return lead != null ? [lead] : v.players.map((_, i) => i);   // козырей ни у кого нет — начать может любой
  }
  return [v.table.some((p) => !p.d) ? v.def : v.att];            // отбивается; всё покрыто — слово за тем, кто ходил
}

// ---------- что видит игрок ----------
function viewFor(G, me) {
  const pub = (e) => {
    const x = Object.assign({}, e);
    if (e.hid && e.p !== me) x.cs = e.cs.map(() => null);
    delete x.hid;
    return x;
  };
  return {
    v: GAME_V, me, size: G.size, ts: G.ts, trump: G.trump,
    deck: G.deck.length, disc: G.disc.length, trumpIn: G.deck.length > 0,
    players: G.players.map((p, i) => ({ name: p.name, bot: p.bot, n: p.hand.length, place: p.place, say: p.say, conv: p.conv || 0 })),
    hand: me != null && G.players[me] ? G.players[me].hand.slice() : [],
    table: G.table.map((p) => ({ a: p.a, ap: p.ap, d: p.d, dp: p.dp })),
    att: G.att, def: G.def, atk: attackers(G), started: G.started, open: G.open, rid: G.rid, bitos: G.bitos, limit: tableLimit(G),
    phase: G.phase, fool: G.fool, deal: !G.started,
    first: G.started ? null : lowestTrumpHolder(G), dealt: !G.started && drawDone(G), owe: owedNow(G),
    ev: G.ev.map(pub), evn: G.evn,
  };
}
