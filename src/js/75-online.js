// ===================== СЕТЕВАЯ ИГРА: хозяин и гости =====================
// Партию ведёт устройство хозяина: на нём живёт состояние (G) и боты. Гость отправляет свои действия и получает
// от хозяина только то, что видит он сам (viewFor: чужих карт там нет). Связь — по коду комнаты (публичные
// MQTT-брокеры, нужен интернет) или по Wi‑Fi напрямую (знакомство по QR-коду, интернет не нужен).
// Ключ колоды хозяин передаёт гостю только по Wi‑Fi: это прямое соединение, зашифрованное (DTLS) от устройства
// до устройства. Через брокеры (интернет) ключ не идёт никогда — гость по интернету отвечает на вопросы сам.
// Сообщения: гость → хозяин: hello, act, ping, need, bye; хозяин → гости: lobby, st (вид партии), hb, full, end, dk (ключ, только Wi‑Fi).

const DEV = (() => { let d = store.get('dev', ''); if (!d) { d = Net.rid(10); store.set('dev', d); } return d; })();
const NET_OFF_MS = 25000;
const MAX_GUESTS = 3;

// ---------- связь хозяина ----------
function mqttHostT(code, onMsg, onStatus) {
  const room = Net.room(code, 'host', DEV, onMsg, onStatus);
  return { kind: 'mqtt', send: (to, t, d, gz) => room.send(t, Object.assign({ to }, d || {}), gz), close: () => room.close(), online: () => room.online > 0, recheck: () => room.recheck() };
}
function wifiHostT(code, onMsg) {
  const tag = Net.rid(6), seen = new Set();
  let k = 0;
  const T = {
    kind: 'wifi', links: [],
    attach(L) {
      T.links = T.links.filter((x) => !x.closed);
      T.links.push(L);
      let q = Promise.resolve();
      L.onmsg = (bytes) => {
        q = q.then(() => Net.decode(bytes)).then((m) => {
          if (!m || !m.mid || seen.has(m.mid)) return;
          seen.add(m.mid);
          if (m.from) L.dev = m.from;
          onMsg(m);
        }).catch(() => { /* битое сообщение */ });
      };
      L.onstate = () => { if (T.onlink) T.onlink(L); };
    },
    send(to, t, d, gz) {
      const obj = Object.assign({}, d || {}, { t, to, from: DEV, mid: `${tag}.${++k}` });
      Net.encode(obj, gz).then((b) => { for (const L of T.links) if (L.open && (!to || L.dev === to)) L.send(b); }).catch(() => {});
    },
    // ключ колоды — в одно соединение, сразу как оно открылось
    sendKey(L) {
      const obj = { t: 'dk', k: deckKeyB64(), from: DEV, mid: `${tag}.${++k}` };
      Net.encode(obj, false).then((b) => { if (L.open) L.send(b); }).catch(() => {});
    },
    close() { for (const L of T.links) L.close(); T.links = []; },
    online: () => T.links.some((L) => L.open),
    recheck() {},
  };
  return T;
}

