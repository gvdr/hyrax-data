import fs from 'node:fs'; import { summarize } from './summarize.mjs';
const med = (a) => { a = a.filter((x) => x != null && !isNaN(x)).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
export function collect(label, name) {
  const files = fs.readdirSync('/tmp/perf/runs').filter((f) => new RegExp('^' + label + '-' + name + '-\\d+\\.json$').test(f)).map((f) => '/tmp/perf/runs/' + f);
  const sums = files.map(summarize); if (!sums.length) return null;
  const out = { n: sums.length };
  for (const k of Object.keys(sums[0])) if (typeof sums[0][k] === 'number' || sums[0][k] == null) out[k] = med(sums.map((s) => s[k]));
  out.files = files; out.sums = sums; return out;
}
export const f = (v) => (v == null ? 'n/a' : v >= 1000 ? (v / 1000).toFixed(2) + ' s' : Math.round(v) + ' ms');
export function longTasks(file, n = 4) { const r = JSON.parse(fs.readFileSync(file)); return (r.spans || []).sort((a, b) => b.dur - a.dur).slice(0, n).map((s) => `${Math.round(s.dur)} ms at ${(s.start / 1000).toFixed(1)} s: ${s.top.slice(0, 3).map(([k, v]) => `${k.replace(/ js\//, ' ')} ${v}`).join('; ')}`); }
if ((process.argv[1] || '').endsWith('report.mjs')) {
  const [a, b] = process.argv.slice(2);
  for (const name of ['overview', 'sets', 'set', 'metaweb', 'overview-m', 'overview-dt3g']) {
    const A = collect(a, name), B = collect(b, name); if (!A) continue;
    console.log('##', name, 'runs', A.n, B?.n);
    for (const k of ['fcp', 'content', 'h1', 'hero', 'heroPainted', 'fig', 'figPainted', 'setsPainted', 'tti', 'cls', 'nLong', 'ltTotal', 'tbt', 'maxLong', 'kbTotal', 'kbAtHero', 'nReq', 'errors']) console.log(k.padEnd(12), String(A[k] == null ? 'n/a' : Math.round(A[k] * 1000) / 1000).padEnd(10), B ? String(B[k] == null ? 'n/a' : Math.round(B[k] * 1000) / 1000) : '');
  }
}
