// usage: node server.mjs <root> <port>   -- GH-Pages-like: gzip text types, max-age=600, no range
import http2 from 'node:http2'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
const root = path.resolve(process.argv[2]); const port = +process.argv[3];
const T = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.wasm':'application/wasm','.webp':'image/webp','.avif':'image/avif','.png':'image/png','.parquet':'application/octet-stream','.csv':'text/csv','.md':'text/markdown','.gz':'application/gzip','.txt':'text/plain','.tre':'text/plain','.zip':'application/zip' };
const GZ = new Set(['.html','.js','.mjs','.css','.json','.svg','.csv','.md','.txt','.tre','.wasm']);
const cache = new Map();
http2.createSecureServer({ key: fs.readFileSync('/tmp/perf/key.pem'), cert: fs.readFileSync('/tmp/perf/cert.pem'), allowHTTP1: true }, (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'https://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  const ext = path.extname(f); const h = { 'Content-Type': T[ext] || 'application/octet-stream', 'Cache-Control': 'max-age=600', 'Access-Control-Allow-Origin': '*' };
  const gz = GZ.has(ext) && ext !== '.wasm' && /gzip/.test(req.headers['accept-encoding'] || '');
  if (gz) {
    const st = fs.statSync(f); const k = f + st.mtimeMs;
    if (!cache.has(k)) cache.set(k, zlib.gzipSync(fs.readFileSync(f), { level: 9 }));
    const b = cache.get(k); h['Content-Encoding'] = 'gzip'; h['Content-Length'] = b.length; res.writeHead(200, h); return res.end(b);
  }
  h['Content-Length'] = fs.statSync(f).size; res.writeHead(200, h); fs.createReadStream(f).pipe(res);
}).listen(port, '127.0.0.1');