// ---------- хозяин ----------
function hostCtrl(opt) {
  const saved = opt.saved || {};
  const c = {
    kind: 'host', mode: opt.mode, code: opt.code,
    G: saved.G || null, members: saved.members || [], mem: {},
    nb: saved.nb != null ? saved.nb : 0, lvl: saved.lvl || SET.lvl, size: saved.size || SET.size,
  };
  c.view = () => (c.G ? viewFor(c.G, 0) : null);
  c.gid = () => 'net-' + c.code + '-' + (c.G ? c.G.seed : 0);
  const now = () => Date.now();
  const onMsg = (m) => {
    if (!m || !m.from || m.from === DEV) return;
    const dev = m.from;
    let mem = c.members.find((x) => x.dev === dev);
    if (m.t === 'hello') {
      if (!mem) {
        if (c.G) { T.send(dev, 'full', { why: 'Партия уже идёт без вас' }); return; }
        if (c.members.length + c.nb >= MAX_GUESTS) { T.send(dev, 'full', { why: 'За столом нет мест' }); return; }
        mem = { dev, name: cleanName(m.name) || 'Гость', last: now(), pid: null };
        c.members.push(mem);
        toast(`${mem.name} за столом`);
      } else if (m.name) mem.name = cleanName(m.name) || mem.name;
      mem.last = now();
      if (c.G && mem.pid != null) {
        const P = c.G.players[mem.pid];
        if (P && P.conv) { P.bot = 0; P.conv = 0; toast(`${mem.name} вернулся`); }
        sendState(mem);
        c.save();
      }
      lobbyOut();
      softUpdate();
      return;
    }
    if (!mem) return;
    mem.last = now();
    if (m.t === 'act' && c.G && mem.pid != null) {
      const r = apply(mem.pid, m.a || {});
      if (!r.ok) sendState(mem, r);
    } else if (m.t === 'need') { if (c.G) sendState(mem); }
    else if (m.t === 'bye') {
      if (!c.G) { c.members = c.members.filter((x) => x !== mem); lobbyOut(); toast(`${mem.name} вышел`); }
      else mem.last = 0;
      softUpdate();
    }
  };
  const T = opt.mode === 'wifi' ? wifiHostT(opt.code, onMsg) : mqttHostT(opt.code, onMsg, () => softUpdate());
  c.T = T;
  if (T.kind === 'wifi') T.onlink = (L) => { if (L.open) T.sendKey(L); softUpdate(); };

  function lobbyOut() {
    T.send(null, 'lobby', { host: SET.name || 'Хозяин', members: c.members.map((x) => x.name), nb: c.nb, lvl: c.lvl, size: c.size, started: !!c.G });
  }
  function sendState(mem, res) {
    if (!c.G || mem.pid == null) return;
    T.send(mem.dev, 'st', { v: viewFor(c.G, mem.pid), gid: c.gid(), res: res || null }, true);
  }
  function broadcast() { for (const mem of c.members) if (mem.pid != null) sendState(mem); }
  function apply(pid, a) {
    const r = act(c.G, pid, a);
    if (!r.ok) return r;
    broadcast();
    c.save();
    App.update();
    return r;
  }
  function softUpdate() {
    if (App.ctrl !== c) return;
    if (App.screen === 'lobby' && !c.G) showLobbyHost();
    else if (App.screen === 'game' && c.G && R.v) labels(R.v, R.g);
  }
  c.act = (a) => { if (!c.G) return { ok: false }; return apply(0, a); };
  function seat() {
    const names = BOT_NAMES.filter((n) => n !== SET.name && !c.members.some((m) => m.name === n));
    shuffleWith({ rs: newSeed() }, names);
    const players = [{ name: SET.name || 'Хозяин', bot: 0 }];
    c.members.forEach((m, i) => { m.pid = i + 1; players.push({ name: m.name, bot: 0 }); });
    for (let i = 0; i < c.nb && players.length < 4; i++) players.push({ name: names[i], bot: c.lvl });
    return players;
  }
  c.start = () => {
    const players = seat();
    if (players.length < 2) { toast('Нужен хотя бы один соперник'); return; }
    c.G = newGame({ players, size: c.size });
    c.mem = {};
    c.save();
    lobbyOut();
    broadcast();
    sfx('shuffle');
    App.update();
  };
  c.again = () => {
    const ps = c.G.players.map((p, i) => ({ name: i === 0 ? SET.name || 'Хозяин' : p.name, bot: p.conv ? 0 : p.bot }));
    c.G = newGame({ players: ps, size: c.G.size });
    c.mem = {};
    c.save();
    broadcast();
    sfx('shuffle');
    App.update();
  };
  c.save = () => { store.set('net', { role: 'host', mode: c.mode, code: c.code, G: c.G, members: c.members.map((m) => ({ dev: m.dev, name: m.name, pid: m.pid, last: 0 })), nb: c.nb, lvl: c.lvl, size: c.size }); };
  c.leave = () => { c.save(); clearInterval(c.hb); clearInterval(c.loop); T.close(); if (App.ctrl === c) App.ctrl = null; };
  c.finish = () => { store.del('net'); T.send(null, 'end', {}); clearInterval(c.hb); clearInterval(c.loop); setTimeout(() => T.close(), 600); if (App.ctrl === c) App.ctrl = null; };
  c.offline = (pid) => { const m = c.members.find((x) => x.pid === pid); const P = c.G && c.G.players[pid]; return !!m && !(P && P.conv) && now() - m.last > NET_OFF_MS; };
  c.waitScreen = () => showLobbyHost();
  c.lobbyOut = () => lobbyOut();
  c.toBot = (pid) => {
    const P = c.G && c.G.players[pid];
    if (!P || P.bot) return;
    P.bot = 3; P.conv = 1;
    broadcast(); c.save(); App.update();
  };
  c.playersSheet = () => hostPlayersSheet(c);
  c.loop = botLoop(c, () => { broadcast(); c.save(); App.update(); });
  c.hb = setInterval(() => {
    T.send(null, 'hb', {});
    if (!c.G) lobbyOut();
    softUpdate();
  }, 8000);
  setTimeout(lobbyOut, 800);
  return c;
}

