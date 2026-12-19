import fs from 'node:fs'; import zlib from 'node:zlib';
function dec(f) { const b = fs.readFileSync(f); let p = 8; let w, h, ct, idat = [];
  while (p < b.length) { const len = b.readUInt32BE(p); const t = b.toString('ascii', p + 4, p + 8); const d = b.subarray(p + 8, p + 8 + len); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (t === 'IDAT') idat.push(d); p += 12 + len; }
  const bpp = ct === 6 ? 4 : 3; const raw = zlib.inflateSync(Buffer.concat(idat)); const out = Buffer.alloc(w * h * bpp); const stride = w * bpp;
  for (let y = 0; y < h; y++) { const ft = raw[y * (stride + 1)]; const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)); const cur = out.subarray(y * stride, (y + 1) * stride); const prev = y ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) { const a = x >= bpp ? cur[x - bpp] : 0, bb = prev ? prev[x] : 0, c = prev && x >= bpp ? prev[x - bpp] : 0; let v = src[x];
      if (ft === 1) v += a; else if (ft === 2) v += bb; else if (ft === 3) v += (a + bb) >> 1; else if (ft === 4) { const pa = Math.abs(bb - c), pb = Math.abs(a - c), pc = Math.abs(a + bb - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? bb : c; } cur[x] = v & 255; } }
  return { w, h, bpp, d: out }; }
const [fa, fb, x0, y0, x1, y1, outf] = process.argv.slice(2); const A = dec(fa), B = dec(fb);
if (A.w !== B.w || A.h !== B.h) { console.log('size differs', A.w, A.h, B.w, B.h); process.exit(1); }
let sum = 0, n = 0, big = 0, max = 0, sumsq = 0; const [X0, Y0, X1, Y1] = [+x0, +y0, +x1, +y1];
for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { let m = 0; for (let c = 0; c < 3; c++) { const d = Math.abs(A.d[(y * A.w + x) * A.bpp + c] - B.d[(y * B.w + x) * B.bpp + c]); m = Math.max(m, d); sum += d; } n += 3; if (m > 12) big++; if (m > max) max = m; }
console.log(`meanAbs=${(sum / n).toFixed(3)} pixels>12: ${big} (${(100 * big / ((X1 - X0) * (Y1 - Y0))).toFixed(2)}%) max=${max}`);

// blurred: mean over 8x8 blocks
let bs = 0, bn = 0, bbig = 0, bmax = 0;
for (let by = Y0; by + 8 <= Y1; by += 8) for (let bx = X0; bx + 8 <= X1; bx += 8) { let m = 0; for (let c = 0; c < 3; c++) { let sa = 0, sb = 0; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { sa += A.d[((by + y) * A.w + bx + x) * A.bpp + c]; sb += B.d[((by + y) * B.w + bx + x) * B.bpp + c]; } m = Math.max(m, Math.abs(sa - sb) / 64); bs += Math.abs(sa - sb) / 64; bn++; } if (m > 6) bbig++; if (m > bmax) bmax = m; }
console.log(`blocks8: meanAbs=${(bs / bn).toFixed(3)} blocks>6: ${bbig} of ${Math.floor((Y1 - Y0) / 8) * Math.floor((X1 - X0) / 8)} max=${bmax.toFixed(1)}`);
