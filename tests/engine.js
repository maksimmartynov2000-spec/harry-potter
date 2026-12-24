// Тесты ядра: правила стола (ход не по правилам не проходит), откат своей карты, очередь добора, роли, конец партии, вид игрока;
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
  return vm.runInContext('({newGame, act, viewFor, botStep, botDelay, newBotMem, owedNow, drawDone, lowestTrumpHolder, attackers, makeDeck, beats, tableLimit, nextIn, BOT_LVL, HAND, awaited})', ctx);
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
  // колода уже разобрана (козырь остаётся прежним) — добирать некому, можно сразу ходить
  if (opt && opt.empty) { G.disc.push(...G.deck); G.deck = []; }
  return G;
}
const A = (G, p, a) => E.act(G, p, a);

// ===================== правила =====================
const no = (r) => r && r.ok === false;
section('Колода и раздача');
{
  const G = E.newGame({ players: [{ name: 'А' }, { name: 'Б' }], size: 36, seed: 42 });
  ok(G.deck.length === 36 && intact(G), '36 карт');
  ok(G.trump === G.deck[0], 'козырь — нижняя карта');
  const G2 = E.newGame({ players: [{ name: 'А' }, { name: 'Б' }, { name: 'В' }], size: 52, seed: 42 });
  ok(G2.deck.length === 52 && intact(G2), '52 карты');
  const G3 = E.newGame({ players: [{ name: 'А' }, { name: 'Б' }], size: 36, seed: 42 });
  ok(JSON.stringify(G.deck) === JSON.stringify(G3.deck), 'по зерну тасуется одинаково');
  const low0 = G.deck.slice();
  ok(no(A(G, 0, { t: 'play', c: 'g6' })), 'до раздачи ходить нельзя');
  for (let k = 0; k < 6; k++) { ok(A(G, 0, { t: 'draw' }).ok && A(G, 1, { t: 'draw' }).ok, 'раздача: карта ' + (k + 1)); }
  ok(E.drawDone(G) && G.deck.length === 24, 'раздали по 6');
  ok(no(A(G, 0, { t: 'draw' })) && G.players[0].hand.length === 6, 'седьмую взять нельзя');
  ok(low0.length === 36, 'колода была полной');
}
{
  // раздача не по очереди: колоды хватает всем — берут в любом порядке
  const G = E.newGame({ players: [{ name: 'А' }, { name: 'Б' }], size: 36, seed: 3 });
  for (let k = 0; k < 6; k++) A(G, 1, { t: 'draw' });
  for (let k = 0; k < 6; k++) A(G, 0, { t: 'draw' });
  ok(E.drawDone(G), 'каждый набрал сам, в своём темпе');
}

section('Первый ход, бой, бито, смена ролей');
{
  // козырь — Когтевран (r6 внизу колоды)
  const G = rig([['g7', 's9', 'r8', 'h10', 'g12', 's6'], ['g9', 'r7', 'h6', 's11', 'h13', 'g8']], ['r6', 'h7', 'g10', 's7', 'h8', 'g6', 'r9', 'r10']);
  ok(E.lowestTrumpHolder(G) === 1, 'младший козырь у второго');
  const r0 = A(G, 0, { t: 'play', c: 'g7' });
  ok(no(r0) && /младший козырь/.test(r0.why) && !G.table.length, 'первым ходит не тот — нельзя, с причиной');
  ok(A(G, 1, { t: 'play', c: 'h6' }).ok && G.att === 1 && G.def === 0, 'ходит младший козырь, отбивается следующий');
  ok(A(G, 1, { t: 'back', c: 'h6' }).ok && !G.table.length && !G.started && G.att === null, 'забрал свою карту — круг не начался, роли как были');
  A(G, 1, { t: 'play', c: 'h6' });
  ok(no(A(G, 0, { t: 'cover', on: 'h6', c: 'g12' })), 'не той мастью покрыть нельзя');
  ok(no(A(G, 1, { t: 'cover', on: 'h6', c: 'h13' })), 'кроет только отбивающийся');
  ok(A(G, 0, { t: 'cover', on: 'h6', c: 'h10' }).ok && G.table[0].d === 'h10', 'покрыл старшей той же масти');
  ok(no(A(G, 1, { t: 'play', c: 'g8' })) && G.table.length === 1, 'подкинуть не то достоинство нельзя');
  ok(no(A(G, 0, { t: 'take' })), 'всё покрыто — забрать нельзя');
  ok(no(A(G, 0, { t: 'bito' })), 'бито объявляет ходивший, а не отбивающийся (стол не полон)');
  ok(A(G, 1, { t: 'bito' }).ok, 'ходивший объявил бито');
  ok(G.disc.includes('h6') && G.att === 0 && G.def === 1 && G.bitos === 1, 'бито: ход переходит к отбившемуся');
  ok(JSON.stringify(G.order) === '[1,0]', 'добор: сначала ходивший, отбивавшийся последним');
  ok(intact(G), 'карты целы');
}

