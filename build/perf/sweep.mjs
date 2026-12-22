// usage: node sweep.mjs <baseUrl> [width] [limit]  -- every route in one page by hash change, console errors collected
import fs from 'node:fs'; import { spawn } from 'node:child_process';
const [base, W = '1440', limit = '9999'] = process.argv.slice(2);
const PORT = 9600 + Math.floor(Math.random() * 90);
const chrome = spawn((process.env.CHROME || 'google-chrome'), ['--headless=new', '--no-sandbox', '--disable-gpu', '--ignore-certificate-errors', `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/perf/sw${PORT}`, 'about:blank'], { env: { ...process.env, LD_LIBRARY_PATH: process.env.HOME + '/chromelibs/usr/lib/x86_64-linux-gnu' }, stdio: 'ignore', detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ver; for (let i = 0; i < 50; i++) { try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); break; } catch { await sleep(200); } }
const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); let cur = '(boot)'; const errs = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(new Error(JSON.stringify(d.error))) : p.res(d.result); return; }
  const p = d.params; if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(p.type)) errs.push([cur, p.type + ': ' + p.args.map((a) => a.value ?? a.description).join(' ')]);
  else if (d.method === 'Runtime.exceptionThrown') errs.push([cur, 'exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text)]);
  else if (d.method === 'Log.entryAdded' && ['error', 'warning'].includes(p.entry.level)) errs.push([cur, 'log ' + p.entry.level + ': ' + p.entry.text + ' ' + (p.entry.url || '')]);
  else if (d.method === 'Network.loadingFailed' && !p.canceled) errs.push([cur, 'net failed: ' + p.errorText + ' ' + p.requestId]);
  else if (d.method === 'Network.responseReceived' && p.response.status >= 400) errs.push([cur, 'http ' + p.response.status + ' ' + p.response.url]); };
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const S = (m, p) => send(m, p, sessionId);
await S('Page.enable'); await S('Runtime.enable'); await S('Log.enable'); await S('Network.enable'); await S('Network.setCacheDisabled', { cacheDisabled: true });
await S('Emulation.setDeviceMetricsOverride', { width: +W, height: 900, deviceScaleFactor: 1, mobile: +W < 700 });
const ev = async (expr) => (await S('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
await S('Page.navigate', { url: base + '/#/' });
await sleep(3000);
const ids = JSON.parse(await ev(`fetch('data/index.json').then(r=>r.json()).then(j=>JSON.stringify(j.sets.map(s=>s.id)))`));
const routes = ['/', '/sets', '/sets?kind=all', '/sets?view=timeline', '/sets?view=quality', '/guide', '/catalogue', '/metatree', '/about', '/metaweb', ...ids.map((i) => '/set/' + i), '/nope'].slice(0, +limit);
const results = [];
for (const r of routes) {
  cur = r; const e0 = errs.length; const t0 = Date.now();
  await ev(`location.hash = '#${r}'; 0`);
  const wait = r === '/metaweb' ? 25000 : r.startsWith('/set/') ? 30000 : 8000;
  let state = null;
  while (Date.now() - t0 < wait) {
    await sleep(200);
    state = await ev(`(() => { const v = document.querySelector('#view'); const fig = v.querySelector('.fig canvas'); const err = v.querySelector('.err, .state'); const load = v.querySelector('.loading'); const boot = v.querySelector('.boot'); return JSON.stringify({ page: !!v.querySelector('.page'), fig: !!fig, err: err ? err.textContent.slice(0, 80) : null, load: !!load, boot: !!boot, hero: !!document.querySelector('.hero[data-state=done]'), txt: (v.innerText.match(/\\b(null|undefined|NaN)\\b/) || [null])[0], h1: (v.querySelector('h1')||{}).textContent || null }); })()`);
    const st = JSON.parse(state);
    if (r.startsWith('/set/') && st.page && !st.load) break;
    if (r === '/' && st.hero) { await sleep(2500); break; }
    if (r === '/metaweb' && st.page && Date.now() - t0 > 12000) break;
    if (!r.startsWith('/set/') && r !== '/' && r !== '/metaweb' && st.page) { await sleep(400); break; }
    if (r === '/nope' && st.err) break;
  }
  await sleep(300);
  results.push({ r, ms: Date.now() - t0, state: JSON.parse(state), errs: errs.slice(e0).map((x) => x[1]) });
}
const bad = results.filter((x) => x.errs.length || x.state.txt || x.state.err && x.r !== '/nope' || x.state.load || !x.state.page && x.r !== '/nope');
console.log(JSON.stringify({ routes: results.length, bad: bad.length, errs: errs.length }));
for (const b of bad) console.log(JSON.stringify(b));
fs.writeFileSync(process.env.OUT || '/tmp/perf/sweep.json', JSON.stringify(results));
process.kill(-chrome.pid); process.exit(0);
