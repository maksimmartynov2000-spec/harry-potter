// ===================== ИГРА ПО WI‑FI БЕЗ ИНТЕРНЕТА =====================
// Как в «Претендентах»: устройства в одной сети Wi‑Fi соединяются напрямую (WebRTC, канал данных), без серверов.
// Знакомятся через QR-код: хозяин показывает код-приглашение, гость его сканирует и показывает код-ответ,
// хозяин сканирует ответ. В коде только то, что нужно для связи (имя и пароль соединения, отпечаток ключа, адреса
// устройства в сети) — полное описание соединения (SDP) собирается обратно на месте, поэтому QR-код маленький.
// Гостей может быть несколько (до трёх): у хозяина своё соединение с каждым (звезда).
// По каналу идут те же сообщения, что и через MQTT-брокеры (Net.encode / Net.decode), — игра не замечает разницы.
const P2P = (() => {
  const available = () => typeof RTCPeerConnection === 'function';
  const TAG = 'HPD1';
  const GATHER_MS = 3000;   // сколько ждать адресов устройства
  const CHUNK = 15000;      // большие сообщения режем на куски (у Safari и Chrome предел ~256 КБ, берём с запасом)

  // ---------- код-приглашение и код-ответ ----------
  const b64 = (u8) => btoa(String.fromCharCode(...u8)).replace(/=+$/, '');
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  function parseSdp(sdp) {
    const g = (re) => { const m = sdp.match(re); return m ? m[1].trim() : ''; };
    const fp = g(/a=fingerprint:(\S+ [0-9A-Fa-f:]+)/);
    const [alg, hex] = fp.split(' ');
    const cands = [];
    for (const m of sdp.matchAll(/a=candidate:\S+ (\d) (udp|UDP) \d+ (\S+) (\d+) typ host/g)) {
      if (m[1] !== '1') continue;
      const ip = m[3];
      if (/^(127\.|::1$|169\.254\.)/.test(ip) || /^fe80:/i.test(ip)) continue; // петля и «самоназначенные» адреса — мимо
      if (!cands.some(c => c[0] === ip)) cands.push([ip, m[4]]);
    }
    // сначала IPv4 и имена .local, потом IPv6; не больше 6 адресов — код остаётся маленьким
    cands.sort((a, b) => (a[0].includes(':') ? 1 : 0) - (b[0].includes(':') ? 1 : 0));
    return { u: g(/a=ice-ufrag:(\S+)/), p: g(/a=ice-pwd:(\S+)/), alg: (alg || 'sha-256').toLowerCase(), fp: hex ? b64(Uint8Array.from(hex.split(':'), (x) => parseInt(x, 16))) : '', s: g(/a=setup:(\S+)/), mid: g(/a=mid:(\S+)/) || '0', c: cands.slice(0, 6) };
  }
  // HPD1|o|КОД|ufrag|pwd|отпечаток|setup|mid|адрес/порт;адрес/порт[|алгоритм]
  function pack(kind, code, d) {
    const parts = [TAG, kind, code, d.u, d.p, d.fp, d.s, d.mid, d.c.map(c => c[0] + '/' + c[1]).join(';')];
    if (d.alg !== 'sha-256') parts.push(d.alg);
    return parts.join('|');
  }
  function unpack(text) {
    const s = String(text || '').trim().replace(/\s+/g, '');
    const p = s.split('|');
    if (p[0] !== TAG || (p[1] !== 'o' && p[1] !== 'a') || p.length < 9) return null;
    const c = p[8] ? p[8].split(';').map(x => { const i = x.lastIndexOf('/'); return [x.slice(0, i), x.slice(i + 1)]; }).filter(x => x[0] && /^\d+$/.test(x[1])) : [];
    try { unb64(p[5]); } catch (e) { return null; }
    return { kind: p[1], code: p[2], u: p[3], p: p[4], fp: p[5], s: p[6] || 'actpass', mid: p[7] || '0', c, alg: p[9] || 'sha-256' };
  }
  function buildSdp(d) {
    const hex = [...unb64(d.fp)].map(x => x.toString(16).padStart(2, '0').toUpperCase()).join(':');
    return ['v=0', `o=- ${Date.now()} 2 IN IP4 127.0.0.1`, 's=-', 't=0 0', `a=group:BUNDLE ${d.mid}`, 'a=msid-semantic: WMS',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
      `a=ice-ufrag:${d.u}`, `a=ice-pwd:${d.p}`, 'a=ice-options:trickle', `a=fingerprint:${d.alg} ${hex}`,
      `a=setup:${d.s}`, `a=mid:${d.mid}`, 'a=sctp-port:5000', 'a=max-message-size:262144', ''].join('\r\n');
  }
  const cand = (d, c, i) => ({ candidate: `candidate:${i + 1} 1 udp ${2122260223 - i * 256} ${c[0]} ${c[1]} typ host generation 0 ufrag ${d.u}`, sdpMid: d.mid, sdpMLineIndex: 0 });

  function gather(pc) {
    return new Promise((res) => {
      if (pc.iceGatheringState === 'complete') return res();
      const t = setTimeout(res, GATHER_MS);
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
    });
  }

  // ---------- соединение ----------
  class Link {
    constructor(code) {
      this.code = code; this.pc = new RTCPeerConnection({ iceServers: [] }); this.dc = null; this.open = false; this.closed = false;
      this.onmsg = null; this.onstate = null; this.parts = new Map(); this.why = '';
      this.pc.addEventListener('connectionstatechange', () => {
        const st = this.pc.connectionState;
        if (st === 'failed' || st === 'closed') this.down(st === 'failed' ? 'не удалось соединиться' : '');
      });
    }
    wire(dc) {
      this.dc = dc; dc.binaryType = 'arraybuffer';
      dc.onopen = () => { this.open = true; this.fire(); };
      dc.onclose = () => this.down('связь прервалась');
      dc.onmessage = (e) => { if (typeof e.data !== 'string') this.feed(new Uint8Array(e.data)); };
      if (dc.readyState === 'open') { this.open = true; this.fire(); }
    }
    fire() { if (this.onstate) try { this.onstate(this); } catch (e) { /* ignore */ } }
    down(why) { if (this.closed) return; const was = this.open; this.open = false; this.closed = true; this.why = why || ''; try { this.pc.close(); } catch (e) { /* ignore */ } if (was || why) this.fire(); }
    // кадр: [0] + сообщение целиком, или [1, id(4), номер(2), всего(2)] + кусок
    send(bytes) {
      if (!this.open || !this.dc || this.dc.readyState !== 'open') return false;
      try {
        if (bytes.length <= CHUNK) { const f = new Uint8Array(bytes.length + 1); f[0] = 0; f.set(bytes, 1); this.dc.send(f); return true; }
        const id = crypto.getRandomValues(new Uint8Array(4)), n = Math.ceil(bytes.length / CHUNK);
        for (let i = 0; i < n; i++) {
          const part = bytes.subarray(i * CHUNK, (i + 1) * CHUNK), f = new Uint8Array(part.length + 9);
          f[0] = 1; f.set(id, 1); f[5] = i >> 8; f[6] = i & 255; f[7] = n >> 8; f[8] = n & 255; f.set(part, 9);
          this.dc.send(f);
        }
        return true;
      } catch (e) { return false; }
    }
    feed(f) {
      if (!f.length || !this.onmsg) return;
      if (f[0] === 0) { this.onmsg(f.subarray(1)); return; }
      if (f[0] !== 1 || f.length < 9) return;
      const id = String([...f.subarray(1, 5)]), i = (f[5] << 8) | f[6], n = (f[7] << 8) | f[8];
      let e = this.parts.get(id); if (!e) { e = { n, got: 0, bits: new Array(n) }; this.parts.set(id, e); if (this.parts.size > 8) this.parts.delete(this.parts.keys().next().value); }
      if (!e.bits[i]) { e.bits[i] = f.slice(9); e.got++; }
      if (e.got === e.n) { this.parts.delete(id); let len = 0; for (const b of e.bits) len += b.length; const out = new Uint8Array(len); let o = 0; for (const b of e.bits) { out.set(b, o); o += b.length; } this.onmsg(out); }
    }
    close() { this.down(''); }
  }

  // хозяин: приглашение → (гость отвечает) → accept(ответ)
  async function offer(code) {
    const L = new Link(code);
    L.wire(L.pc.createDataChannel('hp-durak', { ordered: true }));
    await L.pc.setLocalDescription(await L.pc.createOffer());
    await gather(L.pc);
    const d = parseSdp(L.pc.localDescription.sdp);
    L.text = pack('o', code, d); L.ncand = d.c.length;
    L.accept = async (text) => {
      const a = unpack(text);
      if (!a || a.kind !== 'a') throw new Error('Это не код-ответ игры');
      await L.pc.setRemoteDescription({ type: 'answer', sdp: buildSdp(a) });
      for (let i = 0; i < a.c.length; i++) await L.pc.addIceCandidate(cand(a, a.c[i], i)).catch(() => {});
      await L.pc.addIceCandidate(null).catch(() => {});
    };
    return L;
  }
  // гость: приглашение → ответ (его показать хозяину)
  async function answer(text) {
    const o = unpack(text);
    if (!o || o.kind !== 'o') throw new Error('Это не код-приглашение игры');
    const L = new Link(o.code);
    L.pc.addEventListener('datachannel', (e) => L.wire(e.channel));
    await L.pc.setRemoteDescription({ type: 'offer', sdp: buildSdp(o) });
    for (let i = 0; i < o.c.length; i++) await L.pc.addIceCandidate(cand(o, o.c[i], i)).catch(() => {});
    await L.pc.addIceCandidate(null).catch(() => {});
    await L.pc.setLocalDescription(await L.pc.createAnswer());
    await gather(L.pc);
    const d = parseSdp(L.pc.localDescription.sdp);
    L.text = pack('a', o.code, d); L.ncand = d.c.length; L.peerCand = o.c.length;
    return L;
  }

  // ---------- комната поверх соединения: тот же вид, что у Net.room ----------
  // соединение можно заменить (attach) — «Соединить заново по Wi‑Fi» после обрыва или перезапуска игры
  function room(code, role, me, onMsg, onStatus) {
    const tag = Net.rid(6), seen = new Set(), seenQ = [], pend = [];
    let k = 0, link = null, wq = Promise.resolve(), rq = Promise.resolve();
    const status = () => { if (onStatus) try { onStatus(link && link.open ? 1 : 0, 1); } catch (e) { /* ignore */ } };
    const flush = () => { while (pend.length && link && link.open) { if (!link.send(pend[0])) break; pend.shift(); } };
    const r = {
      code, p2p: true,
      get link() { return link; },
      attach(L) {
        if (link && link !== L) { link.onmsg = null; link.onstate = null; link.close(); }
        link = L;
        L.onmsg = (bytes) => {
          rq = rq.then(() => Net.decode(bytes)).then(m => {
            if (!m || typeof m !== 'object' || !m.mid || seen.has(m.mid)) return;
            seen.add(m.mid); seenQ.push(m.mid); if (seenQ.length > 1500) seen.delete(seenQ.shift());
            onMsg(m);
          }).catch(() => { /* битое сообщение — пропускаем */ });
        };
        L.onstate = () => { if (L.open) flush(); status(); if (r.onlink) try { r.onlink(L); } catch (e) { /* ignore */ } };
        if (L.open) { flush(); status(); }
      },
      send(t, data, gz) {
        const obj = Object.assign({}, data || {}, { t, from: me, mid: `${tag}.${++k}` });
        wq = wq.then(() => Net.encode(obj, gz)).then(b => {
          if (!link || !link.open || !link.send(b)) { pend.push(b); if (pend.length > 40) pend.shift(); }
        }).catch(() => { /* ignore */ });
        return wq;
      },
      close() { if (link) { link.onmsg = null; link.onstate = null; link.close(); } link = null; },
      get online() { return link && link.open ? 1 : 0; },
      get total() { return 1; },
      recheck() { flush(); },
    };
    return r;
  }

  return { available, offer, answer, room, unpack, pack, parseSdp, buildSdp, TAG };
})();
