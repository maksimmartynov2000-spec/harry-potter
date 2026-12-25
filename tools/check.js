// Проверка приложения в браузере (Playwright): колода по вопросам, вид на всех устройствах, партия касаниями и перетаскиванием,
// неправильный ход не проходит, партия целиком, сеть (хозяин и гость, сообщения передаёт сама проверка вместо брокеров),
// Wi‑Fi (настоящий WebRTC между двумя страницами, коды текстом, ключ колоды — по этому соединению), номер версии, старые сохранения
// (tools/saves.json), обновление в фоне, переход с версии 11, без интернета.
// Колода в проверке — учебная (.work/testdeck), настоящая не нужна. Скриншоты — в .work/check/ (посмотреть глазами).
// Запуск: node tools/check.js          — всё (около 10 минут)
//         node tools/check.js quick    — только iPhone 15 и iPad Pro 11, без партии целиком
//         node tools/check.js only=update,old — только эти части (имена — в конце файла); части можно запускать одновременно
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { serve, unlock, magicGone, ROOT, WORK, TEST_A } = require('../tests/site');

const QUICK = process.argv.includes('quick');
const OUT = path.join(WORK, 'check');
fs.mkdirSync(OUT, { recursive: true });
// page=путь — проверить другую сборку страницы (например, прежнюю версию: новые проверки ошибок на ней должны падать)
const PAGE = (process.argv.find((a) => a.startsWith('page=')) || '').slice(5);
const SRC = fs.readFileSync(PAGE ? path.resolve(PAGE) : path.join(ROOT, 'index.html'), 'utf8');
let BUILD = '2026-01-01·aaaaaaaa', VER = '';   // VER пустой — номер версии как в сборке
const SWSRC = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const RX_BUILD = /^(const BUILD = ')([^']*)/m;
let OLD = null;   // { html, sw } — отдавать сайт прежней версии как есть
const sw = () => (OLD ? OLD.sw : SWSRC.replace(RX_BUILD, (_, a) => a + (SWBUILD || BUILD)));
let SWBUILD = '';   // метка в sw.js, если она должна отличаться от метки страницы
const html = () => { if (OLD) return OLD.html; const s = SRC.replace(/(name="app-build" content=")[^"]*/, '$1' + BUILD); return VER ? s.replace(/(name="app-version" content=")[^"]*/, '$1' + VER) : s; };

let fails = 0;
const ok = (cond, what) => { console.log((cond ? '  ✓ ' : '  ✗ ') + what); if (!cond) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let S, browser;

const DEVICES = [
  ['iphone15', 393, 852], ['iphone15-land', 852, 393], ['ipadpro11', 834, 1194], ['ipadpro11-land', 1194, 834],
  ['ipadmini', 744, 1133], ['iphone-se', 375, 667], ['macbook', 1512, 900],
];

// экран загрузки в проверках — 1,5 с вместо 18 (кроме проверки самой загрузки)
// короткая загрузка в проверках; если проверка сама поставила другое число — не трогаем
const fastLoad = (ctx) => ctx.addInitScript(() => { try { if (!localStorage.getItem('hpd:magicms')) localStorage.setItem('hpd:magicms', '1500'); } catch (e) { /* нет хранилища */ } });
async function open(w, h, opt) {
  opt = opt || {};
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: opt.scheme || 'light', deviceScaleFactor: 1, hasTouch: !opt.mouse, serviceWorkers: opt.sw ? 'allow' : 'block' });
  if (!opt.realLoad) await fastLoad(ctx);
  const errs = [];
  // без личного кода игра в облако не ходит; настоящий сервер проверкам недоступен (tools/cloud.js ставит вместо него подставной)
  await ctx.route(/workers\.dev/, (r) => { errs.push('запрос в облако без личного кода'); return r.abort(); });
  if (opt.init) await opt.init(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(String(e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await page.goto(S.url);
  return { ctx, page, errs };
}
async function until(page, fn, arg, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 8000)) {
    try { if (await page.evaluate(fn, arg)) return true; } catch (e) { /* страница перезагружается */ }
    await sleep(120);
  }
  return false;
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.png') });

// раскладка: всё в пределах экрана, подписи соперников не наезжают друг на друга, текст не мельче 12 px
function layoutProblems() {
  const W = innerWidth, H = innerHeight, out = [];
  for (const el of document.querySelectorAll('#cards .cd')) {
    const r = el.getBoundingClientRect();
    if (r.left < -2 || r.right > W + 2 || r.top < -2) out.push('карта за краем ' + el.dataset.k);
    if (el.classList.contains('mine') && r.top > H - 30) out.push('карта руки почти за экраном ' + el.dataset.k);
  }
  const nm = [...document.querySelectorAll('.seat .nm b, .seat .row')].map((e) => e.getBoundingClientRect());
  const seats = [...document.querySelectorAll('.seat')];
  for (let i = 0; i < seats.length; i++) for (let j = i + 1; j < seats.length; j++) {
    const a = seats[i].querySelector('.nm b').getBoundingClientRect(), b = seats[j].querySelector('.nm b').getBoundingClientRect();
    if (a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top && b.bottom > a.top) out.push('имена соперников наезжают');
  }
  void nm;
  for (const el of document.querySelectorAll('body *')) {
    if (!el.offsetParent || !el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < 12) out.push('мелкий текст ' + fs + 'px: ' + el.textContent.trim().slice(0, 20));
  }
  if (document.documentElement.scrollWidth > W + 1) out.push('прокрутка вбок');
  return out;
}
// карты целы: каждая карта партии ровно в одном месте
const intact = () => { const G = App.ctrl.G; const all = [].concat(G.deck, G.disc, ...G.players.map((p) => p.hand)); for (const p of G.table) { all.push(p.a); if (p.d) all.push(p.d); } return all.length === G.size && new Set(all).size === G.size; };

async function newSolo(page, opp, size) {
  await page.evaluate((o) => { SET.opp = o.opp; SET.lvl = 3; SET.size = o.size; SET.name = 'Маша'; saveSettings(); startSolo(); }, { opp, size: size || 36 });
  await until(page, () => App.screen === 'game');
}
// раздать мне шесть карт и дождаться ботов
async function deal(page) {
  for (let i = 0; i < 6; i++) { await page.evaluate(() => doAct({ t: 'draw' })); await sleep(60); }
  await until(page, () => App.ctrl.G.players.every((p) => p.hand.length === 6), null, 8000);
}

// ---------- колода ----------
async function lockTest() {
  console.log('Колода по двум вопросам:');
  const { ctx, page, errs } = await open(393, 852, { scheme: 'dark', realLoad: true });
  await page.waitForSelector('#lkA');
  await shot(page, 'lock-dark');
  ok(await page.evaluate(() => App.screen === 'lock'), 'без ключа — экран с вопросами');
  ok(await page.evaluate(() => !!document.querySelector('.crest .hc-svg') && !document.querySelector('.crest .hc-img') && !localStorage.getItem('hpd:crest')), 'без ключа — герб нарисованный, медальона с рубашки нет');
  await page.fill('#lkA', TEST_A[0]);
  await page.fill('#lkB', 'Ленинская');
  await page.click('#lkGo');
  ok(await until(page, () => /Не подходит/.test(document.querySelector('#lkSt').textContent)), 'неверный ответ — «Не подходит»');
  // ответы в другом виде: регистр, «на», «улица», падеж
  await page.fill('#lkA', '  ' + TEST_A[0].toUpperCase() + ' ');
  await page.fill('#lkB', 'на улице ' + TEST_A[1].replace(/ая$/, 'ой'));
  await page.click('#lkGo');
  ok(await until(page, () => App.screen === 'menu', null, 15000), 'верный ответ (в другом написании) — колода открыта');
  ok(await page.evaluate(() => !!localStorage.getItem('hpd:dk') && !JSON.stringify(localStorage).includes('Пушок')), 'на устройстве — ключ, ответов нет');
  ok(await until(page, () => /^data:image\/jpeg/.test(store.get('crest', '')) && !!document.querySelector('.crest .hc-img')), 'колода открыта — медальон с рубашки сохранён и в гербе меню');
  await page.reload();
  ok(await until(page, () => !!document.querySelector('.magic #mgArc'), null, 3000), 'при запуске — экран загрузки');
  ok(await page.evaluate(() => !!document.querySelector('.mg-crest .hcrest.live .hc-img')), 'на экране загрузки — медальон с бликом');
  ok(await page.evaluate(() => ['html', 'body'].every((t) => getComputedStyle(document.querySelector(t)).backgroundColor === 'rgb(8, 11, 24)')), 'под заставкой страница тоже ночная (внизу на iPhone нет светлой полосы)');
  const tl = Date.now();
  await sleep(1500);
  await shot(page, 'loading');
  ok(await page.evaluate(() => !document.querySelector('.magic.tap') && getComputedStyle(document.querySelector('.mg-tap')).opacity === '0'), 'в начале загрузки подсказки «Коснитесь» нет');
  await page.click('.magic');
  ok(await page.evaluate(() => !!document.querySelector('.magic') && !document.querySelector('.magic.bye')), 'касание до подсказки — заставка не пропускается');
  await page.waitForSelector('.magic.tap', { timeout: 20000 });
  const dTap = Date.now() - tl;
  ok(dTap >= 6500 && dTap < 10000, `«Коснитесь, чтобы начать» — с 7-й секунды (${(dTap / 1000).toFixed(1)} с)`);
  await sleep(1600);
  ok(await page.evaluate(() => +getComputedStyle(document.querySelector('.mg-tap')).opacity > 0.4), 'подсказка проявилась');
  await shot(page, 'loading-tap');
  await magicGone(page);
  const dt = Date.now() - tl;
  ok(dt >= 14000 && dt < 22000, `загрузка без касания — около 15 секунд (${(dt / 1000).toFixed(1)} с)`);
  ok(await until(page, () => App.screen === 'menu', null, 10000), 'после загрузки — меню');
  // ещё раз: касание после подсказки сразу открывает игру
  await page.reload();
  await page.waitForSelector('.magic.tap', { timeout: 20000 });
  const tt = Date.now();
  await page.click('.magic');
  await magicGone(page);
  const dSkip = Date.now() - tt;
  ok(dSkip < 1500 && await page.evaluate(() => App.screen === 'menu'), `касание — сразу меню (${dSkip} мс)`);
  ok(await page.evaluate(() => !document.documentElement.classList.contains('magic-on')), 'заставка погасла — фон страницы снова обычный');
  ok(await page.evaluate(() => DECK.ready && Object.keys(DECK.urls).length === 53), 'все 53 картинки на месте');
  ok(await until(page, () => store.get('crestq', '') === 'l2', null, 10000), 'медальон заменён более чётким (с крупной рубашки)');
  // вся колода из меню
  await page.click('#mDeck');
  ok(await until(page, () => App.screen === 'deck' && document.querySelectorAll('.dk-card').length === 53), 'меню → «Колода»: 52 карты и рубашка');
  await sleep(300);
  await shot(page, 'deck');
  await page.click('.dk-card[data-c="s12"]');
  ok(await until(page, () => document.querySelector('#vwImg') && document.querySelector('#vwImg').dataset.c === 's12'), 'касание карты — она на весь экран');
  ok(await page.evaluate(() => !document.querySelector('.zoomsh .vw-cap, #vwName, #vwN')), 'под картой — без подписи и номера');
  ok(await until(page, () => DECK.big.s12 && document.querySelector('#vwImg').src === DECK.big.s12, null, 8000), 'подгрузилась крупная картинка');
  await page.keyboard.press('ArrowRight');
  ok(await page.evaluate(() => document.querySelector('#vwImg').dataset.c === 's13'), 'стрелка — следующая карта');
  await sleep(450);
  await shot(page, 'deck-view');
  await page.keyboard.press('Escape');
  ok(await until(page, () => !sheetOpen()), 'Esc — закрыть');
  await page.click('[data-back]');
  ok(await until(page, () => App.screen === 'menu'), 'назад — в меню');
  ok(!errs.length, `без ошибок JS ${errs.join('; ')}`);
  await ctx.close();
}

// ---------- вид ----------
async function views() {
  console.log('Вид на устройствах (светлая и тёмная тема):');
  const list = QUICK ? DEVICES.filter((d) => d[0].startsWith('iphone15') || d[0].startsWith('ipadpro11')) : DEVICES;
  // по три экрана одновременно — так втрое быстрее
  const jobs = list.flatMap((d) => ['light', 'dark'].map((scheme) => [...d, scheme]));
  await Promise.all([0, 1, 2].map(async () => {
    while (jobs.length) {
      const [nm, w, h, scheme] = jobs.shift();
      const { ctx, page, errs } = await open(w, h, { scheme });
      await unlock(page);
      if (scheme === 'light' || nm === 'iphone15') {
        await shot(page, `${nm}-${scheme}-menu`);
        ok(!(await page.evaluate(layoutProblems)).length, `${nm} ${scheme}: меню ${(await page.evaluate(layoutProblems)).join(', ')}`);
      }
      if (nm === 'iphone15' || nm === 'ipadpro11') {
        for (const [btn, name] of [['#mDeck', 'deck'], ['#mRules', 'rules'], ['#mSet', 'settings']]) {
          await page.click(btn);
          await sleep(150);
          await shot(page, `${nm}-${scheme}-${name}`);
          ok(!(await page.evaluate(layoutProblems)).length, `${nm} ${scheme}: ${name} ${(await page.evaluate(layoutProblems)).join(', ')}`);
          await page.click('[data-back]');
        }
        await page.click('#mSolo');
        await shot(page, `${nm}-${scheme}-new`);
        await page.click('[data-back]');
      }
      // стол: трое соперников, раздали, круг идёт
      await newSolo(page, 3, 36);
      await deal(page);
      await sleep(2600);
      await page.evaluate(() => { R.banQ = []; document.querySelector('#banner').hidden = true; });
      await shot(page, `${nm}-${scheme}-game`);
      const pr = await page.evaluate(layoutProblems);
      ok(!pr.length, `${nm} ${scheme}: стол ${pr.join(', ')}`);
      // полный стол: шесть пар и двенадцать карт в руке
      if (scheme === 'dark') {
        await page.evaluate(() => {
          const c = App.ctrl; clearInterval(c.loop);
          const G = c.G, all = makeDeck(36).filter((x) => x !== G.trump);
          G.players.forEach((p) => { p.hand = []; });
          G.table = [];
          for (let i = 0; i < 6; i++) G.table.push({ a: all[i * 2], ap: 1, d: i < 4 ? all[i * 2 + 1] : null, dp: i < 4 ? 0 : null });
          G.players[0].hand = all.slice(12, 24);
          G.players[1].hand = all.slice(24, 30); G.players[2].hand = all.slice(30, 33); G.players[3].hand = all.slice(33, 35);
          G.deck = [G.trump]; G.disc = [];
          G.players[3].say = 'take';
          App.update();
        });
        await sleep(500);
        await shot(page, `${nm}-${scheme}-full`);
        const pf = await page.evaluate(layoutProblems);
        ok(!pf.length, `${nm} ${scheme}: полный стол ${pf.join(', ')}`);
      }
      ok(!errs.length, `${nm} ${scheme}: без ошибок JS ${errs.join('; ')}`);
      await ctx.close();
    }
  }));
}

// ---------- касания и перетаскивание ----------
async function center(page, sel) {
  const r = await page.evaluate((s) => { const e = typeof s === 'string' ? document.querySelector(s) : null; if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, sel);
  return r;
}
const cardSel = (k) => `#cards .cd[data-k="${k}"]`;
// видимая часть карты в руке (карты лежат внахлёст): левый верхний край
async function handPt(page, k) {
  return page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.left + b.width * 0.2, y: b.top + b.height * 0.35 }; }, cardSel(k));
}
async function dragTo(page, from, to, steps) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 12, from.y - 12, { steps: 2 });
  await page.mouse.move(to.x, to.y, { steps: steps || 8 });
  await page.mouse.up();
  await sleep(450);
}

