export { fmtAge } from './ics.js?v=6dacadda1d';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const SVG_NS = 'http://www.w3.org/2000/svg';

function apply(node, attrs) {
  if (!attrs) return;
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') {
      for (const [p, val] of Object.entries(v)) {
        if (p.startsWith('--')) node.style.setProperty(p, val);
        else node.style[p] = val;
      }
    }
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
}

function append(node, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) append(node, k);
    else node.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export function h(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  apply(node, attrs);
  append(node, kids);
  return node;
}

export function s(tag, attrs, ...kids) {
  const node = document.createElementNS(SVG_NS, tag);
  apply(node, attrs);
  append(node, kids);
  return node;
}

/** A turn of the event loop, so a long job is cut into tasks the browser can interleave with input. */
export const yieldNow = () => (globalThis.scheduler && scheduler.yield ? scheduler.yield() : new Promise((r) => setTimeout(r, 0)));

// one formatter: toLocaleString builds a new one on every call, and the tables format thousands of numbers
const INT = new Intl.NumberFormat('en-US');
export const fmtInt = (n) => (n == null ? '–' : INT.format(Number(n)));

export function fmtScore(v) {
  return v == null ? '–' : v.toFixed(2);
}

export function fmtBytes(b) {
  if (b == null) return '';
  if (b >= 1e6) return (b / 1e6).toFixed(b >= 1e7 ? 0 : 1) + ' MB';
  if (b >= 1e3) return Math.round(b / 1e3) + ' kB';
  return b + ' B';
}

export function isHttp(u) {
  return typeof u === 'string' && /^https?:\/\//i.test(u);
}

const webLink = (url, text) => h('a', { href: url, rel: 'noopener', target: '_blank' }, text);

/** Turn urls and DOIs (`doi:10.…`, or bare) in plain text into links. A DOI may hold brackets. Returns an array of nodes. */
export function linkify(text) {
  if (!text) return [];
  const out = [];
  const re = /https?:\/\/[^\s;,<>"]+|(?:doi:\s*)?10\.\d{4,9}\/[^\s;,<>"]+/gi;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    let t = m[0].replace(/[.:]+$/, '');
    while (t.endsWith(')') && t.split('(').length < t.split(')').length) t = t.slice(0, -1).replace(/[.:]+$/, '');
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(webLink(/^http/i.test(t) ? t : 'https://doi.org/' + t.replace(/^doi:\s*/i, ''), t));
    last = re.lastIndex = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** A citation with its web address: the links written in it, or, when it has none, the address behind it. */
export function citation(text, link) {
  const parts = linkify(text);
  if (!isHttp(link) || parts.some((p) => typeof p !== 'string')) return parts;
  return [webLink(link, text || link)];
}

/**
 * A reference of a link. Its address was checked at build time (metaweb/reference_links.csv), so a DOI in the text that differs from it is
 * wrong and stays plain. Without an address, a citation with a year gets a search for its title.
 */
export function reference(text, link) {
  const key = (u) => decodeURIComponent(u).toLowerCase();
  if (isHttp(link)) {
    const parts = linkify(text);
    return parts.some((p) => typeof p !== 'string' && key(p.getAttribute('href')) === key(link)) ? parts : [webLink(link, text || link)];
  }
  if (!text || !/\b(1[89]|20)\d\d\b/.test(text) || text.length < 40) return [text || '\u2013'];
  return [text, ' ', h('a', { class: 'mw-find', href: 'https://scholar.google.com/scholar?q=' + encodeURIComponent(text.slice(0, 250)), rel: 'noopener', target: '_blank' }, 'Search for it')];
}

/** The release id (index.html, written by build/stamp.mjs) on a file the page fetches: the browser's cache then holds one copy per release. */
export function vurl(url) {
  const v = globalThis.HYRAX_V;
  return v ? `${url}${url.includes('?') ? '&' : '?'}v=${v}` : url;
}

export async function fetchJSON(url, onProgress, totalHint) {
  const res = await fetch(vurl(url));
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  if (!onProgress || !res.body) return res.json();
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress(got, totalHint);
  }
  return JSON.parse(await new Blob(chunks).text());
}

