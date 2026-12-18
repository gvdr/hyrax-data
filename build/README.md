# Site data export

`export.R` turns the HYRAX store (`store/staged/`, `catalogue/catalogue.csv`, `site/build/quality.csv`) into `../data/`. `quality.R` writes `quality.csv` (phylo and sampling scores of every stage, see its header; rerun it after the store changes). Run both from `datasets/`:

```
Rscript site/build/export.R
```

It deletes and rewrites `site/data/`, touches nothing else, and is deterministic: no timestamps, C-locale sorting, fixed zip mtimes. Two runs give identical checksums (`find site/data -type f | sort | xargs sha256sum`). It needs R with `ape`, `jsonlite`, `data.table`, plus the `zip` and `unzip` commands.

## Licence rule

Only stages whose `dataset.csv` has `redistribution == "open"` have taxa, links, trees, layer tables or refs exported (`data/sets/<id>.json`, `data/download/<id>.zip`). Every other stage (`unknown`, `restricted`) is in `index.json` as metadata only: id, title, kind, interaction, sides, region, time frame, licence, redistribution, citation, source URL, counts, quality scores, layer names with ages and link counts, and evidence counts. No taxon names, links, trees or READMEs.

After writing, the script re-reads every `dataset.csv` from the store and stops (`stopifnot`) unless:

1. every file under `data/` is `index.json`, `catalogue.json`, `sets/<id>.json` or `download/<id>.zip`;
2. the ids with a set file, and the ids with a zip, are exactly the open ids;
3. the ELEFANT-derived sets (`elefant_*`, `sym_am_fungi_plants_maarjam`, `mammals_plants`, `birds_plants`) have files iff their own `redistribution` is `open`;
4. `index.json` agrees with the store on `redistribution` and `open` for every stage, metadata-only entries carry only the metadata fields and no file path, and open entries point at existing files;
5. every zip member sits inside `<id>/` of its own open id;
6. a sample of taxon names (up to 8 per non-open stage, length 8 or more) does not occur in any open set file unless that open stage's own taxa, trees or layers contain it.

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
| `open` | bool | `redistribution == "open"` |
| `counts` | object | `taxa`, `by_side` (`{a, b}` or `{web}` counts), `placed` (placement other than unplaced), `tip_placed` (has a tree tip), `links` (rows of links.csv), `pairs` (distinct a-b pairs), `layers`, `trees`, `samples` (posterior samples over all trees) |
| `quality` | object or null | the 14 numeric columns of `site/build/quality.csv` (`phylo_score`, `sampling_score`, `row_tree_support`, ..., then `row_tree_penalty`, `col_tree_penalty`) followed by the text fields `basis` (what each score was computed from) and `notes` (includes the "few references, completeness near-saturated" and stand-in/derived-tree notes); NA is null; every stage has one (none null) |
| `layers` | array | `{layer, age_ma, age_min_ma, age_max_ma, n_links}`, in layers.csv order; a modern stage has one `present` layer |
| `evidence` | object | link count per evidence type, strongest first |
| `stand_in` | array | `{tree_id, clade, reason}` for every tree of the stage that is a stand-in or derived tree (UPGMA or other trees built here, rescaled or re-dated trees, Del Risco family-level synthesis trees, extant-only trees, trees rebuilt from a figure; matched on the tree's `source`, `choice` and `posterior_source`); `[]` when none. Present for open and metadata-only stages alike; no taxon names |
| `set` | string or null | `data/sets/<id>.json`, null unless open |
| `download` | string or null | `data/download/<id>.zip`, null unless open |
| `set_bytes`, `download_bytes` | number or null | file sizes |
| `posterior` | `{trees, in_download}` | open stages only: trees with a posterior, and how many of them are in the zip |

## `data/catalogue.json`

`{ schema_version, n, columns: [...], candidates: [ {<every catalogue.csv column as string or null>, staged: [stage ids built from this candidate]} ] }`. Metadata only. Numeric-looking columns (`n_a`, `n_b`, `n_links`) stay strings, because the catalogue holds ranges and estimates.

## `data/sets/<id>.json` (open stages only)

```
{ id, title, kind, interaction, sides, licence, citation, source_url,
  layers: [ {layer, age_ma, age_min_ma, age_max_ma, description} ],           // index = layer index used below
  trees:  [ {id, clade, source, choice, newick, tips, n_tips, root_age_ma, ultrametric,
             posterior: null | {n_samples, source, file, bytes, in_download}} ],
  taxa:   { taxon[], name[], resolved[], side[], rank[], status[], age_ma[], tree[], tip[], placement[], layers[]? },
  links:  { a[], b[], layer[], evidence[], interaction[], certainty[]?, n_records[]?, n_refs[]?, weight[]?, site[]? },
  dict:   { layer[], evidence[], interaction[], certainty[]?, site[]? },
  quality_text: null | {support_basis, completeness_basis, notes, basis} }
```

- **Trees.** `newick` is the reference tree (ape `write.tree`, 6 significant digits, branch lengths in Myr, internal node labels dropped). `tips` lists the tip labels in order of appearance in the Newick; a tip index is a position in this list (0-based). `posterior.in_download` says whether the `.tre.gz` is in the zip (posterior files above 25 MB are not offered; they are named in the zip's README). Posterior samples themselves are only in the zip.
- **Taxa** are column arrays of equal length, sorted so that tip-placed taxa come first in (tree, tip) order, then the others by side and key. A taxon's index in these arrays is the index links use. `tree` is the 0-based index into `trees` (-1 if the taxon has no tip), `tip` the 0-based tip index in that tree (-1 if none). `placement` is the store's string (`tip`, `unplaced`, `stem:<clade>`, `crown:<clade>`, `mrca:<tipA>,<tipB>`). `side` is `a`, `b` or `web`. `status` is `extant`, `extinct_lq` or `fossil`; `age_ma` is the age of the tip. `layers` (present only when the stage has more than one layer) holds, per taxon, the 0-based layer indices it lived in; `[]` means any layer.
- **Links** are one entry per row of `links.csv`, as parallel arrays sorted by (a, b, layer, evidence, interaction). `a` and `b` index `taxa` (a food-web link a -> b means a eats b). `layer`, `evidence`, `interaction` index the arrays of the same name in `dict` (and `layers` for layer). Optional arrays appear only if the stage has any value: `certainty` (index into `dict.certainty`, -1 if none), `n_records` and `n_refs` (0 if not recorded), `weight` (null if none), `site` (index into `dict.site`, -1 if pooled). Per-link ref ids and `refs.csv` are in the zip only.
- Tree resources (no links) have `links` arrays of length 0.

## `data/download/<id>.zip` (open stages only)

Folder `<id>/` with every file of the stage (`dataset.csv`, `taxa.csv`, `links.csv`, `refs.csv`, `trees.csv`, `layers.csv`, extra tables, `checks.txt`, `trees/<tree>.tre`), `README.md` (the stage README plus a download note), `LICENCE.txt` and `CITATION.txt`. A posterior sample `trees/<tree>.posterior.tre.gz` is included when the file is at most 25 MB (25 MiB); a larger one is left out because the site is static hosting without object storage (no S3), and the zip's README names it with its size and sample count.

## Size

See the end of the script's output: total size and the ten largest files. GitHub Pages limits: about 1 GB per site, 100 MB per file; the script stops if exceeded.
