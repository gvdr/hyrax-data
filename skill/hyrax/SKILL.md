---
name: hyrax
description: Find, load, query and cite HYRAX, a collection of species-interaction networks (pollination, predation, herbivory, parasitism, seed dispersal, symbiosis) with dated phylogenies and some fossil or historical layers. Use when the user mentions HYRAX or hyrax-data, asks who eats, pollinates, infects or disperses whom, or needs interaction networks matched to dated trees, in R, Python, Julia or SQL.
---

# HYRAX

Static files at https://gvdr.github.io/hyrax-data/. No key and no server.

## Steps

1. **Find.** Run `python3 scripts/hyrax.py find` with filters. It needs only Python and prints each dataset with its caveats. Without Python, read https://gvdr.github.io/hyrax-data/llm/datasets.json.

   ```sh
   python3 scripts/hyrax.py find --type pollination --trees both --past
   python3 scripts/hyrax.py find birds
   python3 scripts/hyrax.py show birds_plants
   python3 scripts/hyrax.py cite birds_plants tetraeu
   ```

2. **Load.** For one dataset, use [references/r.md](references/r.md), [references/python.md](references/python.md) or [references/julia.md](references/julia.md), in the user's language. For a question across datasets, such as the partners of a taxon, query the metaweb with [references/sql.md](references/sql.md).

3. **Check.** Read the caveats that `show` prints and README.md in the download before you interpret anything. Look at the data rather than recalling it: never state a link, a count or a citation that you did not read from the files.

4. **Answer.** Give the result, the filters you applied and what they left out, the caveats that change how to read it, then the citations.

## Rules

- **No record is not absence.** Say "HYRAX has no record of this", never "they do not interact".
- **Nothing here proves an ancient interaction.** Fossil links are records with their own evidence and certainty. Reconstructions are hypotheses.
- **Say what kind of evidence it is.** Leave out `inferred_model` (model predictions) unless the user asks for them. Name `expert_metaweb` as expert judgement, not observation.
- **Do not count twice.** `mut_poll_global_compilations_wol_families` pools the `mut_poll_wol_m_pl_*` networks by family. Drop one of the two. Use `interactions.parquet` to count unique interactions.
- **A group record is about at least one member.** `a_scope` or `b_scope` = `some_member` never holds for every species in the group.
- **Counts follow sampling effort.** Do not rank species, clades or regions by number of links without saying so.
- **Trees.** Use the published tree for the main analysis and grafted trees only for sensitivity. Say when a tree is a stand-in, and how many taxa were lost for want of a tip.
- **Direction.** Links read a to b: a eats, visits, infects or lives on b.
- **Licence.** `licence_nc` datasets are for non-commercial use only.

## Citing

Every answer, script, figure or table that uses the data must name both:

1. the original source of each dataset used (`cite.original` in datasets.json, CITATION.txt in the download, `citation` in sources.parquet);
2. HYRAX, with its release (`cite_hyrax` in datasets.json).

`scripts/hyrax.py cite <id> ...` prints both, ready to paste. Copy them as they are and do not complete a reference from memory. In code you write for the user, keep the lines that print the citations. If many datasets are involved, cite the ones that carry the result and save the full list to a file.
