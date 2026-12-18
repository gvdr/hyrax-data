# Export the HYRAX store to the public site's data layer: datasets/site/data/. Run from datasets/:
#   Rscript site/build/export.R
#
# LICENCE RULE (safety-critical). A stage is publishable when its dataset.csv has redistribution "open" (the licence
# allows it; index basis "licence") or "unknown" (the source states no licence; factual data on ecology and evolution,
# published with attribution and a removal contact; index basis "facts_no_licence"). Only publishable stages have taxa,
# links, trees, layers or refs exported (data/sets/<id>.json and data/download/<id>.zip). A "restricted" stage (explicit
# terms such as non-commercial) appears in data/index.json as metadata, counts and quality scores only. The script
# asserts this on the files it has written. See site/build/README.md for the output schemas.
#
# Grafted trees (tree roles, tip_source, grafted tips, validation summary, provenance counts): see "Grafting" below and
# site/build/README.md. Published trees are never replaced; a stage's grafted.csv, graft_review.csv and graft_validation.csv
# ride along in the zip.
#
# Deterministic: no timestamps, C-locale sorting, fixed zip mtimes, so the same store gives byte-identical files.
suppressMessages({ library(ape); library(jsonlite); library(data.table) })
Sys.setenv(TZ = "UTC"); Sys.setlocale("LC_COLLATE", "C") -> .
stopifnot(dir.exists("store/staged"), file.exists("catalogue/catalogue.csv"), dir.exists("site"))

STAGED <- "store/staged"
OUT <- "site/data"
MAX_POSTERIOR <- 25 * 1024^2            # bytes; larger posterior samples are not offered for download
SCHEMA_VERSION <- 1L
ZIP_MTIME <- as.POSIXct("2026-01-01 00:00:00", tz = "UTC")
EVIDENCE_ORDER <- c("observed", "gut_contents", "coprolite", "adna", "pollen_load", "trace", "literature",
                    "expert_metaweb", "inferred_model")
CERTAINTY <- c("high", "medium", "low")
# Fields a non-open stage may carry in index.json. Nothing else.
META_FIELDS <- c("id", "catalogue_id", "title", "kind", "interaction", "sides", "region", "time_frame", "licence",
                 "redistribution", "open", "citation", "source_url", "counts", "quality", "layers", "evidence",
                 "set", "download", "set_bytes", "download_bytes", "stand_in", "tree_provenance", "has_grafted", "tree_variants", "basis")
PUBLISHABLE <- c("open", "unknown")                                # redistribution values whose data are exported
BASIS <- c(open = "licence", unknown = "facts_no_licence", restricted = "restricted")
NO_LICENCE_TEXT <- c("The source states no licence. These are factual data on species interactions and phylogenies, re-derived and redistributed for research with full attribution.",
                     "Cite the original source. Rights-holders can request removal: https://github.com/gvdr/hyrax-data/issues")
# ELEFANT-derived sets: their own redistribution value decides, checked explicitly after writing.
ELEFANT_DERIVED <- function(ids) ids[grepl("^elefant_", ids)  | ids %in% c("sym_am_fungi_plants_maarjam", "mammals_plants", "birds_plants")]

# Grafting. A taxon's tip comes from a published tree (taxa.csv tree_id + tip), from a grafted or scaffold tree (taxa.csv
# graft_tree_id + graft_tip + graft_method, else the taxon's first row of grafted.csv), or from nowhere (a node placement or
# nothing). tip_source names which.
GRAFT_METHODS <- c("taxonomic_addition", "pbdb_scaffold", "clade_tree_graft")
TIP_SOURCES <- c("published", GRAFT_METHODS, "node_placed", "unplaced")
GRAFT_LIMIT <- 0.3        # graft fraction up to which grafted-tree sensitivity runs were measured usable (reconstruction/graft-analysis same-mask simulation)
GRAFT_REASONS <- c(taxonomic_addition = "taxonomic addition (TACT), sensitivity only",
                   pbdb_scaffold = "PBDB taxon tree, not a phylogeny",
                   clade_tree_graft = "clade tree grafted into taxon tree")

rd <- function(f) {
  d <- fread(f, colClasses = "character", na.strings = "", encoding = "UTF-8", data.table = FALSE)
  for (j in seq_along(d)) d[[j]][!is.na(d[[j]]) & d[[j]] == ""] <- NA_character_   # quoted "" counts as empty too
  d
}
num <- function(x) suppressWarnings(as.numeric(x))
na0 <- function(x) ifelse(is.na(x), 0L, as.integer(x))
ord <- function(...) order(..., method = "radix")       # C-locale, stable
jsonify <- function(x, ...) enc2utf8(as.character(toJSON(x, auto_unbox = TRUE, na = "null", null = "null",
                                                          digits = NA, ...)))
write_text <- function(path, txt) { dir.create(dirname(path), recursive = TRUE, showWarnings = FALSE)
  con <- file(path, "wb"); on.exit(close(con)); writeBin(charToRaw(enc2utf8(paste0(txt, "\n"))), con) }
arr <- function(x) I(x)                                   # force a JSON array even for length 1

unlink(OUT, recursive = TRUE)
dir.create(OUT, recursive = TRUE)

# ---- read the store ---------------------------------------------------------------------------------------------
ids <- sort(list.files(STAGED))
stopifnot(length(ids) > 0)
quality <- fread("site/build/quality.csv", data.table = FALSE, encoding = "UTF-8")   # written by site/build/quality.R
QUALITY_NUM <- c("row_tree_support", "col_tree_support", "row_surrogate_share", "col_surrogate_share",
                 "polytomies_resolved", "link_completeness", "n_sources", "row_singleton_share",
                 "col_singleton_share", "effort_degree_rho", "phylo_score", "sampling_score",
                 "row_tree_penalty", "col_tree_penalty")           # new columns are appended: existing fields keep name and order
QUALITY_IDX_TXT <- c("basis", "notes")                             # text kept in index.json quality, after the numbers
QUALITY_TXT <- c(support_basis = "support_basis", completeness_basis = "completeness_basis", notes = "notes", basis = "basis")

