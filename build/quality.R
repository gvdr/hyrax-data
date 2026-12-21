# Quality scores for every HYRAX stage: phylo_score (robustness of the phylogenies) and sampling_score (completeness
# of interaction sampling), with the component columns. Port of viz/quality.R (definitions in viz/QUALITY.md) from the
# old per-folder inputs to the store format (store/staged/<id>/, schema in store/SCHEMA.md).
#   Rscript site/build/quality.R        # run from datasets/; writes site/build/quality.csv, reads the store only
# The scores are screening summaries of the inputs, not validated quality measures; they say nothing about any ancient
# interaction.
#
# Determinism: no timestamps. The only random numbers are the per-tip hash values that identify clades when counting
# posterior clade frequencies (see node_sums); set.seed(20261218) is called per tree, so results do not depend on the
# order of stages. Collisions are guarded by two independent hashes.
#
# ---- definitions (unchanged from viz/QUALITY.md) ----------------------------------------------------------------------
# row_/col_tree_support   mean over the internal nodes of the reference tree (root excluded) of the fraction of posterior
#                         samples that contain the same rooted clade (= ape::prop.clades(rooted = TRUE) / n). Row = side
#                         a (consumers), col = side b; food webs ('web' side) have one pooled value for both. A side with
#                         several trees pools the nodes of its scored trees.
# row_/col_surrogate_share share of the side's linked taxa that are stand-ins rather than the taxon itself: placed on a
#                         node instead of a tip (placement stem:/crown:/mrca:), unplaced (no tip), a stand-in or non-exact
#                         name match (`match`, `stand_in` columns), an AVOTREX-grafted tip, a grafted or scaffold tip (a taxon
#                         of grafted.csv / with graft_tree_id and no tip on a published tree: taxonomic addition, PBDB scaffold
#                         or clade-tree graft), plus the counts the README
#                         states (tree ids merging several source species, non-monophyletic families or genera
#                         represented by their largest pure subclade). Unplaced taxa therefore lower the phylo score.
# link_completeness       Chao1 completeness L_obs / (L_obs + f1^2 / (2 f2)) (f1 (f1 - 1) / 2 when f2 = 0) of the link
#                         incidences. Incidence of a link (a, b, layer, site), in order of authority: the number of networks
#                         (`n_networks`); the recorded independent-reference count `n_refs` (database labels such as Globi /
#                         FishBase listed in `refs` taken off, at least 1); else the number of distinct listed `refs`, but only
#                         when the ref lists differ between links (an identical list on every link is dataset provenance,
#                         not per-link evidence). NA when fewer than MIN_COVERAGE (20%) of the links carry an incidence: the
#                         ELEFANT bird stages carry one on the links matched to Fricke & Svenning only (the old script also
#                         left unmatched links out); every other stage has all or none.
# row_/col_singleton_share share of linked row (col) taxa with exactly one link.
# effort_degree_rho       Spearman correlation between a row taxon's degree and its number of distinct references (all
#                         refs, as in the old script); NA without `refs`.
# phylo_score             RULE min_of_sides (changed after review #6 of gvdr/hyrax-data; the old rule averaged the sides, so a
#                         well-supported side hid a side made of stand-ins). Per side: side = mean(support, 1 - surrogate),
#                         surrogate = min(1, share + penalty); a food web has one side (support pooled, surrogate = mean of row
#                         and col). Headline phylo_score = min(side_a, side_b) for two-sided sets. NA, with a withheld_reason,
#                         when a side has no tree or a surrogate share >= .999; a side whose support is missing is a RANGE
#                         (support 0..1), and then phylo_score is NA and the headline is the range
#                         phylo_lo = min(lo of sides) .. phylo_hi = min(hi of sides). Scaffold trees (listed in grafted.csv, or
#                         matching the stand-in regex: scaffold, taxon tree, taxonomy scaffold, not a phylogeny) are never
#                         scored as support.
# phylo_side_a, phylo_side_b, phylo_rule   the point value of each side (NA for a range or withheld side; food webs and tree
#                         resources fill side a only) and the rule name, "min_of_sides".
# sampling_score          mean of the available terms {link completeness, 1 - mean singleton share, 1 - max(0, rho)};
#                         NA unless link completeness exists. tree_resource stages (no links) get phylo_score only.
#
# ---- partial scores as ranges, and the two weak ingredients (columns added at the end of quality.csv) -------------------
# phylo_score / sampling_score keep the definitions above: NA when the key ingredient is missing, and they are NEVER filled by
# anything below, so the headline numbers stay comparable with the original definition.
# phylo_lo, phylo_hi, sampling_lo, sampling_hi   bounds of each score when its ingredient is missing: the missing term (the
#     support term of a side, the link-completeness term of the sampling score) is set to 0 and to 1 in the same mean
#     formula as the score itself; the phylo bounds are then combined by min over the sides. NA when the phylo score is
#     withheld (no tree / all-surrogate side). When the score exists, lo = hi = score. tree_resource stages: sampling bounds are NA.
# phylo_support_kind  posterior (support from a posterior / bootstrap, the phylo_score is defined) | alternative_trees (no
#     posterior, but the weak support below exists, phylo_score_weak is defined) | none.
# completeness_kind   incidence (link completeness from counts, sampling_score is defined) | refs_proxy (no counts, but the
#     weak completeness below exists) | none.
# withheld_reason     one plain-English phrase per missing ingredient, separated by " | " (NA when nothing is withheld).
# phylo_score_weak, sampling_score_weak   the same formulas with the weak ingredient added. Equal to the score when the score
#     exists; NA when neither the ingredient nor its weak substitute exists. Plot these as WEAK, never as the headline score.
# row_alt_support, col_alt_support, weak_basis   the weak support per side and how the weak ingredients were computed.
# * WEAK SUPPORT from alternative trees (label alternative_trees): a handful of published trees of the SAME tips (e.g. six
#   trilobite trees, three BEAST analyses of the weevil tree), not a posterior. For a reference tree without posterior support
#   the support of each of its clades is the fraction of the OTHER alternatives that contain the clade (rooted, root
#   excluded; the reference itself is never counted, and a sample of a "three published analyses" posterior that is the
#   reference itself is dropped). Alternatives are the other published trees of the stage with an identical tip set
#   (stand-in and grafted/scaffold trees are never alternatives) and, for a posterior of three published analyses, its samples.
#   With 2-6 trees the frequency takes few values and says little about the evidence: it is only ever used for the *_weak scores.
# * WEAK COMPLETENESS from references (label refs_proxy): where no link carries n_networks or n_refs, the distinct references
#   listed on a link (generic database labels dropped) are taken as the link's incidence samples and fed to the same Chao
#   estimator. Required: >= 20% of the links list a reference, at least two distinct references in the stage, and an incidence
#   that is not the same on every link; otherwise the estimator is undefined or saturated by construction (one reference
#   on every link gives f1 = number of links, completeness ~ 0; the same several on every link gives completeness 1), which
#   is dataset provenance, not per-link evidence. Only used for sampling_score_weak.
#
# ---- grafted and scaffold trees ----------------------------------------------------------------------------------------
# The phylo score is computed on the PUBLISHED trees only. A tree listed in grafted.csv (`<tree>_grafted`, `*_scaffold`) is never
# scored: its posterior holds random additions, so its clade frequencies would measure the randomisation, not the evidence. Taxa
# that stand on such a tree, and taxa placed at a node (stem:/crown:/mrca:, drawn as a fan at that node) or without a tip, are
# surrogates: they lower the phylo score exactly like unplaced taxa, so grafting a tree never raises its score. The basis text
# states how many surrogates are grafted tips. The genus-collapsed trees made by export.R (`<tree>_collapsed`, genus taxa placed by
# mrca: turned into one tip each) are a display transformation of the published tree: this script does not see them, the genus taxa
# stay node-placed surrogates here, and the score does not improve through them.
#
# ---- what is new: derived trees and unscored posteriors ----------------------------------------------------------------
# QUALITY.md has no robustness component for a tree that is a stand-in or derived, so this script adds one:
# * `posterior` / `bootstrap` samples (genuine topology samples: BirdTree, PHYLACINE, VertLife, BEAST, BeeTree ML
#   bootstraps, ...) are scored as before. At most MAX_SAMPLES evenly spaced samples are read per posterior (the posterior
#   column says how many were used; every set that has up to 1000 samples uses all of them).
# * posteriors that are only resolutions or re-scalings of ONE published tree (random polytomy resolutions, chronos
#   calibration draws, fossil re-attachment on one tree, the three BEAST analyses of the weevil tree) are NOT scored: their
#   clade frequencies would measure the randomisation, not the evidence. Such a side has no support value, exactly like a
#   single published tree.
# * a tree that is itself a stand-in or derived (UPGMA on distances, a mega-phylogeny rescaled to Myr with one factor, a
#   tree "STAND-IN built here", an extant-only or MCC-only tree, a secondary-calibrated / secondary-dated tree (dates
#   transferred from another study, e.g. congruification; GTDB-based bacterial trees); regex STANDIN_RE on trees.csv source + choice) gets
#   `row_tree_penalty` / `col_tree_penalty`: the share of the side's taxa that sit on such a tree and are not already
#   counted as surrogates. The penalty is added to the surrogate share in phylo_score (capped at 1) and its support, if
#   any, is not scored. Family-level synthesis trees (Rainford / Open Tree of Life family trees carrying species, genera
#   or higher taxa on family stems) are charged through the placement rule: those taxa are stem:/crown:/mrca: placed, hence
#   surrogates, and unplaced taxa are surrogates too. Single published trees at the taxon's own rank carry no penalty (as
#   in viz/quality.R: the old score was never computed for them).
# * the elefant_* stages carry trees of undocumented construction without a posterior, so their phylo_score is NA here
#   (viz/quality.R scored them "approximately" against BirdTree/PHYLACINE, which is outside the store).
suppressMessages({ library(ape); library(data.table) })
Sys.setlocale("LC_COLLATE", "C") -> .
stopifnot(dir.exists("store/staged"), dir.exists("site/build"))
STAGED <- "store/staged"
OUT <- "site/build/quality.csv"
MAX_SAMPLES <- 1000L
MIN_COVERAGE <- 0.2                 # share of links that must carry an incidence for link completeness to be computed
HASH_SEED <- 20261218L
GENERIC_REFS <- c("globi", "fishbase", "sealifebase")   # database labels, not references (pacific_fish rule)
STANDIN_RE <- "UPGMA|STAND-IN|Not an authors' dated tree|(?i:re-?scaled to Myr|scaled to Myr|made ultrametric|re-?dated|dated with ape::chronos)|extant[- ]only|MCC[- ]only|(?i:secondary calibration|secondary-dated|congruif|scaffold|taxon tree|taxonomy scaffold|not a phylogeny)"
UNSCORED_POST_RE <- paste("random resolution", "resolution uncertainty only", "differ only", "calibration uncertainty only",
                          "calibration-draw", "re-draw the fossil", "re-resolve its polytomies", "^single published",
                          "^single tree", "^3 samples = the three published", sep = "|")
