// Cross-highlighting between ruler ticks, plot dots, squares and table rows.

const registry = new Map(); // id -> Set of elements
let hot = new Set();

export function resetLinked() {
  registry.clear();
  hot = new Set();
}

export function register(id, el) {
  if (!registry.has(id)) registry.set(id, new Set());
  registry.get(id).add(el);
}

export function unregister(id, el) {
  const set = registry.get(id);
  if (set) set.delete(el);
}

export function setHot(ids, opts = {}) {
  const next = new Set(ids || []);
  for (const id of hot) {
    if (next.has(id)) continue;
    for (const el of registry.get(id) || []) el.classList.remove('is-hot');
  }
  for (const id of next) {
    for (const el of registry.get(id) || []) {
      el.classList.add('is-hot');
      if (opts.scroll && el.tagName === 'TR') el.scrollIntoView({ block: 'nearest' });
    }
  }
  hot = next;
}

/** Make an element drive the highlight of a group of ids while hovered or focused. */
export function bindHot(el, getIds, opts = {}) {
  const on = (scroll) => setHot(getIds(), { scroll });
  el.addEventListener('pointerenter', () => on(false));
  el.addEventListener('pointerleave', () => setHot(null));
  el.addEventListener('focusin', () => on(opts.scrollOnFocus !== false));
  el.addEventListener('focusout', () => setHot(null));
}

/** Dim every registered element whose id is not in `visible` (null = nothing dimmed). */
export function setVisible(visible) {
  for (const [id, els] of registry) {
    const dim = visible ? !visible.has(id) : false;
    for (const el of els) if (el.tagName !== 'TR') el.classList.toggle('is-dim', dim);
  }
}
