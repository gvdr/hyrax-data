import { loadAssets } from './assets.js?v=73a193c781';
import { h, $, $$, fmtInt, fetchJSON } from './util.js?v=73a193c781';

const view = $('#view');
const app = { index: null, sets: [], byId: new Map(), catalogue: null, navigate };

function navigate(path) {
  location.hash = '#' + path;
}

function prepare(index) {
  for (const s of index.sets) {
    // The oldest layer that holds links: layers with fossil taxa but no links do not date the interactions.
    const linked = s.layers.filter((l) => l.n_links > 0);
    s.oldest = linked.length ? Math.max(...linked.map((l) => l.age_ma)) : null;
    const q = s.quality;
    s.scored = !!(q && q.phylo_score != null && q.sampling_score != null);
    s.haystack = [s.id, s.title, s.kind, s.interaction, s.region, s.time_frame, s.licence].filter(Boolean).join(' ').toLowerCase();
  }
  app.index = index;
  app.sets = index.sets;
  app.byId = new Map(index.sets.map((s) => [s.id, s]));
}

function errorView(title, detail, retry) {
  view.replaceChildren(
    h(
      'div',
      { class: 'page state' },
      h('h1', null, title),
      h('p', null, detail),
      retry ? h('button', { class: 'btn', type: 'button', onclick: retry }, 'Try again') : null,
    ),
  );
}

let cleanup = null;
let routeToken = 0;

async function route() {
  const token = ++routeToken;
  if (cleanup) {
    try {
      cleanup();
    } catch (e) {
      console.error(e);
    }
    cleanup = null;
  }
  const raw = decodeURIComponent(location.hash.slice(1) || '/');
  const qi = raw.indexOf('?');
  const path = qi < 0 ? raw : raw.slice(0, qi);
  const query = qi < 0 ? '' : raw.slice(qi + 1);
  const seg = path.split('/').filter(Boolean);
  const name = seg[0] || 'overview';
  for (const a of $$('nav a')) {
    if (a.dataset.nav === (name === 'set' ? 'sets' : name)) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.body.dataset.route = name;
  let result;
  try {
    if (name === 'overview') {
      document.title = 'HYRAX: interaction sets with dated trees';
      const { renderOverview } = await import('./overview.js?v=73a193c781');
      if (token !== routeToken) return;
      result = renderOverview(view, app);
    } else if (name === 'sets') {
      document.title = 'Sets · HYRAX';
      const { renderSets } = await import('./sets.js?v=73a193c781');
      if (token !== routeToken) return;
      result = renderSets(view, app, query);
    } else if (name === 'set') {
      const { renderSet } = await import('./setpage.js?v=73a193c781');
      if (token !== routeToken) return;
      result = renderSet(view, app, seg.slice(1).join('/'));
    } else if (name === 'catalogue') {
      const { renderCatalogue } = await import('./catalogue.js?v=73a193c781');
      if (token !== routeToken) return;
      document.title = 'Catalogue · HYRAX';
      result = await renderCatalogue(view, app, query);
    } else if (name === 'metatree') {
      const { renderMetatree } = await import('./metatree.js?v=73a193c781');
      if (token !== routeToken) return;
      document.title = 'Metatree · HYRAX';
      result = await renderMetatree(view, app);
    } else if (name === 'metaweb') {
      const { renderMetaweb } = await import('./metaweb.js?v=73a193c781');
      if (token !== routeToken) return;
      result = renderMetaweb(view, app, query);
    } else if (name === 'about') {
      const { renderAbout } = await import('./about.js?v=73a193c781');
      if (token !== routeToken) return;
      document.title = 'About · HYRAX';
      result = renderAbout(view, app, query);
    } else {
      document.title = 'Not found · HYRAX';
      errorView('This page does not exist', `There is no page at "#${path}".`, null);
      view.querySelector('.state').append(h('p', null, h('a', { href: '#/' }, 'Back to the overview')));
    }
  } catch (e) {
    console.error(e);
    errorView('This page did not load', String(e.message || e), route);
  }
  if (token !== routeToken) {
    if (typeof result === 'function') result();
    return;
  }
  cleanup = typeof result === 'function' ? result : null;
  window.scrollTo(0, 0);
  if (!query) view.focus({ preventScroll: true });
}

async function boot() {
  try {
    // side by side: index.html has asked for both already
    const [index, assets] = await Promise.all([fetchJSON('data/index.json'), loadAssets()]);
    prepare(index);
    app.assets = assets;
  } catch (e) {
    console.error(e);
    errorView('The collection did not load', `data/index.json could not be read (${e.message}). Check your connection and try again.`, () => location.reload());
    return;
  }
  const nRef = app.sets.filter((x) => x.kind === 'tree_resource').length;
  $('#totals').textContent = `${fmtInt(app.index.n_sets - nRef)} interaction sets · ${fmtInt(nRef)} reference trees · ${fmtInt(app.index.n_open)} sets with data${app.index.n_metadata_only ? ` · ${fmtInt(app.index.n_metadata_only)} metadata-only` : ''}`;
  window.addEventListener('hashchange', route);
  route();
}

boot();
