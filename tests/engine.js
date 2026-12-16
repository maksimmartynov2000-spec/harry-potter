// Тесты ядра: правила стола, каждое нарушение и его поимка, откат, очередь добора, роли, конец партии, вид игрока;
// потом партии ботов всех уровней (2–4 игрока, 36 и 52 карты) до конца — карты не теряются и не двоятся.
// Запуск: node tests/engine.js [число партий на набор, по умолчанию 40]
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let NOW = 1e12;
class FakeDate extends Date { static now() { return NOW; } }
function load() {
  const dir = path.join(__dirname, '..', 'src', 'js');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && f < '3').sort();
  const ctx = vm.createContext({ console, crypto: require('crypto').webcrypto, Date: FakeDate, Math });
  vm.runInContext(files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n'), ctx);
  return vm.runInContext('({newGame, act, viewFor, botStep, botDelay, newBotMem, owedNow, drawDone, lowestTrumpHolder, catchable, attackers, makeDeck, beats, tableLimit, nextIn, BOT_LVL, VIO_TEXT, HAND})', ctx);
}
const E = load();

let fails = 0, passed = 0;
function ok(cond, what) { if (cond) passed++; else { fails++; console.log('  ✗ ' + what); } }
function section(t) { console.log(t); }

function cardsOf(G) {
  const all = [].concat(G.deck, G.disc, ...G.players.map((p) => p.hand));
  for (const p of G.table) { all.push(p.a); if (p.d) all.push(p.d); }
  return all;
}
function intact(G) {
  const all = cardsOf(G);
  const s = new Set(all);
  return all.length === G.size && s.size === G.size;
}
// партия с заданной раздачей: руки и колода (верх колоды — конец массива)
function rig(hands, deck, opt) {
  const G = E.newGame({ players: hands.map((_, i) => ({ name: 'И' + i })), size: (opt && opt.size) || 36, seed: 1 });
  const used = new Set([].concat(...hands, deck));
  G.players.forEach((p, i) => { p.hand = hands[i].slice(); });
  G.deck = deck.slice();
  G.trump = deck[0]; G.ts = deck[0][0];
  G.disc = E.makeDeck(G.size).filter((c) => !used.has(c));
  if (opt && opt.started) { G.started = true; G.att = opt.att; G.def = E.nextIn(G, opt.att); G.bitos = opt.bitos || 0; }
  return G;
}
const A = (G, p, a) => E.act(G, p, a);

// ===================== правила =====================
section('Колода и раздача');
{
  const G = E.newGame({ players: [{ name: 'А' }, { name: 'Б' }], size: 36, seed: 42 });
  ok(G.deck.length === 36 && intact(G), '36 карт');
  ok(G.trump === G.deck[0], 'козырь — нижняя карта');
  const G2 = E.newGame({ players: [{ name: 'А' }, { name: 'Б' }, { name: 'В' }], size: 52, seed: 42 });
  ok(G2.deck.length === 52 && intact(G2), '52 карты');
  const G3 = E.newGame({ players: [{ name: 'А' }, { name: 'Б' }], size: 36, seed: 42 });
  ok(JSON.stringify(G.deck) === JSON.stringify(G3.deck), 'по зерну тасуется одинаково');
  for (let k = 0; k < 6; k++) { A(G, 0, { t: 'draw' }); A(G, 1, { t: 'draw' }); }
  ok(G.vio.length === 0 && E.drawDone(G), 'раздача по 6 — без нарушений');
  A(G, 0, { t: 'draw' });
  ok(G.vio.length === 1 && G.vio[0].k === 'extra', 'седьмая карта — «лишняя»');
}

