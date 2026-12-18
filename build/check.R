# Consistency check over site/data/: recomputes with ape what the site draws and asserts invariants for every set.
# Run from datasets/:  Rscript site/build/check.R
# Writes site/build/check-report.csv (set, check, level, detail), prints a summary, exits 1 on any `fail`.
# Calendar maths mirrors assets/js/newick.js (age = rootAge - depth from root) and assets/js/figure.js
# (shiftToCalendar: a non-ultrametric tree is shifted by the mean of age_ma - age over its dated tip-placed taxa).
# The "oldest layer" rule mirrors assets/js/main.js (oldest age among layers with n_links > 0).
# Grafting checks (section 6 of the per-set loop; contract in site/build/README.md): tree roles and bases, grafted_tips against the
# taxa's graft_tree/graft_tip, no published tip listed as grafted, tree_provenance equal to the taxa's tip_source, validation on every
# grafted or scaffold tree, >= 100 samples on grafted trees, and the zip's extra files and variant folders.

suppressMessages({ library(ape); library(jsonlite) })

DATA <- "site/data"
OUT <- "site/build/check-report.csv"
WARN_PCT <- 0.005; FAIL_PCT <- 0.05       # calendar error, relative to max(age_ma, AGE_FLOOR)
AGE_FLOOR <- 0.1                          # Ma: also the line between extant-like and fossil taxa
STAND_IN_RE <- c("UPGMA", "STAND-IN|built here", "rescaled to Myr|Not an authors' dated tree", "Del Risco",
                 "extant[- ]only|MCC[- ]only", "re-dated|dated with ape::chronos", "read from the drawing|vector PDF", "secondary calibrations")  # export.R STANDIN_REASONS

rows <- list()
add <- function(set, check, level, detail = "") {
  rows[[length(rows) + 1]] <<- data.frame(set = set, check = check, level = level, detail = detail, stringsAsFactors = FALSE)
}
# Collect problems of one check for one set: msgs per level.
verdict <- function(set, check, fails = character(), warns = character()) {
  cap <- function(x) paste(c(head(x, 4), if (length(x) > 4) sprintf("... +%d more", length(x) - 4)), collapse = "; ")
  if (length(fails)) add(set, check, "fail", cap(c(fails, warns)))
  else if (length(warns)) add(set, check, "warn", cap(warns))
  else add(set, check, "pass", "")
}
`%||%` <- function(a, b) if (is.null(a) || is.na(a)) b else a
nz <- function(x) if (is.null(x)) NA else x
num1 <- function(x) { x <- nz(x); if (length(x) == 0) NA_real_ else as.numeric(x) }
rd <- function(f) fromJSON(f, simplifyVector = TRUE, simplifyDataFrame = FALSE, simplifyMatrix = FALSE)
TIP_SOURCES <- c("published", "taxonomic_addition", "pbdb_scaffold", "clade_tree_graft", "node_placed", "unplaced", "collapsed_genus")
GRAFT_METHODS <- c("taxonomic_addition", "pbdb_scaffold", "clade_tree_graft")
MIN_GRAFT_SAMPLES <- 100
zip_text <- function(zip, member) tryCatch(system2("unzip", c("-p", shQuote(zip), shQuote(member)), stdout = TRUE, stderr = FALSE), error = function(e) character())
zip_lines <- function(zip, member) as.integer(system(sprintf("unzip -p %s %s | gzip -dc | wc -l", shQuote(zip), shQuote(member)), intern = TRUE))

RENDER <- if (file.exists("site/build/render-report.csv")) read.csv("site/build/render-report.csv", stringsAsFactors = FALSE) else data.frame(id = character(), expected_min = numeric(), expected_max = numeric(), axis_min = numeric(), axis_max = numeric())
idx <- rd(file.path(DATA, "index.json"))
sets <- idx$sets