// ---------- гость ----------
function guestCtrl(opt) {
  const saved = opt.saved || {};
  const c = { kind: 'guest', mode: opt.mode, code: opt.code, name: opt.name, gidS: saved.gid || '', v: saved.v || null, lobby: null, last: 0, got: false };
  c.view = () => c.v;
  c.gid = () => c.gidS;
  const onMsg = (m) => {
    if (!m || m.from === DEV) return;
    if (m.to && m.to !== DEV) return;
    c.last = Date.now();
    if (m.t === 'dk') {
      // ключ колоды принимаем только по Wi‑Fi
      if (c.mode !== 'wifi') return;
      if (DECK.ready) return;
      deckAccept(m.k).then((ok) => {
        if (!ok) { toast('Колода не подошла', 3000); return; }
        toast('Колода получена');
        if (App.ctrl === c) { if (c.v) App.update(); else showLobbyGuest(); }
      });
      return;
    }
    if (m.t === 'lobby') { c.got = true; c.lobby = m; if (!c.v && App.ctrl === c && App.screen === 'lobby') showLobbyGuest(); }
    else if (m.t === 'st') {
      c.got = true;
      if (m.gid && m.gid !== c.gidS) c.gidS = m.gid;
      c.v = m.v;
      c.save();
      if (App.ctrl !== c) return;
      App.update();
      if (m.res && !m.res.ok) refused(m.res.why);
    } else if (m.t === 'full') { toast(m.why || 'Войти не получилось', 3500); c.finish(); showMenu(); }
    else if (m.t === 'end') { toast('Хозяин закрыл игру', 3000); if (!c.v || c.v.phase !== 'over') { c.finish(); showMenu(); } }
    else if (m.t === 'hb' && App.screen === 'lobby') showLobbyGuest();
  };
  let T;
  if (opt.mode === 'wifi') {
    const room = P2P.room(opt.code, 'guest', DEV, onMsg, () => { if (App.screen === 'lobby') showLobbyGuest(); });
    T = { send: (t, d, gz) => room.send(t, d, gz), close: () => room.close(), online: () => room.online > 0, room };
    if (opt.link) room.attach(opt.link);
  } else {
    const room = Net.room(opt.code, 'guest', DEV, onMsg, () => { if (App.screen === 'lobby') showLobbyGuest(); });
    T = { send: (t, d, gz) => room.send(t, d, gz), close: () => room.close(), online: () => room.online > 0, room };
  }
  c.T = T;
  const hello = () => T.send('hello', { name: c.name });
  hello();
  c.timer = setInterval(() => {
    if (!c.got || Date.now() - c.last > NET_OFF_MS) hello(); else T.send('ping', {});
    if (App.ctrl === c && App.screen === 'lobby') showLobbyGuest();
    hostNote();
  }, 4000);
  function hostNote() {
    const tbl = $('#tbl'), el = $('#hostOff');
    const off = c.got && !c.hostOnline();
    if (App.ctrl !== c || App.screen !== 'game' || !tbl) return;
    if (off && !el) tbl.insertAdjacentHTML('beforeend', '<div class="wait-note" id="hostOff">Нет связи с хозяином — ждём, партия не пропадёт</div>');
    else if (!off && el) el.remove();
  }
  c.act = (a) => { T.send('act', { a }); return { ok: true }; };
  c.save = () => { store.set('net', { role: 'guest', mode: c.mode, code: c.code, name: c.name, v: c.v, gid: c.gidS }); };
  c.leave = () => { c.save(); T.send('bye', {}); clearInterval(c.timer); setTimeout(() => T.close(), 400); if (App.ctrl === c) App.ctrl = null; };
  c.finish = () => { store.del('net'); clearInterval(c.timer); T.send('bye', {}); setTimeout(() => T.close(), 400); if (App.ctrl === c) App.ctrl = null; };
  c.hostOnline = () => c.last && Date.now() - c.last < NET_OFF_MS;
  c.waitScreen = () => showLobbyGuest();
  return c;
}

