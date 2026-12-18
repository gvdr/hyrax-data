// ICS chronostratigraphic periods (official RGBs) and the log-age scale shared by every ruler.

export const PERIODS = [
  { name: 'Quaternary', abbr: 'Qua', from: 0, to: 2.58, hex: '#F9F97F' },
  { name: 'Neogene', abbr: 'Neo', from: 2.58, to: 23.04, hex: '#FFE619' },
  { name: 'Paleogene', abbr: 'Pal', from: 23.04, to: 66, hex: '#FD9A52' },
  { name: 'Cretaceous', abbr: 'Cre', from: 66, to: 145, hex: '#7FC64E' },
  { name: 'Jurassic', abbr: 'Jur', from: 145, to: 201.4, hex: '#34B2C9' },
  { name: 'Triassic', abbr: 'Tri', from: 201.4, to: 251.9, hex: '#812B92' },
  { name: 'Permian', abbr: 'Per', from: 251.9, to: 298.9, hex: '#F04028' },
  { name: 'Carboniferous', abbr: 'Car', from: 298.9, to: 358.9, hex: '#67A599' },
  { name: 'Devonian', abbr: 'Dev', from: 358.9, to: 419.2, hex: '#CB8C37' },
  { name: 'Silurian', abbr: 'Sil', from: 419.2, to: 443.8, hex: '#B3E1B6' },
  { name: 'Ordovician', abbr: 'Ord', from: 443.8, to: 485.4, hex: '#009270' },
  { name: 'Cambrian', abbr: 'Cam', from: 485.4, to: 538.8, hex: '#7FA056' },
];

// Quaternary is shown by its epochs, as the chart does (official ICS epoch colours).
export const EPOCHS = [
  { name: 'Holocene', abbr: 'Hol', from: 0, to: 0.0117, hex: '#FEF2EC', parent: 'Quaternary' },
  { name: 'Pleistocene', abbr: 'Ple', from: 0.0117, to: 2.58, hex: '#FFF2AE', parent: 'Quaternary' },
];
// ICS has no colour for the present itself; present-day layers take the Quaternary period colour.
export const PRESENT = { name: 'Present-day', abbr: 'Now', from: 0, to: 0, hex: '#F9F97F', parent: 'Quaternary' };
/** Finest unit of the chart for each age: epochs for the Quaternary, periods before it. */
export const UNITS = [...EPOCHS, ...PERIODS.slice(1)];

export const MAX_MA = 538.8;
const OFFSET = 0.01;
const L0 = Math.log(OFFSET);
const LSPAN = Math.log(MAX_MA + OFFSET) - L0;

/** Position along the ruler, 0 = Cambrian (left), 1 = present (right). */
export function rulerPos(age) {
  const a = Math.min(Math.max(age, 0), MAX_MA);
  return 1 - (Math.log(a + OFFSET) - L0) / LSPAN;
}

/** The chart unit an age falls in: Holocene, Pleistocene, then the periods. */
export function periodOf(age) {
  if (age === 0) return PRESENT;
  for (const p of UNITS) if (age <= p.to && (p.to < 1 || age < p.to)) return p;
  return UNITS[UNITS.length - 1];
}

/** The period an age falls in (the Quaternary for both of its epochs). */
export function parentPeriod(age) {
  const u = periodOf(age);
  return u.parent ? PERIODS[0] : u;
}

export function ageColour(age) {
  return periodOf(age).hex;
}

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

export function mixWhite(hex, t) {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r + (255 - r) * t, g + (255 - g) * t, b + (255 - b) * t);
}

function lum(hex) {
  const f = hexToRgb(hex).map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
}

