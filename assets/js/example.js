// The worked example under the hero: birds_plants, the present-day bird x plant network on its two dated trees, with the
// Eocene Messel fossil links drawn large in their time colour. The drawing is figure.js (tree-matrix canvas) with one option.

import { h, fmtInt, fetchJSON } from './util.js';
import { buildModel, buildFigure } from './figure.js';
import { treeVariants } from './place.js';
import { fmtAge } from './ics.js';

const ID = 'birds_plants';
const FOCUS = 'eocene_messel';

export function buildExample(app) {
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
    `Rows are the ${fmtInt(nA)} birds on their dated tree, columns the ${fmtInt(nB)} plant families on theirs. Each cell is one recorded link. The ${messel ? fmtInt(messel.n_links) : ''} Messel links are drawn large in the colour of the Paleogene (${messel ? fmtAge(messel.age_ma) : ''}); the present-day links are dimmed. The layer buttons above the figure show or hide each time layer.`,
  );
  const text = h(
    'div',
    { class: 'ex-text' },
    h('h2', { id: 'ex-h' }, 'One example: birds and the plants they eat'),
    h('p', null, h('b', null, 'What we have. '), `${fmtInt(present ? present.n_links : 0)} present-day links between ${fmtInt(nA)} birds and ${fmtInt(nB)} plant families, each side on a dated tree.`),
    h('p', null, h('b', null, 'What we would like to infer. '), 'Which of these pairs also met in the past, wherever both lineages already existed.'),
    h('p', null, h('b', null, 'How the past links test it. '), `${messel ? fmtInt(messel.n_links) : 'A few'} links from the Messel fossils, ${messel ? fmtAge(messel.age_ma) : '47.5 Ma'} old, were recorded in gut contents; a method that reads the present network and the trees should rank them above chance. They are records, not proof of ancient interactions.`),
    h('p', null, h('a', { href: '#/set/' + ID }, 'Open the set: trees, layers, quality and download')),
  );
  const el = h('section', { class: 'example', 'aria-labelledby': 'ex-h' }, text, h('div', { class: 'ex-fig' }, slot, note));

  let figure = null;
  let cancelled = false;
  const progress = () => slot.replaceChildren(h('div', { class: 'loading', role: 'status' }, h('p', null, 'Loading the example'), h('div', { class: 'prog' }, h('i')), h('p', { class: 'sub' }, '')));
  const load = () => {
    progress();
    const bar = slot.querySelector('.prog i');
    const sub = slot.querySelector('.sub');
    fetchJSON(s.set, (got, total) => {
      const tot = total || s.set_bytes;
      bar.style.width = Math.min(100, (got / tot) * 100) + '%';
      sub.textContent = `${(got / 1e6).toFixed(1)} of ${(tot / 1e6).toFixed(1)} MB`;
    }, s.set_bytes)
      .then((set) => {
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
        slot.replaceChildren(h('p', { class: 'err' }, `The example did not load: ${e.message}.`), h('button', { type: 'button', class: 'btn', onclick: load }, 'Try again'));
      });
  };
  // the figure file is 1.2 MB: fetch it when the section is about to be seen
  let io = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(
      (ents) => {
        if (ents.some((x) => x.isIntersecting)) {
          io.disconnect();
          load();
        }
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(el);
  } else load();
  return {
    el,
    destroy() {
      cancelled = true;
      if (io) io.disconnect();
      if (figure) figure.destroy();
    },
  };
}