read_stage <- function(id) {
  d <- file.path(STAGED, id); f <- function(n) file.path(d, n)
  ds <- rd(f("dataset.csv")); stopifnot(nrow(ds) == 1, ds$dataset_id == id)
  stopifnot(ds$redistribution %in% c("open", "restricted", "unknown"))
  gr <- if (file.exists(f("grafted.csv"))) rd(f("grafted.csv")) else NULL
  if (!is.null(gr)) { stopifnot(c("taxon", "tree_id", "tip_label", "method") %in% names(gr), gr$method %in% GRAFT_METHODS,
                                !anyDuplicated(gr[c("tree_id", "tip_label")])) }
  if (!is.null(gr) && !nrow(gr)) gr <- NULL
  list(id = id, dir = d, ds = ds, taxa = rd(f("taxa.csv")), links = rd(f("links.csv")), trees = rd(f("trees.csv")),
       layers = if (file.exists(f("layers.csv"))) rd(f("layers.csv")) else NULL, grafted = gr,
       validation = if (file.exists(f("graft_validation.csv"))) rd(f("graft_validation.csv")) else NULL)
}

# Role of every tree of a stage (named by tree id): a tree listed in grafted.csv is a scaffold (it carries pbdb_scaffold tips and is not
# a `_grafted` tree) or a grafted tree; every other tree is published.
tree_roles <- function(st) {
  tid <- st$trees$tree_id; gr <- st$grafted
  role <- setNames(rep("published", length(tid)), tid)
  if (!is.null(gr)) {
    stopifnot(gr$tree_id %in% tid)
    for (t in unique(gr$tree_id))
      role[[t]] <- if (!grepl("_grafted$", t) && any(gr$method[gr$tree_id == t] == "pbdb_scaffold")) "scaffold" else "grafted"
  }
  role
}

# Per taxon (rows of taxa.csv): the grafted or scaffold tree it sits on, its tip label there and the method.
taxon_graft <- function(st) {
  tx <- st$taxa; n <- nrow(tx); gr <- st$grafted
  chr <- function(nm) if (nm %in% names(tx)) tx[[nm]] else rep(NA_character_, n)
  tree <- chr("graft_tree_id"); tip <- chr("graft_tip"); method <- chr("graft_method")
  if (!"graft_tree_id" %in% names(tx) && !is.null(gr)) {         # stage without the taxa.csv columns: first grafted.csv row of the taxon
    pub <- !is.na(tx$tree_id) & !is.na(tx$tip)
    g1 <- gr[!is.na(gr$taxon) & !duplicated(gr$taxon), , drop = FALSE]
    m <- match(tx$taxon, g1$taxon); ok <- !is.na(m) & !pub
    tree[ok] <- g1$tree_id[m[ok]]; tip[ok] <- g1$tip_label[m[ok]]; method[ok] <- g1$method[m[ok]]
  }
  k <- which(!is.na(tree) & is.na(method))
  if (length(k) && !is.null(gr)) method[k] <- gr$method[match(paste(tree[k], tip[k]), paste(gr$tree_id, gr$tip_label))]
  stopifnot(is.na(tree) == is.na(tip), is.na(tree) | method %in% GRAFT_METHODS)
  list(tree = tree, tip = tip, method = method)
}

tip_source <- function(st, gl) {
  tx <- st$taxa
  pub <- !is.na(tx$tree_id) & !is.na(tx$tip)
  node <- !is.na(tx$placement) & !tx$placement %in% c("tip", "unplaced")
  ifelse(pub, "published", ifelse(!is.na(gl$tree), gl$method, ifelse(node, "node_placed", "unplaced")))
}

# Tree variants offered to the user: published (the source's trees), collapsed (trees whose id ends `_collapsed`: taxa collapsed to a
# coarser rank, never grafted), grafted (`<tree>_grafted`), scaffold (taxon tree). A variant folder in the zip: trees/<variant>/.
VARIANTS <- c("published", "collapsed", "grafted", "scaffold")
variant_of <- function(st) {
  role <- tree_roles(st)
  setNames(ifelse(role == "published" & grepl("_collapsed$", names(role)), "collapsed", unname(role)), names(role))
}
# Per variant present: its trees and, per side, the share of the taxa with a tip on that variant whose tip is grafted (taxa of
# grafted.csv on the variant's trees without a tip on a published tree, over those and the taxa with a published tip). 0 for the
# published and collapsed variants, null when the side has no taxon with a tip.
variants_of_stage <- function(st) {
  v <- variant_of(st); tx <- st$taxa; gr <- st$grafted
  sides <- sort(unique(tx$side), method = "radix"); pub <- !is.na(tx$tree_id) & !is.na(tx$tip)
  out <- list()
  for (k in VARIANTS) {
    ids <- names(v)[v == k]; if (!length(ids)) next
    gt <- if (is.null(gr)) character() else unique(gr$taxon[gr$tree_id %in% ids & !is.na(gr$taxon)])
    frac <- lapply(setNames(sides, sides), function(s) {
      if (k %in% c("published", "collapsed")) return(0)
      g <- sum(tx$side == s & !pub & tx$taxon %in% gt); d <- g + sum(tx$side == s & pub)
      if (d == 0) NA_real_ else round(g / d, 4) })
    out[[length(out) + 1]] <- list(variant = k, tree_ids = arr(ids), graft_fraction_by_side = frac)
  }
  I(out)
}


# Stand-in / derived trees (flagged for open AND metadata-only stages; only tree id, clade and a reason are exported).
# Matched on trees.csv source + choice + posterior_source; the regex family is that of site/build/quality.R plus the
# Del Risco family-level synthesis, trees re-dated here, and trees rebuilt from a published figure.
STANDIN_REASONS <- list(
  c("UPGMA", "UPGMA tree built here from distances, not a published phylogeny"),
  c("STAND-IN|built here", "stand-in tree built here, not a published phylogeny"),
  c("rescaled to Myr|Not an authors' dated tree", "published tree rescaled to Myr with a single factor, not the authors' dated tree"),
  c("Del Risco", "family-level synthesis tree (Open Tree of Life, Del Risco et al. 2024) carrying taxa below family on family stems"),
  c("extant[- ]only|MCC[- ]only", "extant-only or consensus-only stand-in tree"),
  c("re-dated|dated with ape::chronos", "topology re-dated here (chronos) on chosen calibrations, not the authors' dating"),
  c("read from the drawing|vector PDF", "tree reconstructed here from a published figure"))