t0 <- Sys.time()
say <- function(...) cat(format(round(as.numeric(difftime(Sys.time(), t0, units = "secs"))), width = 5), "|", ..., "\n")

rd <- function(f) fread(f, colClasses = "character", na.strings = "", encoding = "UTF-8", data.table = FALSE)
mean_av <- function(...) { v <- rowMeans(cbind(...), na.rm = TRUE); v[is.nan(v)] <- NA; v }
single <- function(deg) if (length(deg)) mean(deg == 1) else NA_real_
chao <- function(inc) {
  inc <- pmax(1, inc); L <- length(inc); f1 <- sum(inc == 1); f2 <- sum(inc == 2)
  L / (L + if (f2 > 0) f1^2 / (2 * f2) else f1 * (f1 - 1) / 2)
}
rho <- function(deg, eff) if (length(deg) < 3) NA_real_ else suppressWarnings(cor(deg, eff, method = "spearman"))

## ---------------------------------------------------------------- posterior clade frequencies
# Rooted-clade identity by hashing: each tip gets two random 31-bit integers; a node's key is the sum over its tips
# (exact in doubles). Same result as ape::prop.clades(rooted = TRUE) but O(edges) per tree, so the 10k-tip trees are feasible.
node_sums <- function(tr, h1, h2, ref_tips) {
  n <- length(tr$tip.label); N <- n + tr$Nnode
  m <- match(tr$tip.label, ref_tips); stopifnot(!anyNA(m))
  tr <- reorder(tr, "postorder")
  s1 <- numeric(N); s2 <- numeric(N); s1[seq_len(n)] <- h1[m]; s2[seq_len(n)] <- h2[m]
  p <- tr$edge[, 1]; ch <- tr$edge[, 2]
  for (i in seq_along(p)) { s1[p[i]] <- s1[p[i]] + s1[ch[i]]; s2[p[i]] <- s2[p[i]] + s2[ch[i]] }
  list(s1 = s1[(n + 1):N], s2 = s2[(n + 1):N])
}
# Sum over the reference's internal nodes (root excluded) of the fraction of samples containing the clade.
# `drop` = tips of surrogate taxa (placed by constraint, stand-ins): scored trees are pruned to the other tips, as in
# viz/quality.R, where fossil and grafted tips were not part of the posterior.
tree_support <- function(ref, postfile, n_samples, drop = character()) {
  drop <- intersect(drop, ref$tip.label)
  if (length(drop)) { keep <- setdiff(ref$tip.label, drop); if (length(keep) < 3) return(list(sum = 0, nodes = 0L, used = 0L, dropped = length(drop)))
                      ref <- keep.tip(ref, keep) }
  n <- Ntip(ref); nn <- ref$Nnode - 1L
  if (nn < 1) return(list(sum = 0, nodes = 0L, used = 0L, dropped = length(drop)))
  set.seed(HASH_SEED + n); h1 <- sample.int(2147483646L, n); h2 <- sample.int(2147483646L, n)
  rs <- node_sums(ref, h1, h2, ref$tip.label); r1 <- rs$s1[-1]; r2 <- rs$s2[-1]
  take <- if (n_samples > MAX_SAMPLES) unique(round(seq(1, n_samples, length.out = MAX_SAMPLES))) else seq_len(n_samples)
  hits <- numeric(nn); used <- 0L; pos <- 0L
  con <- gzfile(postfile, "rt"); on.exit(close(con))
  repeat {
    l <- readLines(con, n = 25); if (!length(l)) break
    l <- l[nzchar(l)]; idx <- pos + seq_along(l); pos <- pos + length(l)
    l <- l[idx %in% take]; if (!length(l)) next
    tt <- read.tree(text = l); if (inherits(tt, "phylo")) tt <- list(tt)
    for (t in tt) {
      if (!setequal(t$tip.label, ref$tip.label)) t <- keep.tip(t, ref$tip.label)  # also drops the surrogate tips
      s <- node_sums(t, h1, h2, ref$tip.label)
      k <- match(r1, s$s1); hits <- hits + (!is.na(k) & s$s2[k] == r2); used <- used + 1L
    }
  }
  stopifnot(used > 0)
  list(sum = sum(hits) / used, nodes = nn, used = used, dropped = length(drop))
}

