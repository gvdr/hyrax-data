import { loadAssets } from './assets.js?v=de5c98960c';
import { h, $, $$, fmtInt, fetchJSON, hyraxFigure } from './util.js?v=de5c98960c';
import { deriveFacets, isNetwork, loadTypes } from './facets.js?v=de5c98960c';

const view = $('#view');
const app = { index: null, sets: [], byId: new Map(), catalogue: null, navigate };

function navigate(path) {
  location.hash = '#' + path;
}

function prepare(index, types) {
  for (const s of index.sets) {
    deriveFacets(s, types);
    const q = s.quality;
    s.scored = !!(q && q.phylo_score != null && q.sampling_score != null);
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
    if (a.dataset.nav === (name === 'set' || name === 'catalogue' ? 'sets' : name)) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.body.dataset.route = name;
  let result;
  try {
    if (name === 'overview') {
      document.title = 'HYRAX: interaction networks linked to dated phylogenies';
      const { renderOverview } = await import('./overview.js?v=de5c98960c');
      if (token !== routeToken) return;
      result = renderOverview(view, app);
    } else if (name === 'sets') {
      document.title = 'Datasets · HYRAX';
      const { renderSets } = await import('./sets.js?v=de5c98960c');
      if (token !== routeToken) return;
      result = renderSets(view, app, query);
    } else if (name === 'set') {
      const { renderSet } = await import('./setpage.js?v=de5c98960c');
      if (token !== routeToken) return;
      result = renderSet(view, app, seg.slice(1).join('/'));
    } else if (name === 'guide') {
      const { renderGuide } = await import('./guide.js?v=de5c98960c');
      if (token !== routeToken) return;
      document.title = 'Use the data · HYRAX';
      result = renderGuide(view, app, query);
    } else if (name === 'catalogue') {
      const { renderCatalogue } = await import('./catalogue.js?v=de5c98960c');
      if (token !== routeToken) return;
      document.title = 'Candidate datasets · HYRAX';
      result = await renderCatalogue(view, app, query);
    } else if (name === 'metatree') {
      const { renderMetatree } = await import('./metatree.js?v=de5c98960c');
      if (token !== routeToken) return;
      document.title = 'Metatree · HYRAX';
      result = await renderMetatree(view, app, query);
    } else if (name === 'metaweb') {
      const { renderMetaweb } = await import('./metaweb.js?v=de5c98960c');
      if (token !== routeToken) return;
      result = renderMetaweb(view, app, query);
    } else if (name === 'about') {
      const { renderAbout } = await import('./about.js?v=de5c98960c');
      if (token !== routeToken) return;
      document.title = 'About · HYRAX';
      result = renderAbout(view, app, query);
    } else {
      document.title = 'Not found · HYRAX';
      errorView('Page not found', `No page matches "#${path}".`, null);
      view.querySelector('.state').append(h('p', null, h('a', { href: '#/' }, 'Go to the home page'), ' · ', h('a', { href: '#/sets' }, 'Browse the datasets')), hyraxFigure());
    }
  } catch (e) {
    console.error(e);
    errorView('Could not load page', String(e.message || e), route);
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
    const [index, assets, types] = await Promise.all([fetchJSON('data/index.json'), loadAssets(), loadTypes()]);
    prepare(index, types);
    app.assets = assets;
  } catch (e) {
    console.error(e);
    errorView('Could not load the collection', `${e.message}. Check your connection and try again.`, () => location.reload());
    return;
  }
  const nNet = app.sets.filter(isNetwork).length;
  $('#totals').textContent = `${fmtInt(nNet)} networks · ${fmtInt(app.index.n_sets - nNet)} reference trees${app.index.n_metadata_only ? ` · ${fmtInt(app.index.n_metadata_only)} metadata-only` : ''}`;
  window.addEventListener('hashchange', route);
  route();
}

boot();
