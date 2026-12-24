// ===================== ЗВУК =====================
// Все звуки синтезируются в самой игре (Web Audio): файлов нет, сайт не тяжелеет.
// Звуки карт: шлепок по столу, шорох из колоды, бито. Включаются первым касанием (так требуют браузеры). На iPhone звук подчиняется переключателю «Без звука»
// (тип сессии «ambient»: не прерывает музыку и подкасты). Выключить — «Настройки → Звук».

const SND = { ctx: null, out: null, noise: null, last: {} };

function sndCtx() {
  if (SND.ctx) return SND.ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'ambient';
  } catch (e) { /* старый Safari */ }
  try {
    const ctx = new AC();
    const out = ctx.createGain();
    out.gain.value = 0.55;
    // мягкий ограничитель: много звуков сразу не хрипят
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 6;
    out.connect(comp); comp.connect(ctx.destination);
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    SND.ctx = ctx; SND.out = out; SND.noise = buf;
  } catch (e) { return null; }
  return SND.ctx;
}
function sndUnlock() {
  if (SET.sound === false) return;
  const ctx = sndCtx();
  if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
}
document.addEventListener('pointerdown', sndUnlock, true);
document.addEventListener('keydown', sndUnlock, true);

// тон: частота (можно со скольжением к f2), длительность, форма волны, громкость, задержка
function tone(f, dur, o) {
  o = o || {};
  const ctx = SND.ctx, t0 = ctx.currentTime + (o.at || 0);
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.type = o.type || 'sine';
  osc.frequency.setValueAtTime(f, t0);
  if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t0 + dur);
  if (o.det) osc.detune.value = o.det;
  const v = o.vol == null ? 0.3 : o.vol, a = o.att || 0.005;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(v, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g); g.connect(SND.out);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}
// шум через фильтр: шорох, удар, свист, треск
function hiss(dur, o) {
  o = o || {};
  const ctx = SND.ctx, t0 = ctx.currentTime + (o.at || 0);
  const src = ctx.createBufferSource();
  src.buffer = SND.noise;
  src.playbackRate.value = o.rate || 1;
  const flt = ctx.createBiquadFilter();
  flt.type = o.ft || 'bandpass';
  flt.frequency.setValueAtTime(o.f || 1200, t0);
  if (o.f2) flt.frequency.exponentialRampToValueAtTime(o.f2, t0 + dur);
  flt.Q.value = o.q || 1;
  const g = ctx.createGain();
  const v = o.vol == null ? 0.3 : o.vol, a = o.att || 0.004;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(v, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(flt); flt.connect(g); g.connect(SND.out);
  src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.02);
}
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12); // номер ноты MIDI → частота

// карты не звучат одинаково: каждый раз чуть другая высота (±8 %) и громкость (±15 %)
const some = (k) => 1 - k + Math.random() * 2 * k;

const SFX = {
  // карта легла на стол
  card() { const f = some(0.08), v = some(0.15); hiss(0.05, { f: 2400 * f, q: 1.4, vol: 0.22 * v }); tone(170 * f, 0.07, { f2: 90 * f, vol: 0.18 * v }); },
  // покрыли: чуть звонче
  cover() { const f = some(0.08), v = some(0.15); hiss(0.05, { f: 3000 * f, q: 1.6, vol: 0.22 * v }); tone(220 * f, 0.08, { f2: 110 * f, vol: 0.16 * v }); },
  // карта из колоды
  draw() { const f = some(0.08); hiss(0.09, { f: 1800 * f, f2: 4200 * f, q: 1.8, vol: 0.12 * some(0.15) }); },
  // перемешали
  shuffle() { for (let i = 0; i < 7; i++) hiss(0.05, { f: 2000 + (i % 3) * 600, q: 2, vol: 0.1, at: i * 0.045 }); },
  // стол ушёл в бито: шорох, а когда стопка долетела — мягкий глухой хлопок
  bito() {
    const f = some(0.08), v = some(0.15), at = DUR() / 1000 + 0.05;
    hiss(0.32, { f: 900 * f, f2: 2600 * f, q: 0.9, vol: 0.2 * v });
    hiss(0.09, { ft: 'lowpass', f: 620 * f, q: 0.6, vol: 0.3 * v, at }); tone(118 * f, 0.13, { f2: 62 * f, vol: 0.2 * v, at });
  },
  // забрали стол
  take() { for (let i = 0; i < 3; i++) hiss(0.08, { f: 1500 - i * 200, q: 1.2, vol: 0.16, at: i * 0.06 }); tone(150, 0.15, { f2: 80, vol: 0.12, at: 0.12 }); },
  // «Беру»
  say() { tone(NOTE(67), 0.12, { type: 'triangle', vol: 0.1 }); tone(NOTE(64), 0.18, { type: 'triangle', vol: 0.1, at: 0.09 }); },
  // карту взяли в руку, забрали со стола
  pick() { tone(660, 0.05, { type: 'triangle', vol: 0.07 }); },
  no() { tone(220, 0.16, { type: 'square', vol: 0.04 }); },
  win() { [72, 76, 79, 84].forEach((n, i) => tone(NOTE(n), i === 3 ? 0.8 : 0.2, { type: 'triangle', vol: 0.13, at: i * 0.11 })); },
  lose() { [67, 63, 60].forEach((n, i) => tone(NOTE(n), i === 2 ? 0.8 : 0.25, { type: 'triangle', vol: 0.12, at: i * 0.16 })); },
};

// sfx('card') — сыграть звук (не чаще раза в 45 мс одного и того же)
function sfx(name) {
  if (SET.sound === false) return;
  const ctx = SND.ctx;
  if (!ctx || ctx.state !== 'running' || !SFX[name]) return;
  const now = performance.now();
  if (now - (SND.last[name] || 0) < 45) return;
  SND.last[name] = now;
  try { SFX[name](); } catch (e) { /* звук не главное */ }
}
