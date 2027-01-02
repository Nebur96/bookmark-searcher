// Renders the Chrome Web Store images into store/: 1280×800 screenshots of the popup and Settings on
// made-up bookmarks, and the 440×280 small promo tile. Each is store-frame.html, served locally so the
// pages can import the demo chrome API, and captured by headless Chrome (favicons need the internet).
// It also renders the website's images into docs/images/: the popup alone, in light and dark.
// Needs Google Chrome (or set CHROME to a Chromium binary):  node scripts/make-store-images.mjs [store|site]
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { findChrome } from './chrome.mjs';

const IMAGES = { '1-search': [1280, 800], '2-most-used': [1280, 800], '3-value-lists': [1280, 800], '4-settings': [1280, 800], promo: [440, 280] };
// The website's images: the popup, 600 px wide and as tall as its content, at 2× for sharp screens. No caption
// and no frame: docs/style.css rounds the corners and adds the border and shadow.
const SITE = { search: 'popup.html?q=gh+pr', 'most-used': 'popup.html' };
const only = process.argv[2]; // "store" or "site" renders just that set

const chrome = findChrome();
const root = fileURLToPath(new URL('../', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const DEMO = '<script type="module" src="scripts/store-demo.js"></script>';

const server = createServer((req, res) => {
  const path = join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  if (!path.startsWith(root) || !statSync(path, { throwIfNoEntry: false })?.isFile()) return res.writeHead(404).end();
  let body = readFileSync(path);
  // The demo chrome API has to be in place before the page's own module runs.
  if (path === join(root, 'popup.html') || path === join(root, 'options.html')) {
    body = body.toString().replace('</head>', `  ${DEMO}\n</head>`);
  }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const dir = join(root, 'store');
const site = join(root, 'docs', 'images');
mkdirSync(dir, { recursive: true });
mkdirSync(site, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'bookmark-search-'));
const run = (...args) => promisify(execFile)(chrome, [
  '--headless', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${profile}`, '--virtual-time-budget=5000', ...args,
]);
try {
  if (only !== 'site') for (const [name, [width, height]] of Object.entries(IMAGES)) {
    await run('--force-device-scale-factor=1', `--window-size=${width},${height}`, `--screenshot=${join(dir, `${name}.png`)}`,
      `${base}/scripts/store-frame.html?shot=${name}`);
    console.log(`store/${name}.png`);
  }
  if (only !== 'store') for (const [name, page] of Object.entries(SITE)) {
    for (const theme of ['light', 'dark']) {
      const url = `${base}/${page}${page.includes('?') ? '&' : '?'}theme=${theme}`;
      // A first pass reads the popup's height, which store-demo.js writes into the page, to size the window.
      const { stdout } = await run('--window-size=600,900', '--dump-dom', url);
      const height = Number(stdout.match(/data-height="(\d+)"/)?.[1]);
      if (!height) throw new Error(`No popup height for ${name} (${theme}).`);
      await run('--force-device-scale-factor=2', `--window-size=600,${height}`,
        `--screenshot=${join(site, `${name}-${theme}.png`)}`, url);
      console.log(`docs/images/${name}-${theme}.png (600×${height})`);
    }
  }
} finally {
  server.close();
  rmSync(profile, { recursive: true, force: true });
}