# Weak support: frequency of the reference's clades among `alts` (published alternative trees of the same tips). `selfs` = samples
# of a published-analyses posterior that may contain the reference itself: the first one with the reference's topology is dropped.
alt_tree_support <- function(ref, alts, selfs = list(), drop = character()) {
  drop <- intersect(drop, ref$tip.label)
  if (length(drop)) { keep <- setdiff(ref$tip.label, drop); if (length(keep) < 3) return(NULL); ref <- keep.tip(ref, keep) }
  n <- Ntip(ref); nn <- ref$Nnode - 1L; if (nn < 1) return(NULL)
  set.seed(HASH_SEED + n); h1 <- sample.int(2147483646L, n); h2 <- sample.int(2147483646L, n)
  rs <- node_sums(ref, h1, h2, ref$tip.label); r1 <- rs$s1[-1]; r2 <- rs$s2[-1]
  hit_of <- function(t) {
    if (!setequal(t$tip.label, ref$tip.label)) t <- keep.tip(t, ref$tip.label)
    s <- node_sums(t, h1, h2, ref$tip.label); k <- match(r1, s$s1); as.numeric(!is.na(k) & s$s2[k] == r2)
  }
  H <- lapply(c(alts, selfs), hit_of)
  if (length(selfs)) { same <- which(vapply(H[length(alts) + seq_along(selfs)], function(h) all(h == 1), NA))
                       if (length(same)) H[[length(alts) + same[1]]] <- NULL }
  if (!length(H)) return(NULL)
  list(sum = sum(Reduce(`+`, H)) / length(H), nodes = nn, n_alt = length(H))
}

