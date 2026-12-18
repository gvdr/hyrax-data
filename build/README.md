# Site data export

`export.R` turns the HYRAX store (`store/staged/`, `catalogue/catalogue.csv`, `site/build/quality.csv`) into `../data/`. `quality.R` writes `quality.csv` (phylo and sampling scores of every stage, see its header; rerun it after the store changes). Run both from `datasets/`:

```
Rscript site/build/export.R
```

It deletes and rewrites `site/data/`, touches nothing else, and is deterministic: no timestamps, C-locale sorting, fixed zip mtimes. Two runs give identical checksums (`find site/data -type f | sort | xargs sha256sum`). It needs R with `ape`, `jsonlite`, `data.table`, plus the `zip` and `unzip` commands. It reads `WHICH_TREE.template.md` from this folder for the `WHICH_TREE.md` of every zip.

## Licence rule

A stage is **publishable** when its `dataset.csv` has `redistribution` `open` (the licence allows it) or `unknown` (the source states no licence; the data are factual records of species interactions and phylogenies, published for research with attribution and a removal contact). Only publishable stages have taxa, links, trees, layer tables or refs exported (`data/sets/<id>.json`, `data/download/<id>.zip`). A `restricted` stage (explicit terms such as non-commercial) is in `index.json` as metadata only: id, title, kind, interaction, sides, region, time frame, licence, redistribution, citation, source URL, counts, quality scores, layer names with ages and link counts, evidence counts, tree provenance counts and tree variants. No taxon names, links, trees or READMEs.

`index.json` gives every stage a `basis`: `licence` (redistribution `open`), `facts_no_licence` (`unknown`) or `restricted`. `open` stays in the file and means publishable (`basis != "restricted"`). The `LICENCE.txt` of a `facts_no_licence` zip states: "The source states no licence. These are factual data on species interactions and phylogenies, re-derived and redistributed for research with full attribution. Cite the original source. Rights-holders can request removal: https://github.com/gvdr/hyrax-data/issues". It asserts no licence for such a set.

After writing, the script re-reads every `dataset.csv` from the store and stops (`stopifnot`) unless:

1. every file under `data/` is `index.json`, `catalogue.json`, `sets/<id>.json` or `download/<id>.zip`;
2. the ids with a set file, and the ids with a zip, are exactly the publishable ids (`open` or `unknown`), none of them restricted;
3. the ELEFANT-derived sets (`elefant_*`, `sym_am_fungi_plants_maarjam`, `mammals_plants`, `birds_plants`) have files iff their own `redistribution` is publishable;
4. `index.json` agrees with the store on `redistribution`, `open` and `basis` for every stage, restricted entries carry only the metadata fields and no file path, and publishable entries point at existing files;
5. every zip member sits inside `<id>/` of its own publishable id;
6. a sample of taxon names (up to 8 per restricted stage, length 8 or more) does not occur in any publishable set file unless that stage's own taxa, trees or layers contain it.

## `data/index.json`

```
{ schema_version: 1, n_sets, n_open, n_metadata_only,
  evidence_order: [ "observed", "gut_contents", ..., "inferred_model" ],   // strongest to weakest
  sets: [ <set>, ... ] }                                                   // every stage, sorted by id
```

`<set>`:

