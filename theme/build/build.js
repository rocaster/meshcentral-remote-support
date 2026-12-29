// Draws the logo, login background, favicon and device icons from theme/brand.json.
//   cd theme/build && npm install && npm run build
// Needs Google Chrome or Chromium. Set CHROME to its path if it is not found.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const THEME = path.join(__dirname, '..');
const DATA = path.join(THEME, 'data');
const PUBLIC = path.join(THEME, 'web/public');
const IMAGES = path.join(PUBLIC, 'images');
const brand = JSON.parse(fs.readFileSync(path.join(THEME, 'brand.json'), 'utf8'));
const c = brand.colors;
const escape = (s) => s.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);

const chrome = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p));

/* ---------- Logo ---------- */
const fontFace = [600, 800].map((w) => {
  const file = require.resolve(`@fontsource/montserrat/files/montserrat-latin-${w}-normal.woff2`);
  return `@font-face{font-family:Montserrat;font-weight:${w};src:url(data:font/woff2;base64,${fs.readFileSync(file, 'base64')})}`;
}).join('');

// The mark: one screen reaching another. Drawn on a 64 x 64 grid.
const mark = (stroke = 5) => `<g fill="none" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">
  <path stroke="${c.accent2}" d="M24 16V13a5 5 0 0 1 5-5h24a5 5 0 0 1 5 5v19a5 5 0 0 1-5 5h-3"/>
  <rect stroke="${c.accent}" x="6" y="23" width="36" height="25" rx="5"/>
  <path stroke="${c.accent}" d="M16 57h16"/></g>`;
const svg = (w, h, viewBox, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${viewBox}">${body}</svg>`;
const words = (x) => `<g font-family="Montserrat"><text x="${x}" y="38" fill="${c.text}" font-size="33" font-weight="800" letter-spacing="-.8">${escape(brand.logoText)}</text>
  <text x="${x + 1}" y="55" fill="${c.muted}" font-size="10.5" font-weight="600" letter-spacing="3">${escape(brand.tagline)}</text></g>`;
const topLogo = (w, h) => svg(w, h, '0 0 450 66', `<g transform="translate(14 5) scale(.86)">${mark()}</g>${words(82)}`);
const loginLogo = svg(640, 170, '0 0 320 85', `<g transform="translate(62 10)">${mark()}</g><g transform="translate(0 8)">${words(142)}</g>`);
const appIcon = (size, radius) => svg(size, size, '0 0 64 64', `<rect width="64" height="64" rx="${radius}" fill="${c.ink}"/>
  <g transform="translate(32 32) scale(.74) translate(-32 -32.5)">${mark(size < 64 ? 7 : 5)}</g>`);

const background = svg(1920, 1080, '0 0 1920 1080', `<defs>
  <radialGradient id="a" cx="12%" cy="8%" r="65%"><stop offset="0" stop-color="${c.accent}" stop-opacity=".17"/><stop offset="1" stop-color="${c.accent}" stop-opacity="0"/></radialGradient>
  <radialGradient id="b" cx="92%" cy="96%" r="50%"><stop offset="0" stop-color="${c.accent2}" stop-opacity=".13"/><stop offset="1" stop-color="${c.accent2}" stop-opacity="0"/></radialGradient></defs>
  <rect width="1920" height="1080" fill="${c.deep}"/><rect width="1920" height="1080" fill="url(#a)"/><rect width="1920" height="1080" fill="url(#b)"/>
  <g transform="translate(1230 300) scale(9)" opacity=".13">${mark(1.4)}</g>
  <g transform="translate(120 560) scale(6)" opacity=".08">${mark(1.6)}</g>`);

/* ---------- Device icons ---------- */
const glyphFile = (name) => fs.readFileSync(require.resolve(`@fortawesome/fontawesome-free/svgs/solid/${name}.svg`), 'utf8');
const glyph = (name, x, y, size, fill) => {
  const source = glyphFile(name);
  const [w, h] = source.match(/viewBox="0 0 (\d+) (\d+)"/).slice(1).map(Number);
  const scale = size / Math.max(w, h);
  return `<path fill="${fill}" transform="translate(${x + (size - w * scale) / 2} ${y + (size - h * scale) / 2}) scale(${scale})" d="${source.match(/ d="([^"]+)"/)[1]}"/>`;
};
const gradient = `<defs><linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.tileFrom}"/><stop offset="1" stop-color="${c.tileTo}"/></linearGradient></defs>`;
const tile = (name, x, s) => `<rect x="${x + s * .04}" y="${s * .04}" width="${s * .92}" height="${s * .92}" rx="${s * .2}" fill="url(#t)" stroke="${c.accent}" stroke-opacity=".28" stroke-width="${s * .02}"/>${glyph(name, x + s * .25, s * .25, s * .5, c.accent)}`;
const flat = (name, x, s) => glyph(name, x + s * .03, s * .03, s * .94, c.accent);
// Order fixed by MeshCentral: each device type is a position in the sprite.
const DEVICES = ['desktop', 'laptop', 'mobile-screen', 'server', 'hard-drive', 'network-wired', 'microchip', 'clone'];

/* ---------- Output ---------- */
// An .ico is a small directory followed by PNG images.
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size % 256, at); head.writeUInt8(size % 256, at + 1);
    head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8); head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