/** Call fn(width) now and whenever the element's width changes. Deferred a frame, so fn may resize the element. */
export function observeWidth(el, fn) {
  let last = -1;
  let raf = 0;
  const check = () => {
    raf = 0;
    const w = el.clientWidth;
    if (w !== last) {
      last = w;
      fn(w);
    }
  };
  const ro = new ResizeObserver(() => {
    if (!raf) raf = requestAnimationFrame(check);
  });
  ro.observe(el);
  return () => {
    ro.disconnect();
    cancelAnimationFrame(raf);
  };
}

/** Run fn once, when el comes within `margin` px of the viewport. Returns a cancel function. */
export function whenNear(el, margin, fn) {
  const io = new IntersectionObserver(
    (ents) => {
      if (!ents.some((x) => x.isIntersecting)) return;
      io.disconnect();
      fn();
    },
    { rootMargin: `${margin}px 0px` },
  );
  io.observe(el);
  return () => io.disconnect();
}

export function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

/** The reasons a score is withheld come joined with " | "; read them as one sentence. */
export function joinReasons(r) {
  return typeof r === 'string' ? r.replace(/\s*\|\s*/g, '; ').trim() : '';
}

/** True when the quality notes of a set warn of a few listed references (link completeness is then near-saturated by construction). */
export function fewRefs(q) {
  return !!q && Object.values(q).some((v) => typeof v === 'string' && /only \d+ listed reference|few reference|read it with care/i.test(v));
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function icon(name) {
  const paths = {
    down: 'M8 2v8m0 0L4.5 6.5M8 10l3.5-3.5M2.5 13.5h11',
    external: 'M9 2.5h4.5V7M13.5 2.5L7 9M11 9.5v3.5H3V5h3.5',
    plus: 'M8 3v10M3 8h10',
    minus: 'M3 8h10',
    reset: 'M3 8a5 5 0 1 0 1.8-3.8M3 2.5v3h3',
    sortup: 'M4 10l4-4 4 4',
    sortdown: 'M4 6l4 4 4-4',
    x: 'M4 4l8 8M12 4l-8 8',
    warn: 'M8 2.5L14 13H2L8 2.5zM8 6.5v3M8 11.2v.1',
  };
  const svg = s('svg', { viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': 'true', class: 'ic' });
  svg.append(s('path', { d: paths[name], fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  return svg;
}

/** The About illustration and the decorative error-page plate (build/hyrax.py). */
export function hyraxFigure({ about = false } = {}) {
  if (!about) {
    return h('figure', { class: 'hyrax-fig' }, h('img', { src: vurl('assets/img/hyrax.webp'), width: 960, height: 613, alt: '' }));
  }
  const src = vurl('assets/img/hyrax-about.webp');
  const alt = 'A golden-brown rock hyrax leans towards a circular evolutionary tree.';
  return h('figure', { class: 'hyrax-fig' },
    h('a', { href: src },
      h('span', { class: 'sr' }, 'View full-size image. '),
      h('img', { src, width: 960, height: 540, alt })));
}

/** A shared tooltip element, positioned near the pointer. */
let tipEl;
export function tip() {
  if (!tipEl) {
    tipEl = h('div', { class: 'tip', role: 'presentation', hidden: true });
    document.body.append(tipEl);
  }
  return {
    show(content, x, y) {
      tipEl.replaceChildren(...(Array.isArray(content) ? content : [content]));
      tipEl.hidden = false;
      const r = tipEl.getBoundingClientRect();
      let left = x + 14;
      let top = y + 16;
      if (left + r.width > window.innerWidth - 8) left = Math.max(8, x - r.width - 14);
      if (top + r.height > window.innerHeight - 8) top = Math.max(8, y - r.height - 12);
      tipEl.style.left = left + 'px';
      tipEl.style.top = top + 'px';
    },
    hide() {
      if (tipEl) tipEl.hidden = true;
    },
  };
}

/** Roving tabindex over a list of focusable elements, driven by the arrow keys. */
export function roving(container, getItems, onMove) {
  container.addEventListener('keydown', (e) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const items = getItems();
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    let n = i;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = Math.max(0, i - 1);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = Math.min(items.length - 1, i + 1);
    else if (e.key === 'Home') n = 0;
    else n = items.length - 1;
    e.preventDefault();
    items[i].tabIndex = -1;
    items[n].tabIndex = 0;
    items[n].focus();
    if (onMove) onMove(items[n]);
  });
  container.addEventListener('focusin', (e) => {
    const items = getItems();
    if (!items.includes(e.target)) return;
    for (const it of items) it.tabIndex = it === e.target ? 0 : -1;
  });
}