for (s in sets) {
  id <- s$id
  cn <- s$counts
  fset <- file.path(DATA, "sets", paste0(id, ".json"))
  fzip <- file.path(DATA, "download", paste0(id, ".zip"))
  d <- if (isTRUE(s$open) && file.exists(fset)) rd(fset) else NULL

  # ---- quality (all sets) ---------------------------------------------------------------------------------------
  q <- s$quality
  if (is.null(q)) add(id, "quality", "fail", "no quality object")
  else {
    f <- character(); w <- character()
    unit <- c("phylo_score", "sampling_score", "row_tree_support", "col_tree_support", "row_surrogate_share",
              "col_surrogate_share", "link_completeness", "row_singleton_share", "col_singleton_share",
              "row_tree_penalty", "col_tree_penalty", "phylo_lo", "phylo_hi", "sampling_lo", "sampling_hi", "phylo_score_weak",
              "sampling_score_weak", "row_alt_support", "col_alt_support")
    for (k in unit) { v <- num1(q[[k]]); if (!is.na(v) && (v < 0 || v > 1)) f <- c(f, sprintf("%s=%s outside [0,1]", k, v)) }
    for (k in c("phylo_score", "sampling_score")) if (is.na(num1(q[[k]]))) w <- c(w, paste(k, "missing (set is unscored)"))
    verdict(id, "quality", f, w)
  }

  # ---- files / structure shared by all sets ---------------------------------------------------------------------
  f <- character()
  if (isTRUE(s$open)) {
    if (!file.exists(fset)) f <- c(f, "open set has no set file")
    if (!file.exists(fzip)) f <- c(f, "open set has no zip")
  } else {
    if (file.exists(fset)) f <- c(f, "metadata-only set has a set file")
    if (file.exists(fzip)) f <- c(f, "metadata-only set has a zip")
    if (!is.null(s$set) || !is.null(s$download)) f <- c(f, "metadata-only set points at a file")
  }
  if (!isTRUE(s$basis %in% c("licence", "facts_no_licence", "restricted")) ||
      !identical(isTRUE(s$open), s$basis != "restricted") ||
      !identical(s$basis, c(open = "licence", unknown = "facts_no_licence", restricted = "restricted")[[s$redistribution]]))
    f <- c(f, paste("basis", paste(s$basis, collapse = ""), "missing or inconsistent with redistribution", s$redistribution, "/ open", s$open))
  if (identical(s$basis, "facts_no_licence") && file.exists(fzip)) {   # no licence may be asserted for a set whose source states none
    lt <- paste(zip_text(fzip, file.path(id, "LICENCE.txt")), collapse = "\n")
    if (!grepl("The source states no licence.", lt, fixed = TRUE) || !grepl("https://github.com/gvdr/hyrax-data/issues", lt, fixed = TRUE))
      f <- c(f, "LICENCE.txt of a no-licence set lacks the no-licence statement or the removal contact")
    if (grepl("CC[ -]BY|CC0|Creative Commons|licensed under", lt, ignore.case = FALSE)) f <- c(f, "LICENCE.txt of a no-licence set asserts a licence")
  }
  vv <- vapply(s$tree_variants, function(v) as.character(v$variant), "")
  if (!identical(as.character(s$default_variant), if ("collapsed" %in% vv) "collapsed" else "published"))
    f <- c(f, paste("default_variant", paste(s$default_variant, collapse = ""), "disagrees with tree_variants"))
  verdict(id, "structure_files", f)

  # layers: n_links per layer and oldest layer (main.js rule) are index-only, so also for metadata-only sets.
  il <- s$layers
  ln <- vapply(il, function(l) num1(l$n_links), 0); la <- vapply(il, function(l) num1(l$age_ma), 0)
  linked <- !is.na(ln) & ln > 0
  oldest <- if (any(linked)) max(la[linked], na.rm = TRUE) else NA_real_
  if (any(linked & is.na(la))) oldest_note <- "a layer with links has no age_ma" else oldest_note <- NULL

  if (is.null(d)) {
    # metadata-only: layers and link counts from the index
    f <- character(); w <- character()
    if (!is.na(num1(cn$links)) && sum(ln, na.rm = TRUE) != cn$links) f <- c(f, sprintf("layer n_links sum %d != counts.links %d", sum(ln, na.rm = TRUE), cn$links))
    if (length(il) != cn$layers) f <- c(f, sprintf("index lists %d layers, counts.layers=%d", length(il), cn$layers))
    tp <- s$tree_provenance; sd <- unlist(cn$by_side)
    if (is.null(tp) || !identical(names(tp), names(sd))) f <- c(f, "tree_provenance sides differ from counts.by_side")
    else for (sdn in names(sd)) if (sum(unlist(tp[[sdn]])) != sd[[sdn]]) f <- c(f, sprintf("tree_provenance side %s sums to %d, counts.by_side has %d", sdn, sum(unlist(tp[[sdn]])), sd[[sdn]]))
    if (!is.logical(s$has_grafted)) f <- c(f, "has_grafted is not a bool")
    verdict(id, "structure_index", f)
    w <- c(if (!is.null(oldest_note)) oldest_note, if (cn$links > 0 && !any(linked)) "links but no layer has n_links")
    verdict(id, "links_oldest_layer", character(), w)
    next
  }

  T <- d$taxa; L <- d$links; tr <- d$trees; lay <- d$layers
  nT <- length(T$taxon); nL <- length(L$a); nTr <- length(tr); nLay <- length(lay)
  ttree <- as.integer(T$tree); ttip <- as.integer(T$tip)
  lnames <- vapply(lay, function(l) as.character(l$layer), "")
  lage <- vapply(lay, function(l) num1(l$age_ma), 0)
  lmax <- vapply(lay, function(l) num1(l$age_max_ma), 0)

  # ---- 1. structure ---------------------------------------------------------------------------------------------
  f <- character()
  lens <- vapply(T[c("taxon", "name", "side", "age_ma", "tree", "tip", "placement", "graft_tree", "graft_tip", "tip_source", "collapsed_tree", "collapsed_tip")], length, 0L)
  if (any(lens != nT)) f <- c(f, "taxa arrays differ in length")
  if (nL) {
    la_ <- as.integer(L$a); lb_ <- as.integer(L$b); ll <- as.integer(L$layer)
    if (any(is.na(la_) | la_ < 0 | la_ >= nT) || any(is.na(lb_) | lb_ < 0 | lb_ >= nT)) f <- c(f, "link taxon index out of range")
    if (any(is.na(ll) | ll < 0 | ll >= length(d$dict$layer))) f <- c(f, "link layer index out of range of dict.layer")
    else if (!all(d$dict$layer %in% lnames)) f <- c(f, "dict.layer names a layer not in layers")
    for (k in c("evidence", "interaction")) {
      v <- as.integer(L[[k]]); if (any(is.na(v) | v < 0 | v >= length(d$dict[[k]]))) f <- c(f, sprintf("link %s index out of range", k))
    }
  }
  has <- ttree >= 0 | ttip >= 0
  if (any(ttree[has] < 0 | ttree[has] >= nTr)) f <- c(f, "taxon tree index out of range")
  else {
    nt <- vapply(tr, function(x) as.integer(x$n_tips), 0L)
    if (any(ttip[has] < 0 | ttip[has] >= nt[ttree[has] + 1])) f <- c(f, "taxon tip index out of range")
    key <- paste(ttree[has], ttip[has])
    if (anyDuplicated(key)) f <- c(f, sprintf("%d taxa share a tip", sum(duplicated(key))))
  }
  if (!is.null(T$layers)) {
    ti <- unlist(T$layers)
    if (length(ti) && any(ti < 0 | ti >= nLay)) f <- c(f, "taxon layer index out of range")
    if (length(T$layers) != nT) f <- c(f, "taxa.layers length != taxa")
  }
  verdict(id, "structure_indices", f)

  f <- character()
  place <- as.character(T$placement)
  tipn <- sum(ttree >= 0 & ttip >= 0); plc <- sum(place != "unplaced")
  want <- c(taxa = nT, links = nL, layers = nLay, trees = nTr - sum(grepl("_collapsed$", vapply(tr, function(x) as.character(x$id), ""))), tip_placed = tipn, placed = plc)
  for (k in names(want)) if (!identical(as.numeric(cn[[k]]), as.numeric(want[[k]]))) f <- c(f, sprintf("counts.%s=%s but set file has %s", k, cn[[k]], want[[k]]))
  if (length(il) != nLay) f <- c(f, sprintf("index has %d layers, set file %d", length(il), nLay))
  # per-layer link counts
  if (nL && length(d$dict$layer) && all(d$dict$layer %in% lnames)) {
    byl <- tabulate(match(d$dict$layer[as.integer(L$layer) + 1], lnames), nLay)
    ixn <- vapply(il, function(l) num1(l$n_links), 0)[match(lnames, vapply(il, function(l) as.character(l$layer), ""))]
    if (!isTRUE(all(byl == ixn))) f <- c(f, "index layers n_links differ from the links of the set file")
  }
  verdict(id, "structure_index", f)

  # ---- trees: parse with ape, compute what the site draws (newick.js parseNewick, figure.js buildModel) -------------
  f <- character(); w <- character()           # calendar (check 2)
  fo <- character(); wo <- character()          # tree parse (structure)
  foss_ultra <- character(); noanchor <- character(); toold <- character()
  age <- suppressWarnings(as.numeric(T$age_ma))
  PT <- vector("list", nTr)                     # per tree: ape depths, tip labels, root age, flag
  for (t in seq_len(nTr)) {
    x <- tr[[t]]; tid <- x$id
    p <- tryCatch(read.tree(text = x$newick), error = function(e) NULL)
    if (is.null(p) || inherits(p, "multiPhylo")) { fo <- c(fo, sprintf("tree %s: newick does not parse", tid)); next }
    if (Ntip(p) != x$n_tips || length(x$tips) != Ntip(p) || !identical(as.character(x$tips), p$tip.label))
      fo <- c(fo, sprintf("tree %s: tips/n_tips differ from the newick", tid))
    if (is.null(p$edge.length)) { wo <- c(wo, sprintf("tree %s: no branch lengths", tid)); p$edge.length <- rep(0, nrow(p$edge)) }
    dep <- node.depth.edgelength(p)             # tips are 1..n in order of appearance, like the site's tip index
    rt <- num1(x$root_age_ma)
    if (is.na(rt)) { wo <- c(wo, sprintf("tree %s: no root_age_ma", tid)); next }
    tipdep <- dep[seq_len(Ntip(p))]
    PT[[t]] <- list(tid = tid, n = Ntip(p), rt = rt, a = rt - dep, tipdep = tipdep, labels = as.character(x$tips), flag = isTRUE(x$ultrametric))
  }
  # figure.js labelAge: age of a tip label through any taxon on a tip of any tree; the last taxon wins
  tp <- which(ttree >= 0 & ttip >= 0 & !is.na(age))
  labelAge <- age[tp]
  names(labelAge) <- vapply(tp, function(i) as.character(tr[[ttree[i] + 1]]$tips[ttip[i] + 1]), "")
  labelAge <- labelAge[!duplicated(names(labelAge), fromLast = TRUE)]
  rootcal <- rep(NA_real_, nTr); mintip <- rep(NA_real_, nTr)
  for (t in seq_len(nTr)) {
    P <- PT[[t]]; if (is.null(P)) next
    tid <- P$tid; n <- P$n; flag <- P$flag
    height <- max(P$tipdep)
    is_ultra <- (max(P$tipdep) - min(P$tipdep)) <= 1e-4 * max(height, 1e-9) + 1e-9
    if (flag != is_ultra) wo <- c(wo, sprintf("tree %s: ultrametric flag %s but tips %s", tid, flag, if (is_ultra) "are equal-aged" else "differ in age"))
    mine <- which(ttree == t - 1 & ttip >= 0 & ttip < n)
    dated <- mine[!is.na(age[mine])]
    # anchors: own dated tip taxa; else (non-ultrametric only) tips whose label a taxon of another tree carries
    pj <- ttip[dated]; pa <- age[dated]; pl <- as.character(T$taxon[dated])
    via <- "taxa"
    if (!flag && !length(dated)) {
      m <- labelAge[P$labels]
      j <- which(!is.na(m)); pj <- j - 1L; pa <- unname(m[j]); pl <- P$labels[j]; via <- "sibling-tree tip labels"
    }
    shift <- 0
    if (!flag) {                                # figure.js shiftToCalendar
      if (length(pj)) shift <- mean(pa - P$a[pj + 1])
      else if (!grepl("_collapsed$", tid)) noanchor <- c(noanchor, sprintf("tree %s", tid))
      if (abs(shift) < 1e-9) shift <- 0
    }
    root_cal <- P$rt + shift
    rootcal[t] <- root_cal; mintip[t] <- root_cal - height
    drawn_of <- function(j) P$a[j + 1] + shift
    if (flag) { fz <- dated[age[dated] > AGE_FLOOR & abs(drawn_of(ttip[dated]) - age[dated]) > WARN_PCT * age[dated]]
      if (length(fz)) foss_ultra <- c(foss_ultra, sprintf("tree %s: %d fossil taxa (e.g. %s, %.4g Ma)", tid, length(fz), T$taxon[fz[1]], age[fz[1]])) }
    tol_r <- WARN_PCT * max(root_cal, AGE_FLOOR)
    ol <- dated[age[dated] > root_cal + tol_r]
    if (length(ol)) toold <- c(toold, sprintf("tree %s: %d taxa older than root %.4g Ma (e.g. %s %.4g)", tid, length(ol), root_cal, T$taxon[ol[1]], age[ol[1]]))
    if (length(pj)) {
      dr <- drawn_of(pj)
      err <- abs(dr - pa) / pmax(pa, root_cal)  # tips near 0 Ma: relative to the tree's span
      nf <- sum(err > FAIL_PCT); nw <- sum(err > WARN_PCT & err <= FAIL_PCT)
      wi <- which.max(err)
      msg <- sprintf("tree %s: %%d of %d dated tips (via %s) off (worst %s drawn %.4g vs %.4g Ma)", tid, length(pj), via, pl[wi], dr[wi], pa[wi])
      if (nf) f <- c(f, sprintf(msg, nf + nw)) else if (nw) w <- c(w, sprintf(msg, nw))
    }
  }
  verdict(id, "structure_trees", fo, wo)
  verdict(id, "time_calendar_tips", f, w)
  verdict(id, "time_fossil_on_ultrametric", foss_ultra)
  verdict(id, "time_taxon_older_than_root", toold)
  verdict(id, "time_unanchored_tree", character(), if (length(noanchor)) paste("no taxon on a tip, here or through a shared tip label, to anchor the calendar shift:", paste(noanchor, collapse = ", ")) else character())

  # ---- time axis the figure draws (figure.js finishAxis, aMaxOf, aMinOf; axis never clipped, as in the render sweep) ---
  axis_of <- function(ts) { ts <- ts[!is.na(rootcal[ts])]; if (!length(ts)) return(NULL)
    hi <- max(rootcal[ts]); if (hi == 0) hi <- 1; c(max(0, min(mintip[ts])), hi) }   # youngest tip to root; the drawn axis starts 4% earlier when every tip is a fossil (aMin)
  axes <- list()
  if (nL == 0) axes <- lapply(seq_len(nTr), function(t) axis_of(t))
  else {
    # Mirror of figure.js buildModel: (1) the side of a tree is that of the first taxon on a tip of it (published, grafted or collapsed
    # tip), else that of the tree it extends (base, or the id without `_collapsed`); (2) a side with no tree takes the bare published
    # tree (no taxon on it, not collapsed) holding most of that side's node placements without a tip (resolved as place.js
    # makeResolver does; strict `>` so the first tree wins a tie), sides taken in order of first appearance among the taxa;
    # (3) the tree variant drawn is the set's default_variant; its trees replace the trees they extend, other published trees
    # stay unless the variant is neither published, grafted nor collapsed and their side is covered; (4) an axis takes the drawn
    # trees of its side ('a', 'b', or every side of a food web).
    tid_a <- vapply(tr, function(x) as.character(x$id), ""); role_a <- vapply(tr, function(x) if (is.null(x$role)) "published" else as.character(x$role), "")
    coll_a <- grepl("_collapsed$", tid_a)
    base_a <- vapply(seq_len(nTr), function(k) { b <- tr[[k]]$base; if (!is.null(b) && !is.na(b)) as.character(b) else if (coll_a[k]) sub("_collapsed$", "", tid_a[k]) else NA_character_ }, "")
    gt_a <- as.integer(T$graft_tree); ct_a <- as.integer(T$collapsed_tree); sd_a <- as.character(T$side)
    tsd <- rep(NA_character_, nTr)
    for (i in seq_len(nT)) for (tt in c(ttree[i], gt_a[i], ct_a[i])) if (!is.na(tt) && tt >= 0 && is.na(tsd[tt + 1])) tsd[tt + 1] <- sd_a[i]
    for (k in seq_len(nTr)) { b <- match(base_a[k], tid_a); if (is.na(tsd[k]) && !is.na(b) && !is.na(tsd[b])) tsd[k] <- tsd[b] }
    resolvable <- function(labels, gen, p) {      # place.js makeResolver for one band: can the placement be drawn on this tree?
      m <- regmatches(p, regexec("^(stem|crown|mrca):(.+)$", p))[[1]]; if (length(m) != 3) return(FALSE)
      nm <- if (m[2] == "mrca") strsplit(m[3], ",", fixed = TRUE)[[1]] else m[3]
      leaf <- vapply(nm, function(x) {         # 1 leaf, 0 internal node, NA not found
        if (x %in% labels) return(1)
        gi <- which(gen == x); if (length(gi)) return(if (length(gi) == 1L) 1 else 0)
        code <- tolower(sub("^[A-Za-z]{1,3}_", "", x))
        if (nchar(code) >= 4 && code != tolower(x)) { h <- sum(startsWith(tolower(labels), code)); if (h == 1L) return(1) }
        NA_real_ }, 0)
      if (anyNA(leaf)) return(FALSE)
      if (length(nm) > 1) { if (length(nm) > 2 || any(leaf == 0)) return(FALSE) }
      TRUE }
    bare <- which(is.na(tsd) & role_a == "published" & !coll_a)
    for (sd in unique(sd_a)) {
      if (!length(bare) || sd %in% tsd) next
      best <- NA_integer_; bestN <- 0L
      cand_i <- which(sd_a == sd & ttree < 0 & grepl("^(stem|crown|mrca):", T$placement))
      pl_i <- as.character(T$placement[cand_i]); up <- unique(pl_i); cnt <- tabulate(match(pl_i, up), length(up))
      for (t in bare) {
        lb <- as.character(tr[[t]]$tips); gn <- sub("_.*$", "", lb[regexpr("_", lb, fixed = TRUE) > 1])
        n <- sum(cnt[vapply(up, function(p) resolvable(lb, gn, p), TRUE)])
        if (n > bestN) { best <- t; bestN <- as.integer(n) }
      }
      if (!is.na(best)) { tsd[best] <- sd; bare <- setdiff(bare, best) }
    }
    vl <- vapply(s$tree_variants, function(v) as.character(v$variant), "")
    variant <- if (!is.null(s$default_variant) && s$default_variant %in% vl) as.character(s$default_variant) else "published"
    want <- if (variant %in% vl) match(as.character(unlist(s$tree_variants[[match(variant, vl)]]$tree_ids)), tid_a) else which(role_a == "published" & !coll_a)
    want <- want[!is.na(want)]; replaced <- integer()
    for (t in want) { b <- match(base_a[t], tid_a); while (!is.na(b) && !(b %in% replaced)) { replaced <- c(replaced, b); b <- match(base_a[b], tid_a) } }
    covered <- tsd[setdiff(want, replaced)]
    for (p in seq_len(nTr)) {
      if (p %in% want || p %in% replaced || role_a[p] != "published" || coll_a[p]) next
      if (variant %in% c("published", "grafted", "collapsed") || !(tsd[p] %in% covered)) want <- c(want, p)
    }
    drawn <- sort(setdiff(want, replaced))
    if ("web" %in% T$side) axes <- list(axis_of(drawn[!is.na(tsd[drawn])]))
    else axes <- list(axis_of(drawn[which(tsd[drawn] == "a")]), axis_of(drawn[which(tsd[drawn] == "b")]))
  }
  axes <- Filter(Negate(is.null), axes)
  f <- character(); w <- character()
  if (length(axes)) {
    mine_rng <- c(min(vapply(axes, `[`, 0, 1)), max(vapply(axes, `[`, 0, 2)))
    rr <- RENDER[RENDER$id == id, , drop = FALSE]
    if (!nrow(rr) || is.na(rr$expected_max[1])) w <- c(w, sprintf("no rendered range to compare (computed %.4g-%.4g Ma)", mine_rng[1], mine_rng[2]))
    else {
      span <- max(mine_rng[2] - mine_rng[1], 1e-6)
      for (k in 1:2) {
        e <- c(rr$expected_min[1], rr$expected_max[1])[k]; r <- c(rr$axis_min[1], rr$axis_max[1])[k]
        dd <- abs(mine_rng[k] - e)
        if (dd > 0.005 * span + 0.01) f <- c(f, sprintf("%s: computed %.5g, site expects %.5g", c("min", "max")[k], mine_rng[k], e))
        else if (dd > 0.0005 * span + 0.01) w <- c(w, sprintf("%s: computed %.5g, site expects %.5g", c("min", "max")[k], mine_rng[k], e))
        if (!is.na(r) && abs(mine_rng[k] - r) > 0.6 + 0.0005 * span) f <- c(f, sprintf("%s: computed %.5g, rendered axis %.5g", c("min", "max")[k], mine_rng[k], r))
      }
    }
  }
  verdict(id, "time_axis_range", f, w)

  # ---- 3. links in time -----------------------------------------------------------------------------------------
  f <- character(); w <- character()
  if (nL && all(d$dict$layer %in% lnames) && !any(is.na(as.integer(L$layer)))) {
    lid <- match(d$dict$layer, lnames)[as.integer(L$layer) + 1]
    tol <- ifelse(is.na(lmax[lid]), lage[lid], lmax[lid])
    for (side in list(list("a", as.integer(L$a)), list("b", as.integer(L$b)))) {
      ta <- age[side[[2]] + 1]
      bad <- which(!is.na(ta) & !is.na(tol) & ta > tol + 1e-9)
      if (length(bad)) {
        k <- bad[1]
        f <- c(f, sprintf("%d links on side %s: taxon %s (last occurrence %.4g Ma) in layer %s (%.4g Ma)", length(bad), side[[1]], T$taxon[side[[2]][k] + 1], ta[k], lnames[lid[k]], tol[k]))
      }
    }
  }
  verdict(id, "time_links_after_extinction", f)
  # oldest layer with links: the site's rule vs the links themselves
  f <- character(); w <- character()
  if (nL && all(d$dict$layer %in% lnames)) {
    used <- unique(match(d$dict$layer, lnames)[as.integer(L$layer) + 1])
    real <- if (length(used)) max(lage[used], na.rm = TRUE) else NA_real_
    if (!identical(is.na(real), is.na(oldest)) || (!is.na(real) && abs(real - oldest) > 1e-9))
      f <- c(f, sprintf("site shows oldest %s Ma, links reach %s Ma", oldest, real))
    if (any(is.na(lage[used]))) w <- c(w, "a layer with links has no age_ma")
  } else if (nL == 0 && !is.na(oldest)) f <- c(f, "no links but index layers have n_links")
  verdict(id, "time_oldest_layer", f, w)
  # layers with taxa but no links
  f <- character(); w <- character()
  if (nL && nLay > 1 && !is.null(T$layers)) {
    haslink <- tabulate(match(d$dict$layer, lnames)[unique(as.integer(L$layer)) + 1], nLay) > 0
    taxl <- tabulate(unlist(T$layers) + 1, nLay)
    empty <- which(taxl > 0 & !haslink)
    if (length(empty)) w <- sprintf("taxa-only layer %s (%d taxa, 0 links)", lnames[empty], taxl[empty])
  }
  verdict(id, "time_taxa_only_layers", f, w)

  # ---- 4. coverage ----------------------------------------------------------------------------------------------
  cov <- function(m, label) {
    n <- sum(m); tp <- sum(m & ttree >= 0 & ttip >= 0); pl <- sum(m & place != "unplaced")
    list(low = n > 0 && tp / n < 0.10,
         line = sprintf("%s: %.0f%% on a tip, %.0f%% at nodes, %.0f%% unplaced (n=%d)", label, 100 * tp / max(n, 1), 100 * (pl - tp) / max(n, 1), 100 * (n - pl) / max(n, 1), n))
  }
  cs <- c(list(cov(rep(TRUE, nT), "all")), lapply(unique(as.character(T$side)), function(sd) cov(T$side == sd, sd)))
  lines <- vapply(cs, function(x) x$line, ""); low <- vapply(cs, function(x) x$low, NA)
  if (any(low)) add(id, "coverage", "warn", paste(c("under 10% on a tip:", lines), collapse = " | "))
  else add(id, "coverage", "pass", paste(lines, collapse = " | "))

  # ---- 6. grafting ----------------------------------------------------------------------------------------------
  tid_all <- vapply(tr, function(x) as.character(x$id), ""); ntips <- vapply(tr, function(x) as.integer(x$n_tips), 0L)
  role <- vapply(tr, function(x) if (is.null(x$role)) NA_character_ else as.character(x$role), "")
  tbase <- vapply(tr, function(x) if (is.null(x$base) || is.na(x$base)) NA_character_ else as.character(x$base), "")
  tipsOf <- lapply(tr, function(x) as.character(x$tips))
  deriv <- which(role %in% c("grafted", "scaffold"))
  gtip_of <- lapply(tr, function(x) as.integer(x$grafted_tips))
  gt <- as.integer(T$graft_tree); gp <- as.integer(T$graft_tip); src <- as.character(T$tip_source)
  # 6a. roles, base, parallel arrays
  f <- character()
  if (any(is.na(role) | !role %in% c("published", "grafted", "scaffold"))) f <- c(f, "a tree has no valid role")
  for (k in seq_len(nTr)) {
    x <- tr[[k]]
    if (!is.na(tbase[k]) && !tbase[k] %in% tid_all) f <- c(f, sprintf("tree %s: base %s is not a tree of the set", tid_all[k], tbase[k]))
    if (identical(role[k], "published")) {
      if ((!is.na(tbase[k]) && !grepl("_collapsed$", tid_all[k])) || (grepl("_collapsed$", tid_all[k]) && is.na(tbase[k])) || !is.null(x$grafted_tips))
        f <- c(f, sprintf("published tree %s carries a base or grafted_tips (or a collapsed tree lacks its base)", tid_all[k]))
    } else if (!is.na(role[k])) {
      if (is.null(x$grafted_tips) || length(x$grafted_method) != length(x$grafted_tips)) f <- c(f, sprintf("tree %s: grafted_tips and grafted_method differ", tid_all[k]))
      else if (!all(as.character(x$grafted_method) %in% GRAFT_METHODS)) f <- c(f, sprintf("tree %s: unknown grafted_method", tid_all[k]))
      if (identical(role[k], "grafted") && is.na(tbase[k])) f <- c(f, sprintf("grafted tree %s has no base", tid_all[k]))
    }
  }
  if (!identical(isTRUE(s$has_grafted), length(deriv) > 0)) f <- c(f, sprintf("has_grafted=%s but the set has %d grafted/scaffold trees", s$has_grafted, length(deriv)))
  verdict(id, "graft_roles", f)

  # 6b. base present, tips unchanged (every base tip kept, except a family placeholder replaced by its grafted taxa; every other
  #     tip of the grafted tree comes from the base or is listed as grafted)
  f <- character(); w <- character()
  zf_graft <- if (length(deriv)) zip_text(fzip, file.path(id, "grafted.csv")) else character()
  anchors <- if (length(zf_graft)) { g <- tryCatch(read.csv(text = zf_graft, stringsAsFactors = FALSE), error = function(e) NULL); if (is.null(g) || !"anchor" %in% names(g)) character() else sub("^stem:", "", g$anchor[grepl("^stem:", g$anchor)]) } else character()
  for (k in deriv) {
    if (is.na(tbase[k]) || !tbase[k] %in% tid_all) next
    bt <- tipsOf[[match(tbase[k], tid_all)]]; dt <- tipsOf[[k]]; gl <- dt[gtip_of[[k]] + 1]
    miss <- setdiff(bt, dt); un <- setdiff(miss, anchors)
    if (length(un)) f <- c(f, sprintf("tree %s: %d tips of base %s are gone and are not stem anchors (e.g. %s)", tid_all[k], length(un), tbase[k], un[1]))
    ex <- setdiff(dt, c(bt, gl))
    if (length(ex)) f <- c(f, sprintf("tree %s: %d tips are neither in base %s nor listed as grafted (e.g. %s)", tid_all[k], length(ex), tbase[k], ex[1]))
  }
  verdict(id, "graft_base", f, w)

  # 6c. grafted_tips: in range, never a published tip, each pointed to by a taxon (its graft_tip, on this tree or on its base chain)
  f <- character()
  ok <- gt >= 0 & gp >= 0
  if (any((gt >= 0) != (gp >= 0))) f <- c(f, "graft_tree and graft_tip are not both set or both -1")
  if (any(gt[ok] >= nTr) || any(gp[ok] >= ntips[pmin(gt[ok], nTr - 1) + 1] & gt[ok] < nTr)) f <- c(f, "taxon graft_tree/graft_tip out of range")
  else {
    glab <- rep(NA_character_, nT); if (any(ok)) glab[ok] <- mapply(function(t, p) tipsOf[[t + 1]][p + 1], gt[ok], gp[ok])
    pubL <- unique(unlist(tipsOf[which(role == "published" & !grepl("_collapsed$", tid_all))]))
    for (k in deriv) {
      gi <- gtip_of[[k]]
      if (any(is.na(gi) | gi < 0 | gi >= ntips[k])) { f <- c(f, sprintf("tree %s: grafted_tips index out of range", tid_all[k])); next }
      if (anyDuplicated(gi)) f <- c(f, sprintf("tree %s: duplicated grafted_tips", tid_all[k]))
      gl <- tipsOf[[k]][gi + 1]
      if (length(inter <- intersect(gl, pubL))) f <- c(f, sprintf("tree %s: %d published tips listed as grafted (e.g. %s)", tid_all[k], length(inter), inter[1]))
      chain <- k - 1; b <- tbase[k]; while (!is.na(b) && b %in% tid_all) { chain <- c(chain, match(b, tid_all) - 1); b <- tbase[match(b, tid_all)] }
      has_taxon <- vapply(seq_along(gl), function(i) any(ok & !is.na(glab) & glab == gl[i] & gt %in% chain), TRUE)
      if (any(!has_taxon)) f <- c(f, sprintf("tree %s: %d grafted tips with no taxon pointing at them (e.g. %s)", tid_all[k], sum(!has_taxon), gl[!has_taxon][1]))
    }
    for (i in which(ok)) {
      if (!role[gt[i] + 1] %in% c("grafted", "scaffold")) f <- c(f, sprintf("taxon %s: graft_tree %s is a published tree", T$taxon[i], tid_all[gt[i] + 1]))
      else if (!(gp[i] %in% gtip_of[[gt[i] + 1]])) f <- c(f, sprintf("taxon %s: graft_tip %d is not in grafted_tips of %s", T$taxon[i], gp[i], tid_all[gt[i] + 1]))
      if (ttree[i] >= 0 && ttip[i] >= 0) f <- c(f, sprintf("taxon %s has both a published and a graft tip", T$taxon[i]))
    }
    f <- unique(f)
  }
  verdict(id, "graft_tips", f)

  # 6d. tip_source of every taxon and tree_provenance of the index
  f <- character()
  pubt <- ttree >= 0 & ttip >= 0; nodep <- !pubt & !ok & !is.na(place) & !place %in% c("tip", "unplaced")
  ct <- as.integer(T$collapsed_tree); cp <- as.integer(T$collapsed_tip); coll_ok <- !pubt & !ok & ct >= 0 & cp >= 0
  exp_src <- ifelse(pubt, "published", ifelse(ok, NA_character_, ifelse(coll_ok, "collapsed_genus", ifelse(nodep, "node_placed", "unplaced"))))
  bad <- which(!(src %in% TIP_SOURCES) | (!is.na(exp_src) & src != exp_src) | (!pubt & ok & !src %in% GRAFT_METHODS))
  if (any((ct >= 0) != (cp >= 0)) || any(ct >= nTr) || any(pubt & ct >= 0) || any(ok & ct >= 0)) f <- c(f, "collapsed_tree/collapsed_tip are inconsistent")
  if (length(bad)) f <- c(f, sprintf("%d taxa with an inconsistent tip_source (e.g. %s: %s)", length(bad), T$taxon[bad[1]], src[bad[1]]))
  tp <- s$tree_provenance
  for (sdn in unique(as.character(T$side))) {
    have <- tabulate(match(src[T$side == sdn], TIP_SOURCES), length(TIP_SOURCES)); names(have) <- TIP_SOURCES
    got <- unlist(tp[[sdn]])
    if (is.null(got) || !identical(names(got), TIP_SOURCES) || any(as.numeric(got) != have))
      f <- c(f, sprintf("tree_provenance side %s differs from the taxa (index %s vs taxa %s)", sdn, paste(got, collapse = "/"), paste(have, collapse = "/")))
  }
  if (!setequal(unlist(lapply(tp, names)), TIP_SOURCES) || length(setdiff(names(tp), as.character(T$side)))) f <- c(f, "tree_provenance has sides or keys the taxa do not")
  verdict(id, "graft_provenance", f)

  # 6e. validation, samples
  f <- character(); w <- character()
  if (length(zf_graft)) { g0 <- tryCatch(read.csv(text = zf_graft, stringsAsFactors = FALSE), error = function(e) NULL)
    miss <- setdiff(tid_all[deriv], if (is.null(g0)) character() else unique(g0$tree_id))
    if (length(miss)) f <- c(f, sprintf("grafted.csv of the stage has no rows for tree %s", paste(miss, collapse = ", "))) }
  for (k in deriv) {
    x <- tr[[k]]
    if (!length(x$validation)) f <- c(f, sprintf("tree %s has no validation summary", tid_all[k]))
    else {
      bad <- !vapply(x$validation, function(e) all(c("metric", "rank", "median", "iqr_lo", "iqr_hi", "n") %in% names(e)), TRUE)
      if (any(bad)) f <- c(f, sprintf("tree %s: validation entries lack metric/rank/median/iqr/n", tid_all[k]))
    }
    n <- if (is.null(x$posterior)) 0 else num1(x$posterior$n_samples)
    msg <- sprintf("tree %s has %s posterior samples (< %d)", tid_all[k], n, MIN_GRAFT_SAMPLES)
    if (is.na(n) || n < MIN_GRAFT_SAMPLES) { if (identical(role[k], "grafted")) f <- c(f, msg) else w <- c(w, msg) }
  }
  verdict(id, "graft_validation", f, w)

  # 6f. zip: extra files, variant folders, posterior lines of grafted trees
  f <- character()
  zm <- if (file.exists(fzip)) system2("unzip", c("-Z1", shQuote(fzip)), stdout = TRUE) else character()
  need <- file.path(id, "WHICH_TREE.md")
  if (length(deriv)) need <- c(need, file.path(id, c("grafted.csv", "graft_review.csv", "graft_validation.csv")))
  vdir <- ifelse(role == "published" & grepl("_collapsed$", tid_all), "collapsed", role)
  need <- c(need, file.path(id, "trees", vdir, paste0(tid_all, ".tre")), file.path(id, "trees", vdir, paste0(tid_all, ".tips.csv")))
  if (length(setdiff(need, zm))) f <- c(f, sprintf("zip lacks %s", paste(head(setdiff(need, zm), 3), collapse = ", ")))
  collk <- which(grepl("_collapsed$", tid_all))
  if (length(collk)) need <- c(need, file.path(id, "collapse.csv"))
  if (length(setdiff(need, zm))) f <- c(f, sprintf("zip lacks %s", paste(head(setdiff(need, zm), 3), collapse = ", ")))
  for (k in c(deriv, collk)) { x <- tr[[k]]
    if (!is.null(x$posterior) && isTRUE(x$posterior$in_download)) {
      m <- file.path(id, "trees", vdir[k], basename(x$posterior$file))
      if (!m %in% zm) f <- c(f, sprintf("zip lacks the posterior %s", m))
      else { nl <- zip_lines(fzip, m); if (!identical(nl, as.integer(x$posterior$n_samples))) f <- c(f, sprintf("tree %s: posterior has %s lines, n_samples=%s", tid_all[k], nl, x$posterior$n_samples)) }
    }
  }
  tv <- s$tree_variants
  tvids <- unlist(lapply(tv, function(v) as.character(v$tree_ids)))
  if (!setequal(tvids, tid_all) || anyDuplicated(tvids)) f <- c(f, "tree_variants do not list every tree exactly once")
  else for (v in tv) if (!all(vdir[match(as.character(v$tree_ids), tid_all)] == v$variant)) f <- c(f, sprintf("tree_variants: variant %s disagrees with the tree roles", v$variant))
  verdict(id, "graft_zip", f)

  # 6g. genus-collapsed trees: each collapsed tip is a genus that was monophyletic in the base, carried no taxon of its own and is
  #     replaced on its stem; every other tip and node age is the base's; no anchor-only tip of a collapsed genus remains
  f <- character()
  for (k in collk) {
    kb <- match(tbase[k], tid_all); if (is.na(kb)) next
    bt <- tryCatch(read.tree(text = tr[[kb]]$newick), error = function(e) NULL); ct <- tryCatch(read.tree(text = tr[[k]]$newick), error = function(e) NULL)
    if (is.null(bt) || is.null(ct)) { f <- c(f, sprintf("tree %s: newick does not parse", tid_all[k])); next }
    db <- node.depth.edgelength(bt); dc <- node.depth.edgelength(ct); H <- max(db[seq_len(Ntip(bt))]); tol <- 1e-4 * max(H, 1e-6) + 1e-6
    ti <- which(ct$tip.label %in% tipsOf[[k]][as.integer(T$collapsed_tip[as.integer(T$collapsed_tree) == k - 1]) + 1])
    ctx <- which(as.integer(T$collapsed_tree) == k - 1); removed <- character()
    if (!isTRUE(all.equal(num1(tr[[k]]$root_age_ma), num1(tr[[kb]]$root_age_ma)))) f <- c(f, sprintf("tree %s: root age differs from its base", tid_all[k]))
    ownt <- tipsOf[[kb]][ttip[ttree == kb - 1 & ttip >= 0] + 1]
    for (i in ctx) {
      pm <- regmatches(T$placement[i], regexec("^(mrca|crown|stem):(.*)$", T$placement[i]))[[1]]
      if (length(pm) != 3) { f <- c(f, sprintf("collapsed taxon %s has placement %s", T$taxon[i], T$placement[i])); next }
      anc <- strsplit(pm[3], ",", fixed = TRUE)[[1]]; g <- sub("[_ ].*$", "", anc[1])
      G <- bt$tip.label[sub("[_ ].*$", "", bt$tip.label) == g]
      if (!all(anc %in% bt$tip.label) || !all(sub("[_ ].*$", "", anc) == g)) { f <- c(f, sprintf("collapsed taxon %s: anchors are not congeners in the base", T$taxon[i])); next }
      nd <- if (length(G) == 1L) match(G, bt$tip.label) else getMRCA(bt, G)
      cl <- if (nd <= Ntip(bt)) bt$tip.label[nd] else extract.clade(bt, nd)$tip.label
      if (!setequal(cl, G)) { f <- c(f, sprintf("collapsed taxon %s: genus %s was not monophyletic in %s", T$taxon[i], g, tid_all[kb])); next }
      if (any(G %in% ownt)) f <- c(f, sprintf("collapsed taxon %s: anchor tips carry taxa of their own", T$taxon[i]))
      removed <- c(removed, G)
      lab <- tipsOf[[k]][as.integer(T$collapsed_tip[i]) + 1]; cj <- match(lab, ct$tip.label)
      if (is.na(cj)) { f <- c(f, sprintf("collapsed taxon %s has no tip", T$taxon[i])); next }
      pb <- bt$edge[match(nd, bt$edge[, 2]), 1]; pc <- ct$edge[match(cj, ct$edge[, 2]), 1]
      if (abs(db[pb] - dc[pc]) > tol) f <- c(f, sprintf("collapsed taxon %s: stem node age differs from %s (%.5g vs %.5g)", T$taxon[i], tid_all[kb], db[pb], dc[pc]))
      if (is.na(age[i]) || age[i] <= 0) { if (abs(dc[cj] - max(db[match(G, bt$tip.label)])) > tol) f <- c(f, sprintf("collapsed taxon %s: tip does not run to the present", T$taxon[i])) }
      else if (abs(dc[cj] - (H - age[i])) > tol) f <- c(f, sprintf("collapsed taxon %s: fossil tip is not at its age", T$taxon[i]))
      if (any(G %in% ct$tip.label)) f <- c(f, sprintf("collapsed taxon %s: anchor tips remain in %s", T$taxon[i], tid_all[k]))
    }
    keep <- setdiff(bt$tip.label, removed); ckeep <- setdiff(ct$tip.label, ct$tip.label[ti])
    if (!setequal(keep, ckeep) || Ntip(bt) - Ntip(ct) != length(removed) - length(ctx)) f <- c(f, sprintf("tree %s is not its base with only the collapsed genera replaced", tid_all[k]))
    else if (any(abs(dc[match(keep, ct$tip.label)] - db[match(keep, bt$tip.label)]) > tol)) f <- c(f, sprintf("tree %s: tip ages differ from %s", tid_all[k], tid_all[kb]))
    if (is.null(tr[[k]]$collapse) || tr[[k]]$collapse$genera_collapsed != length(ctx) || tr[[k]]$collapse$anchor_tips_removed != length(removed)) f <- c(f, sprintf("tree %s: collapse summary disagrees with the tree", tid_all[k]))
    f <- unique(f)
  }
  verdict(id, "graft_collapsed", f)

  # ---- 5. flags -------------------------------------------------------------------------------------------------
  f <- character()
  hit <- vapply(tr, function(x) {
    txt <- paste(nz(x$source) %||% "", nz(x$choice) %||% "", nz(x$posterior$source) %||% "")
    any(vapply(STAND_IN_RE, grepl, NA, x = txt, perl = TRUE))
  }, NA)
  want <- vapply(tr, function(x) as.character(x$id), "")[hit | role %in% c("grafted", "scaffold")]   # grafted and scaffold trees are always flagged
  have <- vapply(s$stand_in, function(x) as.character(x$tree_id), "")
  if (length(setdiff(want, have))) f <- c(f, paste("stand-in text but not flagged:", paste(setdiff(want, have), collapse = ",")))
  if (length(setdiff(have, want))) f <- c(f, paste("flagged but no stand-in text:", paste(setdiff(have, want), collapse = ",")))
  verdict(id, "flags_stand_in", f)
}

