# Reviewing HYRAX

HYRAX datasets were compiled by the curator and benefit from independent checking. This guide explains how to review a dataset (its tables, trees, and documentation), the methods behind grafted and taxon trees, or the combined products (metaweb and metatree), and how reviews are recorded and credited.

Because HYRAX gathers inputs for inference rather than claiming established ancient interactions, a review checks whether each dataset faithfully reflects its sources and labels its limitations clearly.

## Who can review

Anyone with a GitHub account. No affiliation is needed. Each kind of check needs different knowledge, so partial reviews are welcome: mark what you did not check as *Not checked*.

| You know | You can check |
|---|---|
| The source's field (the paper, the system, the taxa) | Whether links, names, ages and evidence types match the source; whether the stand-in and placement flags are fair |
| Phylogenetics or taxonomy | Placement on trees, name resolution and synonyms, the grafted and taxon trees, the genus-collapsed trees |
| Data management, R or Python | Reproducibility, file consistency, licence and attribution |
| Statistics or simulation | The same-mask experiment, the quality score definitions |

If you are an author of a source, or curated or used a set, say so in the form (*Other comments*): your review of that source is welcome and is marked as such.

## The flow

1. **Pick a set.** On the site, the *Datasets* page can be filtered by review status (under *More options*). Sets with no review need one most, first of all those with several time layers and those with grafted or stand-in trees; a second review of a reviewed set is welcome too.
2. **Download it.** The *Download* button on the set page, or `https://gvdr.github.io/hyrax-data/data/download/<set id>.zip`.
3. **Go through the checklist below**, file by file, and note what you find as you go.
4. **Submit one review issue per set.** The *Review this dataset* button on the set page (under *Review*) opens the form with the set id filled in, or open [a review form](https://github.com/gvdr/hyrax-data/issues/new?template=set-review.yml) yourself. A single error with no full review: use [Report an error](https://github.com/gvdr/hyrax-data/issues/new?template=data-error.yml).
5. **The maintainer confirms** your review by labelling it with a verdict (see *How verdicts are recorded*). It then shows on the set page, with your name and ORCID iD, at the next release.

## What is in the download

`<id>/` in the zip holds the files below. The checklist item of the form that covers each one is in the last column.

| File | What it holds | Checklist item |
|---|---|---|
| `README.md` | Sources, construction, placement, seeds, caveats | Sources and construction; Reproducibility |
| `dataset.csv` | Title, interaction, region, time frame, licence, citation, source URL, retrieval date, notes | Sources and construction; Licence and attribution |
| `taxa.csv` | One row per taxon: `name`, `resolved` (the name used to match and place the taxon: the source's name, unless the builder corrected or replaced it), `accepted_name` (the name GBIF accepts for it, empty without a usable GBIF record), `rank`, `status` (extant, extinct_lq, fossil), `age_ma`, `tree_id` and `tip`, `placement`, `layers`, and for grafted taxa `graft_tree_id`, `graft_tip`, `graft_method` | Name resolution; Placement; Time layers |
| `links.csv` | One row per link: `a`, `b`, `interaction`, `layer`, `evidence`, `certainty`, `n_records`, `n_refs`, `refs`, `site`, `weight` | Source fidelity; Evidence types |
| `refs.csv` | The references the links cite (`ref_id`, `citation`, `doi`, `url`) | Source fidelity |
| `layers.csv` | Time layers (sets with more than one layer): `age_ma`, `age_min_ma`, `age_max_ma`, `description` | Time layers |
| `trees.csv` and `trees/<variant>/` | Each tree: source, how it was chosen, number of tips, ultrametric or not, root age, posterior; `<tree_id>.tre`, `<tree_id>.posterior.tre.gz`, `<tree_id>.tips.csv` (provenance of every tip). Variants: `published`, `collapsed`, `grafted`, `scaffold` | Placement; Stand-in trees; Grafted trees |
| `grafted.csv`, `graft_review.csv`, `graft_validation.csv` | Sets with grafted or taxon trees: every grafted tip with its anchor, method, seed and sample count; names that were not matched exactly and were not grafted; prune-and-regraft validation | Grafted and taxon trees |
| `collapse.csv` | Sets with a genus-collapsed tree: every genus, collapsed or left as a fan, with the reason | Genus-collapsed tree |
| `WHICH_TREE.md` | The tree variants of the set, their graft fractions, and which analysis each suits | Which-tree advice |
| `LICENCE.txt`, `CITATION.txt` | The terms the set is published under, and how to cite its sources | Licence and attribution |

## Checklist

The form has one pass / issue / not checked item for each of the following.

### 1. Sources and construction (`README.md`, `dataset.csv`)
- The sources named are the ones the data come from (paper, repository, version, DOI) and the DOIs and URLs resolve.
- The numbers the README states (taxa, links, merges, exclusions) are the numbers in the files. Counts are in `taxa.csv` and `links.csv` and on the set page.
- Anything the source contains and the set leaves out, or the other way round, is stated.

### 2. Source fidelity of links (`links.csv`, `refs.csv`): spot-check 10 links
This is the most valuable check and the one only a reader of the source can do.
1. Draw 10 links at random (all of them if the set has fewer). R, from the unzipped folder, with a seed so that others can draw the same ones:
   ```r
   l <- read.csv("links.csv"); set.seed(1)
   l[sample(nrow(l), min(10, nrow(l))), c("a", "b", "interaction", "layer", "evidence", "refs")]
   ```
   For a set with several layers draw from each layer, and always include the oldest one. For a set with several evidence types include one of the strongest (`observed`, `gut_contents`, `coprolite`, `adna`) and one of the weakest.
2. For each link, open the source named in `refs` (`refs.csv`) and find the record: the cell of the matrix, the row of the table, the sentence, the specimen. Compare the pair of taxa, the interaction, the time layer and the evidence type.
3. A link **matches** if the source records this interaction between these taxa (a different synonym of the same species counts as a match; note it under *Name resolution*). It is a **mismatch** if the source does not record it, records it for other taxa, in another time, or with weaker evidence than `evidence` says. Count the checked and the mismatched links in the form and list the mismatches (taxon pair, layer, what the source says, where).
4. Also look for the reverse: a link the source records that is missing (a handful, if you can find them).

### 3. Name resolution and synonyms (`taxa.csv`)
- Pick 10 taxa: `name` is the name as the source writes it, `resolved` the name used to match and place the taxon, `accepted_name` the name GBIF accepts for it. `resolved` may be an outdated name that is a tip of the tree: that is not an error. Check `accepted_name` against a taxonomic authority for the group (GBIF, WoRMS, ITIS, Catalogue of Life, the group's own database).
- Check that synonyms of one species are merged into one taxon and that two different taxa are not merged.
- Check `rank` and `status` (extant, extinct_lq, fossil) for a few taxa.
- In `graft_review.csv`, look at some names that were not matched exactly (`fuzzy`, `ambiguous`, `higherrank`, `synonym`): is the suggested `accepted_name` right? Those taxa are deliberately not grafted.

### 4. Placement on trees (`taxa.csv`, `trees/published/`)
- A taxon with a `tree_id` and `tip` is the tip of that tree; check that the tip label is the taxon (or its accepted synonym), not a congener.
- A `placement` of `stem:`, `crown:` or `mrca:` puts the taxon on a node (a genus or family node): the position inside the node is unknown. Check a few: is the clade named the taxon's genus or family, and is that group a clade of the tree?
- `unplaced` taxa have no tree position. The README should say why.
- The coverage on the set page (share of taxa on a tip, at a node, unplaced) agrees with the files.

### 5. Stand-in and derived trees (`trees.csv`, the stand-in flags of the set page)
- Compare each tree's `source` and `choice` with the paper that publishes it: is it the tree as published, or a stand-in (built here by UPGMA, rescaled, re-dated, extant-only, redrawn from a figure, dated by secondary calibrations)? Stand-ins must be flagged; a flag must not be missing and must not be there for a tree that is as published.
- Check that root age and ultrametric status look right (a tree with fossil tips is not ultrametric).

### 6. Time layers and ages (`layers.csv`, `age_ma` in `taxa.csv`)
- Each layer's `age_ma`, `age_min_ma`, `age_max_ma` and description agree with the source's dating of the assemblage, site or period.
- Check the ages of some fossil taxa against the source. A taxon cannot be linked in a layer older than the taxon's own age.
- For a set with only a present layer, check that the retrieval or survey date is stated.

### 7. Evidence types (`links.csv`)
The `evidence` column runs from the strongest to the weakest: `observed`, `gut_contents`, `coprolite`, `adna`, `pollen_load`, `trace`, `literature`, `expert_metaweb`, `inferred_model`. A link must not carry a stronger label than the source supports (for example a compiled literature record labelled `observed`, or a modelled potential interaction labelled `literature`). Compare the labels of the links you spot-checked with how the source obtained them.

### 8. Grafted and taxon trees (`grafted.csv`, `graft_review.csv`, `graft_validation.csv`, `trees/grafted/`, `trees/scaffold/`)
Applies only to sets that have them.
- A grafted tip is a model placement (taxonomic addition, TACT), not an inference from data. Every grafted tip lists its anchor (the genus or family clade it was added to), method, seed and number of samples. Check some anchors against the published tree (`mrca:A,B` should be a clade containing the genus).
- `graft_validation.csv` reports prune-and-regraft error by anchor rank (age error in Myr, normalised Robinson-Foulds distance). Is the error stated honestly in `WHICH_TREE.md`?
- A taxon tree (`scaffold`) is a classification tree, not a phylogeny: its node ages are first-appearance bounds. Check that nothing in the set's text calls it a phylogeny.
- The published trees must be unchanged: no published tip is listed as grafted.

### 9. Genus-collapsed tree (`collapse.csv`, `trees/collapsed/`)
Applies only to sets that have one. A genus is collapsed to one tip only if all its congeners in the published tree form a clade and carry no taxon of their own. Check a few `collapsed` and a few `fan` rows: is the reason right? (`collapse.csv` lists the anchor tips.)

### 10. Which-tree advice (`WHICH_TREE.md`)
The variants listed are the ones in `trees/`; the graft fraction per side matches `grafted.csv` and `taxa.csv`; the suitability table follows the grafting review (published tree for headline results, grafted trees as sensitivity runs only).

### 11. Licence and attribution (`LICENCE.txt`, `CITATION.txt`, `dataset.csv`)
- Open the source (DOI, repository, journal page) and read its licence. `dataset.csv` must record it. Component licences (links, tree, taxonomy) are listed separately where they differ.
- `LICENCE.txt` must say one of three things: an open licence; or "the source states no licence" (facts published for research with attribution, no licence asserted, with the removal contact); or the source's non-commercial terms passed through. It must not assert a licence the source does not give.
- The citation names every source: the data, each tree, each taxonomy.
- Rights-holders who wish to have a dataset removed can open an issue; removal requests are respected promptly.

### 12. Reproducibility (the zip and the README seed)
A full rebuild needs the HYRAX builders, which are not in this repository. What you can reproduce from the zip alone, in a minute:
```
Rscript methods/repro.R <set id>.zip        # needs R and the ape package; methods/repro.R is in this repository
```
It checks that every link names a taxon, every link layer is a layer, every tree file parses with the tip count of `trees.csv` and every taxon's tip is on its tree, that each posterior holds as many trees as `trees.csv` says, and that no published tip is listed as grafted.
For the construction, read the seeds in the README (`set.seed(...)` and its offsets), and in `grafted.csv` and `graft_validation.csv` (`seed`, `n_samples`, `software`, with versions). Take one grafted tip, its anchor and its seed, and check that they trace back: that the anchor is in the base tree, and that the number of samples equals the number of lines of the posterior. If you want to re-run a construction, ask in an issue: the builder script and the cached inputs of a set can be shared.

## Reviewing the methods and the assembled products

Use the [methods review form](https://github.com/gvdr/hyrax-data/issues/new?template=methods-review.yml). One document or product per issue.

| What | Where | What to look for |
|---|---|---|
| Grafting review | [`methods/grafting-review.md`](methods/grafting-review.md) | Are the cited results what the papers say (each claim has an evidence tag: `[full]`, `[abs]`, `[doc]`, `[snip]`, `[UNVERIFIED]`)? Are the rules of section 8 (anchor ranks, samples, validation, the "do not do" list) and the checklist of section 9 supported by the literature, or are they reasoning marked `[INFERENCE]`? What is missing? |
| Rollout table | [`methods/graft-rollout.csv`](methods/graft-rollout.csv) | Do the before and after counts of one set add up (taxa = published tip + node-placed + unplaced; grafted taxa are counted among the node-placed)? Do they agree with that set's zip? |
| Same-mask experiment | [`methods/samemask-README.md`](methods/samemask-README.md), [`samemask-summary.csv`](methods/samemask-summary.csv) | Is the design fair (masks, regrafting, the statistics)? Do the numbers in the README tables equal the summary file? Are the conclusions ("usable for interaction signal and reconstruction, not for rates") what the numbers say, and no more? |
| Quality scores | [`methods/quality-definitions.md`](methods/quality-definitions.md), [`build/quality.R`](build/quality.R), the scores of a set page | Recompute a set's `link_completeness` or `row_surrogate_share` from its files; does the definition say what the code does? Are the scores sensible for the cases they are shown for? |
| Automated checks | [`methods/checks.md`](methods/checks.md), [`build/check.R`](build/check.R) | Does each rule test what it says? Which errors would pass all the checks? |
| Export contract | [`build/README.md`](build/README.md) | Is the licence rule defensible? Is the description of the files exact? |
| Grafted trees, taxon trees | In each set; the sets listed by the *Datasets* page filter | As in item 8 above, across sets: sample five sets and compare their `graft_validation.csv` with the rollout table and the review's rules |
| Metaweb, metatree | The product's own page, when published | Metaweb: draw 10 links across sets, trace each to its set and source; check that names merge only on accepted ids, that interaction types and time layers are kept apart and that non-commercial links stay marked. Metatree: draw 10 clades, compare their crown ages with the source tree; check that joins between clades are labelled as secondary-dated and that its tips equal the union of the clade trees' tips and fossils |

## How verdicts are recorded

- Your review is a public GitHub issue. Its form fields (the checklist, the counts of links checked and mismatched, the findings, your verdict) are the record. Edit the issue to correct it.
- The verdicts:
  - **Accept**: nothing that changes a result.
  - **Accept with minor issues**: wording, or small errors that change no result.
  - **Needs changes**: an error that would change a result, a wrong licence or attribution, a claim the data do not support.
- The maintainer reads the review and, if it is a good-faith, specific review, puts the matching label on it: `verdict:accept`, `verdict:minor` or `verdict:changes`. The label is the confirmed verdict (it can correct your claim; the maintainer says why in a comment). A review with no verdict label is **pending**: it is listed as *under review*, not *reviewed*.
- The maintainer responds to each finding in the issue (explaining what was fixed or why something was kept as is). A `Needs changes` review stays open until the fixes are released, after which the issue is closed and the dataset is marked reviewed.
- The status of a set is *unreviewed*, *under review* (a pending review), *reviewed* (at least one confirmed review) or *needs changes* (a confirmed `Needs changes` review that is still open). Open data-error reports are counted next to it.
- Several reviews of one set are welcome and all are listed.
- A review closed as not planned (spam, duplicate, not a review) does not count.

## Code of conduct

Keep reviews focused on the data and methods: be specific, cite sources, assume good faith, and ground disagreements in evidence. Abusive comments may be removed by the maintainer.

## Credit

Confirmed reviewers are listed by name, with their ORCID iD if they give one, on the page of the set they reviewed and in the release notes of the release that first shows their review. Reviews of the methods and the assembled products are listed in the release notes. Whoever reports a data error that is fixed is thanked in the release notes by the name they give. The name and ORCID iD in the form are public; give the name you want printed.

## For the maintainer: release routine

```
Rscript site/build/reviews.R        # from datasets/: fetch the issues, write site/build/reviews.json (use --offline to rebuild from the cache)
Rscript site/build/export.R         # merges reviews.json into index.json (the `review` of every set)
Rscript site/build/check.R          # fails if a review names a set that does not exist
```

`reviews.R` reads the issues of the repository, cached in `site/build/reviews-raw.json`. Labels: `review`, `data-error`, `methods`, `verdict:accept`, `verdict:minor`, `verdict:changes`; a `set:<id>` label on an issue overrides the set id typed in the form (use it, or edit the issue, to fix a mistyped id).
