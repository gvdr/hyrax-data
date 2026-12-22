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
#
# Incremental export (site/build/README.md "Incremental export"). The per-set files (data/sets/<id>.json, the zip or its release asset, the posterior
# assets) and the set's index entry only depend on that stage's folder, its quality row, its review row and this script, so they are kept
# between runs in site/build/.export-state.json (a hash of those inputs per set) and site/build/.export-cache/<id>.rds (the index entry and the
# assets of the set). The global files (index.json, catalogue.json, assets.json, hero.json, metaweb/, metatree/ and their release assets) are
# always rebuilt, from the kept per-set results. The result is byte-identical to a full export.
#   Rscript site/build/export.R                  re-export the sets whose inputs changed since the last export (all of them without a state)
#   Rscript site/build/export.R --only a,b       re-export exactly these sets (forced); every other set is taken from the last export as it is
#                                                (a note lists those whose inputs changed since: they stay stale until the next run)
#   Rscript site/build/export.R --full           delete data/ and the release folder and export everything
# The hash of the code is that of this file down to the catalogue section, plus metaweb/interaction_map.csv, WHICH_TREE.template.md, the R and
# package versions, the release version and the tree_resource ids: editing the global part below, or the files of the global part, re-exports no set.
suppressMessages({ library(ape); library(jsonlite); library(data.table) })
ARGS <- commandArgs(TRUE); FULL <- "--full" %in% ARGS; ONLY <- NULL
if ("--only" %in% ARGS) { ONLY <- unique(unlist(strsplit(ARGS[-seq_len(match("--only", ARGS))], "[, ]+"))); ONLY <- ONLY[nzchar(ONLY)]
  stopifnot("--only needs set ids" = length(ONLY) > 0 && !any(startsWith(ONLY, "--"))) }
stopifnot("usage: export.R [--full | --only <id>[,<id>...]]" = !(FULL && !is.null(ONLY)) && (!is.null(ONLY) || all(ARGS == "--full")))
T0 <- proc.time()[["elapsed"]]; tick <- function(what) message(sprintf("[%6.1fs] %s", proc.time()[["elapsed"]] - T0, what))
Sys.setenv(TZ = "UTC"); Sys.setlocale("LC_COLLATE", "C") -> .
stopifnot(dir.exists(Sys.getenv("HYRAX_STAGED", "model/views")), file.exists("catalogue/catalogue.csv"), dir.exists("site"))

STAGED <- Sys.getenv("HYRAX_STAGED", "model/views")
source("R/stage.R")      # calendar_root() (one rule for the staged and the exported calendar root)
OUT <- "site/data"
SCHEMA_VERSION <- 2L          # 2: sets/<id>.json taxa.name and taxa.resolved are sparse objects {index: value} (entries that differ from taxa.taxon), schema_version in set files
# Normalized interaction type of a link (metaweb/interaction_map.csv, the map the metaweb uses): a stage-specific row wins over the generic
# one; a raw value with no row is "unmapped" (check.R fails on it). The raw `interaction` of a link is kept.
IMAP <- read.csv("metaweb/interaction_map.csv", colClasses = "character", na.strings = "")
interaction_type <- function(stage, raw) {
  sp <- IMAP[!is.na(IMAP$stage_id), ]; ge <- IMAP[is.na(IMAP$stage_id), ]
  i <- match(paste(stage, raw), paste(sp$stage_id, sp$interaction_raw)); j <- match(raw, ge$interaction_raw)
  ifelse(!is.na(i), sp$type[i], ifelse(!is.na(j), ge$type[j], "unmapped"))
}
ZIP_MTIME <- as.POSIXct("2026-01-01 00:00:00", tz = "UTC")
EVIDENCE_ORDER <- c("observed", "gut_contents", "isotope", "coprolite", "adna", "pollen_load", "trace", "den_assemblage", "literature",
                    "expert_metaweb", "inferred_model")
CERTAINTY <- c("high", "medium", "low")
# Fields a non-open stage may carry in index.json. Nothing else.
META_FIELDS <- c("id", "catalogue_id", "title", "kind", "interaction", "sides", "region", "time_frame", "licence",
                 "redistribution", "open", "citation", "source_url", "counts", "quality", "layers", "evidence",
                 "set", "download", "set_bytes", "download_bytes", "stand_in", "tree_provenance", "has_grafted", "tree_variants", "basis", "collapse_summary", "default_variant", "uses_trees", "used_by", "review", "download_host")
PUBLISHABLE <- c("open", "unknown", "restricted")                  # redistribution values whose data are exported
BLOCKED <- character()                                             # redistribution values that are withheld (metadata only); a value listed here must not be in PUBLISHABLE.
                                                                   # Empty since `restricted` (non-commercial terms) is published with its terms; the leak scan below still runs over it.
# basis of a stage (rule in site/build/README.md, "Licence rule"): the builder's `redistribution` is "open" only when every component of
# the set carries an open licence; a component with no stated licence makes it "unknown" (basis facts_no_licence). Safety net: an "open"
# stage whose licence text still says a component states no licence stops the export. open -> licence; unknown -> facts_no_licence; restricted -> read from the licence text of dataset.csv: a source that
# states no licence ("no licence stated") is facts_no_licence, a non-commercial term (CC BY-NC, "non-commercial") is licence_nc; any
# other restricted text stops the export so that it is classified by hand.
NO_LICENCE_RE <- "(?i)\\bno (data |open )?licen[cs]e|licen[cs]e (is )?(not stated|unknown)|not stated|\\bunknown\\b|without a (stated )?licen|all rights reserved"
STATED_LICENCE_RE <- "(?i)\\bCC0|\\bCC[ -]BY|\\bGPL|\\bMIT\\b|\\bBSD|public domain|\\bODbL|\\bCC-?BY"
no_licence_component <- function(l) !is.na(l) && grepl(NO_LICENCE_RE, l, perl = TRUE)
# a no-licence set (basis facts_no_licence) whose licence text also names a component with a stated licence (CC0, CC BY, MIT ...): its LICENCE.txt lists the
# component terms and then says "One or more component sources state no licence"; otherwise it says "The source states no licence" (never both)
mixed_licence <- function(ds) grepl(STATED_LICENCE_RE, ds$licence, perl = TRUE)
GTDB_NOTE <- paste("GTDB: the GTDB tree files in this archive (trees/) are distributed under CC BY-SA 4.0 (https://gtdb.ecogenomic.org).",
                   "That licence applies to the tree files only; the interaction tables and the other data are not offered under it.")
basis_of <- function(ds) {
  r <- ds$redistribution
  if (r == "open") { if (no_licence_component(ds$licence)) stop("open stage ", ds$dataset_id, " has a component without a stated licence: ", ds$licence); return("licence") }
  if (r == "unknown") return("facts_no_licence")
  stopifnot(r == "restricted"); l <- if (is.na(ds$licence)) "" else ds$licence
  if (grepl("no licen[cs]e stated", l, ignore.case = TRUE)) "facts_no_licence"
  else if (grepl("non-?commercial|\\bBY-NC\\b", l, ignore.case = TRUE)) "licence_nc"
  else stop("restricted stage ", ds$dataset_id, " has a licence text that is neither 'no licence stated' nor non-commercial: ", l) }
NC_TEXT <- c("HYRAX is a non-commercial research project and redistributes these data under the source's non-commercial terms, with attribution (CITATION.txt).",
             "The non-commercial terms pass through to anyone reusing the data: do not use or redistribute them commercially.",
             "Components of the data may carry other licences (for example CC0 or CC BY), but this archive as a whole is NOT offered under an open licence.")
NO_LICENCE_MIXED <- "One or more component sources state no licence (see component terms above)."
NO_LICENCE_TEXT <- c("The source states no licence. These are factual data on species interactions and phylogenies, re-derived and redistributed for research with full attribution.",
                     "Cite the original source. Rights-holders who wish to have a dataset removed can open an issue: https://github.com/gvdr/hyrax-data/issues")
# Release assets. GitHub Pages is close to its size limit, so bulky downloads are not published on Pages but staged for a GitHub Release:
# set zips above RELEASE_MIN bytes, the metatree posterior parts and the metaweb CSV/gz downloads. They are written to
# site/release-assets/<version>/ (git-ignored; the lead uploads them with `gh release create`), listed with size and sha256 in
# data/assets.json, and every link in index.json points at the release URL. Version: data-YYYYMMDD of the export date, or HYRAX_RELEASE_VERSION.
RELEASE_MIN <- 20e6
RELEASE_VERSION <- Sys.getenv("HYRAX_RELEASE_VERSION", format(Sys.Date(), "data-%Y%m%d"))
RELEASE_BASE <- "https://github.com/gvdr/hyrax-data/releases/download"
RELEASE_DIR <- file.path("site", "release-assets", RELEASE_VERSION)
asset_url <- function(name) paste0(RELEASE_BASE, "/", RELEASE_VERSION, "/", name)
ASSETS <- list()
sha <- function(f) sub(" .*$", "", system2("sha256sum", shQuote(f), stdout = TRUE))
stage_asset <- function(from, name, kind, id = NA_character_) {       # stage a file as a release asset (hard link when possible, else copy); `from` stays
  dir.create(RELEASE_DIR, recursive = TRUE, showWarnings = FALSE); to <- file.path(RELEASE_DIR, name); stopifnot(!name %in% names(ASSETS)); unlink(to)
  if (!suppressWarnings(file.link(from, to))) stopifnot(file.copy(from, to, overwrite = TRUE))
  ASSETS[[name]] <<- list(kind = kind, id = id, sha256 = sha(to)); asset_url(name)
}
move_asset <- function(from, name, kind, id = NA_character_) { u <- stage_asset(from, name, kind, id); unlink(from); u }   # a file of data/ leaves Pages
METAWEB_RELEASE_RE <- "^(taxa|links|stage_taxa|review|unmatched)(\\.part[0-9]+)?\\.csv(\\.gz)?$"
# ELEFANT-derived sets: their own redistribution value decides, checked explicitly after writing.
ELEFANT_DERIVED <- function(ids) ids[grepl("^elefant_", ids)  | ids %in% c("sym_am_fungi_plants_maarjam", "mammals_plants", "birds_plants")]

# Grafting. A taxon's tip comes from a published tree (taxa.csv tree_id + tip), from a grafted or scaffold tree (taxa.csv
# graft_tree_id + graft_tip + graft_method, else the taxon's first row of grafted.csv), or from nowhere (a node placement or
# nothing). tip_source names which.
GRAFT_METHODS <- c("taxonomic_addition", "pbdb_scaffold", "clade_tree_graft")
TIP_SOURCES <- c("published", GRAFT_METHODS, "node_placed", "unplaced", "collapsed_genus")
GRAFT_LIMITS <- c(genus = 0.6, family = 0.1)   # graft fraction by anchor rank up to which grafted-tree sensitivity runs were measured usable (reconstruction/graft-analysis/README.md, section Threshold)
GRAFT_REASONS <- c(taxonomic_addition = "taxonomic addition (TACT), sensitivity only",
                   pbdb_scaffold = "PBDB taxon tree, not a phylogeny",
                   clade_tree_graft = "clade tree grafted into taxon tree")

rd <- function(f) {
  # read.csv, not fread: fread keeps the doubled quotes of a quoted field that itself starts and ends with a literal quote ("""X""" -> ""X"")
  d <- read.csv(f, colClasses = "character", na.strings = "", encoding = "UTF-8", check.names = FALSE, comment.char = "", stringsAsFactors = FALSE)
  for (j in seq_along(d)) d[[j]][!is.na(d[[j]]) & d[[j]] == ""] <- NA_character_   # quoted "" counts as empty too
  d
}
num <- function(x) suppressWarnings(as.numeric(x))
# Free text of trees.csv as the archive shows it: a repository cache path (`cache/...`) is not in the download, so it is dropped.
no_cache_path <- function(x) { x <- gsub(" ?\\(cache/[^ ,)]*\\)", "", x); x <- gsub("\\(cache/[^ ,)]*, ", "(", x); gsub("cache/[^ ,;)]*", "a repository file that is not in this archive", x) }
na0 <- function(x) ifelse(is.na(x), 0L, as.integer(x))
ord <- function(...) order(..., method = "radix")       # C-locale, stable
jsonify <- function(x, ...) enc2utf8(as.character(toJSON(x, auto_unbox = TRUE, na = "null", null = "null",
                                                          digits = NA, ...)))
write_text <- function(path, txt) { dir.create(dirname(path), recursive = TRUE, showWarnings = FALSE)
  con <- file(path, "wb"); on.exit(close(con)); writeBin(charToRaw(enc2utf8(paste0(txt, "\n"))), con) }
arr <- function(x) I(x)                                   # force a JSON array even for length 1

# ---- reviews (site/build/reviews.R writes reviews.json from the GitHub issues; optional, never required) ---------------------------
# Every index set carries `review` = {status, open_data_errors, reviews}: its entry of reviews.json as is, else the default
# (unreviewed, no reviews). Top level: review_counts (sets per status) and methods_reviews. Names in the reviews are untrusted text.
REVIEWS <- if (file.exists("site/build/reviews.json")) fromJSON("site/build/reviews.json", simplifyVector = FALSE) else NULL
review_of <- function(id) { r <- REVIEWS$sets[[id]]
  if (is.null(r)) list(status = "unreviewed", open_data_errors = 0L, reviews = list()) else r[c("status", "open_data_errors", "reviews")] }

# ---- read the store ---------------------------------------------------------------------------------------------
ids <- sort(list.files(STAGED))
# tree_resource stages (kind tree_resource, the foss_tree_* stages): other sets are linked to them through uses_trees / used_by
RESOURCE_IDS <- ids[vapply(ids, function(id) rd(file.path(STAGED, id, "dataset.csv"))$kind, "") == "tree_resource"]
stopifnot(length(ids) > 0)
quality <- fread("site/build/quality.csv", data.table = FALSE, encoding = "UTF-8")   # written by site/build/quality.R
QUALITY_NUM <- c("row_tree_support", "col_tree_support", "row_surrogate_share", "col_surrogate_share",
                 "polytomies_resolved", "link_completeness", "n_sources", "row_singleton_share",
                 "col_singleton_share", "effort_degree_rho", "phylo_score", "sampling_score",
                 "row_tree_penalty", "col_tree_penalty",
                 "phylo_lo", "phylo_hi", "sampling_lo", "sampling_hi", "phylo_score_weak", "sampling_score_weak",
                 "row_alt_support", "col_alt_support")             # new columns are appended: existing fields keep name and order
QUALITY_IDX_TXT <- c("basis", "notes", "phylo_support_kind", "completeness_kind", "withheld_reason", "weak_basis")   # text kept in index.json quality, after the numbers
QUALITY_TXT <- c(support_basis = "support_basis", completeness_basis = "completeness_basis", notes = "notes", basis = "basis", weak_basis = "weak_basis")

