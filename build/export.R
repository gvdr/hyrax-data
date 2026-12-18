# Export the HYRAX store to the public site's data layer: datasets/site/data/. Run from datasets/:
#   Rscript site/build/export.R
#
# LICENCE RULE (safety-critical). Only stages whose dataset.csv has redistribution == "open" may have taxa, links,
# trees, layers or refs exported (data/sets/<id>.json and data/download/<id>.zip). Every other stage (unknown,
# restricted) appears in data/index.json as metadata, counts and quality scores only. The script asserts this on
# the files it has written. See site/build/README.md for the output schemas.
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
                 "set", "download", "set_bytes", "download_bytes", "stand_in")
# ELEFANT-derived sets: their own redistribution value decides, checked explicitly after writing.
ELEFANT_DERIVED <- function(ids) ids[grepl("^elefant_", ids)  | ids %in% c("sym_am_fungi_plants_maarjam", "mammals_plants", "birds_plants")]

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
  list(id = id, dir = d, ds = ds, taxa = rd(f("taxa.csv")), links = rd(f("links.csv")), trees = rd(f("trees.csv")),
       layers = if (file.exists(f("layers.csv"))) rd(f("layers.csv")) else NULL)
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
stand_in_trees <- function(tr) {
  txt <- paste(ifelse(is.na(tr$source), "", tr$source), ifelse(is.na(tr$choice), "", tr$choice),
               ifelse(is.na(tr$posterior_source), "", tr$posterior_source))
  out <- list()
  for (i in seq_len(nrow(tr))) {
    hit <- Filter(function(r) grepl(r[1], txt[i], perl = TRUE), STANDIN_REASONS)
    if (grepl("UPGMA", txt[i])) hit <- Filter(function(r) r[1] != "STAND-IN|built here", hit)
    if (length(hit)) out[[length(out) + 1]] <- list(tree_id = tr$tree_id[i], clade = tr$clade[i],
                                                    reason = paste(vapply(hit, `[`, "", 2), collapse = "; "))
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
  list(
    id = st$id, catalogue_id = ds$catalogue_id, title = ds$title, kind = ds$kind, interaction = ds$interaction,
    sides = list(a = ds$side_a, b = ds$side_b), region = ds$region, time_frame = ds$time_frame,
    licence = ds$licence, redistribution = ds$redistribution, open = identical(ds$redistribution, "open"),
    citation = ds$citation, source_url = ds$source_url,
    counts = list(taxa = nrow(tx), by_side = by_side, placed = sum(placed), tip_placed = sum(tip_placed),
                  links = nrow(lk), pairs = nrow(unique(lk[c("a", "b")])), layers = nrow(lt), trees = nrow(tr),
                  samples = sum(na0(tr$n_samples))),
    quality = if (nrow(q) == 1) as.list(q[c(QUALITY_NUM, QUALITY_IDX_TXT)]) else NULL,
    layers = lapply(seq_len(nrow(lt)), function(i)
      list(layer = lt$layer[i], age_ma = lt$age_ma[i], age_min_ma = lt$age_min_ma[i], age_max_ma = lt$age_max_ma[i],
           n_links = as.integer(ln[[lt$layer[i]]]))),
    evidence = obj(ev), stand_in = stand_in_trees(tr))
}

# ---- per-set file (open stages only) -----------------------------------------------------------------------------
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
  stopifnot(identical(st$ds$redistribution, "open"))   # the only gate to per-set data
  tx <- st$taxa; lk <- st$links
  stopifnot(!anyDuplicated(tx$taxon))
  trees <- lapply(seq_len(nrow(st$trees)), function(i) tree_entry(st, i))
  tree_ids <- st$trees$tree_id; tips_of <- setNames(lapply(trees, `[[`, "tips"), tree_ids)
  # tip placement: tree index and tip index (0-based, Newick order); anything else is not tip-placed.
  ti <- match(tx$tree_id, tree_ids)
  tipi <- rep(NA_integer_, nrow(tx))
  for (k in seq_along(tree_ids)) { w <- which(ti == k); tipi[w] <- match(tx$tip[w], tips_of[[k]]) }
  bad <- !is.na(tx$tree_id) & !is.na(tx$tip) & is.na(tipi)
  stopifnot(!any(bad))                                 # check_stage guarantees this; fail loudly if the store broke it
  placed <- !is.na(tipi)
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
  tx <- tx[o, , drop = FALSE]; ti <- ti[o]; tipi <- tipi[o]
  idx <- setNames(seq_len(nrow(tx)) - 1L, tx$taxon)
  lt <- layer_table(st)
  taxa <- list(taxon = arr(tx$taxon), name = arr(tx$name), resolved = arr(tx$resolved), side = arr(tx$side),
               rank = arr(tx$rank), status = arr(tx$status), age_ma = arr(num(tx$age_ma)),
               tree = arr(ifelse(is.na(ti), -1L, ti - 1L)), tip = arr(ifelse(is.na(tipi), -1L, tipi - 1L)),
               placement = arr(tx$placement))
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
zip_set <- function(st, meta, trees) {
  stopifnot(identical(st$ds$redistribution, "open"))
  ds <- st$ds
  tmp <- file.path(tempdir(), "zip", st$id); unlink(tmp, recursive = TRUE); dir.create(tmp, recursive = TRUE)
  files <- list.files(st$dir, recursive = TRUE)
  omitted <- do.call(rbind, lapply(trees, function(t) if (!is.null(t$posterior) && !t$posterior$in_download)
    data.frame(file = t$posterior$file, mb = round(t$posterior$bytes / 1024^2, 1), n = t$posterior$n_samples,
               stringsAsFactors = FALSE)))
  files <- setdiff(files, omitted$file)
  for (f in files) { dir.create(dirname(file.path(tmp, f)), recursive = TRUE, showWarnings = FALSE)
    stopifnot(file.copy(file.path(st$dir, f), file.path(tmp, f))) }
  note <- paste0("\n\n## HYRAX site download\n\nThis archive is the staged HYRAX dataset `", st$id,
                 "` as published on the HYRAX site: the CSV tables, the reference trees in `trees/`, the stage README above, ",
                 "`LICENCE.txt` and `CITATION.txt`. The data are an input for experiments, not evidence for any ancient interaction.\n")
  have_post <- sum(vapply(trees, function(t) !is.null(t$posterior) && t$posterior$in_download, TRUE))
  if (have_post) note <- paste0(note, "\nPosterior samples (`trees/*.posterior.tre.gz`, one Newick per line) are included for ",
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
  write_text(file.path(tmp, "LICENCE.txt"), paste(c(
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
open_ids <- ids[fresh == "open"]
files <- sort(list.files(OUT, recursive = TRUE), method = "radix")
stopifnot(length(files) > 0, all(grepl("^(index|catalogue)\\.json$|^sets/[a-z0-9_]+\\.json$|^download/[a-z0-9_]+\\.zip$", files)))
set_ids <- sub("\\.json$", "", basename(grep("^sets/", files, value = TRUE)))
zip_ids <- sub("\\.zip$", "", basename(grep("^download/", files, value = TRUE)))
# 1. per-set data files exist exactly for the open stages
stopifnot(identical(set_ids, open_ids), identical(zip_ids, open_ids))
stopifnot(!any(c(set_ids, zip_ids) %in% ids[fresh != "open"]))
# 2. ELEFANT-derived sets follow their own redistribution value
ed <- ELEFANT_DERIVED(ids)
stopifnot(length(ed) >= 6, all((ed %in% set_ids) == (fresh[ed] == "open")), all((ed %in% zip_ids) == (fresh[ed] == "open")))
# 3. index.json: metadata-only entries hold nothing beyond META_FIELDS and no file path; open ones point at real files
chk <- fromJSON(file.path(OUT, "index.json"), simplifyVector = FALSE)
stopifnot(length(chk$sets) == length(ids), identical(vapply(chk$sets, `[[`, "", "id"), ids))
for (e in chk$sets) {
  stopifnot(e$redistribution == fresh[[e$id]], identical(e$open, e$redistribution == "open"))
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
sample_names <- unique(unlist(lapply(ids[fresh != "open"], function(id) {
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
                length(open_ids), sum(fresh != "open"), length(sample_names)))

# ---- size report -------------------------------------------------------------------------------------------------
fs <- file.size(file.path(OUT, files)); o <- order(-fs)
message(sprintf("data/: %d files, %.1f MB total", length(files), sum(fs) / 1e6))
message(paste(sprintf("  %8.2f MB  %s", fs[head(o, 10)] / 1e6, files[head(o, 10)]), collapse = "\n"))
stopifnot(max(fs) < 100e6, sum(fs) < 1e9)