# Grafted, scaffold and clade-grafted trees are listed too (reasons GRAFT_REASONS for the methods their grafted.csv rows use).
stand_in_trees <- function(st) {
  tr <- st$trees; gr <- st$grafted
  txt <- paste(ifelse(is.na(tr$source), "", tr$source), ifelse(is.na(tr$choice), "", tr$choice),
               ifelse(is.na(tr$posterior_source), "", tr$posterior_source))
  out <- list()
  for (i in seq_len(nrow(tr))) {
    hit <- Filter(function(r) grepl(r[1], txt[i], perl = TRUE), STANDIN_REASONS)
    if (grepl("UPGMA", txt[i])) hit <- Filter(function(r) r[1] != "STAND-IN|built here", hit)
    why <- vapply(hit, `[`, "", 2)
    if (!is.null(gr) && tr$tree_id[i] %in% gr$tree_id)
      why <- c(unname(GRAFT_REASONS[GRAFT_METHODS[GRAFT_METHODS %in% gr$method[gr$tree_id == tr$tree_id[i]]]]), why)
    if (length(why)) out[[length(out) + 1]] <- list(tree_id = tr$tree_id[i], clade = tr$clade[i], reason = paste(why, collapse = "; "))
  }
  I(out)
}

# ---- metadata, counts, quality (all stages) ----------------------------------------------------------------------
# Union of layers from layers.csv, links and taxa, with ages where the stage gives them. layer ages: layers.csv, else 0 for "present".
layer_table <- function(st) {
  lt <- st$layers
  base <- if (is.null(lt)) data.frame(layer = character(), age_ma = numeric(), age_min_ma = numeric(),
                                       age_max_ma = numeric(), description = character(), stringsAsFactors = FALSE)
          else data.frame(layer = lt$layer, age_ma = num(lt$age_ma), age_min_ma = num(lt$age_min_ma),
                          age_max_ma = num(lt$age_max_ma), description = lt$description, stringsAsFactors = FALSE)
  tl <- unlist(strsplit(na.omit(st$taxa$layers), ";", fixed = TRUE))
  extra <- sort(setdiff(unique(c(st$links$layer, tl)), c(base$layer, NA, "")))
  if (length(extra)) base <- rbind(base, data.frame(layer = extra, age_ma = ifelse(extra == "present", 0, NA_real_),
                                                    age_min_ma = NA_real_, age_max_ma = NA_real_,
                                                    description = NA_character_, stringsAsFactors = FALSE))
  base
}

metadata_entry <- function(st) {
  ds <- st$ds; tx <- st$taxa; lk <- st$links; tr <- st$trees
  lt <- layer_table(st)
  tip_placed <- !is.na(tx$tree_id) & !is.na(tx$tip)
  placed <- !is.na(tx$placement) & tx$placement != "unplaced"
  obj <- function(tb) { n <- as.character(names(tb)); v <- as.list(as.integer(tb)); names(v) <- n; v }  # {} when empty
  by_side <- obj(table(tx$side)); by_side <- by_side[sort(names(by_side), method = "radix")]
  ev <- table(lk$evidence); ev <- ev[order(match(as.character(names(ev)), EVIDENCE_ORDER), as.character(names(ev)))]
  ln <- table(factor(lk$layer, lt$layer))
  q <- quality[quality$dataset == st$id, , drop = FALSE]
  src <- tip_source(st, taxon_graft(st))
  prov <- lapply(setNames(names(by_side), names(by_side)), function(s) {
    v <- as.list(as.integer(table(factor(src[tx$side == s], TIP_SOURCES)))); names(v) <- TIP_SOURCES; v })
  list(
    id = st$id, catalogue_id = ds$catalogue_id, title = ds$title, kind = ds$kind, interaction = ds$interaction,
    sides = list(a = ds$side_a, b = ds$side_b), region = ds$region, time_frame = ds$time_frame,
    licence = ds$licence, redistribution = ds$redistribution, open = ds$redistribution %in% PUBLISHABLE,
    basis = unname(BASIS[ds$redistribution]),
    citation = ds$citation, source_url = ds$source_url,
    counts = list(taxa = nrow(tx), by_side = by_side, placed = sum(placed), tip_placed = sum(tip_placed),
                  links = nrow(lk), pairs = nrow(unique(lk[c("a", "b")])), layers = nrow(lt), trees = nrow(tr),
                  samples = sum(na0(tr$n_samples))),
    quality = if (nrow(q) == 1) as.list(q[c(QUALITY_NUM, QUALITY_IDX_TXT)]) else NULL,
    layers = lapply(seq_len(nrow(lt)), function(i)
      list(layer = lt$layer[i], age_ma = lt$age_ma[i], age_min_ma = lt$age_min_ma[i], age_max_ma = lt$age_max_ma[i],
           n_links = as.integer(ln[[lt$layer[i]]]))),
    evidence = obj(ev), stand_in = stand_in_trees(st), tree_provenance = prov, has_grafted = !is.null(st$grafted),
    tree_variants = variants_of_stage(st))
}

