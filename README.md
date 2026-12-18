# HYRAX data

**HYRAX** (Harmonised phYlogenies and Records of Ancient and eXtant interactions) is a curated collection of
species-interaction datasets. Each set pairs links with dated trees for both interacting clades. Some sets also carry
fossil, Pleistocene, Holocene and historical layers.

Browse it at **https://gvdr.github.io/hyrax-data/**.

The question behind it: how much can present-day interaction networks plus dated phylogenies say about past
interactions? The sets are inputs for that question. None of them validates any particular ancient interaction.
The approach was inspired by ELEFANT, a method that reconstructs ancestral interactions from one present-day network
and two dated trees.

## What is here

| Path | Content |
|---|---|
| `index.html`, `assets/` | The static site (plain HTML, CSS and JavaScript, with no build step) |
| `data/index.json` | Every set: metadata, counts, time layers, quality scores, stand-in tree flags |
| `data/sets/<id>.json` | Taxa, links and reference trees, for open sets only |
| `data/download/<id>.zip` | The full set for download: CSVs, trees, README, licence and citation (open sets only) |
| `data/catalogue.json` | Candidate datasets not yet built (metadata only) |
| `build/` | The scripts that generate `data/` from the HYRAX store (`export.R`, `quality.R`) |

## Licences

- **Data:** each set keeps its source's licence. Full data are published only for sets whose source allows
  redistribution: 64 of 107.
- **Metadata-only sets:** listed with their counts, quality scores and source, so you can get the data from the
  original authors.
- **Citation:** cite the original sources given with each set, as well as this collection.
- **Code:** the site and build code are under the MIT licence (`LICENSE`).

## Problems

If you find a wrong link, a misattributed source or a data error, please open an issue.