## ---------------------------------------------------------------- README counts (surrogates stated in the READMEs)
num_last <- function(pat, txt) {   # last number inside the first match of `pat` (NA when absent)
  m <- regmatches(txt, regexpr(pat, txt, perl = TRUE)); if (!length(m)) return(NA_real_)
  as.numeric(regmatches(m, regexpr("\\d+(?=\\D*$)", m, perl = TRUE)))
}
listed <- function(pat, lines) {   # names listed after a README label, up to the final period
  l <- grep(pat, lines, value = TRUE, fixed = TRUE); if (!length(l)) return(character())
  trimws(strsplit(sub("\\.$", "", strsplit(l[1], pat, fixed = TRUE)[[1]][2]), "[,;]")[[1]])
}
readme_counts <- function(id, rows, cols) {
  f <- file.path(STAGED, id, "README.md"); if (!file.exists(f)) return(list(a = 0, b = 0, poly = NA_real_))
  lines <- readLines(f, warn = FALSE, encoding = "UTF-8"); txt <- gsub("\\s+", " ", paste(lines, collapse = " "))
  merged <- c(listed("(merged):", lines), sub(".*-> *", "", listed("(newer split -> tree name):", lines)))
  a <- length(intersect(rows, merged))
  a <- a + sum(0, num_last("(?i)\\d+ genera are non-monophyletic", txt),
               num_last("(?i)non-monophyletic groups[^;]*?rows: \\d+", txt), na.rm = TRUE)
  lst <- regmatches(txt, regexpr("(?i)non-monophyletic among the retained families[^:]*: [^.]*\\.", txt, perl = TRUE))
  lst <- if (length(lst) && !grepl(": *\\d", lst)) length(strsplit(sub("^[^:]*: *", "", sub("\\.$", "", lst)), ",")[[1]]) else NA_real_
  b <- sum(0, lst, num_last("(?i)non-monophyletic among the retained families: \\d+", txt),
           num_last("(?i)non-monophyletic among (?:those retained|them): \\d+", txt),
           num_last("(?i)\\d+ families non-monophyletic in GBOTB", txt),
           num_last("(?i)non-monophyletic groups.*?cols: \\d+", txt), na.rm = TRUE)
  pm <- unlist(regmatches(txt, gregexpr("[Pp]olytomies resolved: \\d+", txt)))
  list(a = a, b = b, poly = if (length(pm)) sum(as.numeric(sub(".*: ", "", pm))) else NA_real_)
}

## ---------------------------------------------------------------- one stage
na_row <- function(id, kind) data.frame(
  dataset = id, kind = kind, row_tree_support = NA_real_, col_tree_support = NA_real_, support_basis = NA_character_,
  row_surrogate_share = NA_real_, col_surrogate_share = NA_real_, row_tree_penalty = NA_real_, col_tree_penalty = NA_real_,
  polytomies_resolved = NA_real_, link_completeness = NA_real_, completeness_basis = NA_character_, n_sources = NA_real_,
  row_singleton_share = NA_real_, col_singleton_share = NA_real_, effort_degree_rho = NA_real_,
  phylo_score = NA_real_, sampling_score = NA_real_, notes = NA_character_, basis = NA_character_,
  row_alt_support = NA_real_, col_alt_support = NA_real_, proxy_completeness = NA_real_, weak_basis = NA_character_,
  phylo_reason = NA_character_, phylo_side_a = NA_real_, phylo_side_b = NA_real_, phylo_lo = NA_real_, phylo_hi = NA_real_,
  phylo_score_weak = NA_real_, phylo_rule = "min_of_sides", stringsAsFactors = FALSE)