// ---------- экраны сетевой игры ----------
function netMenu(mode) {
  const wifi = mode === 'wifi';
  const ok = wifi ? P2P.available() : Net.available();
  const el = show('netmenu', `<div class="page"><div class="wrap">
    <div class="topbar">${BACK}<h1>${wifi ? 'По Wi‑Fi' : 'По интернету'}</h1></div>
    <div class="panel"><p>${wifi
    ? 'Устройства в одной сети Wi‑Fi соединяются напрямую — интернет не нужен. Один создаёт игру, остальные сканируют его QR-код. Колоду хозяин передаст сам.'
    : 'Каждый играет у себя, нужен интернет. Один создаёт комнату и называет код из пяти знаков, остальные входят по нему. Колоду каждый открывает у себя сам.'}</p>
    ${ok ? '' : '<p><b>Этот браузер не умеет такую связь.</b></p>'}</div>
    <div class="panel">
      <div class="field"><label for="nName">Ваше имя</label><input type="text" id="nName" maxlength="14" placeholder="Как вас назвать" value="${esc(SET.name)}" autocomplete="off"></div>
      <div class="mbtns">
        <button class="btn" id="nHost" ${ok ? '' : 'disabled'}>${wifi ? 'Создать игру' : 'Создать комнату'}</button>
        ${wifi ? `<button class="btn sec" id="nJoinW" ${ok ? '' : 'disabled'}>Присоединиться</button>`
    : `<div class="field"><label for="nCode">Код комнаты</label><input type="text" id="nCode" maxlength="5" placeholder="ABCDE" autocomplete="off" autocapitalize="characters" class="codefield"></div><button class="btn sec" id="nJoin" ${ok ? '' : 'disabled'}>Войти по коду</button>`}
      </div>
    </div>
  </div></div>`);
  onBack(el, showMenu);
  const name = () => { const n = cleanName($('#nName').value); SET.name = n; saveSettings(); return n; };
  $('#nName').addEventListener('input', () => name());
  const needName = () => { if (!name()) { toast('Напишите имя'); $('#nName').focus(); return false; } return true; };
  $('#nHost').onclick = () => {
    if (!needName()) return;
    const old = store.get('net', null);
    const go = () => { store.del('net'); App.ctrl = hostCtrl({ mode, code: Net.newCode() }); App.ctrl.save(); showLobbyHost(); };
    if (old) confirmSheet('Начать новую игру?', 'Прежняя сетевая игра на этом устройстве пропадёт.', 'Начать', go); else go();
  };
  if ($('#nJoin')) {
    $('#nCode').addEventListener('input', (e) => { e.target.value = Net.normCode(e.target.value); });
    $('#nJoin').onclick = () => {
      if (!needName()) return;
      const code = Net.normCode($('#nCode').value);
      if (code.length !== 5) { toast('Код — пять букв и цифр'); return; }
      document.activeElement && document.activeElement.blur();
      store.del('net');
      App.ctrl = guestCtrl({ mode, code, name: SET.name });
      App.ctrl.save();
      showLobbyGuest();
    };
  }
  if ($('#nJoinW')) $('#nJoinW').onclick = () => { if (!needName()) return; wifiGuestJoin(null); };
}