section('Козырь бьёт, не-козырь нет; непокрытое в бито нельзя; беру');
{
  const G = rig([['g7', 's9'], ['r6', 'h9', 'g14']], ['r10', 'h7'], { empty: true, started: true, att: 0 });
  ok(E.beats('r6', 'g14', 'r') && !E.beats('g14', 'r6', 'r') && !E.beats('h9', 'g7', 'r'), 'beats()');
  A(G, 0, { t: 'play', c: 'g7' });
  ok(no(A(G, 1, { t: 'cover', on: 'g7', c: 'h9' })), 'покрыть не той мастью нельзя');
  ok(no(A(G, 0, { t: 'bito' })), 'непокрытое в бито нельзя');
  ok(no(A(G, 0, { t: 'take' })), 'забирает только отбивающийся');
  ok(A(G, 1, { t: 'say', s: 'take' }).ok && G.players[1].say === 'take', '«Беру»');
  ok(no(A(G, 1, { t: 'cover', on: 'g7', c: 'r6' })), 'после «Беру» крыть нельзя');
  ok(A(G, 0, { t: 'play', c: 's9' }).ok === false, 'подкинуть не то достоинство нельзя и «вдогонку»');
  ok(A(G, 1, { t: 'take' }).ok && G.players[1].hand.length === 4 && G.att === 0 && G.def === 1, 'забрал — ходит снова тот же');
  ok(intact(G), 'карты целы');
}

section('«Забирай»: подкидывающий больше не подкидывает — бот забирает сразу');
{
  const G = rig([['g7', 's7', 'h9'], ['r6', 'h10', 'g14']], ['r10', 'h7'], { empty: true, started: true, att: 0 });
  G.players[1].bot = 3;
  A(G, 0, { t: 'play', c: 'g7' });
  ok(no(A(G, 0, { t: 'say', s: 'done' })), '«Забирай» до «Беру» — нельзя');
  ok(A(G, 1, { t: 'say', s: 'take' }).ok, 'бот: «Беру»');
  ok(no(A(G, 1, { t: 'say', s: 'done' })), '«Забирай» говорит только подкидывающий');
  ok(A(G, 0, { t: 'say', s: 'done' }).ok && G.players[0].say === 'done', '«Забирай»');
  ok(E.viewFor(G, 0).atk.includes(0), 'в виде игрока — кто подкидывает');
  ok(A(G, 0, { t: 'play', c: 's7' }).ok && G.players[0].say === '', 'всё же подкинул — «Забирай» снимается');
  const mem = E.newBotMem();
  mem.sayAt = 1000; G.at = 1000;
  ok(E.botStep(G, 1, mem, 1000 + 1500, () => 0.5) === null, 'бот ждёт: человек ещё может подкинуть');
  ok(A(G, 0, { t: 'say', s: 'done' }).ok, '«Забирай» снова');
  G.at = 1000;   // act() ставит текущее время — возвращаем «часы» проверки
  const mv = E.botStep(G, 1, mem, 1000 + 400, () => 0.5);
  ok(mv && mv.t === 'take', 'после «Забирай» бот забирает сразу');
  ok(A(G, 1, mv).ok && G.players.every((p) => p.say === ''), 'забрал — «Беру» и «Забирай» сброшены');
  ok(intact(G), 'карты целы');
}
{
  const G = rig([['g7', 'h9'], ['r6', 'h10', 'g14']], ['r10', 'h7'], { empty: true, started: true, att: 0 });
  G.players[1].bot = 3;
  A(G, 0, { t: 'play', c: 'g7' });
  A(G, 1, { t: 'say', s: 'take' });
  const mem = E.newBotMem(); mem.sayAt = 1000; G.at = 1000;
  ok(E.botStep(G, 1, mem, 2900, () => 0.5) === null && (E.botStep(G, 1, mem, 3100, () => 0.5) || {}).t === 'take', 'без «Забирай» — забирает через 2 секунды');
}