# ---- incremental export: which sets must be exported again ----------------------------------------------------------------------
# key of a set = hash of (code, stage folder, quality row, review row, tree_resource ids); see the header. State: .export-state.json (keys), cache:
# .export-cache/<id>.rds (index entry, assets, written files with their sizes). A cache is used only when its files are all still there.
STATE_FILE <- "site/build/.export-state.json"; CACHE_DIR <- "site/build/.export-cache"
md5_text <- function(x) { f <- tempfile(); on.exit(unlink(f)); writeBin(charToRaw(enc2utf8(paste(x, collapse = "\n"))), f); unname(tools::md5sum(f)) }
stage_hash <- function(id) { d <- file.path(STAGED, id); fs <- sort(list.files(d, recursive = TRUE, all.files = TRUE, no.. = TRUE), method = "radix")
  md5_text(paste(fs, unname(tools::md5sum(file.path(d, fs))), sep = "\t")) }
quality_hash <- function(id) { q <- quality[quality$dataset == id, , drop = FALSE]
  md5_text(c(nrow(q), names(q), unlist(lapply(q, function(v) if (is.numeric(v)) format(v, digits = 17) else as.character(v))))) }
CODE_LINES <- readLines("site/build/export.R", warn = FALSE, encoding = "UTF-8")
CODE_END <- grep("^# ---- catalogue: build status", CODE_LINES); stopifnot(length(CODE_END) == 1)       # per-set code ends here; what follows is the global part
CODE_HASH <- md5_text(c(CODE_LINES[seq_len(CODE_END - 1)], unname(tools::md5sum(c("metaweb/interaction_map.csv", "site/build/WHICH_TREE.template.md"))),
                        R.version.string, vapply(c("ape", "jsonlite", "data.table"), function(p) as.character(packageVersion(p)), ""),
                        RELEASE_VERSION, format(RELEASE_MIN, scientific = FALSE)))
INPUTS <- lapply(setNames(ids, ids), function(id) list(stage = stage_hash(id), quality = quality_hash(id), review = md5_text(jsonify(review_of(id)))))
KEYS <- vapply(ids, function(id) md5_text(c(CODE_HASH, unlist(INPUTS[[id]]), md5_text(RESOURCE_IDS))), "")
cache_file <- function(id) file.path(CACHE_DIR, paste0(id, ".rds"))
cache_read <- function(id) { f <- cache_file(id); if (!file.exists(f)) return(NULL)
  cc <- tryCatch(readRDS(f), error = function(e) NULL)
  if (is.null(cc) || !all(file.exists(names(cc$files))) || !identical(unname(file.size(names(cc$files))), unname(cc$files))) NULL else cc }
old <- if (!FULL && file.exists(STATE_FILE)) tryCatch(fromJSON(STATE_FILE, simplifyVector = FALSE), error = function(e) NULL) else NULL
if (!is.null(old) && !identical(old$version, 1L)) old <- NULL
CACHED <- list(); STALE <- character()
if (!is.null(old)) for (id in ids) { cc <- cache_read(id); if (is.null(cc)) next
  ok <- identical(old$sets[[id]]$key, KEYS[[id]]) && identical(cc$key, KEYS[[id]])
  if (ok || (!is.null(ONLY) && !id %in% ONLY && identical(cc$key, old$sets[[id]]$key))) CACHED[[id]] <- cc    # --only: the sets not listed are kept as they are
  if (!ok && !is.null(ONLY) && !id %in% ONLY) STALE <- c(STALE, id) }
if (!is.null(ONLY)) { stopifnot("--only names a set that is not in the store" = all(ONLY %in% ids)); CACHED[ONLY] <- NULL }
TODO <- setdiff(ids, names(CACHED))
tick(sprintf("%s: %d of %d sets to export, %d unchanged%s", if (is.null(old)) "full export" else if (!is.null(ONLY)) "export of the listed sets" else "incremental export",
             length(TODO), length(ids), length(CACHED), if (length(STALE)) sprintf("; NOT re-exported although their inputs changed (not in --only): %s", paste(STALE, collapse = ", ")) else ""))
if (is.null(old)) {       # no usable state: everything from scratch
  unlink(OUT, recursive = TRUE); unlink(RELEASE_DIR, recursive = TRUE); unlink(CACHE_DIR, recursive = TRUE); dir.create(OUT, recursive = TRUE)
} else {                  # global files are rebuilt below; the files of the sets to export again and of sets that left the store are removed
  unlink(file.path(OUT, c("index.json", "catalogue.json", "hero.json", "assets.json", "metaweb", "metatree")), recursive = TRUE)
  for (id in TODO) unlink(c(file.path(OUT, "sets", paste0(id, ".json")), file.path(OUT, "download", paste0(id, ".zip")), cache_file(id),
                            file.path(RELEASE_DIR, c(paste0(id, ".zip"), list.files(RELEASE_DIR, paste0("^", id, "--"))))))
  for (d in c("sets", "download")) { fs <- list.files(file.path(OUT, d)); unlink(file.path(OUT, d, fs[!sub("\\.(json|zip)$", "", fs) %in% ids])) }
  unlink(file.path(CACHE_DIR, setdiff(list.files(CACHE_DIR), paste0(ids, ".rds"))))
}

read_stage <- function(id) {
  d <- file.path(STAGED, id); f <- function(n) file.path(d, n)
  ds <- rd(f("dataset.csv")); stopifnot(nrow(ds) == 1, ds$dataset_id == id)
  stopifnot(ds$redistribution %in% c("open", "restricted", "unknown", BLOCKED), !any(BLOCKED %in% PUBLISHABLE))
  gr <- if (file.exists(f("grafted.csv"))) rd(f("grafted.csv")) else NULL
  if (!is.null(gr)) { stopifnot(c("taxon", "tree_id", "tip_label", "method") %in% names(gr), gr$method %in% GRAFT_METHODS,
                                !anyDuplicated(gr[c("tree_id", "tip_label")])) }
  if (!is.null(gr) && !nrow(gr)) gr <- NULL
  list(id = id, dir = d, ds = ds, taxa = rd(f("taxa.csv")), links = rd(f("links.csv")), trees = rd(f("trees.csv")),
       layers = if (file.exists(f("layers.csv"))) rd(f("layers.csv")) else NULL, grafted = gr,
       feasibility = if (file.exists(f("placement_feasibility.csv"))) rd(f("placement_feasibility.csv")) else NULL,   # M5: views only
       overlaps = if (file.exists(f("overlaps.csv"))) rd(f("overlaps.csv")) else NULL,
       validation = if (file.exists(f("graft_validation.csv"))) rd(f("graft_validation.csv")) else NULL)
}

# A tree that taxa.csv names as a graft tree (graft_tree_id) but grafted.csv has no rows for (e.g. a pre-imputed Fish Tree of Life set)
# is never typed published: its rows are made up from taxa.csv (taxon, graft tip, graft method) so that role, grafted tips and
# provenance follow the taxa. The gap is reported on the console and by check.R (the zip's grafted.csv must list every grafted tree).
augment_grafted <- function(st) {
  tx <- st$taxa; if (!"graft_tree_id" %in% names(tx)) return(st)
  gr <- st$grafted; have <- if (is.null(gr)) character() else unique(gr$tree_id)
  w <- which(!is.na(tx$graft_tree_id) & !tx$graft_tree_id %in% have)
  if (!length(w)) return(st)
  meth <- if ("graft_method" %in% names(tx)) tx$graft_method[w] else rep(NA_character_, length(w))
  stopifnot(tx$graft_tree_id[w] %in% st$trees$tree_id, meth %in% GRAFT_METHODS, !is.na(tx$graft_tip[w]))
  add <- data.frame(taxon = tx$taxon[w], tree_id = tx$graft_tree_id[w], tip_label = tx$graft_tip[w], method = meth, stringsAsFactors = FALSE)
  st$grafted <- as.data.frame(rbindlist(list(gr, add), fill = TRUE))
  message("  note: grafted.csv of ", st$id, " has no rows for ", paste(unique(add$tree_id), collapse = ", "), " (", nrow(add), " taxa); rows made up from taxa.csv")
  st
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
  for (t in names(role)[role == "grafted"]) {   # a tree grafted onto a scaffold (base `<tree>` has role scaffold) is itself a scaffold-variant tree
    b <- sub("_grafted$", "", t); if (b != t && b %in% names(role) && identical(unname(role[[b]]), "scaffold")) role[[t]] <- "scaffold" }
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
  col <- tx$taxon %in% st$collapse$taxa
  ifelse(pub, "published", ifelse(!is.na(gl$tree), gl$method, ifelse(col, "collapsed_genus", ifelse(node, "node_placed", "unplaced"))))
}

# ---- genus-collapsed variant --------------------------------------------------------------------------------------------
# A display/export transformation of a PUBLISHED tree, not imputation. A taxon of rank genus without a tip, placed by mrca:/crown:
# over congeners (or stem: of the single congener), is a node of the tree: its anchor species become empty columns of an interaction
# matrix. Where the anchor tips are all the congeners of that genus in the tree, carry no taxon of their own and form a monophyletic
# group, the genus clade is replaced by ONE tip named for the taxon, attached at the clade's stem node (branch running to the
# present for an extant taxon, to age_ma for a fossil): the genus-level collapse convention of rtrees (Li 2023, Ecography,
# doi:10.1111/ecog.06643) and V.PhyloMaker (Jin & Qian 2019, Ecography, doi:10.1111/ecog.04434). Anything else stays a fan at its
# node, with the reason recorded. The collapsed tree is `<tree>_collapsed`; a posterior is collapsed sample by sample.
tip_genus <- function(x) sub("[_ ].*$", "", x)
# Per node of tr: tips below it, and the smallest and largest genus code among them (code > 0: a genus of interest; code < 0: a tip of
# no interest, one code per tip, so any node holding such a tip is impure).
clade_stats <- function(tr, code) {
  n <- Ntip(tr); nn <- tr$Nnode
  e <- tr$edge[ape::postorder(tr), , drop = FALSE]; p <- e[, 1]; ch <- e[, 2]
  cnt <- c(rep(1L, n), integer(nn)); mn <- c(code, rep(Inf, nn)); mx <- c(code, rep(-Inf, nn))
  for (i in seq_along(p)) { a <- p[i]; b <- ch[i]; cnt[a] <- cnt[a] + cnt[b]
    if (mn[b] < mn[a]) mn[a] <- mn[b]; if (mx[b] > mx[a]) mx[a] <- mx[b] }
  list(cnt = cnt, mn = mn, mx = mx)
}
# Node holding exactly the tips of genus g (size[g] tips): NA when the genus is not monophyletic in tr.
genus_nodes <- function(tr, code, size) {
  s <- clade_stats(tr, code)
  vapply(seq_along(size), function(g) { w <- which(s$mn == g & s$mx == g); if (!length(w)) return(NA_integer_)
    v <- w[which.max(s$cnt[w])]; if (s$cnt[v] == size[g]) as.integer(v) else NA_integer_ }, 1L)
}
# Replace each genus clade (tip labels G[[k]], monophyletic in tr) by one tip `label[k]` on the clade's stem: the tip kept is the
# youngest of the clade, so the branch from the stem node runs to the present; a fossil (age > 0) ends at age Myr before the
# present (the oldest tip of tr, ultrametric trees only).
collapse_tree <- function(tr, G, label, age) {
  n <- Ntip(tr); dep <- node.depth.edgelength(tr)
  rep1 <- vapply(G, function(g) g[which.max(dep[match(g, tr$tip.label)])], "")
  drop <- setdiff(unlist(G), rep1)
  out <- if (length(drop)) drop.tip(tr, drop) else tr
  out$tip.label[match(rep1, out$tip.label)] <- label
  if (any(age > 0)) { P <- max(dep[seq_len(n)]); d2 <- node.depth.edgelength(out)
    for (k in which(age > 0)) { ei <- which(out$edge[, 2] == match(label[k], out$tip.label))
      out$edge.length[ei] <- (P - age[k]) - d2[out$edge[ei, 1]] } }
  out
}
is_ultra <- function(tr) { d <- node.depth.edgelength(tr)[seq_len(Ntip(tr))]; (max(d) - min(d)) <= 1e-4 * max(max(d), 1e-9) + 1e-9 }
safe_label <- function(x) gsub("[][ (),:;'\"]", "_", x)
count_obj <- function(x) { tb <- table(x); v <- as.list(as.integer(tb)); names(v) <- as.character(names(tb)); if (!length(v)) names(v) <- character(); v[order(names(v), method = "radix")] }

