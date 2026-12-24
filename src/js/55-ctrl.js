// ===================== ПУЛЬТ ПАРТИИ =====================
// Партия с ботами живёт на этом устройстве (hpd:solo) и сохраняется после каждого действия.
// Боты ходят тем же act(), что и люди; пауза между их действиями — botDelay. Память ботов не сохраняется:
// после перезапуска они «забывают» увиденное (как человек, отошедший от стола).

function botLoop(c, onChange) {
  return setInterval(() => {
    const G = c.G;
    if (!G || G.phase !== 'play' || R.drag) return;
    const now = Date.now();
    let changed = false;
    for (let pid = 0; pid < G.players.length; pid++) {
      const P = G.players[pid];
      if (!P.bot) continue;
      const B = c.mem[pid] || (c.mem[pid] = newBotMem());
      if (B.next > now) continue;
      let a = null;
      try { a = botStep(G, pid, B, now); } catch (e) { a = null; }
      if (a) { const r = act(G, pid, a); if (r.ok) changed = true; }
      B.next = now + botDelay(a, P);
      if (G.phase !== 'play') break;
    }
    if (changed) onChange();
  }, 110);
}

function soloPlayers(opp, lvl) {
  const names = BOT_NAMES.slice();
  shuffleWith({ rs: newSeed() }, names);
  const players = [{ name: SET.name || 'Вы', bot: 0 }];
  for (let i = 0; i < opp; i++) players.push({ name: names[i], bot: lvl });
  return players;
}

function soloCtrl(G) {
  const c = { kind: 'solo', G, mem: {} };
  c.view = () => viewFor(c.G, 0);
  c.gid = () => 'solo-' + c.G.seed;
  c.act = (a) => { const r = act(c.G, 0, a); c.save(); App.update(); return r; };
  c.save = () => { store.set('solo', c.G); };
  c.loop = botLoop(c, () => { c.save(); App.update(); });
  c.again = () => {
    const ps = c.G.players.map((p) => ({ name: p.bot ? p.name : SET.name || 'Вы', bot: p.bot }));
    c.G = newGame({ players: ps, size: c.G.size });
    c.mem = {};
    c.save();
    sfx('shuffle');
    App.update();
  };
  c.leave = () => { clearInterval(c.loop); c.save(); if (App.ctrl === c) App.ctrl = null; };
  c.finish = () => { clearInterval(c.loop); if (c.G.phase === 'over') store.del('solo'); else c.save(); if (App.ctrl === c) App.ctrl = null; };
  return c;
}
function startSolo() {
  const G = newGame({ players: soloPlayers(+SET.opp, +SET.lvl), size: +SET.size });
  store.set('solo', G);
  App.ctrl = soloCtrl(G);
  sfx('shuffle');
  App.update();
}
function resumeSolo() {
  const G = store.get('solo', null);
  if (!gameOk(G) || G.phase === 'over') return false;
  App.ctrl = soloCtrl(G);
  App.update();
  return true;
}

// перерисовать то, что показывает пульт
App.update = () => {
  const c = App.ctrl;
  if (!c) return;
  if (App.screen === 'rules') return;   // правила, открытые из партии: стол дорисуем, когда их закроют
  const v = c.view();
  if (!v) { if (c.waitScreen) c.waitScreen(); return; }
  if (!DECK.ready) { if (c.waitScreen) c.waitScreen(); return; }
  if (sheetOpen() && App.screen !== 'game') closeSheet();
  renderGame(v);
};