section('Первый ход, бой, бито, смена ролей');
{
  // козырь — Когтевран (r6 внизу колоды)
  const G = rig([['g7', 's9', 'r8', 'h10', 'g12', 's6'], ['g9', 'r7', 'h6', 's11', 'h13', 'g8']], ['r6', 'h7', 'g10', 's7', 'h8', 'g6', 'r9', 'r10']);
  ok(E.lowestTrumpHolder(G) === 1, 'младший козырь у второго');
  A(G, 0, { t: 'play', c: 'g7' });
  ok(G.vio.some((v) => v.k === 'turn' && v.p === 0), 'первый ход не тем — нарушение «не в свою очередь»');
  A(G, 0, { t: 'back', c: 'g7' });
  ok(G.vio.every((v) => v.off), 'забрал карту — нарушение снято');
  ok(!G.table.length && !G.open && !G.started && G.att === null, 'стол пуст, круг не начался, роли как были');
  A(G, 1, { t: 'play', c: 'h6' });
  ok(G.att === 1 && G.def === 0 && !G.vio.some((v) => !v.off), 'ходит младший козырь, отбивается следующий');
  A(G, 0, { t: 'cover', on: 'h6', c: 'h10' });
  ok(G.table[0].d === 'h10' && !G.vio.some((v) => !v.off), 'покрыл старшей той же масти');
  A(G, 1, { t: 'play', c: 'g8' });  // нет восьмёрки на столе — «не того достоинства»
  ok(G.vio.some((v) => v.k === 'rank' && v.p === 1 && !v.off), 'подкинул не то — нарушение');
  A(G, 1, { t: 'back', c: 'g8' });
  A(G, 1, { t: 'bito' });
  ok(G.disc.includes('h6') && G.att === 0 && G.def === 1 && G.bitos === 1, 'бито: ход переходит к отбившемуся');
  ok(JSON.stringify(G.order) === '[1,0]', 'добор: сначала ходивший, отбивавшийся последним');
  ok(intact(G), 'карты целы');
}

section('Козырь бьёт, не-козырь нет; бито с непобитой');
{
  const G = rig([['g7', 's9'], ['r6', 'h9', 'g14']], ['r10', 'h7'], { started: true, att: 0 });
  ok(E.beats('r6', 'g14', 'r') && !E.beats('g14', 'r6', 'r') && !E.beats('h9', 'g7', 'r'), 'beats()');
  A(G, 0, { t: 'play', c: 'g7' });
  A(G, 1, { t: 'cover', on: 'g7', c: 'h9' });
  const v = G.vio.find((x) => x.k === 'beat');
  ok(v && v.p === 1, 'покрыл не той мастью — «карта не бьёт»');
  const before = G.players[1].hand.length;
  const r = A(G, 0, { t: 'acc', c: 'h9' });
  ok(r.caught, 'поймали «Не по правилам!» по карте');
  ok(!G.table.length && G.players[1].hand.length === before + 2, 'пойманный забрал весь стол');
  ok(G.att === 0 && G.def === 1, 'пойманный защитник пропускает ход (как взял)');
  ok(intact(G), 'карты целы');
}
{
  const G = rig([['g7', 's9', 'h11'], ['h8', 's12', 'g14']], ['r10', 'h7', 's8'], { started: true, att: 0 });
  A(G, 0, { t: 'play', c: 'g7' });
  A(G, 1, { t: 'bito' });
  ok(G.vio.some((v) => v.k === 'bito' && v.p === 1), 'непобитое в бито — нарушение');
  ok(E.catchable(G, G.vio.find((v) => v.k === 'bito')), 'можно ловить в перерыве до следующего круга');
  A(G, 0, { t: 'acc', w: 1 });
  ok(G.players[1].hand.includes('g7') && !G.disc.includes('g7'), 'пойманный забирает ушедшее в бито');
  ok(intact(G), 'карты целы');
}

