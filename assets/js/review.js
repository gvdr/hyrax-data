// Review of the sets: status, who reviewed, and the links to review or report an error. Everything from the data is
// treated as untrusted text (set with textContent through h(), never as HTML), and links are checked before they are used.

import { h } from './util.js?v=2194510795';

export const REPO = 'https://github.com/gvdr/hyrax-data';
export const REVIEWING_URL = REPO + '/blob/main/REVIEWING.md';

export const STATUS_WORD = { unreviewed: 'Unreviewed', under_review: 'Under review', reviewed: 'Reviewed', needs_changes: 'Needs changes' };
/** Sort rank: the sets that most need a reviewer first. */
export const STATUS_RANK = { unreviewed: 0, under_review: 1, needs_changes: 2, reviewed: 3 };
export const VERDICT_WORD = { accept: 'Accept', minor: 'Accept with minor issues', changes: 'Needs changes' };

/** The review block of a set with its defaults: unreviewed, no open data errors, no reviews. */
export function reviewOf(s) {
  const r = s.review && typeof s.review === 'object' ? s.review : {};
  const status = STATUS_WORD[r.status] ? r.status : 'unreviewed';
  return { status, open_data_errors: Number(r.open_data_errors) || 0, reviews: Array.isArray(r.reviews) ? r.reviews : [] };
}

const issueUrl = (template, prefix, id) => `${REPO}/issues/new?template=${template}&title=${encodeURIComponent(prefix + id)}&set_id=${encodeURIComponent(id)}`;
export const reviewUrl = (id) => issueUrl('set-review.yml', 'Review: ', id);
export const errorUrl = (id) => issueUrl('data-error.yml', 'Error: ', id);
export const openErrorsUrl = (id) => `${REPO}/issues?q=is%3Aissue+is%3Aopen+label%3Adata-error+${encodeURIComponent(id)}`;

const ORCID = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;
const safeIssue = (u) => (typeof u === 'string' && u.startsWith(REPO + '/') ? u : null);

/** A plain-text status mark: the word is the mark, so colour is never needed. */
export function statusMark(s) {
  const st = reviewOf(s).status;
  return h('span', { class: 'flag rv ' + (st === 'reviewed' ? 't1' : 't2'), title: STATUS_WORD[st] }, STATUS_WORD[st]);
}

/** Reviewers whose review the maintainer confirmed, and the count of those still pending. */
export function reviewerBlock(s) {
  const r = reviewOf(s);
  const confirmed = r.reviews.filter((x) => x && x.confirmed === true);
  const pending = r.reviews.filter((x) => x && x.confirmed !== true).length;
  const items = confirmed.map((x) => {
    const name = typeof x.reviewer === 'string' && x.reviewer.trim() ? x.reviewer.trim() : typeof x.github === 'string' ? x.github : 'A reviewer';
    const url = safeIssue(x.url);
    const orcid = typeof x.orcid === 'string' && ORCID.test(x.orcid.trim()) ? x.orcid.trim() : null;
    return h(
      'li',
      null,
      h('b', null, name),
      orcid ? [' (', h('a', { href: 'https://orcid.org/' + orcid, target: '_blank', rel: 'noopener' }, 'ORCID ' + orcid), ')'] : null,
      ': ',
      VERDICT_WORD[x.verdict] || 'Reviewed',
      typeof x.date === 'string' && x.date ? ', ' + x.date : null,
      url ? [' · ', h('a', { href: url, target: '_blank', rel: 'noopener' }, 'review')] : null,
    );
  });
  return h(
    'div',
    { class: 'reviewers' },
    items.length ? h('ul', null, items) : h('p', { class: 'muted' }, 'No confirmed review yet.'),
    pending ? h('p', { class: 'sub' }, `${pending} review${pending === 1 ? '' : 's'} pending`) : null,
  );
}

/** Unreviewed sets in the order a reviewer is most useful: multi-time sets, then sets with grafted or stand-in trees, then the rest; ties by id. */
export function helpReview(sets, n = 6) {
  const tier = (s) => (s.layers.length > 1 ? 0 : s.has_grafted || (Array.isArray(s.stand_in) && s.stand_in.length) ? 1 : 2);
  return sets
    .filter((s) => reviewOf(s).status === 'unreviewed')
    .sort((a, b) => tier(a) - tier(b) || (a.id < b.id ? -1 : 1))
    .slice(0, n);
}
