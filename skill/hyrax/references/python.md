# HYRAX in Python

Written by build/llm.mjs from the code on the site. Run on the published `birds_plants` download of data-20261231b.

Install once: `pip install pandas dendropy`

## Download, read and cite one dataset

For another dataset, replace the id and the address (`download` in datasets.json). Keep the last lines: they print what to cite.

```python
import urllib.request
import zipfile
from pathlib import Path

import dendropy
import pandas as pd

folder = Path("birds_plants")
archive, _ = urllib.request.urlretrieve("https://gvdr.github.io/hyrax-data/data/download/birds_plants.zip", f"{folder}.zip")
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
print("Dalla Riva GV (2026) HYRAX: species-interaction datasets with dated phylogenies, release data-20261231b. https://gvdr.github.io/hyrax-data/")
```

## One time layer as a matrix, in the order of the two trees

Tree ids differ between datasets: read them in trees.csv. In a food web every taxon has side "web": use one lookup and one tree for both axes. Report how many taxa drop out for want of a tip.

```python
now = links[links["layer"] == "present"].copy()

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
net.shape  # 2153 birds, 296 plant families
```

## Links of a past layer

Layer names are in layers.csv, where present, and in the `layer` column. A pair missing from a past layer is not evidence of absence.

```python
past = links.loc[links["layer"] == "eocene_messel", ["a", "b", "evidence", "certainty"]]
len(past)  # 41 links from Messel, 47.5 Ma
```
