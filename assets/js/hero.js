// The circular figure: every recorded link of the metaweb between families of the metatree, drawn as curves bundled along the tree
// (Holten 2006, hierarchical edge bundling) around a circular tree whose radius is time.
// The 38,000 curves are not drawn here. Build time draws them into WebP rasters (build/hero-raster.mjs, from the bundled curves of build/hero.R):
// one per interaction type and time mode. This file lays the right raster on a canvas, draws the tree, the axis, the clade arcs and labels with
// vectors, and reads the figure's counts and partners from assets/hero/meta.json. The links of a hovered clade are drawn live (hero-links.js).
// Colour is time and nothing else (ics.js): present-day and Holocene links are drawn faint so the deep ones show.

import { h, fmtInt, fetchJSON, roving, observeWidth, vurl } from './util.js?v=ee78aa87d9';
import { periodOf, fmtAge } from './ics.js?v=ee78aa87d9';
import { loadLinks, arcsOf, paintArcs } from './hero-links.js?v=ee78aa87d9';
import { prepareTree, layout, paintTree, paintAxis, paintTicks, placeLabels, paintClades, A0, SPAN, YOUNG, ON, REF_R, FRAME } from './hero-paint.js?v=ee78aa87d9';

/** Key of time colours: one entry per chart unit that holds links, with the number of links and its oldest age. */
function timeKey(D) {
  const byUnit = new Map();
  D.ages.forEach((a, i) => {
    const u = periodOf(a);
    const cur = byUnit.get(u.name) || { unit: u, n: 0, old: a };
    cur.n += D.age_links[i];
    cur.old = Math.max(cur.old, a);
    byUnit.set(u.name, cur);
  });
  return [...byUnit.values()].sort((x, y) => x.old - y.old);
}

const MOBILE = () => window.matchMedia('(max-width: 700px)').matches;
/** Which raster set: 2x for any screen denser than 1, as the browser would choose for `imagesrcset="1x, 2x"` (index.html preloads the same file). */
const RES = () => ((window.devicePixelRatio || 1) > 1 ? 2 : 1);

/**
 * opts.name, opts.title, opts.framing, opts.actions: the text beside the figure (an h1, or an h2 with opts.controls); name is optional.
 * opts.controls: the type filter, the deep-time toggle, the reading line and the link counts (the Metaweb page). Without them the figure
 * is a picture with its time key; hovering a clade still highlights it and a click still opens it.
 * opts.onClade(name): what a click on a clade does; by default it opens the Metaweb page on that clade.
 */
