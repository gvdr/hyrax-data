// Candidates that wait for their data to be recovered. The data carry `waiting_for` per catalogue row. Dryad comes first and is shown most prominently; every kind has a text label, and none has a colour.

export const WAIT_ORDER = ['dryad_login', 'publisher_wall', 'authors_only', 'data_not_deposited', 'other'];

/** Status label of a waiting row. */
export const WAIT_LABEL = {
  dryad_login: 'Awaiting Dryad download',
  publisher_wall: 'Behind a publisher wall',
  authors_only: 'Needs a request to the authors',
  data_not_deposited: 'Table not deposited',
  other: 'Waiting for data',
};

