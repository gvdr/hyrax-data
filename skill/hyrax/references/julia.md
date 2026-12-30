# HYRAX in Julia

Written by build/llm.mjs from the code on the site. Run on the published `birds_plants` download of data-20261230c.

Install once: `using Pkg; Pkg.add(["CSV", "DataFrames", "Phylo"])`

## Download, read and cite one dataset

For another dataset, replace the id and the address (`download` in datasets.json). Keep the last lines: they print what to cite.

```julia
using CSV, DataFrames, Downloads, Phylo
using p7zip_jll: p7zip # comes with Julia

id = "birds_plants"
Downloads.download("https://gvdr.github.io/hyrax-data/data/download/birds_plants.zip", "$id.zip")
run(pipeline(`$(p7zip()) x -y $id.zip`, devnull))

table(file) = CSV.read(joinpath(id, file), DataFrame; stringtype = String)
links, taxa, trees = table("links.csv"), table("taxa.csv"), table("trees.csv")
phy = Dict(t.tree_id => open(parsenewick, joinpath(id, t.file)) for t in eachrow(trees))

# cite both: the original sources, then HYRAX
println(read(joinpath(id, "CITATION.txt"), String))
println("Dalla Riva GV (2026) HYRAX: species-interaction datasets with dated phylogenies, release data-20261230c. https://gvdr.github.io/hyrax-data/")
```

## One time layer as a matrix, in the order of the two trees

Tree ids differ between datasets: read them in trees.csv. In a food web every taxon has side "web": use one lookup and one tree for both axes. Report how many taxa drop out for want of a tip.

```julia
now = links[links.layer .== "present", :]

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
size(net) # 2153 birds, 296 plant families
```

## Links of a past layer

Layer names are in layers.csv, where present, and in the `layer` column. A pair missing from a past layer is not evidence of absence.

```julia
past = links[links.layer .== "eocene_messel", [:a, :b, :evidence, :certainty]]
nrow(past) # 41 links from Messel, 47.5 Ma
```
