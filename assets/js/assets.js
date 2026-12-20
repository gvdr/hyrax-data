// Bulky downloads (large zips, the metatree posterior, the metaweb tables) are GitHub release assets, listed in
// data/assets.json with name, size, sha256 and url. A download button uses that url when its file is listed.

import { fetchJSON, isHttp, fmtBytes } from './util.js?v=ed0ae8fa6b';

export const HOSTED = 'hosted as a GitHub release asset';

function normalise(j) {
  const list = Array.isArray(j) ? j : Array.isArray(j?.assets) ? j.assets : j && typeof j === 'object' ? Object.entries(j).filter(([, v]) => v && typeof v === 'object').map(([name, v]) => ({ name, ...v })) : [];
  const map = new Map();
  for (const a of list) if (a && typeof a.name === 'string' && typeof a.url === 'string' && isHttp(a.url) && a.url.startsWith('https://')) map.set(a.name, a);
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

/** The release asset for a site path such as data/download/<id>.zip or data/metatree/<file>: matched on the path, the path without data/, then the file name. */
export function assetFor(app, path) {
  const m = app && app.assets;
  if (!m || !m.size || !path) return null;
  const p = String(path).replace(/^\.?\//, '');
  const bare = p.replace(/^data\//, '');
  return m.get(p) || m.get(bare) || m.get(bare.split('/').pop()) || null;
}

/** "46 MB, hosted as a GitHub release asset" */
export const hostedNote = (a) => `${fmtBytes(a.size)}, ${HOSTED}`;