# ---- per-set file (open stages only) -----------------------------------------------------------------------------
# Summary of graft_validation.csv for one tree: one entry per (row, metric). Wide tables (validate_grafting and the Cambrian
# tests: columns <metric>_median with <metric>_q25 / <metric>_q75) and long tables (metric, median, q25 or iqr_lo, q75 or iqr_hi)
# both read; the n is n_replicates (or n). Rows carrying a graft_tree_id / tree_id column count for that tree only, rows without
# one for every grafted or scaffold tree of the stage. `test` and `variant` are passed on when the table has them.
validation_summary <- function(v, tid) {
  if (is.null(v) || !nrow(v)) return(I(list()))
  tc <- intersect(c("graft_tree_id", "tree_id"), names(v))
  if (length(tc)) v <- v[is.na(v[[tc[1]]]) | v[[tc[1]]] == tid, , drop = FALSE]
  col <- function(nm) if (nm %in% names(v)) num(v[[nm]]) else rep(NA_real_, nrow(v))
  n <- if ("n_replicates" %in% names(v)) col("n_replicates") else col("n")
  rk <- if ("rank" %in% names(v)) v$rank else rep(NA_character_, nrow(v))
  metrics <- if ("metric" %in% names(v)) unique(v$metric) else sub("_median$", "", grep("_median$", names(v), value = TRUE))
  out <- list()
  for (i in seq_len(nrow(v))) for (m in metrics) {
    if ("metric" %in% names(v)) { if (v$metric[i] != m) next
      med <- col("median")[i]; lo <- col(if ("iqr_lo" %in% names(v)) "iqr_lo" else "q25")[i]; hi <- col(if ("iqr_hi" %in% names(v)) "iqr_hi" else "q75")[i]
    } else { med <- col(paste0(m, "_median"))[i]
      lo <- col(paste0(m, if (paste0(m, "_iqr_lo") %in% names(v)) "_iqr_lo" else "_q25"))[i]
      hi <- col(paste0(m, if (paste0(m, "_iqr_hi") %in% names(v)) "_iqr_hi" else "_q75"))[i] }
    if (is.na(med)) next
    e <- list(metric = m, rank = rk[i], median = med, iqr_lo = lo, iqr_hi = hi, n = if (is.na(n[i])) NA_integer_ else as.integer(n[i]))
    for (x in intersect(c("test", "variant"), names(v))) e[[x]] <- v[[x]][i]
    out[[length(out) + 1]] <- e
  }
  I(out)
}

# Role, base, grafted tips and validation of every tree entry (trees: list of tree_entry results, tips in Newick order).
# base: the tree a grafted tree extends (its id without `_grafted`); for a scaffold the largest published tree whose tips all
# sit on the scaffold, else null. grafted_tips: tips (0-based) listed in grafted.csv that are not tips of a published tree.
add_graft_fields <- function(st, trees) {
  roles <- tree_roles(st); tid <- vapply(trees, `[[`, "", "id"); tips_of <- setNames(lapply(trees, `[[`, "tips"), tid)
  pub_labels <- unique(unlist(tips_of[roles[tid] == "published"]))
  for (k in seq_along(trees)) {
    r <- roles[[tid[k]]]; base <- NA_character_
    if (r == "grafted") { b <- sub("_grafted$", "", tid[k]); if (b != tid[k] && b %in% tid) base <- b }
    if (r == "scaffold") {
      cand <- tid[roles[tid] == "published" & vapply(tips_of, function(x) all(x %in% tips_of[[k]]), TRUE)]
      if (length(cand)) base <- cand[which.max(lengths(tips_of[cand]))]
    }
    trees[[k]]$role <- r; trees[[k]]$base <- base
    if (r == "published") next
    g <- st$grafted[st$grafted$tree_id == tid[k], , drop = FALSE]
    j <- match(g$tip_label, tips_of[[k]]); stopifnot(!anyNA(j))
    keep <- which(!g$tip_label %in% pub_labels); keep <- keep[order(j[keep])]
    trees[[k]]$grafted_tips <- arr(j[keep] - 1L); trees[[k]]$grafted_method <- arr(g$method[keep])
    trees[[k]]$validation <- validation_summary(st$validation, tid[k])
  }
  trees
}

tree_entry <- function(st, i) {
  tr <- st$trees[i, ]
  t <- read.tree(file.path(st$dir, tr$file)); t$node.label <- NULL
  nw <- write.tree(t, digits = 6)
  tips <- read.tree(text = nw)$tip.label               # tips numbered in order of appearance in the Newick
  post <- NULL
  if (!is.na(tr$posterior)) {
    bytes <- file.size(file.path(st$dir, tr$posterior))
    post <- list(n_samples = as.integer(tr$n_samples), source = tr$posterior_source, file = tr$posterior,
                 bytes = bytes, in_download = bytes <= MAX_POSTERIOR)
  }
  list(id = tr$tree_id, clade = tr$clade, source = tr$source, choice = tr$choice, newick = nw, tips = arr(tips),
       n_tips = length(tips), root_age_ma = num(tr$root_age_ma), ultrametric = identical(toupper(tr$ultrametric), "TRUE"),
       posterior = post)
}

