// ===================== БОТЫ =====================
// Бот играет тем же действием act(), что и человек, по одному действию за раз: пульт партии зовёт botStep и выдерживает паузу.
// Пять уровней. slip — доля «промахов»: случайная карта вместо разумной. Чем выше уровень — тем экономнее бьёт и подкидывает, тем лучше помнит вышедшие и взятые карты,
// тем чаще ловит чужое жульничество и тем хитрее жульничает сам (бьёт «похожей» картой той же масти, сбрасывает мелочь в бито).
// Знания бота: только то, что видно за столом (карты, взятые со стола, и ушедшие в бито), и замеченные нарушения.

const BOT_LVL = [null,
  { name: 'Первокурсник', smart: 0, slip: 0.6, cheat: 0.03, see: 0.2, hide: 0.07, think: 1.15 },
  { name: 'Ученик', smart: 1, slip: 0.35, cheat: 0.05, see: 0.35, hide: 0.14, think: 1.05 },
  { name: 'Староста', smart: 2, slip: 0.18, cheat: 0.07, see: 0.5, hide: 0.22, think: 1 },
  { name: 'Профессор', smart: 3, slip: 0.07, cheat: 0.09, see: 0.65, hide: 0.3, think: 0.95 },
  { name: 'Директор', smart: 4, slip: 0, cheat: 0.11, see: 0.8, hide: 0.42, think: 0.9 },
];
const BOT_NAMES = ['Лев', 'Змей', 'Ворон', 'Барсук', 'Феникс', 'Филин', 'Грифон', 'Единорог'];

const cardVal = (c, ts) => rankOf(c) + (suitOf(c) === ts ? 13 : 0);
const newBotMem = () => ({ evn: 0, known: {}, gone: [], judged: [], acc: [], sayAt: 0, cheatRid: -1, next: 0 });

function botLearn(G, pid, B) {
  for (const e of G.ev) {
    if (e.n <= B.evn) continue;
    B.evn = e.n;
    const k = B.known;
    if (e.k === 'take' && e.p !== pid) { k[e.p] = (k[e.p] || []).concat(e.cs); }
    if ((e.k === 'play' || e.k === 'cover' || e.k === 'transfer') && k[e.p]) k[e.p] = k[e.p].filter((c) => c !== e.cs[0]);
    if (e.k === 'bito') B.gone = B.gone.concat(e.cs);
  }
}

// чем можно побить карту: самая дешёвая из подходящих
function cheapestBeat(hand, a, ts) {
  let best = null;
  for (const c of hand) if (beats(c, a, ts) && (!best || cardVal(c, ts) < cardVal(best, ts))) best = c;
  return best;
}

// с чего начать круг
function botLead(G, pid, B, L, rnd) {
  const hand = handOf(G, pid), ts = G.ts;
  if (rnd() < L.slip) {
    const plain = hand.filter((c) => suitOf(c) !== ts);
    const pool = plain.length && rnd() < 0.75 ? plain : hand;
    return pool[Math.floor(rnd() * pool.length)];
  }
  const cnt = {};
  for (const c of hand) cnt[rankOf(c)] = (cnt[rankOf(c)] || 0) + 1;
  const score = (c) => cardVal(c, ts) - (L.smart >= 2 ? 1.6 * (cnt[rankOf(c)] - 1) : 0) + (suitOf(c) === ts && G.deck.length ? 6 : 0);
  return hand.slice().sort((x, y) => score(x) - score(y))[0];
}

