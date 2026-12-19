# Reviews and data-error reports of every HYRAX set, from the GitHub issues of the site repository.
#   Rscript site/build/reviews.R              # run from datasets/; fetch the issues, cache them, write site/build/reviews.json
#   Rscript site/build/reviews.R --offline    # no network: derive reviews.json from the cached reviews-raw.json
# Options: --repo=owner/name (default gvdr/hyrax-data), --raw=<path>, --out=<path>.
#
# Runs at release time, before export.R merges reviews.json into index.json (`review` of every set).
# Needs R with jsonlite, and `gh` (authenticated) or `curl` (unauthenticated: 60 requests per hour; GITHUB_TOKEN or GH_TOKEN is
# used when set). Fails softly: when the API cannot be reached the cached reviews-raw.json is used, and when there is none the
# script says so, writes nothing and exits 0, so the previous reviews.json stays.
#
# Deterministic: reviews.json is a function of reviews-raw.json (issues sorted by number, keys sorted, no timestamps) and of the set
# ids (the folders of store/staged/, else data/index.json). reviews-raw.json is rewritten only when the issues changed.
#
# ---- what an issue is -------------------------------------------------------------------------------------------------------
# Issues come from the forms in .github/ISSUE_TEMPLATE/ whose bodies are "### <field label>" sections (the FIELD constants below
# must equal the labels of the forms). Pull requests are ignored, and so are issues labelled invalid, duplicate or wontfix and
# issues closed as "not planned".
#   set review      label `review` (not `methods`), or a body with the fields "Set id" and "Overall verdict".
#   methods review  label `methods` (with `review`): a review of the methods documents or of an assembled product; not tied to a set.
#   data error      label `data-error`.
# Set id: the label `set:<id>` if exactly one is present (the maintainer's correction), else the "Set id" field, else the title
# ("Review: <id>"). Matched case-insensitively against the known set ids and written in their spelling. An id that matches no set goes
# to `unmatched` (kept out of `sets`) and check.R fails on it until the issue is corrected.
#
# ---- verdicts and status ----------------------------------------------------------------------------------------------------
# A reviewer's own verdict is the "Overall verdict" field (`claimed_verdict`). A review is *confirmed* once the maintainer has
# checked it and put exactly one label `verdict:accept`, `verdict:minor` or `verdict:changes` on the issue (the highest-severity
# one if several); the label then is the review's `verdict` and also corrects the reviewer's claim. A review without such a label is
# pending and its `verdict` is null.
# status per set, first rule that applies:
#   needs_changes  a confirmed review with verdict `changes` is still open (its changes are not yet released; close the issue then)
#   reviewed       at least one confirmed review
#   under_review   at least one pending review
#   unreviewed     none
# `open_data_errors` counts the open `data-error` issues of the set.
#
# ---- reviews.json -----------------------------------------------------------------------------------------------------------
# { schema_version: 1, repo, n_issues, counts: {<status>: n sets},
#   sets: { <set id>: { status, open_data_errors, reviews: [ { number, reviewer, orcid, github, verdict, claimed_verdict, confirmed,
#                       state, date, url, links_checked, links_mismatched, checklist_issues } ] } },   // every known set, sorted by id
#   methods_reviews: [ { number, product, reviewer, orcid, github, verdict, claimed_verdict, confirmed, state, date, url } ],
#   unmatched: [ { number, kind, set_id } ] }
# `date` is the day the issue was opened (YYYY-MM-DD). `orcid` is the 16-character iD (checksum verified) or null. Names are free
# text typed by the reviewer: a consumer must insert them as text, never as HTML.

suppressMessages(library(jsonlite))
Sys.setlocale("LC_COLLATE", "C") -> .

args <- commandArgs(TRUE)
opt <- function(name, default) { a <- grep(paste0("^--", name, "="), args, value = TRUE); if (length(a)) sub("^[^=]*=", "", a[1]) else default }
OFFLINE <- "--offline" %in% args
REPO <- opt("repo", "gvdr/hyrax-data")
RAW <- opt("raw", "site/build/reviews-raw.json")
OUT <- opt("out", "site/build/reviews.json")

# Field labels of the forms (.github/ISSUE_TEMPLATE/set-review.yml, methods-review.yml, data-error.yml).
FIELD <- list(set_id = "Set id", reviewer = "Reviewer name", orcid = "ORCID iD (optional)", verdict = "Overall verdict",
              checked = "Links spot-checked (n)", mismatched = "Links that did not match their source (n)",
              product = "What is reviewed")
