#!/usr/bin/env node
// Stamps the release id on every file the site loads, so a browser never mixes files of two releases (GitHub Pages lets a browser keep each file for
// 10 minutes, so after a release a cached util.js could meet a new setpage.js). Run before every push:  node site/build/stamp.mjs   (or stamp.sh)
//   node site/build/stamp.mjs            write the id (a hash of what the site serves) into index.html, assets/js/*.js and assets/css/*.css
//   node site/build/stamp.mjs --check    fail if any of them carries another id (nothing is written)
//   node site/build/stamp.mjs --id abc   use this id instead of the hash
// The id is `?v=<10 hex>` on: index.html's stylesheet, script, preload and modulepreload links and `window.HYRAX_V`; every relative import and
// import() in assets/js; the fonts in the css. At run time `vurl()` in util.js adds it to the JSON files and rasters the page fetches (fetchJSON, the
// hero's images), and index.html's inline script to what it preloads. The id is a hash of the site's files with the stamps removed, so stamping
// twice changes nothing, and a release that changes no file keeps its id (and the browsers' caches).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const check = argv.includes('--check');
const given = argv.includes('--id') ? argv[argv.indexOf('--id') + 1] : null;

const list = (dir, ext) => (fs.existsSync(path.join(site, dir)) ? fs.readdirSync(path.join(site, dir)).filter((f) => f.endsWith(ext)).sort().map((f) => path.join(dir, f)) : []);
const STAMPED = ['index.html', ...list('assets/js', '.js'), ...list('assets/css', '.css')];
const walk = (dir) => {
  const out = [];
  for (const e of fs.readdirSync(path.join(site, dir), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(rel));
    else out.push(rel);
  }
  return out;
};
// what the browser loads and that is not stamped text: data, rasters, pictures, fonts (the duckdb engine and the downloads are left out: large and fixed)
const OTHER = [...list('data', '.json'), ...(fs.existsSync(path.join(site, 'data/sets')) ? list('data/sets', '.json') : []), ...list('data/views', '.json'), ...walk('assets/hero'), ...walk('assets/img'), ...walk('assets/fonts'), 'assets/favicon.svg'].filter((f) => fs.existsSync(path.join(site, f)));

const V = /\?v=[0-9a-f]+/g;
const HV = /(window\.HYRAX_V = ')[0-9a-f]*(')/;
const read = (f) => fs.readFileSync(path.join(site, f), 'utf8');
const idOf = () => {
  const h = crypto.createHash('sha256');
  for (const f of STAMPED) h.update(f + '\0').update(read(f).replace(V, '').replace(HV, "$1$2")).update('\0');
  for (const f of OTHER) h.update(f + '\0').update(fs.readFileSync(path.join(site, f))).update('\0');
  return h.digest('hex').slice(0, 10);
};
const id = given || idOf();
if (!/^[0-9a-f]{4,}$/.test(id)) throw new Error(`the id must be hex, not "${id}"`);

const IMPORT = /(\bfrom\s*|\bimport\s*\(\s*)(['"])(\.{1,2}\/[^'"?]+)(?:\?v=[0-9a-f]*)?\2/g;
const stamp = (f, text) => {
  if (f === 'index.html') {
    return text
      .replace(/(\b(?:href|src)=")((?:assets|data)\/[^"?]+)(?:\?v=[0-9a-f]*)?"/g, `$1$2?v=${id}"`)
      .replace(HV, `$1${id}$2`);
  }
  if (f.endsWith('.css')) return text.replace(/url\("(\.\.\/[^"?]+)(?:\?v=[0-9a-f]*)?"\)/g, `url("$1?v=${id}")`);
  return text.replace(IMPORT, (m, pre, q, spec) => `${pre}${q}${spec}?v=${id}${q}`);
};

let changed = 0;
const bad = [];
for (const f of STAMPED) {
  const before = read(f);
  const after = stamp(f, before);
  if (check) {
    if (after !== before) bad.push(f);
  } else if (after !== before) {
    fs.writeFileSync(path.join(site, f), after);
    changed++;
  }
}
if (check) {
  // every import carries the id; nothing carries another one
  for (const f of STAMPED) {
    const t = read(f);
    for (const m of t.matchAll(V)) if (m[0] !== `?v=${id}` && !bad.includes(f)) bad.push(f);
    if (f.startsWith('assets/js/') && [...t.matchAll(IMPORT)].some((m) => !m[0].includes(`?v=${id}`)) && !bad.includes(f)) bad.push(f);
  }
  if (bad.length) {
    console.error(`not stamped with ?v=${id}: ${bad.join(', ')}\nrun: node site/build/stamp.mjs  (before every push)`);
    process.exit(1);
  }
  console.log(`stamp ok: ?v=${id} on ${STAMPED.length} files`);
} else console.log(`stamped ?v=${id}: ${changed} of ${STAMPED.length} files changed`);
