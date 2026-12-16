// Сила уровней ботов: дуэли «уровень против уровня» (36 карт), доля партий, где уровень остался дураком.
// Запуск: node tools/levels.js [партий на пару, по умолчанию 200]. Около минуты на 200.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let NOW = 1e12;
class FakeDate extends Date { static now() { return NOW; } }
const dir = path.join(__dirname, '..', 'src', 'js');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && f < '3').sort();
const ctx = vm.createContext({ console, crypto: require('crypto').webcrypto, Date: FakeDate, Math });
vm.runInContext(files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n'), ctx);
const E = vm.runInContext('({newGame, act, botStep, botDelay, newBotMem})', ctx);

let s = 777;
const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };

function duel(a, b, seed) {
  const G = E.newGame({ players: [{ name: 'A', bot: a }, { name: 'B', bot: b }], size: 36, seed });
  const mem = G.players.map(() => E.newBotMem());
  NOW = 1e12;
  for (let step = 0; G.phase === 'play' && step < 6000; step++) {
    for (let p = 0; p < 2; p++) {
      if (mem[p].next > NOW) continue;
      const x = E.botStep(G, p, mem[p], NOW, rnd);
      if (x) E.act(G, p, x);
      mem[p].next = NOW + E.botDelay(x, G.players[p], rnd);
    }
    NOW += 100;
  }
  return G.phase === 'over' ? G.fool : -1;
}

const N = +process.argv[2] || 200;
const L = [1, 2, 3, 4, 5];
console.log(`Доля партий, где уровень (строка) остался дураком против уровня (столбец), ${N} партий на пару:`);
console.log('      ' + L.map((b) => ('ур.' + b).padStart(6)).join(''));
for (const a of L) {
  let row = ('ур.' + a).padEnd(6);
  for (const b of L) {
    let fool = 0, n = 0;
    for (let g = 0; g < N; g++) {
      // места меняются каждую партию: первый ход не даёт преимущества одной стороне
      const sw = g % 2;
      const f = duel(sw ? b : a, sw ? a : b, 5000 + g * 13 + a * 1000 + b * 100);
      if (f < 0) continue;
      n++;
      if (f === (sw ? 1 : 0)) fool++;
    }
    row += (Math.round(fool / Math.max(n, 1) * 100) + '%').padStart(6);
  }
  console.log(row);
}