VERDICT_BODY <- c("accept" = "accept", "accept with minor issues" = "minor", "needs changes" = "changes")   # lower-cased field value -> id
VERDICT_LABEL <- c("verdict:accept" = "accept", "verdict:minor" = "minor", "verdict:changes" = "changes")
SEVERITY <- c(accept = 1, minor = 2, changes = 3)
IGNORE_LABELS <- c("invalid", "duplicate", "wontfix")
STATUSES <- c("unreviewed", "under_review", "reviewed", "needs_changes")
CHECK_ISSUE <- "Issue (explain below)"            # dropdown option of the checklist fields of set-review.yml

say <- function(...) cat("reviews.R:", ..., "\n")

# ---- fetch ----------------------------------------------------------------------------------------------------------------
KEEP <- c("number", "title", "state", "state_reason", "login", "created_at", "closed_at", "url", "labels", "body", "pr")

tidy_issue <- function(x) {
  list(number = as.integer(x$number), title = x$title %||% "", state = x$state, state_reason = x$state_reason, login = x$login,
       created_at = x$created_at, closed_at = x$closed_at, url = x$url, labels = sort(as.character(unlist(x$labels))),
       body = x$body %||% "", pr = isTRUE(x$pr))
}
`%||%` <- function(a, b) if (is.null(a)) b else a

fetch_gh <- function() {
  if (!nzchar(Sys.which("gh"))) stop("gh is not installed")
  jq <- '.[] | {number, title, state, state_reason, login: .user.login, created_at, closed_at, url: .html_url, labels: [.labels[].name], body, pr: (.pull_request != null)}'
  out <- suppressWarnings(system2("gh", c("api", "--paginate", shQuote(sprintf("repos/%s/issues?state=all&per_page=100", REPO)), "--jq", shQuote(jq)),
                                  stdout = TRUE, stderr = FALSE))
  if (!is.null(attr(out, "status")) && attr(out, "status") != 0) stop("gh api failed (status ", attr(out, "status"), ")")
  lapply(out[nzchar(out)], function(l) tidy_issue(fromJSON(l, simplifyVector = FALSE)))
}

fetch_curl <- function() {
  if (!nzchar(Sys.which("curl"))) stop("curl is not installed")
  tok <- Sys.getenv("GITHUB_TOKEN", Sys.getenv("GH_TOKEN", ""))
  hdr <- c("-H", shQuote("Accept: application/vnd.github+json"), if (nzchar(tok)) c("-H", shQuote(paste("Authorization: Bearer", tok))))
  res <- list(); page <- 1
  repeat {
    u <- sprintf("https://api.github.com/repos/%s/issues?state=all&per_page=100&page=%d", REPO, page)
    out <- suppressWarnings(system2("curl", c("-sS", "-f", "--max-time", "60", hdr, shQuote(u)), stdout = TRUE, stderr = FALSE))
    if (!is.null(attr(out, "status")) && attr(out, "status") != 0) stop("curl failed (status ", attr(out, "status"), "; rate limit or no network)")
    x <- fromJSON(paste(out, collapse = "\n"), simplifyVector = FALSE)
    for (i in x) res[[length(res) + 1]] <- tidy_issue(list(number = i$number, title = i$title, state = i$state, state_reason = i$state_reason,
      login = i$user$login, created_at = i$created_at, closed_at = i$closed_at, url = i$html_url,
      labels = vapply(i$labels, function(l) as.character(l$name), ""), body = i$body, pr = !is.null(i$pull_request)))
    if (length(x) < 100) break
    page <- page + 1
  }
  res
}

fetch <- function() {
  r <- tryCatch(fetch_gh(), error = function(e) { say("gh:", conditionMessage(e)); NULL })
  if (is.null(r)) r <- tryCatch(fetch_curl(), error = function(e) { say("curl:", conditionMessage(e)); NULL })
  if (is.null(r)) return(NULL)
  r <- Filter(function(x) !x$pr, r)
  r[order(vapply(r, function(x) x$number, 1L))]
}

read_raw <- function() Filter(function(x) !x$pr, lapply(fromJSON(RAW, simplifyVector = FALSE), tidy_issue))
write_json_file <- function(x, f) {
  txt <- toJSON(x, auto_unbox = TRUE, pretty = TRUE, null = "null", na = "null", digits = NA)
  if (!file.exists(f) || !identical(paste(readLines(f, warn = FALSE), collapse = "\n"), as.character(txt))) writeLines(txt, f, useBytes = TRUE)
}