section('Лимиты: 5 в первом отбое, не больше карт у защитника');
{
  const G = rig([['g6', 's6', 'h6', 'r6', 's7', 'h7'], ['g7', 'g8', 'g9', 'g10', 'g11', 'g12', 's14']], ['r10', 'h12'], { empty: true, started: true, att: 0 });
  for (const c of ['g6', 's6', 'h6', 'r6']) ok(A(G, 0, { t: 'play', c }).ok, 'подкинул ' + c);
  A(G, 1, { t: 'cover', on: 'g6', c: 'g7' });
  ok(A(G, 0, { t: 'play', c: 's7' }).ok, 'подкинул семёрку — она уже на столе');
  ok(no(A(G, 0, { t: 'play', c: 'h7' })) && G.table.length === 5, 'шестая в первом отбое — нельзя');
}
{
  const G = rig([['g6', 's6', 'h6'], ['g8', 'r9']], ['r6', 'h12'], { empty: true, started: true, att: 0, bitos: 1 });
  A(G, 0, { t: 'play', c: 'g6' });
  ok(A(G, 0, { t: 'play', c: 's6' }).ok, 'две непокрытые при двух картах у защитника — можно');
  ok(no(A(G, 0, { t: 'play', c: 'h6' })), 'третья — больше, чем карт у защитника');
  A(G, 1, { t: 'cover', on: 'g6', c: 'g8' });
  A(G, 1, { t: 'cover', on: 's6', c: 'r9' });
  ok(A(G, 1, { t: 'bito' }).ok, 'у защитника кончились карты — бито может сказать и он');
}

section('Подкидывают соседи отбивающегося');
{
  // 4 игрока: 0 ходит на 1; соседи 1 — это 0 и 2; игрок 3 подкидывать не может
  const G = rig([['g6', 's9'], ['g10', 'r9', 'h9'], ['s6', 'h11'], ['h6', 'g12']], ['r6', 'h12', 's12'], { empty: true, started: true, att: 0 });
  ok(JSON.stringify(E.attackers(G).sort()) === '[0,2]', 'подкидывают 0 и 2');
  ok(no(A(G, 2, { t: 'play', c: 's6' })), 'круг начинает тот, чей ход');
  A(G, 0, { t: 'play', c: 'g6' });
  ok(A(G, 2, { t: 'play', c: 's6' }).ok, 'сосед подкинул');
  ok(no(A(G, 3, { t: 'play', c: 'h6' })), 'не сосед — нельзя');
}

section('Перевод');
{
  const G = rig([['g6', 's10'], ['s6', 'r9', 'h9'], ['h10', 'g11', 'h12']], ['r6', 'h13'], { empty: true, started: true, att: 0, bitos: 1 });
  A(G, 0, { t: 'play', c: 'g6' });
  ok(A(G, 1, { t: 'play', c: 's6' }).ok && G.att === 1 && G.def === 2, 'перевёл шестёркой — отбивается следующий');
  A(G, 1, { t: 'back', c: 's6' });
  ok(G.att === 0 && G.def === 1, 'забрал карту перевода — роли вернулись');
  ok(no(A(G, 1, { t: 'play', c: 'r9' })), 'перевод не той картой — нельзя');
}
{
  const G = rig([['g6', 's10'], ['s6', 'r9', 'h9'], ['h10']], ['r6', 'h13'], { empty: true, started: true, att: 0, bitos: 1 });
  A(G, 0, { t: 'play', c: 'g6' });
  ok(no(A(G, 1, { t: 'play', c: 's6' })), 'у следующего не хватает карт — перевести нельзя');
}
{
  const G = rig([['g6', 's10'], ['s6', 'r9', 'h7'], ['h10', 'g11', 'h12']], ['r6', 'h13'], { empty: true, started: true, att: 0, bitos: 1 });
  A(G, 0, { t: 'play', c: 'g6' });
  A(G, 1, { t: 'cover', on: 'g6', c: 'r9' });
  A(G, 0, { t: 'play', c: 's6' });
  ok(no(A(G, 1, { t: 'play', c: 'h7' })), 'уже что-то покрыто — переводить нельзя');
}

section('Добор: после круга, по очереди, когда колоды мало');
{
  const G = rig([['g6'], ['s9', 'r9', 'h9', 's10', 's11', 's12']], ['r6', 'h12', 'g13'], { started: true, att: 0 });
  G.order = [0, 1];
  ok(no(A(G, 1, { t: 'draw' })), 'у кого 6 — больше не берёт');
  ok(no(A(G, 0, { t: 'play', c: 'g6' })), 'пока не добрали — круг не начать');
  for (let k = 0; k < 3; k++) A(G, 0, { t: 'draw' });
  ok(G.players[0].hand.length === 4 && !G.deck.length, 'добрал сколько осталось');
  const G2 = rig([['g6', 's7'], ['s9', 'r9']], ['r6', 'h12', 'g13'], { started: true, att: 0 });
  G2.order = [0, 1];
  ok(no(A(G2, 1, { t: 'draw' })), 'колоды не хватит первому — второй ждёт');
  for (let k = 0; k < 3; k++) A(G2, 0, { t: 'draw' });
  ok(G2.players[0].hand.length === 5 && E.drawDone(G2), 'первый забрал всю колоду — добор окончен');
  const G3 = rig([['g6', 's7'], ['s9', 'r9', 'h9', 's10', 's11', 's12']], ['r6', 'h12', 'g13', 'g7', 'g8', 'g9', 'g10', 'g11'], { started: true, att: 0 });
  for (let k = 0; k < 4; k++) A(G3, 0, { t: 'draw' });
  A(G3, 0, { t: 'play', c: 'g6' });
  ok(no(A(G3, 1, { t: 'draw' })), 'посреди круга из колоды не берут');
  ok(intact(G3), 'карты целы');
}

