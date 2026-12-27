# HYRAX data

**DAT HYRAX** (DATed pHYlogenies and Records of Ancient and eXtant interactions), HYRAX for short, is a curated collection of
species-interaction datasets. Each set pairs links with dated trees for both interacting clades. Some sets also carry
fossil, Pleistocene, Holocene and historical layers.

Browse it at **https://gvdr.github.io/hyrax-data/**. [Use the data](https://gvdr.github.io/hyrax-data/#/guide) goes from
choosing a dataset to a network and two trees in matching order, in R, Python or Julia.

**With an AI assistant:** [`skill/hyrax/`](skill/hyrax/SKILL.md) is a skill that teaches a coding assistant to find, load and cite the
datasets and to state their caveats ([zip](https://gvdr.github.io/hyrax-data/llm/hyrax-skill.zip)). Other assistants can start from
[`llms.txt`](llms.txt). [How it was tested](skill/evals/README.md).

Curated by [Giulio Valentino Dalla Riva](https://gvdallariva.net). Site and build code: MIT licence.

The collection supports work on how much present-day interaction networks and dated phylogenies can tell us about
past interactions, a question its curator has worked on [since 2012](https://www.gvdallariva.net/blog/from-two-hyraxes-to-an-elefant).
It includes the four networks of ELEFANT (Perez-Lamarque et al. 2026), a method for reconstructing ancestral interactions. These datasets serve as inputs for inference rather than proof of any particular ancient
interaction.

## What is here

| Path | Content |
|---|---|
| `index.html`, `assets/` | The static site (plain HTML, CSS and JavaScript, with no build step) |
| `data/index.json` | Every set: metadata, counts, time layers, quality scores, stand-in tree flags |
| `data/sets/<id>.json` | Taxa, links and reference trees (every set) |
| `data/download/<id>.zip` | The full set for download: CSVs, trees, README, licence and citation (same sets) |
| `llm/datasets.json` | Every dataset with its caveats and what to cite, for programs and language models |
| `data/catalogue.json` | Candidate datasets not yet built (metadata only) |
| `build/` | The scripts that generate `data/` from the HYRAX store (`export.R`, `quality.R`) |

## Licences

- **Data:** each set keeps its source's licence where the source states one.
- **Sets whose source states no licence:** published as factual data on species interactions and phylogenies,
  re-derived here, with full attribution. They are labelled as such, and no licence is asserted for them.
- **Non-commercial sets:** sets under non-commercial licences (e.g. CC BY-NC) are published with their terms passed
  through: reuse them for non-commercial work, with attribution.
- **Removal requests:** rights-holders who wish to have a dataset removed can open an issue; removal requests are respected promptly.
- **Citation:** cite the original sources given with each set, as well as this collection.
- **Code:** the site and build code are under the MIT licence (`LICENSE`).

## Problems

If you find a wrong link, a misattributed source or a data error, please open an issue ([report an error](https://github.com/gvdr/hyrax-data/issues/new?template=data-error.yml)).

## Reviewing

Independent review of every set, of the methods and of the assembled products is welcome and credited. See [REVIEWING.md](REVIEWING.md) (what to check, how to spot-check links, how verdicts are recorded) and [`methods/`](methods/) (the grafting review, the rollout table, the same-mask experiment, the quality definitions, the automated checks). Reviews are GitHub issues made with the forms in `.github/ISSUE_TEMPLATE/`; `build/reviews.R` collects them into `build/reviews.json` at release time.