// карта на весь экран: целиком в любой ориентации; увеличение кнопками, двумя пальцами, двойным касанием, колёсиком
async function viewer() {
  console.log('Карта на весь экран и увеличение:');
  const sizes = [['ipadpro11-land', 1194, 834], ['ipadpro11', 834, 1194], ['iphone15', 393, 852], ['iphone15-land', 852, 393], ['ipadmini-land', 1133, 744], ['macbook', 1512, 900, true]];
  for (const [nm, w, h, mouse] of sizes) {
    const { ctx, page, errs } = await open(w, h, { scheme: 'dark', mouse });
    await unlock(page);
    await page.evaluate(() => showDeck(showMenu));
    await page.evaluate(() => viewCards(deckList(), deckList().indexOf('r12')));
    await until(page, () => document.querySelector('#vwImg') && document.querySelector('#vwImg').complete && document.querySelector('#vwImg').getBoundingClientRect().height > 50);
    await sleep(300);
    const fitOk = await page.evaluate(() => {
      const r = document.querySelector('#vwImg').getBoundingClientRect(), st = document.querySelector('#vwStage').getBoundingClientRect();
      const inside = r.top >= st.top - 1 && r.bottom <= st.bottom + 1 && r.left >= st.left - 1 && r.right <= st.right + 1 && r.top >= 0 && r.bottom <= innerHeight;
      const big = r.height >= st.height - 2 || r.width >= st.width - 2;
      return inside && big ? '' : `карта ${Math.round(r.top)}…${Math.round(r.bottom)} при месте ${Math.round(st.top)}…${Math.round(st.bottom)}, экран ${innerHeight}`;
    });
    ok(!fitOk, `${nm}: карта видна целиком и занимает всё место ${fitOk}`);
    await shot(page, `viewer-${nm}`);
    const z = () => page.evaluate(() => +document.querySelector('#vwImg').dataset.z);
    const hgt = () => page.evaluate(() => document.querySelector('#vwImg').getBoundingClientRect().height);
    const h0 = await hgt();
    await page.click('#vwIn');
    await sleep(350);
    ok(Math.abs((await z()) - 1.6) < 0.01 && Math.abs((await hgt()) / h0 - 1.6) < 0.05, `${nm}: «+» — крупнее`);
    await page.click('#vwOut');
    await sleep(350);
    ok((await z()) === 1 && Math.abs((await hgt()) - h0) < 1, `${nm}: «−» — обратно целиком`);
    if (nm === 'ipadpro11-land' || nm === 'iphone15') {
      const cdp = await ctx.newCDPSession(page);
      const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
      const c = await center(page, '#vwStage');
      // два пальца разводим: в 3 раза
      await T('touchStart', [{ x: c.x - 50, y: c.y }, { x: c.x + 50, y: c.y }]);
      for (let k = 1; k <= 10; k++) await T('touchMove', [{ x: c.x - 50 - 10 * k, y: c.y }, { x: c.x + 50 + 10 * k, y: c.y }]);
      await T('touchEnd', []);
      await sleep(200);
      ok(Math.abs((await z()) - 3) < 0.15, `${nm}: двумя пальцами — крупнее (${await z()})`);
      await shot(page, `viewer-${nm}-pinch`);
      // одним пальцем двигаем увеличенную карту; листать при этом нельзя
      const card0 = await page.evaluate(() => document.querySelector('#vwImg').dataset.c);
      const l0 = await page.evaluate(() => document.querySelector('#vwImg').getBoundingClientRect().left);
      await T('touchStart', [{ x: c.x, y: c.y }]);
      for (let k = 1; k <= 8; k++) await T('touchMove', [{ x: c.x + 20 * k, y: c.y + 5 * k }]);
      await T('touchEnd', []);
      await sleep(200);
      const l1 = await page.evaluate(() => document.querySelector('#vwImg').getBoundingClientRect().left);
      ok(l1 > l0 + 20 && (await page.evaluate(() => document.querySelector('#vwImg').dataset.c)) === card0, `${nm}: увеличенную карту двигаю пальцем, она не листается`);
      // край карты не уезжает внутрь экрана
      for (let k = 1; k <= 20; k++) { await T(k === 1 ? 'touchStart' : 'touchMove', [{ x: c.x + 40 * k, y: c.y }]); }
      await T('touchEnd', []);
      await sleep(200);
      ok(await page.evaluate(() => document.querySelector('#vwImg').getBoundingClientRect().left <= document.querySelector('#vwStage').getBoundingClientRect().left + 1), `${nm}: карту нельзя утащить за край`);
      // двойное касание: обратно целиком; ещё раз — крупно
      const dbl = async () => { for (let k = 0; k < 2; k++) { await T('touchStart', [{ x: c.x, y: c.y }]); await T('touchEnd', []); await sleep(90); } await sleep(250); };
      await dbl();
      ok((await z()) === 1, `${nm}: двойное касание — снова целиком`);
      ok(sheetOpenNow(await page.evaluate(() => sheetOpen())), `${nm}: двойное касание не закрывает`);
      await dbl();
      ok(Math.abs((await z()) - 2.5) < 0.01, `${nm}: двойное касание — крупно`);
      await page.click('#vwOut'); await page.click('#vwOut');
      await sleep(300);
      // листать свайпом — снова можно
      await T('touchStart', [{ x: c.x + 80, y: c.y }]);
      for (let k = 1; k <= 6; k++) await T('touchMove', [{ x: c.x + 80 - 30 * k, y: c.y }]);
      await T('touchEnd', []);
      await sleep(400);
      ok((await page.evaluate(() => document.querySelector('#vwImg').dataset.c)) !== card0, `${nm}: целую карту — свайп листает`);
    }
    if (nm === 'macbook') {
      await page.evaluate(() => { const st = document.querySelector('#vwStage'), r = st.getBoundingClientRect(); st.dispatchEvent(new WheelEvent('wheel', { deltaY: -60, ctrlKey: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true })); });
      ok((await z()) > 1.5, `${nm}: жест трекпада — крупнее`);
      await page.keyboard.press('0');
      ok((await z()) === 1, `${nm}: клавиша 0 — целиком`);
      await page.keyboard.press('+');
      ok((await z()) > 1.5, `${nm}: клавиша «+» — крупнее`);
    }
    await page.keyboard.press('Escape');
    ok(await until(page, () => !sheetOpen()), `${nm}: Esc — закрыть`);
    ok(!errs.length, `${nm}: без ошибок JS ${errs.join('; ')}`);
    await ctx.close();
  }
}
const sheetOpenNow = (x) => x === true;

