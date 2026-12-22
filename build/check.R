# Consistency check over site/data/: recomputes with ape what the site draws and asserts invariants for every set.
# Run from datasets/:  Rscript site/build/check.R
# Writes site/build/check-report.csv (set, check, level, detail), prints a summary, exits 1 on any `fail`.
# Incremental: `Rscript site/build/check.R --only <id>[,<id>...]` runs the per-set checks (everything in the per-set loop, the name reconciliation
# and the posterior manifest check of each set's file) for the listed sets only, and every global check (index, catalogue, metaweb, metatree, assets,
# hero, reviews, resource links) as always. The report keeps the rows of the other sets from the previous check-report.csv, so it stays complete;
# without --only the check is full. Pair it with `export.R`, which prints the sets it exported again.
# Calendar maths mirrors assets/js/newick.js (age = rootAge - depth from root) and assets/js/figure.js
# (shiftToCalendar: a non-ultrametric tree is shifted by the mean of age_ma - age over its dated tip-placed taxa).
# The "oldest layer" rule mirrors assets/js/main.js (oldest age among layers with n_links > 0).
# Grafting checks (section 6 of the per-set loop; contract in site/build/README.md): tree roles and bases, grafted_tips against the
# taxa's graft_tree/graft_tip, no published tip listed as grafted, tree_provenance equal to the taxa's tip_source, validation on every
# grafted or scaffold tree, >= 100 samples on grafted trees, and the zip's extra files and variant folders.

suppressMessages({ library(ape); library(jsonlite) })
source("R/stage.R")     # placement_node_age()

ARGS <- commandArgs(TRUE); ONLY <- NULL
if ("--only" %in% ARGS) { ONLY <- unique(unlist(strsplit(ARGS[-seq_len(match("--only", ARGS))], "[, ]+"))); ONLY <- ONLY[nzchar(ONLY)]
  stopifnot("--only needs set ids" = length(ONLY) > 0 && !any(startsWith(ONLY, "--"))) }
stopifnot("usage: check.R [--only <id>[,<id>...]]" = is.null(ONLY) && !length(ARGS) || (!is.null(ONLY) && identical(ARGS[1], "--only")))

DATA <- "site/data"
# Pages budget for site/data. 150 MB until M5; metaweb/interactions.parquet (the de-duplicated interaction table the metaweb page queries in the browser, about 18 MB)
# raised it to 175 MB. Everything the browser reads has to be on Pages (release-asset redirects send no CORS header).
PAGES_LIMIT <- 175e6
OUT <- "site/build/check-report.csv"
WARN_PCT <- 0.005; FAIL_PCT <- 0.05       # calendar error, relative to max(age_ma, AGE_FLOOR)
AGE_FLOOR <- 0.1                          # Ma: also the line between extant-like and fossil taxa
STAND_IN_RE <- c("UPGMA", "STAND-IN|built here", "tips are FAMILIES", "(?i)re-?scaled to Myr|scaled to Myr|made ultrametric|Not an authors' dated tree", "Del Risco",
                 "extant[- ]only|MCC[- ]only", "re-dated|dated with ape::chronos", "read from the drawing|vector PDF", "secondary calibrations",
                 "(?i)scaffold|taxon tree|taxonomy scaffold|not a phylogeny")  # export.R STANDIN_REASONS
NO_LICENCE_RE <- "(?i)\\bno (data |open )?licen[cs]e|licen[cs]e (is )?(not stated|unknown)|not stated|\\bunknown\\b|without a (stated )?licen|all rights reserved"   # export.R NO_LICENCE_RE: a component states no licence
STATED_LICENCE_RE <- "(?i)\\bCC0|\\bCC[ -]BY|\\bGPL|\\bMIT\\b|\\bBSD|public domain|\\bODbL|\\bCC-?BY"
IMAP <- read.csv("metaweb/interaction_map.csv", colClasses = "character", na.strings = "")
imap_type <- function(stage, raw) {   # stage-specific row first, then the generic row; NA when the raw value has no row
  sp <- IMAP[!is.na(IMAP$stage_id), ]; ge <- IMAP[is.na(IMAP$stage_id), ]
  i <- match(paste(stage, raw), paste(sp$stage_id, sp$interaction_raw)); j <- match(raw, ge$interaction_raw)
  ifelse(!is.na(i), sp$type[i], ge$type[j])
}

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
# release assets (export.R): bulky downloads leave Pages, are staged in site/release-assets/<version>/ and listed in data/assets.json
AS <- if (file.exists(file.path(DATA, "assets.json"))) rd(file.path(DATA, "assets.json")) else NULL
REL_DIR <- if (is.null(AS)) NA_character_ else file.path("site", "release-assets", AS$version)
zip_file <- function(id) { z <- file.path(DATA, "download", paste0(id, ".zip")); if (file.exists(z) || is.null(AS)) z else file.path(REL_DIR, paste0(id, ".zip")) }
sets <- idx$sets          # every set: the global checks
if (!is.null(ONLY)) stopifnot("--only names a set that is not in the index" = all(ONLY %in% vapply(sets, function(s) as.character(s$id), "")))
psets <- if (is.null(ONLY)) sets else Filter(function(s) s$id %in% ONLY, sets)     # the sets of the per-set checks

