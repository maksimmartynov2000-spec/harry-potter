// ===================== Облако: прогресс по личному коду (общий файл — его можно взять в другую игру как есть) =====================
// Своё у каждой игры — объект own (в Sandbox — 78a-cloud-own.js): что хранить и как объединять. Здесь — связь, очередь, состояния и окно.
// Сервер: POST, тело — JSON строкой (text/plain).
//   Прочитать: { code, app, device } → { ok, rev, data, part, parts }; большая запись — частями: ещё запросы с part: 1, 2…; у частей разный rev — читать заново.
//   Записать:  { code, app, device, rev, data } → { ok, rev }; запись успела измениться — ошибка rev: прочитать, объединить, записать снова.
//   data — упакованный текст (deflate и base64url), до CLOUD_MAX знаков.
// Правило: в облако уходит не «то, что на устройстве», а объединение «запись + устройство» (own.join). Поэтому два устройства,
// обрыв связи, повторный вход ничего не стирают и не удваивают: повтор даёт ту же запись, и писать её незачем.
//
// own = {
//   app       — имя игры на сервере
//   get(k), set(k, v), del(k) — хранилище игры; облако держит в нём ключи cloud (код и состояние) и dev (номер устройства)
//   parse(s)  — текст записи → объект; 'new' — запись сделала более новая версия игры; null — не читается
//   text(d)   — объект → текст; одинаковые записи — одинаковый текст
//   join(d)   — новая запись: d (может быть null) плюс всё, что есть на устройстве
//   take(d)   — добавить из записи на устройство: { any: что-то прибавилось, full: не хватило места }
//   count(d), less(d, n) — сколько в записи того, чем можно пожертвовать, и запись, где этого только n (когда всё не помещается)
//   busy()    — сейчас нельзя занимать процессор: идёт заезд
//   empty()   — на устройстве прогресса нет
//   fresh()   — на устройстве появилось новое из облака: перерисовать экран
// }
// В хранилище cloud: { code — код, was — подпись последнего кода, w — когда писали, d — есть несохранённое, e — ошибка, cut — сколько не поместилось }.
const CLOUD_URL = 'https://trainer-sync.math-trainers.workers.dev/v1/sync';
const CLOUD_MAX = 100000;       // знаков в записи
const CLOUD_GAP = 60000;        // пока игра на экране, пишем не чаще
const CLOUD_GAP_HIDE = 0;       // игру сворачивают — сразу
const CLOUD_WAIT = 15000;       // сколько ждём ответа
// тексты — одни на все приложения владельца; не помещается, не читается и прочее редкое — свои
const CLOUD_TXT = {
  ok: 'Сохранено в облаке', go: 'Сохраняю в облаке…', offline: 'Сохранится, когда будет интернет',
  net: 'Нет связи с облаком. Прогресс сохранён на устройстве и отправится сам.', busy: 'Облако сейчас не отвечает. Прогресс сохранён на устройстве и отправится сам.',
  code: 'Такого личного кода нет. Проверьте код.', off: 'Этот личный код отключён.',
  app: 'Облако пока не знает эту игру. Прогресс остался на устройстве.', data: 'Облако не приняло запись. Прогресс остался на устройстве.',
  size: 'Прогресс не помещается в облако. Он остался на устройстве — сохраните его в файл.', bad: 'Запись в облаке не читается. Прогресс остался на устройстве.',
  new: 'В облаке прогресс из новой версии игры. Обновите игру.', full: 'На устройстве не хватило места для прогресса из облака.'
};
const CLOUD_IN = {   // при входе: код ещё не подключён, поэтому «отправится сам» здесь было бы неправдой
  form: 'В личном коде 8 букв и цифр, например ABCD-2345. Букв O, I, L и цифр 0, 1 в нём не бывает.', code: CLOUD_TXT.code, off: CLOUD_TXT.off,
  net: 'Нет связи с облаком. Попробуйте ещё раз, когда будет интернет.', often: 'Облако сейчас не отвечает. Попробуйте через минуту.', busy: 'Облако сейчас не отвечает. Попробуйте чуть позже.',
  data: 'Облако сейчас не отвечает. Попробуйте чуть позже.', app: 'Облако пока не знает эту игру.', bad: 'Запись в облаке не читается.', new: 'В облаке прогресс из новой версии игры. Сначала обновите игру.',
  full: 'Браузер не даёт сохранять данные на этом устройстве.', old: 'Этот браузер слишком старый для облака. Сохраняйте прогресс в файл.'
};
const CLOUD_ADD = 'Прогресс с этого устройства добавится к коду.';
const cloudErr = (key) => Object.assign(new Error('cloud ' + key), { key });
const cloudNap = (ms) => new Promise((r) => setTimeout(r, ms));
// код: 8 букв и цифр без 0, O, 1, I, L; строчные, пробелы, тире и русские двойники букв — не ошибка. Не код — ''
function cloudCode(s) {
  const t = String(s).toUpperCase().replace(/[АВСЕНКМРТХУ]/g, (c) => 'ABCEHKMPTXY'['АВСЕНКМРТХУ'.indexOf(c)]).replace(/[\s\-‐-―−_.]/g, '');
  return /^[A-HJKMNP-Z2-9]{8}$/.test(t) ? t.slice(0, 4) + '-' + t.slice(4) : '';
}
const cloudSig = (s) => { let h = 5381; for (let k = 0; k < s.length; k++) h = (h * 33 + s.charCodeAt(k)) % 4294967296; return h.toString(36); };
const cloudCan = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function' && typeof AbortController === 'function';
async function cloudPack(text) {
  const b = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  let s = ''; for (let k = 0; k < b.length; k += 32768) s += String.fromCharCode.apply(null, b.subarray(k, k + 32768));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function cloudUnpack(data) {
  const s = atob(data.replace(/-/g, '+').replace(/_/g, '/')), b = new Uint8Array(s.length); for (let k = 0; k < s.length; k++) b[k] = s.charCodeAt(k);
  const rd = new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(), dec = new TextDecoder(); let out = '';
  for (;;) { const x = await rd.read(); if (x.done) return out + dec.decode(); out += dec.decode(x.value, { stream: true }); if (out.length > 2e7) { rd.cancel(); throw new Error('too big'); } }
}

function cloudMake(own) {
  // base — последняя известная запись: { code, rev, doc, text }; gen — номер входа: ответы, пришедшие после отключения или другого входа, не нужны
  let base = null, gen = 0, run = null, more = null, tm = 0, back = 0, seen = 0, edits = 0, act = '';
  const waits = new Set(), wake = () => { for (const f of [...waits]) f(); };
  const st = () => own.get('cloud', null) || {}, on = () => !!st().code;
  const put = (o) => { own.set('cloud', Object.assign(st(), o)); C.changed(); };
  const device = () => {
    let d = own.get('dev', null); if (typeof d === 'string' && /^[a-z0-9]{8,32}$/.test(d)) return d;
    d = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => (x % 36).toString(36)).join(''); own.set('dev', d); return d;
  };

  async function ask(code, body) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), CLOUD_WAIT), text = JSON.stringify(Object.assign({ code, app: own.app, device: device() }, body));
    let r = null, j = null;
    try {
      // игру сворачивают — запрос должен дойти и без неё (keepalive; браузеры разрешают его до 64 КБ)
      r = await fetch(CLOUD_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: text, cache: 'no-store', credentials: 'omit', keepalive: document.hidden && text.length < 60000, signal: ctl.signal });
      j = await r.json();
    } catch (e) { if (!r || ctl.signal.aborted) throw cloudErr('net'); } finally { clearTimeout(t); }
    if (j && j.ok) return j;
    const e = (j && j.error) || { 403: 'off', 404: 'code', 409: 'rev', 413: 'size', 429: 'often' }[r.status] || 'busy';
    throw cloudErr(e === 'rev' || e === 'part' || e === 'often' || CLOUD_TXT[e] ? e : 'data');
  }
  // вся запись целиком: { rev, data }
  async function read(code) {
    for (let k = 0; k < 4; k++) {
      const a = await ask(code, {}), n = a.parts || 1; if (a.data === null || a.data === undefined) return { rev: a.rev || 0, data: null };
      let data = a.data, ok = true;
      for (let p = 1; p < n && ok; p++) {
        let b = null; try { b = await ask(code, { part: p }); } catch (e) { if (e.key !== 'part') throw e; }
        if (b && b.rev === a.rev && typeof b.data === 'string') data += b.data; else ok = false;   // запись поменялась, пока читали
      }
      if (ok) return { rev: a.rev, data };
    }
    throw cloudErr('busy');
  }
  async function open(r, code) {
    if (r.data === null) return { code, rev: r.rev, doc: null, text: '' };
    let d = null; try { d = own.parse(await cloudUnpack(r.data)); } catch (e) { /* не распаковалась */ }
    if (!d || d === 'new') throw cloudErr(d || 'bad');
    return { code, rev: r.rev, doc: d, text: own.text(d) };
  }
  // упаковать; не помещается — убрать часть того, чем можно пожертвовать (шагами по 25)
  async function fit(doc, max) {
    const all = await cloudPack(own.text(doc)); if (all.length <= max) return { doc, data: all, cut: 0 };
    const n = own.count(doc); let lo = 0, hi = Math.ceil(n / 25), best = null;
    while (lo < hi) { const m = (lo + hi) >> 1, d = own.less(doc, m * 25), s = await cloudPack(own.text(d)); if (s.length <= max) { best = { doc: d, data: s, cut: n - m * 25 }; lo = m + 1; } else hi = m; }
    if (!best) throw cloudErr('size');
    return best;
  }
  // идёт заезд — подождать; игру свернули — уже можно
  const calm = () => new Promise((res) => {
    const free = () => document.hidden || !own.busy(); if (free()) { res(); return; }
    const look = () => { if (free()) { clearInterval(t); waits.delete(look); res(); } }, t = setInterval(look, 700); waits.add(look);
  });
  const left = () => { const x = (st().w || 0) + (document.hidden ? CLOUD_GAP_HIDE : CLOUD_GAP) - Date.now(); return x > 0 && x <= CLOUD_GAP ? x : 0; };   // часы перевели назад — не ждём
  function later(ms) { clearTimeout(tm); tm = setTimeout(() => sync({}), ms); }

  async function pass(o, my) {
    const code = st().code, live = () => my === gen; let fresh = o.read || !base || base.code !== code, max = own.max || CLOUD_MAX, tries = 0;
    try {
      for (;;) {
        if (fresh) { const r = await read(code); if (!live()) return; seen = Date.now(); if (!base || base.code !== code || base.rev !== r.rev) { const b = await open(r, code); if (!live()) return; base = b; } fresh = false; }
        await calm(); if (!live()) return;
        const got = own.take(base.doc), was = edits, doc = own.join(base.doc); let n = { doc, data: '', cut: 0 }, text = own.text(doc);
        if (got.any) { C.got = got; own.fresh(); }
        if (text !== base.text) { n = await fit(doc, max); if (!live()) return; if (n.cut) text = own.text(n.doc); }
        const done = () => { back = 0; put({ d: edits === was ? 0 : 1, e: got.full ? 'full' : '', cut: n.cut }); };
        if (text === base.text) { done(); return; }
        const ms = o.now ? 0 : left(); if (ms) { put({ d: 1, e: '' }); later(ms + 50); return; }
        act = 'go'; put({ d: 1 });   // сохранено — только когда сервер ответил: закроют игру раньше — отправит при следующем запуске
        try { const r = await ask(code, { rev: base.rev, data: n.data }); if (!live()) return; base = { code, rev: r.rev, doc: n.doc, text }; act = ''; put({ w: Date.now() }); done(); return; } catch (e) {
          if (!live()) return; act = '';
          if (++tries > 5) throw e.key === 'rev' ? cloudErr('busy') : e;
          if (e.key === 'rev') { fresh = true; await cloudNap(150 + Math.random() * 600 * tries); if (!live()) return; } else if (e.key === 'size' && max > 20000) max = Math.floor(max * 0.7); else throw e;
        }
      }
    } catch (e) {
      if (!live()) return; act = '';
      const k = CLOUD_TXT[e.key] || e.key === 'often' ? e.key : 'busy';
      put({ e: k });
      if (k === 'often') later(60000); else if (k === 'net' || k === 'busy') { back = Math.min(600000, Math.max(60000, back * 2)); later(back); }   // остальное само не пройдёт: пробуем при возвращении в игру
    }
  }
  // o.read — сначала прочитать запись заново, o.now — запуск игры: что не ушло в прошлый раз, отправить не дожидаясь минуты. Одновременно идёт один проход; просьбы за это время — ещё один после него
  function sync(o) {
    if (!on() || !cloudCan()) return Promise.resolve();
    if (run) { more = { read: !!(o.read || (more && more.read)) }; return run; }
    clearTimeout(tm);
    const my = gen, p = pass(o, my).then(() => { if (run !== p) return; run = null; act = ''; const m = more; more = null; C.changed(); if (m && my === gen) sync(m); });
    run = p; return p;
  }
  function reset() { gen++; base = null; run = null; more = null; back = 0; act = ''; clearTimeout(tm); wake(); }

  const C = {
    on, sync, empty: own.empty, got: null, changed: () => { /* окно закрыто */ },
    get code() { return st().code || ''; },
    get cut() { return st().cut || 0; },
    // ключ в CLOUD_TXT и вид: ok, wait (сделается само) или bad (нужно внимание); слишком часто (often) — молча ждём минуту
    get state() { const s = st(), e = s.e; if (e && !['net', 'often', 'busy'].includes(e)) return [e, 'bad']; if (act) return [act, 'wait']; if (!s.d) return ['ok', 'ok']; return [e === 'busy' ? e : e === 'net' ? (navigator.onLine === false ? 'offline' : 'net') : 'go', 'wait']; },
    // что-то на устройстве поменялось (сама запись уйдёт при сворачивании или по save)
    touch() { edits++; const s = st(); if (s.code && !s.d) put({ d: 1 }); },
    again() { put({ d: 1, e: '' }); sync({ read: 1 }); },
    save() { if (on() && !run) { const ms = left(); if (ms) later(ms + 50); else later(1500); } else if (on()) sync({}); },
    // войти: '' — готово, 'other' — на устройстве прогресс другого кода (спросить и повторить с sure), иначе — ключ в CLOUD_IN
    async login(text, sure) {
      const code = cloudCode(text); if (!code) return 'form'; if (!cloudCan()) return 'old';
      reset(); const my = gen, s = st(); let b;
      const stay = (r) => { if (on()) later(1000); return r; };   // не вошли — прежний код, если был, остаётся
      try { b = await open(await read(code), code); } catch (e) { return my !== gen ? null : stay(CLOUD_IN[e.key] ? e.key : 'busy'); }
      if (my !== gen) return null;
      if (!sure && s.was && s.was !== cloudSig(code) && !own.empty()) return stay('other');
      own.set('cloud', { code, was: cloudSig(code), d: 1 }); if (!on()) return 'full';
      base = b; C.got = null; seen = Date.now(); await sync({}); return '';
    },
    // отключить: прогресс остаётся и на устройстве, и в облаке
    out() { reset(); own.set('cloud', { was: st().was }); C.changed(); },
    start() {
      if (on()) sync({ read: 1, now: 1 });
      const hide = () => { wake(); const s = st(); if (s.code && s.d) sync({}); }, show = () => { if (on() && Date.now() - seen > 5000) sync({ read: 1 }); };
      document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); else show(); });
      window.addEventListener('pageshow', (e) => { if (e.persisted) show(); });
      window.addEventListener('online', () => { const s = st(); if (s.code && (s.d || s.e)) sync({ read: 1 }); });
    }
  };
  return C;
}

