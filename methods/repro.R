# Quick structural reproduction of one HYRAX set from its zip. Needs R with ape.
# Usage: Rscript repro.R <set_id>.zip
library(ape)
zip <- commandArgs(TRUE)[1]
id <- sub("\\.zip$", "", basename(zip))
unzip(zip, exdir = tempdir()); d <- file.path(tempdir(), id)
rd <- function(f) read.csv(file.path(d, f), stringsAsFactors = FALSE, na.strings = "")
bad <- 0L
taxa <- rd("taxa.csv"); links <- rd("links.csv"); trees <- rd("trees.csv")
cat(sprintf("%d taxa, %d links, %d trees\n", nrow(taxa), nrow(links), nrow(trees)))
nl <- sum(!(links$a %in% taxa$taxon) | !(links$b %in% taxa$taxon)); bad <- bad + nl
cat("links whose a or b is not in taxa.csv (must be 0):", nl, "\n")
cat("duplicate (a, b, interaction, layer, site) rows:", sum(duplicated(links[c("a", "b", "interaction", "layer", "site")])), "\n")
if (file.exists(file.path(d, "layers.csv"))) {
  lay <- rd("layers.csv")
  ml <- setdiff(links$layer, lay$layer); bad <- bad + length(ml)
  cat("link layers missing from layers.csv:", paste(ml, collapse = ", "), "\n")
}
for (i in seq_len(nrow(trees))) {
  tr <- read.tree(file.path(d, trees$file[i]))
  onit <- taxa$tip[!is.na(taxa$tree_id) & taxa$tree_id == trees$tree_id[i] & !is.na(taxa$tip)]
  nm <- sum(!onit %in% tr$tip.label); bad <- bad + nm + (!is.na(trees$n_tips[i]) && as.integer(trees$n_tips[i]) != Ntip(tr))
  cat(sprintf("%-32s %-10s tips %6d (trees.csv: %s)  ultrametric %-5s  taxa with a missing tip: %d\n",
      trees$tree_id[i], trees$variant[i], Ntip(tr), trees$n_tips[i], is.ultrametric(tr, tol = 1e-4), nm))
  post <- sub("\\.tre$", ".posterior.tre.gz", trees$file[i])
  if (file.exists(file.path(d, post)))
    cat(sprintf("    posterior: %d trees (trees.csv: %s)\n", length(readLines(file.path(d, post))), trees$n_samples[i]))
}
if (file.exists(file.path(d, "grafted.csv"))) {
  g <- rd("grafted.csv")
  cat("grafted tips:", nrow(g), "; per method:", paste(names(table(g$method)), table(g$method), collapse = ", "), "\n")
  pub <- unlist(lapply(trees$file[trees$variant == "published"], function(f) read.tree(file.path(d, f))$tip.label))
  # a clade_tree_graft row is a real tip of a published clade tree placed inside a taxon tree (grafting-review.md): it may be a published tip.
  # Only model-placed tips (taxonomic_addition, pbdb_scaffold) must never be tips of a published tree.
  mp <- g$tip_label[g$method != "clade_tree_graft"]
  cat("model-placed grafted tips that are also tips of a published tree (must be 0):", sum(mp %in% pub), "\n"); bad <- bad + sum(mp %in% pub)
}
if (bad > 0) { cat("FAILED:", bad, "invariant violation(s)\n"); quit(status = 1) }
cat("OK\n")
