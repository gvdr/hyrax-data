---
name: HYRAX
description: A deep-time data portal. Slate shell, white chart-ruled ground, ICS period colours for time, with one user-chosen exception: tree coverage.
colors:
  slate: "#1d2733"
  slate-raised: "#2b3a4a"
  slate-line: "#3b4a5b"
  ink: "#1d2733"
  ink-2: "#44525f"
  ink-3: "#5a6877"
  on-slate: "#e8edf2"
  on-slate-2: "#9fb0c1"
  rule: "#cfd6de"
  rule-2: "#dfe4ea"
  field: "#9aa7b4"
  wash: "#eef1f4"
  wash-2: "#dde3ea"
  link: "#0b4f8a"
  hot: "#dbe8f6"
  paper: "#ffffff"
  tree-line: "#aebccb"
  tree-muted: "#93a5b7"
  tree-none: "#b8bec6"
  tree-both: "#3d4651"
  tree-rows: "#62803a"
  tree-cols: "#3a64a8"
  ics-quaternary: "#F9F97F"
  ics-pleistocene: "#FFF2AE"
  ics-holocene: "#FEF2EC"
  ics-neogene: "#FFE619"
  ics-paleogene: "#FD9A52"
  ics-cretaceous: "#7FC64E"
  ics-jurassic: "#34B2C9"
  ics-triassic: "#812B92"
  ics-permian: "#F04028"
  ics-carboniferous: "#67A599"
  ics-devonian: "#CB8C37"
  ics-silurian: "#B3E1B6"
  ics-ordovician: "#009270"
  ics-cambrian: "#7FA056"
typography:
  brand:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    letterSpacing: "0.14em"
  display:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 600
    lineHeight: 1.2
  headline:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.25
  title:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "\"tnum\""
  label:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  none: "0"
  sm: "2px"
  mark: "50%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  pad: "24px"
  pad-narrow: "16px"
  top-bar: "48px"
components:
  top-bar:
    backgroundColor: "{colors.slate}"
    textColor: "{colors.on-slate}"
    height: "{spacing.top-bar}"
    padding: "0 24px"
  button-primary:
    backgroundColor: "{colors.slate}"
    textColor: "{colors.paper}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "38px"
  button-primary-hover:
    backgroundColor: "{colors.slate-raised}"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "38px"
  button-secondary-hover:
    backgroundColor: "{colors.wash}"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0 8px"
    height: "30px"
  filter-chip:
    backgroundColor: "{colors.hot}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    height: "30px"
  layer-chip:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "3px 8px"
  layer-chip-off:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.ink-3}"
  table-head:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.ink}"
    padding: "6px 8px"
  table-cell:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    padding: "0 8px"
    height: "31px"
  table-row-hot:
    backgroundColor: "{colors.hot}"
  tooltip:
    backgroundColor: "{colors.slate}"
    textColor: "{colors.on-slate}"
    rounded: "{rounded.sm}"
    padding: "8px 10px"
  flag-tier-1:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  flag-tier-2:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
---

# Design System: HYRAX

## Overview

**Creative North Star: "The Stratigraphic Chart"**

The site is built like the ICS chronostratigraphic chart, a ruled working document where the colour belongs to geological time and the rest is ink, hairlines and white. A committed dark slate carries the top bar, the deep-time ruler, the tooltips and the tree-matrix canvas. Everything between those slabs is white ground divided by chart rules: one-pixel grey borders on every table cell, plot frame and card. Corners are square apart from a 2px softening on controls. Nothing is rounded for friendliness, nothing floats, nothing is decorated.

The system has two jobs and keeps them apart. Colour says *when*. Form says *what kind*. A reader can take the period palette on sight, and can read open versus metadata-only from the outline of a mark with colour set aside. One grotesk, Geist, set with tabular figures, carries every level of the hierarchy by size and weight alone, because the content is mostly numbers and identifiers that must align in columns.

Interaction is quiet and linked: hovering or focusing anything that stands for a set lights the same set everywhere else it is drawn. There is one short entrance animation (the ruler ticks rising) and it switches off under reduced motion.

**Key Characteristics:**
- Slate slabs top and bottom of the page's visual weight; white working ground between.
- ICS period colours used for time only, never for status, category, brand or emphasis.
- Hairline grids (1px `rule` and `rule-2`), square or 2px corners, no card shadows.
- Single typeface, tabular figures throughout, hierarchy by weight and size.
- Open versus metadata-only encoded in mark form (solid versus dashed outline), never colour. Dashed means "restricted by its source" and nothing else; no set is restricted now (the three that were are CC BY-NC and published), so the form is kept in reserve and drawn only if a set is withheld again.
- Where a tip comes from is encoded in line form on the tree (solid published, dashed and lighter grafted, dashed with a hollow end for a taxon placed at a node), never colour.
- A single signature linkage: ruler, plot and table highlight as one.

## Colors

A cool blue-grey neutral ladder holds the interface; the twelve ICS period colours and their Quaternary epochs sit apart as data.