async function play() {
  console.log('Партия руками (iPhone 15, мышью и касаниями):');
  const { ctx, page, errs } = await open(393, 852, { mouse: true });
  await unlock(page);
  await newSolo(page, 1, 36);
  // колода: касание — карта в руку
  const deckC = await page.evaluate(() => { const k = [...R.els.keys()].find((x) => /^dk/.test(x)); const r = R.els.get(k).el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(deckC.x, deckC.y);
  await sleep(300);
  ok(await page.evaluate(() => App.ctrl.G.players[0].hand.length === 1), 'касание колоды — карта в руке');
  // перетащить из колоды в руку
  await dragTo(page, deckC, { x: 196, y: 780 });
  ok(await page.evaluate(() => App.ctrl.G.players[0].hand.length === 2), 'колоду — к себе: ещё карта');
  // добрать до шести: каждое касание — ждём, пока карта придёт в руку (касание во время полёта карты может не попасть в колоду)
  for (let k = 0; k < 12; k++) {
    const n = await page.evaluate(() => App.ctrl.G.players[0].hand.length);
    if (n >= 6) break;
    await page.mouse.click(deckC.x, deckC.y);
    await until(page, (m) => App.ctrl.G.players[0].hand.length > m, n, 1500);
  }
  await until(page, () => App.ctrl.G.players.every((p) => p.hand.length === 6), null, 8000);
  ok(await page.evaluate(() => App.ctrl.G.players.every((p) => p.hand.length === 6)), 'раздача: у всех по 6');
  await sleep(900);   // карты долетели до рук — колода под пальцем свободна
  await page.mouse.click(deckC.x, deckC.y);
  await sleep(150);
  ok(await page.evaluate(() => App.ctrl.G.players[0].hand.length === 6) && await page.isVisible('#toast'), 'седьмую карту взять нельзя — причина сверху');
  await shot(page, 'play-dealt');
  // ход: останавливаем бота и ходим первыми сами
  // (бот мог уже сходить младшим козырем — его карта возвращается ему в руку)
  await page.evaluate(() => {
    clearInterval(App.ctrl.loop);
    const G = App.ctrl.G;
    for (const p of G.table) { G.players[p.ap].hand.push(p.a); if (p.d) G.players[p.dp].hand.push(p.d); }
    G.table = []; G.started = true; G.att = 0; G.def = 1; G.open = false;
    App.update();
  });
  await sleep(500);
  const myFirst = await page.evaluate(() => handOrder(R.v)[0]);
  const fc = await handPt(page, myFirst);
  await dragTo(page, fc, { x: 196, y: 430 });
  ok(await page.evaluate((c) => App.ctrl.G.table.length === 1 && App.ctrl.G.table[0].a === c, myFirst), 'карту — на стол: ход');
  ok(await page.evaluate(intact), 'карты целы');
  await shot(page, 'play-move');
  // забрать свою карту обратно: касание карты стола → «Забрать карту»
  const tc = await center(page, cardSel(myFirst));
  await page.mouse.click(tc.x, tc.y);
  await sleep(150);
  ok(await page.isVisible('#pop'), 'касание своей карты на столе — кнопка «Забрать»');
  await shot(page, 'play-pop-back');
  await page.click('#pop button');
  await sleep(400);
  ok(await page.evaluate((c) => !App.ctrl.G.table.length && App.ctrl.G.players[0].hand.includes(c), myFirst), 'карта вернулась в руку');
  // выбрать касанием и коснуться стола
  await page.evaluate(() => { const G = App.ctrl.G; G.started = true; G.att = 0; G.def = 1; App.update(); });
  const c2 = await handPt(page, myFirst);
  await page.mouse.click(c2.x, c2.y);
  await sleep(200);
  ok(await page.evaluate((c) => R.sel === c, myFirst), 'касание карты — выбрана');
  // второе касание выбранной — на весь экран, листается по руке
  const c3 = await handPt(page, myFirst);
  await page.mouse.click(c3.x, c3.y);
  ok(await until(page, () => !!document.querySelector('.zoomsh #vwImg')), 'второе касание — карта на весь экран');
  ok(await page.evaluate((c) => document.querySelector('#vwImg').dataset.c === c && document.querySelector('#vwImg').dataset.n === '6', myFirst), 'на экране — эта карта, листать можно по всей руке');
  await sleep(300);
  await shot(page, 'play-view');
  const n1 = await page.evaluate(() => document.querySelector('#vwImg').dataset.c);
  const st0 = await center(page, '#vwStage');
  await page.mouse.move(st0.x + 80, st0.y); await page.mouse.down(); await page.mouse.move(st0.x - 60, st0.y, { steps: 6 }); await page.mouse.up();
  await sleep(300);
  ok(await page.evaluate((n) => document.querySelector('#vwImg').dataset.c !== n && document.querySelector('#vwImg').dataset.i === '2', n1), 'свайп — следующая карта');
  await page.mouse.click(st0.x, st0.y);
  ok(await until(page, () => !sheetOpen()), 'касание — закрыть');
  ok(await page.evaluate((c) => R.sel === c, myFirst), 'карта по-прежнему выбрана');
  await page.mouse.click(196, 460);
  await sleep(400);
  ok(await page.evaluate(() => App.ctrl.G.table.length === 1), 'потом касание стола — ход');
  // бот отбивается; покрыл — я отправляю стопку в бито, нет — он забирает
  const r1 = await page.evaluate(() => {
    const G = App.ctrl.G, a = G.table[0].a, b = G.players[1].hand.find((x) => beats(x, a, G.ts));
    if (b) { act(G, 1, { t: 'cover', c: b, on: a }); App.update(); return 'cover'; }
    act(G, 1, { t: 'say', s: 'take' }); act(G, 1, { t: 'take' }); App.update(); return 'take';
  });
  await sleep(500);
  if (r1 === 'cover') {
    await dragTo(page, await center(page, cardSel(myFirst)), await center(page, '#zDisc'));
    ok(await page.evaluate((c) => !App.ctrl.G.table.length && App.ctrl.G.disc.includes(c), myFirst), 'стопку со стола — в бито');
  }
  // соперник — просто место за столом: касание ничего не открывает
  await page.mouse.click(...Object.values(await center(page, '.seat')));
  await sleep(150);
  ok(!(await page.isVisible('#pop')), 'касание соперника — без всплывающих кнопок');
  // покрыть: бот ходит на меня; не той картой — не проходит, той — проходит
  const cov = await page.evaluate(() => {
    const G = App.ctrl.G;
    for (const p of [0, 1]) while (owedNow(G)[p] > 0) act(G, p, { t: 'draw' });
    G.att = 1; G.def = 0; G.started = true;
    const h0 = G.players[0].hand;
    for (const a of G.players[1].hand) {
      const b = h0.find((x) => beats(x, a, G.ts)), n = h0.find((x) => !beats(x, a, G.ts));
      if (b && n) { act(G, 1, { t: 'play', c: a }); App.update(); return { a, b, n }; }
    }
    return null;
  });
  ok(!!cov, 'нашёлся ход, чтобы проверить защиту');
  if (cov) {
    await sleep(500);
    await page.evaluate(() => { const t = $('#toast'); if (t) t.hidden = true; });
    await dragTo(page, await handPt(page, cov.n), await center(page, cardSel(cov.a)));
    await sleep(350);
    ok(await page.evaluate((x) => App.ctrl.G.table[0].d === null && App.ctrl.G.players[0].hand.includes(x.n), cov) && await page.isVisible('#toast'), 'покрыть не той картой — не проходит, причина сверху');
    ok(await page.evaluate((x) => { const o = R.els.get(x.n); return !!o && !o.el._drop && !o.el.style.translate; }, cov), 'карта вернулась в руку');
    await shot(page, 'play-refused');
    await dragTo(page, await handPt(page, cov.b), await center(page, cardSel(cov.a)));
    ok(await page.evaluate((x) => App.ctrl.G.table.some((p) => p.a === x.a && p.d === x.b), cov), 'карту — на карту стола: покрыл');
    await shot(page, 'play-cover');
    // бито объявляет ходивший, а не я
    await dragTo(page, await center(page, cardSel(cov.a)), await center(page, '#zDisc'));
    ok(await page.evaluate(() => App.ctrl.G.table.length === 1), 'отбивающийся не может сам отправить стол в бито');
    await page.evaluate(() => { act(App.ctrl.G, 1, { t: 'bito' }); App.update(); });
    ok(await page.evaluate((x) => !App.ctrl.G.table.length && App.ctrl.G.disc.includes(x.a), cov), 'ходивший отправил в бито');
  }
  // долгое касание — крупно
  const zc = await page.evaluate(() => App.ctrl.G.players[0].hand[0]);
  const zp = await handPt(page, zc);
  await page.mouse.move(zp.x, zp.y); await page.mouse.down(); await sleep(650); await page.mouse.up();
  ok(await until(page, () => !!document.querySelector('.zoomsh img')), 'долгое касание — карта крупно');
  await sleep(400);
  await shot(page, 'play-zoom');
  await page.evaluate(() => closeSheet());
  // порядок карт: кнопки сортировки нет, руку раскладывают сами — перетаскиванием вдоль руки
  ok(!(await page.$('#gSort')), 'кнопки сортировки нет');
  const ord0 = await page.evaluate(() => handOrder(R.v));
  const hand0 = await page.evaluate(() => JSON.stringify(App.ctrl.G.players[0].hand));
  const lastSpecX = await page.evaluate((c) => R.els.get(c).spec.x, ord0[ord0.length - 1]);
  const pFrom = await handPt(page, ord0[0]);
  const pTo = await center(page, cardSel(ord0[ord0.length - 1]));
  await page.mouse.move(pFrom.x, pFrom.y); await page.mouse.down();
  await page.mouse.move(pFrom.x + 12, pFrom.y - 4, { steps: 2 });
  await page.mouse.move(pTo.x, pTo.y, { steps: 10 });
  await sleep(380);
  ok(await page.evaluate((a) => R.els.get(a.c).spec.x < a.x, { c: ord0[ord0.length - 1], x: lastSpecX }), 'тащу карту вдоль руки — остальные расступаются');
  await shot(page, 'play-reorder');
  await page.mouse.up();
  await sleep(450);
  const ord1 = ord0.slice(1).concat(ord0[0]);
  ok(await page.evaluate((o) => JSON.stringify(handOrder(R.v)) === JSON.stringify(o), ord1), 'первая карта переставлена в конец руки');
  ok(await page.evaluate((o) => { const xs = o.map((c) => R.els.get(c).el.getBoundingClientRect().left); return xs.every((x, i) => !i || x > xs[i - 1]); }, ord1), 'на экране карты лежат в новом порядке');
  ok(await page.evaluate((h) => JSON.stringify(App.ctrl.G.players[0].hand) === h, hand0) && await page.evaluate(intact), 'перестановка не меняет партию, карты целы');
  // утащили к руке и вернули обратно вверх — без хода, порядок прежний
  const pB = await handPt(page, ord1[1]);
  await page.mouse.move(pB.x, pB.y); await page.mouse.down();
  await page.mouse.move(pB.x + 60, pB.y, { steps: 6 });
  await page.mouse.move(pB.x + 60, 60, { steps: 6 });
  await page.mouse.up();
  await sleep(450);
  ok(await page.evaluate((o) => JSON.stringify(handOrder(R.v)) === JSON.stringify(o), ord1), 'отпустил мимо — порядок прежний');
  // сохранение: перезапуск — партия на месте
  const st = await page.evaluate(() => JSON.stringify(App.ctrl.G.players.map((p) => p.hand)));
  await page.reload();
  await until(page, () => App.screen === 'menu', null, 10000);
  await magicGone(page);
  await page.click('#mCont');
  ok(await until(page, (s) => App.screen === 'game' && JSON.stringify(App.ctrl.G.players.map((p) => p.hand)) === s, st), 'перезапуск — партия на месте');
  ok(await page.evaluate((o) => JSON.stringify(handOrder(R.v)) === JSON.stringify(o), ord1), 'перезапуск — порядок руки тот же');
  ok(!errs.length, `без ошибок JS ${errs.join('; ')}`);
  await ctx.close();
}

// ---------- партия целиком ----------
async function wholeGame() {
  console.log('Партия целиком (вместо меня — бот, iPad боком и iPhone стоя):');
  for (const [w, h, nm, opp, size] of [[1194, 834, 'ipadpro11-land', 3, 52], [393, 852, 'iphone15', 2, 36]]) {
    const { ctx, page, errs } = await open(w, h);
    await unlock(page);
    await newSolo(page, opp, size);
    await page.evaluate(() => { App.ctrl.G.players[0].bot = 4; botDelay = () => 30; });
    let bad = '';
    const t0 = Date.now();
    while (Date.now() - t0 < 150000) {
      const s = await page.evaluate(() => ({ over: App.ctrl.G.phase === 'over' }));
      if (!(await page.evaluate(intact))) { bad = 'карты не сошлись'; break; }
      if (s.over) break;
      await sleep(400);
    }
    await sleep(800);
    const over = await page.evaluate(() => App.ctrl.G.phase === 'over');
    ok(over && !bad, `${nm}: партия доиграна до конца ${bad}`);
    ok(await page.isVisible('#endov'), `${nm}: итог партии на экране`);
    await shot(page, `${nm}-over`);
    const seed0 = await page.evaluate(() => App.ctrl.G.seed);
    await page.click('#eoAgain');
    // новая партия: другое зерно, бито пусто, карты целы (бот может сразу начать раздачу — колоду целиком не ждём)
    ok(await until(page, (sd) => { const G = App.ctrl.G; return G.phase === 'play' && G.seed !== sd && !G.disc.length && G.bitos === 0 && G.deck.length + G.table.reduce((n, t) => n + 1 + (t.d ? 1 : 0), 0) + G.players.reduce((n, p) => n + p.hand.length, 0) === G.size && !document.querySelector('#endov:not([hidden])'); }, seed0), `${nm}: «Ещё партия» — новая колода`);
    ok(!errs.length, `${nm}: без ошибок JS ${errs.join('; ')}`);
    await ctx.close();
  }
}

// ---------- сеть: брокеры подменены — сообщения передаёт сама проверка ----------
async function fakeNet(ctx, pages) {
  await ctx.exposeBinding('__relay', (src, s) => { for (const p of pages) if (p !== src.page && !p.isClosed()) p.evaluate((x) => window.__deliver && window.__deliver(x), s).catch(() => {}); });
}
const installFake = (page) => page.evaluate(() => {
  window.__rooms = [];
  window.__sent = [];
  Net.available = () => true;
  Net.room = (code, role, me, onMsg, onStatus) => {
    const r = { code, online: 1, total: 1, recheck() {}, close() { r.closed = true; },
      send(t, data) { const obj = Object.assign({}, data || {}, { t, from: me, mid: me + '.' + Math.random() }); window.__sent.push(t); if (!r.closed) window.__relay(JSON.stringify({ code, role, obj })); return Promise.resolve(); } };
    window.__rooms.push({ r, code, role, onMsg });
    setTimeout(() => onStatus && onStatus(1, 1), 10);
    return r;
  };
  window.__deliver = (s) => { const { code, role, obj } = JSON.parse(s); for (const x of window.__rooms) if (!x.r.closed && x.code === code && x.role !== role) x.onMsg(JSON.parse(JSON.stringify(obj))); };
});

async function net() {
  console.log('По интернету (хозяин — iPad, гость — iPhone):');
  // два отдельных устройства (своё хранилище у каждого)
  const pages = [];
  const cH = await browser.newContext({ viewport: { width: 834, height: 1194 }, hasTouch: true, serviceWorkers: 'block' });
  const cG = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, serviceWorkers: 'block' });
  await fakeNet(cH, pages); await fakeNet(cG, pages);
  await fastLoad(cH); await fastLoad(cG);
  const H = await cH.newPage(), G = await cG.newPage();
  pages.push(H, G);
  const errs = [];
  for (const p of pages) { p.on('pageerror', (e) => errs.push(String(e.message))); await p.goto(S.url); await unlock(p); await installFake(p); }
  await H.click('#mInet');
  await H.fill('#nName', 'Аня');
  await H.click('#nHost');
  await until(H, () => App.screen === 'lobby');
  const code = await H.evaluate(() => App.ctrl.code);
  await G.click('#mInet');
  await G.fill('#nName', 'Боря');
  await G.fill('#nCode', code);
  await G.click('#nJoin');
  ok(await until(H, () => App.ctrl.members.length === 1), 'хозяин видит гостя');
  await H.click('#lbNb [data-v="1"]');
  await shot(H, 'net-lobby-host');
  ok(await until(G, () => App.ctrl.lobby && App.ctrl.lobby.nb === 1), 'гость видит комнату');
  await shot(G, 'net-lobby-guest');
  await H.click('#lbGo');
  ok(await until(G, () => App.screen === 'game' && R.v.players.length === 3), 'партия началась у гостя (трое за столом)');
  ok(await G.evaluate(() => !JSON.stringify(App.ctrl.v).match(/"hand":\["[gsrh]\d+"/) || App.ctrl.v.hand.length === 0), 'гостю не видны чужие карты');
  ok(await H.evaluate(() => !window.__sent.includes('dk')), 'по интернету ключ колоды не отправлялся');
  // гость тянет карты касанием колоды — у хозяина видно
  for (let i = 0; i < 6; i++) { await G.evaluate(() => doAct({ t: 'draw' })); await sleep(80); }
  ok(await until(H, () => App.ctrl.G.players[1].hand.length === 6), 'действия гостя доходят до хозяина');
  for (let i = 0; i < 6; i++) { await H.evaluate(() => doAct({ t: 'draw' })); await sleep(60); }
  ok(await until(G, () => R.v.hand.length === 6 && R.v.players[0].n === 6), 'гость видит, что хозяин набрал карты');
  await sleep(1800);
  await shot(G, 'net-game-guest');
  ok(!errs.length, `без ошибок JS ${errs.join('; ')}`);
  await cH.close(); await cG.close();
}

async function wifi() {
  console.log('По Wi‑Fi (WebRTC, коды текстом; гость без колоды получает её от хозяина):');
  const A = await open(834, 1194), B = await open(852, 393);
  const H = A.page, G = B.page;
  await unlock(H);
  await H.click('#mWifi');
  await H.fill('#nName', 'Аня');
  await H.click('#nHost');
  await until(H, () => App.screen === 'lobby');
  await H.click('#lbAdd');
  ok(await until(H, () => !!document.querySelector('#wTxt'), null, 15000), 'хозяин: QR-код приглашения готов');
  await shot(H, 'wifi-host-qr');
  await H.click('#wTxt');
  const offer = await H.inputValue('#wCam textarea.codein');
  // гость колоду не открывал: присоединяется прямо с экрана вопросов
  await G.waitForSelector('#lkWifi');
  await G.click('#lkWifi');
  await G.fill('#wjName', 'Боря');
  await G.click('#wjTxt');
  await G.fill('#wjIn', offer);
  await G.click('#wjOk');
  ok(await until(G, () => !!document.querySelector('.qrbox svg'), null, 15000), 'гость: QR-код ответа готов');
  await shot(G, 'wifi-guest-qr');
  const answer = await G.evaluate(() => App.ctrl.T.room.link.text);
  await H.fill('#wIn', answer);
  await H.click('#wOk');
  const linked = await until(H, () => App.ctrl.T.links.some((L) => L.open), null, 20000);
  ok(linked, 'соединились напрямую');
  if (linked) {
    ok(await until(G, () => DECK.ready && !!localStorage.getItem('hpd:dk'), null, 15000), 'гость получил колоду от хозяина');
    ok(await until(H, () => App.ctrl.members.length === 1, null, 10000), 'хозяин видит гостя');
    await H.click('#lbGo');
    ok(await until(G, () => App.screen === 'game', null, 10000), 'партия по Wi‑Fi началась у гостя');
    await sleep(800);
    await shot(G, 'wifi-game-guest');
  }
  ok(!A.errs.length && !B.errs.length, `без ошибок JS ${A.errs.concat(B.errs).join('; ')}`);
  await A.ctx.close(); await B.ctx.close();
}

// ---------- «Забирай»: бот сказал «Беру», я подкидываю ----------
async function takeDone() {
  console.log('«Забирай» (бот берёт, iPhone 15):');
  const { ctx, page, errs } = await open(393, 852, {});
  await unlock(page);
  await newSolo(page, 1, 36);
  await page.evaluate(() => {
    clearInterval(App.ctrl.loop);
    const G = App.ctrl.G;
    G.players[0].hand = G.deck.splice(0, 6); G.players[1].hand = G.deck.splice(0, 6);
    G.table = []; G.started = true; G.att = 0; G.def = 1; G.open = false;
    doAct({ t: 'play', c: G.players[0].hand[0] });
    act(G, 1, { t: 'say', s: 'take' });
    App.update();
  });
  await sleep(400);
  ok(await page.isVisible('#gDone'), 'бот сказал «Беру» — у меня кнопка «Забирай»');
  await shot(page, 'take-done');
  const n0 = await page.evaluate(() => App.ctrl.G.players[1].hand.length);
  await page.evaluate(() => { App.ctrl.loop = botLoop(App.ctrl, () => { App.ctrl.save(); App.update(); }); });
  const t0 = Date.now();
  await page.click('#gDone');
  ok(await until(page, (n) => !App.ctrl.G.table.length && App.ctrl.G.players[1].hand.length === n + 1, n0, 3000), 'нажал «Забирай» — бот забрал');
  const dt = Date.now() - t0;
  ok(dt < 1300, `забрал быстро (${dt} мс)`);
  ok(await page.evaluate(intact) && !(await page.isVisible('#gDone')), 'карты целы, кнопки больше нет');
  ok(!errs.length, `без ошибок JS ${errs.join('; ')}`);
  await ctx.close();
}

// ---------- ошибки версии 12: не должны вернуться ----------
// поставить стол: n карт у меня, пары на столе; боты стоят
const setTable = (page, o) => page.evaluate((o) => {
  clearInterval(App.ctrl.loop);
  const G = App.ctrl.G, all = makeDeck(G.size).filter((x) => x !== G.trump);
  G.players.forEach((p) => { p.hand = []; p.say = ''; p.place = 0; });
  G.table = [];
  for (let i = 0; i < (o.open || 0) + (o.pairs || 0); i++) G.table.push({ a: all.shift(), ap: 1, d: i < (o.pairs || 0) ? all.shift() : null, dp: i < (o.pairs || 0) ? o.def : null });
  G.players[0].hand = all.splice(0, o.n);
  for (let p = 1; p < G.players.length; p++) G.players[p].hand = all.splice(0, Math.min(5, Math.floor(all.length / (G.players.length - p))));
  G.deck = o.dry ? [] : [G.trump]; G.disc = o.dry ? [G.trump, ...all] : all; G.started = true; G.open = false; G.first = null; G.phase = 'play';
  G.att = o.att; G.def = o.def;
  if (o.say) G.players[o.def].say = o.say;
  App.update();
}, o);

async function bugs() {
  console.log('Ошибки, исправленные в версии 13:');
  const part = async (w, h, opt, fn) => {
    const { ctx, page, errs } = await open(w, h, opt);
    await unlock(page);
    try { await fn(page, ctx); } catch (e) { ok(false, String(e.message || e).split('\n')[0]); }
    ok(!errs.length, `без ошибок JS ${errs.join('; ')}`);
    await ctx.close();
  };
  await Promise.all([
    part(393, 852, {}, async (page) => {
      await newSolo(page, 3, 36);
      await page.evaluate(() => gameMenu());
      await page.click('#gmRules');
      const n0 = await page.evaluate(() => App.ctrl.G.evn);
      await sleep(5000);
      ok(await page.evaluate((n) => App.screen === 'rules' && App.ctrl.G.evn > n, n0), 'правила из партии: боты ходят, а правила не закрываются');
      await page.click('[data-back]', { timeout: 2000 });
      ok(await page.evaluate(() => App.screen === 'game' && !!document.querySelector('#tbl') && R.v.evn === App.ctrl.G.evn), 'назад из правил — та же партия, стол свежий');
    }),
    part(393, 852, { mouse: true }, async (page) => {
      await newSolo(page, 2, 36);
      for (const [o, id, say] of [[{ n: 6, open: 1, att: 1, def: 0 }, '#gTake', 'take'], [{ n: 6, open: 1, att: 0, def: 1, say: 'take' }, '#gDone', 'done']]) {
        await setTable(page, o);
        await sleep(500);
        const c = await center(page, id);
        await page.mouse.move(c.x, c.y); await page.mouse.down();
        // пока палец на кнопке, соперник взял карту — стол перерисовался
        await page.evaluate(() => { const G = App.ctrl.G; G.players[2].hand.push(G.disc.pop()); App.update(); });
        await page.mouse.up();
        ok(await page.evaluate((s) => App.ctrl.G.players[0].say === s, say), `${id}: стол перерисовался под пальцем — нажатие не потерялось`);
      }
    }),
    ...[[393, 852], [852, 393], [375, 667], [834, 1194]].map(([w, h]) => part(w, h, {}, async (page) => {
      await newSolo(page, 2, 36);
      const bad = [];
      for (const [o, id] of [[{ n: 6, open: 6, att: 1, def: 0 }, '#gTake'], [{ n: 6, open: 6, att: 0, def: 1, say: 'take' }, '#gDone']]) {
        await setTable(page, o);
        await sleep(500);
        const p = await page.evaluate((s) => {
          const b = document.querySelector(s).getBoundingClientRect(), out = [];
          if (b.height < 44 || b.width < 44) out.push(`${s} ${Math.round(b.width)}×${Math.round(b.height)}`);
          if (b.right > innerWidth || b.bottom > innerHeight) out.push(s + ' за краем');
          const hit = (e) => { const r = e.getBoundingClientRect(); return r.right > b.left + 1 && r.left < b.right - 1 && r.bottom > b.top + 1 && r.top < b.bottom - 1; };
          for (const e of document.querySelectorAll('.cd, #zDisc')) if (hit(e)) out.push(s + ' лежит на ' + (e.dataset.k || 'бито'));
          return out;
        }, id);
        bad.push(...p);
      }
      ok(!bad.length, `${w}×${h}: «Беру» и «Забирай» не меньше 44 px и никого не закрывают ${bad.join(', ')}`);
    })),
    part(852, 393, {}, async (page) => {
      await page.evaluate(() => { SET.name = 'Аня'; netMenu('mqtt'); });
      await installFakeSolo(page);
      await page.click('#nHost');
      await page.evaluate(() => window.scrollTo(0, 200));
      const y = await page.evaluate(() => { window.__b = document.querySelector('#lbGo'); return window.scrollY; });
      await sleep(8800);
      ok(y > 50 && await page.evaluate((v) => window.scrollY === v && window.__b === document.querySelector('#lbGo'), y), 'лобби хозяина: 9 с ничего не дёргается, прокрутка на месте');
      await page.evaluate(() => { const c = App.ctrl; c.members.push({ dev: 'x', name: 'Боря', pid: null, last: Date.now() }); showLobbyHost(); });
      ok(await page.evaluate((v) => window.scrollY === v && /Боря/.test(document.querySelector('.plist').textContent), y), 'пришёл гость — он в списке, прокрутка на месте');
    }),
    part(393, 852, {}, async (page) => {
      const offer = await page.evaluate(async () => { SET.name = 'Боря'; window.__L = await P2P.offer(Net.newCode()); return window.__L.text; });
      await page.evaluate(() => { wifiGuestJoin(null); });
      await page.click('#wjTxt');
      await page.fill('#wjIn', offer);
      await page.click('#wjOk');
      const shown = await until(page, () => !!document.querySelector('.qrbox svg'), null, 12000);
      await sleep(5000);
      ok(shown && await page.evaluate(() => !!document.querySelector('.qrbox svg')), 'гость по Wi‑Fi: QR-код ответа не исчезает, пока его сканируют');
    }),
    part(393, 852, {}, async (page) => {
      await newSolo(page, 1, 36);
      const jump = await page.evaluate(() => {
        clearInterval(App.ctrl.loop);
        const pos = () => { const o = {}; for (const e of document.querySelectorAll('.cd.mine')) { const r = e.getBoundingClientRect(); o[e.dataset.k] = [r.left + r.width / 2, r.top + r.height / 2]; } return o; };
        let worst = 0;
        for (let i = 0; i < 6; i++) {
          const a = pos();
          doAct({ t: 'draw' });
          const b = pos();
          for (const k in a) worst = Math.max(worst, Math.hypot(a[k][0] - b[k][0], a[k][1] - b[k][1]));
          document.getAnimations().forEach((x) => { x.pause(); x.currentTime = 60; });
        }
        return worst;
      });
      ok(jump < 12, `быстрая раздача: карты в полёте не прыгают (${Math.round(jump)} px)`);
      await page.evaluate(() => document.getAnimations().forEach((x) => x.finish()));
      await sleep(100);
      await setTable(page, { n: 6, pairs: 3, att: 1, def: 0 });
      await sleep(600);
      const shade = await page.evaluate(() => {
        const cs = App.ctrl.G.table.map((p) => p.a);
        act(App.ctrl.G, 1, { t: 'bito' }); App.update();
        document.getAnimations().forEach((x) => { x.pause(); const t = x.effect.getComputedTiming(); x.currentTime = t.delay + t.duration * 0.22; });
        let worst = 0;
        for (const c of cs) {
          const el = [...document.querySelectorAll('.cd')].find((e) => e.dataset.k === c);
          if (!el) continue;
          const face = Math.min(...[...el.querySelectorAll('img')].map((i) => i.getBoundingClientRect().width));
          for (const e of [el, ...el.querySelectorAll('*')]) if (getComputedStyle(e).boxShadow !== 'none') worst = Math.max(worst, e.getBoundingClientRect().width - face);
        }
        return worst;
      });
      ok(shade < 10, `стол уходит в бито: тень не отстаёт от карты (${Math.round(shade)} px)`);
    }),
    part(1512, 900, { mouse: true }, async (page) => {
      await newSolo(page, 1, 36);
      await page.evaluate(() => { clearInterval(App.ctrl.loop); gameMenu(); });
      await page.keyboard.press('Escape');
      ok(await page.evaluate(() => !sheetOpen()), 'Esc закрывает меню партии');
      await page.evaluate(() => { showMenu(); showMenu(); });
      await page.click('#mSolo', { timeout: 2000 });
      await page.keyboard.press('Escape');
      ok(await page.evaluate(() => !sheetOpen() && App.screen === 'menu'), 'Esc закрывает вопрос «Новая партия?» — это «Отмена»');
    }),
  ]);
  // низ руки
  await Promise.all(DEVICES.map(([nm, w, h]) => part(w, h, {}, async (page) => {
    await newSolo(page, 1, 52);
    const out = [];
    for (const n of [1, 6, 9, 12, 18, 24, 30]) {
      await setTable(page, { n, att: 1, def: 0 });
      await sleep(550);
      const low = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.cd.mine')].map((e) => e.getBoundingClientRect().bottom)) - innerHeight);
      if (low > 0.5) out.push(`${n} карт: +${Math.round(low)} px`);
    }
    ok(!out.length, `${nm}: рука целиком на экране ${out.join(', ')}`);
  })));
}
// ---------- рука в два ряда, телефон боком, подписи, переходы ----------
async function hand() {
  console.log('Большая рука, телефон боком, подписи и переходы:');
  const rowsOf = (page) => page.evaluate(() => {
    const o = handOrder(R.v), rows = [];
    let prev = null;
    for (const c of o) { const s = R.els.get(c).spec; if (!prev || s.x < prev.x) rows.push([]); rows[rows.length - 1].push(s); prev = s; }
    return { n: rows.map((r) => r.length), step: Math.min(...rows.map((r) => (r.length > 1 ? r[1].x - r[0].x : 99))), in: o.every((c) => { const b = R.els.get(c).el.getBoundingClientRect(); return b.left >= -1 && b.right <= innerWidth + 1; }) };
  });
  await Promise.all([
    ...[['iphone15', 393, 852, 10, 30], ['iphone-se', 375, 667, 10, 30], ['iphone15-land', 852, 393, 99, 28], ['ipadmini', 744, 1133, 99, 28], ['ipadpro11', 834, 1194, 99, 28], ['macbook', 1512, 900, 99, 28]].map(async ([nm, w, h, from, min]) => {
      const { ctx, page, errs } = await open(w, h);
      await unlock(page);
      await newSolo(page, 1, 52);
      const bad = [];
      for (const n of [6, 9, 10, 14, 18]) {
        await setTable(page, { n, open: 1, pairs: 2, att: 1, def: 0 });
        await sleep(500);
        const r = await rowsOf(page);
        if (r.n.length !== (n >= from ? 2 : 1) || r.step < min || !r.in) bad.push(`${n}: ${JSON.stringify(r)}`);
      }
      ok(!bad.length, `${nm}: 6–18 карт — ${from < 99 ? 'с десяти карт два ряда' : 'один ряд'}, от каждой видно не меньше ${min} px ${bad.join(' ')}`);
      await shot(page, `hand18-${nm}`);
      const pr = await page.evaluate(layoutProblems);
      ok(!pr.length && !errs.length, `${nm}: 18 карт — раскладка ${pr.concat(errs).join(', ')}`);
      await ctx.close();
    }),
    // два ряда: выбрать, переставить между рядами, долгое касание, свайп, ход из верхнего ряда
    (async () => {
      const { ctx, page, errs } = await open(393, 852, { mouse: true });
      await unlock(page);
      await newSolo(page, 1, 52);
      await setTable(page, { n: 16, att: 0, def: 1, dry: 1 });
      await sleep(600);
      const o0 = await page.evaluate(() => handOrder(R.v));
      const pt = (c) => page.evaluate((k) => { const s = R.els.get(k).spec; return { x: s.x + 14, y: s.y + 26 }; }, c);
      const tapAt = async (c) => { const p = await pt(c); await page.mouse.click(p.x, p.y); await sleep(250); };
      await tapAt(o0[2]);
      ok(await page.evaluate((c) => R.sel === c, o0[2]), 'касание карты верхнего ряда — выбрана она');
      await tapAt(o0[11]);
      ok(await page.evaluate((c) => R.sel === c, o0[11]), 'касание карты нижнего ряда — выбрана она');
      const move = async (c, to) => { const a = await pt(c); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 10, a.y + 4, { steps: 2 }); await page.mouse.move(to.x, to.y, { steps: 8 }); await sleep(80); await page.mouse.up(); await sleep(450); };
      const mid = (c) => page.evaluate((k) => { const s = R.els.get(k).spec; return { x: s.x + s.w / 2, y: s.y + 26 }; }, c);
      const low = await mid(o0[12]);
      await move(o0[1], { x: low.x, y: low.y + 50 });
      const o1 = o0.filter((c) => c !== o0[1]); o1.splice(12, 0, o0[1]);
      ok(await page.evaluate((o) => JSON.stringify(handOrder(R.v)) === JSON.stringify(o), o1), 'карту из верхнего ряда перетащил в нижний — встала туда');
      const top = await mid(o1[3]);
      await move(o1[14], top);
      const o2 = o1.filter((c) => c !== o1[14]); o2.splice(3, 0, o1[14]);
      ok(await page.evaluate((o) => JSON.stringify(handOrder(R.v)) === JSON.stringify(o), o2), 'карту из нижнего ряда — в верхний');
      const lp = await pt(o2[4]);
      await page.mouse.move(lp.x, lp.y); await page.mouse.down(); await sleep(620); await page.mouse.up();
      ok(await until(page, (c) => document.querySelector('#vwImg') && document.querySelector('#vwImg').dataset.c === c && document.querySelector('#vwImg').dataset.n === '16', o2[4]), 'долгое касание — эта карта на весь экран');
      const st = await center(page, '#vwStage');
      await page.mouse.move(st.x + 80, st.y); await page.mouse.down(); await page.mouse.move(st.x - 60, st.y, { steps: 6 }); await page.mouse.up(); await sleep(300);
      ok(await page.evaluate((c) => document.querySelector('#vwImg').dataset.c === c, o2[5]), 'свайп — следующая по порядку руки');
      await page.evaluate(() => closeSheet());
      await move(o2[0], { x: 196, y: 380 });
      ok(await page.evaluate((c) => App.ctrl.G.table[0] && App.ctrl.G.table[0].a === c && App.ctrl.G.players[0].hand.length === 15, o2[0]) && await page.evaluate(intact), 'карту из верхнего ряда — на стол: ход, карты целы');
      ok(!errs.length, `без ошибок JS ${errs.join('; ')}`);
      await ctx.close();
    })(),
    // меню на телефоне: всё без прокрутки
    ...[[852, 393], [667, 375], [375, 667], [393, 852]].map(async ([w, h]) => {
      const { ctx, page, errs } = await open(w, h, { scheme: 'dark' });
      await unlock(page);
      await newSolo(page, 1, 36);
      const cut = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => { const r = e.getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth || r.height < 44; }).map((e) => e.textContent.trim().slice(0, 24) || e.id), sel);
      // окно выехало до конца
      const settled = () => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => !(a instanceof CSSAnimation)).map((a) => a.finished.catch(() => 0))));
      await page.evaluate(() => { clearInterval(App.ctrl.loop); App.ctrl.playersSheet = () => {}; gameMenu(); });
      await settled();
      const a = await cut('.sheet button, .sheet input');
      await shot(page, `gmenu-${w}x${h}`);
      ok(!a.length, `${w}×${h}: меню партии — всё на экране ${a.join(', ')}`);
      await page.evaluate(() => { closeSheet(); store.set('net', { role: 'host', mode: 'mqtt', code: 'ABCDE', members: [] }); showMenu(); });
      await settled();
      const b = await cut('.menu button');
      await shot(page, `menu-${w}x${h}`);
      ok(!b.length, `${w}×${h}: главное меню с начатыми партиями — всё на экране ${b.join(', ')}`);
      ok(!errs.length, `без ошибок JS ${errs.join('; ')}`);
      await ctx.close();
    }),
    // подписи растут с экраном; переходы не мешают касаниям; «Уменьшение движения»
    ...[['iphone15', 393, 852, 14, 14], ['ipadpro11', 834, 1194, 18, 20], ['macbook', 1512, 900, 18, 20]].map(async ([nm, w, h, lo, hi]) => {
      const { ctx, page } = await open(w, h);
      await unlock(page);
      await newSolo(page, 3, 36);
      const fs_ = await page.evaluate(() => [parseFloat(getComputedStyle(document.querySelector('.seat .nm')).fontSize), parseFloat(getComputedStyle(document.querySelector('.mebar .nm')).fontSize)]);
      ok(fs_.every((x) => x >= lo && x <= hi), `${nm}: имена ${fs_.join(' и ')} px`);
      await ctx.close();
    }),
    (async () => {
      const { ctx, page } = await open(393, 852);
      await unlock(page);
      const r = await page.evaluate(() => {
        const run = () => document.getAnimations().filter((a) => a.effect && a.effect.target && a.effect.target.closest('#app > *, #sheet') && !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)).map((a) => a.effect.getComputedTiming().endTime);
        $('#mSet').click();
        const a = run();
        $('[data-back]').click();          // сразу, не дожидаясь проявления
        const quick = App.screen === 'menu';
        showMenu(); showMenu();
        return { a, quick };
      });
      ok(r.a.length === 1 && r.a[0] <= 250 && r.quick, `переход между экранами — ${r.a[0]} мс, касания не ждут`);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await sleep(300);
      ok(await page.evaluate(() => { showSettings(showMenu); gameMenu(); return document.getAnimations().filter((a) => a.playState === 'running' && !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)).length === 0; }), '«Уменьшение движения» — экраны и окна сразу, без проявления');
      await ctx.close();
    })(),
  ]);
}
// контраст надписей с тем, что под ними на самом деле: снимок без текста, худшие точки фона
async function contrasts(page, sels) {
  const els = await page.evaluate((sels) => {
    const l = sels.map((s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return { c: getComputedStyle(e).color, x: r.left, y: r.top, w: r.width, h: r.height }; });
    const st = document.createElement('style'); st.id = 'noText'; st.textContent = `${sels.join(',')} { color: transparent !important; text-shadow: none !important; }`; document.head.append(st);
    return l;
  }, sels);
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(async ([els, png]) => {
    document.querySelector('#noText').remove();
    const im = new Image(); im.src = 'data:image/png;base64,' + png; await im.decode();
    const cv = document.createElement('canvas'), k = im.width / innerWidth; cv.width = im.width; cv.height = im.height;
    const x = cv.getContext('2d'); x.drawImage(im, 0, 0);
    const L = (r, g, b) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    // цвет текста бывает и в виде color(srgb …) — переводим через холст
    const rgb = (c) => { const q = document.createElement('canvas').getContext('2d'); q.fillStyle = c; q.fillRect(0, 0, 1, 1); return [...q.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    return els.map((e) => {
      const t = L(...rgb(e.c)), d = x.getImageData(e.x * k, e.y * k, e.w * k, e.h * k).data, all = [];
      for (let i = 0; i < d.length; i += 4) { const b = L(d[i], d[i + 1], d[i + 2]); all.push((Math.max(t, b) + 0.05) / (Math.min(t, b) + 0.05)); }
      all.sort((a, b) => a - b);
      return +all[Math.floor(all.length * 0.001)].toFixed(2);
    });
  }, [els, png]);
}
// ---------- вид и звук: полёт карт, конец партии, главное меню, звуки ----------
async function look() {
  console.log('Полёт карт, конец партии, меню и звуки:');
  // стол уходит в бито / мне / сопернику — что запустилось на картах
  const fly = (page, k, to) => page.evaluate(([k, to]) => {
    const G = App.ctrl.G, cs = G.table.flatMap((p) => [p.a, p.d]).filter(Boolean);
    if (k === 'bito') G.disc.push(...cs); else G.players[to].hand.push(...cs);
    G.table = [];
    const was = new Set(document.getAnimations());
    ev(G, { k, p: to, from: 'table', to: k === 'bito' ? 'disc' : 'h', cs });
    App.update();
    const an = document.getAnimations().filter((a) => !was.has(a) && a.effect.target.closest('#cards')), tm = an.map((a) => a.effect.getComputedTiming());
    return { n: cs.length, end: Math.max(...tm.map((t) => t.endTime)), waves: new Set(an.map((a) => a.effect.getKeyframes()).filter((f) => f[0].transform && f[0].transform === f[1].transform).map((f) => f[1].offset.toFixed(3))).size, delay: Math.max(...tm.map((t) => t.delay)), d3: an.some((a) => JSON.stringify(a.effect.getKeyframes()).includes('perspective')), lift: an.some((a) => a.effect.getKeyframes().some((x) => x.scale && x.scale !== '1')), per: an.filter((a) => cs.includes(a.effect.target.closest('.cd').dataset.k)).length / cs.length, ends: new Set(tm.map((t) => Math.round(t.endTime))).size, gpu: getComputedStyle(document.querySelector('#cards .cd img')).willChange === 'transform' };
  }, [k, to]);
  // всё долетело, улетевшие карты убраны (на загруженной машине — чуть позже, поэтому ждём, а длительность меряет fly)
  const rest = (page) => until(page, () => document.querySelectorAll('#cards .cd').length === R.els.size && !document.getAnimations().some((a) => a.effect.target.closest('#cards')), null, 4000);
  const over = (page, fool) => page.evaluate((f) => {
    const G = App.ctrl.G;
    G.phase = 'play'; App.update();
    G.phase = 'over'; G.fool = f; G.table = []; G.deck = []; G.players.forEach((p, i) => { p.place = i === f ? 0 : 1; if (i !== f) p.hand = []; });
    ev(G, { k: 'over', p: 0 });
    App.update();
  }, fool);
  const endState = (page) => page.evaluate(() => {
    const e = document.querySelector('#endov'), b = e.querySelector('.endbox').getBoundingClientRect(), btn = [...e.querySelectorAll('button')].map((x) => x.getBoundingClientRect());
    return { crest: !!e.querySelector('.hcrest'), sparks: e.querySelectorAll('.eo-sp i').length, run: document.getAnimations().filter((a) => a.effect.target.closest('#endov')).length, fits: b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth && btn.every((r) => r.height >= 44 && r.bottom <= innerHeight), end: Math.max(0, ...document.getAnimations().filter((a) => a.effect.target.closest('#endov')).map((a) => a.effect.getComputedTiming().endTime)) };
  });
  await Promise.all([
    (async () => {
      const { ctx, page, errs } = await open(393, 852);
      await unlock(page);
      await newSolo(page, 2, 36);
      for (const [k, to, nm] of [['bito', 1, 'в бито'], ['take', 0, 'мне'], ['take', 2, 'сопернику']]) {
        await setTable(page, { n: 6, pairs: 6, att: 1, def: to === 1 ? 2 : to });
        await sleep(700);
        const r = await fly(page, k, to);
        ok(r.n === 12 && r.end <= 600 && r.waves >= 6 && r.lift && (r.d3 || k === 'take' && !to) && r.per <= (k === 'take' && !to ? 1 : 2), `двенадцать карт ${nm}: волной, весь перелёт ${Math.round(r.end)} мс`);
        // плавность на медленном процессоре: без delay, все финишируют разом, у сторон карты свой слой (иначе стили считаются в каждом кадре)
        ok(!r.delay && r.ends <= 2 && r.gpu, `${nm}: полёт считает видеоускоритель`);
        ok(await rest(page) && await page.evaluate(intact), `${nm}: долетели, лишних карт на столе нет`);
      }
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await setTable(page, { n: 6, pairs: 6, att: 1, def: 2 });
      await sleep(400);
      const r = await fly(page, 'bito', 1);
      ok(r.end <= 200 && !r.waves && !r.d3 && !r.lift, `«Уменьшение движения»: перелёт ${Math.round(r.end)} мс, без волны, подъёма и объёма`);
      await over(page, 1);
      const e = await endState(page);
      ok(e.crest && !e.sparks && !e.run, `«Уменьшение движения»: конец партии сразу, без искр ${JSON.stringify(e)}`);
      ok(!errs.length, `без ошибок JS ${errs.join('; ')}`);
      await ctx.close();
    })(),
    ...[['iphone-se', 375, 667], ['iphone-se-land', 667, 375], ['macbook', 1512, 900]].map(async ([nm, w, h]) => {
      const { ctx, page, errs } = await open(w, h);
      await unlock(page);
      await newSolo(page, 2, 36);
      await setTable(page, { n: 6, att: 0, def: 1 });
      const res = [];
      for (const [k, f] of [['победа', 1], ['дурак', 0], ['ничья', null]]) {
        await over(page, f);
        const e = await endState(page);
        if (!(e.crest && (f === 1 ? e.sparks > 10 : !e.sparks) && e.end <= 2500 && e.run > 0)) res.push(k + ' ' + JSON.stringify(e));
        await sleep(420);
        if (!(await endState(page)).fits) res.push(k + ': не помещается');
        await shot(page, `end-${nm}-${f == null ? 'draw' : f ? 'win' : 'lose'}`);
      }
      ok(!res.length, `${nm}: победа — искры, дурак и ничья — спокойно; всё на экране ${res.join('; ')}`);
      // пересдача: перерисовка не трогает кнопку, нажать можно сразу
      await over(page, 1);
      ok(await page.evaluate(() => { const b = document.querySelector('#eoAgain'); App.update(); App.update(); const same = b === document.querySelector('#eoAgain'), id = App.ctrl.G.trump, g = App.ctrl.G; const r = b.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (hit !== b) return false; b.click(); return same && !!id && App.ctrl.G !== g && App.ctrl.G.phase === 'play' && document.querySelector('#endov').hidden; }), `${nm}: «Ещё партия» работает сразу, не дожидаясь искр`);
      ok(!errs.length, `без ошибок JS ${errs.join('; ')}`);
      await ctx.close();
    }),
    // главное меню: по центру, читается в обеих темах
    ...[[393, 852], [1512, 900]].flatMap(([w, h]) => ['light', 'dark'].map(async (scheme) => {
      const { ctx, page } = await open(w, h, { scheme });
      await unlock(page);
      await sleep(300);
      const gap = await page.evaluate(() => { const a = document.querySelector('.mhead').getBoundingClientRect(), b = document.querySelector('.links').getBoundingClientRect(); return { d: Math.abs(a.top - (innerHeight - b.bottom)), scroll: document.documentElement.scrollHeight - innerHeight, wide: document.documentElement.scrollWidth - innerWidth }; });
      ok(gap.d <= 40 && gap.scroll <= 0 && gap.wide <= 0, `${w}×${h} ${scheme}: меню по центру ${JSON.stringify(gap)}`);
      const c = await contrasts(page, ['.menu .title', '.menu .lead', '.menu .lnk']);
      ok(c[0] >= 3 && c[1] >= 4.5 && c[2] >= 4.5, `${w}×${h} ${scheme}: контраст названия ${c[0]}, подписи ${c[1]}, ссылок ${c[2]}`);
      await ctx.close();
    })),
    // чей ход: сияние под местом того, кого ждут, и под моей строкой; карт не касается
    (async () => {
      const { ctx, page, errs } = await open(393, 852, { scheme: 'dark' });
      await unlock(page);
      await newSolo(page, 3, 36);
      const lit = () => page.evaluate(() => { const on = [...document.querySelectorAll('#glow i')].filter((i) => +getComputedStyle(i).opacity > 0.95).map((i) => +i.dataset.p); return { on: on.sort().join(','), me: document.querySelector('#meBar').classList.contains('turn'), seats: [...document.querySelectorAll('.seat.turn')].map((s) => s.dataset.p).join(','), run: document.getAnimations().length }; });
      const bad = [];
      const say = async (nm, o, want) => {
        await setTable(page, o);
        // ждём, пока карты и подсветка доедут (на занятой машине — дольше); что мигает — не успокоится никогда
        await sleep(200);
        await until(page, () => !document.getAnimations().length, null, 6000);
        const r = await lit(), seats = want.filter((p) => p).join(',');
        if (r.on !== want.join(',') || r.me !== want.includes(0) || r.seats !== seats || r.run) bad.push(`${nm}: ${JSON.stringify(r)}`);
      };
      await say('отбиваюсь я', { n: 6, open: 1, att: 3, def: 0 }, [0]);
      await say('отбивается соперник', { n: 6, open: 1, pairs: 1, att: 1, def: 2 }, [2]);
      await say('«Беру» у соперника', { n: 6, open: 1, att: 0, def: 1, say: 'take' }, [1]);
      await say('всё покрыто, ходил соперник', { n: 6, pairs: 2, att: 3, def: 0 }, [3]);
      await say('всё покрыто, ходил я', { n: 6, pairs: 2, att: 0, def: 1 }, [0]);
      await say('стол пуст, хожу я', { n: 6, att: 0, def: 1, dry: 1 }, [0]);
      ok(!bad.length, `подсвечен тот, кого ждут, — и только он; ничего не мигает ${bad.join('; ')}`);
      // не подсказка: чужая очередь или моя — карты на столе и в руке выглядят одинаково
      const looks = () => page.evaluate(() => [...document.querySelectorAll('#cards .cd')].filter((e) => e.dataset.k.length < 4 && !/^(o|d)/.test(e.dataset.k)).map((e) => { const c = getComputedStyle(e), i = getComputedStyle(e.querySelector('.f')); return [e.dataset.k, e.className, c.opacity, c.filter, i.boxShadow, i.filter].join('|'); }).sort().join('\n'));
      await setTable(page, { n: 6, open: 1, att: 3, def: 0 }); await sleep(500);
      const a = await looks();
      await page.evaluate(() => { App.ctrl.G.def = 2; App.ctrl.G.att = 1; App.update(); }); await sleep(500);
      ok(a.split('\n').length >= 7 && a === await looks(), 'ход мой или чужой — карты выглядят одинаково, подсказок нет');
      const low = [];
      for (const f of ['gold', 'g', 's', 'r', 'h']) {
        await page.evaluate((x) => { document.body.dataset.felt = x; }, f);
        await setTable(page, { n: 6, open: 1, att: 3, def: 0 }); await sleep(450);
        const me = await contrasts(page, ['.mebar .nm b']);
        await setTable(page, { n: 6, open: 1, att: 1, def: 2 }); await sleep(450);
        const op = await contrasts(page, ['.seat.turn .nm b']);
        if (me[0] < 4.5 || op[0] < 4.5) low.push(`${f} ${me} ${op}`);
      }
      ok(!low.length, `имя того, чей ход, читается на всех пяти столах ${low.join('; ')}`);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await setTable(page, { n: 6, open: 1, att: 3, def: 0 });
      const q = await page.evaluate(() => { App.ctrl.G.def = 1; App.update(); const g = [...document.querySelectorAll('#glow i.on')]; return g.length === 1 && g[0].dataset.p === '1' && getComputedStyle(g[0]).opacity === '1'; });
      ok(q, '«Уменьшение движения»: подсветка есть и переходит сразу');
      ok(!errs.length, `без ошибок JS ${errs.join('; ')}`);
      await ctx.close();
    })(),
    // звуки: рендерим в память и смотрим на волну
    (async () => {
      const { ctx, page } = await open(393, 852);
      await unlock(page);
      const r = await page.evaluate(async () => {
        const render = async (name) => {
          const c = new OfflineAudioContext(1, 44100 * 0.8, 44100), g = c.createGain(), b = c.createBuffer(1, 44100, 44100), d = b.getChannelData(0);
          for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
          g.gain.value = 0.55; g.connect(c.destination);
          const was = { ctx: SND.ctx, out: SND.out, noise: SND.noise };
          Object.assign(SND, { ctx: c, out: g, noise: b });
          SFX[name]();
          Object.assign(SND, was);
          return (await c.startRendering()).getChannelData(0);
        };
        const peak = (w, a, b) => { let m = 0; for (let i = Math.floor(a * 44100); i < Math.min(w.length, b * 44100); i++) m = Math.max(m, Math.abs(w[i])); return m; };
        const out = {};
        for (const n of ['card', 'cover', 'draw']) { const p = []; for (let i = 0; i < 10; i++) p.push(+peak(await render(n), 0, 0.8).toFixed(3)); out[n] = [Math.min(...p), Math.max(...p)]; }
        const bito = []; for (let i = 0; i < 8; i++) { const w = await render('bito'); bito.push([peak(w, 0, 0.3), peak(w, 0.32, 0.37), peak(w, 0.38, 0.5), peak(w, 0.7, 0.8)]); }
        out.bito = [0, 1, 2, 3].map((k) => +(bito.reduce((s, x) => s + x[k], 0) / 8).toFixed(3));
        // звук выключен — ничего не создаётся
        let made = 0;
        const c = SND.ctx;
        SND.ctx = { state: 'running', currentTime: 0, createOscillator() { made++; throw 0; }, createBufferSource() { made++; throw 0; } };
        SET.sound = false; sfx('bito'); sfx('card'); const off = made;
        SET.sound = true; SND.last = {}; sfx('bito'); const on = made;
        SND.ctx = c;
        return { ...out, off, on };
      });
      ok(['card', 'cover', 'draw'].every((n) => r[n][1] > r[n][0] * 1.05 && r[n][1] < 0.6 && r[n][0] > 0.01), `карты звучат каждый раз чуть по-разному, без перегруза ${JSON.stringify([r.card, r.cover, r.draw])}`);
      ok(r.bito[2] > r.bito[1] * 1.5 && r.bito[2] < 0.5 && r.bito[3] < 0.01, `бито: шорох, потом мягкий хлопок приземления ${JSON.stringify(r.bito)}`);
      ok(r.off === 0 && r.on > 0, 'звук выключен — молчат и новые звуки');
      await ctx.close();
    })(),
  ]);
}
// сеть без брокеров: сообщения никуда не уходят
const installFakeSolo = (page) => page.evaluate(() => { Net.available = () => true; Net.room = (code, role, me, onMsg, onStatus) => { setTimeout(() => onStatus && onStatus(1, 1), 10); return { code, online: 1, total: 1, recheck() {}, close() {}, send() { return Promise.resolve(); } }; }; });

// ---------- файлы сайта и номер версии ----------
const git = (...a) => { try { return execFileSync('git', ['-c', 'core.quotePath=false', ...a], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 }).trimEnd(); } catch (e) { return null; } };
function files() {
  console.log('Файлы и номер версии:');
  const list = [...SWSRC.match(/^const FILES = \[([\s\S]*?)\];$/m)[1].matchAll(/'(.+?)'/g)].map((m) => m[1]);
  // колода лежит в своей копии (DECK в sw.js), остальное сайту не нужно
  const notSite = [/^sw\.js$/, /^(tools|tests|src|deck)\//, /(^|\/)\./, /\.md$/i];
  const repo = git('ls-files', '-co', '--exclude-standard').split('\n').filter((f) => f && fs.existsSync(path.join(ROOT, f)) && !notSite.some((r) => r.test(f))).map((f) => (f === 'index.html' ? './' : f));
  ok(repo.slice().sort().join() === list.slice().sort().join(), 'все файлы сайта — в списке FILES в sw.js, лишних нет');
  const mark = (SRC.match(/name="app-build" content="([^"]*)/) || [])[1];
  ok(mark && mark === SWSRC.match(RX_BUILD)[2], `метка в index.html и sw.js одна и та же (${mark})`);
  const verOf = (s) => ((s || '').match(/name="app-version" content="([^"]*)/) || [])[1];
  const v = verOf(SRC), main = verOf(git('show', 'origin/main:index.html'));
  ok(/^[1-9]\d*$/.test(v), `номер версии — целое число (${v})`);
  if (main && git('diff', '--name-only', 'origin/main', '--', 'index.html', 'sw.js', 'deck')) ok(+v === +main + 1, `номер на 1 больше, чем в main (${main} → ${v})`);
}