# ---- tree-resource links: uses_trees (every set) and used_by (tree_resource sets) must be mutually consistent --------------------
f <- character()
sid <- vapply(sets, function(s) as.character(s$id), ""); skind <- vapply(sets, function(s) as.character(s$kind), "")
res_ids <- sid[skind == "tree_resource"]
for (s in sets) {
  u <- as.character(unlist(s$uses_trees))
  if (!all(u %in% res_ids)) f <- c(f, sprintf("%s uses_trees names a non-resource: %s", s$id, paste(setdiff(u, res_ids), collapse = ",")))
  if (s$id %in% u) f <- c(f, sprintf("%s uses itself", s$id))
  if (identical(as.character(s$kind), "tree_resource")) {
    ub <- as.character(unlist(s$used_by)); want <- sid[vapply(sets, function(x) s$id %in% as.character(unlist(x$uses_trees)), TRUE)]
    if (!setequal(ub, want) || anyDuplicated(ub)) f <- c(f, sprintf("%s used_by (%s) disagrees with the sets that use it (%s)", s$id, paste(ub, collapse = ","), paste(want, collapse = ",")))
  } else if (!is.null(s$used_by)) f <- c(f, sprintf("%s has used_by but is not a tree resource", s$id))
}
verdict("(index)", "tree_resource_links", f)

