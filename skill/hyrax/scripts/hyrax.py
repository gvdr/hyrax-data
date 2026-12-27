#!/usr/bin/env python3
"""Find, describe and cite HYRAX datasets. Needs only Python 3.

  hyrax.py find [text] [--type T] [--trees both|any] [--past] [--kind K] [--limit N]
  hyrax.py show <id>
  hyrax.py cite <id> [<id> ...]
"""
import argparse
import json
import os
import sys
import urllib.request

URL = os.environ.get("HYRAX_DATASETS", "https://gvdr.github.io/hyrax-data/llm/datasets.json")
TYPES = ["predation", "herbivory", "parasitism", "frugivory_seed_dispersal", "pollination", "symbiosis", "other"]
KINDS = ["bipartite", "foodweb", "multitime", "tree_resource"]


def load():
    try:
        with urllib.request.urlopen(URL, timeout=60) as r:
            return json.load(r)
    except OSError as e:
        sys.exit(f"could not read {URL}: {e}")


def pick(data, ids):
    known = {d["id"]: d for d in data["datasets"]}
    wrong = [i for i in ids if i not in known]
    if wrong:
        near = [k for k in known if any(w.lower() in k for w in wrong)][:8]
        sys.exit(f"no dataset called {', '.join(wrong)}." + (f" Close: {', '.join(near)}" if near else " Try: hyrax.py find <text>"))
    return [known[i] for i in ids]


def ages(d):
    past = [f"{x['layer']} ({x['age_ma']:g} Ma, {x['links']:,} links)" for x in d["layers"]]
    return "; ".join(past) or "no links"


def find(data, a):
    hits = []
    for d in data["datasets"]:
        text = " ".join(str(d[k]) for k in ("id", "title", "sides", "region", "interactions", "kind")).lower()
        if a.text and not all(w in text for w in a.text.lower().split()):
            continue
        if a.type and a.type not in d["interactions"]:
            continue
        if a.kind and d["kind"] != a.kind:
            continue
        if a.trees and (d["trees"] != "both" if a.trees == "both" else d["trees"] in ("none", "reference tree")):
            continue
        if a.past and not any(x["age_ma"] > 0 and x["links"] for x in d["layers"]):
            continue
        hits.append(d)
    hits.sort(key=lambda d: -d["links"])
    print(f"{len(hits)} datasets, HYRAX {data['release']}, most links first (a count of links follows sampling effort)\n")
    for d in hits[: a.limit]:
        tips = d["links_with_both_tips"]
        share = f", {tips / d['links']:.0%} of links with both taxa on a tree" if tips is not None and d["links"] else ""
        print(f"{d['id']}: {d['title']}")
        print(f"  {', '.join(d['interactions']) or d['trees']}; {d['taxa']:,} taxa, {d['links']:,} links; trees: {d['trees']}{share}")
        if d["caveats"]:
            print(f"  caveats: {', '.join(dict.fromkeys(c['id'] for c in d['caveats']))}")
    if len(hits) > a.limit:
        print(f"\n{len(hits) - a.limit} more: use --limit or more filters")


def show(data, a):
    d = pick(data, [a.id])[0]
    print(f"{d['id']}: {d['title']}\n{d['page']}\ndownload: {d['download']}\n")
    print(f"interactions: {', '.join(d['interactions']) or 'none'}; region: {d['region'] or 'not given'}")
    print("sides: " + "; ".join(f"{k} = {v}" for k, v in (d["sides"] or {}).items() if v))
    print(f"{d['taxa']:,} taxa, {d['links']:,} links; trees: {d['trees']}")
    print(f"time layers: {ages(d)}")
    print("evidence: " + (", ".join(f"{k} {v:,}" for k, v in (d["evidence"] or {}).items()) or "none"))
    print(f"licence: {d['licence']} ({d['basis']})\n\nCaveats of this dataset")
    for c in d["caveats"]:
        print(f"- {c['text']}")
    print("\nCaveats of all HYRAX data")
    for t in data["caveats"].values():
        print(f"- {t}")
    print()
    cite(data, argparse.Namespace(id=[a.id]))


def cite(data, a):
    chosen = pick(data, list(dict.fromkeys(a.id)))
    print("Cite both.\n\nOriginal sources:")
    for d in chosen:
        url = d["cite"]["source_url"] or ""
        print(f"- {d['id']}: {d['cite']['original']}" + (f" Source: {url}" if url.startswith("http") else ""))
    print("  (sources of single links and of the trees: refs.csv and CITATION.txt in each download)")
    print(f"\nCollection:\n- {data['cite_hyrax']}")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("find")
    f.add_argument("text", nargs="?")
    f.add_argument("--type", choices=TYPES)
    f.add_argument("--trees", choices=["both", "any"])
    f.add_argument("--past", action="store_true", help="has links older than the present")
    f.add_argument("--kind", choices=KINDS)
    f.add_argument("--limit", type=int, default=15)
    sub.add_parser("show").add_argument("id")
    sub.add_parser("cite").add_argument("id", nargs="+")
    a = p.parse_args()
    {"find": find, "show": show, "cite": cite}[a.cmd](load(), a)


if __name__ == "__main__":
    main()