score_stage <- function(id) {
  d <- file.path(STAGED, id); ds <- rd(file.path(d, "dataset.csv")); kind <- ds$kind
  tx <- rd(file.path(d, "taxa.csv")); trs <- rd(file.path(d, "trees.csv"))
  gf <- file.path(d, "grafted.csv"); gr <- if (file.exists(gf)) rd(gf) else NULL
  res <- na_row(id, kind); notes <- character()
  is_tr <- kind == "tree_resource"
  lk <- if (is_tr) NULL else rd(file.path(d, "links.csv"))
  if (is_tr) { rows <- tx$taxon; cols <- character() } else { rows <- unique(lk$a); cols <- unique(lk$b) }
  stopifnot(c(rows, cols) %in% tx$taxon, !anyDuplicated(tx$taxon))
  web <- !is_tr && all(tx$side == "web")

  ## ---- surrogates: taxon-level flags
  nm <- names(tx)
  flag <- is.na(tx$placement) | tx$placement != "tip"
  if ("match" %in% nm) flag <- flag | (!is.na(tx$match) & !tx$match %in% c("exact", "synonym", "spelling"))
  if ("stand_in" %in% nm) flag <- flag | tx$stand_in %in% "TRUE"
  if ("source_placement" %in% nm) flag <- flag | grepl("^avotrex", tx$source_placement)
  if ("placement_source" %in% nm) flag <- flag | grepl("^avotrex", tx$placement_source, ignore.case = TRUE)   # AVOTREX species grafted by the builder (placement_source "avotrex 1.3.0 code ...")
  ## grafted / scaffold tips: a taxon on a grafted or scaffold tree and with no tip on a published tree is a surrogate
  grafted_tip <- rep(FALSE, nrow(tx)); derived <- character()
  if (!is.null(gr)) {
    derived <- unique(gr$tree_id)
    grafted_tip <- (tx$taxon %in% gr$taxon | (if ("graft_tree_id" %in% nm) !is.na(tx$graft_tree_id) else FALSE)) & (is.na(tx$tree_id) | is.na(tx$tip))
    flag <- flag | grafted_tip
  }
  ## trees: class per tree
  has_post <- !is.na(trs$posterior)
  pstxt <- ifelse(is.na(trs$posterior_source), "", trs$posterior_source)
  unscored <- has_post & grepl(UNSCORED_POST_RE, pstxt, ignore.case = TRUE)
  standin <- grepl(STANDIN_RE, paste(trs$source, trs$choice), perl = TRUE)
  boot <- has_post & grepl("bootstrap", pstxt, ignore.case = TRUE)
  tclass <- ifelse(standin, "standin", ifelse(!has_post, "single", ifelse(unscored, "derived", ifelse(boot, "bootstrap", "posterior"))))
  tclass[trs$tree_id %in% derived] <- "graft"            # grafted / scaffold trees: never scored, never read by a side
  names(tclass) <- trs$tree_id
  ## ---- support per tree that is scored
  sup <- list()
  for (i in which(tclass %in% c("posterior", "bootstrap"))) {
    ref <- read.tree(file.path(d, trs$file[i])); stopifnot(!is.null(ref$tip.label))
    drop <- tx$tip[flag & !is.na(tx$tip) & tx$tree_id %in% trs$tree_id[i]]
    sup[[trs$tree_id[i]]] <- tree_support(ref, file.path(d, trs$posterior[i]), as.integer(trs$n_samples[i]), drop)
  }
  pool <- function(ids, from = sup) {
    ids <- intersect(ids, names(from)); nodes <- sum(vapply(from[ids], `[[`, 1L, "nodes"))
    if (nodes == 0) NA_real_ else sum(vapply(from[ids], `[[`, 0, "sum")) / nodes
  }
  ## ---- weak support: published alternative trees of the same tips (see header); only for trees without posterior support
  altsup <- list(); weak_txt <- character()
  pubs <- which(tclass %in% c("single", "derived", "posterior", "bootstrap"))
  three <- has_post & grepl("^3 samples = the three published", pstxt, ignore.case = TRUE)
  trcache <- list()
  get_tr <- function(i) { k <- trs$tree_id[i]; if (is.null(trcache[[k]])) trcache[[k]] <<- read.tree(file.path(d, trs$file[i])); trcache[[k]] }
  for (i in which((tclass == "single" | three) & tclass != "standin" & tclass != "graft")) {
    ref <- get_tr(i); alts <- list()
    for (j in setdiff(pubs, i)) {
      if (!is.na(trs$n_tips[i]) && !is.na(trs$n_tips[j]) && trs$n_tips[i] != trs$n_tips[j]) next
      tj <- get_tr(j); if (setequal(tj$tip.label, ref$tip.label)) alts[[length(alts) + 1L]] <- tj
    }
    selfs <- if (three[i] && as.integer(trs$n_samples[i]) <= 10L) {
      s <- read.tree(gzfile(file.path(d, trs$posterior[i]))); if (inherits(s, "phylo")) s <- list(s)
      Filter(function(t) setequal(t$tip.label, ref$tip.label), unclass(s)) } else list()
    drop <- tx$tip[flag & !is.na(tx$tip) & tx$tree_id %in% trs$tree_id[i]]
    r <- alt_tree_support(ref, alts, selfs, drop)
    if (!is.null(r)) altsup[[trs$tree_id[i]]] <- r
  }
  side_info <- function(keys, label) {
    t <- tx[match(keys, tx$taxon), ]; n <- nrow(t); tid <- t$tree_id
    on_standin <- !is.na(tid) & tclass[tid] %in% "standin"
    list(n = n, tree_ids = intersect(unique(na.omit(tid)), trs$tree_id), flag = sum(flag[match(keys, tx$taxon)]),
         pen = sum(on_standin & !flag[match(keys, tx$taxon)]), label = label,
         node = sum(flag[match(keys, tx$taxon)] & grepl("^(stem|crown|mrca):", t$placement)),
         unplaced = sum(flag[match(keys, tx$taxon)] & (is.na(t$placement) | t$placement == "unplaced")), label = label,
         grafted = sum(grafted_tip[match(keys, tx$taxon)]))
  }
  sides <- if (web) list(row = side_info(rows, "web consumers"), col = side_info(cols, "web resources"))
           else if (is_tr) list(row = side_info(rows, "taxa"))
           else list(row = side_info(rows, "side a"), col = side_info(cols, "side b"))
  rc <- if (is_tr || web) list(a = 0, b = 0, poly = readme_counts(id, character(), character())$poly) else readme_counts(id, rows, cols)
  drp <- function(x) if (x$dropped) sprintf("; %d surrogate tips pruned first", x$dropped) else ""
  basis_s <- character(); rsn <- list(); ntree <- list(); surr_s <- list()
  for (s in names(sides)) {
    si <- sides[[s]]
    ids <- if (web) unique(unlist(lapply(sides, `[[`, "tree_ids"))) else si$tree_ids
    sv <- pool(ids); ntree[[s]] <- length(ids)
    res[[paste0(s, "_tree_support")]] <- sv
    res[[paste0(s, "_alt_support")]] <- if (is.na(sv)) pool(ids, altsup) else NA_real_
    if (!is.na(res[[paste0(s, "_alt_support")]]))
      weak_txt <- c(weak_txt, sprintf("%s support from %s: clade frequency among alternative published tree(s) of the same tips (weak, not a posterior)",
                                      si$label, paste(sprintf("%s (%d alternatives)", intersect(ids, names(altsup)), vapply(altsup[intersect(ids, names(altsup))], `[[`, 1L, "n_alt")), collapse = ", ")))
    if (is.na(sv)) rsn[[s]] <- if (!length(ids)) "no tree for the linked taxa: no support value"
      else paste(unique(vapply(ids, function(tid) switch(tclass[[tid]],
        single = "single published tree: no support value",
        derived = if (three[match(tid, trs$tree_id)]) "only three published analyses of the tree, no posterior: no support value"
                  else "samples only re-resolve or re-scale one tree: no support value",
        standin = "stand-in tree: no support value", graft = "grafted tree is not scored: no support value",
        "posterior has no scorable clades (all taxa are stand-ins): no support value"), "")), collapse = "; ")
    extra <- if (s == "row") rc$a else rc$b
    res[[paste0(s, "_surrogate_share")]] <- min(1, (si$flag + extra) / si$n)
    res[[paste0(s, "_tree_penalty")]] <- min(1, si$pen / si$n)
    surr_s[[s]] <- min(1, res[[paste0(s, "_surrogate_share")]] + res[[paste0(s, "_tree_penalty")]])
    desc <- vapply(ids, function(tid) {
      k <- tclass[[tid]]; i <- match(tid, trs$tree_id)
      switch(k,
        posterior = sprintf("%s: %d posterior samples scored (%d internal nodes%s)", tid, sup[[tid]]$used, sup[[tid]]$nodes, drp(sup[[tid]])),
        bootstrap = sprintf("%s: %d bootstrap samples scored (%d internal nodes%s)", tid, sup[[tid]]$used, sup[[tid]]$nodes, drp(sup[[tid]])),
        derived = sprintf("%s: samples are %s of one tree, not scored", tid,
                          if (grepl("calibration", pstxt[i])) "calibration draws" else if (grepl("fossil", pstxt[i])) "fossil re-attachments"
                          else if (grepl("three published", pstxt[i])) "the three published analyses" else "random resolutions"),
        standin = sprintf("%s: STAND-IN tree (UPGMA / rescaled / built here), not scored, penalised", tid),
        single = sprintf("%s: single published tree, no posterior", tid))
    }, "")
    bs <- sprintf("%s (%d taxa): %s%s", si$label, si$n, if (length(ids)) paste(desc, collapse = "; ") else "no tree",
                  paste0(if (si$flag) sprintf("; %d surrogates (%d node-placed, %d unplaced%s)", si$flag, si$node, si$unplaced,
                                              if (si$flag > si$node + si$unplaced) sprintf(", %d other: stand-in, name-matched or grafted tips", si$flag - si$node - si$unplaced) else "") else "",
                         if (si$grafted) sprintf("; %d grafted or scaffold tips counted as surrogates", si$grafted) else ""))
    if (!web || s == "row") basis_s <- c(basis_s, bs)
  }
  res$polytomies_resolved <- rc$poly
  ## ---- phylo score per side (rule min_of_sides, see header): side = mean(support, 1 - surrogate); NA support -> range 0..1
  side_names <- if (web || is_tr) c(row = if (web) "web" else "taxa") else c(row = "side a", col = "side b")
  side_val <- function(s) {
    lab <- side_names[[s]]; sr <- if (web) mean(unlist(surr_s)) else surr_s[[s]]
    sup <- res[[paste0(s, "_tree_support")]]; alt <- res[[paste0(s, "_alt_support")]]
    if (!ntree[[s]]) return(list(why = sprintf("%s: no tree for the linked taxa, phylo score withheld", lab)))
    if (sr >= .999) return(list(why = sprintf("%s: every linked taxon is a surrogate (share >= .999), phylo score withheld", lab)))
    if (!is.na(sup)) { v <- (sup + 1 - sr) / 2; return(list(lo = v, hi = v, wk = v, pt = v, why = NA_character_)) }
    r <- if (grepl("^elefant_", id)) "tree of undocumented construction, no posterior: no support value" else paste(unique(rsn[[s]]), collapse = "; ")
    list(lo = (1 - sr) / 2, hi = (2 - sr) / 2, wk = if (is.na(alt)) NA_real_ else (alt + 1 - sr) / 2, pt = NA_real_,
         why = sprintf("%s: %s, phylo is a range (support 0..1)", lab, r))
  }
  sv_l <- lapply(setNames(names(side_names), names(side_names)), side_val)
  g <- function(f) vapply(sv_l, function(x) if (is.null(x[[f]])) NA_real_ else x[[f]], 0)
  res$phylo_side_a <- unname(g("pt")["row"]); res$phylo_side_b <- if (length(sv_l) > 1) unname(g("pt")["col"]) else NA_real_
  withheld <- any(vapply(sv_l, function(x) is.null(x$lo), TRUE))
  res$phylo_lo <- if (withheld) NA_real_ else min(g("lo")); res$phylo_hi <- if (withheld) NA_real_ else min(g("hi"))
  res$phylo_score <- if (!withheld && res$phylo_lo == res$phylo_hi) res$phylo_lo else NA_real_
  res$phylo_score_weak <- if (withheld || anyNA(g("wk"))) NA_real_ else min(g("wk"))
  res$phylo_reason <- { w <- unlist(lapply(sv_l, `[[`, "why")); if (length(w[!is.na(w)])) paste(w[!is.na(w)], collapse = " | ") else NA_character_ }
  res$support_basis <- sprintf("%s. Support = mean posterior frequency of the reference tree's rooted clades (root excluded). Surrogates = tip-less (unplaced) or node-placed taxa, grafted or scaffold tips, non-exact name matches, AVOTREX grafts, README-stated merges and non-monophyletic groups (a %d, b %d).%s%s",
                               paste(basis_s, collapse = " | "), rc$a, rc$b,
                               if (length(derived)) sprintf(" Grafted and scaffold trees (%s) are not scored: the score uses the published trees only.", paste(derived, collapse = ", ")) else "",
                               if (web) " Food web: one value pooled over the web's scored trees, row and col carry it." else "")

  ## ---- sampling
  if (!is_tr) {
    lk$layer[is.na(lk$layer)] <- ""; lk$site[is.na(lk$site)] <- ""
    pairs <- unique(lk[c("a", "b")])
    deg_r <- table(pairs$a); deg_c <- table(pairs$b)
    res$row_singleton_share <- single(as.vector(deg_r)); res$col_singleton_share <- single(as.vector(deg_c))
    rf <- rd(file.path(d, "refs.csv"))
    generic_ids <- rf$ref_id[tolower(trimws(rf$citation)) %in% GENERIC_REFS]
    lk$key <- paste(lk$a, lk$b, lk$layer, lk$site, sep = "\r")
    refl <- strsplit(ifelse(is.na(lk$refs), "", lk$refs), ";", fixed = TRUE)
    refl <- lapply(refl, function(v) { v <- trimws(v); v[nzchar(v)] })
    rl <- lengths(refl)
    all_refs <- data.table(lkey = rep(lk$key, rl), a = rep(lk$a, rl), ref = unlist(refl))
    nw <- if ("n_networks" %in% names(lk)) suppressWarnings(as.numeric(lk$n_networks)) else rep(NA_real_, nrow(lk))
    nr <- suppressWarnings(as.numeric(lk$n_refs))
    ngen <- vapply(refl, function(v) sum(v %in% generic_ids), 1L)
    nuniq <- vapply(refl, function(v) length(unique(v[!v %in% generic_ids])), 1L)
    # Incidence of a link row, in order of authority: networks; the recorded independent-reference count n_refs (database
    # labels listed among the refs taken off, at least 1); else the number of distinct listed refs, but only if the listed refs
    # differ between links (a ref list identical on every link is dataset provenance, not per-link evidence).
    pat <- vapply(refl, paste, "", collapse = ";")
    informative <- uniqueN(pat[is.na(nr) & is.na(nw) & rl > 0]) > 1
    inc_row <- fifelse(!is.na(nw), nw,
               fifelse(!is.na(nr), pmax(1, nr - ngen),
               fifelse(rl > 0 & informative, pmax(1, as.numeric(nuniq)), NA_real_)))
    kdt <- data.table(lkey = lk$key, inc = inc_row)[, .(inc = if (all(is.na(inc))) NA_real_ else max(inc, na.rm = TRUE)), by = lkey]
    coverage <- mean(!is.na(kdt$inc))
    basis_c <- character()
    if (coverage >= MIN_COVERAGE) {
      res$link_completeness <- chao(kdt$inc[!is.na(kdt$inc)])
      src <- if (any(!is.na(nw))) "networks (n_networks)" else "independent references (n_refs, else distinct listed refs when they differ between links; generic database labels such as Globi/FishBase dropped)"
      basis_c <- sprintf("incidence per link (a, b, layer, site) = %s; %.0f%% of %d links carry one (completeness over those)", src, 100 * coverage, nrow(kdt))
      res$n_sources <- if (nrow(all_refs)) uniqueN(all_refs[!ref %in% generic_ids]$ref) else NA_real_  # distinct listed refs (studies, not networks)
    } else {
      basis_c <- sprintf("no per-link source counts (only %.0f%% of %d links carry n_networks, n_refs or link-specific refs): link completeness not computable", 100 * coverage, nrow(kdt))
      ## weak completeness: distinct listed references as incidence samples (see header); same Chao estimator
      pinc <- data.table(lkey = lk$key, inc = fifelse(rl > 0, pmax(1, as.numeric(nuniq)), NA_real_))[, .(inc = if (all(is.na(inc))) NA_real_ else max(inc, na.rm = TRUE)), by = lkey]
      pcov <- mean(!is.na(pinc$inc)); pv <- pinc$inc[!is.na(pinc$inc)]
      nref <- uniqueN(all_refs[!ref %in% generic_ids]$ref)
      if (pcov >= MIN_COVERAGE && nref >= 2 && length(unique(pv)) > 1) {
        res$proxy_completeness <- chao(pv)
        weak_txt <- c(weak_txt, sprintf("link completeness from listed references as incidence (%.0f%% of %d links list one, %d distinct references; weak)", 100 * pcov, nrow(pinc), nref))
      } else if (pcov >= MIN_COVERAGE)
        weak_txt <- c(weak_txt, sprintf("references proxy for link completeness not computable (%d distinct reference(s), incidence %s)", nref, if (length(unique(pv)) > 1) "varies" else "the same on every link: provenance, not per-link evidence"))
    }
    if (nrow(all_refs)) {
      eff <- all_refs[, .(e = uniqueN(ref)), by = a]
      res$effort_degree_rho <- rho(as.vector(deg_r[eff$a]), eff$e)
      basis_c <- paste0(basis_c, "; rho = Spearman(row degree, distinct references of the row taxon) over ", nrow(eff), " row taxa")
    }
    res$completeness_basis <- basis_c
  } else res$completeness_basis <- "tree_resource: no links, no sampling score"

  ## ---- notes (what the penalty and the withheld scores mean for this stage)
  if (any(tclass == "standin")) notes <- c(notes, sprintf("tree(s) %s are stand-ins (UPGMA / rescaled / built here): their support is not scored and their taxa add the tree penalty.", paste(names(tclass)[tclass == "standin"], collapse = ", ")))
  if (any(tclass == "derived")) notes <- c(notes, sprintf("tree(s) %s have samples that only randomise one published tree: not scored.", paste(names(tclass)[tclass == "derived"], collapse = ", ")))
  if (!is.na(res$n_sources) && res$n_sources <= 3 && !is.na(res$link_completeness))
    notes <- c(notes, sprintf("only %d listed reference(s) behind the links: link completeness is close to saturated or to zero by construction, read it with care.", res$n_sources))
  if (grepl("^elefant_", id)) notes <- c(notes, "ELEFANT input trees of undocumented construction and no posterior in the store: phylo not scored.")
  res$notes <- paste(notes, collapse = " ")
  res$weak_basis <- if (length(weak_txt)) paste(weak_txt, collapse = " | ") else NA_character_
  res
}