# ---- pending data: every blocked job of the queue is a catalogue candidate with a waiting_for; pending counts agree; no local paths -----
f <- character()
cat_json <- rd(file.path(DATA, "catalogue.json"))
cand <- cat_json$candidates; cid <- vapply(cand, function(x) as.character(x$id), "")
WAIT <- c("dryad_login", "publisher_wall", "authors_only", "data_not_deposited", "other")
state_last <- function(f) { l <- readLines(f, warn = FALSE); l <- l[nzchar(l)]; strsplit(tail(l, 1), "\t", fixed = TRUE)[[1]][1] }
sf <- list.files("queue/state", "\\.tsv$", full.names = TRUE)
blocked <- sub("\\.tsv$", "", basename(sf))[vapply(sf, state_last, "") == "blocked"]
for (j in blocked) {
  k <- match(j, cid)
  if (is.na(k)) { f <- c(f, sprintf("blocked job %s is not a catalogue candidate", j)); next }
  x <- cand[[k]]
  if (!identical(as.character(x$build_status), "blocked")) f <- c(f, sprintf("blocked job %s has build_status %s", j, x$build_status))
  if (!as.character(nz(x$waiting_for)) %in% WAIT) f <- c(f, sprintf("blocked job %s has no valid waiting_for", j))
  if (is.null(x$waiting_detail) || is.na(x$waiting_detail) || !grepl("https?://", x$waiting_detail)) f <- c(f, sprintf("blocked job %s has no waiting_detail with a source URL", j))
  if (grepl("/home/|cache/|queue/|\\\\", paste(x$waiting_detail, paste(unlist(x$expected_files), collapse = " ")))) f <- c(f, sprintf("blocked job %s: a local path in the output", j))
}
bs <- vapply(cand, function(x) as.character(x$build_status), "")
if (!all(bs %in% c("staged", "blocked", "skipped", "todo"))) f <- c(f, "a candidate has an unknown build_status")
if (sum(bs == "blocked") != length(blocked)) f <- c(f, sprintf("%d candidates blocked, %d blocked jobs in the queue", sum(bs == "blocked"), length(blocked)))
wf <- vapply(cand, function(x) as.character(nz(x$waiting_for)), "")
pend <- unlist(idx$pending)
if (!identical(names(pend), WAIT) || any(as.numeric(pend) != vapply(WAIT, function(w) sum(wf == w, na.rm = TRUE), 0))) f <- c(f, "index pending disagrees with the catalogue")
verdict("(catalogue)", "pending_blocked_jobs", f)

rep_df <- do.call(rbind, rows)
rep_df <- rep_df[order(rep_df$set, rep_df$check), ]
write.csv(rep_df, OUT, row.names = FALSE)
tab <- table(check = rep_df$check, level = factor(rep_df$level, c("pass", "warn", "fail")))
print(tab)
cat(sprintf("\n%d sets, %d results: %d pass, %d warn, %d fail -> %s\n", length(sets), nrow(rep_df),
            sum(rep_df$level == "pass"), sum(rep_df$level == "warn"), sum(rep_df$level == "fail"), OUT))
bad <- rep_df[rep_df$level == "fail", ]
if (nrow(bad)) { cat("\nFAILS\n"); for (i in seq_len(nrow(bad))) cat(sprintf("  %s | %s | %s\n", bad$set[i], bad$check[i], bad$detail[i])) }
quit(status = if (nrow(bad)) 1 else 0)
