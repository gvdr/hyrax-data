import fs from 'node:fs';
export function summarize(file) {
  const r = JSON.parse(fs.readFileSync(file)); const m = r.m;
  const lt = m.lt.filter((x) => x[1] >= 50); const tbt = lt.reduce((a, x) => a + x[1] - 50, 0);
  const since = Math.max(m.marks.content || 0, m.marks.heroPainted || 0); // interactive means: the page is there and drawn
  const d = m.delays.filter((x) => x[0] > since);
  let lastBad = -1; d.forEach((x, i) => { if (x[1] > 100) lastBad = i; });
  const tti = lastBad === d.length - 1 ? null : d[lastBad + 1][0];
  const r0 = r.reqs.find((q) => q.type === 'Document'); const T0 = r0.t0; const done = r.reqs.filter((q) => q.t1);
  const kb = (t) => Math.round(done.filter((q) => (q.t1 - T0) * 1000 <= t).reduce((a, q) => a + (q.bytes || 0), 0) / 1000);
  const heroT = m.marks.heroPainted;
  return { fcp: m.paint['first-contentful-paint'], lcp: m.lcp, content: m.marks.content, h1: m.marks.h1, hero: m.marks.hero, heroPainted: m.marks.heroPainted, fig: m.marks.fig, figPainted: m.marks.figPainted, setsPainted: m.marks.setsPainted, tti, cls: m.cls, nLong: lt.length, ltTotal: Math.round(lt.reduce((a, x) => a + x[1], 0)), tbt: Math.round(tbt), maxLong: Math.round(Math.max(0, ...lt.map((x) => x[1]))), kbTotal: kb(1e9), kbAtHero: heroT ? kb(heroT) : null, nReq: done.length, errors: r.logs.length, logs: r.logs };
}
if ((process.argv[1] || '').endsWith('summarize.mjs')) for (const f of process.argv.slice(2)) console.log(f, JSON.stringify(summarize(f)));
