# Writes site/data/hero.json: the metatree cut at family level (one leaf per family), the metaweb links between those leaves, and the counts
# that tie them to the whole metaweb. The overview hero (assets/js/hero.js) draws it as a circular tree with edge-bundled links.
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
  lk <- zcat("metaweb/out/links.csv.gz", select = c("a", "b", "interaction", "age_ma"), colClasses = list(character = c("a", "b", "interaction"), numeric = "age_ma"))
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
})
