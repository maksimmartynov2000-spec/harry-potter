// Снимок партии на нужном экране: node tests/shot.js 393x852 [opp=3] [size=36] [dark] [name=x] [moves=N] [deck=папка]
// deck= — другая колода (например, .work/realdeck: настоящие карты, зашифрованные учебными ответами; в git не попадает)
// Открывает колоду учебными ответами, начинает партию с ботами, раздаёт и делает несколько ходов; снимок — в .work/shot-<name>.png
const { chromium } = require('playwright');
const path = require('path');
const { serve, unlock, WORK } = require('./site');

(async () => {
  const args = process.argv.slice(2);
  const [w, h] = (args.find((a) => /^\d+x\d+$/.test(a)) || '393x852').split('x').map(Number);
  const kv = Object.fromEntries(args.filter((a) => a.includes('=')).map((a) => a.split('=')));
  const S = await serve(kv.deck ? { deck: path.resolve(kv.deck) } : {});
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, colorScheme: args.includes('dark') ? 'dark' : 'light', hasTouch: true });
  await ctx.addInitScript(() => { try { localStorage.setItem('hpd:magicms', '800'); } catch (e) { /* нет хранилища */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('JS:', e.message));
  await page.goto(S.url);
  await unlock(page);
  await page.evaluate((o) => { SET.opp = o.opp; SET.lvl = 3; SET.size = o.size; SET.name = 'Маша'; startSolo(); }, { opp: +(kv.opp || 3), size: +(kv.size || 36) });
  // раздача: я тяну шесть карт касанием колоды
  for (let i = 0; i < 6; i++) { await page.evaluate(() => doAct({ t: 'draw' })); await page.waitForTimeout(120); }
  await page.waitForTimeout(2500);
  const moves = +(kv.moves || 0);
  for (let i = 0; i < moves; i++) await page.waitForTimeout(1000);
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(WORK, `shot-${kv.name || w + 'x' + h}.png`) });
  await browser.close(); S.close();
})();
