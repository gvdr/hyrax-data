# Same-mask simulation for grafted trees

> Copied from the HYRAX working tree. Paths such as `sim.R`, `ou.R`, `describe.R` and `datasets/builders/lib_graft.R` name code that is not part of this repository, so the simulation itself cannot be re-run from here; the results (`samemask-summary.csv`, `samemask-dose.csv`, `samemask-truth.csv`) and the design are published for review.

Addresses [`grafting-review.md`](grafting-review.md) §8.4 items 2 and 4: when taxa missing from a backbone tree are regrafted in TACT style (rather than dropped or collapsed to their anchor clade), how much do phylogenetic signal, Brownian rate estimates, and ancestral-network reconstruction F1 deviate from the unmasked truth? Because these runs rely on simplified models, they do not validate empirical ancient interactions or any specific dataset's grafted tree.

Run from `reconstruction/` (about 25 min single-threaded for 400 worlds per scenario):

    export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
    Rscript graft-analysis/samemask.R 330 400      # <seed> <reps> [output prefix]; default 330 20

**Seed 330.** World r of scenario k (1 = bm, 2 = OU) uses `set.seed(330*10000 + r + 5000*(k-1))`, and the mask draw continues that stream. The graft of cell j (rank index × 6 + fraction index) uses `330*10000 + r + 5000*(k-1) + 50000*j`; `graft_taxa` sets and restores its own RNG state, so no RNG is touched inside the helper functions. The results below are 400 worlds per scenario (800 in all), after a 20-world pilot that tested the script.

## Design

- **Worlds.** `sim.R:simulate` with nB = 120, nA = 40, T = 30, taus 5, 10, 15, latent dimension 3. `bm` = Brownian latent traits (σ = .12 per √Myr). `OU` = the `regime` scenario (pull toward optima, three shifted regimes). Interactions come from the threshold model on X_B X_A'. `sim.R`'s time stepping fails when a nested split falls in its last step; those worlds (2 of 400 for bm, 6 of 400 for OU) are redrawn from the same stream and counted in the `redraws` column.
- **Taxonomy** on the B tree: genus = maximal clade with crown age ≤ .3 of the height, family = maximal clade with crown age ≤ .6 (median 34 genera and 10 families per 120-tip tree; the number of families ranges from 2 to 22).
- **Masks** (B side only), nested over 10, 20, …, 60% of the tips. *Genus anchor*: single species are masked and every genus keeps at least one (the "missing species in sampled genera" case). *Family anchor*: whole genera are masked and every family keeps at least one genus (the "whole genera missing" case). Masking is random with respect to the trait, so correlated missingness (Marcondes 2019) is not simulated. The family design cannot always reach the nominal fraction; tables use the nominal label and `samemask-summary.csv` holds the achieved fraction (mean .59 at 60%).
- **Treatments**, always against the unmasked world:
  - `true`: all tips, true tree.
  - `backbone`: masked tips dropped from tree and network, the SVD refitted on the kept rows.
  - `grafted`: masked tips regrafted by `datasets/builders/lib_graft.R:graft_taxa` (TACT-style: birth-death time model fitted on the anchor clade when it has ≥ 5 kept tips, else on the whole backbone; anchor = MRCA of the kept members of the genus or family, stem of the single kept member; one tree). The network is complete, so the data equal the truth and only the tree differs. TACT itself was not installed, so `lib_graft.R` stands in; it has no crown-capture parameter, so the graft cannot go above the kept members' MRCA.
  - `collapsed`: every genus or family that has a masked member becomes one tip (rooted on one kept member, profile = union of all members, latent trait = mean of the members); other tips stay species.
- **Statistics** on the B side, each as a paired difference to the same world's truth:
  - `Mantel`: Pearson correlation of Jaccard interaction-profile distance and patristic distance (`describe.R:mantel_r`, `jacc`).
  - `K`: Blomberg's K of the first latent axis (1 = Brownian; below 1 = weaker signal).
  - `σ²`: BM rate of the latent trait, `ou.R:fit_ou` with `agrid = 0` and no shifts, trace of the rate matrix over d, from the SVD rows U D (stable when rows are dropped). Reported as the ratio to the truth (mean of log ratios, back-transformed).
  - `F1`: `sim.R:latent_fit` plus the BM fit; F1 of the reconstructed network at 5, 10 and 15 Myr, averaged over the three ages, on the true lineages that keep at least one unmasked descendant, so every treatment is scored on the same rows. "All lineages" scores every true lineage where the treatment can place it (undefined for `backbone`). Lineages are mapped onto each treatment's tree by the MRCA of their descendant tips, walked up to the lineage alive at that age.
- **Dose curve.** The nested masks give a curve over the masked fraction. `samemask-dose.csv` holds, per world, the slope of each difference on the achieved fraction (per +10 percentage points), averaged over worlds; a trend with graft fraction is the signature of an imputation artefact. `samemask-dose.pdf` plots the means per fraction.