function netResume() {
  const s = store.get('net', null);
  if (!s) { showMenu(); return; }
  if (s.role === 'host') {
    App.ctrl = hostCtrl({ mode: s.mode, code: s.code, saved: s });
    if (s.mode === 'wifi' && s.members.length) setTimeout(() => toast('Соедините устройства заново: Меню → Игроки', 4000), 600);
    if (s.G) App.update(); else showLobbyHost();
  } else {
    if (s.mode === 'wifi') { wifiGuestJoin(s); return; }
    App.ctrl = guestCtrl({ mode: s.mode, code: s.code, name: s.name || SET.name, saved: s });
    if (s.v) App.update(); else showLobbyGuest();
  }
}

function netStatusHTML(c) {
  if (c.mode === 'wifi') {
    if (c.kind === 'host') { const n = c.T.links.filter((L) => L.open).length; return `<span class="netst"><i class="dot${n ? '' : ' wait'}"></i>Wi‑Fi: соединений ${n}</span>`; }
    return `<span class="netst"><i class="dot${c.T.online() ? '' : ' off'}"></i>${c.T.online() ? 'Wi‑Fi: связь есть' : 'Wi‑Fi: нет связи'}</span>`;
  }
  const on = c.T.online();
  return `<span class="netst"><i class="dot${on ? '' : ' off'}"></i>${on ? 'Интернет: связь есть' : 'Интернет: соединяюсь…'}</span>`;
}

function showLobbyHost() {
  const c = App.ctrl;
  if (!c || c.kind !== 'host') return;
  if (c.G) { App.update(); return; }
  const wifi = c.mode === 'wifi';
  const free = MAX_GUESTS - c.members.length;
  if (c.nb > free) c.nb = free;
  const el = reshow('lobby', `<div class="page"><div class="wrap">
    <div class="topbar">${BACK}<h1>${wifi ? 'По Wi‑Fi' : 'Комната'}</h1>${netStatusHTML(c)}</div>
    ${wifi ? '' : `<div class="panel"><p class="hint center">Код комнаты — назовите его остальным</p><div class="code">${esc(c.code)}</div></div>`}
    <div class="panel"><h2>За столом</h2><div class="plist">
      <div class="pli"><i class="dot"></i><b>${esc(SET.name || 'Хозяин')}</b><span class="tag">вы, хозяин</span></div>
      ${c.members.map((m) => `<div class="pli"><i class="dot${Date.now() - m.last > NET_OFF_MS ? ' off' : ''}"></i><b>${esc(m.name)}</b><span class="tag">${Date.now() - m.last > NET_OFF_MS ? 'нет связи' : 'за столом'}</span></div>`).join('')}
    </div>
    ${wifi ? (free > 0 ? '<button class="btn sec wide" id="lbAdd">Добавить игрока по QR-коду</button>' : '') : '<p class="hint">Остальные: «По интернету» → код → «Войти по коду».</p>'}</div>
    <div class="panel">
      <div class="field"><label>Ботов</label>${segHTML('lbNb', [0, 1, 2, 3].filter((x) => x <= free).map((x) => [x, String(x)]), c.nb)}</div>
      ${c.nb ? `<div class="field"><label>Боты</label>${segHTML('lbLvl', LVL_CHOICE, c.lvl)}</div>` : ''}
      <div class="field"><label>Колода</label>${segHTML('lbSize', [[36, '36 карт'], [52, '52 карты']], c.size)}</div>
    </div>
    <div class="mbtns"><button class="btn" id="lbGo">Начать партию</button><button class="btn ghost" id="lbClose">Закрыть игру</button></div>
  </div></div>`);
  if (!el) return;
  onBack(el, () => { c.leave(); showMenu(); });
  bindSeg('lbNb', (v) => { c.nb = +v; c.save(); c.lobbyOut(); showLobbyHost(); });
  bindSeg('lbLvl', (v) => { c.lvl = +v; c.save(); c.lobbyOut(); });
  bindSeg('lbSize', (v) => { c.size = +v; c.save(); c.lobbyOut(); });
  $('#lbGo').onclick = () => c.start();
  $('#lbClose').onclick = () => { c.finish(); showMenu(); };
  if ($('#lbAdd')) $('#lbAdd').onclick = () => wifiHostAdd(c);
}