// ---------- старые сохранения ----------
async function saves() {
  console.log('Старые сохранения:');
  for (const s of JSON.parse(fs.readFileSync(path.join(__dirname, 'saves.json'), 'utf8'))) {
    const { ctx, page, errs } = await open(393, 852);
    await unlock(page);
    await page.evaluate((d) => { for (const k in d) localStorage.setItem('hpd:' + k, JSON.stringify(d[k])); }, s['данные']);
    await page.reload();
    await page.waitForSelector('#mCont');
    await magicGone(page);
    ok(await page.evaluate((d) => JSON.stringify(SET) === JSON.stringify(d.settings) && document.body.dataset.felt === d.settings.felt, s['данные']), s['что'] + ' — настройки прежние');
    await page.click('#mCont');
    ok(await page.evaluate((d) => App.screen === 'game' && App.ctrl.G.seed === d.solo.seed && App.ctrl.G.players[0].hand.join() === d.solo.players[0].hand.join(), s['данные']) && await page.evaluate(intact), s['что'] + ' — партия продолжается');
    ok(!errs.length, `без ошибок JS ${errs.join('; ')}`);
    await ctx.close();
  }
}

// ---------- обновление в фоне и без интернета ----------
const V = (n) => `2026-01-0${n}·${String(n).repeat(8)}`;
const till = (page, key, v, ms) => until(page, ([k, x]) => window.__upd && window.__upd[k] === x, [key, v], ms || 10000);
const vis = async (page, state) => {
  await page.evaluate((s) => { Object.defineProperty(document, 'visibilityState', { get: () => s, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, state).catch(() => { /* страница уже ушла на новую версию */ });
  await sleep(900);
};
const same = (page) => page.evaluate(() => window.__same === true).catch(() => false);
const mark = (page) => page.evaluate(() => { window.__same = true; });   // пропадёт, если страница перезагрузится
const realErrs = (errs) => errs.filter((e) => !/net::|Failed to fetch|NetworkError/.test(e));
// замечает заставку, даже если она мелькнула
const watchMagic = (ctx) => ctx.addInitScript(() => { window.__magic = false; new MutationObserver(() => { if (document.querySelector('.magic')) window.__magic = true; }).observe(document, { childList: true, subtree: true }); });

async function selfUpdate() {
  console.log('Обновление в фоне:');
  let n = 1;
  BUILD = V(n); VER = '';
  const { ctx, page, errs } = await open(393, 700, { sw: true });
  await watchMagic(ctx);
  await unlock(page);
  await until(page, () => navigator.serviceWorker.controller);
  const v0 = +(await page.evaluate(() => window.__upd.ver));
  await page.evaluate(() => showSettings(showMenu));
  ok(await page.textContent('#stVer') === 'Версия ' + v0, `в настройках — «Версия ${v0}», без даты`);
  await page.click('#stUpd');
  ok(await until(page, () => /последняя версия/.test($('#toast').textContent)), '«Проверить обновление» — это последняя версия');
  await mark(page);
  await vis(page, 'hidden'); await vis(page, 'visible');
  ok(await same(page) && await page.evaluate(() => window.__upd.on && !window.__upd.found), 'та же версия — свернули и вернулись, ничего не происходит');
  await page.evaluate(() => { showMenu(); $('#toast').hidden = true; });

  const next = async () => { n++; BUILD = V(n); VER = String(v0 + n - 1); await mark(page); await page.evaluate(() => window.__upd.check()); return till(page, 'found', V(n)); };
  // обычная загрузка — 30 с: после обновления её быть не должно
  await page.evaluate(() => localStorage.setItem('hpd:magicms', '30000'));
  const deckHits = () => S.hits.filter((u) => /\.bin$/.test(u)).length;
  const dh = deckHits();
  const screens = [
    ['menu', 'showMenu()', 0], ['settings', 'showSettings(showMenu)', 0], ['rules', 'showRules(showMenu)', 500],
    ['deck', 'showDeck(showMenu)', 700], ['new', 'showNewSolo()', 0], ['netmenu', "netMenu('mqtt'); $('#nCode').value = 'ABC'", 0],
  ];
  for (const [scr, js, y] of screens) {
    await page.evaluate(({ js, y }) => { (0, eval)(js); window.scrollTo(0, y); }, { js, y });
    await sleep(300);
    const got = await next();
    await sleep(300);
    const calm = await same(page) && await page.evaluate((s) => App.screen === s && !document.querySelector('#updbar') && $('#toast').hidden, scr);
    await vis(page, 'hidden');
    const back = await till(page, 'build', V(n)) && await until(page, () => !window.__upd.busy());
    await sleep(200);
    const st = await page.evaluate(() => ({ scr: App.screen, y: Math.round(scrollY), magic: window.__magic, upd: window.appUpdated, url: location.search, toast: $('#toast').hidden, code: $('#nCode') ? $('#nCode').value : null, imgs: document.querySelectorAll('.dk-card img').length, inert: $('#app').inert }));
    ok(got && calm, `${scr}: новая версия скачалась, на экране ничего не изменилось`);
    ok(back && st.scr === scr && st.y === y && !st.magic && st.upd && !st.url && st.toast && !st.inert && (scr !== 'deck' || st.imgs > 36) && (scr !== 'netmenu' || st.code === 'ABC'), `${scr}: свернули — обновилось, тот же экран и прокрутка, без заставки ${JSON.stringify(st)}`);
    if (scr === 'deck') await shot(page, 'update-deck');
  }
  ok(deckHits() === dh, 'колода при обновлении не перекачивалась');
  ok(await page.evaluate(() => window.__upd.ver) === String(v0 + n - 1), `номер версии после обновлений — ${v0 + n - 1}`);

  // партия: обновление ждёт
  await page.evaluate(() => showMenu());
  await newSolo(page, 1, 36);
  await page.evaluate(() => { clearInterval(App.ctrl.loop); doAct({ t: 'draw' }); });
  const hand = await page.evaluate(() => App.ctrl.G.players[0].hand.join());
  await next();
  await vis(page, 'hidden'); await vis(page, 'visible');
  ok(await same(page) && !(await page.$('#updbar')) && await page.evaluate(() => App.screen === 'game'), 'идёт партия — свернули и вернулись: не обновляется, плашки нет');
  await page.evaluate(() => showRules(() => App.update()));
  await vis(page, 'hidden'); await vis(page, 'visible');
  ok(await same(page), 'правила, открытые из партии, — тоже ждёт');
  await page.evaluate(() => { showMenu(); viewCards(deckList(), 0); });
  await vis(page, 'hidden'); await vis(page, 'visible');
  ok(await same(page), 'карта на весь экран — ждёт');
  await page.evaluate(() => closeSheet());
  await sleep(400);
  ok(await same(page), 'вышли в меню — на глазах не перезагружается');
  await vis(page, 'hidden');
  ok(await till(page, 'build', V(n)) && await until(page, () => App.screen === 'menu' && !window.__upd.busy()), 'свернули в меню — обновилось');
  await page.click('#mCont');
  ok(await page.evaluate((h) => App.screen === 'game' && App.ctrl.G.players[0].hand.join() === h, hand), 'партия на месте');

  // закрыли посреди партии и открыли заново: новая версия, обычный запуск с заставкой
  await next();
  await page.evaluate(() => localStorage.setItem('hpd:magicms', '1500'));
  await page.goto('about:blank'); await page.goto(S.url);
  ok(await till(page, 'build', V(n)) && await page.evaluate(() => !window.appUpdated) && await until(page, () => window.__magic), 'закрыли и открыли заново — сразу новая версия, обычный запуск с заставкой');
  await magicGone(page);

  // sw.js уже новый, а страницу сервер отдаёт прежнюю
  await mark(page);
  SWBUILD = V(9);
  await page.evaluate(() => window.__upd.check()); await sleep(1200);
  await vis(page, 'hidden'); await vis(page, 'visible');
  ok(await same(page) && !(await page.evaluate(() => window.__upd.found)), 'метки не совпали — работает прежняя версия');
  SWBUILD = '';

  // без интернета
  await ctx.setOffline(true);
  await page.reload().catch(() => {});
  ok(await until(page, () => App.screen === 'menu' && DECK.ready, null, 15000), 'без интернета — открылось с устройства, колода на месте');
  ok(!realErrs(errs).length, `без ошибок JS ${errs.join('; ')}`);
  await ctx.close();
}

// ---------- переход с версии 11 (прежнее самообновление: ?upd=, ?v=, копия hpd-v1) ----------
async function fromOld() {
  const REV = '8ecbc83';
  const h = git('show', REV + ':index.html'), s = git('show', REV + ':sw.js');
  console.log('Переход с версии 11:');
  if (!h || !s) { console.log('  – версии 11 нет в истории git — пропускаем'); return; }
  for (const mode of ['menu', 'game', 'closed']) {
    OLD = { html: h, sw: s }; BUILD = V(1); VER = '';
    const { ctx, page, errs } = await open(393, 852, { sw: true });
    await watchMagic(ctx);
    await unlock(page);
    await until(page, () => navigator.serviceWorker.controller);
    await page.evaluate(() => deckBig());
    await sleep(300);
    await page.evaluate(() => fetch('deck/m.bin').then((r) => r.arrayBuffer()));   // колода точно в копии
    const key = await page.evaluate(() => localStorage.getItem('hpd:dk'));
    let hand = '';
    if (mode !== 'menu') {
      await newSolo(page, 1, 36);
      hand = await page.evaluate(() => { clearInterval(App.ctrl.loop); doAct({ t: 'draw' }); return App.ctrl.G.players[0].hand.join(); });
    }
    const dh = S.hits.filter((u) => /\.bin$/.test(u)).length;
    OLD = null;
    if (mode === 'closed') {
      await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update())); await sleep(1500);
      await page.goto('about:blank'); await page.goto(S.url);
      ok(await till(page, 'build', V(1)) && await until(page, () => App.screen === 'menu' && !!$('#mCont'), null, 15000), 'закрыли посреди партии и открыли — версия 12, партия ждёт в меню');
      await magicGone(page);
      await page.click('#mCont');
    } else {
      await page.evaluate(() => window.__upd.check());
      if (mode === 'game') await page.click('#updbar [data-upd="go"]');
      ok(await till(page, 'build', V(1)) && await until(page, () => DECK.ready && App.screen !== ''), `${mode}: перешла на версию 12`);
      await sleep(300);
      ok(await page.evaluate((m) => App.screen === m && !window.__magic && !location.search, mode), `${mode}: тот же экран, без заставки`);
    }
    if (hand) ok(await page.evaluate((x) => App.screen === 'game' && App.ctrl.G.players[0].hand.join() === x, hand), 'карты на руке те же');
    await sleep(1500);
    const cs = await page.evaluate(async () => { const o = {}; for (const k of await caches.keys()) o[k] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname).sort(); return o; });
    ok(Object.keys(cs).sort().join() === ['app:/:' + V(1), 'hpd-v1'].join() && cs['hpd-v1'].join() === '/deck/key.json,/deck/l.bin,/deck/m.bin', `колода осталась в своей копии, остальное прежнее убрано ${JSON.stringify(cs['hpd-v1'])}`);
    ok(S.hits.filter((u) => /\.bin$/.test(u)).length === dh && await page.evaluate(() => localStorage.getItem('hpd:dk')) === key, 'колода не перекачивалась, ключ прежний');
    ok(!realErrs(errs).length, `без ошибок JS ${errs.join('; ')}`);
    await ctx.close();
  }
}