### Primary
- **Chart Slate** (#1d2733): the shell. Top bar, ruler, tree-matrix canvas, tooltip, primary button, toggled-on tool buttons, and also the ink colour of text and of every outlined mark. Fixed as one value so ink and shell read as the same material.
- **Slate Raised** (#2b3a4a): hover on slate surfaces (nav links, primary button).
- **Slate Line** (#3b4a5b): hairline inside slate (tooltip border and separator).

### Secondary
- **Link Blue** (#0b4f8a): links, focus rings on white, the halo around a hot plot dot, the outline of a hot table row, the border of an active filter chip. The only interactive accent.
- **Hot Wash** (#dbe8f6): the "this is the one" background: hovered or linked table row, active filter chip.

### Neutral
- **Ink** (#1d2733), **Ink 2** (#44525f), **Ink 3** (#5a6877): primary text, running prose and secondary text, and captions, absent values and axis text.
- **Rule** (#cfd6de) and **Rule 2** (#dfe4ea): outer frames and header rules; interior cell and list rules.
- **Field** (#9aa7b4): borders of inputs, selects, tool buttons and unselected chips, and the scrollbar thumb.
- **Wash** (#eef1f4) and **Wash 2** (#dde3ea): table headers, hover on secondary buttons, empty bar tracks; sorted column header.
- **On Slate** (#e8edf2) and **On Slate 2** (#9fb0c1): primary and secondary text on slate. Nav links at rest take #b9c4d0.
- **Tree Line** (#aebccb) and **Tree Muted** (#93a5b7): branch strokes and secondary labels on the canvas.
- **Paper** (#ffffff): working ground, input and button faces, selection text carrier.

### Time (the ICS palette)
Official ICS RGBs, held in `assets/js/ics.js` as the single source. Frontmatter lists every one as `ics-*`.
- Periods from Cambrian (#7FA056) through Neogene (#FFE619) and Quaternary (#F9F97F), with Pleistocene (#FFF2AE) and Holocene (#FEF2EC) as its epochs.
- **Present-day** takes the Quaternary period colour (#F9F97F), because Holocene (#FEF2EC) is nearly white and would vanish. Layers dated to the Holocene or to historical time still use Holocene.
- Layers sharing a period are told apart by tint: oldest keeps the full period colour, younger ones mix toward white (up to 72%).
- A set with no layers takes neutral #cfd6de on dots and squares.
- Text laid on a period colour is whichever of ink or white has the higher contrast; period-bar labels print only when that ratio reaches 4.5:1, otherwise the segment stays unlabelled.

### Tree coverage (the exception)
A side counts as on a tree when at least 25% of its taxa are drawable in the default variant (a tip of the published tree, a collapsed genus tip, or a fan at a node, from `tree_provenance`). A food web has one tree on both axes, so it is both or none.
- **No tree** #b8bec6 (light grey, ink text, 8.1:1)
- **Both sides** #3d4651 (dark grey, white text, 9.6:1)
- **Rows only, side a** #62803a (muted green, white text, 4.5:1)
- **Columns only, side b** #3a64a8 (muted blue, white text, 5.9:1)
- **Reference tree** white with an ink label.
Colour-blind check, Machado 2009 simulation at full severity, CIELAB distance between every pair of the four: at least 37 in normal vision, 37 in deuteranopia and 35 in protanopia (the weakest pair is both against columns, dark grey against blue); in tritanopia, which is rare, the weakest pair (dark grey against green) is still 21. The first suggestion (#4f7f52 green) fell to 36 against grey in deuteranopia and 13 against blue in tritanopia, so the green was made warmer and lighter and the blue more saturated. The labels carry the answer where colour cannot.

### Named Rules
**The Time-Only Rule.** ICS colour answers "how old" and nothing else. Openness, quality, kind, status and emphasis never borrow a period hue; they are carried by form, weight, position or ink.

**The one exception (a user decision, 2026-12-18): tree coverage.** Which sides of a set have a tree is the only non-time meaning that takes a colour. The four fills are muted, none is an ICS hue, and each always comes with a text label, so colour is never the only channel. See Tree coverage under Colors.

**The Form-Not-Colour Rule.** Open versus metadata-only is carried by the mark's form (solid, or dashed outline). A mark keeps its period tint either way. The filled (open) mark covers every set that has data, whether its licence is open or the source states none; the second case is said in one quiet line of text by the download, not by a different mark.

**The Provenance-By-Form Rule.** On the tree, a branch that comes from a published dated tree is solid. A branch that exists only because of a grafted or scaffold tip is dashed and lighter, each method with its own dash pattern (long dash for taxonomic addition, dots for a PBDB taxon tree, dash-dot for a clade graft). A taxon placed at a node is a fan of short dashed stubs with a hollow end: it has no position inside its clade, and the form must not suggest one. None of these takes a period colour or any other hue.

**The Slate Canvas Rule.** The tree-matrix figure sits on dark slate because Quaternary cells vanish on white. Any surface that must show young-period colour at small size goes on slate.

## Typography

**Family:** Geist, variable weight 100 to 900, self-hosted as two woff2 subsets (latin, latin-ext) with `font-display: swap`; fallback `system-ui, sans-serif`. Tabular figures are on for the whole document (`font-variant-numeric: tabular-nums`, `"tnum"`), so numbers align without a per-cell opt-in.

### Hierarchy
- **Brand** (700, 20px, +0.14em tracking, uppercase by content): the HYRAX wordmark, 17px at 700px and below.
- **Display** (600, 28px, 1.2, balanced wrap): set-page title; 23px on small screens. About page lead is 24px/1.3.
- **Hero headline** (600, 32px, 1.14, -0.012em, balanced wrap; 27px at 1100px, 23px at 700px): the overview question, on slate in white. **Headline** (600, 22px, 1.25, balanced wrap, max 620px): state pages; page heads are 24px; 19px on small screens.
- **Title** (600, 15px, 1.3): panel headings (`h2`) and tree-card titles; 17px for set-page blocks and the read section; 20px for About sections.
- **Body** (400, 14px, 1.45): prose, set facts. Prose measure is capped at 70 to 80ch; About text at 68ch.
- **Table text** (13px): table cells, controls and filters. Row sub-titles drop to 12px in ink-3.
- **Label** (500, 12.5px): sub-captions, crumb, fact names, counts; 12px for keys and flags; 11px for plot ticks, axis labels and period-bar text (600).
- **Numbers**: set-page meter values 18px/500; everything else inherits body.

Hierarchy is by weight (400, 500, 600, 700) and size, with colour from the ink ladder; no second family and no uppercase labels.

## Layout

Operate shell: a 48px slate top bar (brand, navigation, live totals pushed right), then the page. Horizontal padding is a single `--pad` of 24px, 16px at 700px and below, so every band lines up on one left edge.

- **Overview.** Four bands, top to bottom. (1) The **hero**, a slate band that fills the first viewport: the question (32px headline) and the framing sentence at upper left, the interaction-type filter, a reading line and the time key under them, the circular figure on the right, and the caption across the foot (see Hero under Components). (2) The **worked example** on white: three short sentences beside the birds-by-plants tree-matrix of `birds_plants` with its Messel links drawn large. (3) The waiting and review strips, the full-width ruler band, and (4) the two-column work area: plot left (40%, min 360px), sortable filterable table right, divided by a rule. The work area fills the viewport (`max(560px, 100dvh − bar − ruler − 108px − 86px)`) and each pane scrolls internally; the table header is sticky. The hero and example stack to one column at 900px; at 700px and below the hero shows a static image.
- **Sets and Catalogue.** Page head plus a full-width table that grows with the page.
- **Set page.** Head grid of title and facts (fluid) beside a 320px download card; blocks stacked with 36px gaps and an `h2` each; tree figure full width.
- **About.** 220px sticky contents column beside a 68ch text column, centred.
- **Tables.** Fixed layout with percentage column widths; row height 31px (46px in the full Sets table, where each id carries a sub-title; 44px under 700px for touch).

### Breakpoints
- **1380px**: access column swaps "Metadata-only" for "Metadata".
- **1180px**: Region and Interaction columns drop and the rest are widened.
- **1100px**: set head and question stack.
- **900px**: work area becomes one column (plot above table, no internal scroll); catalogue table scrolls horizontally at 900px minimum; About and meters go single column.
- **700px**: padding 16px; totals hidden; nav tightens; Kind, Taxa, Links, Phylogeny and Sampling columns drop and their facts fold under the id as a sub-line; optional axis labels hide; facts lists go one column; touch rows 44px.

### Responsive intent
The ruler, plot and table survive all sizes; secondary columns are dropped before the time encoding is. The ruler redraws at its measured width and its period bar re-fits its labels (full name, name, abbreviation, none).

## Elevation & Depth

Flat. Depth is tonal, not shadowed: slate slabs against white, `wash` headers against white cells, hairlines between. The one shadow is the tooltip.

**Shadow Vocabulary**
- Tooltip: `0 6px 16px rgba(10, 16, 24, 0.3)` on a slate surface with a 1px slate-line border, 2px radius. Pointer-events off; it never takes focus.
- Hot ruler tick: a 1px slate halo (`0 0 0 1px slate`) so a widened white tick stays crisp against neighbours.

**The Flat Ground Rule.** Cards, panels, buttons and tables have no shadow and no elevation change on hover; hover is a wash colour or an outline.

## Shapes

Square by default. Controls, chips, flags and buttons take a 2px radius; marks that are circles (plot dots, the key marker) are true circles; everything else, including every table, card, plot frame and banner, is square.

- **Borders:** 1px `rule` or `rule-2` for structure; 1px ink for outlines of marks, swatches, kind chips and secondary buttons; 1.5 to 2px ink for the notices that must not be skimmed (stand-in banner, quality caveat, About framing).
- **Swatches** (`.sw`): 12px squares with a 1px ink outline, always carrying a period colour.
- **Layer band** (`.band`): 62px by 12px (48px in the full table, 44px small) ink-outlined strip, divided equally among the set's layers, one period colour each.
- **Open versus metadata-only mark** (metadata-only means the source restricts redistribution):
  - Plot dots: fill is the tree coverage colour (below); a 1.5px ink outline, solid for open and **dashed** (`3 2`) for metadata-only; a 2px outer ring in the oldest period's ICS colour. A dot whose quality notes warn of few listed references is faded to 50% and carries a bold ink asterisk at its upper right; it is left out of the top-right reading.
  - Not-yet-scored squares (12px): open is solid fill with 1px ink border; metadata-only is white with an inset period ring and a dashed 1.5px ink border.
  - Key and chart legend: the same two forms at 10px.
  - Tables: a hollow ring (white fill, ink border) beside the text "Metadata-only" in ink-3; open is a solid ink dot beside semibold "Open".
  - Ruler ticks: tall (26px) for open, short (11px) for metadata-only. A tick has no fill choice, so height carries it.
- **Tree coverage** (see the exception under Colors): the table's Trees cell is the state's fill with its label (both, rows, columns, none) in 12px/600; the set header carries the same chip beside the exact shares; the plot key shows four 10px swatches with ink outline. A reference tree (`tree_resource`) has its own neutral mark: white with an ink label, "reference tree".
- **Tree marks** (drawn on the canvas and repeated as 30px by 12px glyphs in the tree key):
  - Fan stub: 10px long, dashed `2.5 2`, tree-muted, ending in a 1.4 to 2.6px circle filled slate and outlined on-slate (hollow); the stubs share a dashed vertical bar at the node's age.
  - Grafted branch: tree-muted, dashed by method (`4 3`, `1.5 3`, `6 2 1.5 2`); a vertical bar between a grafted branch and its neighbour is dashed too.
- **Icons:** 16px stroke SVGs at 1.6px, round caps, `currentColor`; used only beside text or inside labelled buttons.

## Components

### Footer
One quiet line at the foot of every route, after the page: "HYRAX · curated by <name> · site code MIT licence · data: see each set's licence", 12.5px in ink-3 on white, 1px `rule` above, 40px of space over it, left-aligned on the page padding. Links take the link colour. No slate, no columns, no icons; the line wraps on small screens.

### Top bar
Slate, 48px, brand left at 20px/700, navigation beside it, totals right in on-slate-2 at 13px (live region). Nav links: 16px side padding, #b9c4d0 at rest; hover white on slate-raised; current page white with a 3px inset white underline. Focus ring on slate is white.

### Hero (the overview opening, Persuade mode)
The one surface where the page may persuade: it shows what HYRAX is before it explains it. A slate band with a canvas figure: **every recorded link of the metaweb between families of the metatree**, from `data/hero.json` (written by `build/hero.R`; the tree is cut at family, 1,834 leaves, the 13 top clades as labelled arcs). **The links are a picture, not 38,000 live curves:** `build/hero-raster.mjs` draws them at build time into WebP rasters (one per interaction type and time mode, one per hovered clade; `assets/hero/`, see `build/README.md`) and the page lays the right one on the canvas under the tree, the axis and the labels, which it draws with vectors. The look is the same drawing, only made once.
- **Tree:** circular, root at the centre, the present at the rim; radius is a square-root time axis (`1 − √(age / root age)`), so the deep joins (2.1 Ga, 797 Ma, 435 Ma) sit near the middle and the Phanerozoic crowns fill the outer third. A leaf stands at its youngest tip's age, so extinct clades end short of the rim. A gap of 5° at the left carries the time axis (145, 539, 1000, 2000 Ma) and the dotted rings. Branches are tree-line #aebccb at 20 to 30% alpha, drawn under and over the links.
- **Links:** Holten hierarchical edge bundling (β 0.85): one curve per (pair of families, time unit), through their common ancestor in the tree. A pair with links of two ages draws two curves, so one old link never colours a bundle of recent ones. **Width and alpha follow the link count alone, in five steps, and are the same in every time class** (an old curve is never wider or more opaque than a recent one of the same weight); the oldest are drawn last so they sit on top. **Colour is the ICS colour of the curve's links** (`ics.js`; Quaternary #F9F97F for present-day, Holocene #FEF2EC, Pleistocene, Paleogene #FD9A52, Cambrian #7FA056), blended additively, so by weight the picture is a yellow haze: present-day and Holocene links are 99.7% of the links and about 99% of the ink; the Pleistocene to Cambrian ones are under 1% of the ink. The time key under the controls names each colour with its link count in text.
- **Highlight deep time (off by default):** a text toggle button (`tbtn`, pressed is on-slate) under the type filter. On, recent links drop to 30% of their alpha and the Pleistocene, Paleogene and Cambrian curves are drawn opaque, 1.6 times wider and, for the two oldest, with a soft halo: the "glowing threads" view, said in its hint to be brighter than the links' share ("1,687 of 614,191 links are dated older than the Holocene"). It is a view the reader chooses, never the opening picture.
- **Arcs and labels:** a 4px ring of tree-line at the rim, one arc per top clade; labels are text in on-slate 12.5px/500 with 1px leaders, pushed apart so none overlap (Aves and dinosaurs holds the nested Aves; Foraminifera has one leaf and no links). Hot: the clade's arc and label go white, its partners' go on-slate, the rest dim to 35 to 55%.
- **Interaction:** hovering a clade (its arc, its label, or its sector of the tree) dims the figure to 20% and redraws that clade's curves at higher alpha, with a dot on each partner family; the reading line under the filter names the clade (or the family under the pointer) and lists its recorded link count and top partner clades as text. Click opens the Metaweb page for that family or clade (`#/metaweb?clade=<name>`); on touch, a tap highlights and the reading line carries the link. The interaction-type filter is a row of text buttons (All, Predation, Herbivory, ...), each with its link count; the pressed button is on-slate with slate text. Colour never carries the type.
- **Honest caption:** "Every recorded link in HYRAX between families of the metatree: a union of records, not an ecosystem" with the counts (links placed, links drawn, curves, links that could not be placed). The framing sentence stays above, in the first viewport.
- **Motion:** one entrance, the figure revealed outward from the root over 1.1s with an exponential ease-out (time running forward); none under reduced motion.
- **Accessibility:** the canvas is decorative (`aria-hidden`); a visually hidden caption describes it and lists the clades in circular order, and a visually hidden roving list of buttons (one per clade, arrow keys) drives the same highlight and reading line and opens the Metaweb on Enter. The reading line is a polite live region.
- **Small screens:** at 700px and below the canvas is not drawn: a static image (`assets/img/hero.webp`, made by `build/hero-raster.mjs` from the same curves, 900px square, no labels) stands in, with the time key, the caption and the clades in circular order as text. Interaction and the filter are not offered.
- **Slate canvas, flat ground:** no shadows; the link colour on slate (`#a9cdf1`) is the only link tone on the hero.

### Worked example
`assets/js/example.js` under the hero: the heading "One example: birds and the plants they eat", three bold-led sentences (what we have, what we would like to infer, how the past links test it), a link to the set, and the set's own tree-matrix figure (`figure.js`) with `focusLayers: ['eocene_messel']`: Messel cells are drawn 7px and every other layer's colour is mixed 38% toward slate. The Messel links are gut-content records and the text says they are records, not proof of ancient interactions. The text is there at once; the figure's set file (1.2 MB) and code are fetched when the hero is drawn and the section is within 200px of the viewport, into a slot that keeps the figure's final height (`clamp(480px, 76dvh, 780px)` plus the bar and key), so nothing moves when it arrives.

### Deep-time ruler (signature)
Slate band: caption (12.5px, bold lead in on-slate), then a 68px strip holding ticks, the period bar and the axis. One tick per set at its oldest layer, positioned by log age (`age + 0.01 Ma`) from Cambrian at left to present at right; sets sharing an age are fanned 2.4px apart (1.6px under 600px wide) so every tick stays visible. Ticks are 1px white at 72% opacity inside a 9px hit target, rising on load. Below, the period bar: Quaternary epochs and the periods as coloured segments with a slate hairline between, 20px high, 11px/600 labels fitted to width. Axis labels at 538.8 Ma, 145, 66, 2.58, 11.7 ka and 0.
- **Hot:** tick widens to 3px, full opacity. **Dim:** 20% opacity.
- **Pointer:** the nearest tick within 7px picks the cluster of equal-age sets; the tooltip lists up to six ids and the age (formatted by magnitude). Click opens a lone set or filters the table to that age.
- **Keyboard:** ticks are buttons in a roving-tabindex group; arrows, Home and End move, Enter opens.
- A smaller **mini ruler** on the set page repeats the strip for one set's layers, with ticks at layer ages and labels stacked above.

### Quality plot
White frame with 25% grids, axes 0 to 1: sampling completeness across, phylogeny robustness up. One dot per set with both scores; radius 6 to 13px by taxa; fill is the period of the oldest layer. Labels are always on for pre-Quaternary dots (placed to a free side, otherwise below the cluster on a 1px leader) and appear on hover or focus for the rest. Hot: a 2.5px link-blue halo and the label. A set with **one ingredient missing** is drawn as a **range**: a segment over the range that ingredient could take, at the known value of the other axis, 3.6px ink-3 with a 1.8px period-colour core and an 8px ink-3 tick at each end (dashed edge when metadata-only), drawn **under** the dots. A **weak estimate** (alternative trees or a reference proxy) is a hollow circle (white fill, 1.5px ink) on the range. Headline dots stay complete-only, and a range is never read in the top-right corner. Sets with both ingredients missing, and tree resources (which take no sampling score and are not counted), are not drawn. Those with scores withheld sit in a bordered box beneath, headed "Scores withheld: an ingredient is missing", as 12px squares grouped by the reason in `quality.withheld_reason` (largest group first, oldest first inside it), each group with its own roving group; the tooltip gives the reason. Keys follow the plot for form, for the range mark ("Range: one ingredient missing"), for the hollow mark ("weak estimate (alternative trees / reference proxy)") and for the periods in use.

### Sets table
Sortable columns with sticky `wash` header, 1px grid on every cell, sorted column in `wash-2`. Header buttons are full-cell. Rows are clickable; hot rows take `hot` background and a 2px inset link outline. Each row carries a layer band and the oldest age. Empty result: a single row with a message and a clear-filters link button.

### Filters
Controls are 30px high, 13px, 2px radius, `field` border, white face. Selects use a custom 10px chevron. The search field is 230px (full width on small screens). Active filters appear as `filter-chip`: `hot` background with a link-blue border and a cross icon. A running count sits right in ink-3.

### Buttons
Two forms, 38px, 14px/600, 2px radius, 1px ink border, icon left at 8px gap. **Primary** slate fill, white text, hover slate-raised. **Secondary** white, hover wash. Download buttons sit in a bordered card with a one-line statement; for metadata-only sets the card states the licence reason instead of offering a file.

### Layer chips and figure tools
`lay-chip` (12.5px, `field` border) holds a swatch, layer name, age and link count. As buttons they toggle layers: pressed false turns the face to wash, swatch to 30%, name struck through. `tbtn` tools are 30px, 32px wide minimum; pressed is slate with white text.

### Tree-matrix figure
Canvas on slate (#1d2733) with the dated trees on the margins in tree-line, cells coloured by the time layer of the link, faint white grid at 7.5% and band separators at 30%. Hover and focus on the plate show a slate tooltip; the plate has a 3px link-blue focus ring (white on slate surfaces). Pan and zoom by pointer, wheel and toolbar. Loading shows a 6px progress track with an ink bar and an error title in semibold.

Taxa that have a node placement and no tip are drawn at their node as a fan (see Tree marks); their rows and columns sit at the end of that clade's tips, and a 10px margin is kept at the young end of the tree so the stubs never run into the matrix. The legend chip "Placed at a node; position within it unknown" (with its count) sits in a **tree key** under the layer chips, beside one chip per grafted-tip method present in the drawn trees. Genus tips of a collapsed tree are drawn as ordinary solid tips, since they are on the published tree; the tree key counts them ("Genus tip: the published tree cut at genus", solid glyph), the row or column is named by its genus, and the tooltip says "Genus: the published tree cut at its stem" with the number of taxa it holds. Tooltips say "Placed at a node; position within it unknown" or "Grafted tip: <method>, not a tip of the published tree".

### Tree variants: toggle, chooser, provenance
Above the figure, where a set has more than the published tree, a segmented toggle (`tbtn` buttons, joined, pressed is slate) chooses, in this order, **Genus-collapsed (published tree cut at genus)**, **Published tree** (called **Species tree** when a collapsed view exists), **With grafted tips** or **Taxon tree (scaffold)**. The figure opens on the set's `default_variant` (the collapsed view where there is one, else the published tree); grafted and taxon trees are never the default. Under it, a bordered `details` "Which tree should I use?" (closed at rest, a one-line gloss in ink-3) holds a plain table: what each variant is, its graft share per side (a grafted tree above 30% on a side is flagged in semibold ink as beyond the range the same-mask simulation tested), the age error when tested on known tips, and the analyses it suits, as measured in that simulation; the variant name in each row switches the figure. The caption under it names the variant in force. Grafted and taxon trees always carry the tier-2 flag "Grafted tree: sensitivity only" or "Taxon tree, not a phylogeny" on their tree card. The stand-in banner lists them with the reasons from `stand_in` and adds that the published tree stays the default.

The **Tree provenance** block (1px grid table, counts and shares of each tip source per side) follows the evidence block. Under it each grafted or scaffold tree has a bordered note with its tests in plain words ("Grafted attachment ages are off by a median of ... Myr when tested on known tips") and the files in the download that hold the provenance.

### Notices for sets without data
A set whose source restricts redistribution (none at present; the code and wording are kept for a future one) puts "No tree or web is shown: the source restricts redistribution" where its figure would be, in a 2px ink box with the licence value, the redistribution value and a button to the source. A set shared as factual data without a stated licence keeps the filled open mark and carries "Redistributed as factual data: the source states no licence. Cite the source." in ink-3 under its download button; a CC BY-NC set (`basis` `licence_nc`) does the same with "Non-commercial licence (CC BY-NC): free to reuse for non-commercial work, with attribution." Totals drop the metadata-only count while it is 0, and the plot and ruler keys drop their metadata-only entries.

### Tree cards and flags
Bordered card per tree, title 15px/600, clade in ink-2, flag row. **Tier-1 flag** (solid ink, white text, icon) is used for "Stand-in tree". **Tier-2 flag** (outlined, ink-2, `field` border) carries plain notes: "Family-level tips", "UPGMA clock tree", "Rescaled tree", "Extant-only tree", "Summary tree (MCC or consensus)", "No posterior", "Grafted tree: sensitivity only", "Taxon tree, not a phylogeny".
- The word **Stand-in** appears only when `data/index.json` lists the tree in `stand_in`; it is never inferred from text. Where the store says why, the reason is shown as the "Stand-in" fact and the overlapping text-derived notes are dropped.
- Family-level trees, not in `stand_in`, get the plain note "Family-level tips".

### Notices
Bordered boxes with a 16px icon: the stand-in banner (2px ink), the quality caveat (1.5px ink), the About framing and licence rule (2px ink). Nothing is coloured; weight of border is the emphasis.

### Quality meters and evidence bars
Meters: 10px wash track with a 1px rule border and an ink fill; value 18px/500 beside the label. A withheld score shows an en dash, the reason in the data's words, the range it could take, and any weak estimate with a plain-words explanation of its kind. Evidence rows: a four-column grid (name, 10px bar, count, share), 1px `rule-2` between rows. Bars are ink, never period-coloured.

### Facts, tables and tooltips
`dl.facts`: two columns (140px terms in ink-3 at 12.5px, then values), single column under 700px. `table.plain`: collapsed 1px grid, `wash` header, 13px. Tooltips are slate, 12.5px/1.4, max 360px, 2px radius.

### Catalogue status
The Status column says where a candidate stands now, never what the survey thought of it: "Built" (with its set links) when it has staged sets, otherwise the waiting label for a blocked candidate, "Queued" (with the wave) for a candidate in the build queue, "Skipped" (with the reason) or "Idea, not queued". The survey assessment (`status`, `feasibility`) stays in the row detail as "Assessed as". The status filter and sort use the shown status; the waiting buttons are separate. `queue_wave` and `skip_reason` come from the export; without `queue_wave` a survey idea is taken as not queued.

### Metaweb
One page, `#/metaweb`, that queries parquet tables in the browser with a self-hosted DuckDB-WASM (`assets/duckdb/`, MIT; the `eh` build only, about 36 MB of static files; a browser without WebAssembly exception handling gets a plain message and the download links). The engine and its WebAssembly are loaded only on that route and the worker is terminated when the page is left. Nothing comes from a CDN. The framing banner (union index, not a network, not validated, uneven sampling, presence-only) is the one bordered banner of the page and stays above everything. The licence toggle ("Exclude non-commercial (licence_nc) links") is on by default and redefines the `links` view, so the partner table and every query follow it; its note says how many links it leaves out. Every link row and every source row carries the licence basis as a text badge. Taxa from the data, SQL results and reviewer-like strings are set as text only. Partner links open the taxon in place instead of through the router, so the engine is not reloaded; the taxon id is double-encoded in the hash for that reason. The tables are read by HTTP range where the server allows it and fetched whole otherwise.

### Metatree
One static page, `#/metatree`, read from `data/metatree/summary.json` (no query engine). The label "Assembled from published trees; joins secondary-dated; for cross-clade questions, not for divergence-time claims" is the one bordered banner of the page, with the framing sentence under it. Sections: clades (nested ones under their host, tip share as a bar), the 13-leaf backbone drawn as a horizontal tree on a square-root time axis (join nodes carry their draws' median; where labels would collide the label is dropped and the table has every age), joins (every row carries a text "secondary calibration" flag; `*` marks a node the reference tree could not date, read from `join_nodes.csv`), validation, downloads, variants, licences. Ink only; no colour carries anything.

### Release assets
`data/assets.json` lists bulky downloads (name, size, sha256, url). A download link uses the url when its file is listed (matched on the site path, the path without `data/`, then the file name), shows the listed size and says it is hosted as a GitHub release asset; otherwise it links the file beside the site. Set zips, the metatree posterior and the metaweb tables use it.

### Review
Every set page has a **Review** line in its facts and a Review block at the foot. The status is a word, never a colour: "Unreviewed", "Under review", "Needs changes" in the outlined tier-2 flag, "Reviewed" in the solid tier-1 flag, beside the open data-error count as a link. Two secondary buttons in the download card, "Review this set" and "Report an error", open a prefilled GitHub issue in a new tab. The block lists only reviews the maintainer confirmed (name, ORCID as a link, verdict, date, link to the issue); reviews not yet confirmed are only a count, "n reviews pending". All of it from the data is set as text, and a link is used only if it points at the repository or is a well-formed ORCID. The Sets table has a review-status filter and a narrow Review column (`?review=unreviewed` opens it filtered). The overview carries a "Help review" strip under the totals line, in the same quiet wash: how many sets are reviewed, six unreviewed sets to start with (multi-time sets first, then sets with grafted or stand-in trees, then the rest, ties by id), and a link to all of them.

### Reference trees
A set of kind `tree_resource` is a **reference tree**: a dated phylogeny with no interaction data by design. Its page opens, under the title, with one statement in 14px/500 ink ("A reference tree: dated phylogeny with no interaction data by design. Interaction sets use it to place their taxa.") and a "Used by" line of links in ink-2, or "Not yet used by any interaction set; published as a standalone dated tree."; it has no time-layers block and its sampling meter reads "Not applicable". An interaction set lists "Reference trees used" with links in its header facts. The totals read "N interaction sets · N reference trees · ...", the Sets table lists interaction sets by default (a kind filter lists the reference trees or everything), and reference trees are never counted among sets with scores withheld.

### Waiting for data
Candidates whose data must still be recovered are told by **form and words**, never by a colour. On the overview a quiet one-line strip (wash ground, 1px rule below, ink-2 at 13px) above the ruler reads "N more sets are waiting for data: 2 Dryad downloads, 5 publisher walls, ..." and links to the catalogue filtered to them. In the catalogue a row of toggles (`tbtn`, pressed is slate) filters to "Waiting for data" and to each kind with its count, Dryad first; a waiting row shows its kind as a flag in the status column: "Awaiting Dryad download" is the solid ink tier-1 flag, the others ("Behind a publisher wall", "Needs a request to the authors", "Table not deposited", "Waiting for data") the outlined tier-2 flag. The expandable row gives the detail, the expected files and the source link. While a kind is filtered, Dryad rows sort first.

### Catalogue rows
Fixed-layout table; each id cell has a 22px disclosure square (`field` border) that expands a detail row in `wash` with 46px left inset.

### States
- **Focus:** 2px link-blue outline with 2px offset on white; white on slate; 3px on the plate. Sort buttons use an inset outline.
- **Hover/linked:** `is-hot` on a tick, dot, square or row (see ruler). `is-dim` is 20% opacity for filtered-out marks; table rows are removed, not dimmed.
- **Selected/pressed:** slate fill for tools, strikethrough and wash for toggled-off layer chips, `wash-2` for the sorted column.
- **Empty filter:** an empty-state row with a recovery action. **Unknown id:** a state page with a short heading and a way back. **Loading:** "Loading the collection" and the progress track. **Reserved room:** every part of the overview that arrives later keeps its final size from the first paint (the hero's type filter, spotlight hint and time key at their measured heights, the example's figure slot, the ruler and the work area as empty slots in `.lazy-*`; `main` is at least one screen tall so the footer never sits in view and jumps), so layout shift stays at 0. The ruler, the quality plot and the sets table are built after the hero is drawn, each in its own task, when their slot is within 500px of the viewport or the browser is idle. The hero switches view (type filter, spotlight) by swapping the raster; if it is not there after 250 ms the status line "Drawing this view" shows in the figure and the previous view stays until the new one is decoded.
- **No JavaScript:** a plain paragraph pointing to the JSON.

### Age formatting
Ages are formatted by magnitude, in `fmtAgeNum`: whole Ma from 100; one decimal from 10; two from 1; three significant figures below 1; under 0.001 Ma as years with a thousands separator; 0 as "0 Ma". Full-precision values (six significant figures) go in `title`. The axis uses 11.7 ka at the Holocene boundary.

## Do's and Don'ts

### Do:
- **Do** use `ics.js` as the only source of period colours; ask it for a layer's colour with `ageColour` or `layerColours` and for text colour with `textOn`.
- **Do** colour a mark by the oldest period it reaches and carry openness by form: solid outline for open, dashed ink outline for metadata-only on plot dots, squares and the key, a hollow ring in tables.
- **Do** put any figure that must show young-period colour on slate #1d2733.
- **Do** register every mark that stands for a set with `linked.js` so hover and focus reach the ruler, plot and table together.
- **Do** keep 1px `rule` and `rule-2` hairlines around every cell and panel, and a 2px radius at most.
- **Do** format ages by magnitude through `fmtAge` and keep the exact value in a title.
- **Do** show "Stand-in" only for trees listed in `stand_in`, and use plain notes ("Family-level tips") for everything inferred from text.
- **Do** keep the published tree one click away in every set, make grafted and taxon trees opt-in, draw grafted branches dashed and lighter, and draw a taxon placed at a node as a fan with no position inside its clade.
- **Do** say, in the plot tooltip, key and set page, that a metadata-only set is restricted by its source, and that a faded asterisk dot has few listed references.
- **Do** honour `prefers-reduced-motion` for any animation, and keep tick and dot targets reachable by keyboard.
- **Do** drop secondary columns before the time encoding when width runs out.

### Don't:
- **Don't** use an ICS hue for anything but time, and don't use a colour to mean open or metadata-only.
- **Don't** use the four tree coverage colours for anything but which sides of a set have a tree, and don't show them without their text label.
- **Don't** colour graft method, grafted status or node placement; use dash pattern and the hollow end.
- **Don't** use a dashed mark for anything but "restricted by its source" in tables, dots and squares.
- **Don't** put young-period colour on white as a fill without an ink outline; Holocene (#FEF2EC) is near-white and cannot carry a mark alone.
- **Don't** use Holocene for present-day layers; they take the Quaternary colour #F9F97F.
- **Don't** add a second typeface or uppercase labels beyond the wordmark.
- **Don't** add shadows to cards, buttons or tables; the tooltip is the only one.
- **Don't** let a text colour on a period fill fall below 4.5:1; leave the label off instead.
- **Don't** claim a past interaction is established; the data are inputs for inference, and the framing must stay in view.
