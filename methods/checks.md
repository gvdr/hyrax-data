# Automated checks (`build/check.R`)

`build/check.R` runs over the exported files in `data/` before every release, using `ape` to recompute tree geometries and assert structural and temporal invariants for every dataset. Any `fail` blocks the release. Results are written to `build/check-report.csv` (`set`, `check`, `level`, `detail`); `build/check.R` itself is the definitive reference.

**Scope limits.** Automated checks verify internal consistency across files and compliance with the export contract in `build/README.md`. They cannot consult original publications, so checking whether individual links, taxon names, or ages match their sources relies on human review.

| Check | Level | Rule |
|---|---|---|
| `quality` | fail / warn | Every quality value that is a share lies in [0, 1]; warns when `phylo_score` or `sampling_score` is missing (the set is unscored; the reason is given in `quality.withheld_reason`). |
| `structure_files` | fail | A published set has its set file and its zip; the `basis` (licence, facts with no licence stated, non-commercial) agrees with `redistribution`, and an `open` set's licence text states no component without a licence (one component with no stated licence makes the set `facts_no_licence`); the `LICENCE.txt` of a no-licence set states "The source states no licence" (a mixed set, whose licence text also names licensed components, instead states "One or more component sources state no licence (see component terms above)" and quotes those terms), names the removal contact and asserts no licence (mixed sets excepted); the `LICENCE.txt` of a non-commercial set passes the terms through and does not offer the set under an open licence; `default_variant` agrees with the variants present. |
| `structure_index` | fail | The counts in `index.json` (`taxa`, `links`, `layers`, `trees`, `tip_placed`, `placed`) equal what the set file holds; links per layer agree; `tree_provenance` sums to the taxa of each side. |
| `structure_indices` | fail | Array lengths of the taxa agree; every link points at an existing taxon, layer, evidence, interaction and interaction type; every tip index is inside its tree; no two taxa share a tip. |
| `structure_trees` | fail / warn | Each tree's Newick parses and its tip list and tip count match; warns on a tree without branch lengths or root age, or whose `ultrametric` flag disagrees with its tip depths. |
| `time_calendar_tips` | fail / warn | The tree is drawn on the calendar axis (root age, or a shift for non-ultrametric trees) so that dated tips land at their `age_ma`: warns above 0.5% error, fails above 5% (relative to the older of the age and the tree span). |
| `time_fossil_on_ultrametric` | fail | Fails if a fossil taxon (age > 0.1 Ma) is placed on an ultrametric tree. |
| `time_taxon_older_than_root` | fail | No dated taxon is older than the root of its tree. |
| `time_root_older_than_tips` | fail | `root_age_ma` of a tree is not younger than its oldest dated tip (the calendar root age is the oldest tip age plus its depth; store/SCHEMA.md invariants). |
| `time_unanchored_tree` | warn | A non-ultrametric tree with no dated taxon to anchor its calendar shift. |
| `time_axis_range` | fail / warn | The time axis computed here equals the one the site renders (render sweep, `build/render-report.csv`). |
| `time_links_after_extinction` | fail | No link falls in a layer older than the last occurrence of either taxon. |
| `time_oldest_layer` | fail / warn | The oldest layer shown for the set is the oldest layer that has links; every layer with links has an age. |
| `links_oldest_layer` | warn | For a set without a set file (metadata only): the layers and link counts of `index.json` are read; warns when a layer with links has no age or links exist but no layer carries any. |
| `time_taxa_only_layers` | warn | Lists layers that have taxa but no links. |
| `coverage` | warn | Reports the share of taxa on a tip, at a node and unplaced, per side; warns when under 10% are on a tip. |
| `placement_anchors_freq` | fail | For an open set, the zip's `taxa.csv`, `anchors.csv` and `links.csv` agree with the staging invariants: every `stem:`, `crown:` and `mrca:` term names a tip, a clade of `clades.csv` or a genus of a tip; no anchor tip of `anchors.csv` carries a taxon of its own; no link row has `weight` or `n_records` equal to 0. |
| `graft_roles` | fail | Every tree has a valid role (published, grafted, scaffold); grafted and scaffold trees carry grafted tips with a known method and, for grafted, a base tree; `has_grafted` agrees. |
| `graft_base` | fail | A grafted or scaffold tree is its base tree plus the listed grafted tips and nothing else (a tip that vanished must be a stem anchor). |
| `graft_tips` | fail | Grafted tips are in range, never a published tip, and each is pointed at by a taxon; a taxon with a published tip has no graft tip. A taxon is never grafted onto the grafted tree of the other side (the tree of side b for a side-a taxon). |
| `graft_provenance` | fail | `tip_source` of each taxon is consistent with its placement, and `tree_provenance` equals the taxa's counts per source. |
| `graft_validation` | fail / warn | Every grafted or scaffold tree has validation rows and `grafted.csv` rows; grafted trees have at least 100 posterior samples. |
| `graft_zip` | fail | The zip contains `WHICH_TREE.md`, `grafted.csv`, `graft_review.csv`, `graft_validation.csv`, `collapse.csv`, and the required variant folders; posterior files match `n_samples`; each tree belongs to exactly one variant. |
| `graft_collapsed` | fail | Each genus-collapsed tip is a genus that was monophyletic in the published tree, carried no taxon of its own, is attached at the clade's stem, and every other tip and node age equals the published tree's. |
| `flags_stand_in` | fail | Any tree whose source text mentions UPGMA, stand-in, rescaled, Del Risco, extant-only, re-dated, read from a drawing, secondary calibrations, or (case-insensitive) scaffold, taxon tree, taxonomy scaffold, or "not a phylogeny", along with every grafted or scaffold tree, must be flagged in `index.json` `stand_in` (and no other tree may be flagged). |
| `evidence_vocab` | fail | Every evidence value of a set (set file and index) is in the vocabulary of `index.json` `evidence_order` (SCHEMA.md; `R/stage.R` rejects any other value at staging). |
| `name_reconcile` | fail / warn | On the staged set (`taxa.csv` with `name_key`, `tip_key`, `match_method`, and `reconcile_review.csv`): fails on two taxa of one side with one accepted GBIF key (unless listed as a tree split or a lump review), on a taxon placed on a tip of another kingdom, and on a taxon without a tip whose accepted key is that of a published tip of its tree; warns when more than 5% of the tip-placed taxa of a side were not matched by exact name, and on key conflicts, ambiguous matches and refusals in the review. A migrated ELEFANT input is not reconciled by design (it must export byte for byte). |
| `interaction_type` | fail | Every raw `interaction` value of a set has a row in `metaweb/interaction_map.csv` (a stage-specific row first), and the `interaction_type` of each link in the set file is the mapped one; the raw value is kept. |
| `zip_links_type` | fail | The zip's `links.csv` has the `interaction_type` column, equal to the map. |
| `which_tree_text` | fail | `WHICH_TREE.md` agrees with the set's variants: a variant is described exactly when the set has it, each graft fraction (which counts grafted taxa, scaffold taxa and tips the builder grafted onto the published tree) equals `index.json`, the grafted-analysis advice and validation section appear only with a grafted or scaffold tree, the stand-in note only with a stand-in published tree, and the "as the source published them" wording only without one (when the set has a published variant). |
| `tree_citations` | fail | Every tree `source` of `trees.csv` (the trees made by the export excepted) is contained in the zip's `CITATION.txt`, which `export.R` appends to automatically. |
| `zip_links_resolve` | fail | Every `a` and `b` of the zip's `links.csv` is a `taxon` of the zip's `taxa.csv`. |
| `tree_resource_links` | fail | `uses_trees` names only tree-resource sets, never the set itself; `used_by` is its exact reverse. |
| `pending_blocked_jobs` | fail | Every blocked job of the data queue is a catalogue candidate with a stated reason, the counts agree, and no local path appears in the output. |
| `reviews` | fail | Every review in `build/reviews.json` names a set that exists. |

Run it: `Rscript site/build/check.R` from the HYRAX working tree after `export.R`. The report of the release is `build/check-report.csv`.
