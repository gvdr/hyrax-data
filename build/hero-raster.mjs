#!/usr/bin/env node
// Renders the rasters of the overview hero with headless Chrome: assets/hero/{1x,2x}/<state>.webp and <state>-c<clade>.webp, and the mobile
// picture assets/img/hero.webp. No dependency beyond node >= 22 and a Chrome or Chromium. See build/README.md.
//   node site/build/hero-raster.mjs [--quality 0.9] [--poster-quality 0.8] [--scales 1,2] [--chrome /path/to/chrome] [--only poster|base|hover] [--out dir]
// `--out` writes under another folder instead of site/ (to try a quality setting).
// Needs site/data/hero.json and site/build/hero-geom.bin (both written by `Rscript site/build/hero.R` from datasets/).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, dflt) => { const i = process.argv.indexOf('--' + name); return i < 0 ? dflt : process.argv[i + 1]; };
const quality = +arg('quality', 0.9);
const posterQuality = +arg('poster-quality', 0.8); // the small-screen picture is the whole page weight there
const scales = arg('scales', '1,2').split(',').map(Number);
const only = arg('only', '');
const out = path.resolve(arg('out', site));
const POSTER = 900;
const find = () => {
  if (arg('chrome')) return arg('chrome');
  if (process.env.CHROME) return process.env.CHROME;
  const base = path.join(process.env.HOME || '', '.omp/puppeteer/chrome');
  if (fs.existsSync(base)) for (const v of fs.readdirSync(base).sort().reverse()) { const p = path.join(base, v, 'chrome-linux64/chrome'); if (fs.existsSync(p)) return p; }
  return 'google-chrome';
};
for (const f of ['data/hero.json', 'build/hero-geom.bin']) if (!fs.existsSync(path.join(site, f))) { console.error(`missing site/${f}: run Rscript site/build/hero.R from datasets/`); process.exit(1); }

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.bin': 'application/octet-stream', '.woff2': 'font/woff2', '.css': 'text/css' };
const server = http.createServer((q, s) => {
  const f = path.join(site, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(site) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(s);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const port = server.address().port;

const dbg = 9300 + (process.pid % 500);
const profile = fs.mkdtempSync('/tmp/hero-raster-');
const chrome = spawn(find(), ['--headless=new', '--no-sandbox', '--disable-gpu', '--force-device-scale-factor=1', `--remote-debugging-port=${dbg}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore', detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ver;
for (let i = 0; i < 100 && !ver; i++) { try { ver = await (await fetch(`http://127.0.0.1:${dbg}/json/version`)).json(); } catch { await sleep(200); } }
if (!ver) throw new Error('Chrome did not start (set CHROME=/path/to/chrome; on a bare server set LD_LIBRARY_PATH for its libraries)');
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pend = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(new Error(JSON.stringify(d.error))) : p.res(d.result); } };
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const { targetId } = await send('Target.createTarget', { url: `http://127.0.0.1:${port}/build/hero-render.html` });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sessionId);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails));
  return r.result.value;
};
for (let i = 0; i < 300 && !(await ev('window.ready === true')); i++) await sleep(300);

let total = 0;
let count = 0;
const save = async (file, b64) => {
  const f = path.join(out, file);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const b = Buffer.from(b64, 'base64');
  fs.writeFileSync(f, b);
  total += b.length;
  count++;
  console.log(`${file}\t${b.length}`);
};
try {
  if (!only || only === 'poster') await save('assets/img/hero.webp', await ev(`poster(${JSON.stringify({ size: POSTER, quality: posterQuality })})`));
  const nTypes = await ev('nTypes');
  const states = [null, ...Array.from({ length: nTypes }, (_, i) => i)];
  for (const scale of scales) {
    for (const typeIdx of states) {
      for (const spot of [false, true]) {
        const key = (typeIdx == null ? 'all' : 't' + typeIdx) + (spot ? '-spot' : '');
        const dir = `assets/hero/${scale}x/`;
        const spec = { scale, typeIdx, spot, quality };
        if (!only || only === 'base') await save(dir + key + '.webp', await ev(`frame(${JSON.stringify({ ...spec, clade: null })})`));
        if (!only || only === 'hover') for (const c of await ev(`hoverable(${typeIdx})`)) await save(dir + key + '-c' + c + '.webp', await ev(`frame(${JSON.stringify({ ...spec, clade: c })})`));
      }
    }
  }
} finally {
  console.log(`${count} files, ${(total / 1e6).toFixed(2)} MB`);
  ws.close();
  process.kill(-chrome.pid); // the browser and its helper processes
  server.close();
  await sleep(1000);
  try {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch {
    /* a helper still holds the throw-away profile in /tmp; the system's temp cleaner takes it */
  }
}
process.exit(0);
