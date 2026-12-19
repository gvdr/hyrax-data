DuckDB-WASM 1.32.0 (MIT licence), https://github.com/duckdb/duckdb-wasm
Files copied unmodified from the npm package @duckdb/duckdb-wasm@1.32.0 (dist/):
  duckdb-eh.wasm and duckdb-browser-eh.worker.js (the exception-handling build only; the mvp build is not shipped)
duckdb-browser.mjs is dist/duckdb-browser.mjs with its one dependency, apache-arrow 17.0.0 (Apache-2.0 licence,
https://github.com/apache/arrow-js), bundled in so that it needs nothing else:
  esbuild entry.mjs --bundle --format=esm --platform=browser --minify --legal-comments=none
The string cdn.jsdelivr.net inside it belongs to a helper that the page never calls.
Self-hosted: the Metaweb page loads these from this folder and nothing from a CDN.
MIT licence: permission is granted, free of charge, to use, copy, modify and distribute this software, provided
the copyright and permission notice of the DuckDB-WASM authors is kept. The software is provided "as is".