// ---------- прогресс в облаке: сценарии — в tools/cloud.js, сервер — подставной ----------
const cloud = () => require('./cloud.js')({ ok, open, until, sleep, shot, unlock, magicGone, layoutProblems, intact, setTable, vis, till, V, realErrs, watchMagic, TEST_A, url: () => S.url, build: (n, ver) => { BUILD = V(n); VER = ver ? String(ver) : ''; } });

(async () => {
  S = await serve({ html, sw });
  browser = await chromium.launch();
  try {
    const only = (process.argv.find((a) => a.startsWith('only=')) || '').slice(5).split(',').filter(Boolean);
    const parts = { files, bugs, hand, look, cloud, lock: lockTest, views, viewer, play, take: takeDone, whole: wholeGame, net, wifi, saves, update: selfUpdate, old: fromOld };
    for (const k of only) if (!parts[k]) throw new Error('нет такой части: ' + k);
    for (const [k, fn] of Object.entries(parts)) if (only.length ? only.includes(k) : !(QUICK && k === 'whole')) await fn();
  } catch (e) { console.log('  ✗ ' + (e.stack || e)); fails++; }
  await browser.close();
  S.close();
  console.log(fails ? `\nНе прошли: ${fails}` : '\nВсё прошло');
  process.exit(fails ? 1 : 0);
})();