## ---------------------------------------------------------------- all stages
ids <- sort(list.files(STAGED)); stopifnot(length(ids) > 0)
if (length(commandArgs(TRUE))) { ids <- intersect(ids, commandArgs(TRUE)); OUT <- "/tmp/quality_subset.csv" }  # subset run: never overwrites quality.csv
Q <- vector("list", length(ids))
for (i in seq_along(ids)) { Q[[i]] <- score_stage(ids[i]); say(sprintf("%3d/%d", i, length(ids)), ids[i]) }
q <- do.call(rbind, Q)

# Scores: phylo_score, phylo_lo/hi, the weak score and the side values are computed per stage (score_stage, rule min_of_sides).
q$sampling_score <- with(q, mean_av(link_completeness, 1 - mean_av(row_singleton_share, col_singleton_share),
                                    1 - pmax(0, effort_degree_rho)))
no_phy <- is.na(q$phylo_score); no_smp <- is.na(q$link_completeness)
q$sampling_score[no_smp] <- NA
smp_rest <- with(q, cbind(1 - mean_av(row_singleton_share, col_singleton_share), 1 - pmax(0, effort_degree_rho)))
wsmp <- q$proxy_completeness
q$sampling_lo <- ifelse(no_smp, mean_av(0, smp_rest), q$sampling_score); q$sampling_hi <- ifelse(no_smp, mean_av(1, smp_rest), q$sampling_score)
q$sampling_lo[q$kind == "tree_resource"] <- NA; q$sampling_hi[q$kind == "tree_resource"] <- NA
q$phylo_support_kind <- ifelse(!no_phy, "posterior", ifelse(!is.na(q$phylo_score_weak), "alternative_trees", "none"))
q$completeness_kind <- ifelse(!no_smp, "incidence", ifelse(!is.na(wsmp), "refs_proxy", "none"))
q$phylo_score_weak <- ifelse(!no_phy, q$phylo_score, q$phylo_score_weak)
q$sampling_score_weak <- ifelse(!no_smp, q$sampling_score, ifelse(!is.na(wsmp) & q$kind != "tree_resource", mean_av(wsmp, smp_rest), NA))
q$withheld_reason <- vapply(seq_len(nrow(q)), function(i) {
  r <- c(q$phylo_reason[i],
         if (q$kind[i] == "tree_resource") "no links (tree resource)" else if (no_smp[i]) "links carry no counts")
  r <- r[!is.na(r)]
  if (length(r)) paste(r, collapse = " | ") else NA_character_ }, "")
