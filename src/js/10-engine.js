// ===================== СТОЛ: партия «дурака» как в жизни =====================
// Приложение не водит игроков за руку: кто угодно может взять карту из колоды, положить карту на стол, покрыть,
// отправить стол в бито или забрать себе. Правила не запрещают действие, а только запоминают нарушение.
// Нарушение можно поймать, пока не начался следующий круг: «Не по правилам!» на карте стола или «Жульничает!» на игроке.
// Пойманный забирает всё со стола (стол пуст — берёт одну штрафную), а само нарушение отменяется (лишняя карта — в колоду,
// сброшенная — обратно в руку). Ошибся с обвинением — сам берёт штрафную.
//
// Правила: подкидной с переводом (переводить можно с первого круга, только выложив карту того же достоинства),
// в первом отбое не больше 5 пар, дальше не больше 6 и не больше, чем карт у отбивающегося; подкидывают соседи
// отбивающегося; первым ходит тот, у кого младший козырь.
//
// Партия G — простой JSON: сохраняется целиком, по зерну тасуется одинаково.

const GAME_V = 1;
const HAND = 6;

const VIO_TEXT = {
  turn: 'ход не в свою очередь',
  rank: 'подкинута карта не того достоинства',
  limit: 'подкинуто больше, чем можно',
  beat: 'карта не бьёт',
  transfer: 'перевод не по правилам',
  bito: 'в бито ушли непобитые карты',
  dump: 'карта тайком сброшена в бито',
  extra: 'лишняя карта из колоды',
  order: 'карта из колоды без очереди',
  mid: 'карта из колоды посреди круга',
  under: 'не добраны карты из колоды',
};
// нарушения, которые видны прямо на столе
const VIO_TABLE = new Set(['turn', 'rank', 'limit', 'beat', 'transfer']);

function newGame(opt) {
  const size = opt.size === 52 ? 52 : 36;
  const G = {
    v: GAME_V, seed: opt.seed >>> 0 || newSeed(), rs: 0, size,
    players: opt.players.map((p) => ({ name: p.name, bot: p.bot || 0, hand: [], place: 0, say: '' })),
    deck: [], disc: [], table: [],
    att: null, def: null, started: false, open: false, rid: 0, bitos: 0,
    owe: {}, order: [], vio: [], vn: 0, ev: [], evn: 0,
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
function addVio(G, pid, k, extra) {
  const v = Object.assign({ id: ++G.vn, p: pid, k, rd: G.rid, caught: 0 }, extra || {});
  G.vio.push(v);
  if (G.vio.length > 60) G.vio = G.vio.filter((x) => x.rd >= G.rid - 1);
  return v;
}
// поймать можно, пока не начался следующий круг
const catchable = (G, v) => !v.caught && !v.off && (v.rd === G.rid || (v.rd === G.rid - 1 && !G.open));
const openVio = (G, pid) => G.vio.filter((v) => v.p === pid && catchable(G, v));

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
// a: {t:'draw'} | {t:'play', c} | {t:'cover', c, on} | {t:'back', c} | {t:'bito'} | {t:'take'} | {t:'dump', c}
//    | {t:'acc', w} (на игрока) | {t:'acc', c} (на карту стола) | {t:'say', s}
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
    case 'dump': return doDump(G, pid, a.c);
    case 'acc': return doAccuse(G, pid, a);
    case 'say': P.say = a.s === 'take' ? 'take' : ''; ev(G, { k: 'say', p: pid, s: P.say }); return { ok: true };
    default: return { ok: false, why: 'Неизвестное действие' };
  }
}

function doDraw(G, pid) {
  if (!G.deck.length) return { ok: false, why: 'Колода пуста' };
  const hand = handOf(G, pid);
  let k = null;
  if (G.open && G.table.length) {
    if (G.owe[pid] > 0) G.owe[pid]--; else k = 'mid';
  } else if (hand.length >= HAND) k = 'extra';
  else {
    // очередь добора: кто раньше по очереди и ещё не добрал — тому и карты
    let need = 0;
    for (const q of G.order) { if (q === pid) break; need += Math.max(0, HAND - G.players[q].hand.length); }
    if (G.deck.length <= need) k = 'order';
  }
  const c = G.deck.pop();
  hand.push(c);
  if (k) addVio(G, pid, k, { c });
  ev(G, { k: 'draw', p: pid, from: 'deck', to: 'h', cs: [c], hid: 1 });
  // колода кончилась: кто остался без карт — вышел, роли переходят к оставшимся
  if (!G.deck.length) checkEnd(G);
  return { ok: true, c };
}

