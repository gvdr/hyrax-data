import { h, fmtInt, yieldNow } from './util.js?v=73a193c781';
import { resetLinked } from './linked.js?v=73a193c781';
import { buildHero } from './hero.js?v=73a193c781';
import { buildExample } from './example.js?v=73a193c781';
import { pendingCounts, pendingText } from './waiting.js?v=73a193c781';
import { helpReview, reviewOf } from './review.js?v=73a193c781';

/** Run fn when el is within `margin` px of the viewport (at once without IntersectionObserver). Returns a cancel function. */
function whenNear(el, margin, fn) {
  if (!('IntersectionObserver' in window)) {
    fn();
    return () => {};
  }
  const io = new IntersectionObserver(
    (ents) => {
      if (ents.some((x) => x.isIntersecting)) {
        io.disconnect();
        fn();
      }
    },
    { rootMargin: `${margin}px 0px` },
  );
  io.observe(el);
  return () => io.disconnect();
}

export function renderOverview(root, app) {
  resetLinked();
  const { sets } = app;
  const idx = app.index;

  const hero = buildHero(
    app,
    'How much can present-day interaction networks and dated trees say about past interactions?',
    'HYRAX collects the inputs: networks, phylogenies and dated layers. They are not validated ancient interactions; the quality plot shows how far each set can be trusted as input.',
  );

  const example = buildExample(app, hero.ready); // the text now, the figure when the hero is on screen

  // Below the example: slots of their final size (css: .lazy-*), filled once the hero is on screen and the slot is near the viewport.
  const rulerSlot = h('div', { class: 'ruler lazy lazy-ruler' });
  const work = h('div', { class: 'work lazy lazy-work' });

  const kinds = {};
  for (const s of sets) kinds[s.kind] = (kinds[s.kind] || 0) + 1;
  const multi = sets.filter((s) => s.layers.length > 1);
  const deep = sets.filter((s) => s.oldest != null && s.oldest > 2.58);
  const read = h(
    'section',
    { class: 'read' },
    h(
      'div',
      { class: 'prose' },
      h('h2', null, 'What is here'),
      h(
        'p',
        null,
        `${idx.n_sets - (kinds.tree_resource || 0)} interaction sets: ${kinds.bipartite || 0} bipartite, ${kinds.foodweb || 0} food webs and ${kinds.multitime || 0} multi-time, plus ${kinds.tree_resource || 0} reference trees (dated phylogenies with no interaction data, used to place taxa). Each pairs links with dated trees for the clades that interact. ${multi.length} sets carry more than one time layer, and ${deep.length} reach back beyond the Quaternary.`,
      ),
      h(
        'p',
        null,
        `Full data are published for the ${idx.n_open} sets that may be redistributed: those under an open licence, those under a non-commercial licence (free to reuse for non-commercial work, with attribution), and those whose source states no licence, which are shared as factual data with the source to cite. ${idx.n_metadata_only ? `The other ${idx.n_metadata_only} are restricted by their source and appear with counts, quality and a link to it, and say why nothing more is shown.` : 'Every set has its data.'}`,
      ),
      h('p', null, h('a', { href: '#/sets' }, 'All sets'), ' · ', h('a', { href: '#/catalogue' }, 'Candidates not yet built'), ' · ', h('a', { href: '#/about' }, 'About HYRAX')),
    ),
  );

  const pend = pendingCounts(idx.pending);
  const pendLine = pend ? h('p', { class: 'pending' }, pendingText(pend), '. ', h('a', { href: '#/catalogue?waiting=any' }, 'See them in the catalogue'), '.') : null;
  // Help review: the unreviewed sets where a reviewer is most useful, and how far the review has got.
  const rc = idx.review_counts && typeof idx.review_counts === 'object' ? idx.review_counts : null;
  const nTotal = sets.length;
  const nReviewed = rc && Number.isFinite(Number(rc.reviewed)) ? Number(rc.reviewed) : sets.filter((x) => reviewOf(x).status === 'reviewed').length;
  const todo = helpReview(sets, 6);
  const helpLine = todo.length
    ? h(
        'p',
        { class: 'pending help' },
        h('b', null, 'Help review. '),
        `${fmtInt(nReviewed)} of ${fmtInt(nTotal)} sets are reviewed. Sets to start with: `,
        todo.map((x, i) => [i ? ', ' : null, h('a', { href: '#/set/' + x.id }, x.id)]),
        '. ',
        h('a', { href: '#/sets?review=unreviewed' }, 'All unreviewed sets'),
        '.',
      )
    : null;
  root.replaceChildren(h('div', { class: 'page overview' }, hero.el, example ? example.el : null, pendLine, helpLine, rulerSlot, work, read));

  // ---- the parts below the hero, one task each ----
  let alive = true;
  const stops = [];
  let below = null;
  let mounting = false;
  const mountBelow = async () => {
    if (mounting) return;
    mounting = true;
    const m = await import('./overview-below.js?v=73a193c781');
    if (!alive) return;
    below = await m.buildBelow(app, rulerSlot, work, () => alive);
  };
  hero.ready.then(() => {
    if (!alive) return;
    // only when the reader gets near (or starts tabbing down the page): nothing below the hero is built while the page is only looked at
    stops.push(whenNear(rulerSlot, 400, () => mountBelow()));
    const onKey = (e) => {
      if (e.key !== 'Tab') return;
      document.removeEventListener('keydown', onKey);
      mountBelow();
    };
    document.addEventListener('keydown', onKey);
    stops.push(() => document.removeEventListener('keydown', onKey));
  });
  return () => {
    alive = false;
    stops.forEach((f) => f());
    hero.destroy();
    if (example) example.destroy();
    if (below) below.destroy();
  };
}