for (s in psets) {
  id <- s$id
  cn <- s$counts
  fset <- file.path(DATA, "sets", paste0(id, ".json"))
  fzip <- zip_file(id)
  d <- if (isTRUE(s$open) && file.exists(fset)) rd(fset) else NULL

  # ---- quality (all sets) ---------------------------------------------------------------------------------------
  q <- s$quality
  if (is.null(q)) add(id, "quality", "fail", "no quality object")
  else {
    f <- character(); w <- character()
    unit <- c("phylo_score", "sampling_score", "row_tree_support", "col_tree_support", "row_surrogate_share",
              "col_surrogate_share", "link_completeness", "row_singleton_share", "col_singleton_share",
              "row_tree_penalty", "col_tree_penalty", "phylo_lo", "phylo_hi", "phylo_side_a", "phylo_side_b", "sampling_lo", "sampling_hi", "phylo_score_weak",
              "sampling_score_weak", "row_alt_support", "col_alt_support")
    for (k in unit) { v <- num1(q[[k]]); if (!is.na(v) && (v < 0 || v > 1)) f <- c(f, sprintf("%s=%s outside [0,1]", k, v)) }
    for (k in c("phylo_score", "sampling_score")) if (is.na(num1(q[[k]]))) w <- c(w, paste(k, "missing (set is unscored)"))
    verdict(id, "quality", f, w)
  }

  # ---- M5: placement feasibility and overlaps (additive fields of a set built from a view) ----------------------------------------
  # placement_feasibility: per node-placed taxon the draws (or the reference tree) in which its placement resolves; it is the consistency of the
  # placement rule with the posterior, never a statement that the placement is correct. overlaps: the sets that record the same interactions.
  if (!is.null(d)) {
    f <- character(); w <- character(); pf <- d$placement_feasibility; fs <- s$placement_feasibility
    nodep <- which(grepl("^(stem|crown|mrca):", d$taxa$placement))
    if (!is.null(pf)) {
      cols <- c("taxa", "n_instances", "resolved", "non_monophyletic", "ambiguous", "missing_anchor", "share", "note", "on_reference")
      n <- length(pf$taxa)
      if (!all(cols %in% names(pf)) || any(lengths(pf[cols]) != n)) f <- c(f, "placement_feasibility arrays are missing or differ in length")
      else if (n > 0) {
        ni <- pf$n_instances; sm <- pf$resolved + pf$non_monophyletic + pf$ambiguous + pf$missing_anchor
        if (any(ni < 1)) f <- c(f, "a node-placed taxon has no instance")
        if (any(sm != ni)) f <- c(f, sprintf("status counts do not sum to n_instances for %d taxa", sum(sm != ni)))
        if (any(pf$resolved < 0 | pf$non_monophyletic < 0 | pf$ambiguous < 0 | pf$missing_anchor < 0)) f <- c(f, "a negative status count")
        # a share is NA exactly where there is a note (a placement that is not assessable), and only the three known reasons exist
        ok_ <- is.na(pf$note)
        if (any(is.na(pf$share) != !ok_)) f <- c(f, sprintf("%d taxa have an NA share without a note, or a note and a share", sum(is.na(pf$share) != !ok_)))
        if (!all(pf$note[!ok_] %in% c("fossil_only_tree", "clade_not_monophyletic_on_reference", "single_member_clade"))) f <- c(f, "unknown feasibility note")
        sh_ <- pf$share[ok_]
        if (any(sh_ < 0 | sh_ > 1, na.rm = TRUE)) f <- c(f, sprintf("share outside [0,1] for %d taxa", sum(sh_ < 0 | sh_ > 1, na.rm = TRUE)))
        else if (any(abs(sh_ - (pf$resolved / ni)[ok_]) > 5e-5, na.rm = TRUE)) f <- c(f, "share differs from resolved / n_instances")
        if (anyDuplicated(pf$taxa) || is.unsorted(pf$taxa) || any(pf$taxa < 0 | pf$taxa >= length(d$taxa$taxon))) f <- c(f, "placement_feasibility taxa are not distinct, sorted indices into taxa")
        else {
          if (!all(grepl("^(stem|crown|mrca):", d$taxa$placement[pf$taxa + 1L]))) f <- c(f, "placement_feasibility names a taxon without a node placement")
          if (!setequal(pf$taxa + 1L, nodep)) f <- c(f, sprintf("%d node-placed taxa, %d with a feasibility", length(nodep), n))
        }
        if (!all(pf$on_reference %in% 0:1)) f <- c(f, "on_reference is not 0/1")
        # draws are never more than the samples the set's trees carry
        mx <- max(c(1L, vapply(d$trees, function(t) as.integer(t$posterior$n_samples %||% 0L), 1L)))
        if (any(pf$on_reference == 0 & ni > mx)) w <- c(w, "more instances than the largest posterior of the set")
        if (any(pf$on_reference == 1 & ni != 1)) f <- c(f, "a reference-tree entry counts more than one instance")
        if (is.null(fs)) f <- c(f, "the set file has placement_feasibility but index.json has no summary")
        else {
          r <- (pf$resolved / ni)[ok_]; nr_ <- pf$resolved[ok_]; ni_ <- ni[ok_]
          why <- table(factor(pf$note[!ok_], c("fossil_only_tree", "clade_not_monophyletic_on_reference", "single_member_clade")))
          want <- c(n_taxa = n, n_assessable = sum(ok_), lt50 = sum(r < 0.5), from50_to95 = sum(r >= 0.5 & r < 0.95), ge95 = sum(r >= 0.95), all_draws = sum(nr_ == ni_), min_instances = if (any(ok_)) min(ni_) else NA_real_, max_instances = if (any(ok_)) max(ni_) else NA_real_)
          have <- vapply(names(want), function(k) num1(fs[[k]]), 0)
          bad_ <- names(want)[!(have == want | (is.na(have) & is.na(want)))]
          if (length(bad_)) f <- c(f, sprintf("index.json placement_feasibility differs from the set file (%s)", paste(bad_, collapse = ", ")))
          hw <- vapply(names(why), function(k) num1(fs$not_assessable[[k]] %||% 0), 0); if (!isTRUE(all(hw == as.numeric(why)))) f <- c(f, "index.json not_assessable differs from the set file")
          if (have[["lt50"]] + have[["from50_to95"]] + have[["ge95"]] != have[["n_assessable"]]) f <- c(f, "feasibility bands do not add up to the assessable taxa")
        }
      }
    } else {
      if (!is.null(fs)) f <- c(f, "index.json has a placement_feasibility summary but the set file has none")
      if (length(nodep) && file.exists(file.path(Sys.getenv("HYRAX_STAGED", "model/views"), id, "recipe.yaml"))) f <- c(f, sprintf("%d node-placed taxa and no placement_feasibility (a view built before M5?)", length(nodep)))
    }
    ov <- d$overlaps; ox <- s$overlaps
    if (!is.null(ov) || !is.null(ox)) {
      if (is.null(ov) || is.null(ox)) f <- c(f, "overlaps are in only one of the set file and index.json")
      else if (!identical(jsonlite::toJSON(ov, auto_unbox = TRUE, digits = NA), jsonlite::toJSON(ox, auto_unbox = TRUE, digits = NA))) f <- c(f, "overlaps of the set file differ from index.json")
    }
    verdict(id, "placement_feasibility", f, w)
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
  nolic <- isTRUE(grepl(NO_LICENCE_RE, s$licence, perl = TRUE)); mixed <- isTRUE(grepl(STATED_LICENCE_RE, s$licence, perl = TRUE))   # a no-licence set that also names a component with a stated licence
  want_basis <- switch(as.character(s$redistribution), open = if (nolic) "none" else "licence", unknown = "facts_no_licence", restricted = c("facts_no_licence", "licence_nc"), "none")   # licence rule: one component without a stated licence makes the set facts_no_licence
  fixed_basis <- c(pieridae = "facts_no_licence", pacific_fish = "licence_nc", web_barents_planque2014 = "licence_nc")   # owner's decisions
  if (!isTRUE(s$basis %in% c("licence", "facts_no_licence", "licence_nc")) || !isTRUE(s$open) || !s$basis %in% want_basis ||
      (id %in% names(fixed_basis) && !identical(s$basis, fixed_basis[[id]])))
    f <- c(f, paste("basis", paste(s$basis, collapse = ""), "missing or inconsistent with redistribution", s$redistribution, "/ open", s$open))
  if (identical(s$basis, "facts_no_licence") && file.exists(fzip)) {   # no licence may be asserted for a set whose source states none
    lt <- paste(zip_text(fzip, file.path(id, "LICENCE.txt")), collapse = "\n")
    stmt <- if (mixed) "One or more component sources state no licence (see component terms above)." else "The source states no licence."
    if (!grepl(stmt, lt, fixed = TRUE) || !grepl("https://github.com/gvdr/hyrax-data/issues", lt, fixed = TRUE))
      f <- c(f, "LICENCE.txt of a no-licence set lacks the no-licence statement or the removal contact")
    if (!grepl(s$licence, lt, fixed = TRUE)) f <- c(f, "LICENCE.txt of a no-licence set does not quote the component terms")
    lt <- gsub(s$licence, "", lt, fixed = TRUE)   # the verbatim component terms may themselves name licences
    lt <- paste(grep("^GTDB:", strsplit(lt, "\n")[[1]], value = TRUE, invert = TRUE), collapse = "\n")   # the GTDB tree-files note states CC BY-SA for the trees only
    if (!mixed && grepl("CC[ -]BY|CC0|Creative Commons|licensed under", lt, ignore.case = FALSE)) f <- c(f, "LICENCE.txt of a no-licence set asserts a licence")
  }
  if (identical(s$basis, "licence_nc") && file.exists(fzip)) {   # non-commercial terms must pass through; nothing may offer the whole set under an open licence
    lt <- paste(zip_text(fzip, file.path(id, "LICENCE.txt")), collapse = "\n")
    if (!grepl("non-commercial", lt, ignore.case = TRUE) || !grepl("pass through", lt, fixed = TRUE) || !grepl("NOT offered under an open licence", lt, fixed = TRUE))
      f <- c(f, "LICENCE.txt of a non-commercial set lacks the non-commercial statement")
    if (grepl("(?<!NOT )(released|licensed|licenced|available|offered|distributed) under (CC0|CC[ -]BY|an open licen[cs]e|Creative Commons)", lt, perl = TRUE))
      f <- c(f, "LICENCE.txt of a non-commercial set asserts an open licence for the whole set")
  }
  vv <- vapply(s$tree_variants, function(v) as.character(v$variant), "")
  if (!identical(as.character(s$default_variant), if ("collapsed" %in% vv) "collapsed" else if (length(vv)) vv[1] else "published"))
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
  lens <- vapply(T[c("taxon", "side", "age_ma", "tree", "tip", "placement", "graft_tree", "graft_tip", "tip_source", "collapsed_tree", "collapsed_tip")], length, 0L)
  if (any(lens != nT)) f <- c(f, "taxa arrays differ in length")
  for (k in c("name", "resolved")) {          # sparse objects {index: value} of the entries that differ from taxon; {} when none differ
    v <- T[[k]]
    if (is.character(v) && length(v) == nT && nT > 1L) { if (anyNA(v)) f <- c(f, sprintf("taxa.%s: a full array has NA", k)); next }   # full array (more than half of the entries differ)
    if (is.null(v) || (is.character(v) && !length(v))) v <- list()
    if (length(v) && (is.null(names(v)) || !all(vapply(v, function(x) is.character(x) && length(x) == 1L, TRUE)))) { f <- c(f, sprintf("taxa.%s is not an object of strings", k)); next }
    ix <- suppressWarnings(as.integer(names(v)))
    if (anyNA(ix) || any(ix < 0 | ix >= nT) || anyDuplicated(ix)) f <- c(f, sprintf("taxa.%s: keys are not distinct indices in 0..%d", k, nT - 1))
    else if (length(v) && any(vapply(seq_along(v), function(i) identical(as.character(v[[i]]), as.character(T$taxon[ix[i] + 1])), TRUE))) f <- c(f, sprintf("taxa.%s: an entry equals the taxon key", k))
  }
  if (!identical(as.integer(d$schema_version), as.integer(idx$schema_version))) f <- c(f, "set schema_version differs from index.json")
  if (nL) {
    la_ <- as.integer(L$a); lb_ <- as.integer(L$b); ll <- as.integer(L$layer)
    if (any(is.na(la_) | la_ < 0 | la_ >= nT) || any(is.na(lb_) | lb_ < 0 | lb_ >= nT)) f <- c(f, "link taxon index out of range")
    if (any(is.na(ll) | ll < 0 | ll >= length(d$dict$layer))) f <- c(f, "link layer index out of range of dict.layer")
    else if (!all(d$dict$layer %in% lnames)) f <- c(f, "dict.layer names a layer not in layers")
    for (k in c("evidence", "interaction", "interaction_type")) {
      if (is.null(L[[k]])) { f <- c(f, sprintf("links lack %s", k)); next }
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
    if (flag && !is_ultra) wo <- c(wo, sprintf("tree %s: ultrametric flag %s but tips %s", tid, flag, if (is_ultra) "are equal-aged" else "differ in age"))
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

  # ---- invariants (store/SCHEMA.md "Invariants"): root age vs oldest dated tip, placement anchors, anchors without taxa, no zero frequencies ----
  f <- character()
  for (t in seq_len(nTr)) { P <- PT[[t]]; if (is.null(P)) next
    la <- unname(labelAge[P$labels]); la <- la[!is.na(la)]
    if (length(la) && max(la) > P$rt + WARN_PCT * max(P$rt, AGE_FLOOR) + 1e-9) f <- c(f, sprintf("tree %s: root_age_ma %.6g is younger than its oldest dated tip (%.6g Ma)", P$tid, P$rt, max(la))) }
  # a node-placed dated taxon is no older than its placement node (mrca/crown: the MRCA; stem: the node above it), on the first tree that holds every term
  npl <- which(ttip < 0 & !is.na(age) & grepl("^(stem|crown|mrca):", as.character(T$placement)))
  if (length(npl) && isTRUE(s$open) && file.exists(fzip)) {
    clz0 <- zip_text(fzip, file.path(id, "clades.csv")); cl0 <- if (length(clz0)) tryCatch(read.csv(text = clz0, colClasses = "character", na.strings = ""), error = function(e) NULL) else NULL
    tt <- lapply(tr, function(x) tryCatch(read.tree(text = x$newick), error = function(e) NULL)); older <- character()
    for (i in npl) for (k in seq_len(nTr)) { if (is.null(tt[[k]]) || is.null(PT[[k]])) next
      b <- placement_node_age(tt[[k]], PT[[k]]$rt, as.character(T$placement[i]), as.character(tr[[k]]$id), cl0); if (is.na(b)) next
      # 0.01 Myr absolute tolerance: node ages a hair below 0 when tips are not exactly coeval
      if (age[i] > b + max(WARN_PCT * max(b, AGE_FLOOR), 0.01)) older <- c(older, sprintf("%s %.4g Ma older than %s (node %.4g Ma, tree %s)", T$taxon[i], age[i], T$placement[i], b, tr[[k]]$id))
      break }
    if (length(older)) f <- c(f, sprintf("%d node-placed taxa are older than their placement node (e.g. %s)", length(older), older[1])) }
  verdict(id, "time_root_older_than_tips", f)
  f <- character()
  if (isTRUE(s$open) && file.exists(fzip)) {
    clz <- zip_text(fzip, file.path(id, "clades.csv")); cn_ <- if (length(clz)) tryCatch(read.csv(text = clz, colClasses = "character")$clade, error = function(e) character()) else character()
    tipsOf <- lapply(tr, function(x) as.character(x$tips)); lab_all <- unique(unlist(tipsOf)); gen_all <- unique(sub("_.*$", "", lab_all[regexpr("_", lab_all, fixed = TRUE) > 1])); low <- tolower(lab_all)
    term_ok <- function(x) { if (x %in% c(lab_all, cn_, gen_all)) return(TRUE)
      code <- tolower(sub("^[A-Za-z]{1,3}_", "", x)); nchar(code) >= 4 && code != tolower(x) && sum(startsWith(low, code)) == 1L }
    pl <- as.character(T$placement); pl <- unique(pl[grepl("^(stem|crown|mrca):", pl)])
    tm_ <- unique(unlist(strsplit(sub("^[a-z]+:", "", pl), ",", fixed = TRUE)))
    bad <- tm_[!vapply(tm_, term_ok, TRUE)]
    if (length(bad)) f <- c(f, sprintf("%d stem:/mrca:/crown: anchors are neither a tip nor a clade (e.g. %s)", length(bad), bad[1]))
    az <- zip_text(fzip, file.path(id, "anchors.csv"))
    if (length(az)) { an <- tryCatch(read.csv(text = az, colClasses = "character"), error = function(e) NULL)
      if (!is.null(an) && all(c("tree_id", "tip") %in% names(an))) {
        on <- which(ttree >= 0 & ttip >= 0); tk <- paste(vapply(tr, function(x) as.character(x$id), "")[ttree[on] + 1], vapply(on, function(i) tipsOf[[ttree[i] + 1]][ttip[i] + 1], ""))
        hit <- on[tk %in% paste(an$tree_id, an$tip)]
        if (length(hit)) f <- c(f, sprintf("%d anchor tips of anchors.csv carry a taxon (e.g. %s)", length(hit), T$taxon[hit[1]])) } }
    lz <- zip_text(fzip, file.path(id, "links.csv"))
    if (length(lz) > 1) { lk <- tryCatch(read.csv(text = lz, colClasses = "character", na.strings = "", comment.char = ""), error = function(e) NULL)
      if (!is.null(lk)) { w0 <- suppressWarnings(as.numeric(lk$weight)); n0 <- suppressWarnings(as.numeric(lk$n_records))
        # n_records decides when present (a weight can be a count of something else, e.g. hosts with traces); weight only where n_records is absent
        z <- if (length(n0)) ifelse(is.na(n0), w0 == 0, n0 == 0) else w0 == 0
        if (any(z, na.rm = TRUE)) f <- c(f, sprintf("%d link rows have frequency (n_records, or weight where n_records is absent) 0", sum(z, na.rm = TRUE))) } }
  }
  verdict(id, "placement_anchors_freq", f)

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
      b <- gt[i] + 1; while (!is.na(tbase[b]) && tbase[b] %in% tid_all) b <- match(tbase[b], tid_all)   # published root of the graft tree
      own <- unique(as.character(T$side[ttree == b - 1 & ttip >= 0]))
      if (length(own) && !as.character(T$side[i]) %in% own) f <- c(f, sprintf("taxon %s (side %s) is grafted onto %s, the tree of side %s", T$taxon[i], T$side[i], tid_all[gt[i] + 1], paste(own, collapse = "/")))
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
  if (any(grepl("posterior\\.tre\\.gz$", zm))) f <- c(f, "the zip contains a posterior file (posteriors are release assets)")
  collk <- which(grepl("_collapsed$", tid_all))
  if (length(collk)) need <- c(need, file.path(id, "collapse.csv"))
  if (length(setdiff(need, zm))) f <- c(f, sprintf("zip lacks %s", paste(head(setdiff(need, zm), 3), collapse = ", ")))
  for (k in c(deriv, collk)) { x <- tr[[k]]
    if (!is.null(x$posterior)) {                       # the posterior is a release asset: line count of the staged file
      pf <- if (is.na(REL_DIR)) NA_character_ else file.path(REL_DIR, basename(as.character(x$posterior$url)))
      if (is.na(pf) || !file.exists(pf)) f <- c(f, sprintf("tree %s: posterior asset is not staged", tid_all[k]))
      else { nl <- as.integer(system(sprintf("gzip -dc %s | wc -l", shQuote(pf)), intern = TRUE)); if (!identical(nl, as.integer(x$posterior$n_samples))) f <- c(f, sprintf("tree %s: posterior has %s lines, n_samples=%s", tid_all[k], nl, x$posterior$n_samples)) }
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
  # the export's README rule (export.R readme_says_standin): the backticked tree id followed in the same clause by a stand-in word
  rdl <- { rf <- file.path(Sys.getenv("HYRAX_STAGED", "model/views"), id, "README.md"); if (file.exists(rf)) readLines(rf, warn = FALSE, encoding = "UTF-8") else character() }
  hit <- hit | vapply(tr, function(x) { i <- as.character(x$id); any(grepl(paste0("`", gsub("([.|()\\^{}+$*?\\[\\]\\\\])", "\\\\\\1", i), "`[^.;]{0,80}(?i:stand-in|re-?scaled|re-?dated|made ultrametric)"), rdl, perl = TRUE)) }, NA)
  # the export's taxa rule (export.R stand_in_trees): a tree with a taxon on the tip of a stand-in (non-exact `match`, or stand_in TRUE)
  tx_ <- tryCatch(read.csv(file.path(Sys.getenv("HYRAX_STAGED", "model/views"), id, "taxa.csv"), colClasses = "character", na.strings = "", check.names = FALSE), error = function(e) NULL)
  si_tr <- if (is.null(tx_)) character() else unique(tx_$tree_id[!is.na(tx_$tree_id) & !is.na(tx_$tip) &
             ((if ("match" %in% names(tx_)) !is.na(tx_$match) & !tx_$match %in% c("exact", "synonym", "spelling") else FALSE) | (if ("stand_in" %in% names(tx_)) tx_$stand_in %in% "TRUE" else FALSE))])
  hit <- hit | vapply(tr, function(x) as.character(x$id) %in% si_tr, NA)
  want <- vapply(tr, function(x) as.character(x$id), "")[hit | role %in% c("grafted", "scaffold")]   # grafted and scaffold trees are always flagged
  have <- vapply(s$stand_in, function(x) as.character(x$tree_id), "")
  if (length(setdiff(want, have))) f <- c(f, paste("stand-in text but not flagged:", paste(setdiff(want, have), collapse = ",")))
  if (length(setdiff(have, want))) f <- c(f, paste("flagged but no stand-in text:", paste(setdiff(have, want), collapse = ",")))
  verdict(id, "flags_stand_in", f)

  # ---- 7. vocabularies: evidence and normalized interaction type -------------------------------------------------
  f <- character()
  ev <- as.character(d$dict$evidence); eo <- as.character(idx$evidence_order)
  if (length(setdiff(ev, eo))) f <- c(f, sprintf("evidence outside the vocabulary (index evidence_order): %s", paste(setdiff(ev, eo), collapse = ", ")))
  if (length(setdiff(names(s$evidence), eo))) f <- c(f, sprintf("index evidence outside the vocabulary: %s", paste(setdiff(names(s$evidence), eo), collapse = ", ")))
  verdict(id, "evidence_vocab", f)
  f <- character()
  raw <- as.character(d$dict$interaction); ityp <- as.character(d$dict$interaction_type)
  if (nL && length(raw) && length(ityp)) {
    got <- ityp[as.integer(L$interaction_type) + 1]; wantt <- imap_type(id, raw[as.integer(L$interaction) + 1])
    nomap <- unique(raw[as.integer(L$interaction) + 1][is.na(wantt)])
    if (length(nomap)) f <- c(f, sprintf("raw interaction with no row in metaweb/interaction_map.csv: %s", paste(nomap, collapse = ", ")))
    if (any(!is.na(wantt) & got != wantt)) f <- c(f, sprintf("interaction_type differs from the map for %d links", sum(!is.na(wantt) & got != wantt)))
    if (any(ityp == "unmapped")) f <- c(f, "interaction_type unmapped")
  }
  verdict(id, "interaction_type", f)

  # ---- 8. zip text: WHICH_TREE.md agrees with the variants; tree sources are cited; links.csv carries interaction_type ------------------
  if (file.exists(fzip)) {
    f <- character()
    wt <- zip_text(fzip, file.path(id, "WHICH_TREE.md")); wtt <- paste(wt, collapse = "\n")
    heads <- c(published = "Published", collapsed = "Collapsed", grafted = "Grafted", scaffold = "Taxon tree")
    for (v in names(heads)) {
      line <- grep(sprintf("^- \\*\\*%s\\*\\* \\(", heads[[v]]), wt, value = TRUE); tv_ <- Filter(function(x) identical(as.character(x$variant), v), s$tree_variants)
      if (length(tv_) != (length(line) > 0)) f <- c(f, sprintf("WHICH_TREE.md %s the %s variant but the set %s it", if (length(line)) "describes" else "omits", v, if (length(tv_)) "has" else "lacks"))
      else if (length(tv_)) for (sd in names(tv_[[1]]$graft_fraction_by_side)) { fr <- num1(tv_[[1]]$graft_fraction_by_side[[sd]])
        if (!is.na(fr) && !grepl(sprintf("side %s %.1f%%", sd, 100 * fr), paste(line, collapse = " "), fixed = TRUE)) f <- c(f, sprintf("WHICH_TREE.md %s graft fraction differs from index (side %s %.1f%%)", v, sd, 100 * fr)) }
    }
    si_ <- have[vdir[match(have, tid_all)] %in% c("published", "collapsed")]
    bgp <- any(vapply(Filter(function(x) x$variant %in% c("published", "collapsed"), s$tree_variants), function(x) any(unlist(x$graft_fraction_by_side) > 0, na.rm = TRUE), TRUE))
    chk <- function(cond, txt, what) if (cond != grepl(txt, wtt, fixed = TRUE)) f <<- c(f, sprintf("WHICH_TREE.md %s '%s'", if (cond) "lacks" else "has", what))
    chk(length(deriv) > 0 && "published" %in% vdir, "Always run a grafted analysis next to the published-tree analysis", "grafted-analysis advice")
    chk(length(deriv) > 0 && !"published" %in% vdir, "This set has no published tree: report which", "no-published-tree advice")
    chk(length(deriv) == 0, if (!length(tr)) "This dataset has no tree" else "This set has no grafted or taxon-tree variant", "no-graft statement")   # a treeless set states it has no tree at all
    chk(length(deriv) > 0, "Validation of the grafted and scaffold trees", "validation section")
    chk(length(si_) > 0, "Stand-in trees in this set", "stand-in note")
    pubw <- length(si_) == 0 && "published" %in% vdir
    if (pubw != any(vapply(c("as the source published them", "composite trees assembled from the sources named in `trees.csv`", "assembled or time-scaled for this archive", "with some tips added by the builder when it made the tree"), grepl, NA, x = wtt, fixed = TRUE))) f <- c(f, sprintf("WHICH_TREE.md %s 'published-as-source wording'", if (pubw) "lacks" else "has"))
    chk(bgp, "grafted or attached by the builder", "builder-graft note")
    verdict(id, "which_tree_text", f)
    f <- character()
    lz <- tryCatch(read.csv(text = paste(zip_text(fzip, file.path(id, "links.csv")), collapse = "\n"), colClasses = "character", na.strings = ""), error = function(e) NULL)
    if (is.null(lz) || !"interaction_type" %in% names(lz)) f <- c(f, "zip links.csv has no interaction_type column")
    else if (nrow(lz)) { m <- imap_type(id, lz$interaction); if (anyNA(m) || any(m != lz$interaction_type)) f <- c(f, "zip links.csv interaction_type differs from the map") }
    verdict(id, "zip_links_type", f)
    # tree sources of trees.csv cited in dataset.csv citation and CITATION.txt: fail for factory stages, warn for the free text of every other stage

    f <- character(); w <- character()
    zr <- function(n) tryCatch(read.csv(text = paste(zip_text(fzip, file.path(id, n)), collapse = "\n"), colClasses = "character", na.strings = "", check.names = FALSE), error = function(e) NULL)
    zl_ <- zr("links.csv"); zt_ <- zr("taxa.csv")     # every link of the zip resolves against the zip's taxa.csv, and links.csv has the rows of the set
    if (!is.null(zl_) && !is.null(zt_)) { nb <- sum(!(zl_$a %in% zt_$taxon) | !(zl_$b %in% zt_$taxon)); verdict(id, "zip_links_resolve", if (nb) sprintf("zip links.csv: %d links whose a or b is not in zip taxa.csv", nb) else character()) }
    tz <- tryCatch(read.csv(text = paste(zip_text(fzip, file.path(id, "trees.csv")), collapse = "\n"), colClasses = "character", na.strings = ""), error = function(e) NULL)
    dz <- tryCatch(read.csv(text = paste(zip_text(fzip, file.path(id, "dataset.csv")), collapse = "\n"), colClasses = "character", na.strings = ""), error = function(e) NULL)
    if (is.null(tz) || is.null(dz)) f <- c(f, "zip lacks a readable trees.csv or dataset.csv")
    else {
      cit <- paste(zip_text(fzip, file.path(id, "CITATION.txt")), collapse = "\n"); dcit <- dz$citation
      srcs <- unique(tz$source[!is.na(tz$source) & !grepl("^HYRAX export:", tz$source)])
      factory <- grepl("factory/build_webs.R", paste(dz$builder, dz$notes), fixed = TRUE)
      for (x in srcs) {
        miss <- if (!grepl(x, cit, fixed = TRUE)) "CITATION.txt"   # export.R appends every tree source to CITATION.txt (D3)
        if (!length(miss)) next
        msg <- sprintf("tree source not cited in %s: %s", paste(miss, collapse = " and "), substr(x, 1, 70))
        f <- c(f, msg)
      }
    }
    verdict(id, "tree_citations", f, w)
  }
}

# ---- name reconciliation (builders/lib_reconcile.R, methods/name-audit.md section 9) on store/staged/<id>: taxa.csv carries name_key / tip_key / match_method, reconcile_review.csv lists the refusals
# fail: two taxa of one side with one accepted GBIF key (unless listed as tree_split); a no-tip taxon whose accepted key equals a tip key of a published tree of its side (unless listed in the review);
#       a taxon on a tip of another kingdom. warn: per-side drift (share of tip-placed taxa not matched by exact name), key conflicts and ambiguous matches in the review.
suppressMessages({ library(data.table); source("builders/lib_reconcile.R") })
for (s in psets) {
  id <- s$id; dd <- file.path(Sys.getenv("HYRAX_STAGED", "model/views"), id); tf <- file.path(dd, "taxa.csv"); if (!file.exists(tf)) next
  tx <- as.data.table(read.csv(tf, colClasses = "character", na.strings = "", check.names = FALSE))
  if (!"name_key" %in% names(tx)) {
    bd <- tryCatch(read.csv(file.path(dd, "dataset.csv"), colClasses = "character", na.strings = "")$builder, error = function(e) NA_character_)
    if (isTRUE(grepl("migrate", bd))) add(id, "name_reconcile", "pass", "migrated ELEFANT input, not reconciled by design (must export byte for byte)")
    else add(id, "name_reconcile", "warn", "stage predates name reconciliation (no name_key column): rebuild it")
    next
  }
  rf <- file.path(dd, "reconcile_review.csv")
  if (!file.exists(rf)) { add(id, "name_reconcile", "fail", "taxa.csv has name_key but reconcile_review.csv is missing"); next }
  rr <- as.data.table(read.csv(rf, colClasses = "character", na.strings = "", check.names = FALSE)); f <- character(); w <- character()
  # duplicate accepted keys on one side
  dk <- tx[!is.na(name_key) & !taxon %chin% rr[reason %chin% c("tree_split", "lump_review"), taxon], .(taxon, side, name_key)]
  dup <- dk[, if (.N > 1L) .(taxa = paste(head(taxon, 3), collapse = " | ")), by = .(side, name_key)]
  if (nrow(dup)) f <- c(f, sprintf("%d accepted GBIF keys carried by several taxa of one side (e.g. %s)", nrow(dup), dup$taxa[1]))
  # a taxon on a tip of another kingdom
  xk <- rr[reason == "cross_kingdom_tip"]; if (nrow(xk)) f <- c(f, sprintf("%d taxa on a tip of another kingdom (e.g. %s on %s)", nrow(xk), xk$taxon[1], xk$tip[1]))
  # missed match: a taxon without a tip whose accepted key is the key of a published tip in its side's trees
  tm <- as.data.table(read.csv(file.path(dd, "trees.csv"), colClasses = "character", na.strings = "", check.names = FALSE)); tm <- tm[!grepl("_(grafted|scaffold)$", tree_id)]
  nt <- which(is.na(tx$tree_id) & !is.na(tx$name_key) & !tx$taxon %chin% rr$taxon)
  if (length(nt) && nrow(tm)) {
    pt_ <- if ("placement_tree" %in% names(tx)) tx$placement_tree else rep(NA_character_, nrow(tx)); gt_ <- if ("graft_tree_id" %in% names(tx)) tx$graft_tree_id else rep(NA_character_, nrow(tx))
    own <- fifelse(!is.na(pt_), pt_, sub("_(grafted|scaffold)$", "", gt_)); tx[, own_ := own]
    sidetr <- tx[, .(tree_id = unique(na.omit(c(tree_id, own_)))), by = side][tree_id %chin% tm$tree_id]
    TT <- rbindlist(lapply(unique(sidetr$tree_id), function(t) data.table(tree_id = t, tip = read.tree(file.path(dd, tm$file[match(t, tm$tree_id)]))$tip.label)))
    tk <- rec_tip_keys(TT$tip); TT[, `:=`(tkey = tk$ak, tking = tk$kingdom, trank = rec_class(tk$rank))]; TT <- TT[!is.na(tkey)]
    K <- rec_taxon_keys(tx[nt]); N <- data.table(taxon = tx$taxon[nt], side = tx$side[nt], own = own[nt], nk = K$ak, nking = K$kingdom, nrank = rec_class(K$rank))[!is.na(nk)]
    M <- merge(N, TT, by.x = "nk", by.y = "tkey", allow.cartesian = TRUE); M <- M[nrank == trank & (is.na(nking) | is.na(tking) | nking == tking)]
    M <- M[is.na(own) | own == tree_id]; M <- merge(M, sidetr, by = c("side", "tree_id"))
    if (nrow(M)) f <- c(f, sprintf("%d taxa with the accepted key of a tip of their tree but no tip (e.g. %s -> %s)", uniqueN(M$taxon), M$taxon[1], M$tip[1]))
  }
  # drift per side
  pl <- tx[!is.na(tree_id)]
  if (nrow(pl)) for (sd in sort(unique(pl$side))) { p <- pl[side == sd]; ne <- p[match_method != "exact" | is.na(match_method)]
    if (nrow(ne) / nrow(p) > 0.05) w <- c(w, sprintf("side %s: %.1f%% of %d tip-placed taxa not matched by exact name (%s)", sd, 100 * nrow(ne) / nrow(p), nrow(p), paste(names(table(ne$match_method)), table(ne$match_method), sep = " ", collapse = ", "))) }
  kc <- rr[reason %in% c("key_conflict", "ambiguous_tips", "homonym_refused", "cross_kingdom_refused")]
  if (nrow(kc)) w <- c(w, sprintf("%d review rows: %s", nrow(kc), paste(names(table(kc$reason)), table(kc$reason), sep = " ", collapse = ", ")))
  verdict(id, "name_reconcile", f, w)
}

# ---- overlaps (M5): the sets that share interactions with a set, from index.json. A pair is listed with the same count from both sides: when B is not
# in A's list but A is in B's, A's count is at most the smallest of B's list (B keeps its top five). Sets are published sets, never the set itself.
f <- character()
{
  sid_ <- vapply(sets, function(s) as.character(s$id), ""); ovl <- setNames(lapply(sets, function(s) s$overlaps), sid_)
  for (a in names(ovl)) { o <- ovl[[a]]; if (is.null(o)) next
    top <- o$top; ids <- vapply(top, function(x) as.character(x$id), ""); cnt <- vapply(top, function(x) num1(x$shared_interactions), 0)
    if (length(ids) > num1(o$n_sets)) f <- c(f, sprintf("%s lists %d overlaps of %s", a, length(ids), o$n_sets))
    if (anyDuplicated(ids) || a %in% ids || !all(ids %in% sid_)) f <- c(f, sprintf("%s overlaps name itself, a duplicate or an unknown set", a))
    if (length(cnt) && (any(cnt < 1) || is.unsorted(rev(cnt)))) f <- c(f, sprintf("%s overlaps are not sorted by shared interactions (or below 1)", a))
    for (k in seq_along(ids)) { b <- ids[k]; ob <- ovl[[b]]; if (is.null(ob) || is.null(ob$top)) next
      ib <- vapply(ob$top, function(x) as.character(x$id), ""); cb <- vapply(ob$top, function(x) num1(x$shared_interactions), 0)
      if (a %in% ib) { if (cb[match(a, ib)] != cnt[k]) f <- c(f, sprintf("overlap %s / %s: %s from one side, %s from the other", a, b, cnt[k], cb[match(a, ib)])) }
      else if (length(cb) >= 5L && cnt[k] > min(cb)) f <- c(f, sprintf("overlap %s lists %s (%s), but %s lists five sets with at most %s and not %s", a, b, cnt[k], b, min(cb), a))
      else if (length(cb) < 5L && num1(ob$n_sets) == length(cb)) f <- c(f, sprintf("overlap %s lists %s but %s lists no %s", a, b, b, a)) } }
}
if (any(vapply(sets, function(s) !is.null(s$overlaps), TRUE))) verdict("(index)", "overlaps_symmetric", f)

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

# ---- metaweb tables (data/metaweb/, copied from metaweb/out/ by export.R) -------------------------------------------------------
MW <- file.path(DATA, "metaweb")
if (!dir.exists(MW)) { add("(metaweb)", "metaweb_tables", "warn", "no data/metaweb")
} else {
  f <- character(); w <- character()
  mf <- list.files(MW, full.names = TRUE)
  big <- basename(mf)[file.size(mf) >= 100e6]; if (length(big)) f <- c(f, paste("100 MB or more:", paste(big, collapse = ", ")))
  if (any(grepl("\\.tmp", basename(mf)))) f <- c(f, "a .tmp file was copied")
  for (n in c("taxa", "links", "sources", "stage_taxa")) if (!file.exists(file.path(MW, paste0(n, ".parquet"))) && !length(list.files(MW, paste0("^", n, "\\.part[0-9]+\\.parquet$")))) f <- c(f, paste0(n, ".parquet is missing"))
  for (n in c("LICENCE.txt", "sources.csv", "counts.json")) if (!file.exists(file.path(MW, n))) f <- c(f, paste(n, "is missing"))
  if (!length(f) && file.exists(file.path(MW, "links.parquet")) && nzchar(Sys.which("duckdb"))) {
    q <- function(sql) read.csv(text = system2("duckdb", c("-no-agent", "-csv", "-c", shQuote(sql)), stdout = TRUE), stringsAsFactors = FALSE)
    src <- read.csv(file.path(MW, "sources.csv"), stringsAsFactors = FALSE, colClasses = "character")
    src <- src[src$stage_id != "inferred_globi", , drop = FALSE]   # the model-predicted pseudo-stage is no set: it is checked by metaweb/check.R
    ix <- setNames(lapply(sets, function(s) s), vapply(sets, function(s) as.character(s$id), ""))
    # A metaweb frozen at an earlier release (index.json frozen_products, verified byte for byte by export.R against its manifest) is not
    # expected to match this release's sets: comparisons with index.json become warnings; its internal consistency still fails hard.
    fz <- idx$frozen_products$metaweb$as_of; frozen <- !is.null(fz) && nzchar(fz)
    f_ix <- character()   # findings that compare the metaweb with this release's index
    if (!setequal(src$stage_id, names(ix))) f_ix <- c(f_ix, sprintf("sources and index differ in sets: %s", paste(head(c(setdiff(src$stage_id, names(ix)), setdiff(names(ix), src$stage_id)), 4), collapse = ", ")))
    ib <- vapply(src$stage_id, function(i) if (is.null(ix[[i]])) NA_character_ else as.character(ix[[i]]$basis), "")
    if (any(src$basis != ib, na.rm = TRUE)) f_ix <- c(f_ix, sprintf("sources.basis differs from index.json basis for %s", paste(head(src$stage_id[which(src$basis != ib)], 4), collapse = ", ")))
    lk <- q(sprintf("select stage_id, count(*) n, min(licence_basis) lb_min, max(licence_basis) lb_max from '%s' where not inferred group by 1", file.path(MW, "links.parquet")))
    ic <- vapply(names(ix), function(i) as.numeric(ix[[i]]$counts$links), 0)
    if (length(setdiff(lk$stage_id, names(ix)))) f_ix <- c(f_ix, sprintf("link rows name stages that are not in index.json: %s", paste(head(setdiff(lk$stage_id, names(ix)), 4), collapse = ", ")))
    if (sum(lk$n) != sum(ic)) f_ix <- c(f_ix, sprintf("metaweb links %s differ from the sum of the stage link counts in index.json %s", sum(lk$n), sum(ic)))
    have <- setNames(lk$n, lk$stage_id); have <- have[match(names(ix), names(have))]; have[is.na(have)] <- 0
    if (any(have != ic)) { b <- names(ix)[which(have != ic)]; f_ix <- c(f_ix, sprintf("metaweb links per stage differ from counts.links: %s", paste(head(sprintf("%s (%s vs %s)", b, have[b], ic[b]), 4), collapse = "; "))) }
    if (any(as.numeric(src$n_links) != ic[src$stage_id], na.rm = TRUE)) f_ix <- c(f_ix, "sources.n_links differs from index counts.links")
    if (frozen) w <- c(w, if (length(f_ix)) paste0("frozen as of ", fz, " (expected drift from this release's sets): ", paste(f_ix, collapse = " | "))) else f <- c(f, f_ix)
    cj <- fromJSON(file.path(MW, "counts.json"), simplifyVector = FALSE)
    if (sum(as.numeric(src$n_links)) != as.numeric(cj$links) || sum(lk$n) != as.numeric(cj$links)) f <- c(f, sprintf("links total: sources %s, parquet %s, counts.json %s", sum(as.numeric(src$n_links)), sum(lk$n), cj$links))
    bad <- lk[lk$lb_min != lk$lb_max | lk$lb_min != ib[lk$stage_id], ]
    if (nrow(bad)) f <- c(f, sprintf("licence_basis of the link rows differs from the stage basis: %s", paste(head(bad$stage_id, 4), collapse = ", ")))
    lt <- paste(readLines(file.path(MW, "LICENCE.txt"), warn = FALSE), collapse = "\n")
    if (!grepl("NOT offered under an open licence", lt, fixed = TRUE) || !grepl("pass through", lt, fixed = TRUE) || !grepl("https://github.com/gvdr/hyrax-data/issues", lt, fixed = TRUE)) f <- c(f, "metaweb LICENCE.txt lacks the non-commercial or the removal statement")
  } else if (!nzchar(Sys.which("duckdb"))) w <- c(w, "duckdb not found: row counts of links.parquet not checked")
  verdict("(metaweb)", "metaweb_tables", f, w)
}

# ---- metatree product (data/metatree/, copied verbatim from metatree/out/ by export.R) ---------------------------------------------------
MT <- file.path(DATA, "metatree")
prod <- Filter(function(p) identical(as.character(p$id), "metatree"), idx$products)
if (!dir.exists(MT) && !length(prod)) { add("(metatree)", "metatree_product", "warn", "no data/metatree")
} else {
  f <- character(); w <- character()
  if (!length(prod)) f <- c(f, "data/metatree exists but index.json has no metatree product") else if (!dir.exists(MT)) f <- c(f, "index.json lists the metatree but data/metatree is missing")
  else {
    p <- prod[[1]]; mf <- sort(list.files(MT, recursive = TRUE), method = "radix")
    listed <- vapply(p$files, function(x) as.character(x$path), "")
    host <- vapply(p$files, function(x) as.character(x$host), "")
    at <- function(f) if (host[match(f, listed)] == "release") file.path(REL_DIR, paste0("metatree-", gsub("/", "--", f))) else file.path(MT, f)   # where a listed file is kept
    if (!identical(sort(listed[host == "pages"], method = "radix"), mf)) f <- c(f, "index.json file list differs from data/metatree")
    else if (any(host == "release" & !file.exists(vapply(listed, at, "")))) f <- c(f, "a metatree file hosted on the release is not staged")
    else {
      mf <- sort(listed, method = "radix"); loc <- vapply(mf, at, "")
      sz <- file.size(loc); if (any(sz >= 100e6)) f <- c(f, paste("100 MB or more:", paste(mf[sz >= 100e6], collapse = ", ")))
      md <- unname(tools::md5sum(loc))
      if (!identical(md, vapply(p$files[match(mf, listed)], function(x) as.character(x$md5), ""))) f <- c(f, "md5 in index.json differs from the files")
      if (!identical(as.numeric(sz), vapply(p$files[match(mf, listed)], function(x) as.numeric(x$bytes), 0))) f <- c(f, "sizes in index.json differ from the files")
      if (file.exists("metatree/out/clades.csv") && any(mf != "summary.json" & is.na(match(mf, list.files("metatree/out", recursive = TRUE)))))
        f <- c(f, "a published file is not in metatree/out")
      else { src <- file.path("metatree/out", mf); ok <- file.exists(src); if (any(ok) && !identical(md[ok], unname(tools::md5sum(src[ok])))) w <- c(w, "data/metatree differs from metatree/out (rebuilt since the export)") }
      if (any(host == "release" & !startsWith(vapply(p$files[match(mf, listed)], function(x) as.character(nz(x$url)), ""), "https://github.com/gvdr/hyrax-data/releases/download/"))) f <- c(f, "a release-hosted metatree file has no release URL")
      for (n in c("README.md", "provenance.json", "metatree_reference.tre", "tips.csv.gz", "clades.csv", "join_nodes.csv", "validation.csv", "draws.csv"))
        if (!n %in% mf) f <- c(f, paste(n, "is missing"))
      parts <- sprintf("metatree_posterior_part%dof4.tre.gz", 1:4); if (!all(parts %in% mf)) f <- c(f, "posterior parts are missing")
      if (!length(f)) {
        rt <- read.tree(file.path(MT, "metatree_reference.tre")); tp <- read.csv(gzfile(file.path(MT, "tips.csv.gz")), stringsAsFactors = FALSE, na.strings = "")
        if (anyDuplicated(rt$tip.label) || anyDuplicated(tp$tip) || !setequal(rt$tip.label, tp$tip) || nrow(tp) != Ntip(rt)) f <- c(f, "reference tips differ from tips.csv.gz, or are duplicated")
        jn <- read.csv(file.path(MT, "join_nodes.csv"), stringsAsFactors = FALSE)
        if (any(is.na(jn$status) | !nzchar(jn$status)) || !all(grepl("secondary calibration", jn$dating))) f <- c(f, "a join node lacks a status or the 'secondary calibration' label")
        nl <- vapply(parts, function(x) as.integer(system(sprintf("gzip -dc %s | wc -l", shQuote(at(x))), intern = TRUE)), 0L)
        if (sum(nl) != 100L) f <- c(f, sprintf("the posterior has %d lines in 4 files, not 100", sum(nl)))
        va <- read.csv(file.path(MT, "validation.csv"), stringsAsFactors = FALSE)
        miss <- setdiff(c("crown_vs_source", "crown_vs_delrisco", "join_vs_delrisco", "join_vs_ttol", "join_vs_independent", "error_model_delrisco_vs_clade", "tips_by_source", "integrity", "conflict"), as.character(unlist(va[1])))
        if (length(miss)) f <- c(f, paste("validation.csv lacks sections:", paste(miss, collapse = ", ")))
        if (as.numeric(p$counts$tips) != Ntip(rt) || as.numeric(p$counts$draws) != 100) f <- c(f, "product counts differ from the reference tree or the posterior")
      }
    }
  }
  verdict("(metatree)", "metatree_product", f, w)
}

# ---- release assets and Pages size ---------------------------------------------------------------------------------------------------
f <- character()
if (is.null(AS)) { add("(assets)", "release_assets", "warn", "no assets.json")
} else {
  base <- as.character(AS$base_url)
  if (!startsWith(base, "https://github.com/gvdr/hyrax-data/releases/download/") || !endsWith(base, paste0(AS$version, "/"))) f <- c(f, "assets.json base_url is not the release URL of its version")
  if (!grepl("^data-[0-9]{8}$|^[A-Za-z0-9._-]+$", AS$version)) f <- c(f, "assets.json version is malformed")
  for (a in AS$assets) {
    fp <- file.path(REL_DIR, a$file)
    if (!file.exists(fp)) { f <- c(f, paste("asset not staged locally:", a$file)); next }
    if (file.size(fp) != as.numeric(a$size)) f <- c(f, paste("asset size differs:", a$file))
    h <- sub(" .*$", "", system2("sha256sum", shQuote(fp), stdout = TRUE)); if (!identical(h, as.character(a$sha256))) f <- c(f, paste("asset sha256 differs:", a$file))
    if (!identical(as.character(a$url), paste0(base, a$file))) f <- c(f, paste("asset url is not base_url + file:", a$file))
  }
  an <- vapply(AS$assets, function(a) as.character(a$file), ""); if (anyDuplicated(an)) f <- c(f, "duplicated asset names")
  extra <- setdiff(list.files(REL_DIR), an); if (length(extra)) f <- c(f, paste("staged files not in the manifest:", paste(head(extra, 3), collapse = ", ")))
  for (s in sets) if (isTRUE(s$open)) {
    rel <- identical(as.character(s$download_host), "release"); z <- paste0(s$id, ".zip")
    if (rel && !identical(as.character(s$download), paste0(base, z))) f <- c(f, sprintf("%s: download is not the manifest URL", s$id))
    if (rel && !z %in% an) f <- c(f, sprintf("%s: release zip missing from the manifest", s$id))
    if (!rel && z %in% an) f <- c(f, sprintf("%s: zip is in the manifest but the index says it is on Pages", s$id))
    if (!rel && !identical(as.character(s$download), paste0("data/download/", z))) f <- c(f, sprintf("%s: download path", s$id))
    if (!rel && !identical(s$download_host, "pages")) f <- c(f, sprintf("%s: download_host", s$id))
  }
}
allf <- list.files("site", recursive = TRUE, full.names = TRUE, include.dirs = FALSE); allf <- allf[!grepl("^site/release-assets/", allf)]
if (any(grepl("posterior.*\\.tre\\.gz$", allf))) f <- c(f, "a posterior file is on Pages (site/ outside release-assets)")
if (!is.null(AS)) {
  an2 <- vapply(AS$assets, function(a) as.character(a$file), ""); kd <- vapply(AS$assets, function(a) as.character(a$kind), "")
  for (s in psets) if (isTRUE(s$open) && file.exists(file.path(DATA, "sets", paste0(s$id, ".json")))) {      # per set: only the listed ones with --only
    d0 <- rd(file.path(DATA, "sets", paste0(s$id, ".json")))
    for (x in d0$trees) {
      sp <- file.path(Sys.getenv("HYRAX_STAGED", "model/views"), s$id, "trees.csv"); coll <- grepl("_collapsed$", as.character(x$id))
      if (is.null(x$posterior)) next
      want <- paste0(s$id, "--", as.character(x$variant), "--", as.character(x$id), ".posterior.tre.gz")
      if (!identical(as.character(x$posterior$host), "release") || !identical(as.character(x$posterior$url), paste0(as.character(AS$base_url), want)) || !want %in% an2)
        f <- c(f, sprintf("%s: posterior of %s has no manifest entry %s", s$id, x$id, want))
    }
    sr <- if (file.exists(file.path(Sys.getenv("HYRAX_STAGED", "model/views"), s$id, "trees.csv"))) read.csv(file.path(Sys.getenv("HYRAX_STAGED", "model/views"), s$id, "trees.csv"), stringsAsFactors = FALSE, colClasses = "character") else NULL
    if (!is.null(sr)) for (k in which(!is.na(sr$posterior) & nzchar(sr$posterior))) {
      tx <- Filter(function(x) identical(as.character(x$id), sr$tree_id[k]), d0$trees)
      if (!length(tx) || is.null(tx[[1]]$posterior)) f <- c(f, sprintf("%s: stage posterior of %s is not in the set file", s$id, sr$tree_id[k]))
    }
    # POSTERIORS.md of the zip against the manifest
    mine <- an2[kd == "posterior" & vapply(AS$assets, function(a) identical(as.character(a$id), as.character(s$id)), TRUE)]
    zp <- zip_file(s$id)
    if (length(mine) && file.exists(zp)) {
      pm <- zip_text(zp, file.path(s$id, "POSTERIORS.md")); prow <- strsplit(pm[grepl("^\\| `", pm)], " \\| ", perl = TRUE)
      lf <- vapply(prow, function(r) sub("^\\| `|`$", "", r[1]), ""); lf <- sub("`$", "", lf)
      if (!length(pm)) f <- c(f, sprintf("%s: zip has no POSTERIORS.md", s$id))
      else if (!setequal(lf, mine)) f <- c(f, sprintf("%s: POSTERIORS.md lists different files than the manifest", s$id))
      else for (r in prow) { fn <- sub("`$", "", sub("^\\| `", "", r[1])); a <- AS$assets[[match(fn, an2)]]
        if (!identical(trimws(sub(" \\|$", "", r[7])), as.character(a$url)) || !identical(trimws(r[6]), as.character(a$sha256)) || !identical(trimws(r[5]), as.character(a$size)) && as.numeric(r[5]) != as.numeric(a$size))
          f <- c(f, sprintf("%s: POSTERIORS.md row of %s differs from the manifest", s$id, fn)) }
    } else if (length(mine) && !file.exists(zp)) f <- c(f, sprintf("%s: zip not found for POSTERIORS.md", s$id))
  }
}
bigf <- allf[file.size(allf) > 50e6]; if (length(bigf)) f <- c(f, paste("over 50 MB on Pages:", paste(sprintf("%s (%.0f MB)", bigf, file.size(bigf) / 1e6), collapse = ", ")))
dsz <- sum(file.size(list.files(DATA, recursive = TRUE, full.names = TRUE))); if (dsz >= PAGES_LIMIT) f <- c(f, sprintf("site/data is %.0f MB (limit %.0f MB)", dsz / 1e6, PAGES_LIMIT / 1e6))
if (!is.null(AS) || length(f)) verdict("(assets)", "release_assets", f)

# ---- hero.json (site/build/hero.R): the hero visualisation data ---------------------------------------------------------------------------
HJ <- file.path(DATA, "hero.json")
if (!file.exists(HJ)) { add("(hero)", "hero_json", if (file.exists("site/build/hero.R")) "fail" else "warn", if (file.exists("site/build/hero.R")) "hero.json is missing" else "no hero.json (site/build/hero.R not written yet)")
} else {
  f <- character()
  if (file.size(HJ) > 2e6) f <- c(f, sprintf("hero.json is %.2f MB (limit 2 MB)", file.size(HJ) / 1e6))
  h <- fromJSON(HJ, simplifyVector = TRUE)
  L <- length(h$leaves$name)
  ea <- as.numeric(h$edges$a); eb <- as.numeric(h$edges$b)
  isint <- function(x, lo, hi) !anyNA(x) && all(x == round(x) & x >= lo & x <= hi)
  if (!L) f <- c(f, "no leaves")
  if (!isint(ea, 0, L - 1) || !isint(eb, 0, L - 1) || length(ea) != length(eb)) f <- c(f, "edge ends are not leaf indices in 0..L-1")
  else { if (any(ea >= eb)) f <- c(f, "an edge has a >= b"); if (anyDuplicated(paste(ea, eb))) f <- c(f, "duplicated (a, b) edge pairs") }
  par <- as.numeric(h$nodes$parent)
  if (length(par) != length(h$nodes$h)) f <- c(f, "nodes$parent and nodes$h differ in length")
  else {
    if (length(par) < L || any(par[seq_len(L)] < L)) f <- c(f, "the first L nodes are not leaves with an internal parent (parent >= L)")
    if (sum(par == -1) != 1) f <- c(f, sprintf("%d nodes with parent -1 (one root expected)", sum(par == -1)))
  }
  ne <- length(ea); placed <- 0
  types <- if (is.data.frame(h$types)) split(h$types, seq_len(nrow(h$types))) else h$types
  for (k in seq_along(types)) { ty <- types[[k]]; e <- unlist(ty$edge); nn <- unlist(ty$n); ag <- unlist(ty$age)
    if (length(e) && !isint(as.numeric(e), 0, ne - 1)) f <- c(f, sprintf("types[[%d]]: edge index outside 0..%d", k, ne - 1))
    if (!(length(e) == length(nn) && length(nn) == length(ag))) f <- c(f, sprintf("types[[%d]]: edge, n and age differ in length", k))
    placed <- placed + sum(as.numeric(nn)) }
  placed <- placed + sum(as.numeric(h$leaves$within))
  cn <- h$counts; mwj <- file.path("metaweb/out", "counts.json")
  if (!identical(as.numeric(placed), as.numeric(cn$links_placed))) f <- c(f, sprintf("placed links: types + leaves$within = %s, counts$links_placed = %s", placed, cn$links_placed))
  if (as.numeric(cn$links_placed) + as.numeric(cn$links_unplaced) != as.numeric(cn$links_metaweb)) f <- c(f, "links_placed + links_unplaced != links_metaweb")
  if (file.exists(mwj)) { tl <- as.numeric(fromJSON(mwj)$links); if (as.numeric(cn$links_metaweb) != tl) f <- c(f, sprintf("links_metaweb %s != metaweb counts.json links %s", cn$links_metaweb, tl)) }
  else f <- c(f, "metaweb/out/counts.json not found")
  verdict("(hero)", "hero_json", f)
  # the overview draws rasters, not curves (site/build/hero-raster.mjs): they must belong to this hero.json, and every state and hovered clade must have its image
  w <- character()
  HM <- "site/assets/hero/meta.json"
  if (!file.exists(HM)) w <- "assets/hero/meta.json is missing (Rscript site/build/hero.R)"
  else {
    m <- fromJSON(HM, simplifyVector = FALSE); hj <- fromJSON(HJ, simplifyVector = FALSE)
    if (!identical(m$counts, hj$counts)) w <- c(w, "assets/hero/meta.json does not match data/hero.json (run site/build/hero.R, then node site/build/hero-raster.mjs)")
    missing <- character()
    for (res in c("1x", "2x")) for (si in seq_along(m$partners)) for (spot in c("", "-spot")) {
      key <- paste0(if (si == 1L) "all" else paste0("t", si - 2L), spot)
      has <- which(vapply(m$partners[[si]], function(p) p$total > 0, NA)) - 1L
      need <- file.path("site/assets/hero", res, paste0(c(key, paste0(key, "-c", has)), ".webp"))
      missing <- c(missing, need[!file.exists(need)])
    }
    if (!file.exists("site/assets/img/hero.webp")) missing <- c(missing, "site/assets/img/hero.webp")
    if (length(missing)) w <- c(w, sprintf("%d hero raster(s) missing, first %s (node site/build/hero-raster.mjs)", length(missing), missing[1]))
  }
  verdict("(hero)", "hero_rasters", warns = w)
}

# ---- reviews: index.json `review` of every set against site/build/reviews.json ------------------------------------------------------
f <- character()
STATUS <- c("unreviewed", "under_review", "reviewed", "needs_changes"); VERD <- c("accept", "minor", "changes")
derive_status <- function(rv) { cf <- vapply(rv, function(x) isTRUE(x$confirmed), TRUE)
  if (any(cf & vapply(rv, function(x) identical(nz(x$verdict), "changes") && identical(nz(x$state), "open"), TRUE))) "needs_changes"
  else if (any(cf)) "reviewed" else if (length(rv)) "under_review" else "unreviewed" }
for (s in sets) {
  r <- s$review
  if (is.null(r)) { f <- c(f, sprintf("%s has no review in index.json", s$id)); next }
  if (!isTRUE(nz(r$status) %in% STATUS)) { f <- c(f, sprintf("%s: review status %s outside the enum", s$id, paste(r$status, collapse = ""))); next }
  rv <- r$reviews; if (is.null(rv) || (is.character(rv) && !length(rv))) rv <- list()
  for (x in rv) {
    if (!is.null(x$verdict) && !is.na(x$verdict) && !x$verdict %in% VERD) f <- c(f, sprintf("%s: review #%s verdict %s outside the enum", s$id, x$number, x$verdict))
    if (!is.null(x$claimed_verdict) && !is.na(x$claimed_verdict) && !x$claimed_verdict %in% VERD) f <- c(f, sprintf("%s: review #%s claimed_verdict %s outside the enum", s$id, x$number, x$claimed_verdict))
  }
  if (!identical(derive_status(rv), r$status)) f <- c(f, sprintf("%s: status %s disagrees with its reviews (%s)", s$id, r$status, derive_status(rv)))
}
st_all <- vapply(sets, function(s) as.character(nz(s$review$status)), "")
rc <- unlist(idx$review_counts)
if (!identical(names(rc), STATUS) || any(as.numeric(rc) != vapply(STATUS, function(z) sum(st_all == z), 0))) f <- c(f, "index review_counts disagrees with the set statuses")
lvl <- "pass"
if (!file.exists("site/build/reviews.json")) { add("(index)", "reviews", if (length(f)) "fail" else "warn", paste(c(f, "no reviews.json"), collapse = "; ")); lvl <- NA
} else {
  rj <- fromJSON("site/build/reviews.json", simplifyVector = FALSE)
  extra <- setdiff(names(rj$sets), vapply(sets, function(s) as.character(s$id), ""))
  if (length(extra)) f <- c(f, paste("reviews.json has sets that are not in the index:", paste(extra, collapse = ", ")))
  if (length(rj$unmatched)) f <- c(f, paste("unmatched review issues:", paste(vapply(rj$unmatched, function(u) sprintf("#%s (%s: %s)", u$number, u$kind, u$set_id), ""), collapse = ", ")))
  for (s in sets) { e <- rj$sets[[s$id]]
    if (!is.null(e) && !identical(as.character(e$status), as.character(nz(s$review$status)))) f <- c(f, sprintf("%s: index review status differs from reviews.json", s$id)) }
}
if (!is.na(lvl)) verdict("(index)", "reviews", f)

rep_df <- do.call(rbind, rows)
if (!is.null(ONLY) && file.exists(OUT)) {      # --only: the rows of the sets that were not checked now come from the last report
  prev <- read.csv(OUT, stringsAsFactors = FALSE, na.strings = character())
  keep <- prev[!startsWith(prev$set, "(") & !prev$set %in% ONLY & prev$set %in% vapply(sets, function(s) as.character(s$id), ""), , drop = FALSE]
  cat(sprintf("--only: %d sets checked now, rows of %d other sets kept from the last report\n", length(psets), length(unique(keep$set))))
  rep_df <- rbind(rep_df, keep)
}
rep_df <- rep_df[order(rep_df$set, rep_df$check), ]
write.csv(rep_df, OUT, row.names = FALSE)
tab <- table(check = rep_df$check, level = factor(rep_df$level, c("pass", "warn", "fail")))
print(tab)
cat(sprintf("\n%d sets, %d results: %d pass, %d warn, %d fail -> %s\n", length(sets), nrow(rep_df),
            sum(rep_df$level == "pass"), sum(rep_df$level == "warn"), sum(rep_df$level == "fail"), OUT))
bad <- rep_df[rep_df$level == "fail", ]
if (nrow(bad)) { cat("\nFAILS\n"); for (i in seq_len(nrow(bad))) cat(sprintf("  %s | %s | %s\n", bad$set[i], bad$check[i], bad$detail[i])) }
quit(status = if (nrow(bad)) 1 else 0)