set_json <- function(st, meta) {
  stopifnot(st$ds$redistribution %in% PUBLISHABLE)   # the only gate to per-set data
  tx <- st$taxa; lk <- st$links
  stopifnot(!anyDuplicated(tx$taxon))
  trees <- add_graft_fields(st, lapply(seq_len(nrow(st$trees)), function(i) tree_entry(st, i)))
  tree_ids <- st$trees$tree_id; tips_of <- setNames(lapply(trees, `[[`, "tips"), tree_ids)
  # tip placement: tree index and tip index (0-based, Newick order); anything else is not tip-placed.
  ti <- match(tx$tree_id, tree_ids)
  tipi <- rep(NA_integer_, nrow(tx))
  for (k in seq_along(tree_ids)) { w <- which(ti == k); tipi[w] <- match(tx$tip[w], tips_of[[k]]) }
  bad <- !is.na(tx$tree_id) & !is.na(tx$tip) & is.na(tipi)
  stopifnot(!any(bad))                                 # check_stage guarantees this; fail loudly if the store broke it
  placed <- !is.na(tipi)
  # graft tip: tree index and tip index of the grafted or scaffold tip of a taxon; tip_source of every taxon
  gl <- taxon_graft(st); src <- tip_source(st, gl)
  gti <- match(gl$tree, tree_ids); gtipi <- rep(NA_integer_, nrow(tx))
  for (k in seq_along(tree_ids)) { w <- which(gti == k); gtipi[w] <- match(gl$tip[w], tips_of[[k]]) }
  stopifnot(!any(!is.na(gl$tree) & (is.na(gti) | is.na(gtipi))))
  # A fossil-only tree pruned from a larger dated tree can reach the store ultrametric with its tips at age 0 and
  # root_age_ma = the root-to-tip height, while its taxa carry fossil ages (Messel, Quercy, Chengjiang). The site
  # draws a tip at root_age_ma - depth, so the tips would sit at 0 Ma. Where every dated tip taxon is a fossil
  # (age_ma > 0.1) and the drawn tips miss them by more than 0.5%, root_age_ma becomes the calendar root age.
  tx_age <- num(tx$age_ma)
  for (k in seq_along(trees)) {
    tk <- trees[[k]]
    if (!isTRUE(tk$ultrametric) || is.na(tk$root_age_ma)) next
    w <- which(ti == k & !is.na(tipi) & !is.na(tx_age))
    if (!length(w) || any(tx_age[w] <= 0.1)) next
    dep <- node.depth.edgelength(read.tree(text = tk$newick))[tipi[w]]
    shift <- mean(tx_age[w] - (tk$root_age_ma - dep))
    if (abs(shift) > 0.005 * mean(tx_age[w])) trees[[k]]$root_age_ma <- tk$root_age_ma + shift
  }
  # taxon order: tip-placed first by (tree, tip, key), then the rest by (side, key)
  o <- c(which(placed)[ord(ti[placed], tipi[placed], tx$taxon[placed])],
         which(!placed)[ord(tx$side[!placed], tx$taxon[!placed])])
  tx <- tx[o, , drop = FALSE]; ti <- ti[o]; tipi <- tipi[o]; gti <- gti[o]; gtipi <- gtipi[o]; src <- src[o]
  idx <- setNames(seq_len(nrow(tx)) - 1L, tx$taxon)
  lt <- layer_table(st)
  taxa <- list(taxon = arr(tx$taxon), name = arr(tx$name), resolved = arr(tx$resolved), side = arr(tx$side),
               rank = arr(tx$rank), status = arr(tx$status), age_ma = arr(num(tx$age_ma)),
               tree = arr(ifelse(is.na(ti), -1L, ti - 1L)), tip = arr(ifelse(is.na(tipi), -1L, tipi - 1L)),
               placement = arr(tx$placement), graft_tree = arr(ifelse(is.na(gti), -1L, gti - 1L)),
               graft_tip = arr(ifelse(is.na(gtipi), -1L, gtipi - 1L)), tip_source = arr(src))
  if (nrow(lt) > 1) taxa$layers <- lapply(strsplit(ifelse(is.na(tx$layers), "", tx$layers), ";", fixed = TRUE),
                                          function(l) I(match(l, lt$layer) - 1L))
  # links, sorted by (a, b, layer, evidence, interaction); a and b are indices into taxa
  a <- idx[lk$a]; b <- idx[lk$b]; stopifnot(!anyNA(a), !anyNA(b))
  lay <- match(lk$layer, lt$layer) - 1L; lay[is.na(lay)] <- 0L   # check_stage requires a layer on every link
  evd <- sort(unique(lk$evidence)); evd <- evd[order(match(evd, EVIDENCE_ORDER), evd)]
  itd <- sort(unique(lk$interaction))
  evi <- match(lk$evidence, evd) - 1L; iti <- match(lk$interaction, itd) - 1L
  o <- ord(a, b, lay, evi, iti)
  links <- list(a = arr(unname(a[o])), b = arr(unname(b[o])), layer = arr(lay[o]), evidence = arr(evi[o]),
                interaction = arr(iti[o]))
  dict <- list(layer = arr(lt$layer), evidence = arr(evd), interaction = arr(itd))
  cert <- match(lk$certainty, CERTAINTY) - 1L
  if (any(!is.na(cert))) { links$certainty <- arr(ifelse(is.na(cert), -1L, cert)[o]); dict$certainty <- arr(CERTAINTY) }
  for (col in c("n_records", "n_refs")) { v <- num(lk[[col]]); if (any(!is.na(v))) links[[col]] <- arr(na0(v)[o]) }
  w <- num(lk$weight); if (any(!is.na(w))) links$weight <- arr(w[o])
  if (any(!is.na(lk$site))) { sd <- sort(unique(lk$site)); links$site <- arr(ifelse(is.na(lk$site), -1L, match(lk$site, sd) - 1L)[o]); dict$site <- arr(sd) }
  q <- quality[quality$dataset == st$id, , drop = FALSE]
  out <- c(meta[c("id", "title", "kind", "interaction", "sides", "licence", "citation", "source_url")],
           list(layers = lapply(seq_len(nrow(lt)), function(i)
                  list(layer = lt$layer[i], age_ma = lt$age_ma[i], age_min_ma = lt$age_min_ma[i],
                       age_max_ma = lt$age_max_ma[i], description = lt$description[i])),
                trees = trees, taxa = taxa, links = links, dict = dict,
                quality_text = if (nrow(q) == 1) as.list(q[unname(QUALITY_TXT)]) else NULL))
  list(json = jsonify(out), trees = trees)
}

# ---- download zip (open stages only) -----------------------------------------------------------------------------
# Per-tip provenance of one tree (trees/<variant>/<tree_id>.tips.csv): tip, tip_source (the grafted.csv method of the tip, else
# `published`: a tip carried from a published tree), taxon, and the grafted.csv columns anchor, anchor_rank, source, n_samples, seed.
tips_table <- function(st, tr) {
  tx <- st$taxa; gr <- st$grafted; pub <- !is.na(tx$tree_id) & !is.na(tx$tip)
  pub_tax <- setNames(tx$taxon[pub], tx$tip[pub]); pub_tax <- pub_tax[!duplicated(names(pub_tax))]
  g <- if (is.null(gr)) gr else gr[gr$tree_id == tr$id, , drop = FALSE]
  lab <- tr$tips; m <- if (is.null(g)) rep(NA_integer_, length(lab)) else match(lab, g$tip_label)
  gv <- function(col) if (is.null(g) || !col %in% names(g)) rep(NA_character_, length(lab)) else g[[col]][m]
  data.frame(tip = lab, tip_source = ifelse(is.na(m), "published", gv("method")),
             taxon = ifelse(is.na(m), unname(pub_tax[lab]), gv("taxon")), anchor = gv("anchor"), anchor_rank = gv("anchor_rank"),
             source = gv("source"), n_samples = gv("n_samples"), seed = gv("seed"), stringsAsFactors = FALSE)
}