section('Конец партии, ничья, вид игрока');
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

section('Чей сейчас ход (подсветка места)');
{
  const who = (G, me) => E.awaited(E.viewFor(G, me || 0)).join(',');
  const G = E.newGame({ players: [{ name: 'А' }, { name: 'Б' }, { name: 'В' }], size: 36, seed: 7 });
  ok(who(G) === '0,1,2', 'раздача — ждут всех, кто ещё не набрал шесть');
  for (let k = 0; k < 6; k++) { A(G, 0, { t: 'draw' }); A(G, 2, { t: 'draw' }); }
  ok(who(G) === '1', 'двое набрали — ждут третьего');
  for (let k = 0; k < 6; k++) A(G, 1, { t: 'draw' });
  const lead = E.lowestTrumpHolder(G);
  ok(who(G) === String(lead == null ? '0,1,2' : lead), 'все набрали — ждут младший козырь');
  const R = rig([['g6', 'g7'], ['g9', 's6'], ['s7', 'r7']], ['r6'], { started: true, att: 0 });
  R.deck = []; R.disc.push('r6');
  ok(who(R) === '0', 'стол пуст — ждут того, кто ходит');
  A(R, 0, { t: 'play', c: 'g6' });
  ok(who(R) === '1', 'карта не покрыта — ждут отбивающегося');
  A(R, 1, { t: 'say', s: 'take' });
  ok(who(R) === '1', '«Беру» — стол забирает отбивающийся, ждут его');
  A(R, 1, { t: 'say', s: '' });
  A(R, 1, { t: 'cover', on: 'g6', c: 'g9' });
  ok(who(R) === '0', 'всё покрыто — ждут того, кто ходил');
  // не подсказка: у всех видно одно и то же, а карты в руке ни на что не влияют
  const v = E.viewFor(R, 1);
  ok(who(R, 0) === who(R, 1) && who(R, 1) === who(R, 2) && E.awaited(Object.assign({}, v, { hand: [] })).join() === E.awaited(v).join(), 'подсветка у всех одна и от карт в руке не зависит');
  R.phase = 'over';
  ok(who(R) === '', 'партия закончена — никого');
}

// ===================== боты =====================
// может ли игрок сделать хоть что-нибудь по правилам (пробуем на копии)
function canAct(G, pid) {
  const hand = G.players[pid].hand, tries = [{ t: 'draw' }, { t: 'bito' }, { t: 'take' }, ...hand.map((c) => ({ t: 'play', c })), ...G.table.flatMap((p) => hand.map((c) => ({ t: 'cover', c, on: p.a })))];
  return tries.some((a) => E.act(JSON.parse(JSON.stringify(G)), pid, a).ok);
}
let stats = { wait: 0 };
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
        if (G.phase === 'play' && seed % 5 === 0) {
          const w = E.awaited(E.viewFor(G, 0));
          if (!w.length || !w.every((q) => canAct(G, q))) { bad = `ждут ${w}, а ходить ему нечем`; break; }
          stats.wait++;
        }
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
stats = { wait: 0, games: 0, fool: 0, draw: 0, lvlFool: [0, 0, 0, 0, 0, 0], lvlPlays: [0, 0, 0, 0, 0, 0] };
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
    }
    ok(done === N, `${n} игрока, ${size} карт: ${done}/${N} партий до конца`);
  }
}
const pct = (l) => stats.lvlPlays[l] ? Math.round(100 * stats.lvlFool[l] / stats.lvlPlays[l]) + '%' : '—';
ok(stats.wait > 100, `ждут всегда того, кто может ходить: ${stats.wait} положений`);
console.log(`  партий ${stats.games}, ничьих ${stats.draw}`);
console.log(`  остаётся дураком (доля партий): ${[1, 2, 3, 4, 5].map((l) => l + ' ур. — ' + pct(l)).join(', ')}`);

console.log(fails ? `\nНе прошли: ${fails} (прошли ${passed})` : `\nВсё прошло: ${passed} проверок`);
process.exit(fails ? 1 : 0);
