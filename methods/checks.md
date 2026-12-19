# Automated checks (`build/check.R`)

`build/check.R` runs before every release over the exported files in `data/`. It recomputes with `ape` what the site draws and asserts invariants for every set; any `fail` stops the release. It writes `build/check-report.csv` (columns `set`, `check`, `level`, `detail`). The rules below are the checks of that report, as of this release; `build/check.R` is the authority (the file is public).

**What the checks do not do.** They test that the files agree with one another and with the contract in `build/README.md`. They never open a source paper. Whether a link, a name or an age is right is the reviewer's job, and is why the review forms exist.

| Check | Level | Rule |
|---|---|---|
| `quality` | fail / warn | Every quality value that is a share lies in [0, 1]; warns when `phylo_score` or `sampling_score` is missing (the set is unscored; the reason is given in `quality.withheld_reason`). |
| `structure_files` | fail | A published set has its set file and its zip; the `basis` (licence, facts with no licence stated, non-commercial) agrees with `redistribution`; the `LICENCE.txt` of a no-licence set states "The source states no licence", names the removal contact and asserts no licence; the `LICENCE.txt` of a non-commercial set passes the terms through and does not offer the set under an open licence; `default_variant` agrees with the variants present. |
| `structure_index` | fail | The counts in `index.json` (`taxa`, `links`, `layers`, `trees`, `tip_placed`, `placed`) equal what the set file holds; links per layer agree; `tree_provenance` sums to the taxa of each side. |
| `structure_indices` | fail | Array lengths of the taxa agree; every link points at an existing taxon, layer, evidence and interaction; every tip index is inside its tree; no two taxa share a tip. |
| `structure_trees` | fail / warn | Each tree's Newick parses and its tip list and tip count match; warns on a tree without branch lengths or root age, or whose `ultrametric` flag disagrees with its tip depths. |
| `time_calendar_tips` | fail / warn | The tree is drawn on the calendar axis (root age, or a shift for non-ultrametric trees) so that dated tips land at their `age_ma`: warns above 0.5% error, fails above 5% (relative to the older of the age and the tree span). |
| `time_fossil_on_ultrametric` | fail | A fossil taxon (age above 0.1 Ma) sits at its age on an ultrametric tree. |
| `time_taxon_older_than_root` | fail | No dated taxon is older than the root of its tree. |
| `time_unanchored_tree` | warn | A non-ultrametric tree with no dated taxon to anchor its calendar shift. |
| `time_axis_range` | fail / warn | The time axis computed here equals the one the site renders (render sweep, `build/render-report.csv`). |
| `time_links_after_extinction` | fail | No link sits in a layer older than the last occurrence of one of its taxa. |
| `time_oldest_layer` | fail / warn | The oldest layer shown for the set is the oldest layer that has links; every layer with links has an age. |
| `time_taxa_only_layers` | warn | Lists layers that have taxa but no links. |
| `coverage` | warn | Reports the share of taxa on a tip, at a node and unplaced, per side; warns when under 10% are on a tip. |
| `graft_roles` | fail | Every tree has a valid role (published, grafted, scaffold); grafted and scaffold trees carry grafted tips with a known method and, for grafted, a base tree; `has_grafted` agrees. |
| `graft_base` | fail | A grafted or scaffold tree is its base tree plus the listed grafted tips and nothing else (a tip that vanished must be a stem anchor). |
| `graft_tips` | fail | Grafted tips are in range, never a published tip, and each is pointed at by a taxon; a taxon with a published tip has no graft tip. |
| `graft_provenance` | fail | `tip_source` of each taxon is consistent with its placement, and `tree_provenance` equals the taxa's counts per source. |
| `graft_validation` | fail / warn | Every grafted or scaffold tree has validation rows and `grafted.csv` rows; grafted trees have at least 100 posterior samples. |
| `graft_zip` | fail | The zip holds `WHICH_TREE.md`, `grafted.csv`, `graft_review.csv`, `graft_validation.csv`, `collapse.csv` and the variant folders each set needs; posterior files hold as many lines as `n_samples`; every tree sits in exactly one variant. |
| `graft_collapsed` | fail | Each genus-collapsed tip is a genus that was monophyletic in the published tree, carried no taxon of its own, is attached at the clade's stem, and every other tip and node age equals the published tree's. |
| `flags_stand_in` | fail | A tree whose source text says UPGMA, stand-in, rescaled, Del Risco, extant-only, re-dated, read from a drawing or secondary calibrations, and every grafted or scaffold tree, is flagged as a stand-in in `index.json`; no tree is flagged without such text. |
| `tree_resource_links` | fail | `uses_trees` names only tree-resource sets, never the set itself; `used_by` is its exact reverse. |
| `pending_blocked_jobs` | fail | Every blocked job of the data queue is a catalogue candidate with a stated reason, the counts agree, and no local path appears in the output. |
| `reviews` | fail | Every review in `build/reviews.json` names a set that exists. |

Run it: `Rscript site/build/check.R` from the HYRAX working tree after `export.R`. The report of the release is `build/check-report.csv`.