## Results

Truth levels over the 400 worlds: Mantel r .325 (bm) and .330 (OU); K .95 and 1.01; σ² .057 and .104; F1 (common rows, mean of the three ages) .615 and .564. Differences below are treatment minus truth, means over 400 paired worlds. Full per-fraction (10–60%) means, standard errors and sds are in [samemask-summary.csv](samemask-summary.csv); per-world rows in `samemask-reps.csv` (not copied here: 5.7 MB); truth in [samemask-truth.csv](samemask-truth.csv). `tips` is the mean number of tips (units) analysed. Collapsed Mantel is undefined in 1 to 4 of 400 family worlds per cell, where only two units remain.

| scenario | anchor | masked | treatment | tips | Δ Mantel r | sd Δ Mantel r | Δ K | σ² ratio | Δ F1 | Δ F1, all lineages |
|---|---|---|---|---|---|---|---|---|---|---|
| bm | genus | 10% | backbone | 108 | -.000 | .015 | .03 | .96 | -.000 | - |
| bm | genus | 10% | grafted | 120 | -.001 | .001 | -.19 | 1.41 | -.000 | -.000 |
| bm | genus | 10% | collapsed | 74 | .010 | .071 | .13 | .84 | -.003 | -.003 |
| bm | genus | 30% | backbone | 84 | -.005 | .026 | .07 | .87 | -.004 | - |
| bm | genus | 30% | grafted | 120 | -.003 | .002 | -.41 | 2.38 | -.001 | -.001 |
| bm | genus | 30% | collapsed | 43 | -.005 | .096 | .21 | .58 | -.004 | -.004 |
| bm | genus | 60% | backbone | 48 | -.026 | .059 | .16 | .67 | -.011 | - |
| bm | genus | 60% | grafted | 120 | -.005 | .004 | -.50 | 2.91 | -.002 | -.002 |
| bm | genus | 60% | collapsed | 34 | -.027 | .098 | .30 | .40 | -.005 | -.005 |
| bm | family | 10% | backbone | 107 | .008 | .031 | .00 | 1.00 | -.003 | - |
| bm | family | 10% | grafted | 120 | -.006 | .006 | -.31 | 1.75 | -.004 | -.007 |
| bm | family | 10% | collapsed | 61 | .036 | .144 | .13 | .83 | -.027 | -.029 |
| bm | family | 30% | backbone | 83 | .025 | .057 | .02 | .98 | -.008 | - |
| bm | family | 30% | grafted | 120 | -.015 | .014 | -.57 | 3.29 | -.011 | -.018 |
| bm | family | 30% | collapsed | 27 | .078 | .238 | .30 | .56 | -.040 | -.043 |
| bm | family | 60% | backbone | 49 | .065 | .115 | .13 | 1.00 | -.026 | - |
| bm | family | 60% | grafted | 120 | -.028 | .025 | -.80 | 7.91 | -.027 | -.033 |
| bm | family | 60% | collapsed | 18 | .057 | .268 | .27 | .41 | -.040 | -.044 |
| OU | genus | 10% | backbone | 108 | .000 | .015 | .03 | .94 | -.000 | - |
| OU | genus | 10% | grafted | 120 | -.000 | .001 | -.11 | 1.22 | -.002 | -.002 |
| OU | genus | 10% | collapsed | 73 | .008 | .077 | .16 | .75 | -.002 | -.002 |
| OU | genus | 30% | backbone | 84 | .002 | .029 | .10 | .81 | -.004 | - |
| OU | genus | 30% | grafted | 120 | -.001 | .002 | -.33 | 1.95 | -.002 | -.002 |
| OU | genus | 30% | collapsed | 43 | .016 | .095 | .43 | .37 | -.003 | -.003 |
| OU | genus | 60% | backbone | 48 | .006 | .056 | .31 | .48 | -.010 | - |
| OU | genus | 60% | grafted | 120 | -.001 | .004 | -.37 | 2.17 | -.003 | -.002 |
| OU | genus | 60% | collapsed | 34 | .034 | .094 | .67 | .20 | -.003 | -.002 |
| OU | family | 10% | backbone | 107 | .002 | .032 | .02 | 1.01 | -.003 | - |
| OU | family | 10% | grafted | 120 | -.003 | .007 | -.22 | 1.37 | -.002 | -.003 |
| OU | family | 10% | collapsed | 59 | .005 | .175 | .12 | .78 | -.015 | -.015 |
| OU | family | 30% | backbone | 83 | .006 | .060 | .04 | 1.02 | -.008 | - |
| OU | family | 30% | grafted | 120 | -.008 | .012 | -.54 | 2.22 | -.007 | -.009 |
| OU | family | 30% | collapsed | 29 | .031 | .235 | .27 | .51 | -.020 | -.020 |
| OU | family | 60% | backbone | 49 | .022 | .104 | .02 | 1.03 | -.025 | - |
| OU | family | 60% | grafted | 120 | -.019 | .022 | -.69 | 4.22 | -.017 | -.015 |
| OU | family | 60% | collapsed | 18 | .028 | .263 | .19 | .34 | -.023 | -.021 |

