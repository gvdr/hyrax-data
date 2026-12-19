// usage: node measure.mjs <baseUrl> <route> <width> <profile> <seconds> <out.json> [noprofile]
import fs from 'node:fs'; import { spawn } from 'node:child_process';
const [base, route, W, prof, secs, out] = process.argv.slice(2);
const PROFILES = { fast3g: [150, 1.6e6 / 8, 750e3 / 8], devtools3g: [562.5, 1.6e6 * 0.9 / 8, 750e3 * 0.9 / 8], none: [0, -1, -1] };
const PORT = 9340 + Math.floor(Math.random() * 500);
const chrome = spawn((process.env.CHROME || 'google-chrome'), ['--headless=new', '--no-sandbox', '--disable-gpu', '--ignore-certificate-errors', `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/perf/prof${PORT}`, `--window-size=${W},900`, 'about:blank'], { env: { ...process.env, LD_LIBRARY_PATH: process.env.HOME + '/chromelibs/usr/lib/x86_64-linux-gnu' }, stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ver; for (let i = 0; i < 50; i++) { try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); break; } catch { await sleep(200); } }
const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); const handlers = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const { res, rej } = pend.get(d.id); pend.delete(d.id); d.error ? rej(new Error(JSON.stringify(d.error))) : res(d.result); } else handlers.forEach((h) => h(d)); };
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const S = (m, p) => send(m, p, sessionId);
const reqs = new Map(); const logs = [];
handlers.push((d) => {
  if (d.sessionId !== sessionId) return; const p = d.params;
  if (d.method === 'Network.requestWillBeSent') reqs.set(p.requestId, { url: p.request.url, t0: p.timestamp, type: p.type });
  else if (d.method === 'Network.responseReceived') { const r = reqs.get(p.requestId); if (r) { r.status = p.response.status; r.mime = p.response.mimeType; r.tResp = p.timestamp; r.proto = p.response.protocol; } }
  else if (d.method === 'Network.loadingFinished') { const r = reqs.get(p.requestId); if (r) { r.t1 = p.timestamp; r.bytes = p.encodedDataLength; } }
  else if (d.method === 'Network.loadingFailed') { const r = reqs.get(p.requestId); if (r) { r.failed = p.errorText; } }
  else if (d.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'warning')) logs.push(p.type + ': ' + p.args.map((a) => a.value ?? a.description).join(' '));
  else if (d.method === 'Runtime.exceptionThrown') logs.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
  else if (d.method === 'Log.entryAdded' && p.entry.level === 'error') logs.push('log: ' + p.entry.text + ' ' + (p.entry.url || ''));
});
await S('Page.enable'); await S('Network.enable'); await S('Runtime.enable'); await S('Log.enable');
await S('Network.setCacheDisabled', { cacheDisabled: true });
await S('Emulation.setDeviceMetricsOverride', { width: +W, height: 900, deviceScaleFactor: +W < 700 ? 2 : 1, mobile: +W < 700 });
const INJECT = `(() => {
  const m = (window.__m = { paint: {}, lt: [], cls: 0, lcp: 0, marks: {}, delays: [] });
  new PerformanceObserver((l) => l.getEntries().forEach((e) => (m.paint[e.name] = e.startTime))).observe({ type: 'paint', buffered: true });
  new PerformanceObserver((l) => l.getEntries().forEach((e) => m.lt.push([e.startTime, e.duration]))).observe({ type: 'longtask', buffered: true });
  new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) m.cls += e.value; })).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver((l) => l.getEntries().forEach((e) => (m.lcp = e.startTime))).observe({ type: 'largest-contentful-paint', buffered: true });
  const checks = {
    content: () => document.querySelector('#view .page'),
    hero: () => { const p = document.querySelector('.hero-poster'); const c = document.querySelector('.hero-canvas'); return document.querySelector('.hero') && !document.querySelector('.hero-status') && ((p && p.complete && p.naturalWidth) || c); },
    heroDone: () => document.querySelector('.hero[data-state="done"]') || (document.querySelector('.hero') && !document.querySelector('.hero-status') && !document.querySelector('.hero[data-state]') && document.querySelector('.hero-canvas')),
    h1: () => document.querySelector('#view h1'),
    fig: () => document.querySelector('#view .fig canvas'),
    sets: () => document.querySelector('#view .sets-panel table, #view .sets-panel [role=row], #view .sets-panel tbody tr'),
  };
  const chk = () => { for (const k in checks) if (!(k in m.marks) && checks[k]()) { m.marks[k] = performance.now(); if (k === 'hero' || k === 'fig' || k === 'sets') requestAnimationFrame(() => requestAnimationFrame(() => (m.marks[k + 'Painted'] = performance.now()))); } };
  new MutationObserver(chk).observe(document, { childList: true, subtree: true, attributes: true });
  document.addEventListener('load', chk, true); setInterval(chk, 50);
  document.addEventListener('pointerdown', (e) => m.delays.push([e.timeStamp, performance.now() - e.timeStamp]), true);
})()`;
await S('Page.addScriptToEvaluateOnNewDocument', { source: INJECT });
const [lat, down, up] = PROFILES[prof];
if (down >= 0) await S('Network.emulateNetworkConditions', { offline: false, latency: lat, downloadThroughput: down, uploadThroughput: up });
const CPU = prof === 'none' ? 1 : 4;
await S('Emulation.setCPUThrottlingRate', { rate: CPU });
const doProf = process.argv[8] !== 'noprofile';
let t0prof = 0;
if (doProf) { await S('Profiler.enable'); await S('Profiler.setSamplingInterval', { interval: 500 }); await S('Profiler.start'); }
const url = base + '/#' + route;
const navWall = Date.now();
await S('Page.navigate', { url });
// input probes
const probes = []; const end = navWall + secs * 1000;
while (Date.now() < end) { await sleep(150); try { await S('Input.dispatchMouseEvent', { type: 'mousePressed', x: 4, y: 300, button: 'left', clickCount: 1 }); await S('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 4, y: 300, button: 'left', clickCount: 1 }); } catch {} }
let profile = null;
if (doProf) { try { profile = (await S('Profiler.stop')).profile; } catch (e) { logs.push('profile: ' + e.message); } }
const m = (await S('Runtime.evaluate', { expression: 'JSON.stringify(window.__m)', returnByValue: true })).result.value;
const pageNow = (await S('Runtime.evaluate', { expression: 'performance.now()', returnByValue: true })).result.value;
const res = { base, route, W, prof, m: JSON.parse(m), pageNow, logs, reqs: [...reqs.values()].map((r) => ({ ...r })) };
// shape the profile: busy spans and self-time by function
if (profile) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n])); const fn = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.replace(/^.*\/assets\//, '')}:${n.callFrame.lineNumber + 1}`;
  let t = profile.startTime; const spans = []; let cur = null;
  const times = []; for (let i = 0; i < profile.samples.length; i++) { t += profile.timeDeltas[i]; times.push(t); }
  for (let i = 0; i < profile.samples.length; i++) {
    const n = nodes.get(profile.samples[i]); const idle = n.callFrame.functionName === '(idle)'; const dt = (profile.timeDeltas[i + 1] ?? 500) / 1000;
    if (idle) { if (cur) { spans.push(cur); cur = null; } continue; }
    if (!cur) cur = { start: times[i] / 1000, dur: 0, self: {} };
    cur.dur += dt; const k = fn(n); cur.self[k] = (cur.self[k] || 0) + dt;
  }
  if (cur) spans.push(cur);
  const origin = res.profileStart = profile.startTime / 1000;
  res.spans = spans.filter((s) => s.dur > 50).map((s) => ({ start: s.start - origin, dur: s.dur, top: Object.entries(s.self).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => [k, Math.round(v)]) }));
  const tot = {}; for (const s of spans) for (const [k, v] of Object.entries(s.self)) tot[k] = (tot[k] || 0) + v;
  res.selfTop = Object.entries(tot).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => [k, Math.round(v)]);
  res.profileMs = (times[times.length - 1] - profile.startTime) / 1000;
}
res.navWall = navWall; res.cpu = CPU;
fs.writeFileSync(out, JSON.stringify(res)); ws.close(); chrome.kill(); process.exit(0);