issues <- NULL
if (!OFFLINE) {
  issues <- fetch()
  if (is.null(issues)) say("the GitHub API is unreachable")
  else { write_json_file(lapply(issues, function(x) x[KEEP]), RAW); say(length(issues), "issues fetched from", REPO) }
}
if (is.null(issues)) {
  if (!file.exists(RAW)) { say("no cached", RAW, "and no API: nothing written, the previous", OUT, "stays"); quit(save = "no", status = 0) }
  issues <- read_raw(); say(length(issues), "issues read from the cache", RAW)
}

# ---- set ids ----------------------------------------------------------------------------------------------------------------
set_ids <- if (dir.exists("store/staged")) {
  d <- list.dirs("store/staged", recursive = FALSE, full.names = FALSE); d[file.exists(file.path("store/staged", d, "dataset.csv"))]
} else if (file.exists("site/data/index.json")) {
  vapply(fromJSON("site/data/index.json", simplifyVector = FALSE)$sets, function(s) as.character(s$id), "")
} else character()
set_ids <- sort(unique(set_ids), method = "radix")
if (!length(set_ids)) say("warning: no set ids found (run from datasets/); every id is reported as unmatched")

# ---- parse ------------------------------------------------------------------------------------------------------------------
form_fields <- function(body) {                           # "### label\n\nvalue" sections of an issue-form body
  body <- gsub("\r\n?", "\n", body)
  lines <- strsplit(body, "\n", fixed = TRUE)[[1]]
  h <- grep("^### ", lines)
  out <- list()
  for (k in seq_along(h)) {
    end <- if (k < length(h)) h[k + 1] - 1 else length(lines)
    v <- trimws(paste(if (end > h[k]) lines[(h[k] + 1):end] else character(), collapse = "\n"))
    if (identical(v, "_No response_")) v <- ""
    out[[trimws(sub("^### ", "", lines[h[k]]))]] <- v
  }
  out
}
one_line <- function(x, n = 120) { x <- substr(trimws(gsub("[[:space:][:cntrl:]]+", " ", x)), 1, n); if (nzchar(x)) x else NA_character_ }
as_count <- function(x) { x <- trimws(x); if (grepl("^[0-9]{1,6}$", x)) as.integer(x) else NA_integer_ }

orcid_of <- function(x) {                                 # 16-character iD with a valid ISO 7064 check character, or NA
  m <- regmatches(x, regexpr("[0-9]{4}-?[0-9]{4}-?[0-9]{4}-?[0-9]{3}[0-9Xx]", x))
  if (!length(m)) return(NA_character_)
  d <- toupper(gsub("-", "", m)); ds <- as.integer(strsplit(substr(d, 1, 15), "")[[1]])
  tot <- 0L; for (v in ds) tot <- (tot + v) * 2L
  chk <- (12L - tot %% 11L) %% 11L; chk <- if (chk == 10L) "X" else as.character(chk)
  if (!identical(chk, substr(d, 16, 16))) return(NA_character_)
  paste(substring(d, c(1, 5, 9, 13), c(4, 8, 12, 16)), collapse = "-")
}

canon_id <- function(raw) {                               # strip decoration, match the known ids case-insensitively
  x <- trimws(raw); x <- gsub("[`*\"']", "", x)
  x <- sub("^.*/", "", sub("[?#].*$", "", x)); x <- sub("\\.(zip|json)$", "", x); x <- trimws(x)
  if (!nzchar(x)) return(NA_character_)
  hit <- set_ids[tolower(set_ids) == tolower(x)]
  if (length(hit)) hit[1] else x
}

