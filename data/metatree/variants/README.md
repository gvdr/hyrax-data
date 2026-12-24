# Metatree variants

The default metatree (`../metatree_reference.tre`, `../metatree_posterior_part*`) uses published clade chronograms only. It is a composite chronogram of published clade trees with secondary-calibrated joins, intended for cross-clade comparisons rather than primary divergence-time claims. Nothing here validates any ancient interaction.

## TACT grafts (`tact/`, opt-in)

Not built here. The TACT-graft variant (the default tree plus the tips that the stages grafted onto the same clade chronograms, genus-level anchors re-grafted TACT-style per sample) is produced by R (`metatree/variant_tact.R`, `builders/lib_graft.R`); TACT grafting is not part of the Rust engine. Grafted placement is a model of what is unknown, not data (Rabosky 2015): never run trait-type analyses on a grafted variant without the default next to it.

## Taxon-tree fallback (`fallback_groups.csv`, `fallback_tips.csv`, `metatree_fallback_taxon_tree.tre`)

`fallback_groups.csv` lists every higher group (kingdom | phylum | class, from the metaweb name pass) among the 260,280 store taxa outside the tree-resource stages, with how many are tips of a clade chronogram in the metatree, how many fall inside a covered clade without being a tip, and how many belong to a group **with no clade chronogram** (104,339 of 260,280 taxa in 224 groups). Top groups without a chronogram: unresolved (59,851); Animalia | Platyhelminthes | Trematoda (8,499); Animalia | Nematoda | Chromadorea (7,178); Animalia | Platyhelminthes | Monogenea (4,318); Animalia | Platyhelminthes | Cestoda (4,251); Fungi | Ascomycota | Lecanoromycetes (3,359); Animalia | Chordata (3,185); Animalia | Arthropoda | Malacostraca (1,788); Animalia | Mollusca | Gastropoda (1,754); Animalia (1,287); Animalia | Arthropoda | Arachnida (764); Animalia | Acanthocephala | Palaeacanthocephala (666).
`metatree_fallback_taxon_tree.tre` is the Del Risco et al. 2024 family-level dated tree (Open Tree study ot_3043 tree2, a published taxon tree: tips are families, ages are secondary) pruned to the 2,487 store families it contains (of 4,535 resolved families in the store); 722 of them hold taxa that no clade chronogram covers (`fallback_tips.csv`, `fallback_only`). It is a **family-level fallback, not a species tree**: use it only for groups the metatree lacks, and say so. Root age 4,290 Ma.
