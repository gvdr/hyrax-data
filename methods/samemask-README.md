# Same-mask simulation for grafted trees

> Copied from the HYRAX working tree. Paths such as `sim.R`, `ou.R`, `describe.R` and `datasets/builders/lib_graft.R` name code that is not part of this repository, so the simulation itself cannot be re-run from here; the results (`samemask-summary.csv`, `samemask-dose.csv`, `samemask-truth.csv`) and the design are published for review.

Addresses [`grafting-review.md`](grafting-review.md) §8.4 items 2 and 4: when taxa missing from a backbone tree are regrafted in TACT style (rather than dropped or collapsed to their anchor clade), how much do phylogenetic signal, Brownian rate estimates, and ancestral-network reconstruction F1 deviate from the unmasked truth? Because these runs rely on simplified models, they do not validate empirical ancient interactions or any specific dataset's grafted tree.


Run from `reconstruction/` (about 8 min with 4 workers, about 25 to 30 min single-threaded, for 400 worlds per scenario):

    export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 HYRAX_CORES=4
    Rscript graft-analysis/samemask.R 330 400      # <seed> <reps> [output prefix]; default 330 20
    Rscript graft-analysis/samemask-tables.R > graft-analysis/samemask-tables.md   # the tables and the numbers quoted below (working tree only)

**Seed 330.** World r of scenario k (1 = bm, 2 = OU) uses `set.seed(330*10000 + r + 5000*(k-1))`, and the mask draw continues that stream. The graft of cell j (rank index × 6 + fraction index) uses `330*10000 + r + 5000*(k-1) + 50000*j`; `graft_taxa` sets and restores its own RNG state, so no RNG is touched inside the helper functions and the worlds can run in parallel (`HYRAX_CORES` workers) with the same numbers as a serial run. The pruning check uses `330*10000 + 900000 + i` for its tree i. The results below are 400 worlds per scenario (800 in all).

## Changes in this version (2026-12-21, review round 2, owner decision E11)

The first version (2026-12-18) was rerun with the same seed and world count. What changed, and what did not:

