# Consistency check over site/data/: recomputes with ape what the site draws and asserts invariants for every set.
# Run from datasets/:  Rscript site/build/check.R
# Writes site/build/check-report.csv (set, check, level, detail), prints a summary, exits 1 on any `fail`.
# Calendar maths mirrors assets/js/newick.js (age = rootAge - depth from root) and assets/js/figure.js
# (shiftToCalendar: a non-ultrametric tree is shifted by the mean of age_ma - age over its dated tip-placed taxa).
# The "oldest layer" rule mirrors assets/js/main.js (oldest age among layers with n_links > 0).

suppressMessages({ library(ape); library(jsonlite) })

DATA <- "site/data"
OUT <- "site/build/check-report.csv"
WARN_PCT <- 0.005; FAIL_PCT <- 0.05       # calendar error, relative to max(age_ma, AGE_FLOOR)
AGE_FLOOR <- 0.1                          # Ma: also the line between extant-like and fossil taxa
STAND_IN_RE <- c("UPGMA", "STAND-IN|built here", "rescaled to Myr|Not an authors' dated tree", "Del Risco",
                 "extant[- ]only|MCC[- ]only", "re-dated|dated with ape::chronos", "read from the drawing|vector PDF")  # export.R STANDIN_REASONS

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
              "row_tree_penalty", "col_tree_penalty")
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
  lens <- vapply(T[c("taxon", "name", "side", "age_ma", "tree", "tip", "placement")], length, 0L)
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
  want <- c(taxa = nT, links = nL, layers = nLay, trees = nTr, tip_placed = tipn, placed = plc)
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
      else noanchor <- c(noanchor, sprintf("tree %s", tid))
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
    tside <- vapply(seq_len(nTr), function(t) { i <- which(ttree == t - 1)[1]; if (is.na(i)) NA_character_ else as.character(T$side[i]) }, "")
    if ("web" %in% T$side) axes <- list(axis_of(which(!is.na(tside))))
    else axes <- list(axis_of(which(tside == "a")), axis_of(which(tside == "b")))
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

  # ---- 5. flags -------------------------------------------------------------------------------------------------
  f <- character()
  hit <- vapply(tr, function(x) {
    txt <- paste(nz(x$source) %||% "", nz(x$choice) %||% "", nz(x$posterior$source) %||% "")
    any(vapply(STAND_IN_RE, grepl, NA, x = txt, perl = TRUE))
  }, NA)
  want <- vapply(tr, function(x) as.character(x$id), "")[hit]
  have <- vapply(s$stand_in, function(x) as.character(x$tree_id), "")
  if (length(setdiff(want, have))) f <- c(f, paste("stand-in text but not flagged:", paste(setdiff(want, have), collapse = ",")))
  if (length(setdiff(have, want))) f <- c(f, paste("flagged but no stand-in text:", paste(setdiff(have, want), collapse = ",")))
  verdict(id, "flags_stand_in", f)
}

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