section('Лимиты: 5 в первом отбое, не больше карт у защитника');
{
  const G = rig([['g6', 's6', 'h6', 'r7', 'g7', 's7', 'h7'], ['g8', 'g9', 'g10', 'g11', 'g12', 'g13', 's14']], ['r6', 'h12'], { started: true, att: 0 });
  for (const c of ['g6', 's6', 'h6']) A(G, 0, { t: 'play', c });
  A(G, 1, { t: 'cover', on: 'g6', c: 'g8' });
  A(G, 1, { t: 'cover', on: 's6', c: 's14' });
  A(G, 1, { t: 'cover', on: 'h6', c: 'r6' === 'r6' ? 'g9' : 'g9' }); // g9 не бьёт h6 — нарушение
  A(G, 0, { t: 'play', c: 'g7' });
  A(G, 0, { t: 'play', c: 's7' });
  ok(!G.vio.some((v) => v.k === 'limit'), '5 карт в первом отбое — можно');
  A(G, 0, { t: 'play', c: 'h7' });
  ok(G.vio.some((v) => v.k === 'limit' && v.c === 'h7'), 'шестая в первом отбое — «больше, чем можно»');
  ok(G.vio.some((v) => v.k === 'beat' && v.c === 'g9'), 'и g9 на h6 — «не бьёт»');
}
{
  const G = rig([['g6', 's6', 'h6'], ['g8', 'r9']], ['r6', 'h12'], { started: true, att: 0, bitos: 1 });
  A(G, 0, { t: 'play', c: 'g6' });
  A(G, 0, { t: 'play', c: 's6' });
  ok(!G.vio.some((v) => v.k === 'limit'), 'две непокрытые при двух картах у защитника — можно');
  A(G, 0, { t: 'play', c: 'h6' });
  ok(G.vio.some((v) => v.k === 'limit'), 'третья — больше, чем карт у защитника');
}

section('Подкидывают соседи отбивающегося');
{
  // 4 игрока: 0 ходит на 1; соседи 1 — это 0 и 2; игрок 3 подкидывать не может
  const G = rig([['g6', 's9'], ['g10', 'r9', 'h9'], ['s6', 'h11'], ['h6', 'g12']], ['r6', 'h12', 's12'], { started: true, att: 0 });
  ok(JSON.stringify(E.attackers(G).sort()) === '[0,2]', 'подкидывают 0 и 2');
  A(G, 0, { t: 'play', c: 'g6' });
  A(G, 2, { t: 'play', c: 's6' });
  ok(!G.vio.some((v) => v.p === 2), 'сосед подкинул — честно');
  A(G, 3, { t: 'play', c: 'h6' });
  ok(G.vio.some((v) => v.p === 3 && v.k === 'turn'), 'не сосед — «не в свою очередь»');
}

section('Перевод');
{
  const G = rig([['g6', 's10'], ['s6', 'r9', 'h9'], ['h10', 'g11', 'h12']], ['r6', 'h13'], { started: true, att: 0, bitos: 1 });
  A(G, 0, { t: 'play', c: 'g6' });
  A(G, 1, { t: 'play', c: 's6' });
  ok(G.att === 1 && G.def === 2 && !G.vio.some((v) => v.p === 1), 'перевёл шестёркой — честно, отбивается следующий');
  A(G, 1, { t: 'back', c: 's6' });
  ok(G.att === 0 && G.def === 1, 'забрал карту перевода — роли вернулись');
  A(G, 1, { t: 'play', c: 'r9' });
  ok(G.vio.some((v) => v.k === 'transfer' && v.p === 1), 'перевод не той картой — нарушение');
}
{
  const G = rig([['g6', 's10'], ['s6', 'r9', 'h9'], ['h10']], ['r6', 'h13'], { started: true, att: 0, bitos: 1 });
  A(G, 0, { t: 'play', c: 'g6' });
  A(G, 1, { t: 'play', c: 's6' });
  ok(G.vio.some((v) => v.k === 'transfer'), 'у следующего не хватает карт — перевод не по правилам');
}

