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
    'HYRAX gathers interaction networks, dated phylogenies, and historical or fossil time layers as inputs for inference. None of these datasets establishes an ancient interaction on its own; the quality plot below summarises tree support and sampling completeness for each set.',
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
      h('h2', null, 'What is in the collection'),
      h(
        'p',
        null,
        `The collection holds ${idx.n_sets - (kinds.tree_resource || 0)} interaction datasets (${kinds.bipartite || 0} bipartite networks, ${kinds.foodweb || 0} food webs, and ${kinds.multitime || 0} multi-time datasets) alongside ${kinds.tree_resource || 0} standalone reference trees used to place taxa. Each interaction set pairs recorded links with dated phylogenies for the interacting clades; ${multi.length} span more than one time layer, and ${deep.length} extend earlier than the Quaternary.`,
      ),
      h(
        'p',
        null,
        `Full datasets are published for ${idx.n_open === idx.n_sets ? `all ${idx.n_open}` : `${idx.n_open} of the ${idx.n_sets}`} sets: those released under open or non-commercial licences (with original terms preserved), and those published without an explicit licence, shared here as factual records with full source attribution.${idx.n_metadata_only ? ` The remaining ${idx.n_metadata_only} are restricted by their source and appear as metadata, counts, and quality scores with a link to the original publication.` : ''}`,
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
        h('b', null, 'Help review: '),
        `${fmtInt(nReviewed)} of ${fmtInt(nTotal)} sets have a confirmed review. Good places to start: `,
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
