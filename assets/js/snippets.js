// The code HYRAX shows, in R, Python and Julia: read by the pages (code.js) and by build/llm.mjs, which writes it into the skill.
// Every block was run on the published zips. Each loader ends by printing the citations: the original sources, then HYRAX.
// No imports and no DOM here, so Node can read it too.

export const SITE = 'https://gvdr.github.io/hyrax-data/';

export const LANGS = [
  ['r', 'R'],
  ['py', 'Python'],
  ['jl', 'Julia'],
];

/** What each language needs installed. */
export const NEEDS = {
  r: 'install.packages("ape")',
  py: 'pip install pandas dendropy',
  jl: 'using Pkg; Pkg.add(["CSV", "DataFrames", "Phylo"])',
};

/** How to cite HYRAX; `release` is the data release (data-YYYYMMDD), which also gives the year. */
export const hyraxCitation = (release) => {
  const year = /^data-(\d{4})/.exec(release || '')?.[1] || '2026';
  return `Dalla Riva GV (${year}) HYRAX: species-interaction datasets with dated phylogenies${release ? `, release ${release}` : ''}. ${SITE}`;
};

/** Address of a download for use outside the browser: a release asset has its own, a site path is under the public address. */
const publicUrl = (href) => (/^https:/.test(href) ? href : SITE + href);

/** Code that downloads one dataset, reads its links, taxa and trees, and prints what to cite. */
export const loaderCode = (lang, id, href, release) =>
  ({
    r: `library(ape)

id <- "${id}"
zip <- paste0(id, ".zip")
download.file("${publicUrl(href)}", zip, mode = "wb")
unzip(zip)

links <- read.csv(file.path(id, "links.csv"))
taxa <- read.csv(file.path(id, "taxa.csv"))
trees <- read.csv(file.path(id, "trees.csv"))
phy <- lapply(setNames(file.path(id, trees$file), trees$tree_id), read.tree)

# cite both: the original sources, then HYRAX
writeLines(readLines(file.path(id, "CITATION.txt")))
writeLines("${hyraxCitation(release)}")`,

    py: `import urllib.request
import zipfile
from pathlib import Path

import dendropy
import pandas as pd

folder = Path("${id}")
archive, _ = urllib.request.urlretrieve("${publicUrl(href)}", f"{folder}.zip")
zipfile.ZipFile(archive).extractall()

links = pd.read_csv(folder / "links.csv", low_memory=False)
taxa = pd.read_csv(folder / "taxa.csv", low_memory=False)
trees = pd.read_csv(folder / "trees.csv")
phy = {
    t.tree_id: dendropy.Tree.get(path=folder / t.file, schema="newick", preserve_underscores=True)
    for t in trees.itertuples()
}

# cite both: the original sources, then HYRAX
print((folder / "CITATION.txt").read_text(encoding="utf-8"))
print("${hyraxCitation(release)}")`,

    jl: `using CSV, DataFrames, Downloads, Phylo
using p7zip_jll: p7zip # comes with Julia

id = "${id}"
Downloads.download("${publicUrl(href)}", "$id.zip")
run(pipeline(\`$(p7zip()) x -y $id.zip\`, devnull))

table(file) = CSV.read(joinpath(id, file), DataFrame; stringtype = String)
links, taxa, trees = table("links.csv"), table("taxa.csv"), table("trees.csv")
phy = Dict(t.tree_id => open(parsenewick, joinpath(id, t.file)) for t in eachrow(trees))

# cite both: the original sources, then HYRAX
println(read(joinpath(id, "CITATION.txt"), String))
println("${hyraxCitation(release)}")`,
  })[lang];

/** birds_plants after the loader: one time layer as a matrix, with both trees in the same order. */
export const ALIGN = {
  r: `now <- links[links$layer == "present", ]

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
dim(net) # 2153 birds, 296 plant families`,

  py: `now = links[links["layer"] == "present"].copy()

# the tip that stands for each taxon, one lookup per side
side_a = taxa[taxa["side"] == "a"].set_index("taxon")["tip"]
side_b = taxa[taxa["side"] == "b"].set_index("taxon")["tip"]
now["tip_a"] = now["a"].map(side_a)
now["tip_b"] = now["b"].map(side_b)

# presence or absence of a link; taxa without a tip drop out here
net = (pd.crosstab(now["tip_a"], now["tip_b"]) > 0).astype(int)

tree_a = phy["birds_mt"].extract_tree_with_taxa_labels(set(net.index))
tree_b = phy["plants_birds_mt"].extract_tree_with_taxa_labels(set(net.columns))
tips = lambda tree: [leaf.taxon.label for leaf in tree.leaf_node_iter()]
net = net.loc[tips(tree_a), tips(tree_b)]
net.shape  # 2153 birds, 296 plant families`,

  jl: `now = links[links.layer .== "present", :]

# the tip that stands for each taxon, one lookup per side
tip_of(side) = Dict(t.taxon => t.tip for t in eachrow(taxa) if t.side == side)
side_a, side_b = tip_of("a"), tip_of("b")

# the linked pairs of tips; taxa without a tip drop out here
linked = Set((side_a[l.a], side_b[l.b]) for l in eachrow(now)
             if !ismissing(side_a[l.a]) && !ismissing(side_b[l.b]))

# keeptips! cuts the tree itself: read it again if you need it whole
tree_a, tree_b = phy["birds_mt"], phy["plants_birds_mt"]
keeptips!(tree_a, unique(first.(linked)))
keeptips!(tree_b, unique(last.(linked)))
tips(tree) = [getnodename(tree, n) for n in traversal(tree, preorder) if isleaf(tree, n)]
net = [(a, b) in linked for a in tips(tree_a), b in tips(tree_b)]
size(net) # 2153 birds, 296 plant families`,
};

/** birds_plants after the loader: the links of one past layer. */
export const PAST = {
  r: `past <- links[links$layer == "eocene_messel", c("a", "b", "evidence", "certainty")]
nrow(past) # 41 links from Messel, 47.5 Ma`,
  py: `past = links.loc[links["layer"] == "eocene_messel", ["a", "b", "evidence", "certainty"]]
len(past)  # 41 links from Messel, 47.5 Ma`,
  jl: `past = links[links.layer .== "eocene_messel", [:a, :b, :evidence, :certainty]]
nrow(past) # 41 links from Messel, 47.5 Ma`,
};