classify <- function(is) {
  lab <- is$labels; f <- form_fields(is$body)
  if (is$state == "closed" && identical(is$state_reason, "not_planned")) return(NULL)
  if (any(lab %in% IGNORE_LABELS)) return(NULL)
  kind <- if ("methods" %in% lab) "methods" else if ("data-error" %in% lab) "data_error" else if ("review" %in% lab) "review" else
          if (!is.null(f[[FIELD$set_id]]) && !is.null(f[[FIELD$verdict]])) "review" else NA_character_
  if (is.na(kind)) return(NULL)
  setlab <- sub("^set:", "", lab[grepl("^set:", lab)])
  raw_id <- if (length(setlab) == 1) setlab else if (!is.null(f[[FIELD$set_id]]) && nzchar(f[[FIELD$set_id]])) f[[FIELD$set_id]] else
            if (grepl("^[A-Za-z ]+: *\\S+", is$title)) sub("^[A-Za-z ]+: *(\\S+).*$", "\\1", is$title) else ""
  vl <- lab[lab %in% names(VERDICT_LABEL)]
  confirmed <- if (length(vl)) names(SEVERITY)[max(SEVERITY[VERDICT_LABEL[vl]]) == SEVERITY] else NA_character_
  claimed <- VERDICT_BODY[tolower(f[[FIELD$verdict]] %||% "")]; claimed <- if (is.na(claimed)) NA_character_ else unname(claimed)
  n_issue <- sum(vapply(f, function(v) identical(v, CHECK_ISSUE), TRUE))
  list(number = is$number, kind = kind, set_id = if (kind == "methods") NA_character_ else canon_id(raw_id),
       reviewer = one_line(f[[FIELD$reviewer]] %||% "") %||% NA_character_, orcid = orcid_of(f[[FIELD$orcid]] %||% ""),
       github = is$login, verdict = confirmed, claimed_verdict = claimed, confirmed = !is.na(confirmed), state = is$state,
       date = substr(is$created_at, 1, 10), url = is$url, product = one_line(f[[FIELD$product]] %||% ""),
       links_checked = as_count(f[[FIELD$checked]] %||% ""), links_mismatched = as_count(f[[FIELD$mismatched]] %||% ""),
       checklist_issues = if (kind == "review") n_issue else NA_integer_)
}
parsed <- Filter(Negate(is.null), lapply(issues, classify))
na_chr <- function(x) if (is.null(x) || is.na(x)) NA_character_ else x

review_out <- function(p) list(number = p$number, reviewer = if (is.na(p$reviewer)) p$github else p$reviewer, orcid = na_chr(p$orcid), github = p$github,
  verdict = na_chr(p$verdict), claimed_verdict = na_chr(p$claimed_verdict), confirmed = p$confirmed, state = p$state, date = p$date, url = p$url,
  links_checked = p$links_checked, links_mismatched = p$links_mismatched, checklist_issues = p$checklist_issues)

# ---- assemble ---------------------------------------------------------------------------------------------------------------
sets <- setNames(vector("list", length(set_ids)), set_ids)
for (id in set_ids) sets[[id]] <- list(status = "unreviewed", open_data_errors = 0L, reviews = list())
unmatched <- list()
for (p in parsed) {
  if (p$kind == "methods") next
  if (is.na(p$set_id) || !p$set_id %in% set_ids) { unmatched[[length(unmatched) + 1]] <- list(number = p$number, kind = p$kind, set_id = na_chr(p$set_id)); next }
  if (p$kind == "data_error") { if (p$state == "open") sets[[p$set_id]]$open_data_errors <- sets[[p$set_id]]$open_data_errors + 1L }
  else sets[[p$set_id]]$reviews[[length(sets[[p$set_id]]$reviews) + 1]] <- list(p = p, out = review_out(p))
}
for (id in set_ids) {
  rv <- sets[[id]]$reviews
  conf <- Filter(function(r) r$p$confirmed, rv)
  st <- if (any(vapply(conf, function(r) identical(r$p$verdict, "changes") && r$p$state == "open", NA))) "needs_changes"
        else if (length(conf)) "reviewed" else if (length(rv)) "under_review" else "unreviewed"
  sets[[id]]$status <- st
  sets[[id]]$reviews <- unname(lapply(rv, function(r) r$out))
}
methods_reviews <- unname(lapply(Filter(function(p) p$kind == "methods", parsed), function(p) {
  o <- review_out(p)[c("number", "reviewer", "orcid", "github", "verdict", "claimed_verdict", "confirmed", "state", "date", "url")]
  c(list(number = o$number, product = na_chr(p$product)), o[-1])
}))
status_counts <- as.list(table(factor(vapply(sets, function(s) s$status, ""), levels = STATUSES))); status_counts <- lapply(status_counts, as.integer)

res <- list(schema_version = 1L, repo = REPO, n_issues = length(issues), counts = status_counts, sets = sets,
            methods_reviews = methods_reviews, unmatched = unname(unmatched))
write_json_file(res, OUT)
say(sprintf("%s written: %d sets (%s)%s", OUT, length(sets), paste(names(status_counts), unlist(status_counts), sep = " ", collapse = ", "),
            if (length(unmatched)) sprintf("; %d issue(s) name no known set: #%s", length(unmatched), paste(vapply(unmatched, function(u) u$number, 1L), collapse = ", #")) else ""))
