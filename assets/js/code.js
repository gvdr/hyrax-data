// Code on the site: a block with a copy button, and the same step in R, Python and Julia behind one switch (the code is in snippets.js).

import { h } from './util.js?v=8d38902096';
import { segmented } from './facets.js?v=8d38902096';
import { LANGS, NEEDS } from './snippets.js?v=8d38902096';

const KEY = 'hyrax-code-language';
const known = (k) => LANGS.some(([l]) => l === k);
let lang = 'r';
try {
  if (known(localStorage.getItem(KEY))) lang = localStorage.getItem(KEY);
} catch {
  /* storage is off: the choice lasts for this visit */
}

export function codeBlock(code, label) {
  const copy = h('button', { type: 'button', class: 'linkbtn' }, 'Copy');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code);
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'Copy failed: select the text instead';
    }
    setTimeout(() => (copy.textContent = 'Copy'), 2000);
  });
  return h('div', { class: 'code' }, h('p', { class: 'code-h' }, h('span', null, label), copy), h('pre', { tabindex: '0', 'aria-label': label }, code));
}

/** One step in every language. `codeOf(lang)` gives the code; `install` adds what to install. A choice holds for every block on the page and for later visits. */
export function codeTabs(codeOf, label, install = false) {
  const slot = h('div');
  const show = () => slot.replaceChildren(codeBlock(codeOf(lang), `${LANGS.find(([l]) => l === lang)[1]}: ${label}`), install ? h('p', { class: 'code-needs' }, 'Install once: ', h('code', null, NEEDS[lang])) : '');
  const seg = segmented('Language of the code', LANGS, lang, (l) => {
    lang = l;
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* as above */
    }
    // the other blocks on the page follow
    for (const el of document.querySelectorAll('.code-tabs')) el.dispatchEvent(new Event('language'));
  });
  const el = h('div', { class: 'code-tabs' }, seg, slot);
  el.addEventListener('language', () => {
    LANGS.forEach(([l], i) => seg.children[i].setAttribute('aria-pressed', String(l === lang)));
    show();
  });
  show();
  return el;
}
