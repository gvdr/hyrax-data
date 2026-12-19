// usage: node trace.mjs <url> <width> <profile> <secs> <out.json>  -- main-thread tasks >50ms with their top children, from a Chrome trace
import fs from 'node:fs'; import { spawn } from 'node:child_process';
const [url, W, prof, secs, out] = process.argv.slice(2);
const PROFILES = { fast3g: [150, 1.6e6 / 8, 750e3 / 8], none: [0, -1, -1] };
const PORT = 9700 + Math.floor(Math.random() * 90);
const chrome = spawn((process.env.CHROME || 'google-chrome'), ['--headless=new', '--no-sandbox', '--disable-gpu', '--ignore-certificate-errors', `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/perf/tr${PORT}`, 'about:blank'], { env: { ...process.env, LD_LIBRARY_PATH: process.env.HOME + '/chromelibs/usr/lib/x86_64-linux-gnu' }, stdio: 'ignore', detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ver; for (let i = 0; i < 50; i++) { try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); break; } catch { await sleep(200); } }
const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); const events = []; let done;
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(new Error(JSON.stringify(d.error))) : p.res(d.result); } else if (d.method === 'Tracing.dataCollected') events.push(...d.params.value); else if (d.method === 'Tracing.tracingComplete') done(); };
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const S = (m, p) => send(m, p, sessionId);
await S('Page.enable'); await S('Network.enable'); await S('Network.setCacheDisabled', { cacheDisabled: true });
await S('Emulation.setDeviceMetricsOverride', { width: +W, height: 900, deviceScaleFactor: +W < 700 ? 2 : 1, mobile: +W < 700 });
const [lat, down, up] = PROFILES[prof];
if (down >= 0) await S('Network.emulateNetworkConditions', { offline: false, latency: lat, downloadThroughput: down, uploadThroughput: up });
await S('Emulation.setCPUThrottlingRate', { rate: prof === 'none' ? 1 : 4 });
const tp = new Promise((r) => (done = r));
await send('Tracing.start', { traceConfig: { includedCategories: ['devtools.timeline', 'v8.execute', 'disabled-by-default-devtools.timeline', 'blink.user_timing'], recordMode: 'recordContinuously' }, transferMode: 'ReportEvents' });
await S('Page.navigate', { url }); await sleep(+secs * 1000);
await send('Tracing.end'); await tp;
// main thread: the thread with the most RunTask events in the page's renderer
const byTid = new Map(); for (const e of events) if (e.name === 'RunTask' && e.ph === 'X') byTid.set(e.pid + ':' + e.tid, (byTid.get(e.pid + ':' + e.tid) || 0) + 1);
const meta = events.filter((e) => e.name === 'thread_name'); const mainKey = [...byTid.entries()].filter(([k]) => meta.some((m) => m.pid + ':' + m.tid === k && m.args.name === 'CrRendererMain')).sort((a, b) => b[1] - a[1])[0][0];
const ev = events.filter((e) => e.pid + ':' + e.tid === mainKey && e.ph === 'X' && e.dur != null).sort((a, b) => a.ts - b.ts || b.dur - a.dur);
const tasks = ev.filter((e) => e.name === 'RunTask' && e.dur > 50000);
const t0 = ev[0].ts; const res = [];
for (const t of tasks) { const kids = ev.filter((e) => e !== t && e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur); const agg = {};
  // exclusive time per name: sum durations of events that have no longer parent inside the task except the task itself -> approximate with depth<=2 by nesting walk
  const stack = []; for (const e of kids) { while (stack.length && stack[stack.length - 1].ts + stack[stack.length - 1].dur <= e.ts) stack.pop(); const parent = stack[stack.length - 1]; const self = e.dur - kids.filter((k) => k !== e && k.ts >= e.ts && k.ts + k.dur <= e.ts + e.dur && (!stack.length || true) && k.__p === e).reduce((a, k) => a + k.dur, 0); e.__p = parent; stack.push(e); }
  for (const e of kids) { if (e.__p) { e.__p.__c = (e.__p.__c || 0) + e.dur; } }
  for (const e of kids) { const self = e.dur - (e.__c || 0); const k = e.name + (e.args?.data?.functionName ? ':' + e.args.data.functionName : '') + (e.args?.data?.url ? ' ' + e.args.data.url.replace(/^.*\/assets\//, '') : ''); agg[k] = (agg[k] || 0) + self; }
  res.push({ start: Math.round((t.ts - t0) / 1000), dur: Math.round(t.dur / 1000), top: Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => k + ' ' + Math.round(v / 1000)) }); }
fs.writeFileSync(out, JSON.stringify(res, null, 1));
for (const r of res) console.log(r.start, r.dur, r.top.join(' | '));
process.kill(-chrome.pid); process.exit(0);
