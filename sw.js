// Служебный файл (service worker): приложение открывается с устройства сразу, даже без сети,
// а новая версия скачивается в фоне и включается, когда приложение свернули или открыли заново.
// - У каждой версии своя копия файлов. Метку версии сюда и в index.html ставит tools/stamp.py, она одна и та же.
// - Новая копия принимается только целиком и только если страница в ней — той же версии: сразу после выкладки серверы
//   несколько минут отдают то новые файлы, то прежние. Не сошлось — работает прежняя копия, попробуем в следующий раз.
// - Когда новая версия включена, страница узнаёт об этом по событию controllerchange (src/js/95-boot.js).
// - Колода (deck/, 22 МБ) лежит в отдельной копии DECK, общей для всех версий: обновление её не перекачивает.
//   В копии она остаётся зашифрованной.
const BUILD = '2026-12-24·930982d6';
// Все файлы сайта, кроме самого sw.js и колоды. './' — это index.html. Добавили картинку — впишите: 'img/cat.png'.
const FILES = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'vendor-qr.js', 'vendor-jsqr.js'];

// Адрес github.io общий для всех приложений, поэтому имя копии берём из адреса приложения. Вручную не прописывать.
const BASE = new URL(self.registration.scope).pathname; // /harry-potter/
const MINE = 'app:' + BASE + ':';
const CACHE = MINE + BUILD;
const HOME = new URL('./', self.registration.scope).href;
// Имя — от версий до 12-й: у всех колода уже лежит в этой копии. Не переименовывать, иначе 22 МБ скачаются заново.
const DECK = 'hpd-v1';
const DECK_PATH = BASE + 'deck/';
const URLS = new Set(FILES.map((f) => new URL(f, HOME).href));

async function load(cache, url) {
  // метка в адресе — чтобы не получить прежний файл из кэша браузера или GitHub Pages
  const r = await fetch(new Request(url + '?v=' + encodeURIComponent(BUILD), { cache: 'reload' }));
  if (r.status !== 200) throw new Error(url + ': ' + r.status);
  if (url === HOME) {
    const text = await r.clone().text();
    if (!text.includes('<meta name="app-build" content="' + BUILD + '">')) throw new Error('страница другой версии');
  }
  await cache.put(url, r);
}
// без key.json приложение не откроется без интернета: положить, если его ещё нет (дальше его обновляет deck())
async function deckKeyFile() {
  const cache = await caches.open(DECK), key = DECK_PATH + 'key.json';
  if (await cache.match(key)) return;
  const r = await fetch(key, { cache: 'no-store' });
  if (r.status !== 200) throw new Error(key + ': ' + r.status);
  await cache.put(key, r);
}
async function install() {
  try {
    const cache = await caches.open(CACHE);
    await Promise.all([...URLS].map((u) => load(cache, u)).concat(deckKeyFile()));
  } catch (e) {
    await caches.delete(CACHE);
    throw e;
  }
  await self.skipWaiting();
}
self.addEventListener('install', (e) => e.waitUntil(install()));
// в копии прежних версий рядом с колодой лежали страница и значки — они больше не нужны
async function deckOnly() {
  const cache = await caches.open(DECK);
  for (const req of await cache.keys()) if (!new URL(req.url).pathname.startsWith(DECK_PATH)) await cache.delete(req);
}
self.addEventListener('activate', (e) => {
  // удаляем только свои прежние копии; чужие не трогаем
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(MINE) && k !== CACHE).map((k) => caches.delete(k))))
    .then(deckOnly)
    .then(() => self.clients.claim()));
});
// колода: ключевой файл маленький — всегда спрашиваем сеть; картинки большие — из копии, если она совпадает по размеру
async function deck(req, url) {
  const cache = await caches.open(DECK);
  const key = url.pathname;
  if (key.endsWith('key.json')) {
    try {
      const r = await fetch(req, { cache: 'no-store' });
      if (r && r.ok) { await cache.put(key, r.clone()); return r; }
    } catch (err) { /* без сети */ }
    return (await cache.match(key)) || Response.error();
  }
  const hit = await cache.match(key);
  const meta = await cache.match(new URL('key.json', url).pathname);
  if (hit && meta) {
    try {
      const m = await meta.clone().json();
      const want = key.endsWith('m.bin') ? m.m : key.endsWith('l.bin') ? m.l : 0;
      const len = +hit.headers.get('content-length') || (await hit.clone().arrayBuffer()).byteLength;
      if (!want || want === len) return hit;
    } catch (err) { return hit; }
  }
  try {
    const r = await fetch(req, { cache: 'no-store' });
    if (r && r.ok) await cache.put(key, r.clone());
    return r;
  } catch (err) {
    if (hit) return hit;
    throw err;
  }
}

// страница спрашивает, какая версия лежит на устройстве
self.addEventListener('message', (e) => { if (e.data === 'build' && e.ports[0]) e.ports[0].postMessage(BUILD); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  // Range — звук и видео: Safari ждёт от них ответ по частям, поэтому такие запросы идут в сеть
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const u = new URL(req.url);
  if (u.searchParams.has('upd')) return; // так проверяли обновление версии до 12-й — им нужен ответ сайта
  if (u.origin === self.location.origin && u.pathname.startsWith(DECK_PATH)) { e.respondWith(deck(req, u)); return; }
  let url = u.origin + u.pathname;
  if (url === HOME + 'index.html') url = HOME;
  if (!URLS.has(url)) return; // не наш файл — из сети
  e.respondWith(caches.open(CACHE).then((c) => c.match(url)).then((r) => r || fetch(req)));
});
