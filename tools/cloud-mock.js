// Подставной сервер облака для проверок: те же правила, что у настоящего. В сеть ничего не уходит, коды — вымышленные.
//   const S = mock({ codes: ['TEST-2222'] }); await S.route(context)  — перехватить запросы страницы
//   S.db — записи: { 'код/игра': { rev, data } }, S.log — запросы, S.fail — что ответить вместо ответа: 'net', 'lost' (записал, но ответ не дошёл), 'html' или ключ ошибки
const URL = 'https://trainer-sync.math-trainers.workers.dev/v1/sync';
const STATUS = { code: 404, off: 403, often: 429, busy: 503, rev: 409, size: 413, data: 400, part: 400, app: 400 };
function mock(o) {
  const S = { codes: new Set(o.codes || []), off: new Set(o.off || []), apps: o.apps || ['btk'], max: o.max || 100000, part: o.part || 20000, db: {}, log: [], fail: null, delay: 0, before: null };
  S.key = (code) => code + '/btk';
  S.answer = (text) => {
    let q; try { q = JSON.parse(text); } catch (e) { return { error: 'data' }; }
    if (!/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/.test(q.code) || (!S.codes.has(q.code) && !S.off.has(q.code))) return { error: 'code' };
    if (S.off.has(q.code)) return { error: 'off' };
    if (!S.apps.includes(q.app)) return { error: 'app' };
    if (!/^[a-z0-9]{8,32}$/.test(q.device || '')) return { error: 'data' };
    const k = q.code + '/' + q.app, was = S.db[k] || { rev: 0, data: null };
    if (!('data' in q)) {
      const parts = was.data === null ? 1 : Math.max(1, Math.ceil(was.data.length / S.part)), part = q.part || 0; if (!Number.isInteger(part) || part < 0 || part >= parts) return { error: 'part' };
      return { ok: 1, rev: was.rev, data: was.data === null ? null : was.data.slice(part * S.part, (part + 1) * S.part), part, parts };
    }
    if (typeof q.data !== 'string' || !/^[A-Za-z0-9._-]+$/.test(q.data)) return { error: 'data' };
    if (q.data.length > S.max) return { error: 'size' };
    if (!Number.isInteger(q.rev) || q.rev !== was.rev) return { error: 'rev', rev: was.rev };
    S.db[k] = { rev: was.rev + 1, data: q.data }; return { ok: 1, rev: was.rev + 1 };
  };
  S.route = (ctx) => ctx.route(URL, async (r) => {
    const q = r.request(), text = q.postData() || ''; let w = {}; try { w = JSON.parse(text); } catch (e) { /* ответит data */ }
    const rec = { at: Date.now(), write: 'data' in w, part: w.part || 0, device: w.device, code: w.code, type: (q.headers()['content-type'] || ''), method: q.method(), n: (w.data || '').length }; S.log.push(rec);
    if (S.before) await S.before(rec);
    if (S.delay) await new Promise((a) => setTimeout(a, S.delay));
    const f = typeof S.fail === 'function' ? S.fail(rec) : S.fail, h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    try {
      if (f === 'net') { await r.abort('internetdisconnected'); return; }
      if (f === 'html') { await r.fulfill({ status: 502, headers: Object.assign(h, { 'content-type': 'text/html' }), body: '<h1>Bad gateway</h1>' }); return; }
      const a = f && f !== 'lost' ? { error: f } : S.answer(text); rec.out = a.error || 'ok';
      if (f === 'lost') { await r.abort('connectionreset'); return; }
      await r.fulfill({ status: a.ok ? 200 : STATUS[a.error] || 400, headers: h, body: JSON.stringify(a) });
    } catch (e) { /* страницу закрыли */ }
  });
  S.writes = () => S.log.filter((x) => x.write); S.reads = () => S.log.filter((x) => !x.write);
  return S;
}
module.exports = { mock, URL };
