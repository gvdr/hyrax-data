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
# phylo_score             mean of the available terms {mean of row/col support, 1 - mean of row/col (surrogate + penalty)};
#                         NA unless a support value exists (partial scores are withheld, as before).
# sampling_score          mean of the available terms {link completeness, 1 - mean singleton share, 1 - max(0, rho)};
#                         NA unless link completeness exists. tree_resource stages (no links) get phylo_score only.
#
# ---- grafted and scaffold trees ----------------------------------------------------------------------------------------
# The phylo score is computed on the PUBLISHED trees only. A tree listed in grafted.csv (`<tree>_grafted`, `*_scaffold`) is never
# scored: its posterior holds random additions, so its clade frequencies would measure the randomisation, not the evidence. Taxa
# that stand on such a tree, and taxa placed at a node (stem:/crown:/mrca:, drawn as a fan at that node) or without a tip, are
# surrogates: they lower the phylo score exactly like unplaced taxa, so grafting a tree never raises its score. The basis text
# states how many surrogates are grafted tips.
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
#   tree "STAND-IN built here", an extant-only or MCC-only tree; regex STANDIN_RE on trees.csv source + choice) gets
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
STANDIN_RE <- "UPGMA|STAND-IN|Not an authors' dated tree|rescaled to Myr|extant[- ]only|MCC[- ]only"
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
  phylo_score = NA_real_, sampling_score = NA_real_, notes = NA_character_, basis = NA_character_, stringsAsFactors = FALSE)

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
  pool <- function(ids) {
    ids <- intersect(ids, names(sup)); nodes <- sum(vapply(sup[ids], `[[`, 1L, "nodes"))
    if (nodes == 0) NA_real_ else sum(vapply(sup[ids], `[[`, 0, "sum")) / nodes
  }
  side_info <- function(keys, label) {
    t <- tx[match(keys, tx$taxon), ]; n <- nrow(t); tid <- t$tree_id
    on_standin <- !is.na(tid) & tclass[tid] %in% "standin"
    list(n = n, tree_ids = unique(na.omit(tid)), flag = sum(flag[match(keys, tx$taxon)]),
         pen = sum(on_standin & !flag[match(keys, tx$taxon)]), unplaced = sum(is.na(tid)), label = label,
         grafted = sum(grafted_tip[match(keys, tx$taxon)]))
  }
  sides <- if (web) list(row = side_info(rows, "web consumers"), col = side_info(cols, "web resources"))
           else if (is_tr) list(row = side_info(rows, "taxa"))
           else list(row = side_info(rows, "side a"), col = side_info(cols, "side b"))
  rc <- if (is_tr || web) list(a = 0, b = 0, poly = readme_counts(id, character(), character())$poly) else readme_counts(id, rows, cols)
  drp <- function(x) if (x$dropped) sprintf("; %d surrogate tips pruned first", x$dropped) else ""
  basis_s <- character()
  for (s in names(sides)) {
    si <- sides[[s]]
    ids <- if (web) unique(unlist(lapply(sides, `[[`, "tree_ids"))) else si$tree_ids
    sv <- pool(ids)
    res[[paste0(s, "_tree_support")]] <- sv
    extra <- if (s == "row") rc$a else rc$b
    res[[paste0(s, "_surrogate_share")]] <- min(1, (si$flag + extra) / si$n)
    res[[paste0(s, "_tree_penalty")]] <- min(1, si$pen / si$n)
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
                  paste0(if (si$unplaced) sprintf("; %d unplaced", si$unplaced) else "",
                         if (si$grafted) sprintf("; %d grafted or scaffold tips counted as surrogates", si$grafted) else ""))
    if (!web || s == "row") basis_s <- c(basis_s, bs)
  }
  res$polytomies_resolved <- rc$poly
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
    } else basis_c <- sprintf("no per-link source counts (only %.0f%% of %d links carry n_networks, n_refs or link-specific refs): link completeness not computable", 100 * coverage, nrow(kdt))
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
  if (grepl("^elefant_", id)) notes <- c(notes, "ELEFANT input trees of undocumented construction and no posterior in the store: phylo not scored (viz/quality.R scored them approximately against BirdTree/PHYLACINE posteriors that are outside the store).")
  res$notes <- paste(notes, collapse = " ")
  res
}

## ---------------------------------------------------------------- all stages
ids <- sort(list.files(STAGED)); stopifnot(length(ids) > 0)
if (length(commandArgs(TRUE))) { ids <- intersect(ids, commandArgs(TRUE)); OUT <- "/tmp/quality_subset.csv" }  # subset run: never overwrites quality.csv
Q <- vector("list", length(ids))
for (i in seq_along(ids)) { Q[[i]] <- score_stage(ids[i]); say(sprintf("%3d/%d", i, length(ids)), ids[i]) }
q <- do.call(rbind, Q)

# Scores (formulas of viz/quality.R, surrogate + penalty capped at 1).
q$phylo_score <- with(q, mean_av(mean_av(row_tree_support, col_tree_support),
                                 1 - mean_av(pmin(1, row_surrogate_share + row_tree_penalty),
                                             pmin(1, col_surrogate_share + col_tree_penalty))))
q$sampling_score <- with(q, mean_av(link_completeness, 1 - mean_av(row_singleton_share, col_singleton_share),
                                    1 - pmax(0, effort_degree_rho)))
no_phy <- is.na(q$row_tree_support) & is.na(q$col_tree_support); no_smp <- is.na(q$link_completeness)
q$phylo_score[no_phy] <- NA; q$sampling_score[no_smp] <- NA
q$basis <- paste0(ifelse(no_phy, "phylo: not scored (no scored posterior on any side). ", "phylo: scored. "),
                  ifelse(q$kind == "tree_resource", "sampling: n/a (tree resource). ", ifelse(no_smp, "sampling: not scored (no per-link source counts). ", "sampling: scored. ")),
                  q$support_basis, " ", q$completeness_basis, ".")
q$notes <- trimws(paste(ifelse(is.na(q$notes), "", q$notes),
                        ifelse(no_phy, "phylo: no posterior or bootstrap sample of a published/derived tree, not scorable.", ""),
                        ifelse(no_smp & q$kind != "tree_resource", "sampling: no per-link source counts, not scorable.", "")))
nc <- c("row_tree_support", "col_tree_support", "row_surrogate_share", "col_surrogate_share", "row_tree_penalty",
        "col_tree_penalty", "link_completeness", "row_singleton_share", "col_singleton_share", "phylo_score", "sampling_score")
stopifnot(nrow(q) == length(ids), !anyDuplicated(q$dataset), all(is.na(unlist(q[nc])) | (unlist(q[nc]) >= 0 & unlist(q[nc]) <= 1)))
for (n in c(nc, "effort_degree_rho")) q[[n]] <- round(q[[n]], 4)
write.csv(q, OUT, row.names = FALSE, na = "NA", fileEncoding = "UTF-8")
say("wrote", OUT, nrow(q), "rows")