# WHICH_TREE.md of a zip, from site/build/WHICH_TREE.template.md. Template lines starting `@<variant> ` (or `@derived `: a grafted or
# scaffold tree is present) are kept only when that variant is in the set; {{id}} {{title}} {{ids:<variant>}} {{frac:<variant>}}
# are substituted; the line {{validation}} becomes the validation medians of every grafted or scaffold tree.
which_tree_md <- function(st, meta, trees) {
  tpl <- readLines("site/build/WHICH_TREE.template.md", warn = FALSE, encoding = "UTF-8")
  vs <- meta$tree_variants; have <- vapply(vs, `[[`, "", "variant"); tags <- c(have, if (any(c("grafted", "scaffold") %in% have)) "derived")
  fmt <- function(x) ifelse(is.na(x), "", format(signif(x, 3), trim = TRUE, scientific = FALSE))
  val <- unlist(lapply(trees, function(t) {
    if (!length(t$validation)) return(if (t$role != "published") c(paste0("**`", t$id, "`**: no validation rows."), ""))
    s0 <- function(x) if (is.null(x) || is.na(x)) "" else as.character(x)
    c(paste0("**`", t$id, "`** (", t$role, ")"), "", "| metric | rank | test | variant | median | IQR | n |", "|---|---|---|---|---|---|---|",
      vapply(t$validation, function(e) paste0("| ", paste(c(e$metric, s0(e$rank), s0(e$test), s0(e$variant), fmt(e$median),
                                                          if (is.na(e$iqr_lo) || is.na(e$iqr_hi)) "" else paste0(fmt(e$iqr_lo), " to ", fmt(e$iqr_hi)), s0(e$n)), collapse = " | "), " |"), ""), "")
  }))
  out <- character()
  for (ln in tpl) {
    m <- regmatches(ln, regexec("^@([a-z]+) (.*)$", ln, perl = TRUE))[[1]]
    if (length(m)) { if (!m[2] %in% tags) next; ln <- m[3] }
    if (identical(ln, "{{validation}}")) { out <- c(out, val); next }
    ln <- gsub("{{id}}", st$id, ln, fixed = TRUE); ln <- gsub("{{title}}", st$ds$title, ln, fixed = TRUE)
    for (v in vs) {
      ln <- gsub(paste0("{{ids:", v$variant, "}}"), paste0("`", paste(v$tree_ids, collapse = "`, `"), "`"), ln, fixed = TRUE)
      f <- unlist(v$graft_fraction_by_side)
      ln <- gsub(paste0("{{fracflag:", v$variant, "}}"), if (!length(f)) "n/a" else paste(sprintf("side %s %s", names(f), ifelse(is.na(f), "no taxon with a tip",
              ifelse(f > GRAFT_LIMIT, sprintf("%.1f%% is above the ~%d%% limit", 100 * f, round(100 * GRAFT_LIMIT)), sprintf("%.1f%% is within the ~%d%% limit", 100 * f, round(100 * GRAFT_LIMIT))))), collapse = ", "), ln, fixed = TRUE)
      ln <- gsub(paste0("{{frac:", v$variant, "}}"), if (!length(f)) "n/a" else paste(sprintf("side %s %s", names(f), ifelse(is.na(f), "n/a", sprintf("%.1f%%", 100 * f))), collapse = ", "), ln, fixed = TRUE)
    }
    out <- c(out, ln)
  }
  stopifnot(!any(grepl("{{", out, fixed = TRUE)))
  paste(out, collapse = "\n")
}

