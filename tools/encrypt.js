// Шифрует колоду для сайта: cards/m/*.jpg и cards/l/*.jpg (их готовит tools/cards.py) → deck/m.bin, deck/l.bin, deck/key.json.
// Ответы на два вопроса — из переменных среды HPD_A1 и HPD_A2 (в репозиторий и в историю команд их не класть).
//   HPD_A1=… HPD_A2=… node tools/encrypt.js            — настоящая колода
//   node tools/encrypt.js --test [папка]                — проверочная колода из нарисованных карт (для tools/check.js),
//                                                         ответы «Пушок» / «Садовая», по умолчанию в .work/testdeck
// Одна и та же соль на обе части; число повторов PBKDF2 — ITER (около 2 секунд на iPhone один раз на устройство).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const ITER = 3000000;
const TEST_A = ['Пушок', 'Садовая'];

const ctx = vm.createContext({ crypto: webcrypto, TextEncoder, TextDecoder, btoa, atob, console });
vm.runInContext(['00-core.js', '03-lock.js'].map((f) => fs.readFileSync(path.join(ROOT, 'src/js', f), 'utf8')).join('\n'), ctx);
const L = vm.runInContext('({ lockKey, lockSeal, lockOpen, packDeck, unpackDeck, b64e, LOCK_CHECK, makeDeck, SUIT, rankWord, RANK_MARK })', ctx);

function testCard(id) {
  const S = { g: ['#7a1218', 'Г'], s: ['#164a2c', 'С'], r: ['#1d2c5c', 'К'], h: ['#8a6408', 'П'] };
  if (id === 'back') return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 580"><rect width="400" height="580" rx="16" fill="#141320"/><rect x="14" y="14" width="372" height="552" rx="10" fill="none" stroke="#d6b35f" stroke-width="6"/><circle cx="200" cy="290" r="90" fill="none" stroke="#d6b35f" stroke-width="8"/></svg>`;
  const [col, letter] = S[id[0]];
  const r = +id.slice(1);
  const mark = L.RANK_MARK[r] || String(r);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 580"><rect width="400" height="580" rx="16" fill="${col}"/><rect x="10" y="10" width="380" height="560" rx="12" fill="none" stroke="#e8cf86" stroke-width="5"/>`
    + `<rect x="26" y="26" width="92" height="132" rx="10" fill="#f3e9cf"/><text x="72" y="96" font-size="64" font-family="serif" font-weight="700" text-anchor="middle" fill="${col}">${mark}</text><text x="72" y="146" font-size="40" font-family="serif" text-anchor="middle" fill="${col}">${letter}</text>`
    + `<text x="200" y="330" font-size="150" font-family="serif" font-weight="700" text-anchor="middle" fill="#f3e9cf" opacity=".9">${mark}</text></svg>`;
}

(async () => {
  const test = process.argv.includes('--test');
  const outArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const out = path.resolve(ROOT, outArg || (test ? '.work/testdeck' : 'deck'));
  const [a1, a2] = test ? TEST_A : [process.env.HPD_A1, process.env.HPD_A2];
  if (!a1 || !a2) { console.log('Нужны ответы: HPD_A1=… HPD_A2=… node tools/encrypt.js'); process.exit(2); }
  const ids = ['back'].concat(L.makeDeck(52));
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iter = test ? 1000 : ITER;
  const raw = await L.lockKey(a1, a2, salt, iter);
  fs.mkdirSync(out, { recursive: true });
  const parts = {};
  for (const size of ['m', 'l']) {
    const files = {};
    for (const id of ids) {
      if (test) files[id + '.svg'] = new TextEncoder().encode(testCard(id));
      else files[id + '.jpg'] = new Uint8Array(fs.readFileSync(path.join(ROOT, 'cards', size, id + '.jpg')));
    }
    const sealed = await L.lockSeal(raw, L.packDeck(files));
    fs.writeFileSync(path.join(out, size + '.bin'), sealed);
    parts[size] = sealed.length;
    // сразу проверяем, что расшифровывается обратно
    const back = L.unpackDeck(await L.lockOpen(raw, sealed));
    if (Object.keys(back).length !== ids.length) throw new Error('колода не сошлась');
  }
  const check = L.b64e(await L.lockSeal(raw, new TextEncoder().encode(L.LOCK_CHECK)));
  fs.writeFileSync(path.join(out, 'key.json'), JSON.stringify({ v: 1, salt: L.b64e(salt), iter, check, ext: test ? 'svg' : 'jpg', m: parts.m, l: parts.l }) + '\n');
  console.log(`${path.relative(ROOT, out)}: m.bin ${(parts.m / 1048576).toFixed(1)} МБ, l.bin ${(parts.l / 1048576).toFixed(1)} МБ${test ? ' (проверочная)' : ''}`);
})().catch((e) => { console.error(e); process.exit(1); });