export function contrast(a, b) {
  const la = lum(a);
  const lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const INK = '#1d2733';
/** Best of ink and white on a period colour, with its contrast ratio. */
export function textOn(hex) {
  const ci = contrast(hex, INK);
  const cw = contrast(hex, '#ffffff');
  return ci >= cw ? { colour: INK, ratio: ci } : { colour: '#ffffff', ratio: cw };
}

/**
 * Colour for each layer of a set. Each layer takes the colour of the period of its age.
 * Layers that share a period are told apart by tint: the older, the fuller the period colour.
 */
export function layerColours(layers) {
  const out = layers.map((l) => periodOf(l.age_ma).hex);
  const groups = new Map();
  layers.forEach((l, i) => {
    const k = periodOf(l.age_ma).name;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  });
  for (const idx of groups.values()) {
    if (idx.length < 2) continue;
    idx.sort((a, b) => layers[b].age_ma - layers[a].age_ma || a - b);
    idx.forEach((li, rank) => {
      out[li] = mixWhite(out[li], 0.72 * (rank / (idx.length - 1)));
    });
  }
  return out;
}

/** Nice tick values (Ma) for a linear axis from 0 to max. */
export function niceTicks(max, target = 5, min = 0) {
  const steps = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
  let step = steps[steps.length - 1];
  for (const s of steps) {
    if ((max - min) / s <= target) {
      step = s;
      break;
    }
  }
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(v);
  return out;
}

/** Age as a number, by magnitude: whole Ma from 100, then 1, 2 decimals, then 3 significant figures. */
export function fmtAgeNum(a) {
  if (a == null || Number.isNaN(a)) return '–';
  if (a === 0) return '0';
  if (a >= 100) return String(Math.round(a));
  if (a >= 10) return String(Number(a.toFixed(1)));
  if (a >= 1) return String(Number(a.toFixed(2)));
  return String(Number(a.toPrecision(3)));
}

/** Age with its unit: Ma, or years under 0.001 Ma. */
export function fmtAge(a) {
  if (a == null || Number.isNaN(a)) return '–';
  if (a === 0) return '0 Ma';
  if (a < 0.001) return `${Math.round(a * 1e6).toLocaleString('en-US')} yr`;
  return `${fmtAgeNum(a)} Ma`;
}

/** The exact stored value, for titles. */
export function fmtAgeFull(a) {
  if (a == null || Number.isNaN(a)) return '';
  return `${Number(a.toPrecision(6))} Ma`;
}

/** Plain number for axis ticks. */
export function fmtTick(v) {
  return String(Number(v.toPrecision(4)));
}

/** Human reading of an age: period name plus, for the youngest layers, epoch-like wording. */
export function ageWords(a) {
  if (a == null) return 'no layers';
  if (a === 0) return 'present';
  if (a <= 0.0117) return 'Holocene or historical';
  if (a <= 2.58) return 'Pleistocene';
  return parentPeriod(a).name;
}

/** Build the period bar (absolutely positioned segments, percent based) with labels that fit. */
export function periodBar(widthPx) {
  const bar = document.createElement('div');
  bar.className = 'pbar';
  for (const p of UNITS) {
    const left = rulerPos(p.to) * 100;
    const right = rulerPos(p.from) * 100;
    const seg = document.createElement('i');
    seg.style.left = left + '%';
    seg.style.width = right - left + '%';
    seg.style.background = p.hex;
    seg.title = `${p.parent ? p.parent + ' · ' : ''}${p.name}, ${fmtAge(p.from)} to ${fmtAge(p.to)}`;
    const w = ((right - left) / 100) * widthPx;
    const t = textOn(p.hex);
    if (t.ratio >= 4.5) {
      const full = p.name === 'Pleistocene' ? 'Quaternary · Pleistocene' : p.name;
      if (w >= full.length * 6.6 + 12) seg.textContent = full;
      else if (w >= p.name.length * 6.6 + 12) seg.textContent = p.name;
      else if (w >= 30) seg.textContent = p.abbr;
      seg.style.color = t.colour;
    }
    bar.append(seg);
  }
  return bar;
}

export const AXIS_MARKS = [MAX_MA, 145, 66, 2.58, 0.0117, 0];
export const axisLabel = (m) => (m === 0 ? '0' : m === 0.0117 ? '11.7 ka' : m === MAX_MA ? `${m} Ma` : String(m));