| field | type | note |
|---|---|---|
| `id`, `catalogue_id`, `title`, `kind`, `interaction`, `region`, `time_frame` | string or null | `kind`: bipartite, multipartite, foodweb, multitime, tree_resource |
| `sides` | `{a, b}` strings or null | food webs: `a` describes the single `web` side, `b` is null |
| `licence`, `citation`, `source_url` | string or null | |
| `redistribution` | `"open"`, `"restricted"` or `"unknown"` | |
| `open` | bool | publishable: `redistribution` is `open` or `unknown` |
| `basis` | `"licence"`, `"facts_no_licence"` or `"restricted"` | why the stage is (not) published: licence allows it (`open`), the source states no licence and the data are facts (`unknown`), explicit restrictive terms (`restricted`) |
| `counts` | object | `taxa`, `by_side` (`{a, b}` or `{web}` counts), `placed` (placement other than unplaced), `tip_placed` (has a tree tip), `links` (rows of links.csv), `pairs` (distinct a-b pairs), `layers`, `trees`, `samples` (posterior samples over all trees) |
| `quality` | object or null | the 14 numeric columns of `site/build/quality.csv` (`phylo_score`, `sampling_score`, `row_tree_support`, ..., then `row_tree_penalty`, `col_tree_penalty`) followed by the text fields `basis` (what each score was computed from) and `notes` (includes the "few references, completeness near-saturated" and stand-in/derived-tree notes); NA is null; every stage has one (none null) |
| `layers` | array | `{layer, age_ma, age_min_ma, age_max_ma, n_links}`, in layers.csv order; a modern stage has one `present` layer |
| `evidence` | object | link count per evidence type, strongest first |
| `stand_in` | array | `{tree_id, clade, reason}` for every tree of the stage that is a stand-in or derived tree (UPGMA or other trees built here, rescaled or re-dated trees, Del Risco family-level synthesis trees, extant-only trees, trees rebuilt from a figure; matched on the tree's `source`, `choice` and `posterior_source`) and for every grafted or scaffold tree, whose reasons are, in this order and joined by `; `: "taxonomic addition (TACT), sensitivity only", "PBDB taxon tree, not a phylogeny", "clade tree grafted into taxon tree" (one per `method` its `grafted.csv` rows use); `[]` when none. Present for every stage; no taxon names |
| `tree_provenance` | object | per side (`{a, b}` or `{web}`, as `counts.by_side`): the number of taxa per `tip_source`, all six keys always present: `published`, `taxonomic_addition`, `pbdb_scaffold`, `clade_tree_graft`, `node_placed`, `unplaced`. The values of a side sum to its taxa |
| `has_grafted` | bool | the stage has a grafted or scaffold tree (it ships `grafted.csv`) |
| `tree_variants` | array | `{variant, tree_ids, graft_fraction_by_side}` per tree variant present, in the order published, collapsed, grafted, scaffold. `graft_fraction_by_side` = `{a, b}` or `{web}`: the share of the taxa with a tip on that variant whose tip is grafted or scaffold (taxa of `grafted.csv` on the variant's trees without a tip on a published tree, over those and the taxa with a published tip); 0 for published and collapsed, null if the side has no taxon with a tip |
| `set` | string or null | `data/sets/<id>.json`, null unless open |
| `download` | string or null | `data/download/<id>.zip`, null unless open |
| `set_bytes`, `download_bytes` | number or null | file sizes |
| `posterior` | `{trees, in_download}` | open stages only: trees with a posterior, and how many of them are in the zip |

## `data/catalogue.json`

`{ schema_version, n, columns: [...], candidates: [ {<every catalogue.csv column as string or null>, staged: [stage ids built from this candidate]} ] }`. Metadata only. Numeric-looking columns (`n_a`, `n_b`, `n_links`) stay strings, because the catalogue holds ranges and estimates.

## `data/sets/<id>.json` (publishable stages only)

```
{ id, title, kind, interaction, sides, licence, citation, source_url,
  layers: [ {layer, age_ma, age_min_ma, age_max_ma, description} ],           // index = layer index used below
  trees:  [ {id, clade, source, choice, newick, tips, n_tips, root_age_ma, ultrametric,
             posterior: null | {n_samples, source, file, bytes, in_download},
             role, base,                                                        // every tree
             grafted_tips[], grafted_method[], validation[] } ],                // grafted and scaffold trees only
  taxa:   { taxon[], name[], resolved[], side[], rank[], status[], age_ma[], tree[], tip[], placement[],
            graft_tree[], graft_tip[], tip_source[], layers[]? },
  links:  { a[], b[], layer[], evidence[], interaction[], certainty[]?, n_records[]?, n_refs[]?, weight[]?, site[]? },
  dict:   { layer[], evidence[], interaction[], certainty[]?, site[]? },
  quality_text: null | {support_basis, completeness_basis, notes, basis} }
```

- **Trees.** `newick` is the reference tree (ape `write.tree`, 6 significant digits, branch lengths in Myr, internal node labels dropped). `tips` lists the tip labels in order of appearance in the Newick; a tip index is a position in this list (0-based). `posterior.in_download` says whether the `.tre.gz` is in the zip (posterior files above 25 MB are not offered; they are named in the zip's README). Posterior samples themselves are only in the zip.
- **Tree roles.** `role` is `published` (a tree of the source; the site default), `grafted` (`<tree_id>_grafted`: the published tree plus taxa added by taxonomic addition, TACT, Chang et al. 2020, one graft draw per posterior sample) or `scaffold` (a taxon tree: PBDB taxonomy under an Open Tree of Life topology with real clade trees grafted in; not a phylogeny, node ages are first-appearance bounds). The role is derived from `grafted.csv`: a tree listed there is a scaffold when it has `pbdb_scaffold` rows and does not end in `_grafted`, else grafted. A tree whose id ends in `_collapsed` (taxa collapsed to a coarser rank, never grafted) keeps role `published` and is the `collapsed` variant. `base` is the tree a derived tree extends: for a grafted tree its id without `_grafted` (so the grafted version of a scaffold has the scaffold as base), for a scaffold the largest published tree whose tips are all on it (the real clade tree), else null; null for published trees. Published trees are never replaced: `taxa.tree`/`taxa.tip` always point at published trees.
- **Grafted tips.** `grafted_tips` are 0-based indices into the tree's `tips` of the tips listed in `grafted.csv` that are not tips of a published tree of the set, sorted; `grafted_method[]` is parallel and holds `taxonomic_addition`, `pbdb_scaffold` or `clade_tree_graft`. `validation` summarises `graft_validation.csv`: entries `{metric, rank, median, iqr_lo, iqr_hi, n[, test, variant]}`, one per metric of each row (wide `<metric>_median/_q25/_q75` columns, with `n_replicates` as n; or long tables with `metric, median, iqr_lo, iqr_hi`). Rows with a `graft_tree_id` column count for that tree only; rows without one count for every grafted or scaffold tree of the stage.
- **Taxa** are column arrays of equal length, sorted so that tip-placed taxa come first in (tree, tip) order, then the others by side and key. A taxon's index in these arrays is the index links use. `tree` is the 0-based index into `trees` (-1 if the taxon has no tip), `tip` the 0-based tip index in that tree (-1 if none). `placement` is the store's string (`tip`, `unplaced`, `stem:<clade>`, `crown:<clade>`, `mrca:<tipA>,<tipB>`). `side` is `a`, `b` or `web`. `status` is `extant`, `extinct_lq` or `fossil`; `age_ma` is the age of the tip. `layers` (present only when the stage has more than one layer) holds, per taxon, the 0-based layer indices it lived in; `[]` means any layer. `graft_tree` and `graft_tip` are the 0-based tree index and tip index of the taxon's grafted or scaffold tip (-1 if none; from `graft_tree_id`/`graft_tip` of `taxa.csv`, else the taxon's first `grafted.csv` row). `tip_source` is `published` (a tip on a published tree), `taxonomic_addition`, `pbdb_scaffold` or `clade_tree_graft` (a graft tip, by `graft_method`), `node_placed` (a placement other than tip or unplaced and no tip in any tree: the site draws it as a fan at that node, position within the node unknown) or `unplaced`. A stage without graft columns gets `published`, `node_placed` or `unplaced` from its placement.
- **Links** are one entry per row of `links.csv`, as parallel arrays sorted by (a, b, layer, evidence, interaction). `a` and `b` index `taxa` (a food-web link a -> b means a eats b). `layer`, `evidence`, `interaction` index the arrays of the same name in `dict` (and `layers` for layer). Optional arrays appear only if the stage has any value: `certainty` (index into `dict.certainty`, -1 if none), `n_records` and `n_refs` (0 if not recorded), `weight` (null if none), `site` (index into `dict.site`, -1 if pooled). Per-link ref ids and `refs.csv` are in the zip only.
- Tree resources (no links) have `links` arrays of length 0.

## `data/download/<id>.zip` (publishable stages only)

Folder `<id>/` with every file of the stage (`dataset.csv`, `taxa.csv`, `links.csv`, `refs.csv`, `trees.csv`, `layers.csv`, extra tables, `checks.txt`; for a stage with grafted or scaffold trees also `grafted.csv`, `graft_review.csv`, `graft_validation.csv`), `README.md` (the stage README plus a download note), `WHICH_TREE.md`, `LICENCE.txt` and `CITATION.txt`.

Trees are sorted into variant folders, `trees/published/`, `trees/collapsed/`, `trees/grafted/`, `trees/scaffold/` (only those the set has). Each holds, per tree, the reference tree `<tree_id>.tre`, its posterior `<tree_id>.posterior.tre.gz` and the per-tip provenance `<tree_id>.tips.csv` (columns `tip`, `tip_source`, `taxon`, `anchor`, `anchor_rank`, `source`, `n_samples`, `seed`; `tip_source` is the `grafted.csv` method of the tip, else `published`). `trees.csv` in the zip names the new paths and has an extra `variant` column. A posterior is included when the file is at most 25 MB (25 MiB), grafted posteriors included; a larger one is left out because the site is static hosting without object storage (no S3), and the zip's README names it with its size and sample count.

`WHICH_TREE.md` is generated from `site/build/WHICH_TREE.template.md` (the one template; lines starting `@<variant> ` appear only when the set has that variant) and lists the variants present with what each is, its graft fraction per side, the validation medians of the grafted and scaffold trees, and the suitability table: published for all analyses (the headline for trait-type ones), collapsed for ELEFANT and signal at a coarser rank, grafted for network PD/MPD and diversification-type summaries plus sensitivity runs of the rest, taxon tree for group-level analyses only. The suitability table is the measured one of the same-mask simulation (`reconstruction/graft-analysis/README.md`, `samemask-summary.csv`) read with `datasets/methods/grafting-review.md` section 8.7: grafted trees are usable as sensitivity for Mantel-type interaction signal and ancestral-network reconstruction F1 up to about 30% grafted tips, not for Brownian rate sigma^2, Blomberg's K or any branch-length-dependent statistic; the set's own graft fraction per side is printed next to the 30% limit (`GRAFT_LIMIT` in `export.R`). Grafted and scaffold trees are opt-in; the published tree is the site default.

## Grafting contract in short

Published trees are never replaced (`taxa.tree`/`taxa.tip` stay on them). Grafts live in extra trees (`<tree_id>_grafted`, `*_scaffold`), in the stage columns `graft_tree_id`, `graft_tip`, `graft_method` of `taxa.csv` and in `grafted.csv` (taxon, tree_id, tip_label, method, anchor, anchor_rank, source, n_samples, seed). Every grafted or scaffold tree ships its prune-and-regraft validation (`graft_validation.csv`), a name-match review list (`graft_review.csv`) and at least 100 posterior samples. `quality.R` counts grafted, scaffold and node-placed taxa as surrogates and scores the published trees only. `check.R` asserts the contract (roles and bases, grafted tips against taxa, no published tip listed as grafted, provenance counts, validation, sample count, zip files, licence statement of no-licence sets).

## Size

See the end of the script's output: total size and the ten largest files. GitHub Pages limits: about 1 GB per site, 100 MB per file; the script stops if exceeded.
