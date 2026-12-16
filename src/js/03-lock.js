// ===================== ЗАМОК КОЛОДЫ =====================
// Картинки колоды лежат на сайте зашифрованными (AES-GCM, ключ — PBKDF2-SHA-256 из ответов на два вопроса).
// Ответы приводятся к одному виду: регистр, «ё/е», пробелы, «на», «улица» и окончания названия улицы не важны —
// «Садовая» и «на Садовой» дают один ключ. Пароль нигде не хранится: на устройстве остаётся только ключ.
// deck/key.json — соль, число повторов и проверочная строка; deck/m.bin и deck/l.bin — колода (стол и крупный просмотр).
// Внутри расшифрованного файла: 4 байта — длина заголовка, заголовок JSON {id: [смещение, длина]}, потом картинки подряд.

const LOCK_Q = ['Как звали нашего кролика?', 'В каком доме мы жили, когда он появился?'];
const LOCK_CHECK = 'hp-durak-deck';

function lockNorm(a, b) {
  const base = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const first = base(a).replace(/ /g, '');
  let w = base(b).split(' ').filter((x) => x && !['на', 'в', 'во', 'по', 'ул', 'улица', 'улице', 'улицу', 'дом', 'доме', 'проспект', 'проспекте', 'пр', 'шоссе'].includes(x)).join('');
  w = w.replace(/(ой|ая|ей|ий|ый|ую|ое|ом|ем|ой)$/, '');
  return first + '|' + w;
}

async function lockKey(a, b, salt, iterations) {
  const subtle = crypto.subtle;
  const base = await subtle.importKey('raw', new TextEncoder().encode(lockNorm(a, b)), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, 256);
  return new Uint8Array(bits);
}
const lockAes = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

async function lockSeal(raw, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await lockAes(raw), bytes));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return out;
}
async function lockOpen(raw, bytes) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, await lockAes(raw), bytes.subarray(12)));
}

function packDeck(files) {   // files: {id: Uint8Array}
  const head = {}; let off = 0;
  for (const [id, b] of Object.entries(files)) { head[id] = [off, b.length]; off += b.length; }
  const hb = new TextEncoder().encode(JSON.stringify(head));
  const out = new Uint8Array(4 + hb.length + off);
  new DataView(out.buffer).setUint32(0, hb.length);
  out.set(hb, 4);
  let o = 4 + hb.length;
  for (const b of Object.values(files)) { out.set(b, o); o += b.length; }
  return out;
}
function unpackDeck(bytes) {
  const hl = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + hl)));
  const out = {};
  for (const [id, [o, n]] of Object.entries(head)) out[id] = bytes.subarray(4 + hl + o, 4 + hl + o + n);
  return out;
}
const b64e = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };
const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