// ---- концовка вдвоём: колода пуста, карты соперника известны — точный перебор (с ограничением по числу позиций) ----
// Модель круга: атакующий кладёт по одной карте, отбивающийся кроет или берёт; взял — атакующий может докинуть.
// Значение — для атакующего круга: +1 соперник остаётся дураком, −1 дураком остаётся он, 0 ничья.
function endSearch(lim, ts, budget) {
  const memo = new Map();
  let nodes = 0;
  const reset = () => { nodes = 0; };
  const key = (a, d, t, tk) => a.slice().sort().join(',') + '|' + d.slice().sort().join(',') + '|' + t.map((p) => p.a + (p.d ? '/' + p.d : '')).join(',') + (tk ? '!' : '');
  function roundEnd(a, d, t, took) {
    if (took) {
      const d2 = d.concat(...t.map((p) => (p.d ? [p.a, p.d] : [p.a])));
      if (!a.length) return 1;
      return val(a, d2, [], false);
    }
    if (!a.length && !d.length) return 0;
    if (!a.length) return 1;
    if (!d.length) return -1;
    return -val(d, a, [], false);
  }
  function val(a, d, t, tk) {
    if (++nodes > budget) throw new Error('budget');
    const k = key(a, d, t, tk);
    if (memo.has(k)) return memo.get(k);
    let best;
    const unc = t.filter((p) => !p.d);
    if (unc.length && !tk) {
      // ход отбивающегося: минимизирует
      best = val(a, d, t, true);
      for (const u of unc) {
        for (const c of d) {
          if (best === -1) break;
          if (!beats(c, u.a, ts)) continue;
          const t2 = t.map((p) => (p === u ? { a: p.a, d: c } : p));
          best = Math.min(best, val(a, d.filter((x) => x !== c), t2, false));
        }
      }
    } else if (!t.length) {
      best = -2;
      for (const c of a) { if (best === 1) break; best = Math.max(best, val(a.filter((x) => x !== c), d, [{ a: c, d: null }], false)); }
    } else {
      best = roundEnd(a, d, t, tk);
      const ranks = new Set();
      for (const p of t) { ranks.add(rankOf(p.a)); if (p.d) ranks.add(rankOf(p.d)); }
      if (t.length < lim && unc.length + 1 <= d.length) {
        for (const c of a) {
          if (best === 1) break;
          if (!ranks.has(rankOf(c))) continue;
          best = Math.max(best, val(a.filter((x) => x !== c), d, t.concat([{ a: c, d: null }]), tk));
        }
      }
    }
    memo.set(k, best);
    return best;
  }
  return { val, roundEnd, reset, lim, ts, memo };
}

// ход бота в концовке вдвоём или null (не концовка или перебор слишком велик)
function botEnd(G, pid, B) {
  if (G.deck.length || G.att == null || G.def == null) return null;
  const live = G.players.map((_, i) => i).filter((i) => handOf(G, i).length || G.table.some((p) => p.ap === i || p.dp === i));
  if (live.length !== 2 || !live.includes(pid) || !live.includes(G.att) || !live.includes(G.def)) return null;
  const opp = live[0] === pid ? live[1] : live[0];
  const guess = botGuessHand(G, pid, B, opp);
  if (guess.length !== handOf(G, opp).length) return null; // кто-то сжульничал — карты не сходятся
  const ts = G.ts, lim = Math.min(tableLimit(G), 6);
  const meAtt = G.att === pid;
  const A = meAtt ? handOf(G, pid).slice() : guess, D = meAtt ? guess : handOf(G, pid).slice();
  const t = G.table.map((p) => ({ a: p.a, d: p.d }));
  const tk = G.players[G.def].say === 'take';
  // перебор запоминается между ходами (позиции те же); не уложился — ждём, пока карт станет меньше
  const total = A.length + D.length + t.length * 2;
  if (B.endFail != null && total >= B.endFail) return null;
  let S = B.endS;
  if (!S || S.lim !== lim || S.ts !== ts || S.memo.size > 300000) S = B.endS = endSearch(lim, ts, 40000);
  S.reset();
  try { const mv = endMove(S, meAtt, A, D, t, tk, lim, ts, tableRanks(G)); B.endFail = null; return mv; } catch (e) { B.endFail = total - 1; return null; }
}
function endMove(S, meAtt, A, D, t, tk, lim, ts, ranks) {
  const unc = t.filter((p) => !p.d);
  if (!meAtt) {
    if (!unc.length || tk) return null;
    let best = S.val(A, D, t, true), mv = { t: 'say', s: 'take' };
    for (const u of unc) for (const c of D) {
      if (!beats(c, u.a, ts)) continue;
      const v = S.val(A, D.filter((x) => x !== c), t.map((p) => (p === u ? { a: p.a, d: c } : p)), false);
      if (v < best) { best = v; mv = { t: 'cover', on: u.a, c }; }
    }
    return mv;
  }
  if (unc.length && !tk) return { wait: 1 };
  if (!t.length) {
    let best = -2, mv = null;
    for (const c of A) { const v = S.val(A.filter((x) => x !== c), D, [{ a: c, d: null }], false); if (v > best || (v === best && cardVal(c, ts) < cardVal(mv.c, ts))) { best = v; mv = { t: 'play', c }; } }
    return mv;
  }
  let best = S.roundEnd(A, D, t, tk), mv = tk ? { wait: 1 } : { t: 'bito' };
  if (t.length < lim && unc.length + 1 <= D.length) {
    for (const c of A) {
      if (!ranks.has(rankOf(c))) continue;
      const v = S.val(A.filter((x) => x !== c), D, t.concat([{ a: c, d: null }]), tk);
      if (v > best) { best = v; mv = { t: 'play', c }; }
    }
  }
  return mv;
}