// ---------- окно: вход по коду, состояние, «Показать код», «Ввести другой код», «Отключить код» ----------
// el — пустой блок; o.done(вошли) — вошли или отключили (перерисовать всё окно), o.ico — значок облака. Классы — .cl-… в style.css
function cloudBox(el, C, o) {
  let sure = '', view = '';   // view: '' — состояние, 'code' — показан код, 'form' — ввод другого кода, 'out' — «Отключить?»
  const say = (t, bad) => { const m = el.querySelector('.cl-msg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } };
  const link = (k, t) => `<button type="button" data-cl="${k}">${t}</button>`;
  function form() {
    el.innerHTML = `<h4>Личный код</h4><p class="muted">С ним прогресс сохраняется и виден на всех ваших устройствах.</p>
      <form class="cl-f"><input type="text" class="cl-in" placeholder="ABCD-2345" aria-label="Личный код" maxlength="14" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go"><button type="submit" class="btn">Войти</button></form>
      <p class="cl-msg" role="status"></p>${C.on() ? `<div class="cl-s">${link('back', 'Назад')}</div>` : ''}`;
    const f = el.querySelector('form'), i = el.querySelector('input'), b = f.querySelector('button'), hint = () => say(C.empty() ? '' : CLOUD_ADD);
    hint();
    i.addEventListener('input', () => { sure = ''; b.textContent = 'Войти'; f.classList.remove('ask'); hint(); });
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); if (b.disabled) return;
      const v = i.value; b.disabled = i.readOnly = true; say('Проверяю…');
      const r = await C.login(v, sure && sure === cloudCode(v)); if (r === null) return;
      if (r === '') { if (o.done) o.done(true); return; }
      b.disabled = i.readOnly = false;
      if (r === 'other') { sure = cloudCode(v); b.textContent = 'Войти и объединить'; f.classList.add('ask'); say('На этом устройстве прогресс с другого личного кода. Если войти, он добавится к этому коду.', true); } else say(CLOUD_IN[r], true);
    });
  }
  function draw() {
    if (!C.on() || view === 'form') { form(); return; }
    const [k, tone] = C.state, cut = k === 'ok' && C.cut;
    el.innerHTML = `<h4>Личный код</h4><p class="cl-st ${tone}" role="status">${o.ico || ''}<span>${CLOUD_TXT[k]}${cut ? `<small>Не поместилось машинок: ${cut}. Они остались на этом устройстве.</small>` : ''}</span></p>${
      view === 'out' ? `<p>Подключиться снова можно тем же кодом: <b class="cl-c">${C.code}</b>. Запишите его, если он нигде не сохранён.</p><div class="cl-b"><button type="button" class="btn ghost sm danger" data-cl="yes">Отключить</button><button type="button" class="btn ghost sm" data-cl="back">Не отключать</button></div>`
        : `${view === 'code' ? `<p class="cl-c big">${C.code}</p><p class="muted">Введите этот код на другом устройстве — там появится тот же прогресс.</p>` : ''}
      <div class="cl-s">${tone === 'bad' ? link('again', 'Повторить') : ''}${view === 'code' ? '' : link('code', 'Показать код')}${link('form', 'Ввести другой код')}${link('out', 'Отключить код')}</div>`}`;
  }
  el.onclick = (e) => {
    const b = e.target.closest('[data-cl]'), a = b && b.dataset.cl; if (!a) return;
    if (a === 'again') C.again(); else if (a === 'yes') { C.out(); if (o.done) o.done(false); } else { view = a === 'back' ? '' : a; draw(); if (a === 'form') el.querySelector('input').focus(); }
  };
  C.changed = () => { if (!el.isConnected) C.changed = () => { /* окно закрыто */ }; else if (C.on() && !el.querySelector('form')) draw(); };
  draw(); if (C.on() && C.state[1] === 'wait') C.save();   // окно открыли, а новое ещё не ушло — отправить, как только можно
}
