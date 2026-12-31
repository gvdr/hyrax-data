// Bulky downloads (large zips, the metatree posterior, the metaweb tables) are GitHub release assets, listed in
// data/assets.json with name, size, sha256 and url. A download button uses that url when its file is listed.

import { fetchJSON, isHttp, fmtBytes } from './util.js?v=43a82f60bb';

export const HOSTED = 'hosted as a GitHub release asset';

function normalise(j) {
  const list = Array.isArray(j) ? j : Array.isArray(j?.assets) ? j.assets : j && typeof j === 'object' ? Object.entries(j).filter(([, v]) => v && typeof v === 'object').map(([name, v]) => ({ name, ...v })) : [];
  const map = new Map();
  for (const a of list) {
    const name = a && (a.file ?? a.name);
    if (typeof name === 'string' && typeof a.url === 'string' && isHttp(a.url) && a.url.startsWith('https://')) map.set(name, a);
  }
  map.release = typeof j?.version === 'string' ? j.version : null; // the data release, for the citation
  return map;
}

/** The release assets by name; empty when data/assets.json is absent. */
export async function loadAssets() {
  try {
    return normalise(await fetchJSON('data/assets.json'));
  } catch {
    return new Map();
  }
}

/** The release asset for a site path such as data/metatree/<file>. A release has no folders: data/metaweb/links.csv.gz is the asset metaweb-links.csv.gz. */
export function assetFor(app, path) {
  const m = app && app.assets;
  if (!m || !m.size || !path) return null;
  const p = String(path).replace(/^\.?\//, '');
  const bare = p.replace(/^data\//, '');
  return m.get(p) || m.get(bare) || m.get(bare.replace(/\//g, '-')) || m.get(bare.split('/').pop()) || null;
}

/** Where a set's zip is downloaded from: the release asset when it is listed in assets.json, else the file beside the site. */
export function downloadOf(app, s) {
  const asset = assetFor(app, s.download);
  return { asset, href: asset ? asset.url : s.download, size: asset ? asset.size : s.download_bytes };
}

/** "46 MB, hosted as a GitHub release asset" */
export const hostedNote = (a) => `${fmtBytes(a.size)}, ${HOSTED}`;