(async () => {
  if (!chrome) { throw new Error('Chrome not found. Set CHROME to its path.'); }
  const browser = await chromium.launch({ executablePath: chrome, args: process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : [] });
  const page = await browser.newPage();
  const draw = async (w, h, body, options = {}) => {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<style>${fontFace}*{margin:0}body{overflow:hidden;background:transparent}svg{display:block}</style>${body}`);
    await page.evaluate(() => Promise.all([...document.fonts].map((f) => f.load())));
    return page.screenshot({ omitBackground: true, ...options });
  };
  const save = async (file, ...args) => fs.writeFileSync(file, await draw(...args));
  const icons = (file, w, h, body) => save(path.join(IMAGES, file), w, h, svg(w, h, `0 0 ${w} ${h}`, gradient + body));
  for (const dir of [DATA, IMAGES]) { fs.mkdirSync(dir, { recursive: true }); }

  await save(path.join(DATA, 'rs-logo-top.png'), 450, 66, topLogo(450, 66));
  await save(path.join(IMAGES, 'rs-logo-top-2x.png'), 900, 132, topLogo(900, 132));
  await save(path.join(DATA, 'rs-logo-login.png'), 640, 170, loginLogo);
  await save(path.join(DATA, 'rs-app-512.png'), 512, 512, appIcon(512, 0));
  await save(path.join(DATA, 'rs-login-background.jpg'), 1920, 1080, background, { type: 'jpeg', quality: 86, omitBackground: false });
  await save(path.join(PUBLIC, 'favicon-303x303.png'), 303, 303, appIcon(303, 0));
  const pngs = [];
  for (const size of [16, 32, 48, 256]) { pngs.push({ size, data: await draw(size, size, appIcon(size, 13)) }); }
  fs.writeFileSync(path.join(PUBLIC, 'favicon.ico'), ico(pngs));

  for (const s of [50, 100]) { await icons(`icons${s}.png`, s * 8, s, DEVICES.map((n, i) => tile(n, i * s, s)).join('')); }
  for (const s of [16, 32]) { await icons(`icons${s}.png`, s * 8, s, DEVICES.map((n, i) => flat(n, i * s, s)).join('')); }
  for (let i = 0; i < 8; i++) { await icons(`icons256-${i + 1}-1.png`, 256, 256, tile(DEVICES[i], 0, 256)); }
  await icons('server-256.png', 256, 256, tile('server', 0, 256));
  await icons('mesh-256.png', 256, 256, tile('building', 0, 256));
  await icons('group-256.png', 256, 256, tile('users', 0, 256));
  await icons('user-256.png', 256, 256, `<rect width="256" height="256" fill="url(#t)"/>${glyph('user', 64, 64, 128, c.accent)}`);
  await icons('meshicon16.png', 16, 16, flat('building', 0, 16));
  for (const s of [50, 100, 256]) { await icons(`meshicon${s}.png`, s, s, tile('building', 0, s)); }
  await browser.close();
  console.log('Images written to theme/data and theme/web/public');
})().catch((error) => { console.error(error.message); process.exit(1); });