1. **F1 is scored on identical rows.** Before, the unmasked truth was scored on *all* lineages while the three masked treatments were scored on the lineages that keep at least one unmasked descendant ("common" rows), so `d_f1` mixed two row sets. Now the truth is scored once per cell (rank × fraction) on that cell's rows. `d_f1` compares every treatment with the truth on the common rows; `d_f1all` compares the treatments that can place every lineage (grafted, collapsed; not the backbone, whose pruned tree has no position for a lineage without a kept descendant) with the truth on all lineages. Both are in `samemask-summary.csv` next to the levels they difference (`f1_true`, `f1`, `f1all_true`, `f1all`).
2. **The collapsed treatment is analysed on its own network.** It used to borrow the SVD rows, the latent traits of the other lineages, the threshold and the A-side fit from the *uncollapsed* matrix, so its σ², K and F1 were computed partly from species-level data that a collapsed analysis does not have (and its tips carried the mean of the members' latent traits, which removes within-group variance). Now `latent_fit`, the SVD (rank d of the full data, as for the backbone), the A-side fit and the Youden threshold are refitted on the collapsed union network. The collapsed rows therefore changed (σ² ratio .20 to .84 before, .39 to .99 now; Δ F1 on the common rows −.002 to −.041 before, −.009 to −.127 now); the backbone and grafted rows did not: their Mantel, K and σ² columns reproduce the first version exactly (maximum absolute difference 0 over the 48 backbone and grafted summary rows).
3. **The grafting limit was re-derived** (section Threshold below). The first version's "up to about 30% grafted tips (|Δ| ≤ .015 Mantel, ≤ .011 F1 at both ranks)" is withdrawn: it did not hold on identical rows at family anchors (bm, 30%: Δ F1 on all lineages −.018, Δ Mantel −.01502).
4. **The Conclusion was rewritten from the CSVs.** "Monotonically" is gone (the means are not strictly monotone in several cells; see Conclusion), the collapsed claims changed with the refit, and the caveats now name every design limit (monophyletic taxonomy, one graft draw per world, random missingness).
5. **Files and statistics added:** `samemask-worlds.csv` (per world: redraws, number of genera and families), `samemask-prune-check.csv` (the check of the backbone σ² drop below), `samemask-tables.R` / `samemask-tables.md`, the summary columns above plus `n_mantel`, `n_ok` and `sd_f1all`, and `slope_f1all` in `samemask-dose.csv`. The genus and family counts per tree quoted in the first version (34 and 10, families 2 to 22) are replaced by the values counted in `samemask-worlds.csv`. Each statistic of a treatment is now computed on its own, so a collapsed tree with 2 to 4 units still has a Mantel correlation when K, σ² and F1 cannot be fitted.
6. **Wording fixes:** the seed comment in `samemask.R` now includes the `5000*(k-1)` term; `samemask-dose.csv` holds the world-averaged slopes and their SEs (12 rows), not the per-world slopes.

## Design

- **Worlds.** `sim.R:simulate` with nB = 120, nA = 40, T = 30, taus 5, 10, 15, latent dimension 3. `bm` = Brownian latent traits (σ = .12 per √Myr). `OU` = the `regime` scenario (pull toward optima, three shifted regimes). Interactions come from the threshold model on X_B X_A'. `sim.R`'s time stepping fails when a nested split falls in its last step; those worlds (2 of 400 for bm, 6 of 400 for OU, listed in `samemask-worlds.csv`) are redrawn from the same stream and counted in the `redraws` column.
- **Taxonomy** on the B tree: genus = maximal clade with crown age ≤ .3 of the height, family = maximal clade with crown age ≤ .6 (median 33 genera and 9 families per 120-tip tree; 11 to 60 genera and 2 to 28 families, `samemask-worlds.csv`). Genera and families are monophyletic by construction: real, non-monophyletic genera would push MRCA anchors deeper and bring genus anchors closer to family-level error, which this simulation does not test.
- **Masks** (B side only), nested over 10, 20, …, 60% of the tips. *Genus anchor*: single species are masked and every genus keeps at least one (the "missing species in sampled genera" case). *Family anchor*: whole genera are masked and every family keeps at least one genus (the "whole genera missing" case). Masking is random with respect to the trait, so correlated missingness (Marcondes 2019) is not simulated. The family design cannot always reach the nominal fraction; tables use the nominal label and `samemask-summary.csv` holds the achieved fraction (mean .59 at 60%).
- **Treatments**, always against the unmasked world:
  - `true`: all tips, true tree.
  - `backbone`: masked tips dropped from tree and network, `latent_fit` and the SVD refitted on the kept rows. The F1 reconstruction uses the rank `latent_fit` picks on the kept rows; the σ² and K statistics use the rank d of the full data, so that the statistic is comparable with the truth (`d` fixed, as in the first version).
  - `grafted`: masked tips regrafted by `datasets/builders/lib_graft.R:graft_taxa` (the R stand-in for TACT: birth-death time model fitted on the anchor clade when it has ≥ 5 kept tips, else on the whole backbone; anchor = MRCA of the kept members of the genus or family, stem of the single kept member; **one graft draw per world**, so the sd across worlds contains single-graft noise). The network is complete, so the data equal the truth and only the tree differs. TACT itself is not run here and the stand-in has no crown-capture parameter, so the graft cannot go above the kept members' MRCA.
  - `collapsed`: every genus or family that has a masked member becomes one tip (rooted on one kept member, profile = union of all members); other tips stay species. The collapsed network is analysed on its own (point 2 above). With fewer units than latent axes (2 to 4 units, family anchors at high fractions) only Mantel is defined; `n_ok` in the summary counts the worlds with F1 defined (344 to 400 of 400 per cell), so the collapsed family cells are conditional on worlds that keep enough units.
- **Statistics** on the B side, each as a paired difference to the same world's truth:
  - `Mantel`: Pearson correlation of Jaccard interaction-profile distance and patristic distance (`describe.R:mantel_r`, `jacc`).
  - `K`: Blomberg's K of the first latent axis (1 = Brownian; below 1 = weaker signal).
  - `σ²`: BM rate of the latent trait, `ou.R:fit_ou` with `agrid = 0` and no shifts, trace of the rate matrix over d, from the SVD rows U D (stable when rows are dropped). Reported as the ratio to the truth (mean of log ratios, back-transformed).
  - `F1`: `sim.R:latent_fit` plus the BM fit; F1 of the reconstructed network at 5, 10 and 15 Myr, averaged over the three ages. Two row sets, each identical for the treatments compared on it: *common rows* (`d_f1`) = the true lineages that keep at least one unmasked descendant, scored for every treatment and for the truth; *all lineages* (`d_f1all`) = every true lineage, for the treatments that can place it (grafted, collapsed). Lineages are mapped onto each treatment's tree by the MRCA of their descendant tips, walked up to the lineage alive at that age.
- **Dose curve.** The nested masks give a curve over the masked fraction. `samemask-dose.csv` holds, for each scenario × anchor × treatment, the mean over worlds (and its SE) of the per-world slope of each difference on the achieved fraction (per +10 percentage points); a trend with graft fraction is the signature of an imputation artefact. `samemask-dose.pdf` plots the means per fraction (F1 on the common rows).
- **Check of the backbone σ² drop** (`samemask-prune-check.csv`). In the world simulation the backbone's σ² falls at genus anchors (ratio .67 bm, .48 OU at 60%). Under continuous Brownian traits (no thresholded network), dropping 60% of the species at genus anchors on 200 trees of the same kind leaves σ² at .979 of its full-tree value (the (n−1)/n factor). Pruning alone therefore does not explain the drop; it arises in the worlds, where σ² is read from the SVD rows of the binary interaction matrix, probably because that matrix adds tip-level discretisation variance on short sister branches and genus-anchored masking removes those cherries. `[INFERENCE]`: the check excludes pruning as the cause, it does not isolate the thresholding.

## Results

Truth levels over the 400 worlds: Mantel r .325 (bm) and .330 (OU); K .95 and 1.01; σ² .057 and .104; F1 (all lineages, mean of the three ages) .615 and .564. Differences below are treatment minus truth, means over 400 paired worlds (collapsed: the worlds where the statistic is defined, `n_ok`). Full per-fraction (10–60%) means, standard errors and sds are in [samemask-summary.csv](samemask-summary.csv); per-world rows in [samemask-reps.csv.gz](samemask-reps.csv.gz) (gzip, 1.7 MB); per-world redraws and group counts in [samemask-worlds.csv](samemask-worlds.csv); truth in [samemask-truth.csv](samemask-truth.csv). `units` is the mean number of tips (units) analysed; `n` is the number of worlds with F1 defined. The truth's F1 on the common rows (`f1_true` in the summary) is .607 to .615 (bm) and .555 to .564 (OU) across cells, close to its level on all lineages.

| scenario | anchor | masked | treatment | units | n (F1 defined) | Δ Mantel r | sd Δ Mantel r | Δ K | σ² ratio | Δ F1, common rows | Δ F1, all lineages |
|---|---|---|---|---|---|---|---|---|---|---|---|
| bm | genus | 10% | backbone | 108 | 400 | -.000 | .015 | .03 | .96 | .000 | - |
| bm | genus | 10% | grafted | 120 | 400 | -.001 | .001 | -.19 | 1.41 | -.000 | -.000 |
| bm | genus | 10% | collapsed | 74 | 400 | .010 | .071 | .10 | .91 | -.020 | -.020 |
| bm | genus | 30% | backbone | 84 | 400 | -.005 | .026 | .07 | .87 | -.003 | - |
| bm | genus | 30% | grafted | 120 | 400 | -.003 | .002 | -.41 | 2.38 | -.001 | -.001 |
| bm | genus | 30% | collapsed | 43 | 400 | -.005 | .096 | .16 | .76 | -.026 | -.027 |
| bm | genus | 60% | backbone | 48 | 400 | -.026 | .059 | .16 | .67 | -.010 | - |
| bm | genus | 60% | grafted | 120 | 400 | -.005 | .004 | -.50 | 2.91 | -.002 | -.002 |
| bm | genus | 60% | collapsed | 34 | 400 | -.027 | .098 | .22 | .65 | -.027 | -.030 |
| bm | family | 10% | backbone | 107 | 400 | .008 | .031 | .00 | 1.00 | -.003 | - |
| bm | family | 10% | grafted | 120 | 400 | -.006 | .006 | -.31 | 1.75 | -.003 | -.007 |
| bm | family | 10% | collapsed | 61 | 396 | .036 | .144 | .24 | .99 | -.091 | -.098 |
| bm | family | 30% | backbone | 83 | 400 | .025 | .057 | .02 | .98 | -.007 | - |
| bm | family | 30% | grafted | 120 | 400 | -.015 | .014 | -.57 | 3.29 | -.009 | -.018 |
| bm | family | 30% | collapsed | 27 | 369 | .078 | .238 | .42 | .96 | -.123 | -.132 |
| bm | family | 60% | backbone | 49 | 400 | .065 | .115 | .13 | 1.00 | -.018 | - |
| bm | family | 60% | grafted | 120 | 400 | -.028 | .025 | -.80 | 7.91 | -.020 | -.033 |
| bm | family | 60% | collapsed | 18 | 344 | .057 | .268 | .28 | .91 | -.112 | -.135 |
| OU | genus | 10% | backbone | 108 | 400 | .000 | .015 | .03 | .94 | -.000 | - |
| OU | genus | 10% | grafted | 120 | 400 | -.000 | .001 | -.11 | 1.22 | -.002 | -.002 |
| OU | genus | 10% | collapsed | 73 | 400 | .008 | .077 | .05 | .81 | -.009 | -.009 |
| OU | genus | 30% | backbone | 84 | 400 | .002 | .029 | .10 | .81 | -.004 | - |
| OU | genus | 30% | grafted | 120 | 400 | -.001 | .002 | -.33 | 1.95 | -.002 | -.002 |
| OU | genus | 30% | collapsed | 43 | 400 | .016 | .095 | .23 | .53 | -.014 | -.015 |
| OU | genus | 60% | backbone | 48 | 400 | .006 | .056 | .31 | .48 | -.009 | - |
| OU | genus | 60% | grafted | 120 | 400 | -.001 | .004 | -.37 | 2.17 | -.002 | -.002 |
| OU | genus | 60% | collapsed | 34 | 400 | .034 | .094 | .39 | .39 | -.014 | -.017 |
| OU | family | 10% | backbone | 107 | 400 | .002 | .032 | .02 | 1.01 | -.002 | - |
| OU | family | 10% | grafted | 120 | 400 | -.003 | .007 | -.22 | 1.37 | -.001 | -.003 |
| OU | family | 10% | collapsed | 59 | 395 | .005 | .175 | .09 | .93 | -.057 | -.060 |
| OU | family | 30% | backbone | 83 | 400 | .006 | .060 | .04 | 1.02 | -.006 | - |
| OU | family | 30% | grafted | 120 | 400 | -.008 | .012 | -.54 | 2.22 | -.006 | -.009 |
| OU | family | 30% | collapsed | 29 | 379 | .031 | .235 | .16 | .83 | -.074 | -.079 |
| OU | family | 60% | backbone | 49 | 400 | .022 | .104 | .02 | 1.03 | -.017 | - |
| OU | family | 60% | grafted | 120 | 400 | -.019 | .022 | -.69 | 4.22 | -.008 | -.015 |
| OU | family | 60% | collapsed | 18 | 369 | .028 | .263 | .11 | .74 | -.063 | -.083 |

Dose slopes, per +10 percentage points of masked tips (mean over worlds ± SE over worlds):

| scenario | anchor | treatment | Mantel r | K | log σ² | F1 (common rows) | F1 (all lineages) |
|---|---|---|---|---|---|---|---|
| bm | genus | backbone | -.0050 ± .0006 | .025 ± .006 | -.070 ± .004 | -.0022 ± .0003 | - |
| bm | genus | grafted | -.0009 ± .0000 | -.060 ± .005 | .139 ± .009 | -.0004 ± .0002 | -.0005 ± .0002 |
| bm | genus | collapsed | -.0079 ± .0010 | .025 ± .007 | -.068 ± .004 | -.0012 ± .0004 | -.0018 ± .0004 |
| bm | family | backbone | .0118 ± .0012 | .025 ± .006 | .000 ± .004 | -.0033 ± .0005 | - |
| bm | family | grafted | -.0046 ± .0003 | -.092 ± .006 | .301 ± .010 | -.0034 ± .0004 | -.0053 ± .0004 |
| bm | family | collapsed | .0020 ± .0029 | .028 ± .013 | -.016 ± .006 | -.0053 ± .0009 | -.0086 ± .0009 |
| OU | genus | backbone | .0009 ± .0006 | .055 ± .010 | -.131 ± .007 | -.0016 ± .0005 | - |
| OU | genus | grafted | -.0002 ± .0000 | -.047 ± .006 | .114 ± .010 | -.0001 ± .0001 | -.0002 ± .0001 |
| OU | genus | collapsed | .0055 ± .0010 | .066 ± .010 | -.147 ± .007 | -.0009 ± .0006 | -.0013 ± .0006 |
| OU | family | backbone | .0040 ± .0011 | .002 ± .011 | .004 ± .006 | -.0035 ± .0007 | - |
| OU | family | grafted | -.0034 ± .0002 | -.096 ± .009 | .235 ± .010 | -.0015 ± .0003 | -.0025 ± .0004 |
| OU | family | collapsed | .0039 ± .0027 | .009 ± .015 | -.049 ± .008 | -.0009 ± .0011 | -.0044 ± .0010 |

## Threshold: how much grafting is acceptable for a sensitivity run

Rule (the same tolerances as the first version, now applied to both row sets): a grafted tree is acceptable at graft fraction *f* when, at *f* and at every smaller tested fraction, the mean paired difference to the truth is within |Δ Mantel r| ≤ .015, |Δ F1| ≤ .011 on the common rows and |Δ F1| ≤ .011 on all lineages, in both scenarios. The tolerances are about 2% of the F1 level (.56 to .62) and 5% of the Mantel level (.33); they are a choice, not an estimate. Applying the rule to the grafted rows of `samemask-summary.csv` (`samemask-tables.R`):

| anchor | bm | OU | limit (both) | first tolerance broken |
|---|---|---|---|---|
| genus | 60% | 60% | **60% (top of the tested range; no limit reached)** | none: |Δ| ≤ .005 Mantel, ≤ .003 F1 on both row sets at every fraction |
| family | 10% | 30% | **10%** | bm: F1 on all lineages (−.0134 at 20%, −.0184 at 30%); OU: F1 on all lineages (−.0115 at 40%) |

This replaces "about 30%". A family-anchored graft is within tolerance only up to 10% of the tips; a genus-anchored graft is within it up to the tested 60%. A set with both kinds of anchor was not simulated: apply the two limits to the two shares separately `[INFERENCE]`. The limits are on the mean difference. The sd of the per-world Δ F1 is up to .018 at genus anchors and up to .038 (common rows) or .039 (all lineages) at family anchors, several times the mean, so one world's F1 can be off by more than the tolerance even where the mean is within it.

## Conclusion

Everything below is read from `samemask-summary.csv`, `samemask-dose.csv` and `samemask-truth.csv` (the quoted numbers are printed by `samemask-tables.R`).

**Signal and reconstruction.** Regrafting costs little at genus anchors: through 60% of the tips regrafted the Mantel correlation moves by at most −.005 (−.0054) and the reconstruction F1 by at most −.003, on the common rows and on all lineages, with an sd across worlds of F1 differences up to .018. At family anchors the cost grows with the fraction and depends on the row set: at 30% the Mantel correlation moves by −.015 (bm) and −.008 (OU), F1 on the common rows by −.009 and −.006, F1 on all lineages by −.018 and −.009; at 60% by −.028 and −.019 (Mantel), −.020 and −.008 (F1, common rows), −.033 and −.015 (F1, all lineages). On the common rows, at 60% family anchors the grafted F1 loss (−.020 bm, −.008 OU) is of the same order as the loss from dropping the same tips (backbone −.018 and −.017), so grafting recovers little F1 there (half the loss in OU, none in bm); at 60% genus anchors grafting recovers most of it (−.002 against the backbone's −.010 and −.009). Under the tolerances above the grafting limit is 60% of the tips at genus anchors (the top of the range simulated) and 10% at family anchors.

**Rates and K.** Grafting biases the Brownian rate and Blomberg's K at every fraction and anchor: the σ² ratio is 1.22 to 1.75 at 10% grafted, 1.95 to 3.29 at 30% and 2.17 to 7.91 at 60%, and K is lower by .11 to .31, .33 to .57 and .37 to .80. The direction is consistent: all four dose slopes of log σ² are positive (.114 to .301 per +10 points, SE ≤ .011) and all four K slopes negative (−.047 to −.096, SE ≤ .009). The cell means are not strictly monotone in every cell: K at bm genus anchors is −.510 at 50% and −.496 at 60%, and the σ² ratio at OU genus anchors is 2.31 at 50% and 2.17 at 60% (the Mantel and F1 means of the grafted genus rows are also not strictly monotone, at differences of .001 or less; `samemask-tables.R` lists every case). The imputation-artefact signature (Rabosky 2015) is the consistent dose slope, not a strictly monotone mean. The backbone's σ² is unbiased at family anchors (ratio 1.00 to 1.03 at 60%) and low at genus anchors (.67 bm, .48 OU at 60%); the pruning check above rules out pruning alone as the cause.

**Collapsed.** Collapsing to the anchor avoids imputed branch positions, but when the collapsed network is analysed on its own (which the first version did not do) it is not a safe substitute for species-level reconstruction: the F1 loss is −.009 to −.027 at genus anchors and −.057 to −.127 at family anchors on the common rows (−.009 to −.030 and −.060 to −.139 on all lineages), larger than the backbone's at every cell, because every lineage inside a collapsed group receives the unit's single profile. The Mantel sd across worlds is .07 to .27 (grafted: .001 to .025), the σ² ratio is .39 to .99, K is higher by .05 to .42, and the family-anchored cells are conditional on worlds that keep enough units (`n_ok` 344 to 400 of 400). Collapsed trees answer group-level questions; they do not preserve species-level reconstruction.

**Policy** (as in the first version, now with the limits above): report backbone-only analyses as the headline; use collapsed trees for group-level questions; treat grafted trees as opt-in sensitivity runs for interaction signal and reconstruction, reporting the graft fraction per anchor rank and staying within 60% (genus anchors) and 10% (family anchors); do not read rates, K or dating-sensitive quantities from grafted trees at any fraction. `[INFERENCE: applies to random missingness, 120-tip pure-birth trees with monophyletic genera and families, a graft model without crown capture and one graft draw per world, and one side masked; none of these was varied.]`

## Files

- `samemask.R`: the experiment (also holds the summary and dose code; sourced libraries `../sim.R`, `../ou.R`, `../../datasets/builders/lib_graft.R`).
- `samemask-tables.md`: the tables and the numbers quoted in this README, as printed by `samemask-tables.R` (the script is in the HYRAX working tree, not copied here).
- `samemask-reps.csv.gz` (the working tree holds it uncompressed as `samemask-reps.csv`): one row per world × rank × fraction × treatment (`true` rows exist per cell, carrying the truth's F1 on that cell's rows; `fail` = graft failed, `redraws` = discarded worlds, `n_genera`, `n_families`).
- `samemask-worlds.csv`: one row per world (redraws, numbers of genera and families).
- `samemask-summary.csv`, `samemask-dose.csv`, `samemask-truth.csv`, `samemask-prune-check.csv`, `samemask-dose.pdf` (not copied here), `samemask-log.txt` (stdout of the full run; not copied here).