# Decide, for every genus-rank taxon without a tip and with a node placement, whether its genus clade is collapsed; build the
# collapsed tree of every tree that has a collapsed genus (and its posterior). Returns:
#   taxa, label, tree: the collapsed taxa, their tip label and the id of their collapsed tree;
#   audit: one row per candidate (tree, taxon, genus, outcome collapsed/fan, reason, n_anchor_tips, anchor_tips);
#   trees: data.frame of trees.csv rows for the collapsed trees (src_file/src_posterior are files in tempdir);
#   info: per collapsed tree, the summary of the JSON `collapse` object; summary: counts for the index.
compute_collapse <- function(st) {
  none <- list(taxa = character(), label = character(), tree = character(), audit = NULL, trees = NULL, info = list(),
               summary = list(genera_collapsed = 0L, genera_fan = 0L, anchor_tips_removed = 0L, fan_reasons = count_obj(character())))
  tx <- st$taxa; trs <- st$trees; roles <- tree_roles(st)
  pubids <- names(roles)[roles == "published"]
  p <- ifelse(is.na(tx$placement), "", tx$placement)
  anc <- regmatches(p, regexec("^(mrca|crown|stem):(.*)$", p))
  has_tip <- !is.na(tx$tree_id) & !is.na(tx$tip)
  cand <- which(tx$rank %in% "genus" & !has_tip & lengths(anc) == 3L)
  if (!length(cand)) return(none)
  gl <- taxon_graft(st); age <- num(tx$age_ma); age[is.na(age)] <- 0
  cache <- new.env()
  get_tree <- function(id) { if (is.null(cache[[id]])) { t <- read.tree(file.path(st$dir, trs$file[match(id, trs$tree_id)])); t$node.label <- NULL
      d <- node.depth.edgelength(t); cache[[id]] <- list(tr = t, dep = d, ultra = is_ultra(t), taken = tx$tip[!is.na(tx$tree_id) & tx$tree_id == id & !is.na(tx$tip)]) }
    cache[[id]] }
  res <- vector("list", length(cand))   # per candidate: list(tree, taxon, genus, G, reason)
  for (j in seq_along(cand)) {
    i <- cand[j]; a <- anc[[i]]; tips <- strsplit(a[3], ",", fixed = TRUE)[[1]]
    g <- tip_genus(if (!is.na(tx$resolved[i])) tx$resolved[i] else tx$taxon[i])
    pt <- if ("placement_tree" %in% names(tx)) tx$placement_tree[i] else NA_character_
    if (is.na(pt)) for (id in pubids) if (all(tips %in% get_tree(id)$tr$tip.label)) { pt <- id; break }
    r <- list(tree = pt, taxon = tx$taxon[i], genus = g, G = character(), reason = NA_character_)
    fail <- function(why) { r$reason <<- why; NULL }
    if (is.na(pt) || !pt %in% pubids) fail("placement tree is not a published tree of the set")
    else if (!is.na(gl$tree[i])) fail("taxon has a graft tip")
    else {
      T0 <- get_tree(pt); lab <- T0$tr$tip.label; r$G <- lab[tip_genus(lab) == g]
      if (!all(tips %in% lab)) fail("anchor tips are not tips of the tree")
      else if (!all(tip_genus(tips) == g)) fail("anchor tips are not congeners of the genus")
      else if (a[2] == "stem" && length(r$G) > 1L) fail("stem placement on a genus with several tips")
      else if (any(r$G %in% T0$taken)) fail("anchor tips carry taxa of their own")
    }
    res[[j]] <- r
  }
  tid <- vapply(res, function(r) r$tree, ""); tid[is.na(tid)] <- ""
  key <- paste(tid, vapply(res, `[[`, "", "genus"))
  for (j in seq_along(res)) if (is.na(res[[j]]$reason) && sum(key == key[j]) > 1L) res[[j]]$reason <- "several taxa on one genus"
  spec <- list()
  for (id in unique(tid[vapply(res, function(r) is.na(r$reason), TRUE)])) {
    T0 <- get_tree(id); js <- which(tid == id & vapply(res, function(r) is.na(r$reason), TRUE)); tr <- T0$tr
    code <- -seq_len(Ntip(tr)); size <- integer(length(js))
    for (k in seq_along(js)) { G <- res[[js[k]]]$G; code[match(G, tr$tip.label)] <- k; size[k] <- length(G) }
    nodes <- genus_nodes(tr, code, size); root <- Ntip(tr) + 1L
    for (k in seq_along(js)) { r <- res[[js[k]]]; v <- nodes[k]; i <- cand[js[k]]
      why <- if (is.na(v)) "genus is not monophyletic in the tree" else if (v == root) "genus is the whole tree" else NA_character_
      if (is.na(why)) { lab <- safe_label(r$taxon)
        if (lab %in% setdiff(tr$tip.label, r$G)) why <- "tip label clashes with a tree tip"
        else if (age[i] > 0) { if (!T0$ultra) why <- "fossil genus on a non-ultrametric tree"
          else { par <- tr$edge[match(v, tr$edge[, 2]), 1]; if (max(T0$dep[seq_len(Ntip(tr))]) - age[i] <= T0$dep[par]) why <- "fossil age is older than the stem node" } } }
      res[[js[k]]]$reason <- why }
  }
  ok <- vapply(res, function(r) is.na(r$reason), TRUE)
  audit <- data.frame(tree = tid, taxon = vapply(res, `[[`, "", "taxon"), genus = vapply(res, `[[`, "", "genus"),
                      outcome = ifelse(ok, "collapsed", "fan"), reason = ifelse(ok, "genus monophyletic in this set's pruned tree (a placement note judges the full source tree), anchor tips carry no taxon", vapply(res, function(r) r$reason, "")),
                      n_anchor_tips = vapply(res, function(r) length(r$G), 0L), anchor_tips = vapply(res, function(r) paste(r$G, collapse = ";"), ""),
                      stringsAsFactors = FALSE)
  audit <- audit[order(audit$tree, audit$taxon, method = "radix"), ]; rownames(audit) <- NULL
  out <- list(taxa = character(), label = character(), tree = character(), audit = audit, trees = NULL, info = list(),
              summary = list(genera_collapsed = sum(audit$outcome == "collapsed"), genera_fan = sum(audit$outcome == "fan"),
                             anchor_tips_removed = sum(audit$n_anchor_tips[audit$outcome == "collapsed"]),
                             fan_reasons = count_obj(audit$reason[audit$outcome == "fan"])))
  tmp <- file.path(tempdir(), "collapsed", st$id); dir.create(tmp, recursive = TRUE, showWarnings = FALSE)
  rows <- list()
  for (id in unique(tid[ok])) {
    js <- which(ok & tid == id); b <- match(id, trs$tree_id); cid <- paste0(id, "_collapsed"); tr <- get_tree(id)$tr
    G <- lapply(res[js], `[[`, "G"); lab <- safe_label(vapply(res[js], `[[`, "", "taxon")); ag <- age[cand[js]]
    ct <- collapse_tree(tr, G, lab, ag)
    f <- file.path(tmp, paste0(cid, ".tre")); write.tree(ct, f, digits = 8)
    post <- NA_character_; kept <- 0L; skipped <- 0L; total <- 0L; pf <- NA_character_
    if (!is.na(trs$posterior[b])) {
      pf <- file.path(tmp, paste0(cid, ".posterior.tre.gz")); total <- as.integer(trs$n_samples[b])
      code <- -seq_len(Ntip(tr)); size <- lengths(G); for (k in seq_along(G)) code[match(G[[k]], tr$tip.label)] <- k
      con <- gzfile(file.path(st$dir, trs$posterior[b]), "rt")
      oc <- gzfile(pf, "wb"); lines <- character()
      repeat { l <- readLines(con, n = 50); if (!length(l)) break; l <- l[nzchar(l)]; if (!length(l)) next
        tt <- read.tree(text = l); if (inherits(tt, "phylo")) tt <- list(tt)
        for (s in tt) {
          if (!setequal(s$tip.label, tr$tip.label)) s <- keep.tip(s, tr$tip.label)
          cs <- code[match(s$tip.label, tr$tip.label)]
          if (anyNA(genus_nodes(s, cs, size))) { skipped <- skipped + 1L; next }
          lines <- c(lines, write.tree(collapse_tree(s, G, lab, ag), digits = 8)); kept <- kept + 1L }
        if (length(lines) >= 200) { writeLines(lines, oc); lines <- character() } }
      if (length(lines)) writeLines(lines, oc); close(oc); close(con)
      if (kept == 0L) { unlink(pf); pf <- NA_character_ }
    }
    fans <- audit$reason[audit$tree == id & audit$outcome == "fan"]
    out$info[[cid]] <- list(genera_collapsed = length(js), genera_fan = length(fans), anchor_tips_removed = sum(lengths(G)),
                            fan_reasons = count_obj(fans), samples_base = total, samples_kept = kept, samples_skipped = skipped)
    rows[[length(rows) + 1]] <- data.frame(tree_id = cid, file = file.path("trees", paste0(cid, ".tre")), clade = trs$clade[b],
      source = paste0("HYRAX export: published tree `", id, "` cut at genus (", length(js), " genus clades, ", sum(lengths(G)), " anchor tips, replaced by one tip each on the clade's stem; without adding taxa or imputing positions)"),
      choice = paste0("genus-level view of `", id, "`: the reference tree with every monophyletic genus whose tips carry no taxon of their own as one tip named for the genus taxon; other genera keep their tips (rtrees / V.PhyloMaker genus convention)"),
      n_tips = Ntip(ct), ultrametric = toupper(as.character(is_ultra(ct))), root_age_ma = trs$root_age_ma[b],
      posterior = if (is.na(pf)) NA_character_ else file.path("trees", paste0(cid, ".posterior.tre.gz")), n_samples = as.character(kept),
      posterior_source = if (is.na(pf)) paste0("none", if (total > 0) paste0(": no sample of the ", total, " base posterior samples has every collapsed genus monophyletic") else ": the base tree has no posterior")
                         else paste0(kept, " of the ", total, " posterior samples of `", id, "` with the same genus collapse applied to each; ", skipped, " samples skipped because a collapsed genus is not monophyletic in them"),
      src_file = f, src_posterior = pf, stringsAsFactors = FALSE)
    out$taxa <- c(out$taxa, tx$taxon[cand[js]]); out$label <- c(out$label, lab); out$tree <- c(out$tree, rep(cid, length(js)))
  }
  out$trees <- rows
  out
}

# Tree variants offered to the user: published (the source's trees), collapsed (trees whose id ends `_collapsed`: taxa collapsed to a
# coarser rank, never grafted), grafted (`<tree>_grafted`), scaffold (taxon tree). A variant folder in the zip: trees/<variant>/.
VARIANTS <- c("published", "collapsed", "grafted", "scaffold")
variant_of <- function(st) {
  role <- tree_roles(st)
  setNames(ifelse(role == "published" & grepl("_collapsed$", names(role)), "collapsed", unname(role)), names(role))
}
# Taxa whose published tip was put there by the builder (a tip of the tree file grafted or attached when the builder made it, not a tip
# of the source's tree): the taxa.csv `graft_method` is set, or placement_source / source_placement records a graft, an attach_fossil
# call or an AVOTREX code. Such a tip stays `published` in the provenance counts; it counts towards the graft fraction.
BUILDER_GRAFT_RE <- "(?i)attach_fossil|graft|avotrex.*\\b(codes?|rules?)\\b|^avotrex:"
builder_grafted <- function(st) {
  tx <- st$taxa; pub <- !is.na(tx$tree_id) & !is.na(tx$tip)
  txt <- function(nm) if (nm %in% names(tx)) ifelse(is.na(tx[[nm]]), "", tx[[nm]]) else rep("", nrow(tx))
  gm <- if ("graft_method" %in% names(tx)) !is.na(tx$graft_method) else rep(FALSE, nrow(tx))
  pub & (gm | grepl(BUILDER_GRAFT_RE, paste(txt("placement_source"), txt("source_placement")), perl = TRUE))
}
# Per variant present: its trees and, per side, the share of the taxa with a tip on that variant whose tip is grafted: taxa of
# grafted.csv on the variant's trees without a tip on a published tree, and builder-made grafts (builder_grafted), over those and the
# taxa with a published tip. Published and collapsed variants count only the builder grafts. null when the side has no taxon with a tip.
variants_of_stage <- function(st) {
  v <- variant_of(st); tx <- st$taxa; gr <- st$grafted
  sides <- sort(unique(tx$side), method = "radix"); pub <- !is.na(tx$tree_id) & !is.na(tx$tip)
  bg <- builder_grafted(st)
  out <- list()
  for (k in VARIANTS) {
    ids <- names(v)[v == k]; if (!length(ids)) next
    gt <- if (is.null(gr)) character() else unique(gr$taxon[gr$tree_id %in% ids & !is.na(gr$taxon)])
    frac <- lapply(setNames(sides, sides), function(s) {
      g <- sum(tx$side == s & pub & bg) + if (k %in% c("published", "collapsed")) 0L else sum(tx$side == s & !pub & tx$taxon %in% gt)
      d <- sum(tx$side == s & pub) + if (k %in% c("published", "collapsed")) 0L else sum(tx$side == s & !pub & tx$taxon %in% gt)
      if (d == 0) NA_real_ else round(g / d, 4) })
    e <- list(variant = k, tree_ids = arr(ids), graft_fraction_by_side = frac)
    if (k == "collapsed") e[c("genera_collapsed", "anchor_tips_removed")] <- st$collapse$summary[c("genera_collapsed", "anchor_tips_removed")]
    out[[length(out) + 1]] <- e
  }
  I(out)
}


# Stand-in / derived trees (flagged for open AND metadata-only stages; only tree id, clade and a reason are exported).
# Matched on trees.csv source + choice + posterior_source; the regex family is that of site/build/quality.R plus the
# Del Risco family-level synthesis, trees re-dated here, and trees rebuilt from a published figure.
STANDIN_REASONS <- list(
  c("UPGMA", "UPGMA tree built here from distances, not a published phylogeny"),
  c("STAND-IN|built here", "stand-in tree built here, not a published phylogeny"),
  c("(?i)re-?scaled to Myr|scaled to Myr|made ultrametric|Not an authors' dated tree", "published tree made ultrametric and/or rescaled to Myr with a single factor here, not the authors' dated tree"),
  c("Del Risco", "family-level synthesis tree (Open Tree of Life, Del Risco et al. 2024) carrying taxa below family on family stems"),
  c("extant[- ]only|MCC[- ]only", "extant-only or consensus-only stand-in tree"),
  c("re-dated|dated with ape::chronos", "topology re-dated here (chronos) on chosen calibrations, not the authors' dating"),
  c("read from the drawing|vector PDF", "tree reconstructed here from a published figure"),
  c("(?i)scaffold|taxon tree|taxonomy scaffold|not a phylogeny", "taxonomy scaffold or taxon tree (classification), not a phylogeny"),
  c("tips are FAMILIES", "family-level tree (tips are families); taxa below family sit on family stems, not on tips"),
  c("secondary calibrations", "secondary-dated tree (topology from a taxonomy or supertree, ages from secondary calibrations; deep nodes highly uncertain)"))
# Grafted, scaffold and clade-grafted trees are listed too (reasons GRAFT_REASONS for the methods their grafted.csv rows use).
# A README line calls tree `id` a stand-in only when the backticked id is followed, within the same clause (80 characters, no
# sentence end), by a stand-in word: "`bacteria`: ... a stand-in time scale" counts, "PHYLACINE stand-in masses" does not.
# A folder written by `hyrax build-view` (a view of the HYRAX model) carries its recipe: the structured fields of the recipe (trees.csv
# stand_in_reason and monophyly_audit, refs.csv cite_<key> rows) replace what is read out of README.md for a store/staged folder.
is_view <- function(st) file.exists(file.path(st$dir, "recipe.yaml"))
readme_says_standin <- function(id, lines)
  any(grepl(paste0("`", gsub("([.|()\\^{}+$*?\\[\\]\\\\])", "\\\\\\1", id), "`[^.;]{0,80}(?i:stand-in|re-?scaled|re-?dated|made ultrametric)"), lines, perl = TRUE))
