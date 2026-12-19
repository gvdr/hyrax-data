// usage: node pageeval.mjs <url> <width> <height> <waitMs> <expr-file> [dpr] [screenshot.png]
import fs from 'node:fs'; import { spawn } from 'node:child_process';
const [url, W, H, wait, exprFile, dpr = '1', shot] = process.argv.slice(2);
const PORT = 9900 + Math.floor(Math.random() * 90);
const chrome = spawn((process.env.CHROME || 'google-chrome'), ['--headless=new', '--no-sandbox', '--disable-gpu', '--ignore-certificate-errors', `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/perf/pe${PORT}`, 'about:blank'], { env: { ...process.env, LD_LIBRARY_PATH: process.env.HOME + '/chromelibs/usr/lib/x86_64-linux-gnu' }, stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ver; for (let i = 0; i < 50; i++) { try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); break; } catch { await sleep(200); } }
const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); const logs = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(new Error(JSON.stringify(d.error))) : p.res(d.result); } else if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) logs.push(d.params.args.map((a) => a.value ?? a.description).join(' ')); else if (d.method === 'Runtime.exceptionThrown') logs.push('exception ' + d.params.exceptionDetails.text + ' ' + (d.params.exceptionDetails.exception?.description || '')); else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') logs.push('log ' + d.params.entry.text + ' ' + d.params.entry.url); };
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const S = (m, p) => send(m, p, sessionId);
await S('Page.enable'); await S('Runtime.enable'); await S('Log.enable');
await S('Emulation.setDeviceMetricsOverride', { width: +W, height: +H, deviceScaleFactor: +dpr, mobile: +W < 700 });
await S('Page.addScriptToEvaluateOnNewDocument', { source: `window.__cls=[];new PerformanceObserver(l=>l.getEntries().forEach(e=>{if(!e.hadRecentInput)window.__cls.push({v:e.value,t:e.startTime,s:(e.sources||[]).map(x=>({n:(x.node&&(x.node.className||x.node.nodeName))+'',a:x.previousRect.y+','+x.previousRect.height,b:x.currentRect.y+','+x.currentRect.height}))})})).observe({type:'layout-shift',buffered:true});` });
await S('Page.navigate', { url });
await sleep(+wait);
for (const a of JSON.parse(process.env.ACTIONS || '[]')) {
  if (a.t === 'move') await S('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y });
  else if (a.t === 'click') { await S('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y }); await S('Input.dispatchMouseEvent', { type: 'mousePressed', x: a.x, y: a.y, button: 'left', clickCount: 1 }); await S('Input.dispatchMouseEvent', { type: 'mouseReleased', x: a.x, y: a.y, button: 'left', clickCount: 1 }); }
  else if (a.t === 'scroll') await S('Runtime.evaluate', { expression: `window.scrollTo(0,${a.y})` });
  await sleep(a.w || 800);
}
const expr = fs.readFileSync(exprFile, 'utf8');
const r = await S('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
console.log(JSON.stringify(r.result.value ?? r.exceptionDetails, null, 1));
if (shot) { const clip = process.env.CLIP ? (([x, y, w, h, sc]) => ({ x, y, width: w, height: h, scale: sc }))(process.env.CLIP.split(',').map(Number)) : undefined; const s = await S('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!process.env.FULL, clip }); fs.writeFileSync(shot, Buffer.from(s.data, 'base64')); }
console.log('console:', JSON.stringify(logs));
ws.close(); chrome.kill(); process.exit(0);
