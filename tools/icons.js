// Рисует значки приложения из одного SVG: icon-512.png, icon-192.png, apple-touch-icon.png
// и icon-maskable-512.png (рисунок в «безопасной зоне» — Android обрезает такой значок кругом).
// Запуск: node tools/icons.js   (нужен Playwright). Значки лежат в репозитории; перерисовывать — только если меняется рисунок.
// Рисунок: щит, разделённый на четыре четверти цветами факультетов, золотая кайма и золотые буквы «HP».
const { chromium } = require('playwright');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const svg = (scale) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bg" cx="50%" cy="40%" r="75%"><stop offset="0" stop-color="#1d2a22"/><stop offset=".75" stop-color="#0e1612"/><stop offset="1" stop-color="#080d0a"/></radialGradient>
    <linearGradient id="au" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbe7a6"/><stop offset=".55" stop-color="#d9ad52"/><stop offset="1" stop-color="#9c7124"/></linearGradient>
    <linearGradient id="sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <clipPath id="cl"><path d="M96 70h320v170c0 120-78 190-160 232C174 430 96 360 96 240z"/></clipPath>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <g transform="translate(256 262) scale(${scale}) translate(-256 -262)">
    <g clip-path="url(#cl)">
      <rect x="96" y="70" width="160" height="190" fill="#8e1b21"/>
      <rect x="256" y="70" width="160" height="190" fill="#1c5a37"/>
      <rect x="96" y="260" width="160" height="220" fill="#c08f12"/>
      <rect x="256" y="260" width="160" height="220" fill="#1f2f66"/>
      <rect x="96" y="70" width="320" height="410" fill="url(#sh)"/>
      <path d="M256 70v410M96 260h320" stroke="#2a1a05" stroke-opacity=".35" stroke-width="4"/>
    </g>
    <path d="M96 70h320v170c0 120-78 190-160 232C174 430 96 360 96 240z" fill="none" stroke="url(#au)" stroke-width="16" stroke-linejoin="round"/>
    <text x="256" y="318" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="176" font-weight="700" letter-spacing="-4" fill="url(#au)" stroke="#2a1a05" stroke-width="5" paint-order="stroke">HP</text>
  </g>
</svg>`;

(async () => {
  const browser = await chromium.launch();
  for (const [name, size, scale] of [['icon-512.png', 512, 1], ['icon-192.png', 192, 1], ['apple-touch-icon.png', 180, 1], ['icon-maskable-512.png', 512, 0.8]]) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg(scale)}`);
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(ROOT, name), clip: { x: 0, y: 0, width: size, height: size } });
    await page.close();
    console.log('  ✓ ' + name);
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