// начать круг: первая карта на пустой стол
function startRound(G, pid) {
  if (!G.started) {
    const low = lowestTrumpHolder(G);
    G.started = true;
    if (low != null && low !== pid) return 'turn';
  } else if (pid !== G.att) return 'turn';
  return null;
}

function doPlay(G, pid, c) {
  const hand = handOf(G, pid);
  const i = hand.indexOf(c);
  if (i < 0) return { ok: false, why: 'Этой карты нет на руке' };
  const ks = [];
  let tr = null, st = null;
  if (!G.table.length) {
    // новый круг (запоминаем, как было: передумал и забрал карту — всё вернётся)
    st = { att: G.att, def: G.def, started: G.started, owe: G.owe };
    const owe = owedNow(G);
    const k = startRound(G, pid);
    if (k) ks.push(k);
    G.att = pid; G.def = nextIn(G, pid);
    G.open = true;
    G.owe = owe;
  } else if (pid === G.def) {
    // перевод: та же карта, ничего ещё не покрыто, хватает места и карт у следующего
    const r = rankOf(c);
    const nd = nextIn(G, pid);
    const ok = G.table.every((p) => !p.d && rankOf(p.a) === r) && G.table.length + 1 <= tableLimit(G) && handOf(G, nd).length >= G.table.length + 1 && nd !== pid;
    if (!ok) ks.push('transfer');
    tr = { att: G.att, def: G.def };
    G.att = pid; G.def = nd;
  } else {
    if (!attackers(G).includes(pid)) ks.push('turn');
    if (!tableRanks(G).has(rankOf(c))) ks.push('rank');
    if (G.table.length + 1 > tableLimit(G) || uncovered(G).length + 1 > handOf(G, G.def).length) ks.push('limit');
  }
  if (G.owe[pid] > 0) ks.push('under');
  hand.splice(i, 1);
  const pair = { a: c, ap: pid, d: null, dp: null };
  if (tr) pair.tr = tr;
  if (st) pair.st = st;
  G.table.push(pair);
  for (const k of ks) addVio(G, pid, k, { c, under: k === 'under' ? G.owe[pid] : undefined });
  if (ks.includes('under')) G.owe[pid] = 0; // одно нарушение на круг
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
  const ks = [];
  if (pid !== G.def) ks.push('turn');
  if (!beats(c, on, G.ts)) ks.push('beat');
  if (G.owe[pid] > 0) { ks.push('under'); }
  hand.splice(i, 1);
  pair.d = c; pair.dp = pid;
  for (const k of ks) addVio(G, pid, k, { c });
  if (ks.includes('under')) G.owe[pid] = 0;
  ev(G, { k: 'cover', p: pid, from: 'h', to: 'table', cs: [c], on });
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
      if (pair.st) { G.att = pair.st.att; G.def = pair.st.def; G.started = pair.st.started; G.owe = pair.st.owe; }
    }
  }
  handOf(G, pid).push(c);
  // нарушения, связанные с этой картой, отменяются
  for (const v of G.vio) if (v.c === c && v.rd === G.rid && !v.caught) v.off = 1;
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
  G.owe = {};
  checkEnd(G);
}

function doBito(G, pid) {
  if (!G.table.length) return { ok: false, why: 'Стол пуст' };
  const cs = tableCards(G);
  const open = uncovered(G).length > 0;
  G.disc.push(...cs);
  G.table = [];
  ev(G, { k: 'bito', p: pid, from: 'table', to: 'disc', cs });
  endRound(G, 'bito', pid);
  if (open) addVio(G, pid, 'bito', { cs, rd: G.rid - 1 });
  return { ok: true };
}

function doTake(G, pid) {
  if (!G.table.length) return { ok: false, why: 'Стол пуст' };
  const cs = tableCards(G);
  const wrong = pid !== G.def;
  handOf(G, pid).push(...cs);
  G.table = [];
  ev(G, { k: 'take', p: pid, from: 'table', to: 'h', cs });
  endRound(G, 'take', pid);
  if (wrong) addVio(G, pid, 'turn', { rd: G.rid - 1 });
  return { ok: true };
}