section('Добор: лишняя, без очереди, посреди круга, недобор');
{
  const G = rig([['g6'], ['s9', 'r9', 'h9', 's10', 's11', 's12']], ['r6', 'h12', 'g13'], { started: true, att: 0 });
  G.order = [0, 1];
  A(G, 1, { t: 'draw' });
  ok(G.vio.some((v) => v.k === 'extra' && v.p === 1), 'у кого 6 — лишняя');
  const G2 = rig([['g6', 's7'], ['s9', 'r9']], ['r6', 'h12', 'g13'], { started: true, att: 0 });
  G2.order = [0, 1];
  A(G2, 1, { t: 'draw' });
  ok(G2.vio.some((v) => v.k === 'order' && v.p === 1), 'колоды не хватит первому — «без очереди»');
  A(G2, 0, { t: 'acc', w: 1 });
  ok(G2.deck.length === 2 && G2.players[1].hand.length === 3 && G2.deck.length + G2.players[1].hand.length === 5, 'поймали: карта вернулась в колоду и штрафная (стол пуст)');
  ok(intact(G2), 'карты целы');
  const G3 = rig([['g6', 's7'], ['s9', 'r9', 'h9', 's10', 's11', 's12']], ['r6', 'h12', 'g13', 'g7', 'g8', 'g9', 'g10', 'g11'], { started: true, att: 0 });
  A(G3, 0, { t: 'play', c: 'g6' });
  ok(G3.vio.some((v) => v.k === 'under' && v.p === 0), 'пошёл, не добрав — «не добраны карты»');
  A(G3, 1, { t: 'draw' });
  ok(G3.vio.some((v) => v.k === 'mid' && v.p === 1), 'взял из колоды посреди круга — нарушение');
}

section('Сброс в бито, ложное обвинение, окно поимки');
{
  const G = rig([['g6', 's7', 'h7'], ['s9', 'r9', 'h9']], ['r6', 'h12', 'g13', 'g7'], { started: true, att: 0 });
  A(G, 0, { t: 'dump', c: 'h7' });
  ok(G.vio.some((v) => v.k === 'dump'), 'сбросил карту — нарушение');
  const n1 = G.players[1].hand.length;
  A(G, 0, { t: 'acc', w: 1 });
  ok(G.players[0].hand.length === 3 && G.ev.some((e) => e.k === 'acc' && !e.ok), 'ложное обвинение — сам берёт штрафную');
  A(G, 1, { t: 'acc', w: 0 });
  ok(G.players[0].hand.includes('h7') && G.players[0].hand.length === 5, 'поймали сброс: карта вернулась и штрафная');
  ok(G.players[1].hand.length === n1, 'поймавший ничего не берёт');
  ok(intact(G), 'карты целы');
}
{
  const G = rig([['g6', 's7', 'h7', 'h8'], ['s9', 'r9', 'h9', 'g14']], ['r6', 'h12'], { started: true, att: 0, bitos: 1 });
  A(G, 0, { t: 'play', c: 'g6' });
  A(G, 1, { t: 'cover', on: 'g6', c: 's9' });   // не бьёт
  A(G, 0, { t: 'bito' });
  const v = G.vio.find((x) => x.k === 'beat');
  ok(E.catchable(G, v), 'после бито, до нового круга — ещё можно поймать');
  A(G, 1, { t: 'play', c: 'r9' });
  ok(!E.catchable(G, v), 'начался новый круг — поздно');
}

section('Беру, конец партии, ничья, вид игрока');
{
  const G = rig([['g6'], ['s9', 'r9']], ['r6'], { started: true, att: 0 });
  G.deck = []; G.disc.push('r6');
  A(G, 0, { t: 'play', c: 'g6' });
  A(G, 1, { t: 'take' });
  ok(G.phase === 'over' && G.fool === 1, 'карты остались у одного — он дурак');
  const G2 = rig([['g6'], ['g9']], ['r6'], { started: true, att: 0 });
  G2.deck = []; G2.disc.push('r6');
  A(G2, 0, { t: 'play', c: 'g6' });
  A(G2, 1, { t: 'cover', on: 'g6', c: 'g9' });
  A(G2, 0, { t: 'bito' });
  ok(G2.phase === 'over' && G2.fool === null, 'вышли одновременно — ничья');
  const G3 = E.newGame({ players: [{ name: 'А' }, { name: 'Б' }], size: 36, seed: 7 });
  for (let k = 0; k < 6; k++) { A(G3, 0, { t: 'draw' }); A(G3, 1, { t: 'draw' }); }
  const v = E.viewFor(G3, 1);
  ok(v.hand.length === 6 && v.players[0].n === 6 && !JSON.stringify(v).includes(G3.players[0].hand[0] + '"'), 'чужие карты не видны');
  ok(v.ev.filter((e) => e.k === 'draw' && e.p === 0).every((e) => e.cs[0] === null), 'чужой добор — без карт');
}