q$basis <- paste0(ifelse(no_phy, "phylo: not scored as a point (a side lacks a tree, support or non-surrogate taxa; see withheld_reason). ", "phylo: scored (min of sides). "),
                  ifelse(q$kind == "tree_resource", "sampling: n/a (tree resource). ", ifelse(no_smp, "sampling: not scored (no per-link source counts). ", "sampling: scored. ")),
                  q$support_basis, " ", q$completeness_basis, ".")
q$notes <- trimws(paste(ifelse(is.na(q$notes), "", q$notes),
                        ifelse(no_phy, "phylo: no point score (a side has no tree, no scorable posterior or bootstrap, or only surrogate taxa); see phylo_lo/phylo_hi.", ""),
                        ifelse(no_smp & q$kind != "tree_resource", "sampling: no per-link source counts, not scorable.", "")))
nc <- c("row_tree_support", "col_tree_support", "row_surrogate_share", "col_surrogate_share", "row_tree_penalty",
        "col_tree_penalty", "link_completeness", "row_singleton_share", "col_singleton_share", "phylo_score", "sampling_score",
        "phylo_lo", "phylo_hi", "sampling_lo", "sampling_hi", "phylo_score_weak", "sampling_score_weak", "row_alt_support", "col_alt_support",
        "phylo_side_a", "phylo_side_b")