function doDump(G, pid, c) {
  const hand = handOf(G, pid);
  const i = hand.indexOf(c);
  if (i < 0) return { ok: false, why: 'Этой карты нет на руке' };
  hand.splice(i, 1);
  G.disc.push(c);
  addVio(G, pid, 'dump', { c });
  ev(G, { k: 'dump', p: pid, from: 'h', to: 'disc', cs: [c], hid: 1 });
  checkEnd(G);
  return { ok: true };
}

// штрафная карта: из колоды, а если она пуста — из бито
function penalty(G, pid) {
  if (G.deck.length) { const c = G.deck.pop(); handOf(G, pid).push(c); ev(G, { k: 'pen', p: pid, from: 'deck', to: 'h', cs: [c], hid: 1 }); return c; }
  if (G.disc.length) { const c = G.disc.pop(); handOf(G, pid).push(c); ev(G, { k: 'pen', p: pid, from: 'disc', to: 'h', cs: [c], hid: 1 }); return c; }
  return null;
}

function doAccuse(G, pid, a) {
  let who, found;
  if (a.c != null) {
    const pair = G.table.find((p) => p.a === a.c || p.d === a.c);
    if (!pair) return { ok: false, why: 'Этой карты уже нет на столе' };
    who = pair.d === a.c ? pair.dp : pair.ap;
    if (who === pid) return { ok: false, why: 'Это ваша карта' };
    found = G.vio.filter((v) => v.c === a.c && v.p === who && VIO_TABLE.has(v.k) && catchable(G, v));
  } else {
    who = +a.w;
    if (!(who >= 0 && who < G.players.length) || who === pid) return { ok: false, why: 'Нельзя' };
    found = openVio(G, who);
  }
  if (!found.length) {
    const c = penalty(G, pid);
    ev(G, { k: 'acc', p: pid, w: who, ok: 0, pen: c ? 1 : 0, on: a.c || null });
    return { ok: true, caught: false };
  }
  catchVio(G, pid, who);
  return { ok: true, caught: true };
}

// поймали: все открытые нарушения игрока отменяются, он забирает стол (или берёт штрафную)
function catchVio(G, by, who) {
  const list = openVio(G, who);
  const hand = handOf(G, who);
  let got = false;
  for (const v of list) {
    v.caught = 1;
    if (v.k === 'dump' && G.disc.includes(v.c)) {
      G.disc.splice(G.disc.lastIndexOf(v.c), 1); hand.push(v.c);
      ev(G, { k: 'ret', p: who, from: 'disc', to: 'h', cs: [v.c] });
    } else if ((v.k === 'extra' || v.k === 'order' || v.k === 'mid') && hand.includes(v.c)) {
      // карта возвращается в колоду (вглубь, не под козырь), чтобы штрафной не оказалась она же
      hand.splice(hand.indexOf(v.c), 1);
      G.deck.splice(1 + Math.floor(rngNext(G) * G.deck.length), 0, v.c);
      ev(G, { k: 'ret', p: who, from: 'h', to: 'deck', cs: [v.c] });
    } else if (v.k === 'bito') {
      const back = v.cs.filter((c) => G.disc.includes(c));
      for (const c of back) G.disc.splice(G.disc.lastIndexOf(c), 1);
      if (back.length) { hand.push(...back); got = true; ev(G, { k: 'ret', p: who, from: 'disc', to: 'h', cs: back }); }
    }
  }
  ev(G, { k: 'acc', p: by, w: who, ok: 1, ks: [...new Set(list.map((v) => v.k))] });
  if (G.table.length) {
    const cs = tableCards(G);
    hand.push(...cs);
    G.table = [];
    ev(G, { k: 'take', p: who, from: 'table', to: 'h', cs, pen: 1 });
    endRound(G, 'take', who);
  } else {
    // карты из бито вернулись на руку — это и есть «забрал стол»; иначе — штрафная
    if (!got) penalty(G, who);
    checkEnd(G);
  }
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
    att: G.att, def: G.def, started: G.started, open: G.open, rid: G.rid, bitos: G.bitos, limit: tableLimit(G),
    phase: G.phase, fool: G.fool, deal: !G.started,
    first: G.started ? null : lowestTrumpHolder(G), dealt: !G.started && drawDone(G),
    ev: G.ev.map(pub), evn: G.evn,
  };
}