function showLobbyGuest() {
  const c = App.ctrl;
  if (!c || c.kind !== 'guest') return;
  if (c.v && DECK.ready) { App.update(); return; }
  const l = c.lobby;
  const deckNote = DECK.ready ? '' : `<p class="hint">${c.mode === 'wifi' ? 'Жду колоду от хозяина…' : 'Колода не открыта на этом устройстве.'}</p>`;
  const el = reshow('lobby', `<div class="page"><div class="wrap">
    <div class="topbar">${BACK}<h1>${c.mode === 'wifi' ? 'По Wi‑Fi' : 'Комната ' + esc(c.code)}</h1>${netStatusHTML(c)}</div>
    <div class="panel">${l ? `<h2>За столом</h2><div class="plist"><div class="pli"><i class="dot"></i><b>${esc(l.host)}</b><span class="tag">хозяин</span></div>${l.members.map((n) => `<div class="pli"><i class="dot"></i><b>${esc(n)}</b><span class="tag">${n === c.name ? 'вы' : ''}</span></div>`).join('')}</div>`
    + `<p class="hint">Колода ${l.size} ${plural(l.size, 'карта', 'карты', 'карт')}${l.nb ? `, ботов: ${l.nb}` : ''}. Ждём, когда хозяин начнёт.</p>`
    : `<p>Соединяюсь с хозяином…</p><p class="hint">${c.mode === 'wifi' ? 'Оба устройства должны быть в одной сети Wi‑Fi.' : 'Проверьте код комнаты: у хозяина комната должна быть открыта.'}</p>`}${deckNote}</div>
    <div class="mbtns"><button class="btn sec" id="lgLeave">Выйти</button></div>
  </div></div>`);
  if (!el) return;
  onBack(el, () => { c.leave(); DECK.ready ? showMenu() : showLock(showMenu); });
  $('#lgLeave').onclick = () => { c.finish(); DECK.ready ? showMenu() : showLock(showMenu); };
}

function hostPlayersSheet(c) {
  const G = c.G;
  const rows = c.members.map((m) => {
    const P = G.players[m.pid];
    const off = Date.now() - m.last > NET_OFF_MS;
    const st = P.conv ? 'за него играет бот' : P.place ? 'вышел' : off ? 'нет связи' : 'играет';
    return `<div class="pli"><i class="dot${off && !P.conv ? ' off' : ''}"></i><b>${esc(m.name)}</b><span class="tag">${st}</span>${!P.place && !P.conv && G.phase === 'play' ? `<button class="btn sec sm" data-bot="${m.pid}">Ботом</button>` : ''}</div>`;
  }).join('');
  const s = openSheet(`<h2>Игроки</h2>${netStatusHTML(c)}<div class="plist">${rows || '<p class="hint">Других игроков нет.</p>'}</div>`
    + '<p class="hint">«Ботом» — если игрок пропал: за него будет ходить бот. Вернётся — снова будет играть сам.</p>'
    + (c.mode === 'wifi' ? '<button class="btn sec wide" id="psWifi">Соединить игрока по QR-коду</button>' : '')
    + '<div class="acts"><button class="btn sec" data-close>Закрыть</button></div>');
  $$('[data-bot]', s.el).forEach((b) => b.addEventListener('click', () => { s.close(); c.toBot(+b.dataset.bot); }));
  if ($('#psWifi')) $('#psWifi').onclick = () => { s.close(); wifiHostAdd(c); };
}