// что, по мнению бота, на руке у соперника: при пустой колоде вдвоём — все невидимые карты
function botGuessHand(G, pid, B, opp) {
  const mine = new Set(handOf(G, pid)), gone = new Set(B.gone.concat(tableCards(G)));
  return makeDeck(G.size).filter((c) => !mine.has(c) && !gone.has(c) && c !== (G.deck.length ? G.trump : ''));
}

function botStep(G, pid, B, now, rnd) {
  rnd = rnd || Math.random;
  if (G.phase !== 'play') return null;
  const P = G.players[pid], L = BOT_LVL[P.bot] || BOT_LVL[3], ts = G.ts;
  botLearn(G, pid, B);

  // ---- ловим чужое жульничество ----
  for (const v of G.vio) {
    if (v.p === pid || B.judged.includes(v.id) || !catchable(G, v)) continue;
    B.judged.push(v.id);
    if (B.judged.length > 200) B.judged.shift();
    const onTable = VIO_TABLE.has(v.k) || v.k === 'bito';
    if (rnd() < (onTable ? L.see : L.hide)) B.acc.push({ at: now + (700 + rnd() * 1900) * (1.25 - L.smart * 0.1), id: v.id, w: v.p, c: VIO_TABLE.has(v.k) ? v.c : null });
  }
  if (B.acc.length && now >= B.acc[0].at) {
    const a = B.acc.shift();
    const v = G.vio.find((x) => x.id === a.id);
    if (v && catchable(G, v)) {
      if (a.c && G.table.some((p) => p.a === a.c || p.d === a.c)) return { t: 'acc', c: a.c };
      return { t: 'acc', w: a.w };
    }
  }

  const hand = handOf(G, pid);
  const owe = owedNow(G);

  // ---- концовка вдвоём: сильные считают точно (с учётом паузы на бито) ----
  if (L.smart >= 2 && !G.deck.length && rnd() >= L.slip) {
    const mv = botEnd(G, pid, B);
    if (mv) {
      if (mv.wait) return null;
      if (mv.t === 'bito' && now - G.at < 1500) return null;
      if (mv.t === 'say') B.sayAt = now;
      return mv;
    }
  }

  // ---- стол пуст: добор и начало круга ----
  if (!G.table.length) {
    if (owe[pid] > 0) return { t: 'draw' };
    // жульничество: лишняя карта, пока колода толстая
    if (hand.length >= HAND && G.deck.length > 8 && B.cheatRid !== G.rid && G.started && rnd() < L.cheat * 0.25) { B.cheatRid = G.rid; return { t: 'draw' }; }
    if (!hand.length) return null;
    let leader = G.att;
    if (!G.started) { if (!drawDone(G)) return null; leader = lowestTrumpHolder(G); if (leader == null) leader = 0; }
    if (leader !== pid) return null;
    if (!drawDone(G) && now - G.at < 9000) return null;
    return { t: 'play', c: botLead(G, pid, B, L, rnd) };
  }

  // посреди круга можно добрать то, что недобрал до его начала
  if (G.open && G.owe[pid] > 0 && G.deck.length) return { t: 'draw' };

  const unc = uncovered(G);
  // ---- отбиваюсь ----
  if (G.def === pid) {
    if (!unc.length) return now - G.at > 6000 ? { t: 'bito' } : null;
    // сказал «беру» — ждёт, пока подкинут (людям — дольше)
    if (P.say === 'take') return now - Math.max(B.sayAt, G.at) > (attackers(G).some((q) => !G.players[q].bot) ? 4500 : 2300) ? { t: 'take' } : null;
    if (!hand.length) { B.sayAt = now; return { t: 'say', s: 'take' }; }
    // перевод
    const r0 = rankOf(G.table[0].a);
    const nd = nextIn(G, pid);
    const canTr = G.table.every((p) => !p.d && rankOf(p.a) === r0) && nd !== pid && G.table.length + 1 <= tableLimit(G) && handOf(G, nd).length >= G.table.length + 1;
    if (canTr) {
      const tr = hand.filter((c) => rankOf(c) === r0).sort((x, y) => cardVal(x, ts) - cardVal(y, ts))[0];
      if (tr) {
        const cheapTr = suitOf(tr) !== ts || !G.deck.length;
        const want = L.smart === 0 ? rnd() < 0.3 : L.smart <= 2 ? cheapTr && rnd() < 0.55 : cheapTr;
        if (want) return { t: 'play', c: tr };
      }
    }
    const pair = unc[0];
    let b = cheapestBeat(hand, pair.a, ts);
    if (b) {
      if (rnd() < L.slip) { const all = hand.filter((c) => beats(c, pair.a, ts)); b = all[Math.floor(rnd() * all.length)]; }
      return { t: 'cover', on: pair.a, c: b };
    }
    // нечем бить: жульничество или «беру»
    if (B.cheatRid !== G.rid && rnd() < L.cheat * 2.5) {
      B.cheatRid = G.rid;
      if (L.smart >= 2 && unc.length === G.table.length && unc.length <= 2 && rnd() < 0.25) return { t: 'bito' };
      // хитрые — той же мастью и чуть младше (похоже на правду), простые — любой мелочью
      const same = hand.filter((c) => suitOf(c) === suitOf(pair.a)).sort((x, y) => rankOf(y) - rankOf(x));
      const fake = L.smart >= 2 && same.length ? same[0] : hand.slice().sort((x, y) => cardVal(x, ts) - cardVal(y, ts))[0];
      return { t: 'cover', on: pair.a, c: fake };
    }
    B.sayAt = now;
    return { t: 'say', s: 'take' };
  }

  // ---- подкидываю ----
  if (attackers(G).includes(pid)) {
    const dp = G.players[G.def];
    const taking = dp && dp.say === 'take';
    const room = Math.min(tableLimit(G) - G.table.length, handOf(G, G.def).length - unc.length);
    const ranks = tableRanks(G);
    if (room > 0 && (taking || !unc.length || (pid === G.att && L.smart >= 1 && G.table.every((p) => rankOf(p.a) === rankOf(G.table[0].a))))) {
      const endgame = !G.deck.length;
      const lim = taking ? (L.smart >= 2 ? 13 : 14) : endgame ? (L.smart >= 3 ? 13 : 14) : L.smart >= 2 ? 10 : 12;
      const cand = hand.filter((c) => ranks.has(rankOf(c)) && (suitOf(c) !== ts || endgame || L.smart === 0) && rankOf(c) <= lim)
        .sort((x, y) => cardVal(x, ts) - cardVal(y, ts));
      const go = L.smart === 0 ? rnd() < 0.5 : true;
      if (cand.length && go && (unc.length === 0 || taking || rankOf(cand[0]) === rankOf(G.table[0].a))) return { t: 'play', c: cand[0] };
      // жульничество: подкинуть мелочь не того достоинства, пока отбивающийся занят
      if (!taking && unc.length && B.cheatRid !== G.rid && rnd() < L.cheat * 0.35) {
        const junk = hand.filter((c) => !ranks.has(rankOf(c)) && suitOf(c) !== ts).sort((x, y) => rankOf(x) - rankOf(y))[0];
        if (junk) { B.cheatRid = G.rid; return { t: 'play', c: junk }; }
      }
    }
    // всё покрыто, подкидывать нечего — бито (начавший круг)
    if (!unc.length && pid === G.att) {
      const humans = attackers(G).some((q) => !G.players[q].bot);
      if (now - G.at > (humans ? 2800 : 1500)) {
        if (L.smart >= 2 && B.cheatRid !== G.rid && G.deck.length > 4 && rnd() < L.cheat * 0.8) {
          const low = hand.filter((c) => suitOf(c) !== ts).sort((x, y) => rankOf(x) - rankOf(y))[0];
          if (low) { B.cheatRid = G.rid; return { t: 'dump', c: low }; }
        }
        return { t: 'bito' };
      }
    }
  }
  return null;
}

// пауза перед следующим действием бота
function botDelay(a, P, rnd) {
  rnd = rnd || Math.random;
  const L = BOT_LVL[P.bot] || BOT_LVL[3];
  if (!a) return 260;
  if (a.t === 'draw') return 260 + rnd() * 180;
  if (a.t === 'acc') return 400;
  if (a.t === 'say') return 300;
  return (650 + rnd() * 650) * L.think;
}
