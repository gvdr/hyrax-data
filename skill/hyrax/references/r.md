# HYRAX in R

Written by build/llm.mjs from the code on the site. Run on the published `birds_plants` download of data-20270101b.

Install once: `install.packages("ape")`

## Download, read and cite one dataset

For another dataset, replace the id and the address (`download` in datasets.json). Keep the last lines: they print what to cite.

```r
library(ape)

id <- "birds_plants"
zip <- paste0(id, ".zip")
download.file("https://gvdr.github.io/hyrax-data/data/download/birds_plants.zip", zip, mode = "wb")
unzip(zip)

links <- read.csv(file.path(id, "links.csv"))
taxa <- read.csv(file.path(id, "taxa.csv"))
trees <- read.csv(file.path(id, "trees.csv"))
phy <- lapply(setNames(file.path(id, trees$file), trees$tree_id), read.tree)

# cite both: the original sources, then HYRAX
writeLines(readLines(file.path(id, "CITATION.txt")))
writeLines("Dalla Riva GV (2027) HYRAX: species-interaction datasets with dated phylogenies, release data-20270101b. https://gvdr.github.io/hyrax-data/")
```

## One time layer as a matrix, in the order of the two trees

Tree ids differ between datasets: read them in trees.csv. In a food web every taxon has side "web": use one lookup and one tree for both axes. Report how many taxa drop out for want of a tip.

```r
now <- links[links$layer == "present", ]

# the tip that stands for each taxon, one lookup per side
side_a <- taxa[taxa$side == "a", ]
side_b <- taxa[taxa$side == "b", ]
now$tip_a <- side_a$tip[match(now$a, side_a$taxon)]
now$tip_b <- side_b$tip[match(now$b, side_b$taxon)]

# presence or absence of a link; taxa without a tip drop out here
net <- unclass(table(now$tip_a, now$tip_b) > 0) * 1

tree_a <- keep.tip(phy$birds_mt, rownames(net))
tree_b <- keep.tip(phy$plants_birds_mt, colnames(net))
net <- net[tree_a$tip.label, tree_b$tip.label]
dim(net) # 2153 birds, 296 plant families
```

## Links of a past layer

Layer names are in layers.csv, where present, and in the `layer` column. A pair missing from a past layer is not evidence of absence.

```r
past <- links[links$layer == "eocene_messel", c("a", "b", "evidence", "certainty")]
nrow(past) # 41 links from Messel, 47.5 Ma
```
