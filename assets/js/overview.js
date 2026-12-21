import { h, fmtInt, yieldNow } from './util.js?v=2194510795';
import { resetLinked } from './linked.js?v=2194510795';
import { buildHero } from './hero.js?v=2194510795';
import { buildExample } from './example.js?v=2194510795';
import { pendingCounts, pendingText } from './waiting.js?v=2194510795';
import { helpReview, reviewOf } from './review.js?v=2194510795';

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

  const heroLinks = h(
    'p',
    { class: 'hero-links' },
    h('a', { href: '#/sets' }, 'Browse sets'),
    ' · ',
    h('a', { href: '#/metaweb' }, 'Metaweb'),
    ' · ',
    h('a', { href: '#/metatree' }, 'Metatree'),
    app.byId.has('birds_plants') ? [' · ', h('a', { href: '#/set/birds_plants' }, 'Example: birds & plants')] : null,
  );
  const hero = buildHero(
    app,
    'Species interaction networks paired with dated phylogenies',
    'Curated modern, historical, and fossil datasets with dated trees, assembled as inputs for phylogenetic inference.',
    heroLinks,
  );

  // Below the hero: slots of their final size (css: .lazy-*), filled once the hero is on screen and the slot is near the viewport.
  const rulerSlot = h('div', { class: 'ruler lazy lazy-ruler' });
  const work = h('div', { class: 'work lazy lazy-work' });

  const pend = pendingCounts(idx.pending);
  const rc = idx.review_counts && typeof idx.review_counts === 'object' ? idx.review_counts : null;
  const nTotal = sets.length;
  const nReviewed = rc && Number.isFinite(Number(rc.reviewed)) ? Number(rc.reviewed) : sets.filter((x) => reviewOf(x).status === 'reviewed').length;
  const nUnreviewed = Math.max(0, nTotal - nReviewed);
  const statusBits = [];
  if (nUnreviewed > 0) statusBits.push([`${fmtInt(nUnreviewed)} of ${fmtInt(nTotal)} sets unreviewed (`, h('a', { href: '#/sets?review=unreviewed' }, 'help review'), ')']);
  if (pend) statusBits.push([`${fmtInt(pend.total)} candidates awaiting data (`, h('a', { href: '#/catalogue?waiting=any' }, 'catalogue'), ')']);
  statusBits.push([h('a', { href: '#/about' }, 'About & methods')]);
  const statusLine = h('p', { class: 'pending overview-foot' }, statusBits.map((b, i) => [i ? ' · ' : null, b]));

  root.replaceChildren(h('div', { class: 'page overview' }, hero.el, rulerSlot, work, statusLine));

  // ---- the parts below the hero, one task each ----
  let alive = true;
  const stops = [];
  let below = null;
  let mounting = false;
  const mountBelow = async () => {
    if (mounting) return;
    mounting = true;
    const m = await import('./overview-below.js?v=2194510795');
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
    if (below) below.destroy();
  };
}
