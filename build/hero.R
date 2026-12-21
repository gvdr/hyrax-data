# Writes site/data/hero.json: the metatree cut at family level (one leaf per family), the metaweb links between those leaves, and the counts
# that tie them to the whole metaweb. The overview hero (assets/js/hero.js) draws it as a circular tree with edge-bundled links.
# Also writes site/assets/hero/meta.json (what the page reads) and site/build/hero-geom.bin (the bundled curves, a build input of the rasters
# in site/assets/hero/{1x,2x}/, made by site/build/hero-raster.mjs; see build/README.md).
# Run from datasets/:  Rscript site/build/hero.R      (export.R runs it after the metatree and metaweb are copied)
# Reads metatree/out/{metatree_reference.tre,tips.csv.gz,clades.csv} and metaweb/out/{taxa.csv,links.csv.gz,counts.json}; no random step.
# Deterministic: C-locale ordering, fixed rounding, no timestamps.
#
# How the pieces are made
#   Leaf   = one family. A tip gets its family from the GBIF name pass (tips.accepted_id -> metaweb taxa), else the tree's own family label,
#            else the family most tips of its genus have; a tip with none is grouped with the rest of its clade ("<clade> (unclassified)").
#            Only families that carry at least one metaweb link end become leaves, so every leaf has something to draw.
#   Tree   = the reference metatree pruned to one tip per leaf (the youngest, then the first by name). Branch lengths are kept, so
#            node ages are those of the metatree and a leaf stands at its tip's age (0 for living, older for extinct tips).
#   Link end -> leaf: the taxon is a metatree tip (accepted id), else its GBIF family is a leaf, else its genus is one of a leaf.
#            Links with an end that lands on no leaf are counted as unplaced and are not drawn.
#   Edge   = an unordered pair of leaves. Per type, its links are split by time unit (present, Holocene, Pleistocene, then each period): one (edge, n, age) entry each.
local({
  suppressMessages({ library(ape); library(jsonlite); library(data.table) })
  Sys.setlocale("LC_COLLATE", "C")
  setDTthreads(1)
  OUT <- "site/data/hero.json"
  MAX_BYTES <- 2e6
  stopifnot(file.exists("metatree/out/metatree_reference.tre"), file.exists("metaweb/out/links.csv.gz"), dir.exists("site/data"))
  zcat <- function(f, ...) fread(cmd = paste("gzip -dc", shQuote(f)), ...)

  # ---- inputs ---------------------------------------------------------------------------------------------------------------
  tips <- zcat("metatree/out/tips.csv.gz", select = c("tip", "clade", "age_ma", "family", "accepted_id"), colClasses = "character")
  tips[, age_ma := as.numeric(age_ma)]
  tx <- fread("metaweb/out/taxa.csv", select = c("mid", "family", "genus"), colClasses = "character", na.strings = "")
  lk <- zcat("metaweb/out/links.csv.gz", select = c("a", "b", "interaction", "age_ma", "inferred"), colClasses = list(character = c("a", "b", "interaction"), numeric = "age_ma"))
  lk <- lk[!(inferred %in% c(TRUE, "true", "TRUE"))][, inferred := NULL]   # model-predicted links are not part of counts.json links
  cl <- fread("metatree/out/clades.csv", select = c("clade", "label", "nested_in", "n_tips_in_metatree"), na.strings = "", colClasses = list(character = c("clade", "label", "nested_in")))
  mw_links <- fromJSON("metaweb/out/counts.json")$links
  stopifnot(nrow(lk) == mw_links, nrow(tips) == sum(cl$n_tips_in_metatree))
  tips[is.na(accepted_id) | accepted_id == "", accepted_id := NA_character_]

  # ---- 1. a family for every tip ------------------------------------------------------------------------------------------------
  ix <- match(tips$accepted_id, tx$mid)
  gfam <- tx$family[ix]
  tips[, fam := fifelse(!is.na(gfam), gfam, fifelse(!is.na(family) & family != "", family, NA_character_))]
  tips[, genus := sub("_.*$", "", tip)]
  # genus -> family: the family most tips of the genus have (ties: first in C order), from tips that have one
  gmap <- tips[!is.na(fam), .N, by = .(genus, fam)][order(genus, -N, fam)][, .SD[1], by = genus]
  tips[is.na(fam), fam := gmap$fam[match(genus, gmap$genus)]]
  tips[is.na(fam), fam := paste0(clade, " (unclassified)")]
  tips[, id := paste0(fam)]   # one leaf per family name
  # a family name that spans clades belongs to the clade with most of its tips
  fam_clade <- tips[, .N, by = .(id, clade)][order(id, -N, clade)][, .SD[1], by = id]

  # ---- 2. link ends -> family ids ---------------------------------------------------------------------------------------------------
  ends <- unique(c(lk$a, lk$b))
  e <- data.table(mid = ends)
  ti <- match(e$mid, tips$accepted_id)          # taxon is itself a metatree tip
  e[, id := tips$id[ti]]
  txi <- match(e$mid, tx$mid)
  f <- tx$family[txi]; ok <- is.na(e$id) & !is.na(f) & f %in% fam_clade$id
  e[ok, id := f[ok]]                             # its GBIF family is a leaf
  gi <- match(tx$genus[txi], gmap$genus)
  ok <- is.na(e$id) & !is.na(gi)
  e[ok, id := gmap$fam[gi[ok]]]                  # its genus belongs to a leaf
  lk[, ia := e$id[match(a, e$mid)]]
  lk[, ib := e$id[match(b, e$mid)]]
  placed <- !is.na(lk$ia) & !is.na(lk$ib)
  cat(sprintf("links placed: %d of %d (%.1f%%)\n", sum(placed), nrow(lk), 100 * mean(placed)))

  # leaves = families that carry a placed link end; a top clade with none (the foraminifera) keeps its largest group, so all 13 appear
  used <- sort(unique(c(lk$ia[placed], lk$ib[placed])), method = "radix")
  top_of <- function(id) { n <- cl$nested_in[match(id, cl$clade)]; ifelse(is.na(n), id, n) }
  tips[, top := top_of(clade)]
  for (tc in cl$clade[is.na(cl$nested_in)]) if (!any(tips[id %in% used, top] == tc)) {
    big <- tips[top == tc, .N, by = id][order(-N, id)][1]
    used <- sort(c(used, big$id), method = "radix"); cat("no linked family in", tc, "- keeping", big$id, "\n")
  }
  cat(sprintf("families in the metatree: %d; leaves: %d\n", nrow(fam_clade), length(used)))

  # ---- 3. the pruned tree -------------------------------------------------------------------------------------------------------------
  grp <- tips[id %in% used]
  rep_tip <- grp[order(id, age_ma, tip, method = "radix")][, .SD[1], by = id]
  n_in <- grp[, .(n_tips = .N, youngest = min(age_ma)), by = id]
  tr <- read.tree("metatree/out/metatree_reference.tre")
  stopifnot(Ntip(tr) == nrow(tips), all(rep_tip$tip %in% tr$tip.label))
  tr <- keep.tip(tr, rep_tip$tip)
  tr <- reorder(tr, "cladewise")
  L <- Ntip(tr); N <- tr$Nnode
  # node ages: depth from the root, flipped. Tips of one pruned tree share root age = depth + age of the tip
  dep <- node.depth.edgelength(tr)
  tip_age <- rep_tip$age_ma[match(tr$tip.label, rep_tip$tip)]
  root_age <- median(dep[1:L] + tip_age)
  stopifnot(abs(root_age - (dep[1:L] + tip_age)) < 0.2)   # tip heights agree with the tree's depth
  age <- root_age - dep
  age[1:L] <- tip_age
  # leaf order = cladewise tip order; ids: leaves 0..L-1 in that order, then internal nodes in cladewise (preorder) order
  ord_tip <- tr$edge[tr$edge[, 2] <= L, 2]                               # tip numbers in circular order
  new_leaf <- integer(L); new_leaf[ord_tip] <- seq_along(ord_tip) - 1L
  ord_int <- unique(c(L + 1L, tr$edge[tr$edge[, 2] > L, 2]))             # internal node numbers in preorder (root first)
  new_int <- integer(L + N); new_int[ord_int] <- L + seq_along(ord_int) - 1L
  new_id <- c(new_leaf, new_int[(L + 1):(L + N)])
  parent <- integer(L + N); parent[] <- -1L
  parent[tr$edge[, 2]] <- tr$edge[, 1]
  nodes_old <- c(ord_tip, ord_int)
  node_parent <- ifelse(parent[nodes_old] < 0L, -1L, new_id[pmax(parent[nodes_old], 1L)])
  node_h <- round(age[nodes_old], 1)
  leaf_tip <- tr$tip.label[ord_tip]
  leaf_id <- rep_tip$id[match(leaf_tip, rep_tip$tip)]
  node_h[seq_len(L)] <- round(n_in$youngest[match(leaf_id, n_in$id)], 1)

  # ---- 4. clades ----------------------------------------------------------------------------------------------------------------------
  leaf_clade <- rep_tip$clade[match(leaf_id, rep_tip$id)]
  top_ids <- cl$clade[is.na(cl$nested_in)]
  clade_tbl <- data.frame(id = cl$clade, label = cl$label, top = is.na(cl$nested_in), stringsAsFactors = FALSE)
  clade_tbl$label <- sub(" \\(.*$", "", sub(" \\+ .*$", "", clade_tbl$label))
  clade_tbl$label[clade_tbl$label == "Cenozoic planktonic Foraminifera"] <- "Foraminifera"
  clade_tbl$label[clade_tbl$id == "dinosauria"] <- "Aves and dinosaurs"   # the clade holds the birds (Aves, nested) and the extinct dinosaurs
  leaf_top <- match(top_of(leaf_clade), clade_tbl$id) - 1L
  leaf_sub <- ifelse(is.na(cl$nested_in[match(leaf_clade, cl$clade)]), -1L, match(leaf_clade, clade_tbl$id) - 1L)
  # the taxon name the Metaweb page searches for when a clade is opened (a GBIF class or phylum that holds the clade)
  QUERY <- c(actinopterygii = "Actinopterygii", amphibia = "Amphibia", araneae = "Araneae", bacteria = "Bacteria", crocodylia = "Crocodylia",
             dinosauria = "Aves", foraminifera = "Foraminifera", hexapoda = "Insecta", mammals = "Mammalia", spermatophyta = "Tracheophyta",
             squamata = "Squamata", testudines = "Testudines", trilobita = "Trilobita", aves = "Aves", cetacea = "Cetacea", anthophila = "Anthophila",
             papilionoidea = "Papilionoidea", psocodea = "Psocodea")
  stopifnot(all(clade_tbl$id %in% names(QUERY)))
  # leaves of a clade must be contiguous around the circle (clade trees are grafted whole)
  runs <- function(x) sum(x[-1] != x[-length(x)]) + 1L
  if (runs(leaf_top) != length(unique(leaf_top))) { r <- rle(leaf_top); print(data.frame(clade = clade_tbl$id[r$values + 1L], n = r$lengths)); stop("clades not contiguous") }

  # ---- 5. edges -----------------------------------------------------------------------------------------------------------------------
  li <- setNames(seq_along(leaf_id) - 1L, leaf_id)
  p <- lk[placed]
  p[, `:=`(x = li[ia], y = li[ib])]
  within <- tabulate(p[x == y, x] + 1L, nbins = L)
  btw <- p[x != y]
  btw[, `:=`(u = pmin(x, y), v = pmax(x, y))]
  # Links of one pair are split by time layer so a pair that has one old link is not drawn old: one entry per (pair, type, chart unit of the
  # layer's age). Ages are quantised to the ICS unit (Holocene, Pleistocene or a period) and named by the oldest age seen in that unit.
  ICS_BREAKS <- c(0.0117, 2.58, 23.04, 66, 145, 201.4, 251.9, 298.9, 358.9, 419.2, 443.8, 485.4, 538.8)
  unit <- ifelse(btw$age_ma == 0, -1L, findInterval(btw$age_ma, ICS_BREAKS, left.open = TRUE))
  unit_age <- tapply(btw$age_ma, unit, max)
  btw[, age := as.numeric(unit_age[as.character(unit)])]
  g <- btw[, .(n = .N), by = .(u, v, interaction, age)]
  setorder(g, u, v, interaction, age)
  pairs <- unique(g[, .(u, v)])
  pairs[, e := seq_len(.N) - 1L]
  g <- pairs[g, on = .(u, v)]
  TYPE_LABEL <- c(predation = "Predation", herbivory = "Herbivory", frugivory_seed_dispersal = "Frugivory and seed dispersal",
                  pollination = "Pollination", parasitism = "Parasitism", mycorrhiza = "Mycorrhiza", mutualism_other = "Other mutualism",
                  commensalism = "Commensalism", other = "Other")
  tcount <- g[, .(links = sum(n)), by = interaction][order(-links, interaction)]
  ages <- sort(unique(g$age), method = "radix")
  types <- lapply(seq_len(nrow(tcount)), function(i) {
    ty <- tcount$interaction[i]; s <- g[interaction == ty]
    list(id = ty, label = unname(TYPE_LABEL[ty]), links = tcount$links[i], edge = s$e, n = s$n, age = match(s$age, ages) - 1L)
  })
  stopifnot(!anyNA(vapply(types, function(t) t$label, "")))
  edges <- list(a = pairs$u, b = pairs$v)

  counts <- list(links_metaweb = mw_links, links_placed = sum(placed), links_unplaced = sum(!placed),
                 links_between = sum(g$n), links_within = sum(within),
                 leaves = L, edges = nrow(pairs), tips = nrow(tips), tips_in_leaves = nrow(grp), clades = sum(clade_tbl$top),
                 ends_placed = sum(!is.na(e$id)), ends = nrow(e))
  stopifnot(counts$links_between + counts$links_within == counts$links_placed)

  hero <- list(
    schema = 1L,
    label = "Every recorded link in HYRAX between families of the metatree. A union of records, not an ecosystem.",
    counts = counts,
    clades = lapply(seq_len(nrow(clade_tbl)), function(i) list(id = clade_tbl$id[i], label = clade_tbl$label[i], top = clade_tbl$top[i], query = unname(QUERY[clade_tbl$id[i]]))),
    leaves = list(name = leaf_id, clade = leaf_top, sub = leaf_sub, tips = n_in$n_tips[match(leaf_id, n_in$id)], within = within),
    nodes = list(parent = node_parent, h = node_h),
    ages = ages,
    edges = edges,
    types = types)
  js <- toJSON(hero, auto_unbox = TRUE, digits = NA, null = "null", pretty = FALSE)
  writeLines(js, OUT, useBytes = TRUE)
  stopifnot(file.size(OUT) <= MAX_BYTES)
  cat(sprintf("%s: %d leaves, %d edges, %d links drawn, %.0f kB\n", OUT, L, nrow(pairs), counts$links_between, file.size(OUT) / 1e3))

  # ---- 6. the bundled curves (build input of the rasters, never shipped) -------------------------------------------------------------------
  # Holten (2006) edge bundling, done here so the browser never does it: every edge follows the tree from one leaf to the other through their
  # common ancestor; the control polygon is BETA * (the path's nodes) + (1 - BETA) * (the straight chord), a uniform cubic B-spline sampled in
  # S points (8 to 26 by chord length). Coordinates are in the unit disk: radius 1 - sqrt(age / root age), leaves evenly around the circle
  # with an empty wedge (GAP) at the left for the time axis. The file is read by build/hero-raster.mjs (see build/README.md) and not published.
  BETA <- 0.85; GAP <- 5 * pi / 180; A0 <- pi + GAP / 2; SPAN <- 2 * pi - GAP
  Nn <- length(node_parent); par1 <- node_parent + 1L
  hmax <- max(node_h); rn <- 1 - sqrt(node_h / hmax)
  th <- numeric(Nn); th[seq_len(L)] <- A0 + ((seq_len(L) - 1) + 0.5) / L * SPAN
  sm <- numeric(Nn); ct <- integer(Nn)
  for (n in seq_len(L)) { q <- par1[n]; sm[q] <- sm[q] + th[n]; ct[q] <- ct[q] + 1L }
  for (n in Nn:(L + 1L)) { th[n] <- sm[n] / ct[n]; q <- par1[n]; if (q > 0L) { sm[q] <- sm[q] + th[n]; ct[q] <- ct[q] + 1L } }
  px <- rn * cos(th); py <- rn * sin(th)
  depth <- integer(Nn)
  for (n in (L + 1L):Nn) depth[n] <- if (par1[n] == 0L) 0L else depth[par1[n]] + 1L
  for (n in seq_len(L)) depth[n] <- depth[par1[n]] + 1L
  Ne <- nrow(pairs); ea <- pairs$u + 1L; eb <- pairs$v + 1L
  Sn <- integer(Ne); curves <- vector("list", Ne)
  jsround <- function(v) floor(v + 0.5)   # Math.round, not R's round half to even
  for (e in seq_len(Ne)) {
    x <- ea[e]; y <- eb[e]; A <- integer(100); B <- integer(100); na <- 0L; nb <- 0L
    while (depth[x] > depth[y]) { na <- na + 1L; A[na] <- x; x <- par1[x] }
    while (depth[y] > depth[x]) { nb <- nb + 1L; B[nb] <- y; y <- par1[y] }
    while (x != y) { na <- na + 1L; A[na] <- x; nb <- nb + 1L; B[nb] <- y; x <- par1[x]; y <- par1[y] }
    na <- na + 1L; A[na] <- x
    path <- c(A[seq_len(na)], rev(B[seq_len(nb)])); np <- length(path)
    x0 <- px[path[1]]; y0 <- py[path[1]]; dx <- px[path[np]] - x0; dy <- py[path[np]] - y0
    tt <- if (np > 1L) (seq_len(np) - 1) / (np - 1) else 0
    cx <- numeric(np + 4L); cy <- numeric(np + 4L)
    cx[3:(np + 2L)] <- BETA * px[path] + (1 - BETA) * (x0 + tt * dx)
    cy[3:(np + 2L)] <- BETA * py[path] + (1 - BETA) * (y0 + tt * dy)
    cx[1:2] <- cx[3]; cy[1:2] <- cy[3]; cx[(np + 3L):(np + 4L)] <- cx[np + 2L]; cy[(np + 3L):(np + 4L)] <- cy[np + 2L]
    S <- as.integer(max(8, min(26, jsround(8 + 16 * sqrt(dx * dx + dy * dy)))))
    segs <- np + 1L
    u <- (seq_len(S) - 1) / (S - 1) * segs
    sg <- pmin(floor(u), segs - 1L); t1 <- u - sg; t2 <- t1 * t1; t3 <- t2 * t1
    b0 <- (1 - t1)^3 / 6; b1 <- (3 * t3 - 6 * t2 + 4) / 6; b2 <- (-3 * t3 + 3 * t2 + 3 * t1 + 1) / 6; b3 <- t3 / 6
    i1 <- sg + 1L
    curves[[e]] <- as.vector(rbind(b0 * cx[i1] + b1 * cx[i1 + 1L] + b2 * cx[i1 + 2L] + b3 * cx[i1 + 3L],
                                   b0 * cy[i1] + b1 * cy[i1 + 1L] + b2 * cy[i1 + 2L] + b3 * cy[i1 + 3L]))
    Sn[e] <- S
  }
  GEOM <- "site/build/hero-geom.bin"
  gc <- file(GEOM, "wb")
  writeBin(as.integer(Ne), gc, size = 4L, endian = "little")        # uint32 edge count, then uint8 samples per edge (padded to 4), then float32 x, y pairs
  writeBin(as.raw(Sn), gc); writeBin(raw((4L - Ne %% 4L) %% 4L), gc)
  writeBin(unlist(curves, use.names = FALSE), gc, size = 4L, endian = "little")
  close(gc)
  cat(sprintf("%s: %d curves, %d points, %.1f MB\n", GEOM, Ne, sum(Sn), file.size(GEOM) / 1e6))

  # ---- 7. what the page reads: assets/hero/meta.json (the tree, the counts and who is linked to whom, per interaction type) ------------------
  # The curves are drawn into rasters (build/hero-raster.mjs); the page needs no edge. `partners[[s]][[c]]` is clade c in state s (0 = all
  # types, i = the i-th type): total links of the families of c (with each other and inside c), `within` of them inside c, and `by` = pairs
  # (other clade, links), the clade's partners, largest first, ties by clade index.
  ncl <- nrow(clade_tbl); leaf_cl <- leaf_top
  age_links <- numeric(length(ages))
  for (ty in types) { s <- rowsum(ty$n, ty$age); age_links[as.integer(rownames(s)) + 1L] <- age_links[as.integer(rownames(s)) + 1L] + s[, 1] }
  edge_n <- function(sel) { v <- numeric(Ne); for (ty in types[sel]) { s <- rowsum(ty$n, ty$edge); v[as.integer(rownames(s)) + 1L] <- v[as.integer(rownames(s)) + 1L] + s[, 1] }; v }
  ca <- leaf_cl[pairs$u + 1L]; cb <- leaf_cl[pairs$v + 1L]
  partners <- lapply(c(list(seq_along(types)), as.list(seq_along(types))), function(sel) {
    w <- edge_n(sel)
    lapply(seq_len(ncl) - 1L, function(ci) {
      m <- (ca == ci | cb == ci) & w > 0
      other <- ifelse(ca[m] == ci, cb[m], ca[m])
      agg <- if (any(m)) tapply(w[m], other, sum) else numeric(0)
      oc <- as.integer(names(agg)); own <- if (ci %in% oc) agg[[as.character(ci)]] else 0
      keep <- oc != ci; oc <- oc[keep]; on <- as.numeric(agg[keep]); o <- order(-on, oc)
      list(total = sum(w[m]), within = own, by = as.vector(rbind(oc[o], on[o])))
    })
  })
  dir.create("site/assets/hero", showWarnings = FALSE, recursive = TRUE)
  meta <- list(
    schema = 2L, counts = counts, clades = hero$clades, leaves = list(name = leaf_id, clade = leaf_top),
    nodes = hero$nodes, ages = ages, age_links = age_links,
    types = lapply(types, function(ty) list(id = ty$id, label = ty$label, links = ty$links)),
    partners = partners)
  META <- "site/assets/hero/meta.json"
  writeLines(toJSON(meta, auto_unbox = TRUE, digits = NA, null = "null", pretty = FALSE), META, useBytes = TRUE)
  cat(sprintf("%s: %.0f kB\n", META, file.size(META) / 1e3))
})