// ---------- Wi‑Fi: QR-коды и камера ----------
function loadScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[data-src="${src}"]`)) { res(); return; }
    const s = document.createElement('script');
    s.src = src; s.dataset.src = src; s.onload = () => res(); s.onerror = () => rej(new Error('нет файла ' + src));
    document.head.appendChild(s);
  });
}
async function qrSvg(text) {
  await loadScript('vendor-qr.js');
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 4, w = n + 2 * m;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + m} ${y + m}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${w}" shape-rendering="crispEdges" role="img" aria-label="QR-код"><rect width="${w}" height="${w}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
function camOpen(box, onText) {
  const st = { stream: null, stop: false };
  const v = document.createElement('video');
  v.setAttribute('playsinline', ''); v.muted = true; v.autoplay = true; v.className = 'cam';
  const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
  const BD = typeof BarcodeDetector === 'function' ? (() => { try { return new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { return null; } })() : null;
  const end = () => { st.stop = true; if (st.stream) for (const t of st.stream.getTracks()) t.stop(); st.stream = null; };
  const read = (img) => { const f = typeof jsQR === 'function' ? jsQR : (window.jsQR && window.jsQR.default); const r = f ? f(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' }) : null; return r ? r.data : ''; };
  const tick = async () => {
    if (st.stop) return;
    if (!box.isConnected) { end(); return; }
    if (v.readyState >= 2 && v.videoWidth) {
      let txt = '';
      try {
        if (BD) { const r = await BD.detect(v); txt = r && r[0] ? r[0].rawValue : ''; }
        if (!txt) { const k = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight)); cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k); cx.drawImage(v, 0, 0, cv.width, cv.height); txt = read(cx.getImageData(0, 0, cv.width, cv.height)); }
      } catch (e) { /* кадр не прочитался */ }
      if (txt && txt.startsWith(P2P.TAG + '|') && !st.stop) { end(); onText(txt); return; }
    }
    setTimeout(tick, 150);
  };
  (async () => {
    try {
      await loadScript('vendor-jsqr.js').catch(() => {});
      st.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (st.stop) { end(); return; }
      v.srcObject = st.stream; box.innerHTML = ''; box.appendChild(v); await v.play().catch(() => {});
      tick();
    } catch (e) {
      box.innerHTML = `<p class="hint">Камера ${e && e.name === 'NotAllowedError' ? 'не разрешена' : 'недоступна'}. Можно передать код текстом — ниже.</p>`;
    }
  })();
  return { stop: end };
}
async function camWarm() { try { return await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); } catch (e) { return null; } }
const stopStream = (s) => { if (s) for (const t of s.getTracks()) t.stop(); };
const WIFI_HELP = '<p class="hint">Оба устройства — в одной сети Wi‑Fi, интернет не нужен. Не соединяется — значит, эта сеть не пускает устройства друг к другу (так бывает в гостевых сетях): включите режим модема на одном телефоне и подключите к нему второе устройство.</p>';

function copyText(text) {
  if (navigator.share) { navigator.share({ text }).catch(() => {}); return; }
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Скопировано'), () => toast('Не удалось скопировать'));
}

// хозяин: приглашение → ответ гостя → связь
async function wifiHostAdd(c) {
  const s = openSheet(`<h2>Игрок по Wi‑Fi</h2><div id="wBox"><p>Готовлю код… Если спросит про камеру — разрешите: ею вы прочитаете ответ второго устройства.</p></div>${WIFI_HELP}<div class="acts"><button class="btn sec" data-close>Закрыть</button></div>`);
  const box = $('#wBox');
  const warm = await camWarm();
  let L;
  try { L = await P2P.offer(c.code); } catch (e) { stopStream(warm); box.innerHTML = '<p>Браузер не дал открыть соединение.</p>'; return; }
  stopStream(warm);
  if (!s.el.isConnected || App.ctrl !== c) { L.close(); return; }
  c.T.attach(L);
  const qr = await qrSvg(L.text);
  box.innerHTML = `<p><b>1.</b> На втором устройстве: «По Wi‑Fi» → «Присоединиться» — и наведите камеру на этот код.</p><div class="qrbox">${qr}</div>`
    + '<p><b>2.</b> Второе устройство покажет свой код — отсканируйте его.</p><div class="mbtns"><button class="btn" id="wScan">Сканировать ответ</button><button class="btn sec" id="wTxt">Передать текстом</button></div><div id="wCam"></div>';
  const accept = async (text) => {
    try { await L.accept(text); } catch (e) { toast(e.message || 'Это не код-ответ'); return; }
    box.innerHTML = '<p>Соединяю…</p>';
    const t0 = Date.now();
    const timer = setInterval(() => {
      if (L.open) { clearInterval(timer); toast('Устройство подключено'); s.close(); if (App.screen === 'lobby') showLobbyHost(); return; }
      if (L.closed || Date.now() - t0 > 25000) { clearInterval(timer); if (s.el.isConnected) box.innerHTML = `<p>Не соединились${L.why ? ': ' + esc(L.why) : ''}. Проверьте, что оба устройства в одной сети Wi‑Fi, и попробуйте снова.</p>`; }
    }, 300);
  };
  $('#wScan').onclick = () => { camOpen($('#wCam'), accept); };
  $('#wTxt').onclick = () => {
    $('#wCam').innerHTML = `<p class="hint">Отправьте этот текст второму устройству, а его ответ вставьте ниже.</p><textarea class="codein" readonly>${esc(L.text)}</textarea><button class="btn sec" id="wCopy">Поделиться кодом</button><textarea class="codein" id="wIn" placeholder="Вставьте ответ"></textarea><button class="btn" id="wOk">Соединить</button>`;
    $('#wCopy').onclick = () => copyText(L.text);
    $('#wOk').onclick = () => accept($('#wIn').value);
  };
}

// гость: сканировать приглашение → показать ответ → связь (и ключ колоды, если её ещё нет)
async function wifiGuestJoin(saved, fromLock) {
  const back = () => { if (cam) cam.stop(); if (App.ctrl && App.ctrl.kind === 'guest') App.ctrl.finish(); if (fromLock || !DECK.ready) showLock(showMenu); else showMenu(); };
  // свой экран, не «lobby»: лобби обновляется по таймеру и стёрло бы QR-код, пока хозяин его сканирует
  const el = show('wjoin', `<div class="page"><div class="wrap"><div class="topbar">${BACK}<h1>Присоединиться</h1></div>
    ${SET.name ? '' : '<div class="panel"><div class="field"><label for="wjName">Ваше имя</label><input type="text" id="wjName" maxlength="14" placeholder="Как вас назвать" autocomplete="off"></div></div>'}
    <div class="panel" id="wjBox"><p>Наведите камеру на QR-код хозяина (у него: «Добавить игрока по QR-коду»).</p><div id="wjCam"></div>
    <button class="btn sec" id="wjTxt">Вставить код текстом</button></div>${WIFI_HELP}</div></div>`);
  onBack(el, back);
  if ($('#wjName')) $('#wjName').addEventListener('input', (e) => { SET.name = cleanName(e.target.value); saveSettings(); });
  let cam = null;
  const go = async (text) => {
    if (cam) cam.stop();
    const box = $('#wjBox');
    box.innerHTML = '<p>Готовлю ответ…</p>';
    const warm = await camWarm();
    let L;
    try { L = await P2P.answer(text); } catch (e) { stopStream(warm); box.innerHTML = `<p>${esc(e.message || 'Это не код-приглашение')}</p>`; return; }
    stopStream(warm);
    const name = (saved && saved.name) || SET.name || 'Гость';
    const ctrl = guestCtrl({ mode: 'wifi', code: L.code, name, link: L, saved: saved && saved.code === L.code ? saved : null });
    App.ctrl = ctrl;
    ctrl.save();
    const qr = await qrSvg(L.text);
    if (App.ctrl !== ctrl) return;
    box.innerHTML = `<p>Покажите этот код хозяину — пусть нажмёт «Сканировать ответ».</p><div class="qrbox">${qr}</div><button class="btn sec" id="wjShare">Передать текстом</button><p class="hint" id="wjSt">Ждём соединения…</p>`;
    $('#wjShare').onclick = () => copyText(L.text);
    const t0 = Date.now();
    const timer = setInterval(() => {
      if (App.ctrl !== ctrl) { clearInterval(timer); return; }
      if (L.open) { clearInterval(timer); toast('Связь по Wi‑Fi есть'); if (ctrl.v && DECK.ready) App.update(); else showLobbyGuest(); return; }
      if (L.closed || Date.now() - t0 > 60000) { clearInterval(timer); const st = $('#wjSt'); if (st) st.textContent = 'Не соединились. Проверьте, что оба устройства в одной сети Wi‑Fi, и попробуйте снова.'; }
    }, 400);
  };
  cam = camOpen($('#wjCam'), go);
  $('#wjTxt').onclick = () => {
    if (cam) cam.stop();
    $('#wjCam').innerHTML = '<textarea class="codein" id="wjIn" placeholder="Вставьте код хозяина"></textarea><button class="btn" id="wjOk">Дальше</button>';
    $('#wjTxt').remove();
    $('#wjOk').onclick = () => go($('#wjIn').value);
  };
}
