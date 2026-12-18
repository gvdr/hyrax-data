// Candidates that wait for their data to be recovered. The data carry `waiting_for` per catalogue row and `pending`
// counts in the index. Dryad comes first and is shown most prominently; every kind has a text label, and none has a colour.

export const WAIT_ORDER = ['dryad_login', 'publisher_wall', 'authors_only', 'data_not_deposited', 'other'];

/** Status label of a waiting row, and the short noun phrase used in counts. */
export const WAIT_LABEL = {
  dryad_login: 'Awaiting Dryad download',
  publisher_wall: 'Behind a publisher wall',
  authors_only: 'Needs a request to the authors',
  data_not_deposited: 'Table not deposited',
  other: 'Waiting for data',
};

const COUNT_WORDS = {
  dryad_login: (n) => `${n} Dryad download${n === 1 ? '' : 's'}`,
  publisher_wall: (n) => `${n} publisher wall${n === 1 ? '' : 's'}`,
  authors_only: (n) => `${n} author request${n === 1 ? '' : 's'}`,
  data_not_deposited: (n) => `${n} table${n === 1 ? '' : 's'} not deposited`,
  other: (n) => `${n} other`,
};

/** Counts by kind from the index `pending` object (counts per kind, with or without a `total`), or null when nothing waits. */
export function pendingCounts(pending) {
  if (!pending || typeof pending !== 'object') return null;
  const src = pending.by_waiting_for && typeof pending.by_waiting_for === 'object' ? pending.by_waiting_for : pending;
  const counts = WAIT_ORDER.map((k) => [k, Number(src[k]) || 0]).filter(([, n]) => n > 0);
  const total = counts.reduce((n, [, c]) => n + c, 0) || Number(pending.total) || 0;
  return total ? { total, counts } : null;
}

/** "15 more sets are waiting for data: 2 Dryad downloads, 5 publisher walls, ..." */
export function pendingText(p) {
  return `${p.total} more ${p.total === 1 ? 'set is' : 'sets are'} waiting for data${p.counts.length ? ': ' + p.counts.map(([k, n]) => COUNT_WORDS[k](n)).join(', ') : ''}`;
}
