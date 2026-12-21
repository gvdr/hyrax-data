// The worked example under the hero: birds_plants, the present-day bird x plant network on its two dated trees, with the
// Eocene Messel fossil links drawn large in their time colour. The drawing is figure.js (tree-matrix canvas) with one option.

import { h, fmtInt, fetchJSON } from './util.js?v=2194510795';
import { fmtAge } from './ics.js?v=2194510795';

const ID = 'birds_plants';
const FOCUS = 'eocene_messel';

/** `ready`: a promise for the moment the hero is on screen; the figure's file and code are not fetched before. */
export function buildExample(app, ready) {
  const s = app.byId.get(ID);
  if (!s || !s.open || !s.set) return null;
  const layer = (name) => s.layers.find((l) => l.layer === name);
  const messel = layer(FOCUS);
  const present = layer('present');
  const nA = s.counts.by_side.a;
  const nB = s.counts.by_side.b;

  const slot = h('div', { class: 'ex-slot' });
  const note = h(
    'p',
    { class: 'ex-note' },
    `Rows show ${fmtInt(nA)} bird species ordered by their dated tree and columns show ${fmtInt(nB)} plant families ordered by theirs, with each cell marking a recorded link. The ${messel ? fmtInt(messel.n_links) : ''} Messel fossil links are enlarged in Paleogene orange (${messel ? fmtAge(messel.age_ma) : ''}) over the dimmed present-day web. Use the buttons above the figure to toggle time layers.`,
  );
  const text = h(
    'div',
    { class: 'ex-text' },
    h('h2', { id: 'ex-h' }, 'An example: birds and the plants they eat'),
    h('p', null, `This dataset pairs ${fmtInt(present ? present.n_links : 0)} present-day links between ${fmtInt(nA)} bird species and ${fmtInt(nB)} plant families with a dated tree on each side. The inference problem is whether those modern data can tell us which pairs also interacted when both lineages coexisted in the past.`),
    h('p', null, `${messel ? fmtInt(messel.n_links) : 'A handful of'} Eocene links from Messel gut contents (${messel ? fmtAge(messel.age_ma) : '47.5 Ma'}) give a concrete check: a useful reconstruction method should rank them above chance. Even so, fossil records reflect preservation rather than a complete ancient web.`),
    h('p', null, h('a', { href: '#/set/' + ID }, 'Open the full set (trees, layers, quality, and download)')),
  );
  const el = h('section', { class: 'example', 'aria-labelledby': 'ex-h' }, text, h('div', { class: 'ex-fig' }, slot, note));

  let figure = null;
  let cancelled = false;
  const progress = () => slot.replaceChildren(h('div', { class: 'loading', role: 'status' }, h('p', null, 'Loading example…'), h('div', { class: 'prog' }, h('i')), h('p', { class: 'sub' }, '')));
  let bar = null;
  let sub = null;
  let started = null;
  // the set file and the figure's code, in parallel; started early (a screen before the section is reached), drawn when it is about to be seen
  const fetchAll = () => {
    if (!started) {
      started = Promise.all([
        fetchJSON(s.set, (got, total) => {
          if (!bar) return;
          const tot = total || s.set_bytes;
          bar.style.width = Math.min(100, (got / tot) * 100) + '%';
          sub.textContent = `${(got / 1e6).toFixed(1)} of ${(tot / 1e6).toFixed(1)} MB`;
        }, s.set_bytes),
        import('./figure.js?v=2194510795'),
        import('./place.js?v=2194510795'),
      ]);
      started.catch(() => (started = null));
    }
    return started;
  };
  const load = () => {
    progress();
    bar = slot.querySelector('.prog i');
    sub = slot.querySelector('.sub');
    fetchAll()
      .then(([set, { buildModel, buildFigure }, { treeVariants }]) => {
        if (cancelled) return;
        slot.replaceChildren(h('p', { class: 'sub' }, 'Drawing'));
        requestAnimationFrame(() =>
          setTimeout(() => {
            if (cancelled) return;
            const variants = treeVariants(set, s);
            const v = variants.find((x) => x.variant === s.default_variant) || variants[0];
            figure = buildFigure(buildModel(set, v, 0), { focusLayers: [FOCUS] });
            slot.replaceChildren(figure.el);
          }, 0),
        );
      })
      .catch((e) => {
        if (cancelled) return;
        slot.replaceChildren(h('p', { class: 'err' }, `Could not load the example: ${e.message}.`), h('button', { type: 'button', class: 'btn', onclick: load }, 'Try again'));
      });
  };
  // the figure file is 1.2 MB: fetch it when the hero is drawn and the section is near, draw it when it comes into view
  const ios = [];
  const watch = (margin, fn) => {
    const io = new IntersectionObserver(
      (ents) => {
        if (ents.some((x) => x.isIntersecting)) {
          io.disconnect();
          fn();
        }
      },
      { rootMargin: margin },
    );
    io.observe(el);
    ios.push(io);
  };
  Promise.resolve(ready).then(() => {
    if (cancelled) return;
    if ('IntersectionObserver' in window) {
      // the file is asked for when the section is half a screen away (not on a phone, where it is a screen and more down), drawn when it comes into view
      if (!navigator.connection?.saveData && !matchMedia('(max-width: 700px)').matches) watch('50% 0px', () => fetchAll().catch(() => {}));
      watch('0px', load);
    } else load();
  });
  return {
    el,
    destroy() {
      cancelled = true;
      ios.forEach((io) => io.disconnect());
      if (figure) figure.destroy();
    },
  };
}