stopifnot(nrow(q) == length(ids), !anyDuplicated(q$dataset), all(is.na(unlist(q[nc])) | (unlist(q[nc]) >= 0 & unlist(q[nc]) <= 1)))
for (n in c(nc, "effort_degree_rho")) q[[n]] <- round(q[[n]], 4)
stopifnot(all(is.na(q$phylo_lo) | (q$phylo_lo <= q$phylo_hi + 1e-9)), all(is.na(q$sampling_lo) | (q$sampling_lo <= q$sampling_hi + 1e-9)),
          all(is.na(q$phylo_score) | q$phylo_lo == q$phylo_score), all(is.na(q$sampling_score) | q$sampling_hi == q$sampling_score))
# the original columns come first and are unchanged; the new columns are appended
new_cols <- c("phylo_lo", "phylo_hi", "sampling_lo", "sampling_hi", "phylo_support_kind", "completeness_kind", "withheld_reason",
              "phylo_score_weak", "sampling_score_weak", "row_alt_support", "col_alt_support", "weak_basis",
              "phylo_side_a", "phylo_side_b", "phylo_rule")
q <- q[c(setdiff(names(q), c(new_cols, "proxy_completeness", "phylo_reason")), new_cols)]
write.csv(q, OUT, row.names = FALSE, na = "NA", fileEncoding = "UTF-8")
say("wrote", OUT, nrow(q), "rows")