export function buildHero(app, opts) {
  const full = !!opts.controls;
  const onClade = opts.onClade || ((name) => app.navigate('/metaweb?clade=' + encodeURIComponent(name)));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const narrow = MOBILE();
  const status = h('p', { class: 'hero-status', role: 'status' }, 'Rendering the metaweb on the metatree…');
  const reading = h('div', { class: 'hero-read', 'aria-live': 'polite' });
  const typeBar = h('div', { class: 'hero-types', role: 'group', 'aria-label': 'Interaction type' });
  const keyEl = h('ul', { class: 'hero-key', 'aria-label': 'Time colours' });
  const capEl = h('p', { class: 'hero-cap' });
  const proxies = h('ul', { class: 'sr', 'aria-label': 'Clades of the metatree' });
  const stage = h('div', { class: 'hero-stage' });
  const alt = h('p', { class: 'sr', id: 'hero-alt' });
  const fig = h('figure', { class: 'hero-fig', 'aria-labelledby': 'hero-alt' }, stage, alt, proxies);
  const top = h('div', { class: 'hero-top' }, h(full ? 'h2' : 'h1', { id: 'hero-h' }, opts.title), opts.name ? h('p', { class: 'hero-name' }, opts.name) : null, h('p', { class: 'hero-frame' }, opts.framing), opts.actions || null);
  const spotRow = h('div', { class: 'hero-spot' });
  const side = full ? h('div', { class: 'hero-side' }, narrow ? null : [typeBar, spotRow, reading], keyEl) : null;
  const foot = h('div', { class: 'hero-foot' }, full ? null : keyEl, capEl);
  const el = h('section', { class: 'hero' + (full ? ' full' : ''), 'aria-labelledby': 'hero-h' }, top, side, fig, foot, status);

  let ready;
  const readyP = new Promise((r) => (ready = r)); // the first picture is on screen (or there will be none)
  let alive = true;
  let stopObserve = () => {};
  let raf = 0;
  let animRaf = 0;
  let idle = 0;
  const cleanup = () => {
    alive = false;
    stopObserve();
    cancelAnimationFrame(raf);
    cancelAnimationFrame(animRaf);
    if (idle) (window.cancelIdleCallback || clearTimeout)(idle);
  };

  // a leaf made of unclassified tips has no family to look up: it opens its clade
  const nameFor = (D, leaf, c) => (leaf >= 0 && !D.leaves.name[leaf].endsWith(' (unclassified)') ? D.leaves.name[leaf] : c.query);

  fetchJSON('assets/hero/meta.json')
    .then(async (D) => {
      if (!alive) return;
      const c = D.counts;
      const M = prepareTree(D);
      const clades = M.clades;
      const order = M.shown.map((i) => clades[i].label);
      capEl.replaceChildren(
        `${fmtInt(c.links_between)} recorded links across ${fmtInt(c.leaves)} families on one tree (present at the rim, square-root time). Compiled across studies; some pollination networks appear both individually and pooled by family.`,
        ...(full ? [] : [' ', h('a', { href: '#/metaweb' }, 'Explore the metaweb')]),
      );
      const key = timeKey(D);
      keyEl.replaceChildren(
        ...key.map((q) =>
          h(
            'li',
            null,
            h('i', { class: 'sw', style: { background: q.unit.hex } }),
            h('span', null, q.unit.name === 'Holocene' ? 'Holocene and historical' : q.unit.name, q.old > 0 && q.unit.name !== 'Holocene' ? ` · ${fmtAge(q.old)}` : ''),
            full ? h('b', null, fmtInt(q.n)) : null,
          ),
        ),
      );
      alt.textContent = `A circular tree of ${fmtInt(c.leaves)} families with ${fmtInt(c.links_between)} recorded links drawn between them. Around the circle, clockwise from the gap at the left: ${order.join(', ')}. Radius is time, from the root at the centre to the present at the rim. The links are overwhelmingly present-day; the few with older dates are drawn in their period colours.`;

      if (narrow) {
        // a static picture (the same rasters as the desktop figure, one image); the data are read only for the counts and the order of the clades
        stage.replaceChildren(h('img', { class: 'hero-poster', src: vurl('assets/img/hero.webp'), width: 900, height: 900, alt: '', decoding: 'sync', fetchpriority: 'high' }));
        if (full) keyEl.append(h('li', { class: 'note' }, `Around the circle, clockwise from the gap at the left: ${order.join(', ')}.`));
        status.remove();
        el.dataset.state = 'done';
        ready();
        return;
      }

      // --- interactive canvas ---
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const res = RES();
      const view = h('canvas', { class: 'hero-canvas', 'aria-hidden': 'true' });
      stage.replaceChildren(view);
      const topCv = document.createElement('canvas'); // the vector strokes laid over the raster: the tree, the time rings, the axis, the ticks
      let G = null;
      let labels = [];
      let typeIdx = null;
      let spot = false;
      const state = { clade: undefined, partners: null, leaf: -1 };
      let reveal = 1;
      let drawn = false;

      // ---- the rasters: one per state ----
      const stateKey = () => (typeIdx == null ? 'all' : 't' + typeIdx) + (spot ? '-spot' : '');
      const hasFrame = (ci) => ci != null && ci >= 0 && D.partners[typeIdx == null ? 0 : typeIdx + 1][ci].total > 0;
      const urlOf = () => `assets/hero/${res}x/${stateKey()}.webp`;
      const frames = new Map();
      const loadFrame = (url, priority) => {
        let f = frames.get(url);
        if (f) {
          frames.delete(url); // most recently used last
          frames.set(url, f);
          return f;
        }
        const img = new Image();
        if (priority) img.fetchPriority = priority;
        img.src = vurl(url);
        f = { img, ready: false };
        f.p = img.decode().then(() => {
          f.ready = true;
          return f;
        });
        f.p.catch(() => frames.delete(url));
        frames.set(url, f);
        if (frames.size > 16) frames.delete(frames.keys().next().value);
        return f;
      };
      let shown = null;
      let live = false; // the first picture is on the canvas
      let pendingTimer = 0;
      /**
       * Lay the raster of the current state on the canvas as soon as it is decoded; until then the previous one stays.
       */
      const refresh = () => {
        const url = urlOf();
        const f = loadFrame(url);
        clearTimeout(pendingTimer);
        if (f.ready) {
          shown = f;
          status.remove();
          schedule();
          return;
        }
        pendingTimer = setTimeout(() => {
          if (alive) {
            status.textContent = 'Drawing this view';
            el.append(status);
          }
        }, 250);
        f.p.then(
          () => {
            if (!alive || urlOf() !== url) return;
            clearTimeout(pendingTimer);
            shown = f;
            status.remove();
            schedule();
          },
          () => {
            clearTimeout(pendingTimer);
            if (alive) {
              status.textContent = 'Could not load the figure.';
              el.append(status);
            }
          },
        );
      };

      // ---- the links of the hovered clade, each drawing kept until the figure changes size ----
      let links = null;
      const drawings = new Map();
      const wantLinks = () => {
        if (links) return;
        loadLinks().then(
          (d) => {
            links = d;
            if (alive && state.clade != null) schedule();
          },
          (e) => console.error(e), // the clade, its partners and the counts still show
        );
      };
      const drawingOf = (ci) => {
        const key = stateKey() + ci;
        let d = drawings.get(key);
        if (!d) {
          const arcs = arcsOf(links, M, ci, typeIdx);
          const k = arcs.length > 4000 ? 1 : dpr; // so many faint arcs show no more at double density
          const cv = document.createElement('canvas');
          cv.width = Math.round(G.W * k);
          cv.height = Math.round(G.H * k);
          const c2 = cv.getContext('2d');
          c2.setTransform(k, 0, 0, k, 0, 0);
          d = { cv, step: paintArcs(c2, M, G, arcs, ci, spot) };
          if (drawings.size >= 8) drawings.delete(drawings.keys().next().value);
          drawings.set(key, d);
        }
        // a slice per frame; a clade the pointer has left is not drawn further until it is hovered again
        if (d.step) {
          if (d.step()) d.step = null;
          else schedule();
        }
        return d.cv;
      };

      const compose = () => {
        raf = 0;
        if (!G || !shown) return;
        const ctx = view.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, G.W, G.H);
        ctx.save();
        if (reveal < 1) {
          ctx.beginPath();
          ctx.arc(G.cx, G.cy, (G.Rt + 140) * reveal, 0, 2 * Math.PI);
          ctx.clip();
        }
        const s = G.Rt / REF_R;
        ctx.drawImage(shown.img, G.cx - (FRAME / 2) * s, G.cy - (FRAME / 2) * s, FRAME * s, FRAME * s);
        // hovering dims the figure, the tree with it, and draws the clade's own links over it
        const dimmed = state.clade != null;
        if (dimmed) {
          ctx.fillStyle = 'rgba(29,39,51,0.92)';
          ctx.beginPath();
          ctx.arc(G.cx, G.cy, G.Rt + 3, 0, 2 * Math.PI);
          ctx.fill();
        }
        ctx.globalAlpha = dimmed ? 0.2 : 1;
        ctx.drawImage(topCv, 0, 0, G.W, G.H);
        ctx.globalAlpha = 1;
        if (links && hasFrame(state.clade)) ctx.drawImage(drawingOf(state.clade), 0, 0, G.W, G.H);
        if (state.leaf >= 0) {
          const a = M.th[state.leaf];
          const r = G.Rt * M.rn[state.leaf];
          ctx.beginPath();
          ctx.arc(G.cx + r * Math.cos(a), G.cy + r * Math.sin(a), 4.5, 0, 2 * Math.PI);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = '#fff';
          ctx.stroke();
        }
        paintClades(ctx, M, G, labels, state);
        ctx.restore();
      };
      const schedule = () => {
        if (!raf) raf = requestAnimationFrame(compose);
      };

      const drawBase = () => {
        const W = view.clientWidth;
        const H = view.clientHeight;
        if (!W || !H) return false;
        view.width = topCv.width = Math.round(W * dpr);
        view.height = topCv.height = Math.round(H * dpr);
        G = layout(M, W, H, true, 1);
        drawings.clear();
        const ctx = topCv.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        paintTree(ctx, M, G, 0.2); // the tree is laid over the links: its faint layer with the time rings, then its upper layer
        paintTree(ctx, M, G, 0.3, true);
        paintAxis(ctx, M, G);
        paintTicks(ctx, M, G);
        const mctx = view.getContext('2d');
        mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        labels = placeLabels(mctx, M, G);
        return true;
      };

      // ---- reading: partners of a clade ----
      const setHot = (ci, leaf) => {
        const next = ci == null ? null : ci;
        if (next === state.clade && leaf === state.leaf) return;
        state.clade = next;
        state.leaf = leaf;
        if (next == null) {
          state.partners = null;
          reading.replaceChildren(
            h('p', { class: 'hr-text' }, 'Hover a clade to highlight partners; click to list links.'),
          );
        } else {
          const P = D.partners[typeIdx == null ? 0 : typeIdx + 1][next];
          const top = [];
          for (let i = 0; i < P.by.length; i += 2) top.push([P.by[i], P.by[i + 1]]);
          state.partners = new Set(top.map((x) => x[0]));
          const c = clades[next];
          const within = P.within;
          const fam = leaf >= 0 && !D.leaves.name[leaf].endsWith(' (unclassified)') ? D.leaves.name[leaf] : null;
          const nm = fam ? `${fam}, ${c.label}` : c.label;
          const parts = top.slice(0, 4).map(([x, n]) => `${clades[x].label} ${fmtInt(n)}`);
          reading.replaceChildren(
            h('p', { class: 'hr-name' }, nm),
            h(
              'p',
              { class: 'hr-text' },
              P.total
                ? `${fmtInt(P.total)} links${typeIdx == null ? '' : ' of this type'} with ${top.length} other ${top.length === 1 ? 'clade' : 'clades'}${within && !top.length ? ' (all within-clade)' : ''}${parts.length ? `: ${parts.join(', ')}${top.length > 4 ? ', …' : ''}.` : '.'}`
                : `No recorded links${typeIdx == null ? '' : ' of this type'} to other clades.`,
            ),
            h('p', { class: 'hr-act' }, h('button', { type: 'button', class: 'linkbtn', onclick: () => onClade(fam || c.query) }, `List links for ${fam || c.label}`)),
          );
        }
        if (next != null) wantLinks();
        if (live) refresh();
        schedule();
      };
      setHot(null, -1);

      // ---- pointer ----
      const hit = (ev) => {
        const rect = view.getBoundingClientRect();
        const x = ev.clientX - rect.left;
        const y = ev.clientY - rect.top;
        for (const l of labels) if (x >= l.box.x0 && x <= l.box.x1 && y >= l.box.y0 && y <= l.box.y1) return { ci: l.ci, leaf: -1 };
        const dx = x - G.cx;
        const dy = y - G.cy;
        const r = Math.hypot(dx, dy);
        if (r < 0.45 * G.Rt || r > G.Rt + 30) return null;
        let t = Math.atan2(dy, dx) - A0;
        t = ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        const li = Math.floor((t / SPAN) * M.L);
        if (li < 0 || li >= M.L) return null;
        return { ci: M.cladeOf[li], leaf: r <= G.Rt + 12 ? li : -1 };
      };
      let pend = null;
      view.addEventListener('pointermove', (ev) => {
        pend = ev;
        if (view.dataset.pm) return;
        view.dataset.pm = '1';
        requestAnimationFrame(() => {
          delete view.dataset.pm;
          const hh = hit(pend);
          view.style.cursor = hh ? 'pointer' : 'default';
          if (hh) setHot(hh.ci, hh.leaf);
          else setHot(null, -1);
        });
      });
      view.addEventListener('pointerleave', () => setHot(null, -1));
      view.addEventListener('click', (ev) => {
        if (ev.pointerType && ev.pointerType !== 'mouse') {
          const hh = hit(ev);
          if (hh) setHot(hh.ci, hh.leaf);
          return;
        }
        const hh = hit(ev);
        if (!hh) return;
        const c = clades[hh.ci];
        onClade(nameFor(D, hh.leaf, c));
      });

      // ---- keyboard and screen readers: one real button per clade, driving the same highlight ----
      const btns = M.shown.map((ci) => {
        const b = h('button', { type: 'button', tabindex: '-1' }, `${clades[ci].label}, ${fmtInt(clades[ci].leaves)} ${clades[ci].leaves === 1 ? 'family' : 'families'}`);
        b.addEventListener('focus', () => setHot(ci, -1));
        b.addEventListener('click', () => onClade(clades[ci].query));
        return b;
      });
      btns[0].tabIndex = 0;
      proxies.replaceChildren(...btns.map((b) => h('li', null, b)));
      roving(proxies, () => btns, () => {});
      proxies.addEventListener('focusout', (e) => {
        if (!proxies.contains(e.relatedTarget)) setHot(null, -1);
      });

      // ---- type filter ----
      const tbtns = [];
      const mk = (label, count, idx) => {
        const b = h('button', { type: 'button', class: 'tbtn wide', 'aria-pressed': String(idx == null) }, label, h('span', { class: 'n' }, fmtInt(count)));
        b.addEventListener('click', () => {
          typeIdx = idx;
          tbtns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          const keep = state.clade;
          state.clade = -1;
          setHot(keep, state.leaf); // reads the partners of the new type
        });
        tbtns.push(b);
        return b;
      };
      typeBar.replaceChildren(h('span', { class: 'hero-label' }, 'Interaction type'), mk('All', c.links_between, null), ...D.types.map((t, i) => mk(t.label, t.links, i)));

      // ---- spotlight: an explicit view where deep time is drawn brighter than its share ----
      let deepN = 0;
      let allN = 0;
      D.ages.forEach((a, i) => {
        allN += D.age_links[i];
        if (a > YOUNG) deepN += D.age_links[i];
      });
      const spotBtn = h('button', { type: 'button', class: 'tbtn wide', 'aria-pressed': 'false' }, 'Highlight deep time');
      spotBtn.addEventListener('click', () => {
        spot = !spot;
        spotBtn.setAttribute('aria-pressed', String(spot));
        if (live) refresh();
      });
      spotRow.replaceChildren(
        spotBtn,
        h('span', { class: 'hero-hint' }, `${fmtInt(deepN)} pre-Holocene links`),
      );

      // ---- first draw and resize ----
      const start = () => {
        if (!alive || !shown) return;
        if (!G && !drawBase()) return;
        status.remove();
        if (!drawn && !reduce) {
          drawn = true;
          const t0 = performance.now();
          const step = (now) => {
            const u = Math.max(0, Math.min(1, (now - t0) / 1100));
            reveal = u >= 1 ? 1 : 1 - Math.pow(2, -10 * u);
            compose();
            if (u < 1) animRaf = requestAnimationFrame(step);
          };
          animRaf = requestAnimationFrame(step);
        } else {
          drawn = true;
          reveal = 1;
          compose();
        }
        live = true;
        el.dataset.state = 'done';
        ready();
        // a fast connection (measured, where the browser says): the links for the hover in the idle time; otherwise they come with the first hover
        const conn = navigator.connection;
        if (conn && !conn.saveData && conn.downlink >= 10) {
          const warm = () => {
            if (alive) wantLinks();
          };
          idle = window.requestIdleCallback ? requestIdleCallback(warm, { timeout: 4000 }) : setTimeout(warm, 2000);
        }
      };
      // the geometry of the page first, so the raster is laid on its final size, then the first raster
      const baseFrame = loadFrame(urlOf(), 'high');
      try {
        await Promise.all([baseFrame.p, Promise.race([document.fonts.load(`500 12px Geist`), new Promise((r) => setTimeout(r, 400))]).catch(() => {})]);
      } catch {
        status.textContent = 'Could not load the figure.';
        ready();
        return;
      }
      if (!alive) return;
      shown = baseFrame;
      drawBase();
      start();
      let lastW = view.clientWidth;
      let lastH = view.clientHeight;
      stopObserve = observeWidth(stage, () => {
        if (view.clientWidth === lastW && view.clientHeight === lastH) return;
        lastW = view.clientWidth;
        lastH = view.clientHeight;
        if (drawBase()) {
          if (live) schedule();
          else start();
        }
      });
    })
    .catch((e) => {
      if (!alive) return;
      console.error(e);
      status.replaceChildren(`Could not load the figure: ${e.message || e}.`);
      ready();
    });

  return { el, ready: readyP, destroy: cleanup };
}