zip_set <- function(st, meta, trees) {
  stopifnot(st$ds$redistribution %in% PUBLISHABLE)
  ds <- st$ds
  tmp <- file.path(tempdir(), "zip", st$id); unlink(tmp, recursive = TRUE); dir.create(tmp, recursive = TRUE)
  files <- list.files(st$dir, recursive = TRUE)
  omitted <- do.call(rbind, lapply(trees, function(t) if (!is.null(t$posterior) && !t$posterior$in_download)
    data.frame(file = t$posterior$file, mb = round(t$posterior$bytes / 1024^2, 1), n = t$posterior$n_samples,
               stringsAsFactors = FALSE)))
  # tree files move to trees/<variant>/ (published, collapsed, grafted, scaffold); trees.csv is rewritten to the new paths
  vr <- variant_of(st); dest <- setNames(files, files)
  for (i in seq_len(nrow(st$trees))) for (col in c("file", "posterior")) {
    p <- st$trees[[col]][i]; if (!is.na(p) && p %in% files) dest[[p]] <- file.path("trees", vr[[st$trees$tree_id[i]]], basename(p)) }
  stopifnot(!anyDuplicated(dest))
  if (!is.null(omitted)) omitted$file <- unname(dest[omitted$file])
  files <- setdiff(files, names(dest)[dest %in% omitted$file])
  for (f in files) { dir.create(dirname(file.path(tmp, dest[[f]])), recursive = TRUE, showWarnings = FALSE)
    stopifnot(file.copy(file.path(st$dir, f), file.path(tmp, dest[[f]]))) }
  tz <- st$trees
  for (col in c("file", "posterior")) { w <- !is.na(tz[[col]]) & tz[[col]] %in% names(dest); tz[[col]][w] <- unname(dest[tz[[col]][w]]) }
  tz$variant <- unname(vr[tz$tree_id])
  write.csv(tz, file.path(tmp, "trees.csv"), row.names = FALSE, na = "", fileEncoding = "UTF-8")
  for (t in trees) { d <- file.path(tmp, "trees", vr[[t$id]]); dir.create(d, recursive = TRUE, showWarnings = FALSE)
    write.csv(tips_table(st, t), file.path(d, paste0(t$id, ".tips.csv")), row.names = FALSE, na = "", fileEncoding = "UTF-8") }
  write_text(file.path(tmp, "WHICH_TREE.md"), which_tree_md(st, meta, trees))
  note <- paste0("\n\n## HYRAX site download\n\nThis archive is the staged HYRAX dataset `", st$id,
                 "` as published on the HYRAX site: the CSV tables, the trees, the stage README above, ",
                 "`WHICH_TREE.md` (which tree variant to use for which analysis), `LICENCE.txt` and `CITATION.txt`. ",
                 "Trees are sorted into `trees/<variant>/` (`published`, `collapsed`, `grafted`, `scaffold`; only the variants of this set exist): each folder holds the reference tree ",
                 "`<tree_id>.tre`, its posterior `<tree_id>.posterior.tre.gz` and the per-tip provenance `<tree_id>.tips.csv`; `trees.csv` in this archive names the new paths and a `variant` column. ",
                 "The data are an input for experiments, not evidence for any ancient interaction.\n")
  if (!is.null(st$grafted))
    note <- paste0(note, "\nGrafted and scaffold trees (`grafted.csv`, `graft_review.csv`, `graft_validation.csv`): the published trees are unchanged, a grafted tip is a model-based placement and the scaffold is a taxon tree, not a phylogeny; ",
                   "read `WHICH_TREE.md` before using them.\n")
  have_post <- sum(vapply(trees, function(t) !is.null(t$posterior) && t$posterior$in_download, TRUE))
  if (have_post) note <- paste0(note, "\nPosterior samples (`trees/<variant>/*.posterior.tre.gz`, one Newick per line) are included for ",
                                have_post, " tree(s).\n")
  if (!is.null(omitted) && nrow(omitted))
    note <- paste0(note, "\n**Posterior samples left out of this download.** ",
                   "The HYRAX site is static hosting with no object storage (no S3), so a posterior file is offered only up to 25 MB. ",
                   "These files are larger and are not in this archive, although `trees.csv` still names them: ",
                   paste0("`", omitted$file, "` (", omitted$mb, " MB, ", omitted$n, " samples)", collapse = "; "),
                   ". The reference tree of each is included in `trees/`.\n")
  readme <- file.path(tmp, "README.md")
  base <- if (file.exists(readme)) paste(readLines(readme, warn = FALSE, encoding = "UTF-8"), collapse = "\n") else paste0("# ", ds$title)
  writeLines(c(sub("\n+$", "", base), note), readme, useBytes = TRUE)
  write_text(file.path(tmp, "LICENCE.txt"), paste(if (identical(ds$redistribution, "unknown")) c(
    paste0("Terms for ", st$id, " (", ds$title, ")"), "",
    NO_LICENCE_TEXT, "",
    paste0("Source: ", ds$source_url)) else c(
    paste0("Licence and terms for ", st$id, " (", ds$title, ")"), "",
    paste0("Redistribution status in the HYRAX store: ", ds$redistribution),
    paste0("Licence of the source data, as recorded in dataset.csv: ", ds$licence), "",
    "That line can combine the licences of several components (interaction records, reference trees, taxonomic",
    "backbones). Each component stays under its own licence; the HYRAX compilation adds no further rights.",
    "Cite the original sources (CITATION.txt, refs.csv) whenever you use these data.", "",
    paste0("Source: ", ds$source_url)), collapse = "\n"))
  write_text(file.path(tmp, "CITATION.txt"), paste(c(
    paste0("Please cite the original source of the data: "), "", ds$citation, "",
    paste0("Source: ", ds$source_url), paste0("Retrieved: ", ds$retrieved), "",
    "Individual interaction records carry their own references in refs.csv (ref ids in links.csv).",
    "Compiled and staged in the HYRAX dataset collection (https://github.com/gvdr/hyrax-data)."), collapse = "\n"))
  all <- sort(list.files(tmp, recursive = TRUE), method = "radix")
  Sys.setFileTime(file.path(tmp, all), ZIP_MTIME)
  zf <- file.path(normalizePath(OUT), "download", paste0(st$id, ".zip"))
  dir.create(dirname(zf), recursive = TRUE, showWarnings = FALSE)
  old <- setwd(dirname(tmp)); on.exit(setwd(old), add = TRUE)
  # -X: no extra file attributes; -D: no directory entries; .gz and .tre.gz are stored, not recompressed
  system2("zip", c("-q", "-X", "-D", "-n", shQuote(".gz"), shQuote(zf), shQuote(file.path(st$id, all))),
          stdout = FALSE)
  unlink(tmp, recursive = TRUE)
  file.size(zf)
}

# ---- main loop ---------------------------------------------------------------------------------------------------
entries <- vector("list", length(ids)); names(entries) <- ids
for (id in ids) {
  st <- read_stage(id)
  meta <- metadata_entry(st)
  meta$set <- NULL; meta$download <- NULL
  if (meta$open) {
    s <- set_json(st, meta)
    write_text(file.path(OUT, "sets", paste0(id, ".json")), s$json)
    meta$download_bytes <- zip_set(st, meta, s$trees)
    meta$set <- paste0("data/sets/", id, ".json"); meta$download <- paste0("data/download/", id, ".zip")
    meta$set_bytes <- file.size(file.path(OUT, "sets", paste0(id, ".json")))
    meta$posterior <- list(trees = sum(vapply(s$trees, function(t) !is.null(t$posterior), TRUE)),
                           in_download = sum(vapply(s$trees, function(t) !is.null(t$posterior) && t$posterior$in_download, TRUE)))
  }
  entries[[id]] <- meta
  message(sprintf("%-70s %-10s %s", id, st$ds$redistribution, if (meta$open) "exported" else "metadata only"))
}
entries <- unname(entries)
for (i in seq_along(entries)) {        # stable key order and explicit nulls for the metadata-only stages
  e <- entries[[i]]
  if (is.null(e$set)) { e$set <- NA; e$download <- NA; e$set_bytes <- NA; e$download_bytes <- NA }
  if (is.null(e$quality)) e["quality"] <- list(NULL)
  entries[[i]] <- e
}
index <- list(schema_version = SCHEMA_VERSION, n_sets = length(entries),
              n_open = sum(vapply(entries, `[[`, TRUE, "open")),
              n_metadata_only = sum(!vapply(entries, `[[`, TRUE, "open")),
              evidence_order = arr(EVIDENCE_ORDER), sets = entries)
