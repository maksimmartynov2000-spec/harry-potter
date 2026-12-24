// Общее для браузерных проверок: сайт на локальном сервере. Колода подменяется на учебную
// (.work/testdeck: рисованные карты, ответы «Пушок» / «Садовая»), настоящая колода в проверках не нужна.
// Учебную колоду делает node tools/encrypt.js --test (если её нет — делается сама).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const WORK = path.join(ROOT, '.work');
const TESTDECK = path.join(WORK, 'testdeck');
const TEST_A = ['Пушок', 'Садовая'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.bin': 'application/octet-stream' };

function ensureTestDeck() {
  if (!fs.existsSync(path.join(TESTDECK, 'key.json'))) execFileSync('node', [path.join(ROOT, 'tools', 'encrypt.js'), '--test', TESTDECK], { stdio: 'inherit' });
}

// opt.html, opt.sw — подменить index.html и sw.js (строка или функция); hits — какие адреса спрашивали; opt.deck — папка колоды (по умолчанию учебная)
function serve(opt) {
  opt = opt || {};
  ensureTestDeck();
  const deckDir = opt.deck || TESTDECK;
  const hits = [];
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    hits.push(u);
    let p;
    if (u.startsWith('/deck/')) p = path.join(deckDir, u.slice(6));
    else p = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (u === '/' || u === '/index.html') {
      if (opt.html) { res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' }); res.end(typeof opt.html === 'function' ? opt.html() : opt.html); return; }
    }
    if (u === '/sw.js' && opt.sw) { res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' }); res.end(typeof opt.sw === 'function' ? opt.sw() : opt.sw); return; }
    if (!p.startsWith(ROOT) && !p.startsWith(deckDir)) { res.writeHead(403); res.end(); return; }
    if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    const body = fs.readFileSync(p);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
    res.end(body);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${server.address().port}/`, hits, close: () => server.close() })));
}

// открыть колоду учебными ответами
// (вторая вкладка того же устройства открывается сама — ключ уже сохранён)
// (ждём и конца экрана загрузки: он лежит поверх и принимает касания)
async function unlock(page) {
  await page.waitForSelector('#lkA, #mSolo');
  if (!(await page.$('#mSolo'))) {
    await page.fill('#lkA', TEST_A[0]);
    await page.fill('#lkB', TEST_A[1]);
    await page.click('#lkGo');
    await page.waitForSelector('#mSolo', { timeout: 20000 });
  }
  await magicGone(page);
}
const magicGone = (page) => page.waitForFunction(() => !document.querySelector('.magic'), null, { timeout: 40000 });

module.exports = { ROOT, WORK, serve, unlock, magicGone, TEST_A, ensureTestDeck };