stand_in_trees <- function(st) {
  tr <- st$trees; gr <- st$grafted
  txt <- paste(ifelse(is.na(tr$source), "", tr$source), ifelse(is.na(tr$choice), "", tr$choice),
               ifelse(is.na(tr$posterior_source), "", tr$posterior_source))
  out <- list()
  rf <- file.path(st$dir, "README.md")   # README lines that call a tree a stand-in, rescaled or re-dated
  rdl <- if (!is_view(st) && file.exists(rf)) grep("(?i)stand-in|re-?scaled|re-?dated|made ultrametric", readLines(rf, warn = FALSE, encoding = "UTF-8"), value = TRUE, perl = TRUE) else character()
  tx <- st$taxa; on <- !is.na(tx$tree_id) & !is.na(tx$tip)   # taxa whose tip is a stand-in for them (the rule of quality.R: a non-exact name match or stand_in TRUE)
  sin <- on & ((if ("match" %in% names(tx)) !is.na(tx$match) & !tx$match %in% c("exact", "synonym", "spelling") else FALSE) | (if ("stand_in" %in% names(tx)) tx$stand_in %in% "TRUE" else FALSE))
  nsi <- vapply(tr$tree_id, function(t) sum(sin & tx$tree_id %in% t), 0L); non <- vapply(tr$tree_id, function(t) sum(on & tx$tree_id %in% t), 0L)
  for (i in seq_len(nrow(tr))) {
    hit <- Filter(function(r) grepl(r[1], txt[i], perl = TRUE), STANDIN_REASONS)
    if (!is.null(gr) && tr$tree_id[i] %in% gr$tree_id) hit <- Filter(function(r) !grepl("scaffold", r[1]), hit)   # a grafted or scaffold tree states its method below
    if (grepl("UPGMA", txt[i])) hit <- Filter(function(r) r[1] != "STAND-IN|built here", hit)
    why <- vapply(hit, `[`, "", 2)
    if (!is.null(gr) && tr$tree_id[i] %in% gr$tree_id)
      why <- c(unname(GRAFT_REASONS[GRAFT_METHODS[GRAFT_METHODS %in% gr$method[gr$tree_id == tr$tree_id[i]]]]), why)
    if (nsi[i] > 0) why <- c(why, sprintf("%d of %d taxa on this tree sit on the tip of a stand-in (a congener, related genus or genus representative: `match` in taxa.csv), not on a tip of their own", nsi[i], non[i]))
    sir <- if ("stand_in_reason" %in% names(tr)) tr$stand_in_reason[i] else NA_character_
    if (!length(why) && !is.na(sir) && nzchar(sir)) why <- sir
    else if (!length(why) && length(rdl) && readme_says_standin(tr$tree_id[i], rdl)) why <- "stand-in, rescaled or re-dated tree according to the stage README, not the authors' published phylogeny"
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

# tree_resource stages a stage draws on: the resource's stage id named in the text of its trees.csv (tree id, clade, source, choice,
# posterior_source); a resource never uses itself. Sorted; only stages that exist (RESOURCE_IDS).
uses_trees <- function(st) {
  tt <- paste(unlist(st$store_trees[intersect(c("tree_id", "clade", "source", "choice", "posterior_source"), names(st$store_trees))]), collapse = " ")
  r <- setdiff(RESOURCE_IDS[vapply(RESOURCE_IDS, grepl, TRUE, x = tt, fixed = TRUE)], st$id)
  sort(r, method = "radix")
}

# M5. Placement feasibility of a view (placement_feasibility.csv, written by `hyrax build-views`): per node-placed taxon, the instances
# (posterior draws the set holds, or the reference tree when it has no posterior) in which the placement resolves, with the counts by status.
# It measures how consistent the placement rule is with the posterior, not whether the placement is correct. Counts, never the rounded share, decide
# the bands (under 50%, 50 to under 95%, 95% or more), over the assessable taxa only: a taxon whose placement tree keeps only fossils placed on it, whose named clade is
# not a clade on the reference tree, or whose crown names one tip has share NA and a feasibility_note (FEAS_NOTES): there the share would measure the clade list.
FEAS_NOTES <- c("fossil_only_tree", "clade_not_monophyletic_on_reference", "single_member_clade")
feas_assessable <- function(pf) is.na(pf$feasibility_note)
feas_summary <- function(pf) {
  if (is.null(pf) || !nrow(pf)) return(NULL)
  ok <- feas_assessable(pf); ni <- as.integer(pf$n_instances)[ok]; nr <- as.integer(pf$n_resolved)[ok]; sh <- nr / ni
  why <- table(factor(pf$feasibility_note[!ok], FEAS_NOTES)); why <- why[why > 0]
  list(n_taxa = nrow(pf), n_assessable = sum(ok), lt50 = sum(sh < 0.5), from50_to95 = sum(sh >= 0.5 & sh < 0.95), ge95 = sum(sh >= 0.95), all_draws = sum(nr == ni),
       min_instances = if (any(ok)) min(ni) else NULL, max_instances = if (any(ok)) max(ni) else NULL,
       not_assessable = if (length(why)) setNames(as.list(as.integer(why)), names(why)) else setNames(list(), character()))
}
# Sets that share interactions with this one (overlaps.csv, from the overlap report of the model build): the top OVERLAP_TOP by shared
# interactions (same concept pair, interaction type and layer), and the number of such sets.
OVERLAP_TOP <- 5L
overlaps_entry <- function(st) {
  ov <- st$overlaps; if (is.null(ov)) return(NULL)
  ov <- ov[order(-as.integer(ov$shared_interactions), ov$dataset, method = "radix"), , drop = FALSE]; top <- head(ov, OVERLAP_TOP)
  list(n_sets = nrow(ov), top = lapply(seq_len(nrow(top)), function(i) list(id = top$dataset[i], shared_interactions = as.integer(top$shared_interactions[i]),
         shared_records = as.integer(top$shared_records[i]), shared_concepts = as.integer(top$shared_concepts[i]), shared_sources = as.integer(top$shared_sources[i]))))
}

metadata_entry <- function(st) {
  ds <- st$ds; tx <- st$taxa; lk <- st$links; tr <- st$store_trees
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
  e <- list(
    id = st$id, catalogue_id = ds$catalogue_id, title = ds$title, kind = ds$kind, interaction = ds$interaction,
    sides = list(a = ds$side_a, b = ds$side_b), region = ds$region, time_frame = ds$time_frame,
    licence = ds$licence, redistribution = ds$redistribution, open = ds$redistribution %in% PUBLISHABLE,
    basis = basis_of(ds),
    citation = ds$citation, source_url = ds$source_url,
    counts = list(taxa = nrow(tx), by_side = by_side, placed = sum(placed), tip_placed = sum(tip_placed),
                  links = nrow(lk), pairs = nrow(unique(lk[c("a", "b")])), layers = nrow(lt), trees = nrow(tr),
                  samples = sum(na0(tr$n_samples))),
    quality = if (nrow(q) == 1) as.list(q[c(QUALITY_NUM, QUALITY_IDX_TXT)]) else NULL,
    layers = lapply(seq_len(nrow(lt)), function(i)
      list(layer = lt$layer[i], age_ma = lt$age_ma[i], age_min_ma = lt$age_min_ma[i], age_max_ma = lt$age_max_ma[i],
           n_links = as.integer(ln[[lt$layer[i]]]))),
    evidence = obj(ev), stand_in = stand_in_trees(st), tree_provenance = prov, has_grafted = !is.null(st$grafted),
    uses_trees = arr(uses_trees(st)),
    tree_variants = variants_of_stage(st), collapse_summary = st$collapse$summary,
    default_variant = { vs <- variants_of_stage(st); have <- vapply(vs, `[[`, "", "variant")   # collapsed when it exists (only if it removes at least one anchor-only tip), else the first variant the set has
      if ("collapsed" %in% have) "collapsed" else if (length(have)) have[[1]] else "published" })
  fs <- feas_summary(st$feasibility); if (!is.null(fs)) e$placement_feasibility <- fs          # M5: additive fields, only for a set that has them
  ov <- overlaps_entry(st); if (!is.null(ov)) e$overlaps <- ov
  e
}

# ---- per-set file (open stages only) -----------------------------------------------------------------------------
# Summary of graft_validation.csv for one tree: one entry per (row, metric). Wide tables (validate_grafting and the Cambrian
# tests: columns <metric>_median with <metric>_q25 / <metric>_q75) and long tables (metric, median, q25 or iqr_lo, q75 or iqr_hi)
# both read; the n is n_replicates (or n). Rows carrying a graft_tree_id / tree_id column count for that tree only, rows without
# one for every grafted or scaffold tree of the stage. `test` and `variant` are passed on when the table has them.
validation_summary <- function(v, tid, strict = FALSE) {
  if (is.null(v) || !nrow(v)) return(I(list()))
  tc <- intersect(c("graft_tree_id", "tree_id"), names(v))
  if (length(tc)) v <- v[(!strict & is.na(v[[tc[1]]])) | v[[tc[1]]] %in% tid, , drop = FALSE]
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
  # a row with no metric at all (no hold-out group large enough: n_replicates 0) is kept as a "not_testable" entry, so the tree
  # shows that validation was attempted and could not be run
  has_metric <- if ("metric" %in% names(v)) rep(TRUE, nrow(v)) else
    Reduce(`|`, lapply(metrics, function(m) !is.na(col(paste0(m, "_median")))), rep(FALSE, nrow(v)))
  for (i in which(!has_metric)) {
    e <- list(metric = "not_testable", rank = rk[i], median = NA_real_, iqr_lo = NA_real_, iqr_hi = NA_real_, n = if (is.na(n[i])) 0L else as.integer(n[i]))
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
  coll <- grepl("_collapsed$", tid)
  pub_labels <- unique(unlist(tips_of[roles[tid] == "published" & !coll]))
  for (k in seq_along(trees)) {
    r <- roles[[tid[k]]]; base <- NA_character_
    trees[[k]]$variant <- unname(variant_of(st)[[tid[k]]])
    if (coll[k]) { b <- sub("_collapsed$", "", tid[k]); if (b %in% tid) base <- b; trees[[k]]$base <- base; trees[[k]]$collapse <- st$collapse$info[[tid[k]]]; trees[[k]]$role <- r; next }
    if (grepl("_grafted$", tid[k])) { b <- sub("_grafted$", "", tid[k]); if (b %in% tid) base <- b }
    if (r == "scaffold" && is.na(base)) {
      cand <- tid[roles[tid] == "published" & !coll & vapply(tips_of, function(x) all(x %in% tips_of[[k]]), TRUE)]
      if (length(cand)) base <- cand[which.max(lengths(tips_of[cand]))]
    }
    trees[[k]]$role <- r; trees[[k]]$base <- base
    if (r == "published") {      # a published tree validated on its own (graft_validation.csv rows naming it), e.g. leave-one-out calibrated nodes
      tc <- intersect(c("graft_tree_id", "tree_id"), names(st$validation))
      if (length(tc) && any(st$validation[[tc[1]]] %in% tid[k])) trees[[k]]$validation <- validation_summary(st$validation, tid[k], strict = TRUE)
      next }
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
  t <- read.tree(if (!is.na(tr$src_file)) tr$src_file else file.path(st$dir, tr$file)); t$node.label <- NULL
  nw <- write.tree(t, digits = 6)
  tips <- read.tree(text = nw)$tip.label               # tips numbered in order of appearance in the Newick
  post <- NULL
  if (!is.na(tr$posterior)) {
    bytes <- file.size(if (!is.na(tr$src_posterior)) tr$src_posterior else file.path(st$dir, tr$posterior))
    # every posterior is a release asset `<set>--<variant>--<tree>.posterior.tre.gz` (it is in no zip); in_download = it can be downloaded
    aname <- paste0(st$id, "--", variant_of(st)[[tr$tree_id]], "--", tr$tree_id, ".posterior.tre.gz")
    aurl <- stage_asset(if (!is.na(tr$src_posterior)) tr$src_posterior else file.path(st$dir, tr$posterior), aname, "posterior", st$id)
    post <- list(n_samples = as.integer(tr$n_samples), source = no_cache_path(tr$posterior_source), file = tr$posterior,
                 bytes = bytes, in_download = TRUE, host = "release", url = aurl, sha256 = ASSETS[[aname]]$sha256)
  }
  list(id = tr$tree_id, clade = tr$clade, source = no_cache_path(tr$source), choice = no_cache_path(tr$choice), newick = nw, tips = arr(tips),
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
  # collapsed tip: tree index and tip index of the one-tip genus a collapsed genus taxon sits on (tree/tip stay as they are)
  ci <- match(tx$taxon, st$collapse$taxa)
  cti <- match(st$collapse$tree[ci], tree_ids); ctipi <- rep(NA_integer_, nrow(tx))
  for (k in seq_along(tree_ids)) { w <- which(cti == k); ctipi[w] <- match(st$collapse$label[ci[w]], tips_of[[k]]) }
  stopifnot(!any(!is.na(ci) & (is.na(cti) | is.na(ctipi))), !any(!is.na(ci) & placed))
  # Fossil-only and scaffold trees (decision D6): root_age_ma is the calendar root age and ultrametric is FALSE. A fossil-only tree
  # pruned from a larger dated tree can reach the store with its tips at age 0 and root_age_ma = the root-to-tip height, while its
  # taxa carry fossil ages (Messel, Quercy, Chengjiang); a scaffold tree is a taxon tree whose tips are not coeval. The calendar
  # root is the oldest (age_ma + depth of the tip) over the dated tips of the tree (own tip or graft tip), never younger than the stored root.
  # E7: the shift is found per tip label over the taxa of every tree of the stage, so a sibling tree on the same tips (dino_composite2, trilo_*)
  # gets the calendar root of the default tree; a tree is shifted when it is a scaffold or every dated tip is a fossil (> 0.1 Ma). ultrametric is
  # FALSE unless the tips are coeval (a scaffold never is).
  tx_age <- num(tx$age_ma); vrn <- variant_of(st)
  lab_age <- local({ w <- which(!is.na(tipi) & !is.na(tx_age)); lab <- vapply(w, function(i) tips_of[[ti[i]]][tipi[i]], ""); x <- tapply(tx_age[w], lab, max); setNames(as.numeric(x), names(x)) })
  tdf <- file.path(st$dir, "tip_ages.csv"); tda <- if (file.exists(tdf)) read.csv(tdf, colClasses = "character", na.strings = "") else NULL   # the builder's own calendar tip ages
  for (k in seq_along(trees)) {
    tk <- trees[[k]]
    if (grepl("_collapsed$", tk$id) || is.na(tk$root_age_ma)) next
    wg <- which(gti == k & !is.na(gtipi) & !is.na(tx_age)); tt <- read.tree(text = tk$newick)
    td <- if (is.null(tda)) NULL else { z <- tda[tda$tree_id == tk$id, , drop = FALSE]; setNames(num(z$age_ma), z$tip) }
    cr <- calendar_root(tt, lab_age, scaffold = identical(unname(vrn[tk$id]), "scaffold"), graft_age = setNames(tx_age[wg], tk$tips[gtipi[wg]]), tip_dates = td)
    if (!cr$shifted) next
    trees[[k]]$root_age_ma <- cr$root; trees[[k]]$ultrametric <- cr$ultra; trees[[k]]$calendar_note <- cr$note
  }
  for (k in which(vapply(trees, function(t) grepl("_collapsed$", t$id), TRUE)))   # a collapsed tree keeps the calendar root of its base
  { bk <- match(trees[[k]]$base, tree_ids); trees[[k]]$root_age_ma <- trees[[bk]]$root_age_ma; trees[[k]]$ultrametric <- trees[[bk]]$ultrametric }
  # taxon order: tip-placed first by (tree, tip, key), then the rest by (side, key)
  o <- c(which(placed)[ord(ti[placed], tipi[placed], tx$taxon[placed])],
         which(!placed)[ord(tx$side[!placed], tx$taxon[!placed])])
  tx <- tx[o, , drop = FALSE]; ti <- ti[o]; tipi <- tipi[o]; gti <- gti[o]; gtipi <- gtipi[o]; src <- src[o]; cti <- cti[o]; ctipi <- ctipi[o]
  idx <- setNames(seq_len(nrow(tx)) - 1L, tx$taxon)
  lt <- layer_table(st)
  # name and resolved nearly always equal the taxon key: only the entries that differ are written, as {"<0-based index into taxa>": value}
  # an NA or empty value means "none / not resolved" and is written explicitly as ""; {} when nothing differs
  # when more than half the entries differ (names like "<name> [group]") the sparse object would be larger than the array: the full array is written
  sparse <- function(x) { x[is.na(x)] <- ""; d <- which(x != tx$taxon)
    if (length(d) > length(x) / 2) arr(x) else if (length(d)) setNames(as.list(x[d]), as.character(d - 1L)) else setNames(list(), character()) }
  taxa <- list(taxon = arr(tx$taxon), name = sparse(tx$name), resolved = sparse(tx$resolved), side = arr(tx$side),
               rank = arr(tx$rank), status = arr(tx$status), age_ma = arr(num(tx$age_ma)),
               tree = arr(ifelse(is.na(ti), -1L, ti - 1L)), tip = arr(ifelse(is.na(tipi), -1L, tipi - 1L)),
               placement = arr(tx$placement), graft_tree = arr(ifelse(is.na(gti), -1L, gti - 1L)),
               graft_tip = arr(ifelse(is.na(gtipi), -1L, gtipi - 1L)), tip_source = arr(src),
               collapsed_tree = arr(ifelse(is.na(cti), -1L, cti - 1L)), collapsed_tip = arr(ifelse(is.na(ctipi), -1L, ctipi - 1L)))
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
  ity <- if (nrow(lk)) interaction_type(st$id, lk$interaction) else character(); itt <- sort(unique(ity))
  links$interaction_type <- arr(match(ity, itt)[o] - 1L)
  dict <- list(layer = arr(lt$layer), evidence = arr(evd), interaction = arr(itd), interaction_type = arr(itt))
  cert <- match(lk$certainty, CERTAINTY) - 1L
  if (any(!is.na(cert))) { links$certainty <- arr(ifelse(is.na(cert), -1L, cert)[o]); dict$certainty <- arr(CERTAINTY) }
  for (col in c("n_records", "n_refs")) { v <- num(lk[[col]]); if (any(!is.na(v))) links[[col]] <- arr(na0(v)[o]) }
  w <- num(lk$weight); if (any(!is.na(w))) links$weight <- arr(w[o])
  if (any(!is.na(lk$site))) { sd <- sort(unique(lk$site)); links$site <- arr(ifelse(is.na(lk$site), -1L, match(lk$site, sd) - 1L)[o]); dict$site <- arr(sd) }
  q <- quality[quality$dataset == st$id, , drop = FALSE]
  # M5: placement feasibility per node-placed taxon (index into taxa, sorted), and the sets that share interactions with this one
  pf <- st$feasibility
  if (!is.null(pf) && nrow(pf)) {
    k <- unname(idx[pf$taxon]); stopifnot(!anyNA(k)); o2 <- order(k, method = "radix"); pf <- pf[o2, , drop = FALSE]
    ni <- as.integer(pf$n_instances); nr <- as.integer(pf$n_resolved); nm <- as.integer(pf$n_non_monophyletic); na_ <- as.integer(pf$n_ambiguous); nx <- as.integer(pf$n_missing_anchor)
    stopifnot(nr + nm + na_ + nx == ni, ni > 0)
    ok <- feas_assessable(pf); stopifnot(all(is.na(pf$feasibility_note) | pf$feasibility_note %in% FEAS_NOTES), all(ok == (pf$placement_feasibility != "NA")))
    feas <- list(taxa = arr(k[o2]), n_instances = arr(ni), resolved = arr(nr), non_monophyletic = arr(nm), ambiguous = arr(na_), missing_anchor = arr(nx),
                 share = arr(ifelse(ok, round(nr / ni, 4), NA_real_)), note = arr(pf$feasibility_note), on_reference = arr(as.integer(pf$scope == "reference")))
  } else feas <- NULL
  ovl <- overlaps_entry(st)
  out <- c(list(schema_version = SCHEMA_VERSION), meta[c("id", "title", "kind", "interaction", "sides", "licence", "citation", "source_url")],
           list(layers = lapply(seq_len(nrow(lt)), function(i)
                  list(layer = lt$layer[i], age_ma = lt$age_ma[i], age_min_ma = lt$age_min_ma[i],
                       age_max_ma = lt$age_max_ma[i], description = lt$description[i])),
                trees = lapply(trees, function(t) { t$calendar_note <- NULL; t }), taxa = taxa, links = links, dict = dict,
                quality_text = if (nrow(q) == 1) as.list(q[unname(QUALITY_TXT)]) else NULL),
           if (!is.null(feas)) list(placement_feasibility = feas), if (!is.null(ovl)) list(overlaps = ovl))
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
  if (grepl("_collapsed$", tr$id)) {                      # genus-collapsed tree: a tip is a published tip or a collapsed genus
    cl <- st$collapse; k <- match(lab, cl$label); a <- cl$audit[match(cl$taxa[k], cl$audit$taxon), ]
    return(data.frame(tip = lab, tip_source = ifelse(is.na(k), "published", "collapsed_genus"), taxon = ifelse(is.na(k), unname(pub_tax[lab]), cl$taxa[k]),
                      anchor = ifelse(is.na(k), NA_character_, paste0("genus clade of ", a$n_anchor_tips, " congener tips: ", a$anchor_tips)),
                      anchor_rank = ifelse(is.na(k), NA_character_, "genus"), source = NA_character_, n_samples = NA_character_, seed = NA_character_, stringsAsFactors = FALSE))
  }
  gv <- function(col) if (is.null(g) || !col %in% names(g)) rep(NA_character_, length(lab)) else g[[col]][m]
  data.frame(tip = lab, tip_source = ifelse(is.na(m), "published", gv("method")),
             taxon = ifelse(is.na(m), unname(pub_tax[lab]), gv("taxon")), anchor = gv("anchor"), anchor_rank = gv("anchor_rank"),
             source = gv("source"), n_samples = gv("n_samples"), seed = gv("seed"), stringsAsFactors = FALSE)
}

# WHICH_TREE.md of a zip, from site/build/WHICH_TREE.template.md. Template lines starting `@<variant> ` (or `@derived `: a grafted or
# scaffold tree is present; `@derivedpub` / `@derivednopub`: and a published variant is / is not present) are kept only when that variant is in the set; `@standin` (a published or collapsed tree is a stand-in),
# `@bgraft` (builder-made grafts on the published tree) and `@nograft` (no grafted or scaffold variant) are kept when true;
# {{id}} {{title}} {{ids:<variant>}} {{frac:<variant>}} {{pubwhat}} {{standin}} {{bgnote}} are substituted; the line {{validation}} becomes the validation medians of every grafted or scaffold tree.
which_tree_md <- function(st, meta, trees) {
  if (!nrow(st$store_trees)) return(paste(c(paste0("# Which tree to use: ", st$id), "", st$ds$title, "",
    "This dataset has no tree: `trees.csv` is empty and there is no `trees/` folder, so there is no tree variant to choose. Taxa carry no tip and no node placement from this archive.",
    "If an analysis needs a phylogeny, take one from a `tree_resource` set of the HYRAX collection and place the taxa yourself."), collapse = "\n"))
  tpl <- readLines("site/build/WHICH_TREE.template.md", warn = FALSE, encoding = "UTF-8")
  vs <- meta$tree_variants; have <- vapply(vs, `[[`, "", "variant"); vr <- variant_of(st)
  si <- Filter(function(x) vr[[x$tree_id]] %in% c("published", "collapsed"), meta$stand_in)
  bgp <- any(vapply(Filter(function(v) v$variant %in% c("published", "collapsed"), vs), function(v) any(unlist(v$graft_fraction_by_side) > 0, na.rm = TRUE), TRUE))
  derived <- any(c("grafted", "scaffold") %in% have)
  rdm <- file.path(st$dir, "README.md")
  cg <- !is.null(st$grafted) && any(st$grafted$method == "clade_tree_graft")
  extras <- setdiff(have, "published")
  anyunpl <- any((is.na(st$taxa$tree_id) | is.na(st$taxa$tip)) & (is.na(st$taxa$placement) | st$taxa$placement == "unplaced"))   # a taxon with neither tip nor node placement
  tipsmissing <- any(is.na(st$taxa$tree_id) | is.na(st$taxa$tip))   # a taxon without a tip on a published tree: placed by node or not at all
  tags <- c(have, if (derived) "derived" else "nograft", if (derived && "published" %in% have) "derivedpub", if (derived && !"published" %in% have) "derivednopub", if (length(si)) "standin", if (bgp) "bgraft", if (cg) "cladegraft",
            if ((if (is_view(st)) any(st$trees$monophyly_audit %in% "TRUE") else file.exists(rdm) && any(grepl("monophyl", readLines(rdm, warn = FALSE, encoding = "UTF-8"), ignore.case = TRUE))) &&
                (derived || file.exists(file.path(st$dir, "graft_monophyly.csv")))) "monophyly",
            if (tipsmissing) "tipsmissing",
            if (any(!vapply(trees, function(t) isTRUE(t$ultrametric), TRUE))) "nonultra")
  extranote <- if (length(extras)) sprintf("The published trees are kept intact; the %s variant%s %s separate opt-in tree%s, and the site opens on `default_variant` from `index.json`.",
                                           paste(extras, collapse = ", "), if (length(extras) > 1) "s" else "", if (length(extras) > 1) "are" else "is a", if (length(extras) > 1) "s" else "")
               else "The published trees are kept intact; this set has no other variant, and the site opens on `default_variant` from `index.json`."
  pubsrc <- paste(unlist(st$store_trees[st$store_trees$tree_id %in% names(vr)[vr == "published"], c("source", "choice")]), collapse = " ")
  pubwhat <- if (length(si)) "the tree(s) of the set; the stand-in trees listed below were built or adapted for this archive and are not the source's published phylogeny"
             else if (nzchar(pubsrc) && grepl("(?i)grafted (on|onto)|time-scaled|timePaleoPhy", pubsrc, perl = TRUE)) "the tree(s) of the set, assembled or time-scaled for this archive from the sources named in `trees.csv` (clade trees grafted on a backbone, or ages assigned here), not a tree as one source published it. The graft fraction below counts taxa whose tip the builder added; joining clade trees on a backbone adds no taxon"
             else if (nzchar(pubsrc) && grepl("(?i)composite|assembled|assembly|supertree|compiled", pubsrc, perl = TRUE)) "the tree(s) of the set, composite trees assembled from the sources named in `trees.csv`, not a single published phylogeny"
             else if (bgp) "the source's tree(s) with some tips added by the builder when it made the tree (counted in the graft fraction and described below); the topology of the added tips is not the source's"
             else "the tree(s) as the source published them"
  publabel <- if (tipsmissing) "Published (backbone only)" else "Published tree(s)"
  pubcaveat <- if (tipsmissing) "The headline for every analysis. Caveat: Brownian rate sigma^2 is biased low when close relatives are dropped (ratio 0.48 to 0.67 at 60% of the tips missing, genus anchors)" else "The headline for every analysis: every taxon of the set has a tip"
  pubnot <- if (tipsmissing) "Statements about taxa without a tip" else "Statements about taxa outside the tree"
  standin <- paste(sprintf("`%s` (%s)", vapply(si, `[[`, "", "tree_id"), vapply(si, `[[`, "", "reason")), collapse = "; ")
  # grafted samples: "paired to the published posterior" only when the base tree of every grafted tree is a PUBLISHED tree (role published) with a posterior (a scaffold's own samples are not the published posterior); otherwise say what trees.csv says
  gtr <- Filter(function(t) identical(t$role, "grafted"), trees)
  paired <- length(gtr) > 0 && all(vapply(gtr, function(t) { i <- match(t$base, vapply(trees, `[[`, "", "id")); !is.na(i) && identical(trees[[i]]$role, "published") && !is.null(trees[[i]]$posterior) }, TRUE))
  graftsamples <- if (paired) "once per posterior sample, with at least 100 samples paired to the published posterior"
                  else "with at least 100 samples (`n_samples` and `posterior_source` in `trees.csv` say how they relate to the published tree; where it has no posterior they are not paired with it)"
  bgnote <- if (bgp) " Some tips were grafted or attached by the builder when it made the tree (extinct species placed by AVOTREX rules, fossils attached with `attach_fossil`, taxa grafted at build time); they count in this fraction and are not a published topology." else ""
  fmt <- function(x) ifelse(is.na(x), "", format(signif(x, 3), trim = TRUE, scientific = FALSE))
  val <- unlist(lapply(trees, function(t) {
    if (!length(t$validation)) return(if (t$role != "published") c(paste0("**`", t$id, "`**: no validation rows."), ""))
    s0 <- function(x) if (is.null(x) || is.na(x)) "" else as.character(x)
    c(paste0("**`", t$id, "`** (", t$role, ")"), "", "| metric | rank | test | variant | median | IQR | n |", "|---|---|---|---|---|---|---|",
      vapply(t$validation, function(e) paste0("| ", paste(c(e$metric, s0(e$rank), s0(e$test), s0(e$variant), fmt(e$median),
                                                          if (is.na(e$iqr_lo) || is.na(e$iqr_hi)) "" else paste0(fmt(e$iqr_lo), " to ", fmt(e$iqr_hi)), s0(e$n)), collapse = " | "), " |"), ""), "")
  }))
  # graft share by side and anchor rank (taxonomic_addition grafted taxa of that anchor_rank over the taxa with a tip), each against its own limit
  rank_flag <- function(variant) {
    ids <- names(vr)[vr == variant]; tx <- st$taxa; gr <- st$grafted; pub <- !is.na(tx$tree_id) & !is.na(tx$tip)
    g <- if (is.null(gr)) NULL else gr[gr$tree_id %in% ids & gr$method == "taxonomic_addition" & !is.na(gr$taxon) & !pub[match(gr$taxon, tx$taxon)], , drop = FALSE]
    if (is.null(g) || !nrow(g)) g <- data.frame(taxon = character(), anchor_rank = character(), stringsAsFactors = FALSE)
    rk <- ifelse(!is.na(g$anchor_rank) & g$anchor_rank == "genus", "genus", "family")
    paste(vapply(sort(unique(tx$side), method = "radix"), function(sd) {
      d <- sum(tx$side == sd & pub) + sum(tx$side == sd & !pub & tx$taxon %in% g$taxon)
      if (d == 0) return(sprintf("side %s no taxon with a tip", sd))
      paste0("side ", sd, " ", paste(vapply(names(GRAFT_LIMITS), function(r) { sh <- sum(unique(g$taxon[rk == r]) %in% tx$taxon[tx$side == sd]) / d
        sprintf("%s-anchored %.1f%% is %s the %s%d%%%s", r, 100 * sh, if (sh > GRAFT_LIMITS[[r]]) "above" else "within", if (r == "genus") "tested range of " else "~", round(100 * GRAFT_LIMITS[[r]]), if (r == "genus") "" else " limit") }, ""), collapse = ", "))
    }, ""), collapse = "; ")
  }
  out <- character()
  for (ln in tpl) {
    m <- regmatches(ln, regexec("^@([a-z]+) (.*)$", ln, perl = TRUE))[[1]]
    if (length(m)) { if (!m[2] %in% tags) next; ln <- m[3] }
    if (identical(ln, "{{validation}}")) { out <- c(out, val); next }
    ln <- gsub("{{pubwhat}}", pubwhat, ln, fixed = TRUE); ln <- gsub("{{nograftend}}", if (!tipsmissing) "." else if (anyunpl) ", and a taxon without a tip or a node placement is not placed by this archive." else ", and a taxon without a tip is drawn at its node placement (genus, family, stem or mrca), position within the node unknown.", ln, fixed = TRUE); ln <- gsub("{{publabel}}", publabel, ln, fixed = TRUE); ln <- gsub("{{pubcaveat}}", pubcaveat, ln, fixed = TRUE); ln <- gsub("{{pubnot}}", pubnot, ln, fixed = TRUE); ln <- gsub("{{notipnote}}", if (tipsmissing) " A taxon without a tip on them has no position of its own; where it has a node placement (genus, family, stem, mrca) it is drawn at that node, position within the node unknown, and otherwise it is not placed by this archive." else "", ln, fixed = TRUE); ln <- gsub("{{standin}}", standin, ln, fixed = TRUE); ln <- gsub("{{bgnote}}", bgnote, ln, fixed = TRUE); ln <- gsub("{{extranote}}", extranote, ln, fixed = TRUE); ln <- gsub("{{graftsamples}}", graftsamples, ln, fixed = TRUE); ln <- gsub("{{orcollapsed}}", if ("collapsed" %in% have) " or their collapsed view" else "", ln, fixed = TRUE)
    ln <- gsub("{{id}}", st$id, ln, fixed = TRUE); ln <- gsub("{{title}}", st$ds$title, ln, fixed = TRUE)
    cs <- meta$collapse_summary
    ln <- gsub("{{collapse}}", sprintf("%d genera collapsed to one tip (%d anchor tips replaced), %d genera left as fans%s", cs$genera_collapsed, cs$anchor_tips_removed, cs$genera_fan,
               if (length(cs$fan_reasons)) paste0(" (", paste(sprintf("%d: %s", unlist(cs$fan_reasons), names(cs$fan_reasons)), collapse = "; "), ")") else ""), ln, fixed = TRUE)
    for (v in vs) {
      ln <- gsub(paste0("{{ids:", v$variant, "}}"), paste0("`", paste(v$tree_ids, collapse = "`, `"), "`"), ln, fixed = TRUE)
      f <- unlist(v$graft_fraction_by_side)
      ln <- gsub(paste0("{{fracflag:", v$variant, "}}"), rank_flag(v$variant), ln, fixed = TRUE)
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
  synth <- c(setNames(st$trees$src_file, st$trees$file), setNames(st$trees$src_posterior, st$trees$posterior))   # collapsed trees: files made by this script
  synth <- synth[!is.na(synth) & !is.na(names(synth))]
  stopifnot(!any(names(synth) %in% files)); files <- c(files, names(synth))
  srcpath <- function(f) if (f %in% names(synth)) synth[[f]] else file.path(st$dir, f)
  files <- setdiff(files, st$trees$posterior[!is.na(st$trees$posterior)])      # posteriors are release assets, not zip members
  # tree files move to trees/<variant>/ (published, collapsed, grafted, scaffold); trees.csv is rewritten to the new paths
  vr <- variant_of(st); dest <- setNames(files, files)
  for (i in seq_len(nrow(st$trees))) for (col in c("file", "posterior")) {
    p <- st$trees[[col]][i]; if (!is.na(p) && p %in% files) dest[[p]] <- file.path("trees", vr[[st$trees$tree_id[i]]], basename(p)) }
  stopifnot(!anyDuplicated(dest))
  for (f in files) { dir.create(dirname(file.path(tmp, dest[[f]])), recursive = TRUE, showWarnings = FALSE)
    stopifnot(file.copy(srcpath(f), file.path(tmp, dest[[f]]))) }
  lz <- st$links; lz$interaction_type <- if (nrow(lz)) interaction_type(st$id, lz$interaction) else character()     # links.csv with the normalized type as an extra last column
  write.csv(lz, file.path(tmp, dest[["links.csv"]]), row.names = FALSE, na = "", fileEncoding = "UTF-8")
  tz <- st$trees; tz$src_file <- NULL; tz$src_posterior <- NULL; tz$stand_in_reason <- NULL; tz$monophyly_audit <- NULL   # structured fields of a view: not columns of the archive's trees.csv
  for (col in c("file", "posterior")) { w <- !is.na(tz[[col]]) & tz[[col]] %in% names(dest); tz[[col]][w] <- unname(dest[tz[[col]][w]]) }
  purl <- setNames(vapply(trees, function(t) if (is.null(t$posterior)) NA_character_ else t$posterior$url, ""), vapply(trees, `[[`, "", "id"))
  tz$posterior <- ifelse(is.na(tz$posterior), NA_character_, unname(purl[tz$tree_id]))                 # the release URL of the posterior
  tz$variant <- unname(vr[tz$tree_id])
  for (col in c("source", "choice", "posterior_source")) tz[[col]] <- no_cache_path(tz[[col]])
  tj <- match(tz$tree_id, vapply(trees, `[[`, "", "id")); wt <- which(!is.na(tj))      # root age and ultrametric flag as the set file has them (calendar root, D6)
  tz$root_age_ma <- as.character(tz$root_age_ma); tz$ultrametric <- as.character(tz$ultrametric)
  tz$root_age_ma[wt] <- vapply(trees[tj[wt]], function(t) if (is.na(t$root_age_ma)) NA_character_ else format(t$root_age_ma, digits = 15), "")
  tz$calendar_note <- if ("calendar_note" %in% names(tz)) as.character(tz$calendar_note) else rep(NA_character_, nrow(tz))
  tz$calendar_note[wt] <- vapply(trees[tj[wt]], function(t) if (is.null(t$calendar_note) || is.na(t$calendar_note)) NA_character_ else t$calendar_note, "")
  tz$ultrametric[wt] <- ifelse(vapply(trees[tj[wt]], function(t) isTRUE(t$ultrametric), TRUE), "TRUE", "FALSE")
  write.csv(tz, file.path(tmp, "trees.csv"), row.names = FALSE, na = "", fileEncoding = "UTF-8")
  for (t in trees) { d <- file.path(tmp, "trees", vr[[t$id]]); dir.create(d, recursive = TRUE, showWarnings = FALSE)
    write.csv(tips_table(st, t), file.path(d, paste0(t$id, ".tips.csv")), row.names = FALSE, na = "", fileEncoding = "UTF-8") }
  if (!is.null(st$collapse$audit)) write.csv(st$collapse$audit, file.path(tmp, "collapse.csv"), row.names = FALSE, na = "", fileEncoding = "UTF-8")
  # round trip: every link of the written zip resolves against the written taxa.csv
  zl <- read.csv(file.path(tmp, dest[["links.csv"]]), colClasses = "character", na.strings = "", check.names = FALSE, comment.char = "")
  zt <- read.csv(file.path(tmp, dest[["taxa.csv"]]), colClasses = "character", na.strings = "", check.names = FALSE, comment.char = "")
  stopifnot(identical(nrow(zl), nrow(st$links)), all(zl$a %in% zt$taxon), all(zl$b %in% zt$taxon))
  write_text(file.path(tmp, "WHICH_TREE.md"), which_tree_md(st, meta, trees))
  pt <- Filter(function(t) !is.null(t$posterior), trees)
  if (length(pt)) write_text(file.path(tmp, "POSTERIORS.md"), paste(c(
    paste0("# Posterior samples of ", st$id), "",
    "The posterior samples are too large for the site and are not in this archive. Each is a release asset of the HYRAX data repository: download it from its URL and check the sha256.",
    "A posterior file is gzip-compressed Newick, one tree per line, in the tip order of the reference tree of its folder (`trees/<variant>/<tree>.tre`).", "",
    "| file | tree | variant | samples | bytes | sha256 | url |", "|---|---|---|---|---|---|---|",
    vapply(pt, function(t) paste0("| `", basename(t$posterior$url), "` | ", t$id, " | ", vr[[t$id]], " | ", t$posterior$n_samples, " | ", t$posterior$bytes, " | ", t$posterior$sha256, " | ", t$posterior$url, " |"), "")), collapse = "\n"))
  note <- paste0("\n\n## HYRAX site download\n\nThis archive is the staged HYRAX dataset `", st$id,
                 "` as published on the HYRAX site: the CSV tables, the trees, the stage README above, ",
                 "`WHICH_TREE.md` (which tree variant to use for which analysis), `POSTERIORS.md` (where the posterior samples are), `LICENCE.txt` and `CITATION.txt`. ",
                 "Trees are sorted into `trees/<variant>/` (`published`, `collapsed`, `grafted`, `scaffold`; only the variants of this set exist): each folder holds the reference tree ",
                 "`<tree_id>.tre` and the per-tip provenance `<tree_id>.tips.csv`; `trees.csv` in this archive names the new paths, a `variant` column and, in `posterior`, the release URL of the posterior. ",
                 "The data are an input for experiments, not evidence for any ancient interaction.\n")
  if (!is.null(st$grafted))
    note <- paste0(note, "\nGrafted and scaffold trees (`grafted.csv`, `graft_review.csv`, `graft_validation.csv`): the published trees are unchanged, a grafted tip is a model-based placement and the scaffold is a taxon tree, not a phylogeny; ",
                   "read `WHICH_TREE.md` before using them.\n")
  if (length(pt)) note <- paste0(note, "\n**Posterior samples are not in this archive.** They are release assets (", length(pt), " file(s)); `POSTERIORS.md` lists each with its URL, size, sha256 and number of samples.\n")
  readme <- file.path(tmp, "README.md")
  base <- if (file.exists(readme)) paste(readLines(readme, warn = FALSE, encoding = "UTF-8"), collapse = "\n") else paste0("# ", ds$title)
  writeLines(c(sub("\n+$", "", base), note), readme, useBytes = TRUE)
  gtdb <- any(grepl("GTDB", c(ds$licence, st$trees$source, st$trees$choice), fixed = TRUE))
  write_text(file.path(tmp, "LICENCE.txt"), paste(c(if (identical(basis_of(ds), "facts_no_licence") && mixed_licence(ds)) c(
    paste0("Terms for ", st$id, " (", ds$title, ")"), "",
    "Component terms stated by the sources (dataset.csv, verbatim):",
    paste0("  ", ds$licence), "",
    NO_LICENCE_MIXED, "These are factual data on species interactions and phylogenies, re-derived and redistributed for research with full attribution.", NO_LICENCE_TEXT[2], "",
    "The components that state a licence keep it; the HYRAX compilation adds no further rights.", "",
    paste0("Source: ", ds$source_url)) else if (identical(basis_of(ds), "facts_no_licence")) c(
    paste0("Terms for ", st$id, " (", ds$title, ")"), "",
    "Component terms stated by the sources (dataset.csv, verbatim):",
    paste0("  ", ds$licence), "",
    NO_LICENCE_TEXT, "",
    paste0("Source: ", ds$source_url)) else if (identical(basis_of(ds), "licence_nc")) c(
    paste0("Licence and terms for ", st$id, " (", ds$title, ")"), "",
    "Terms stated by the source (dataset.csv, verbatim):",
    paste0("  ", ds$licence), "",
    "Redistribution status in the HYRAX store: restricted (non-commercial terms).", "",
    NC_TEXT, "",
    "Cite the original sources (CITATION.txt, refs.csv) whenever you use these data.", "",
    paste0("Source: ", ds$source_url)) else c(
    paste0("Licence and terms for ", st$id, " (", ds$title, ")"), "",
    paste0("Redistribution status in the HYRAX store: ", ds$redistribution),
    paste0("Licence of the source data, as recorded in dataset.csv: ", ds$licence), "",
    "That line can combine the licences of several components (interaction records, reference trees, taxonomic",
    "backbones). Each component stays under its own licence; the HYRAX compilation adds no further rights.",
    "Cite the original sources (CITATION.txt, refs.csv) whenever you use these data.", "",
    paste0("Source: ", ds$source_url)), if (gtdb) c("", GTDB_NOTE)), collapse = "\n"))
  # E4/G05: refs.csv of the zip lists, after the links' references, every tree source CITATION.txt credits and every DOI-bearing line of the stage
  # README that asks to cite ("cite the three papers"); ids tree_<tree_id> and readme_cite_<n>, kept off the ids of the links.
  tsrc <- setdiff(unique(st$store_trees$source[!is.na(st$store_trees$source)]), NA)
  tsrc <- tsrc[!vapply(tsrc, grepl, NA, x = paste0(ds$citation), fixed = TRUE)]
  rdl <- if (!is_view(st) && file.exists(file.path(st$dir, "README.md"))) readLines(file.path(st$dir, "README.md"), warn = FALSE, encoding = "UTF-8") else character()
  rdl <- unique(trimws(gsub("[`*]", "", sub("^[-*] +", "", grep("(?i)\\bcite\\b", rdl, value = TRUE, perl = TRUE)))))
  rdl <- rdl[grepl("10\\.[0-9]{4,9}/", rdl) & !vapply(rdl, function(l) any(vapply(tsrc, grepl, NA, x = l, fixed = TRUE)), TRUE)]
  rf0 <- read.csv(file.path(tmp, dest[["refs.csv"]]), colClasses = "character", na.strings = "", check.names = FALSE, comment.char = "")
  cite_rows <- rf0[startsWith(rf0$ref_id, "cite_") & is_view(st), , drop = FALSE]   # the recipe's `citations:`
  rf0 <- rf0[!(startsWith(rf0$ref_id, "cite_") & is_view(st)), , drop = FALSE]   # cite_ rows go last, after the tree_ rows, as the README lines did
  nlr <- nrow(rf0)
  doi_of <- function(x) { m <- regmatches(x, regexpr("10\\.[0-9]{4,9}/[^ ,;)]+", x)); ifelse(lengths(regmatches(x, gregexpr("10\\.[0-9]{4,9}/[^ ,;)]+", x))) > 0, sub("[.]$", "", m), NA_character_) }
  url_of <- function(x) { m <- regmatches(x, regexpr("https?://[^ ,;)]+", x)); ifelse(lengths(regmatches(x, gregexpr("https?://[^ ,;)]+", x))) > 0, sub("[.]$", "", m), NA_character_) }
  radd <- function(ids, txt) if (length(txt)) data.frame(ref_id = ids, citation = txt, doi = doi_of(txt), url = url_of(txt), stringsAsFactors = FALSE)
  tid1 <- vapply(tsrc, function(x) paste0("tree_", st$store_trees$tree_id[which(st$store_trees$source == x)[1]]), "")
  rnew <- rbind(radd(unname(tid1), tsrc), radd(if (length(rdl)) paste0("readme_cite_", seq_along(rdl)), rdl))
  if (!is.null(rnew)) { rnew <- rnew[!rnew$ref_id %in% rf0$ref_id, , drop = FALSE]
    if (nrow(rnew)) { for (cn in setdiff(names(rf0), names(rnew))) rnew[[cn]] <- NA_character_
      write.csv(rbind(rf0, rnew[names(rf0)], cite_rows[names(rf0)]), file.path(tmp, dest[["refs.csv"]]), row.names = FALSE, na = "", fileEncoding = "UTF-8") } }
  write_text(file.path(tmp, "CITATION.txt"), paste(c(
    paste0("Please cite the original source of the data: "), "", ds$citation, "",
    paste0("Source: ", ds$source_url), paste0("Retrieved: ", ds$retrieved), "",
    if (length(tsrc)) c("Sources of the trees in this archive (trees.csv; also in refs.csv, ids `tree_<tree_id>`):", "", paste0("- ", tsrc), ""),
    if (length(rdl)) c("References the stage README asks to cite (also in refs.csv, ids `readme_cite_<n>`):", "", paste0("- ", rdl), ""),
    if (nrow(cite_rows)) c("References the stage README asks to cite (also in refs.csv, ids `cite_<key>`):", "", paste0("- ", cite_rows$citation), ""),
    if (nrow(st$links) > 0 && nlr >= 1) "Individual interaction records carry their own references in refs.csv (ref ids in links.csv)." else "This dataset has no per-link references.",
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
dir.create(CACHE_DIR, recursive = TRUE, showWarnings = FALSE)
for (id in ids) {
  if (!is.null(CACHED[[id]])) {       # unchanged: the index entry and the assets of the last export (the files are in place)
    cc <- CACHED[[id]]; for (n in names(cc$assets)) ASSETS[[n]] <- cc$assets[[n]]
    entries[[id]] <- cc$meta
    message(sprintf("%-70s %-10s %s", id, cc$meta$redistribution, "unchanged")); next }
  assets_before <- names(ASSETS)
  st <- read_stage(id)
  st$store_trees <- st$trees
  st <- augment_grafted(st)
  st$collapse <- compute_collapse(st)
  if (length(st$collapse$trees)) {
    cr <- as.data.frame(rbindlist(st$collapse$trees, fill = TRUE)); stopifnot(!cr$tree_id %in% st$trees$tree_id)
    st$trees <- as.data.frame(rbindlist(list(cbind(st$trees, src_file = NA_character_, src_posterior = NA_character_), cr), fill = TRUE))
  } else st$trees <- cbind(st$trees, src_file = rep(NA_character_, nrow(st$trees)), src_posterior = rep(NA_character_, nrow(st$trees)))
  meta <- metadata_entry(st)
  meta$review <- review_of(id)
  meta$set <- NULL; meta$download <- NULL
  if (meta$open) {
    s <- set_json(st, meta)
    write_text(file.path(OUT, "sets", paste0(id, ".json")), s$json)
    meta$download_bytes <- zip_set(st, meta, s$trees)
    meta$set <- paste0("data/sets/", id, ".json"); meta$download <- paste0("data/download/", id, ".zip"); meta$download_host <- "pages"
    if (meta$download_bytes > RELEASE_MIN) { meta$download <- move_asset(file.path(OUT, "download", paste0(id, ".zip")), paste0(id, ".zip"), "download", id); meta$download_host <- "release" }
    meta$set_bytes <- file.size(file.path(OUT, "sets", paste0(id, ".json")))
    meta$posterior <- list(trees = sum(vapply(s$trees, function(t) !is.null(t$posterior), TRUE)),
                           in_download = sum(vapply(s$trees, function(t) !is.null(t$posterior) && t$posterior$in_download, TRUE)))
  }
  entries[[id]] <- meta
  new_assets <- setdiff(names(ASSETS), assets_before)
  outs <- c(file.path(OUT, "sets", paste0(id, ".json")), file.path(OUT, "download", paste0(id, ".zip")), file.path(RELEASE_DIR, new_assets)); outs <- outs[file.exists(outs)]
  saveRDS(list(key = KEYS[[id]], meta = meta, assets = ASSETS[new_assets], files = setNames(as.numeric(file.size(outs)), outs)), cache_file(id))
  message(sprintf("%-70s %-10s %s", id, st$ds$redistribution, if (meta$open) "exported" else "metadata only"))
}
tick(sprintf("sets done (%d exported, %d unchanged)", length(TODO), length(CACHED)))
for (id in RESOURCE_IDS)                 # reverse link of a tree resource: the sets that draw on it
  entries[[id]]$used_by <- arr(sort(names(entries)[vapply(entries, function(e) id %in% e$uses_trees, TRUE)], method = "radix"))
entries <- unname(entries)
for (i in seq_along(entries)) {        # stable key order and explicit nulls for the metadata-only stages
  e <- entries[[i]]
  if (is.null(e$set)) { e$set <- NA; e$download <- NA; e$set_bytes <- NA; e$download_bytes <- NA; e$download_host <- NA }
  if (is.null(e$quality)) e["quality"] <- list(NULL)
  entries[[i]] <- e
}
# ---- catalogue: build status of every candidate and what the blocked ones wait for (queue/state, queue/dropbox/manifest.json) --
# Only public information leaves this script: a status word, a reason class, a plain phrase, the public source URLs and file names
# of the manifest. Queue notes (they name local folders) are read for classification only and never copied.
cat_rows <- rd("catalogue/catalogue.csv")
stage_cat <- rbindlist(lapply(entries, function(e) data.frame(catalogue_id = e$catalogue_id, id = e$id)))
staged <- lapply(cat_rows$id, function(i) I(sort(stage_cat$id[!is.na(stage_cat$catalogue_id) & stage_cat$catalogue_id == i], method = "radix")))
stopifnot(dir.exists("queue/state"), file.exists("queue/plan.csv"), file.exists("queue/dropbox/manifest.json"))
BUILD_STATUS <- c(staged = "staged", ingested = "staged", blocked = "blocked", skipped = "skipped", todo = "todo", active = "todo", failed = "todo")
WAITING_FOR <- c("dryad_login", "publisher_wall", "authors_only", "data_not_deposited", "other")
WAITING_PHRASE <- c(dryad_login = "Dryad needs a login to download; the files wait for a manual download",
                    publisher_wall = "the publisher site blocks automated download; the supplementary files wait for a manual download",
                    authors_only = "the data are only available from the authors",
                    data_not_deposited = "the needed table is not in any public deposit (it is only in the paper's supplementary tables)",
                    other = "the data wait for a manual download")
job_state <- function(job) { f <- file.path("queue/state", paste0(job, ".tsv")); if (!file.exists(f)) return(NULL)
  l <- readLines(f, warn = FALSE, encoding = "UTF-8"); l <- l[nzchar(l)]; p <- strsplit(tail(l, 1), "\t", fixed = TRUE)[[1]]
  list(status = p[1], note = if (length(p) >= 4) p[4] else "") }
manifest <- fromJSON("queue/dropbox/manifest.json", simplifyVector = FALSE)
plan <- rd("queue/plan.csv")
cat_state <- lapply(seq_len(nrow(cat_rows)), function(i) {
  cid <- cat_rows$id[i]; s <- job_state(cid)
  if (!is.null(s)) return(list(status = unname(BUILD_STATUS[[s$status]]), note = s$note))
  if (length(staged[[i]])) return(list(status = "staged", note = ""))
  list(status = if (any(plan$id == cid & plan$action == "skip")) "skipped" else "todo", note = "") })
build_status <- vapply(cat_state, `[[`, "", "status")
waiting_class <- function(cid, note) {
  m <- manifest[[cid]]; txt <- paste(note, m$hint, paste(unlist(lapply(m$open, `[`, 2)), collapse = " "))
  if (!is.null(m$later) && grepl("Dryad", m$later)) "dryad_login"
  else if (isTRUE(m$author)) "authors_only"
  else if (grepl("bot wall|Cloudflare|Wiley|PNAS|Royal Society|Proc R Soc|rspb|10\\.1098", txt, ignore.case = TRUE)) "publisher_wall"
  else if (grepl("host table|host-use table|supplementary table|not in any deposited", txt, ignore.case = TRUE)) "data_not_deposited"
  else "other" }
# queue_wave: the plan wave (integer) of a candidate that is still todo and planned (action build or tree), else null: a todo row without it is
# an idea, not queued. skip_reason: the plan note of a skipped candidate, else null.
plan_row <- match(cat_rows$id, plan$id)
queue_wave <- ifelse(build_status == "todo" & !is.na(plan_row) & plan$action[plan_row] %in% c("build", "tree"), suppressWarnings(as.integer(plan$wave[plan_row])), NA_integer_)
skip_reason <- ifelse(build_status == "skipped" & !is.na(plan_row), plan$note[plan_row], NA_character_)
waiting <- lapply(seq_len(nrow(cat_rows)), function(i) {
  if (build_status[i] != "blocked") return(list(waiting_for = NA_character_, waiting_detail = NA_character_, expected_files = NULL))
  cid <- cat_rows$id[i]; m <- manifest[[cid]]; w <- waiting_class(cid, cat_state[[i]]$note)
  urls <- vapply(m$open, function(x) as.character(x[[2]]), ""); lab <- vapply(m$open, function(x) as.character(x[[1]]), "")
  urls <- urls[!grepl("already used", lab)]; if (!length(urls)) urls <- vapply(m$open, function(x) as.character(x[[2]]), "")
  if (!length(urls)) urls <- regmatches(cat_rows$data_url[i], gregexpr("https?://[^ ;,]+", cat_rows$data_url[i]))[[1]]   # manifest lists no source: the candidate's own data_url
  stopifnot(all(grepl("^https?://", urls)))
  list(waiting_for = w, waiting_detail = paste0(WAITING_PHRASE[[w]], ". Source: ", paste(urls, collapse = " ")), expected_files = arr(as.character(unlist(m$files)))) })
pending <- lapply(setNames(WAITING_FOR, WAITING_FOR), function(w) sum(vapply(waiting, function(x) identical(x$waiting_for, w), TRUE)))
# every blocked job of the queue must be a catalogue candidate that is flagged blocked
blocked_jobs <- sub("\\.tsv$", "", list.files("queue/state", "\\.tsv$"))
blocked_jobs <- blocked_jobs[vapply(blocked_jobs, function(j) identical(job_state(j)$status, "blocked"), TRUE)]
stopifnot(all(blocked_jobs %in% cat_rows$id[build_status == "blocked"]), sum(build_status == "blocked") == length(blocked_jobs))
# ---- products: the metatree (metatree/out/, built by metatree/build.R; copied verbatim into data/metatree/) ---------------------------------
# A product is a published artefact that is not a set. Its index entry lists the files with size and md5 (deterministic). The copy is gated
# on `metatree/check.R` (exit 0), so a half-built folder is never published; *.tmp files are skipped; no file is re-encoded or split (the
# posterior is already shipped as four gz parts).
copy_dir <- function(src, dst) {
  fs <- sort(list.files(src, recursive = TRUE), method = "radix"); fs <- fs[!grepl("\\.tmp(\\.|$)", fs)]
  for (f in fs) { dir.create(dirname(file.path(dst, f)), recursive = TRUE, showWarnings = FALSE); stopifnot(file.copy(file.path(src, f), file.path(dst, f), overwrite = TRUE)) }
  fs
}
products <- list()
if (dir.exists("metatree/out")) {
  stopifnot(file.exists("metatree/check.R"), system2("Rscript", "metatree/check.R", stdout = FALSE, stderr = FALSE) == 0)
  mt_files <- copy_dir("metatree/out", file.path(OUT, "metatree"))
  mt_moved <- setNames(character(), character())                  # file -> release URL: the posterior parts
  for (f in grep("posterior.*\\.tre\\.gz$", mt_files, value = TRUE)) mt_moved[[f]] <- move_asset(file.path(OUT, "metatree", f), paste0("metatree-", gsub("/", "--", f)), "metatree")   # every posterior file, variants included
  mt_cl <- rd("metatree/out/clades.csv"); mt_dr <- rd("metatree/out/draws.csv"); mt_jn <- rd("metatree/out/join_nodes.csv")
  products[[1]] <- list(id = "metatree", title = "HYRAX metatree", path = "data/metatree/",
    label = "composite chronogram of published clade trees with secondary-calibrated joins, intended for cross-clade comparisons rather than primary divergence-time claims",
    counts = list(tips = sum(as.integer(mt_cl$n_tips_in_metatree)), clades = nrow(mt_cl), join_nodes = nrow(mt_jn), draws = length(unique(mt_dr$draw))),
    licence_basis = "mixed, per clade, see clades.csv",
    files = lapply(mt_files, function(f) { p <- if (f %in% names(mt_moved)) file.path(RELEASE_DIR, paste0("metatree-", gsub("/", "--", f))) else file.path(OUT, "metatree", f)
      c(list(path = f, bytes = file.size(p), md5 = unname(tools::md5sum(p))), if (f %in% names(mt_moved)) list(host = "release", url = mt_moved[[f]]) else list(host = "pages")) }))
}
# Frozen products, each switched on by its own variable:
# - HYRAX_FROZEN_METAWEB=<release> publishes metaweb/out as built for that release (verified byte for byte against
#   metaweb/FROZEN-<release>.sha256) instead of requiring it to match the current stages;
# - HYRAX_FROZEN_METATREE=1 marks metatree/out (published as last built) as not rebuilt for this release.
# Each carries a notice in index.json (`frozen_products`), shown on its site page, so nobody reads it as matching the sets of this release.
FROZEN_MW <- Sys.getenv("HYRAX_FROZEN_METAWEB"); FROZEN_MT <- nzchar(Sys.getenv("HYRAX_FROZEN_METATREE"))
mt_built <- tryCatch(jsonlite::fromJSON("metatree/out/provenance.json")$built, error = function(e) NA_character_)
frozen_products <- Filter(Negate(is.null), list(
  metaweb = if (nzchar(FROZEN_MW)) list(as_of = FROZEN_MW, note = paste0("Built from the sets of release ", FROZEN_MW, "; not rebuilt for this release. The set fixes of this release (evidence recoding, removed links, name fixes) are not reflected. Next rebuild: with the HYRAX data model.")),
  metatree = if (FROZEN_MT) list(as_of = substr(as.character(mt_built), 1, 10), note = paste0("Built on ", substr(as.character(mt_built), 1, 10), " from the clade trees of the sets as they were then; not rebuilt for this release. Fixes to its code (join-age model, dinosaur offsets, monophyly assertion, edge rounding) take effect at its next rebuild, with the HYRAX data model."))))
index <- list(schema_version = SCHEMA_VERSION, n_sets = length(entries),
              n_open = sum(vapply(entries, `[[`, TRUE, "open")),
              n_metadata_only = sum(!vapply(entries, `[[`, TRUE, "open")),
              evidence_order = arr(EVIDENCE_ORDER), pending = pending,
              review_counts = lapply(as.list(table(factor(vapply(entries, function(e) e$review$status, ""), c("unreviewed", "under_review", "reviewed", "needs_changes")))), as.integer),   # from the sets, so it always adds up (reviews.json may predate new stages)
              methods_reviews = if (is.null(REVIEWS)) list() else REVIEWS$methods_reviews, products = products, frozen_products = frozen_products, sets = entries)
write_text(file.path(OUT, "index.json"), jsonify(index))

# ---- catalogue (metadata only) -----------------------------------------------------------------------------------
cat_out <- list(schema_version = SCHEMA_VERSION, n = nrow(cat_rows),
                columns = arr(names(cat_rows)),
                candidates = lapply(seq_len(nrow(cat_rows)), function(i) c(as.list(cat_rows[i, ]), list(staged = staged[[i]], build_status = build_status[i],
                  waiting_for = waiting[[i]]$waiting_for, waiting_detail = waiting[[i]]$waiting_detail, expected_files = waiting[[i]]$expected_files,
                  queue_wave = queue_wave[i], skip_reason = skip_reason[i]))))
write_text(file.path(OUT, "catalogue.json"), jsonify(cat_out))

# ---- metaweb tables (built by metaweb/build.R into metaweb/out/; copied byte for byte into data/metaweb/) ---------------------------------
# Every file of metaweb/out/ except *.tmp. A file above METAWEB_SPLIT bytes is split by row range (csv, csv.gz: the header is repeated in
# every part, `<name>.partNNN.<ext>`; parquet: duckdb row ranges, `<name>.partNNN.parquet`) so that no file reaches the 100 MB limit.
# LICENCE.txt: each link row carries the licence_basis of its stage; non-commercial rows keep their terms; see the text below.
METAWEB_SPLIT <- 90e6; METAWEB_PART <- 60e6
copy_metaweb <- function(src = "metaweb/out", dst = file.path(OUT, "metaweb"), split_at = METAWEB_SPLIT, part_bytes = METAWEB_PART) {
  fs <- sort(list.files(src, no.. = TRUE), method = "radix"); fs <- fs[!grepl("\\.tmp$|\\.tmp\\.", fs)]
  dir.create(dst, recursive = TRUE, showWarnings = FALSE); split <- character()
  for (f in fs) {
    from <- file.path(src, f); sz <- file.size(from)
    if (sz <= split_at) { stopifnot(file.copy(from, file.path(dst, f), overwrite = TRUE)); next }
    n_parts <- ceiling(sz / part_bytes); ext <- sub("^[^.]*", "", f); stem <- sub("\\..*$", "", f)
    pn <- function(k) file.path(dst, sprintf("%s.part%03d%s", stem, k, ext))
    if (grepl("\\.parquet$", f)) {
      n <- as.numeric(system2("duckdb", c("-no-agent", "-csv", "-noheader", "-c", shQuote(sprintf("select count(*) from '%s'", from))), stdout = TRUE)); per <- ceiling(n / n_parts)
      for (k in seq_len(n_parts)) system2("duckdb", c("-no-agent", "-c", shQuote(sprintf("copy (select * from '%s' order by file_row_number limit %d offset %d) to '%s' (format parquet)", from, per, (k - 1) * per, pn(k)))), stdout = FALSE)
    } else {
      stopifnot(grepl("\\.csv(\\.gz)?$", f)); con <- if (grepl("\\.gz$", f)) gzfile(from, "rt") else file(from, "rt")
      ln <- readLines(con, encoding = "UTF-8"); close(con); hd <- ln[1]; ln <- ln[-1]; per <- ceiling(length(ln) / n_parts)
      for (k in seq_len(n_parts)) { i <- ((k - 1) * per + 1):min(k * per, length(ln)); o <- if (grepl("\\.gz$", f)) gzfile(pn(k), "wb") else file(pn(k), "wb")
        writeLines(c(hd, ln[i]), o, useBytes = TRUE); close(o) }
    }
    split <- c(split, f)
  }
  if (length(split)) message("metaweb: split into parts (over ", split_at / 1e6, " MB): ", paste(split, collapse = ", "))
  invisible(split)
}
if (dir.exists("metaweb/out")) {
  if (nzchar(FROZEN_MW)) {
    # frozen: the files must be exactly those built for release FROZEN_MW (no check against the current stages)
    man <- file.path("metaweb", paste0("FROZEN-", FROZEN_MW, ".sha256"))
    stopifnot("HYRAX_FROZEN_METAWEB is set but metaweb/FROZEN-<release>.sha256 is missing" = file.exists(man))
    mf <- read.table(man, col.names = c("sha256", "file"), stringsAsFactors = FALSE)
    now <- vapply(file.path("metaweb/out", mf$file), function(p) if (file.exists(p)) sha(p) else NA_character_, "")
    stopifnot("metaweb/out differs from the frozen manifest" = identical(unname(now), mf$sha256),
              "metaweb/out has files outside the frozen manifest" = setequal(list.files("metaweb/out"), mf$file))
    message("metaweb: frozen as of ", FROZEN_MW, " (", nrow(mf), " files verified)")
  } else {
    # copy only a metaweb that passes its own check; a stale metaweb (stages added since its build) stops the export here
    stopifnot("metaweb/out is stale or broken: Rscript metaweb/check.R fails; rebuild metaweb (metaweb/build.R) and export again" =
                file.exists("metaweb/check.R") && system2("Rscript", "metaweb/check.R", stdout = FALSE, stderr = FALSE) == 0)
  }
  copy_metaweb()
  for (f in sort(list.files(file.path(OUT, "metaweb")), method = "radix")[grepl(METAWEB_RELEASE_RE, sort(list.files(file.path(OUT, "metaweb")), method = "radix"))])
    move_asset(file.path(OUT, "metaweb", f), paste0("metaweb-", f), "metaweb")
  src <- rd("metaweb/out/sources.csv"); nl <- as.integer(src$n_links); nl[is.na(nl)] <- 0L
  ib <- setNames(vapply(entries, function(e) e$basis, ""), vapply(entries, function(e) e$id, "")); sb <- unname(ib[src$stage_id])   # basis as in index.json
  tot <- function(b) sum(nl[sb %in% b]); nst <- function(b) sum(sb %in% b & nl > 0)
  write_text(file.path(OUT, "metaweb", "LICENCE.txt"), paste(c(
    "Licence and terms for the HYRAX metaweb (data/metaweb/)", "",
    "The metaweb is an index and a derivative union of the HYRAX stages: a merged taxon table, one table of links (a row per link of a stage,",
    "with its stage_id and licence_basis) and the per-stage sources. It adds no rights of its own. sources.csv gives the citation, source URL,",
    "licence text and basis of every stage: cite the stages, whose data you use, whenever you use these tables.", "",
    "The licence_basis of a link row is the basis of its stage in index.json:", "",
    sprintf("- licence (%s links of %d stages): the licence of the stage allows redistribution; the licence text is in sources.csv.", format(tot("licence"), big.mark = ","), nst("licence")), "",
    sprintf("- facts_no_licence (%s links of %d stages): the source, or a component of it, states no licence. These are factual data on species interactions and phylogenies, re-derived and redistributed for research with full attribution. Cite the original source. Rights-holders who wish to have a dataset removed can open an issue: https://github.com/gvdr/hyrax-data/issues", format(tot("facts_no_licence"), big.mark = ","), nst("facts_no_licence")), "",
    sprintf("- licence_nc (%s links of %d stages): the source allows non-commercial reuse with attribution. HYRAX is a non-commercial research project and redistributes these rows under the source's non-commercial terms (the licence text of each stage is in sources.csv).",
            format(tot("licence_nc"), big.mark = ","), nst("licence_nc")),
    "  The non-commercial terms pass through to anyone reusing these rows: do not use or redistribute them commercially. Filter on licence_basis to leave them out.", "",
    "The tables as a whole are NOT offered under an open licence: each row keeps the terms of its stage, and the strictest basis present governs a use of the whole.",
    "Cite the original sources (sources.csv) whenever you use these data."), collapse = "\n"))
}

# ---- hero.json: the hero visualisation (site/build/hero.R reads metatree/out and metaweb/out; deterministic, at most 2 MB) ---------------------------
if (file.exists("site/build/hero.R")) {
  stopifnot("site/build/hero.R failed" = system2("Rscript", "site/build/hero.R", stdout = FALSE, stderr = FALSE) == 0)
  stopifnot(file.exists(file.path(OUT, "hero.json")), file.size(file.path(OUT, "hero.json")) <= 2e6)
} else message("note: site/build/hero.R not found, no hero.json")

# ---- assets.json: the release assets (file, size, sha256, URL) ---------------------------------------------------------------------------
tick("global files done")
if (dir.exists(RELEASE_DIR)) unlink(file.path(RELEASE_DIR, setdiff(list.files(RELEASE_DIR, all.files = TRUE, no.. = TRUE), names(ASSETS))))   # assets of sets or files that are gone
an <- sort(as.character(names(ASSETS)), method = "radix")   # assets.json is always written, with assets [] when nothing moved
assets_json <- list(schema_version = 1L, version = RELEASE_VERSION, base_url = paste0(RELEASE_BASE, "/", RELEASE_VERSION, "/"), n = length(an),
  total_bytes = sum(file.size(file.path(RELEASE_DIR, an))),
  assets = lapply(an, function(n) list(file = n, kind = ASSETS[[n]]$kind, id = ASSETS[[n]]$id, size = file.size(file.path(RELEASE_DIR, n)),
                                       sha256 = ASSETS[[n]]$sha256, url = asset_url(n))))
write_text(file.path(OUT, "assets.json"), jsonify(assets_json))

# ---- licence assertions: re-read the store, check what was written -----------------------------------------------
fresh <- vapply(ids, function(id) rd(file.path(STAGED, id, "dataset.csv"))$redistribution, "")
open_ids <- ids[fresh %in% PUBLISHABLE]
files <- sort(list.files(OUT, recursive = TRUE), method = "radix")
stopifnot(length(files) > 0, all(grepl("^(index|catalogue|hero)\\.json$|^sets/[a-z0-9_]+\\.json$|^download/[a-z0-9_]+\\.zip$|^assets\\.json$|^metaweb/[A-Za-z0-9_.-]+$|^metatree/([A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+$", files)))
files <- files[!startsWith(files, "metaweb/") & !startsWith(files, "metatree/")]
mw_files <- sort(list.files(file.path(OUT, "metaweb")), method = "radix"); mt_out <- sort(list.files(file.path(OUT, "metatree"), recursive = TRUE), method = "radix")
set_ids <- sub("\\.json$", "", basename(grep("^sets/", files, value = TRUE)))
zip_ids <- sort(c(sub("\\.zip$", "", basename(grep("^download/", files, value = TRUE))),
                  unname(vapply(ASSETS[vapply(ASSETS, function(a) identical(a$kind, "download"), TRUE)], function(a) a$id, ""))), method = "radix")
# 1. per-set data files exist exactly for the open stages
stopifnot(identical(set_ids, open_ids), identical(zip_ids, open_ids))
stopifnot(!any(c(set_ids, zip_ids) %in% ids[fresh %in% BLOCKED]))
# 2. ELEFANT-derived sets follow their own redistribution value
ed <- ELEFANT_DERIVED(ids)
stopifnot(length(ed) >= 6, all((ed %in% set_ids) == (fresh[ed] %in% PUBLISHABLE)), all((ed %in% zip_ids) == (fresh[ed] %in% PUBLISHABLE)))
# 3. index.json: metadata-only entries hold nothing beyond META_FIELDS and no file path; open ones point at real files
chk <- fromJSON(file.path(OUT, "index.json"), simplifyVector = FALSE)
stopifnot(length(chk$sets) == length(ids), identical(vapply(chk$sets, `[[`, "", "id"), ids))
for (e in chk$sets) {
  stopifnot(e$redistribution == fresh[[e$id]], identical(e$open, e$redistribution %in% PUBLISHABLE),
            identical(e$basis, basis_of(rd(file.path(STAGED, e$id, "dataset.csv")))))
  if (e$open) stopifnot(file.exists(file.path("site", e$set)), if (identical(e$download_host, "release")) (identical(e$download, asset_url(paste0(e$id, ".zip"))) && file.exists(file.path(RELEASE_DIR, paste0(e$id, ".zip")))) else file.exists(file.path("site", e$download)))
  else stopifnot(is.null(e$set), is.null(e$download), is.null(e$set_bytes), is.null(e$download_bytes),
                 all(names(e) %in% c(META_FIELDS, "posterior")), is.null(e$posterior), !any(c("taxa", "links", "trees") %in% names(e)))
}
# 4. zip members belong to the zip's own open id; set files name their own id
for (id in open_ids) {
  zp <- file.path(OUT, "download", paste0(id, ".zip")); if (!file.exists(zp)) zp <- file.path(RELEASE_DIR, paste0(id, ".zip"))
  mem <- system2("unzip", c("-Z1", shQuote(zp)), stdout = TRUE)
  stopifnot(length(mem) > 0, startsWith(mem, paste0(id, "/")), !any(grepl("\\.\\./", mem)))
}
# 5. leak scan: sample taxon names of every non-open stage; one found in an open stage's set file must also occur in
#    that open stage's own taxa, trees or layers (a name shared with an open stage is legitimate, anything else is a leak)
sample_names <- unique(unlist(lapply(ids[fresh %in% BLOCKED], function(id) {
  tx <- rd(file.path(STAGED, id, "taxa.csv"))
  n <- sort(unique(c(tx$taxon, tx$name)), method = "radix"); n <- n[nchar(n) >= 8 & !grepl("[^ -~]|[\"\\\\]", n)]
  c(head(n, 4), tail(n, 4))
})))
leaks <- character()
for (id in if (length(sample_names)) open_ids else character()) {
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
                length(open_ids), sum(fresh %in% BLOCKED), length(sample_names)))

# ---- size report -------------------------------------------------------------------------------------------------
files <- c(files, file.path("metaweb", mw_files), file.path("metatree", mt_out))
fs <- file.size(file.path(OUT, files)); o <- order(-fs)
message(sprintf("data/: %d files, %.1f MB total (metaweb/: %d files, %.1f MB; metatree/: %d files, %.1f MB)", length(files), sum(fs) / 1e6, length(mw_files), sum(file.size(file.path(OUT, "metaweb", mw_files))) / 1e6, length(mt_out), sum(file.size(file.path(OUT, "metatree", mt_out))) / 1e6))
message(paste(sprintf("  %8.2f MB  %s", fs[head(o, 10)] / 1e6, files[head(o, 10)]), collapse = "\n"))
stopifnot(max(fs) < 100e6, sum(fs) < 1e9)

# ---- state: written last, so that a run that stops half way is not mistaken for a finished one (its sets are re-exported next time) ----
state <- list(version = 1L, release_version = RELEASE_VERSION, code = CODE_HASH,
              sets = lapply(setNames(ids, ids), function(id) if (id %in% STALE) old$sets[[id]] else c(list(key = KEYS[[id]]), INPUTS[[id]])))
write_text(STATE_FILE, as.character(toJSON(state, auto_unbox = TRUE, pretty = TRUE)))
tick(sprintf("export done; state %s", STATE_FILE))
