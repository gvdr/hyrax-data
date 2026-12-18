// Newick parser for trees with up to ~10,000 tips. Iterative, so a ladder-shaped tree cannot overflow the stack.
//
// Node numbering: tips 0..nTips-1 in order of appearance (the tip index used by the data), internal nodes after
// them in closing order, so children come before parents and the root is last. Every internal node's tips form
// one contiguous range [lo, hi]. Ages are rootAge minus depth from the root, in Myr.

export function parseNewick(s, rootAge) {
  const n = s.length;
  const leafLen = [];
  const internals = []; // { kids, len }; a child reference < 0 is internal number -(ref + 1)
  const open = [];
  let rootRef = 0;
  let i = 0;

  const readLabel = () => {
    if (s[i] === "'") {
      i++;
      while (i < n && !(s[i] === "'" && s[i + 1] !== "'")) i += s[i] === "'" ? 2 : 1;
      i++;
    } else {
      while (i < n && !':,();'.includes(s[i])) i++;
    }
  };
  const readLen = () => {
    if (s[i] !== ':') return 0;
    i++;
    const st = i;
    while (i < n && !',();'.includes(s[i])) i++;
    const v = parseFloat(s.slice(st, i));
    return Number.isFinite(v) ? v : 0;
  };

  while (i < n) {
    const c = s[i];
    if (c === '(') {
      open.push([]);
      i++;
    } else if (c === ')') {
      i++;
      readLabel();
      const len = readLen();
      internals.push({ kids: open.pop(), len });
      const ref = -internals.length;
      if (open.length) open[open.length - 1].push(ref);
      else rootRef = ref;
    } else if (c === ',' || c === ';' || c === ' ' || c === '\n' || c === '\r' || c === '\t') {
      i++;
    } else {
      readLabel();
      const len = readLen();
      leafLen.push(len);
      const id = leafLen.length - 1;
      if (open.length) open[open.length - 1].push(id);
      else rootRef = id;
    }
  }

  return assemble(leafLen, internals, rootRef, rootAge, null);
}

/**
 * Typed-array tree from branch lengths. leafLen[k] is the length above tip k; internals[k] = { kids, len, nReal? } in
 * closing order (a kid reference < 0 is internal number -(ref + 1)). Kids from index nReal on (default all) are fan
 * kids: leaves in `fanLeaf` that hang at their parent's age and are drawn by the figure as a short fixed-length stub.
 * They count in the tip range of their ancestors but not in the position (u) of their parent.
 */
export function assemble(leafLen, internals, rootRef, rootAge, fanLeaf) {
  const nLeaves = leafLen.length;
  const N = nLeaves + internals.length;
  const parent = new Int32Array(N).fill(-1);
  const len = new Float64Array(N);
  for (let k = 0; k < nLeaves; k++) len[k] = leafLen[k];
  const childStart = new Int32Array(N);
  const childEnd = new Int32Array(N);
  const realEnd = new Int32Array(N);
  let total = 0;
  for (const it of internals) total += it.kids.length;
  const childList = new Int32Array(total);
  let p = 0;
  for (let k = 0; k < internals.length; k++) {
    const id = nLeaves + k;
    childStart[id] = p;
    for (const ref of internals[k].kids) {
      const cid = ref < 0 ? nLeaves - ref - 1 : ref;
      childList[p++] = cid;
      parent[cid] = id;
    }
    childEnd[id] = p;
    realEnd[id] = p - (internals[k].kids.length - (internals[k].nReal ?? internals[k].kids.length));
    len[id] = internals[k].len;
  }
  const root = rootRef < 0 ? nLeaves - rootRef - 1 : rootRef;

  const depth = new Float64Array(N);
  for (let id = N - 1; id >= 0; id--) {
    if (id !== root && parent[id] >= 0) depth[id] = depth[parent[id]] + len[id];
  }
  const lo = new Int32Array(N);
  const hi = new Int32Array(N);
  const u = new Float64Array(N);
  const maxTipDepth = new Float64Array(N);
  for (let id = 0; id < nLeaves; id++) {
    lo[id] = id;
    hi[id] = id;
    u[id] = id + 0.5;
    maxTipDepth[id] = depth[id];
  }
  for (let id = nLeaves; id < N; id++) {
    const a = childStart[id];
    const b = childEnd[id];
    let l = 1e9;
    let hh = -1;
    let md = -1;
    for (let j = a; j < b; j++) {
      const c = childList[j];
      if (lo[c] < l) l = lo[c];
      if (hi[c] > hh) hh = hi[c];
      if (maxTipDepth[c] > md) md = maxTipDepth[c];
    }
    lo[id] = l;
    hi[id] = hh;
    maxTipDepth[id] = md;
    u[id] = (u[childList[a]] + u[childList[realEnd[id] - 1]]) / 2;
  }
  const age = new Float64Array(N);
  const minTipAge = new Float64Array(N);
  for (let id = 0; id < N; id++) {
    age[id] = rootAge - depth[id];
    minTipAge[id] = rootAge - maxTipDepth[id];
  }
  return { nTips: nLeaves, nNodes: N, root, parent, childStart, childEnd, realEnd, childList, lo, hi, u, age, minTipAge, rootAge, fan: fanLeaf };
}
