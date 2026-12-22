// R code shown on the site: the loader every download answers to, and a block with a copy button.

import { h } from './util.js?v=62c4bd95cf';

const SITE = 'https://gvdr.github.io/hyrax-data/';

/** Address of a download for use outside the browser: a release asset has its own, a site path is under the public address. */
const publicUrl = (href) => (/^https:/.test(href) ? href : SITE + href);

/** R that downloads one dataset and reads its links, taxa and trees. Every zip has these three tables. */
export const loaderCode = (id, href) => `library(ape)

id <- "${id}"
zip <- paste0(id, ".zip")
download.file("${publicUrl(href)}", zip, mode = "wb")
unzip(zip)

links <- read.csv(file.path(id, "links.csv"))
taxa <- read.csv(file.path(id, "taxa.csv"))
trees <- read.csv(file.path(id, "trees.csv"))
phy <- lapply(setNames(file.path(id, trees$file), trees$tree_id), read.tree)`;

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
