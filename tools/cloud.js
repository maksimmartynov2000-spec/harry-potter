// Проверки облака (src/js/57-cloud.js, 58-cloud-own.js) на подставном сервере tools/cloud-mock.js: два-три устройства — у каждого своё хранилище.
// Настоящий сервер не трогает, коды — вымышленные. Запуск: node tools/check.js only=cloud  (step=2,5 — только эти шаги)
const zlib = require('zlib');
const { mock } = require('./cloud-mock.js');
const A = 'TEST-2222', B = 'TEST-3333', OFF = 'TEST-4444';
const NAMES = ['Маша', 'Гермиона'];   // введённые имена: в отправленном их быть не должно

module.exports = async function cloudTest(H) {
  const { ok, open, until, sleep, shot, unlock, magicGone } = H;
  console.log('Прогресс в облаке:');
  const only = (process.argv.find((a) => a.startsWith('step=')) || '').slice(5).split(',').filter(Boolean);
  const srv = (o) => mock(Object.assign({ codes: [A, B], off: [OFF], apps: ['hpd'], max: 8000 }, o));
  const key = (c) => (c || A) + '/hpd';
  const unpack = (s) => zlib.inflateSync(Buffer.from(s, 'base64url')).toString();
  const rec = (S, c) => { const d = S.db[key(c)]; return d && d.data ? JSON.parse(unpack(d.data)) : null; };
  const put = (S, d, c) => { const k = key(c), was = S.db[k] || { rev: 0 }; S.db[k] = { rev: was.rev + 1, data: zlib.deflateSync(typeof d === 'string' ? d : JSON.stringify(d)).toString('base64url') }; };

  // новое устройство; всё, что оно отправило, — в d.sent
  let dk = '';
  const dev = async (S, o) => {
    o = o || {};
    const sent = [], [w, h] = o.size || [393, 852];
    const x = await open(w, h, { scheme: o.scheme || 'dark', sw: o.sw, init: async (ctx) => {
      if (S) await S.route(ctx);
      ctx.on('request', (q) => { if (/workers\.dev/.test(q.url())) sent.push(q.postData() || ''); });
      await ctx.addInitScript(([k, name, ms]) => {
        try { if (k && !localStorage.getItem('hpd:dk')) localStorage.setItem('hpd:dk', JSON.stringify(k)); if (!localStorage.getItem('hpd:settings')) localStorage.setItem('hpd:settings', JSON.stringify({ name, opp: 2, sound: false })); localStorage.setItem('hpd:magicms', ms); } catch (e) { /* пустая страница */ }
        let hid = false;
        Object.defineProperty(document, 'hidden', { get: () => hid, configurable: true });
        Object.defineProperty(document, 'visibilityState', { get: () => (hid ? 'hidden' : 'visible'), configurable: true });
        window.__hide = (v) => { hid = v; document.dispatchEvent(new Event('visibilitychange')); };
        window.__skip = (n) => { const f = Date.now; Date.now = () => f() + n; };   // часы вперёд
      }, [o.locked ? '' : dk, o.name || NAMES[0], '300']);
    } });
    if (!o.locked) { await unlock(x.page); if (!dk) dk = await x.page.evaluate(() => store.get('dk', '')); }
    return Object.assign(x, { sent, name: o.name || NAMES[0] });
  };
  const ev = (d, f, a) => d.page.evaluate(f, a);
  const login = (d, code, sure) => ev(d, ([c, s]) => cloud.login(c, s), [code || A, sure]);
  const state = (d) => ev(d, () => cloud.state.join());
  // партия без ботов: карты берёт только человек — по числу карт в руке видно, какая это копия
  const start = (d, n) => ev(d, (n) => { SET.opp = 2; startSolo(); clearInterval(App.ctrl.loop); for (let i = 0; i < n; i++) App.ctrl.act({ t: 'draw' }); return App.ctrl.G.seed; }, n);
  const draw = (d, n) => ev(d, (n) => { for (let i = 0; i < (n || 1); i++) App.ctrl.act({ t: 'draw' }); }, n);
  const cont = (d) => ev(d, () => { resumeSolo(); clearInterval(App.ctrl.loop); });
  const menu = (d) => ev(d, () => showMenu());
  const hide = async (d) => { await ev(d, () => { window.__hide(true); }); await until(d.page, () => cloud.state[1] !== 'wait' || cloud.state[0] !== 'go', null, 10000); await sleep(60); };
  const back = async (d) => { await ev(d, async () => { window.__skip(61000); window.__hide(false); await cloud.sync({ read: 1 }); }); await sleep(120); };
  const has = (d) => ev(d, () => { const G = soloLive(); return G ? G.seed + ':' + G.players[0].hand.length : ''; });
  const over = (d) => until(d.page, () => !!$('#coMenu') && sheetOpen(), null, 10000);
  // экран замер: окно выехало, переходы кончились (на загруженном компьютере это дольше, чем 0,2 с)
  const rest = async (d) => { await until(d.page, () => !document.getAnimations().length, null, 10000); await sleep(40); };
  const btn = (d) => ev(d, () => !!$('#mCont'));
  const asked = (d) => until(d.page, () => !!$('#caHere') && sheetOpen(), null, 10000);
  const quiet = async (d) => { await sleep(700); return ev(d, () => !$('#caHere')); };
  // доиграть по правилам: у меня одна карта, соперник её берёт
  const finish = (d) => ev(d, () => {
    const c = App.ctrl, G = c.G, all = makeDeck(G.size);
    clearInterval(c.loop);
    Object.assign(G, { deck: [], table: [], started: true, open: false, att: 0, def: 1, disc: all.slice(5) });
    G.players.forEach((p, i) => { p.hand = i === 0 ? [all[0]] : i === 1 ? all.slice(1, 5) : []; p.say = ''; p.place = 0; });
    c.act({ t: 'play', c: all[0] }); act(G, 1, { t: 'take' }); c.save(); cloud.save(); App.update();
    return G.phase;
  });
  // в отправленном — только то, что можно: ни имён, ни ключа колоды, ни ответов, ни сетевого номера устройства
  const clean = async (d, what) => {
    const loc = await ev(d, () => ({ dk: store.get('dk', ''), dev: store.get('dev', ''), net: store.get('net', null) })), bad = [];
    for (const b of d.sent) {
      const q = JSON.parse(b), t = b + (q.data ? unpack(q.data) : ''), low = t.toLowerCase();
      if (Object.keys(q).some((k) => !['code', 'app', 'device', 'rev', 'data', 'part'].includes(k)) || q.app !== 'hpd') bad.push('лишние поля ' + Object.keys(q));
      if (q.data) { const r = JSON.parse(unpack(q.data)); if (Object.keys(r).some((k) => !['v', 'g', 'x', 'y', 'новое'].includes(k))) bad.push('в записи ' + Object.keys(r)); if (q.data.length > 8000) bad.push('длина ' + q.data.length); }
      for (const s of [...NAMES, d.name, loc.dev, ...H.TEST_A, '"dk"', '"net"', 'felt', 'settings']) if (s && low.includes(s.toLowerCase())) bad.push(s);
      for (let i = 0; i + 10 <= loc.dk.length; i++) if (t.includes(loc.dk.slice(i, i + 10))) { bad.push('ключ колоды'); break; }
    }
    ok(d.sent.length && loc.dk.length > 40 && !bad.length, `${what}: в отправленном (${d.sent.length}) нет имён, ключа колоды, ответов, номера устройства и настроек ${[...new Set(bad)].join(', ')}`);
  };
  const close = async (...ds) => { for (const d of ds) { ok(!H.realErrs(d.errs).length, `без ошибок JS ${d.errs.slice(0, 2).join('; ')}`); await d.ctx.close(); } };

  const steps = {
    async 1() {
      const S = srv(), a = await dev(S);
      await start(a, 3); await ev(a, () => { window.__hide(true); window.__hide(false); window.dispatchEvent(new Event('online')); showMenu(); }); await sleep(1800);
      ok(!a.sent.length && await ev(a, () => !localStorage.getItem('hpd:cloud') && !localStorage.getItem('hpd:cdev')), 'без кода в сеть ничего не уходит, партия — как раньше');
      ok(await btn(a), 'партия ждёт в меню');
      await a.page.reload(); await magicGone(a.page);
      ok((await has(a)).endsWith(':3') && !a.sent.length, 'и после перезапуска тоже');
      const l = await dev(S, { locked: true });
      ok(await ev(l, () => App.screen === 'lock' && !$('#stCloud') && !/личный код/i.test(document.body.innerText)), 'колода закрыта замком — входа по коду нет');
      await close(a, l);
    },
    async 2() {
      const S = srv(), a = await dev(S), b = await dev(S, { name: NAMES[1], scheme: 'light' });
      const seed = await start(a, 2); await menu(a);
      // вход через окно
      await a.page.click('#mSet'); await a.page.click('#stCloud');
      await a.page.fill('.cl-in', 'TEST-22'); await a.page.click('.cl-f .btn');
      ok(await until(a.page, () => /8 букв и цифр/.test($('.cl-msg').textContent)) && !S.log.length, 'неполный код — подсказка, в сеть не уходит');
      await a.page.fill('.cl-in', 'TEST-9999'); await a.page.click('.cl-f .btn');
      ok(await until(a.page, () => $('.cl-msg').textContent === CLOUD_IN.code), 'чужой код — «Такого личного кода нет»');
      await a.page.fill('.cl-in', ' test 2222 '); await a.page.click('.cl-f .btn');
      ok(await until(a.page, () => $('.cl-st') && /Сохранено в облаке/.test($('.cl-st').textContent)), 'код принят (строчные, пробелы) — «Сохранено в облаке»');
      ok(await ev(a, () => !/TEST/.test($('#sheet').textContent)), 'код на экране не показан');
      await a.page.click('[data-cl="code"]'); ok(await ev(a, () => $('.cl-c.big').textContent === 'TEST-2222'), '«Показать код» — показывает');
      await shot(a.page, 'cloud-window');
      await a.page.click('#sheet [data-close]');
      ok(await ev(a, () => $('#stCloudT').textContent === 'Сохранено в облаке'), 'строка в настройках — состояние');
      await shot(a.page, 'cloud-settings');
      // второе устройство
      await b.page.click('#mSet'); await b.page.click('#stCloud'); await b.page.fill('.cl-in', A); await b.page.press('.cl-in', 'Enter');
      ok(await until(b.page, () => $('.cl-st')) && await until(b.page, () => /ждёт в меню/.test($('#toast').textContent)), 'второе устройство вошло — партия ждёт в меню');
      await b.page.click('#sheet [data-close]'); await b.page.click('[data-back]');
      ok(await btn(b) && await has(b) === seed + ':2', 'в меню — «Продолжить партию», та же партия');
      // нажать и остановить ботов — в одном шаге страницы: первый их ход уже через 0,11 с, и партия была бы не «один в один»
      const [ga, gb] = [await ev(a, () => soloLive()), await ev(b, () => { $('#mCont').click(); clearInterval(App.ctrl.loop); return clone(App.ctrl.G); })];
      ok(gb.players[0].name === NAMES[1] && ga.players[0].name === NAMES[0], 'имя на втором устройстве — тамошнее');
      ok(['seed', 'rs', 'deck', 'trump', 'order', 'evn'].every((k) => JSON.stringify(ga[k]) === JSON.stringify(gb[k])) && gb.players.every((p, i) => p.hand.join() === ga.players[i].hand.join() && (!i || p.name === ga.players[i].name)), 'карты, колода, боты — один в один');
      ok(await ev(b, H.intact), 'карты целы');
      // играют по очереди
      await draw(b, 2); await hide(b); await back(a);
      ok(await has(a) === seed + ':4', 'на втором сделали ход — на первом он появился');
      const n = S.writes().length; for (let i = 0; i < 3; i++) { await back(a); await back(b); }
      ok(S.writes().length === n, 'нового нет — лишних записей нет');
      const ids = new Set(S.log.map((x) => x.device)); ok(ids.size === 2 && !ids.has(await ev(a, () => DEV)), 'номер для облака — свой, сетевой не уходит');
      ok(rec(S).g.players[0].name === '' && !('at' in rec(S).g), `имени в записи нет; запись — ${S.db[key()].data.length} знаков`);
      await clean(a, 'первое'); await clean(b, 'второе');
      await close(a, b);
    },
    async 3() {
      const S = srv(), a = await dev(S), b = await dev(S, { name: NAMES[1] });
      const seed = await start(a, 1); await hide(a); await ev(a, () => { window.__hide(false); });
      await menu(a); await login(a); await login(b); await cont(b); await cont(a);
      // на первом партия открыта, а ходили на втором
      await draw(b, 2); await hide(b); await back(a);
      ok(await asked(a) && await ev(a, () => App.ctrl.G.players[0].hand.length === 1 && /продолжили на другом устройстве/.test($('#sheet').textContent)), 'партия открыта, а ходили на другом — спрашивает, под руками ничего не меняет');
      await shot(a.page, 'cloud-ask-game');
      await a.page.keyboard.press('Escape'); ok(await asked(a), 'Esc — спросит снова');
      ok(rec(S).g.players[0].hand.length === 3, 'пока не ответили, облако прежнее');
      await a.page.click('#caCloud');
      ok(await until(a.page, () => App.screen === 'game' && !sheetOpen() && App.ctrl.G.players[0].hand.length === 3) && await ev(a, H.intact), '«С другого устройства» — продолжается та же партия с его хода');
      ok(await ev(a, () => $$('#cards .cd.mine').length === 3 && App.ctrl.G.players[0].name === 'Маша'), 'стол перерисован');
      // наоборот: выбрали здешнюю
      await ev(a, () => clearInterval(App.ctrl.loop)); await draw(a); await hide(a); await back(b); ok(await asked(b), 'и на втором так же');
      await b.page.click('#caHere'); await ev(b, () => window.__skip(61000)); await hide(b);
      ok(rec(S).g.players[0].hand.length === 3 && await ev(b, () => App.ctrl.G.players[0].hand.length === 3), '«С этого устройства» — остаётся она, и в облаке тоже');
      await menu(a); await back(a); ok(await has(a) === seed + ':3', 'первое из меню получает выбранную');
      // только боты ходили на другом — не спрашивает
      await cont(a); await ev(b, () => { act(App.ctrl.G, 1, { t: 'draw' }); App.ctrl.save(); }); await hide(b); await back(a); ok(await quiet(a), 'на другом ходили только боты — не спрашивает');
      // сходил здесь раньше, чем узнал о чужих ходах
      await menu(b); await back(b); await cont(b); await draw(b); await hide(b);
      await draw(a, 1); await ev(a, () => { act(App.ctrl.G, 2, { t: 'draw' }); App.ctrl.save(); }); await back(a);
      ok(await asked(a), 'успел сходить до ответа облака — всё равно спрашивает, чужие ходы молча не пропадают');
      await a.page.click('#caHere');
      await close(a, b);
    },
    async 4() {
      const S = srv(), a = await dev(S), b = await dev(S, { name: NAMES[1] }), c = await dev(S);
      const seed = await start(a, 2); await login(a); await login(b); await login(c);
      ok(await has(b) === seed + ':2' && await has(c) === seed + ':2', 'партия на трёх устройствах');
      ok(await finish(a) === 'over', 'на первом доиграли'); await hide(a);
      ok(rec(S).g === null && rec(S).x[seed] > 0, 'в облаке — отметка, что доиграли');
      await back(b); ok(await has(b) === '' && !(await btn(b)), 'на втором партия не воскресла, «Продолжить» пропало');
      // третье: партия открыта, доиграли в другом месте
      await ev(c, () => { window.__hide(true); }); await cont(c); await back(c); ok(await over(c) && await ev(c, () => App.screen === 'game' && !$('#coNew')), 'на третьем она открыта — «Партия уже закончена», новой нет — только «В меню»');
      await c.page.click('#coMenu'); ok(!(await btn(c)) && await has(c) === '', 'вышли в меню — её больше нет');
      for (const d of [a, b, c]) { await back(d); await d.page.reload(); await magicGone(d.page); await sleep(200); }
      ok(!(await has(a)) && !(await has(b)) && !(await has(c)) && rec(S).g === null, 'и после перезапуска всех трёх');
      // начали новую — прежняя не возвращается, даже если другое устройство было без сети
      const s1 = await start(a, 1); await hide(a); await back(b); ok(await has(b) === s1 + ':1', 'новая партия дошла');
      await b.ctx.setOffline(true); await ev(a, () => { window.__skip(5000); window.__hide(false); }); const s2 = await start(a, 3); await hide(a);
      await b.page.evaluate(() => { window.__hide(true); }); await b.ctx.setOffline(false); await back(b); await back(a);
      ok(await has(b) === s2 + ':3' && await has(a) === s2 + ':3' && rec(S).x[s1] > 0, 'начали новую — прежняя с другого устройства не вернулась');
      await finish(a); await hide(a); await back(b); await back(c); ok(!(await has(b)) && !(await has(c)), 'и когда доиграли новую — тоже');
      // экран «Конец партии», а на другом уже играют
      const s3 = await start(b, 2); await hide(b); await back(a); await a.page.click('#eoAgain');
      ok(await ev(a, () => /начатая на другом устройстве/.test($('#sheet').textContent)), '«Ещё партия», когда на другом уже играют, — предупреждает'); await a.page.click('#sheet [data-close]');
      await a.page.click('#eoMenu'); ok(await btn(a) && await has(a) === s3 + ':2', '«В меню» — там «Продолжить партию»');
      // пока выбирали новую партию, пришла другая
      await ev(a, () => { App.ctrl = null; }); await finishAll(a, b, S); await ev(a, () => showNewSolo()); const s4 = await start(b, 1); await hide(b); await back(a); await a.page.click('#nsGo');
      ok(await ev(a, () => sheetOpen() && /начатая на другом устройстве/.test($('#sheet').textContent)), 'пока выбирали новую партию, пришла чужая — предупреждает'); await a.page.click('#cfYes');
      ok(await ev(a, (s) => App.screen === 'game' && App.ctrl.G.seed !== s, s4), 'согласились — началась новая');
      await clean(a, 'доиграли и начали новую');
      await close(a, b, c);
    },
    async 5() {
      // первый вход: партия есть и здесь, и в облаке
      const S = srv(), a = await dev(S), b = await dev(S, { name: NAMES[1] });
      const sa = await start(a, 2); await login(a);
      const sb = await start(b, 4); await menu(b); await b.page.click('#mSet'); await b.page.click('#stCloud'); await b.page.fill('.cl-in', A); await b.page.click('.cl-f .btn');
      ok(await asked(b) && await ev(b, () => /разные партии/.test($('#sheet').textContent)) && rec(S).g.seed === sa && await has(b) === sb + ':4', 'первый вход, обе партии есть — спрашивает, ничего не меняя');
      await shot(b.page, 'cloud-ask-login');
      await b.page.reload(); await magicGone(b.page); ok(await asked(b) && await has(b) === sb + ':4', 'закрыли, не ответив, — спросит снова');
      await b.page.click('#caCloud'); await sleep(200); ok(await has(b) === sa + ':2' && await btn(b), 'выбрали облачную — она в меню');
      await ev(b, () => window.__skip(61000)); await hide(b); ok(rec(S).g.seed === sa && rec(S).y[sb] > 0, 'здешняя уступила облачной');
      const c = await dev(S), sc = await start(c, 5); await menu(c); await login(c); ok(await asked(c), 'третье устройство — тоже спрашивает'); await c.page.click('#caHere'); await ev(c, () => window.__skip(61000)); await hide(c);
      await back(a); ok(await asked(a), 'на первом партия открыта — спрашивает'); await a.page.click('#caCloud'); await until(a.page, (s) => App.ctrl && App.ctrl.G.seed === s, sc);
      await back(b); ok(rec(S).g.seed === sc && await has(b) === sc + ':5' && await ev(a, (s) => App.ctrl.G.seed === s, sc), 'выбрали здешнюю — она у всех');
      // отключили и вошли снова
      await menu(b); await b.page.click('#mSet'); await b.page.click('#stCloud'); await b.page.click('[data-cl="out"]'); ok(await ev(b, () => /TEST-2222/.test($('#clBox').textContent)), '«Отключить код» — напоминает код'); await b.page.click('[data-cl="yes"]');
      ok(await ev(b, () => !cloud.on() && !!$('.cl-in')) && await has(b) === sc + ':5' && rec(S).g.seed === sc, 'отключили — партия осталась и здесь, и в облаке');
      await ev(b, () => closeSheet()); const k = b.sent.length; await cont(b); await finish(b); await hide(b); await ev(b, () => { window.__hide(false); App.ctrl.finish(); showMenu(); }); await sleep(1700); ok(b.sent.length === k, 'без кода снова тишина');
      ok(await login(b) === '' && !(await has(b)) && rec(S).g === null, 'доиграли без кода и вошли снова — не воскресла');
      // другой код на устройстве с партией
      const sd = await start(b, 1); await menu(b); ok(await login(b, B) === 'other' && await ev(b, () => cloud.code) === A, 'другой код на устройстве с партией — переспрашивает'); ok(await login(b, B, true) === '' && rec(S, B).g.seed === sd && rec(S).g === null, 'согласились — партия под новым кодом');
      await clean(b, 'вход и выход'); await close(a, b, c);
    },
    async 6() {
      const S = srv(), a = await dev(S), b = await dev(S, { name: NAMES[1] });
      const seed = await start(a, 1); await login(a); await login(b);
      S.fail = 'net'; await draw(a); await hide(a); ok(await state(a) === 'net,wait' && await has(a) === seed + ':2', 'облако не достать — партия на устройстве, отправится сама');
      await ev(a, () => window.__hide(false)); await a.ctx.setOffline(true); ok(await state(a) === 'offline,wait', 'нет интернета — «Сохранится, когда будет интернет»'); await a.ctx.setOffline(false);
      await a.page.reload(); await magicGone(a.page); ok(await has(a) === seed + ':2' && await state(a) === 'net,wait', 'перезапуск без связи — партия на месте');
      S.fail = null; await ev(a, () => { window.__skip(61000); window.dispatchEvent(new Event('online')); }); await until(a.page, () => cloud.state[0] === 'ok'); ok(rec(S).g.players[0].hand.length === 2, 'связь вернулась — сохранилось само');
      await cont(a); await draw(a); S.fail = (q) => (q.write ? 'lost' : null); await hide(a); const rev = S.db[key()].rev; S.fail = null; await back(a); ok(await state(a) === 'ok,ok' && S.db[key()].rev === rev && await quiet(a), 'записалось, а ответ не дошёл — второй раз не пишет и ни о чём не спрашивает');
      S.fail = 'html'; await draw(a); await hide(a); ok(await state(a) === 'busy,wait', 'вместо ответа — страница ошибки: отложил'); S.fail = null; await back(a); ok(rec(S).g.players[0].hand.length === 4, 'и дописал');
      // одновременная запись
      await menu(a); await back(b); await back(a); let good = true;
      for (let i = 0; i < 4 && good; i++) {
        const sa = await start(a, 1 + i), sb = await start(b, 2 + i);
        await Promise.all([hide(a), hide(b)]);
        // обе партии открыты: устройство, которое записало вторым, узнаёт о чужой и спрашивает; отвечаем по-разному
        for (let k = 0; k < 2; k++) for (const d of [a, b]) { await back(d); await sleep(450); if (await ev(d, () => !!$('#caHere'))) { await d.page.click(i % 2 && !k ? '#caHere' : '#caCloud'); await ev(d, () => { clearInterval(App.ctrl.loop); window.__skip(61000); }); await hide(d); } }
        const h = [await has(a), await has(b), rec(S).g.seed + ':' + rec(S).g.players[0].hand.length];
        good = h[0] === h[1] && h[1] === h[2] && [sa + ':' + (1 + i), sb + ':' + (2 + i)].includes(h[0]) && await ev(a, H.intact) && await ev(b, H.intact);
        if (!good) console.log('    ', i, h, sa, sb);
      }
      ok(good, 'записали одновременно — на обоих и в облаке одна и та же целая партия'); ok(S.log.some((x) => x.out === 'rev'), 'ответ «запись изменилась» действительно был');
      for (const [e, st] of [['code', 'code,bad'], ['off', 'off,bad'], ['app', 'app,bad'], ['often', 'go,wait'], ['busy', 'busy,wait']]) { await start(a, 1); S.fail = e; await hide(a); const s = await state(a); S.fail = null; await back(a); ok(s === st && await state(a) === 'ok,ok', `ошибка ${e}: ${s}, потом сохранилось`); }
      await clean(a, 'обрывы и ошибки'); await close(a, b);
    },
    async 7() {
      // чужие и испорченные записи
      const S = srv(), a = await dev(S); await start(a, 3); const g = await ev(a, () => clWire(App.ctrl.G)); await ev(a, () => { App.ctrl.finish(); store.del('solo'); showMenu(); });
      const bad = await ev(a, (g) => { const t = (f) => { const x = clone(g); f(x); return clGame(x) === null; }; return [clGame(clone(g)) !== null, t((x) => x.deck.pop()), t((x) => { x.deck[1] = x.deck[2]; }), t((x) => { x.players[0].hand[0] = '<img>'; }), t((x) => { x.att = 9; }), t((x) => { x.players = x.players.slice(0, 1); }), t((x) => { x.players[1].bot = 77; }), t((x) => { x.order = [0, 0, 1]; }), t((x) => { x.phase = 'over'; }), t((x) => { x.size = 40; }), t((x) => { x.t = 'завтра'; }), t((x) => { x.ev = [{ n: 1, k: 'draw', p: 0, cs: ['z9'] }]; }), t((x) => { x.table = [{ a: 'g6' }]; }), clGame(null) === null, clGame({}) === null]; }, g);
      ok(bad.every(Boolean), 'партия из облака проверяется: испорченная не принимается ' + bad.map(Number).join(''));
      put(S, { v: 1, g: Object.assign({}, g, { players: g.players.map((p) => Object.assign({}, p, { name: '<b>x</b>' })) }), x: { 5: 7, abc: 1, 6: 'x' }, 'новое': { a: 1 } });
      ok(await login(a) === '' && (await has(a)).endsWith(':3') && await ev(a, () => soloLive().players.every((p) => !/</.test(p.name))), 'чужие имена из записи не берутся');
      await cont(a); await draw(a); await ev(a, () => window.__skip(61000)); await hide(a); ok(rec(S)['новое'].a === 1 && rec(S).x[5] === 7 && !('abc' in rec(S).x) && !('6' in rec(S).x), 'незнакомое поле записи осталось, мусор отброшен');
      const good = S.db[key()].data;
      S.db[key()] = { rev: 50, data: 'abc.def' }; await back(a); ok(await state(a) === 'bad,bad' && S.db[key()].data === 'abc.def', 'запись не читается — не затирает');
      put(S, { v: 2, z: 1 }); await back(a); ok(await state(a) === 'new,bad', 'запись новой версии игры — не трогает');
      put(S, { v: 1, g: Object.assign({}, g, { v: 3 }), x: {} }); await back(a); ok(await state(a) === 'new,bad', 'партия новой версии — тоже'); S.db[key()] = { rev: 60, data: good }; await back(a); ok(await state(a) === 'ok,ok', 'исправилась — работает дальше');
      // отметок не больше 30, запись не растёт
      await ev(a, () => { for (let i = 0; i < 150; i++) { soloEnd({ seed: 4e9 + i, t: 1000 + i }); soloLost({ seed: 3e9 + i, t: 1000 + i }); } }); await draw(a); await ev(a, () => window.__skip(61000)); await hide(a); const n = Object.keys(rec(S).x).length, m = Object.keys(rec(S).y).length, w = S.writes().length; await back(a); await back(a);
      ok(n === 60 && m === 20 && S.writes().length === w, `отметок — не больше 60 законченных и 20 уступивших (${S.db[key()].data.length} знаков), по кругу не переписывает`);
      // самая большая партия
      const big = await ev(a, async () => { let m = 0; for (let k = 0; k < 12; k++) { const G = newGame({ players: [{ name: 'Маша', bot: 0 }, ...BOT_NAMES.slice(5, 8).map((name) => ({ name, bot: 5 }))], size: 52, seed: 4294960000 + k }), M = [0, 1, 2, 3].map(newBotMem); let now = 1e6; for (let i = 0; i < 4000 && G.phase === 'play'; i++) { for (let p = 0; p < 4; p++) { now += 3000; const was = G.players[p].bot; if (!was) G.players[p].bot = 3; let x = null; try { x = botStep(G, p, M[p], now); } catch (e) { /* пропуск */ } G.players[p].bot = was; if (x) act(G, p, x); } if (i % 5 === 0 && G.phase === 'play') { G.t = Date.now(); m = Math.max(m, (await cloudPack(JSON.stringify(clJoin({ v: 1, g: clWire(G), x: Object.fromEntries(Array.from({ length: 60 }, (_, j) => [4e9 + j * 997, 1.79e12 + j * 7919777])), y: Object.fromEntries(Array.from({ length: 20 }, (_, j) => [3e9 + j * 99991, 1.78e12 + j * 7919777])) })))).length); } } } return m; });
      ok(big > 800 && big < 4000, `самая большая запись — ${big} знаков из 8000`);
      await clean(a, 'записи'); await close(a);
    },
    async 8() {
      // прежние сохранения: без t, а то и без времени вообще
      const S = srv(), a = await dev(S), b = await dev(S), save = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, 'saves.json'), 'utf8')).find((s) => s['данные'].solo)['данные'];
      const old = JSON.parse(JSON.stringify(save.solo)); delete old.at; delete old.t;
      const sa = await start(a, 1); await menu(a); await ev(b, (g) => { store.set('solo', g); }, old); await login(a);
      ok(await ev(b, () => clT(soloLive()) === 0 && clGame(clWire(soloLive())) !== null), 'прежняя партия без времени читается и считается самой старой');
      await login(b); ok(await asked(b) && await ev(b, () => $('#caCloud').classList.contains('btn') && !$('#caCloud').classList.contains('sec') && $('#caHere').classList.contains('sec')), 'вошли с ней — спрашивает, первой предлагает облачную');
      await b.page.click('#caHere'); await ev(b, () => window.__skip(61000)); await hide(b); await back(a); ok(rec(S).g.seed === old.seed && rec(S).g.players[0].name === '' && await has(a) === old.seed + ':' + old.players[0].hand.length && !(await has(a)).startsWith(sa + ':'), 'выбрали её — она у всех');
      // одна здесь, в облаке пусто
      const c = await dev(S); await ev(c, (g) => { store.set('solo', g); }, save.solo); ok(await login(c, B) === '' && await quiet(c) && rec(S, B).g.seed === old.seed && rec(S, B).g.t === save.solo.at, 'в облаке пусто — партия версии 11 ушла туда без вопросов');
      await clean(c, 'прежнее сохранение'); await close(a, b, c);
    },
    async 11() {
      // объединение само по себе: три устройства, случайные ходы, концы партий, новые партии и встречи с облаком — 300 историй
      const a = await dev(srv()), r = await ev(a, () => {
        let sd = 7, now = 1.7e12; const rnd = (n) => { sd = (sd * 1103515245 + 12345) % 2147483648; return Math.floor(sd / 2147483648 * n); }, real = Date.now, bad = [], KEYS = ['solo', 'soloend', 'sololost', 'cseen', 'cask'];
        const load = (d) => { for (const k of KEYS) { if (d.st[k] === undefined) store.del(k); else store.set(k, d.st[k]); } clDoc = clHold = null; clTop = d.top; Date.now = () => now + d.skew; };
        const keep = (d) => { d.top = clTop; for (const k of KEYS) { const v = store.get(k, undefined); d.st[k] = v; } };
        try {
          for (let run = 0; run < 300 && bad.length < 3; run++) {
            const ds = [0, 1, 2].map((i) => ({ st: {}, top: 0, skew: run % 3 === 2 ? (i - 1) * 90000 : 0 })), end = {}; let doc = null, writes = 0;
            const meet = (d) => { load(d); const was = doc && clParse(JSON.stringify(doc)); clTake(was); const j = clJoin(was), t = JSON.stringify(j); if (!was || t !== JSON.stringify(was)) { doc = JSON.parse(t); writes++; } keep(d); };
            for (let i = 0; i < 40; i++) {
              const d = ds[rnd(3)], op = rnd(10); now += 500 + rnd(4000); load(d); const G = soloLive();
              if (op < 4 && G) { G.evn += 1; if (rnd(4)) G.t = soloNow(clT(G)); soloSave(G); keep(d); } else if (op === 4 && G) { G.phase = 'over'; soloSave(G); store.del('solo'); end[G.seed] = 1; keep(d); } else if (op === 5 || (!G && op < 5)) { if (G) { soloEnd(G); end[G.seed] = 1; } const N = newGame({ players: [{ name: 'Маша', bot: 0 }, { name: 'Лев', bot: 3 }], size: 36, seed: 1 + rnd(4e9) }); N.t = soloNow(0); soloSave(N); keep(d); } else meet(d);
            }
            const held = ds.map((d) => d.st.solo).filter(Boolean).concat(doc && doc.g ? [doc.g] : []).filter((g) => !end[g.seed]);
            for (let k = 0; k < 2; k++) for (const d of ds) meet(d);
            const w = writes; for (const d of ds) meet(d);
            const v = (g) => (g ? [g.seed, clT(g), g.evn].join() : ''), all = [...ds.map((d) => v(d.st.solo)), v(doc.g)];
            if (new Set(all).size !== 1) bad.push(`${run}: не сошлись ${all.join(' | ')}`);
            if (writes !== w) bad.push(`${run}: переписывает по кругу`);
            if (doc.g && end[doc.g.seed]) bad.push(`${run}: воскресла ${v(doc.g)}`);
            if (!doc.g && held.some((g) => !clDead(doc, g))) bad.push(`${run}: живая партия пропала`);
            if (run % 3 !== 2 && doc.g && held.some((g) => clT(g) > clT(doc.g) && !clDead(doc, g))) bad.push(`${run}: осталась не последняя`);
            if (doc.g && doc.g.players[0].name) bad.push(`${run}: имя`);
          }
        } finally { Date.now = real; for (const k of KEYS) store.del(k); clDoc = clHold = null; clTop = 0; }
        return bad;
      });
      ok(!r.length, `300 случайных историй на трёх устройствах: сходятся, законченные не воскресают, остаётся последняя ${r.join('; ')}`);
      await close(a);
    },
    async 12() {
      // партия открыта здесь, а доиграли её (или начали новую) на другом устройстве
      const S = srv(), a = await dev(S), b = await dev(S, { name: NAMES[1] });
      const stale = async (n) => { const s = await start(a, n); await hide(a); await ev(a, () => window.__hide(false)); await back(b); await cont(b); if (await has(b) !== s + ':' + n) throw new Error('партия не дошла'); return s; };
      const still = (d, s, n) => ev(d, ([s, n]) => App.ctrl.G.seed === s && App.ctrl.G.players[0].hand.length === n, [s, n]);
      await login(a); await login(b);
      // доиграли; человек вернулся и успел сходить до ответа облака
      const s1 = await stale(2); await finish(a); await hide(a); await ev(b, () => window.__hide(true)); await ev(b, () => { window.__skip(61000); });
      S.delay = 700; await ev(b, () => { window.__hide(false); }); await draw(b, 1); ok(await still(b, s1, 3), 'вернулся и сходил, пока облако не ответило, — ход прошёл');
      ok(await over(b), 'облако ответило — «Партия уже закончена»'); S.delay = 0;
      ok(await ev(b, () => /Её доиграли или начали новую на другом устройстве/.test($('#sheet').textContent) && !$('#coNew') && $('#coMenu').textContent === 'В меню'), 'новой партии нет — кнопка одна, «В меню»'); await rest(b); await shot(b.page, 'cloud-over');
      const rev = S.db[key()].rev, no = await ev(b, () => { const r = App.ctrl.act({ t: 'draw' }); return !r.ok && r.why; }); ok(no === 'Партия уже закончена' && await still(b, s1, 3), 'до ответа ход не принимается');
      const evn = await ev(b, () => { App.ctrl.loop = botLoop(App.ctrl, () => App.ctrl.save()); return App.ctrl.G.evn; }); await sleep(1800); ok(await ev(b, (n) => App.ctrl.G.evn === n, evn), 'боты тоже ждут');
      await b.page.keyboard.press('Escape'); await sleep(100); ok(await over(b), 'Esc — окно появится снова'); await hide(b); await back(b);
      ok(rec(S).g === null && S.db[key()].rev === rev, 'запись в облаке не менялась'); await b.page.click('#coMenu'); ok(await ev(b, () => App.screen === 'menu') && !(await btn(b)) && !(await has(b)), '«В меню» — партии там больше нет');
      await ev(b, () => window.__skip(61000)); await hide(b); await back(b); await back(a); ok(rec(S).g === null && !(await has(a)), 'и нигде не воскресла');
      // доиграли и уже играют новую
      const s2 = await stale(1); await finish(a); const s3 = await start(a, 4); await hide(a); await back(b); ok(await over(b) && await ev(b, () => !!$('#coNew')), 'на другом уже новая партия — есть «Продолжить новую»');
      await rest(b); await shot(b.page, 'cloud-over-new'); await b.page.click('#coNew'); ok(await until(b.page, (s) => App.screen === 'game' && !sheetOpen() && App.ctrl.G.seed === s, s3) && await still(b, s3, 4) && await ev(b, H.intact) && await ev(b, () => App.ctrl.G.players[0].name === 'Гермиона' && App.ctrl.act({ t: 'draw' }).ok), 'продолжается новая, ходы принимаются');
      await ev(b, () => { clearInterval(App.ctrl.loop); window.__skip(61000); }); await hide(b); ok(rec(S).g.seed === s3 && rec(S).g.players[0].hand.length === 5 && rec(S).x[s2] > 0, 'и уходит в облако');
      // начали новую, не доиграв; «В меню» — там она
      await back(a); if (await asked(a)) await a.page.click('#caCloud'); await ev(b, () => { window.__hide(false); }); const s4 = await start(a, 2); await hide(a); await back(b); ok(await over(b), 'бросили ради новой — то же окно'); await b.page.click('#coMenu'); ok(await btn(b) && await has(b) === s4 + ':2', '«В меню» — «Продолжить партию» ведёт в новую');
      // без сети: играет, как сейчас; партия закончена — ходы её не оживляют
      await back(a); const s5 = await stale(1); await b.ctx.setOffline(true); await ev(b, () => { window.__hide(true); window.__hide(false); }); await draw(b, 3); ok(await still(b, s5, 4) && await quiet(b), 'без сети играет как обычно'); await finish(a); await hide(a);
      await ev(b, () => { window.__skip(3600000); }); await draw(b, 1); await b.ctx.setOffline(false); await back(b); ok(await over(b), 'сеть вернулась, ходы позже конца — всё равно закончена'); await b.page.click('#coMenu'); await ev(b, () => window.__skip(61000)); await hide(b); await back(b); await back(a); ok(rec(S).g === null && !(await has(a)) && !(await has(b)), 'не воскресла ни в облаке, ни на устройствах');
      // то же, но из партии уже вышли и перезапустили приложение
      const s6 = await stale(1); await b.ctx.setOffline(true); await draw(b, 2); await menu(b); await finish(a); await hide(a); await b.ctx.setOffline(false); await b.page.reload(); await magicGone(b.page); ok(await until(b.page, () => !$('#mCont') && !soloLive()) && await quiet(b) && rec(S).x[s6] > 0, 'вышли в меню без сети, перезапустили — «Продолжить» нет, лишнего окна тоже');
      // без сети, а партия не закончена — ходы считаются
      const s7 = await stale(1); await b.ctx.setOffline(true); await draw(b, 3); await b.ctx.setOffline(false); await ev(b, () => window.__skip(61000)); await hide(b); ok(rec(S).g.seed === s7 && rec(S).g.players[0].hand.length === 4, 'не закончена — ходы без сети засчитаны'); await back(a); ok(await asked(a), 'на первом — вопрос, какую продолжить'); await a.page.click('#caCloud'); await ev(b, () => window.__hide(false));
      // окно ждёт: открыто меню партии, карта в руке, летят карты
      await ev(a, () => clearInterval(App.ctrl.loop)); await menu(b); await back(b); await cont(b); await finish(a); await hide(a); await ev(b, () => gameMenu()); await back(b); await sleep(700); ok(await ev(b, () => !!$('.gmsh') && !$('#coMenu') && clOver()), 'открыто меню партии — ждёт'); await ev(b, () => { closeSheet(); R.drag = { fake: 1 }; }); await sleep(700); ok(await ev(b, () => !$('#coMenu')), 'карта в руке — ждёт');
      await ev(b, () => { R.drag = null; window.__an = $('#tbl').animate([{ opacity: 1 }, { opacity: 1 }], 900); }); await sleep(500); const w = await ev(b, () => !$('#coMenu')); ok(w && await over(b), 'летят карты — ждёт, потом показывает'); await b.page.click('#coMenu');
      await clean(a, 'законченная партия, первое'); await clean(b, 'второе'); await close(a, b);
    },
    async 9() {
      // обновление в фоне с введённым кодом
      H.build(1);
      const S = srv(), a = await dev(S, { sw: true }); await H.watchMagic(a.ctx); await until(a.page, () => navigator.serviceWorker.controller);
      const v = +(await ev(a, () => window.__upd.ver)); await start(a, 2); await menu(a); await login(a); await cont(a);
      const next = async (n) => { H.build(n, v + n - 1); await ev(a, () => { window.__same = true; }); await ev(a, () => window.__upd.check()); return H.till(a.page, 'found', H.V(n)); };
      ok(await next(2), 'новая версия скачалась'); await draw(a); await hide(a); await sleep(700); ok(await ev(a, () => window.__same && App.screen === 'game') && rec(S).g.players[0].hand.length === 3, 'идёт партия — в облако ушла, обновление ждёт'); await ev(a, () => window.__hide(false));
      await menu(a); await ev(a, () => window.__hide(true)); ok(await H.till(a.page, 'build', H.V(2)) && await until(a.page, () => DECK.ready && App.screen === 'menu'), 'свернули в меню — обновилось');
      ok(await ev(a, () => !window.__magic && cloud.on() && cloud.code === 'TEST-2222') && await btn(a) && (await has(a)).endsWith(':3') && await until(a.page, () => cloud.state[0] === 'ok'), 'код и партия на месте, без заставки');
      // пока обновлялось, на другом доиграли
      await ev(a, () => showSettings(showMenu)); await next(3); await ev(a, () => window.__hide(true)); await H.till(a.page, 'build', H.V(3)); ok(await until(a.page, () => App.screen === 'settings' && $('#stCloudT') && $('#stCloudT').textContent === 'Сохранено в облаке'), 'обновилось в настройках — строка облака на месте');
      await close(a);
    },
    async 10() {
      // вид окон на всех экранах
      const S = srv(), z = await dev(S); await start(z, 6); await login(z);
      const sizes = [['iphone-se', 375, 667], ['iphone15', 393, 852], ['iphone15-land', 852, 393], ['ipadmini', 744, 1133], ['ipadpro11-land', 1194, 834], ['macbook', 1512, 900]].flatMap((s) => ['light', 'dark'].map((c) => [...s, c]));
      const look = (d) => ev(d, () => { const s = $('#sheet').getBoundingClientRect(), out = []; if (s.left < -1 || s.right > innerWidth + 1 || s.bottom > innerHeight + 1 || $('#sheet').scrollWidth > $('#sheet').clientWidth + 1) out.push('окно за краем'); for (const b of $$('#sheet button, #sheet input')) { const r = b.getBoundingClientRect(); if (r.height < 44) out.push(`${b.textContent.trim() || 'поле'} ${Math.round(r.height)} px`); if (b.scrollWidth > b.clientWidth + 1) out.push('не помещается: ' + b.textContent.trim()); } return out; });
      await Promise.all([0, 1, 2].map(async () => {
        while (sizes.length) {
          const [nm, w, h, scheme] = sizes.shift(), T = srv(); Object.assign(T.db, JSON.parse(JSON.stringify(S.db)));   // свой сервер с той же записью: экраны друг другу не мешают
          const d = await dev(T, { size: [w, h], scheme }), bad = [], full = async (t) => { await rest(d); bad.push(...await look(d), ...await d.page.evaluate(H.layoutProblems)); await shot(d.page, `cloud-${nm}-${scheme}-${t}`); };
          await start(d, 3); await menu(d); await d.page.click('#mSet'); await d.page.locator('#stCloud').scrollIntoViewIfNeeded(); await rest(d); bad.push(...await d.page.evaluate(H.layoutProblems)); await shot(d.page, `cloud-${nm}-${scheme}-row`);
          await d.page.click('#stCloud'); await full('form'); await d.page.fill('.cl-in', A); await d.page.click('.cl-f .btn'); if (!(await asked(d))) bad.push('не спросил'); await full('ask'); await d.page.click('#caCloud');
          await cont(d); const D = rec(T), was = await ev(d, () => App.ctrl.G.seed); put(T, { v: 1, g: Object.assign({}, D.g, { seed: 77 }), x: { [was]: 1 }, y: {} }); await back(d); if (!(await over(d)) || !(await ev(d, () => !!$('#coNew')))) bad.push('не сказал, что закончена'); await full('over'); await d.page.click('#coMenu'); await d.page.click('#mSet');
          await ev(d, () => clWindow()); await full('on'); await d.page.click('[data-cl="code"]'); await full('code'); await d.page.click('[data-cl="out"]'); await full('out'); await ev(d, () => closeSheet());
          ok(!bad.length, `${nm} ${scheme}: строка, окно, вопрос ${[...new Set(bad)].join(', ')}`); await close(d);
        }
      }));
      await close(z);
    }
  };
  // закончить партию на обоих устройствах
  async function finishAll(a, b, S) { await ev(b, () => { if (!App.ctrl) resumeSolo(); clearInterval(App.ctrl.loop); }); await finish(b); await ev(b, () => { window.__skip(61000); }); await hide(b); await ev(b, () => { window.__hide(false); App.ctrl.finish(); showMenu(); }); await back(a); if (rec(S).g || await has(a)) throw new Error('партия не закончилась'); }

  if (!dk) { const d = await dev(null); await d.ctx.close(); }
  const list = Object.keys(steps).filter((k) => !only.length || only.includes(k));
  // сценарии независимы: у каждого свой сервер и свои устройства. Обновление (9) меняет метку сборки — отдельно, последним
  const run = async (k) => { try { await steps[k](); } catch (e) { ok(false, `шаг ${k}: ${String(e.stack || e).split('\n').slice(0, 4).join(' ')}`); } };
  const q = list.filter((k) => k !== '9' && k !== '10');
  await Promise.all([0, 1, 2].map(async () => { while (q.length) await run(q.shift()); }));
  for (const k of ['10', '9']) if (list.includes(k)) await run(k);
};