Dose slopes, per +10 percentage points of masked tips (mean over worlds ± SE over worlds):

| scenario | anchor | treatment | Mantel r | K | log σ² | F1 |
|---|---|---|---|---|---|---|
| bm | genus | backbone | -.0050 ± .0006 | .025 ± .006 | -.070 ± .004 | -.0022 ± .0003 |
| bm | genus | grafted | -.0009 ± .0000 | -.060 ± .005 | .139 ± .009 | -.0004 ± .0002 |
| bm | genus | collapsed | -.0079 ± .0010 | .035 ± .007 | -.148 ± .006 | -.0003 ± .0001 |
| bm | family | backbone | .0118 ± .0012 | .025 ± .006 | .000 ± .004 | -.0047 ± .0007 |
| bm | family | grafted | -.0046 ± .0003 | -.092 ± .006 | .301 ± .010 | -.0048 ± .0006 |
| bm | family | collapsed | .0020 ± .0029 | .025 ± .013 | -.140 ± .009 | -.0022 ± .0006 |
| OU | genus | backbone | .0009 ± .0006 | .055 ± .010 | -.131 ± .007 | -.0019 ± .0005 |
| OU | genus | grafted | -.0002 ± .0000 | -.047 ± .006 | .114 ± .010 | -.0004 ± .0002 |
| OU | genus | collapsed | .0055 ± .0010 | .104 ± .012 | -.269 ± .009 | -.0002 ± .0001 |
| OU | family | backbone | .0040 ± .0011 | .002 ± .011 | .004 ± .006 | -.0049 ± .0008 |
| OU | family | grafted | -.0034 ± .0002 | -.096 ± .009 | .235 ± .010 | -.0030 ± .0006 |
| OU | family | collapsed | .0039 ± .0027 | .012 ± .017 | -.170 ± .013 | -.0014 ± .0005 |

## Conclusion

Grafted trees perform well enough for sensitivity analyses comparing interaction profiles against phylogenetic distance, but are unsuitable for evolutionary rates or other branch-length-sensitive statistics. At genus anchors, Mantel correlations shifted by at most −.005 and reconstruction F1 by at most −.003 even with 60% of tips regrafted (with cross-world SD ≤ .02 for F1, and at least 10× smaller than backbone-only for Mantel). At family anchors, bias reached −.028 (bm) and −.019 (OU) in Mantel and −.027 and −.017 in F1 at 60%, matching the F1 cost of dropping those tips (−.026, −.025). Up to ~30% grafted tips (|Δ| ≤ .015 Mantel, ≤ .011 F1 at both ranks), grafting is therefore a reasonable sensitivity check for profile-signal tests and ELEFANT-style reconstruction.

For σ², Blomberg's K, and related rate metrics, however, grafting introduces severe bias: the Brownian rate was inflated 1.2–1.8× at 10% grafted, 2–3.3× at 30%, and 2.2–7.9× at 60%, while K dropped by .1–.8, with both distortions growing monotonically with graft fraction as expected for an imputation artefact (Rabosky 2015). Backbone-only runs remain unbiased for rates at family anchors (σ² ratio 1.00–1.03 at 60%), though dropping close relatives at genus anchors depresses σ² (ratio .67 bm, .48 OU at 60%). Collapsing to the anchor avoids imputed branch positions at the cost of lower resolution (Mantel SD .07–.27 vs .001–.025 for grafted; F1 loss −.015 to −.04 at family anchors), and yields σ² and K for clade-level means rather than species. Together, these results support the HYRAX policy: report backbone-only or collapsed analyses as headline results, treat grafted trees as opt-in sensitivity runs for interaction signal and reconstruction (reporting the graft fraction), and avoid reading rates, K, or dating-sensitive quantities from grafted trees. [INFERENCE: applies to random missingness, 120-tip pure-birth trees, a graft model without crown capture, and one side masked.]

## Files

- `samemask.R`: the experiment (also holds the summary and dose code; sourced libraries `../sim.R`, `../ou.R`, `../../datasets/builders/lib_graft.R`).
- `samemask-reps.csv`: one row per world × rank × fraction × treatment (`fail` = graft failed, `redraws` = discarded worlds).
- `samemask-summary.csv`, `samemask-dose.csv`, `samemask-truth.csv`, `samemask-dose.pdf`, `samemask-log.txt` (stdout of the full run).