// ===================== боты =====================
function botGame(n, size, lvls, seed, rnd) {
  const G = E.newGame({ players: Array.from({ length: n }, (_, i) => ({ name: 'Б' + i, bot: lvls[i % lvls.length] })), size, seed });
  const mem = G.players.map(() => E.newBotMem());
  let steps = 0, bad = null;
  NOW = 1e12;
  while (G.phase === 'play' && steps < 6000) {
    let acted = false;
    for (let p = 0; p < n; p++) {
      if (mem[p].next > NOW) continue;
      const a = E.botStep(G, p, mem[p], NOW, rnd);
      if (a) {
        const r = E.act(G, p, a);
        if (!r.ok) { bad = `ход ${JSON.stringify(a)}: ${r.why}`; break; }
        acted = true;
        if (!intact(G)) { bad = 'карты не сошлись после ' + JSON.stringify(a); break; }
      }
      mem[p].next = NOW + E.botDelay(a, G.players[p], rnd);
    }
    if (bad) break;
    NOW += 100;
    steps++;
  }
  return { G, steps, bad };
}

section('Партии ботов');
const N = +process.argv[2] || 40;
let seedRnd = 12345;
const rnd = () => { seedRnd = (seedRnd * 1103515245 + 12345) % 2147483648; return seedRnd / 2147483648; };
const stats = { games: 0, fool: 0, draw: 0, vio: 0, caught: 0, falseAcc: 0, lvlFool: [0, 0, 0, 0, 0, 0], lvlPlays: [0, 0, 0, 0, 0, 0] };
for (const n of [2, 3, 4]) {
  for (const size of [36, 52]) {
    let done = 0;
    for (let g = 0; g < N; g++) {
      const lvls = n === 2 ? [1 + (g % 5), 1 + ((g + 2) % 5)] : [1, 2, 3, 4, 5].slice(g % 2, g % 2 + n);
      const { G, bad } = botGame(n, size, lvls, 1000 + g * 7 + n * 100 + size, rnd);
      if (bad) { ok(false, `${n} игрока, ${size} карт, партия ${g}: ${bad}`); break; }
      if (G.phase !== 'over') { ok(false, `${n} игрока, ${size} карт, партия ${g}: не закончилась (${G.deck.length} в колоде, на руках ${G.players.map((p) => p.hand.length)})`); break; }
      done++;
      stats.games++;
      if (G.fool == null) stats.draw++; else { stats.fool++; stats.lvlFool[G.players[G.fool].bot]++; }
      G.players.forEach((p) => stats.lvlPlays[p.bot]++);
      stats.vio += G.vio.filter((v) => !v.off).length;
      stats.caught += G.vio.filter((v) => v.caught).length;
    }
    ok(done === N, `${n} игрока, ${size} карт: ${done}/${N} партий до конца`);
  }
}
const pct = (l) => stats.lvlPlays[l] ? Math.round(100 * stats.lvlFool[l] / stats.lvlPlays[l]) + '%' : '—';
console.log(`  партий ${stats.games}, ничьих ${stats.draw}; нарушений ${stats.vio}, поймано ${stats.caught}`);
console.log(`  остаётся дураком (доля партий): ${[1, 2, 3, 4, 5].map((l) => l + ' ур. — ' + pct(l)).join(', ')}`);

console.log(fails ? `\nНе прошли: ${fails} (прошли ${passed})` : `\nВсё прошло: ${passed} проверок`);
process.exit(fails ? 1 : 0);