write_text(file.path(OUT, "index.json"), jsonify(index))

# ---- catalogue (metadata only) -----------------------------------------------------------------------------------
cat_rows <- rd("catalogue/catalogue.csv")
stage_cat <- rbindlist(lapply(entries, function(e) data.frame(catalogue_id = e$catalogue_id, id = e$id)))
staged <- lapply(cat_rows$id, function(i) I(sort(stage_cat$id[!is.na(stage_cat$catalogue_id) & stage_cat$catalogue_id == i], method = "radix")))
cat_out <- list(schema_version = SCHEMA_VERSION, n = nrow(cat_rows),
                columns = arr(names(cat_rows)),
                candidates = lapply(seq_len(nrow(cat_rows)), function(i) c(as.list(cat_rows[i, ]), list(staged = staged[[i]]))))
write_text(file.path(OUT, "catalogue.json"), jsonify(cat_out))

# ---- licence assertions: re-read the store, check what was written -----------------------------------------------
fresh <- vapply(ids, function(id) rd(file.path(STAGED, id, "dataset.csv"))$redistribution, "")
open_ids <- ids[fresh %in% PUBLISHABLE]
files <- sort(list.files(OUT, recursive = TRUE), method = "radix")
stopifnot(length(files) > 0, all(grepl("^(index|catalogue)\\.json$|^sets/[a-z0-9_]+\\.json$|^download/[a-z0-9_]+\\.zip$", files)))
set_ids <- sub("\\.json$", "", basename(grep("^sets/", files, value = TRUE)))
zip_ids <- sub("\\.zip$", "", basename(grep("^download/", files, value = TRUE)))
# 1. per-set data files exist exactly for the open stages
stopifnot(identical(set_ids, open_ids), identical(zip_ids, open_ids))
stopifnot(!any(c(set_ids, zip_ids) %in% ids[!fresh %in% PUBLISHABLE]))
# 2. ELEFANT-derived sets follow their own redistribution value
ed <- ELEFANT_DERIVED(ids)
stopifnot(length(ed) >= 6, all((ed %in% set_ids) == (fresh[ed] %in% PUBLISHABLE)), all((ed %in% zip_ids) == (fresh[ed] %in% PUBLISHABLE)))
# 3. index.json: metadata-only entries hold nothing beyond META_FIELDS and no file path; open ones point at real files
chk <- fromJSON(file.path(OUT, "index.json"), simplifyVector = FALSE)
stopifnot(length(chk$sets) == length(ids), identical(vapply(chk$sets, `[[`, "", "id"), ids))
for (e in chk$sets) {
  stopifnot(e$redistribution == fresh[[e$id]], identical(e$open, e$redistribution %in% PUBLISHABLE),
            identical(e$basis, unname(BASIS[[e$redistribution]])))
  if (e$open) stopifnot(file.exists(file.path("site", e$set)), file.exists(file.path("site", e$download)))
  else stopifnot(is.null(e$set), is.null(e$download), is.null(e$set_bytes), is.null(e$download_bytes),
                 all(names(e) %in% c(META_FIELDS, "posterior")), is.null(e$posterior), !any(c("taxa", "links", "trees") %in% names(e)))
}
# 4. zip members belong to the zip's own open id; set files name their own id
for (id in open_ids) {
  mem <- system2("unzip", c("-Z1", shQuote(file.path(OUT, "download", paste0(id, ".zip")))), stdout = TRUE)
  stopifnot(length(mem) > 0, startsWith(mem, paste0(id, "/")), !any(grepl("\\.\\./", mem)))
}
# 5. leak scan: sample taxon names of every non-open stage; one found in an open stage's set file must also occur in
#    that open stage's own taxa, trees or layers (a name shared with an open stage is legitimate, anything else is a leak)
sample_names <- unique(unlist(lapply(ids[!fresh %in% PUBLISHABLE], function(id) {
  tx <- rd(file.path(STAGED, id, "taxa.csv"))
  n <- sort(unique(c(tx$taxon, tx$name)), method = "radix"); n <- n[nchar(n) >= 8 & !grepl("[^ -~]|[\"\\\\]", n)]
  c(head(n, 4), tail(n, 4))
})))
leaks <- character()
for (id in open_ids) {
  f <- file.path(OUT, "sets", paste0(id, ".json"))
  js <- readChar(f, file.size(f), useBytes = TRUE)
  hit <- sample_names[vapply(sample_names, grepl, TRUE, x = js, fixed = TRUE, useBytes = TRUE)]
  if (!length(hit)) next
  d <- file.path(STAGED, id)
  src <- unlist(lapply(c(file.path(d, c("taxa.csv", "trees.csv", "layers.csv")), list.files(file.path(d, "trees"), "\\.tre$", full.names = TRUE)),
                       function(p) if (file.exists(p)) readChar(p, file.size(p), useBytes = TRUE)))
  src <- paste(src, collapse = "\n")
  miss <- hit[!vapply(hit, grepl, TRUE, x = src, fixed = TRUE, useBytes = TRUE)]
  if (length(miss)) leaks <- c(leaks, paste0(id, ":", miss))
}
if (length(leaks)) message("LEAKS: ", paste(leaks, collapse = " | "))
stopifnot(length(leaks) == 0)
message(sprintf("licence assertions passed: %d open (sets + downloads), %d metadata-only; leak scan over %d sampled names",
                length(open_ids), sum(!fresh %in% PUBLISHABLE), length(sample_names)))

# ---- size report -------------------------------------------------------------------------------------------------
fs <- file.size(file.path(OUT, files)); o <- order(-fs)
message(sprintf("data/: %d files, %.1f MB total", length(files), sum(fs) / 1e6))
message(paste(sprintf("  %8.2f MB  %s", fs[head(o, 10)] / 1e6, files[head(o, 10)]), collapse = "\n"))
stopifnot(max(fs) < 100e6, sum(fs) < 1e9)
