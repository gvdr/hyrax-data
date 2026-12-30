#!/usr/bin/env python3
"""Composes the site's hyrax artwork:
  - assets/img/hyrax-about.webp: a photographed hyrax facing the three highlighted tips.
  - assets/img/hyrax.webp: monochrome #1d2733 pen-and-ink rock hyrax backed by the dated
    Serengeti phylogeny and food web (data/sets/serengeti.json, 161 species, 592 links)
    coloured by ICS geological period, with Loxodonta africana, Procavia capensis and
    Heterohyrax brucei highlighted.
  - assets/img/hyrax-small.svg: solid #1d2733 silhouette levelled onto a flat baseline.

About: "Rock hyrax Serengeti National Park" by Naturedata, 2008, CC0,
https://commons.wikimedia.org/wiki/File:Rock_hyrax_Serengeti_National_Park.jpg
Error page and footer: "Rock Hyrax Table Mountain" by Kaldari, 2018, CC0,
https://commons.wikimedia.org/wiki/File:Rock_Hyrax_Table_Mountain.jpg (1600 x 1200).

Usage (requires ImageMagick `magick`, `rsvg-convert`, and `potrace` for the mark):
  python3 build/hyrax.py --about
  python3 build/hyrax.py <plate.jpg> [<mark.jpg>]
"""
import json
import math
import re
import subprocess
import sys
import tempfile
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
OUT = SITE / "assets/img"
SERENGETI = SITE / "data/sets/serengeti.json"
INK = "#1d2733"
ELEPHANT = "Loxodonta_africana"
FOCAL = {ELEPHANT, "Procavia_capensis", "Heterohyrax_brucei"}

# ICS chronostratigraphic colours, deepened slightly for legibility on white paper.
ICS_ON_WHITE = [
    (2.58, "#c2a814"),   # Quaternary
    (23.04, "#d49b1a"),  # Neogene
    (66.0, "#df7a32"),   # Paleogene
    (145.0, "#5ca338"),  # Cretaceous
    (201.4, "#248fa8"),  # Jurassic
    (251.9, "#7a308c"),  # Triassic
    (298.9, "#d63b29"),  # Permian
    (358.9, "#4f8a7f"),  # Carboniferous
    (419.2, "#b57a29"),  # Devonian
    (538.8, "#5e8546"),  # Early Paleozoic
    (1e9, "#5b6d82"),    # Precambrian stem
]


def age_color(ma):
    for upper, hx in ICS_ON_WHITE:
        if ma <= upper:
            return hx
    return "#5b6d82"


def parse_newick(text):
    i = 0
    nodes = []

    def parse():
        nonlocal i
        idx = len(nodes)
        nodes.append({"kids": [], "name": "", "len": 0.0, "parent": -1})
        if text[i] == "(":
            i += 1
            while True:
                if text[i] == ",":
                    i += 1
                c = parse()
                nodes[c]["parent"] = idx
                nodes[idx]["kids"].append(c)
                if text[i] != ",":
                    break
            i += 1
        j = i
        while j < len(text) and text[j] not in ",:();":
            j += 1
        nodes[idx]["name"] = text[i:j].strip()
        i = j
        if i < len(text) and text[i] == ":":
            i += 1
            j = i
            while j < len(text) and text[j] not in ",();":
                j += 1
            nodes[idx]["len"] = float(text[i:j]) if j > i else 0.0
            i = j
        return idx

    return parse(), nodes


def layout_serengeti(*, about=False):
    data = json.loads(SERENGETI.read_text())
    root, nodes = parse_newick(data["trees"][0]["newick"])
    leaves = []

    def walk(n, d):
        nodes[n]["depth"] = d
        if not nodes[n]["kids"]:
            leaves.append(n)
        else:
            for k in nodes[n]["kids"]:
                walk(k, d + nodes[k]["len"])

    walk(root, 0.0)
    max_depth = max(nodes[l]["depth"] for l in leaves)
    for n in nodes:
        n["age"] = max(0.0, max_depth - n["depth"])

    name_to_node = {nodes[l]["name"]: l for l in leaves}
    taxon_to_node = [name_to_node.get(t, -1) for t in data["taxa"]["taxon"]]

    L = len(leaves)
    gap = 0.032
    split = 128
    if len(nodes[root]["kids"]) == 2:
        cnt = 0

        def count_leaves(x):
            nonlocal cnt
            if not nodes[x]["kids"]:
                cnt += 1
            else:
                for k in nodes[x]["kids"]:
                    count_leaves(k)

        count_leaves(nodes[root]["kids"][0])
        split = cnt

    usable = 1.0 - 2 * gap
    extra = 0.0
    for idx, l in enumerate(leaves):
        # The three focal species are last. Use part of the empty arc after
        # them to separate their markers at 420px, keeping all ages unchanged.
        if about and nodes[l]["name"] in FOCAL:
            extra += 0.0042
        nodes[l]["u"] = (gap * 0.5 if idx < split else gap * 1.5) + (idx / L) * usable + extra

    def mean_u(n):
        if not nodes[n]["kids"]:
            return nodes[n]["u"]
        us = [mean_u(k) for k in nodes[n]["kids"]]
        nodes[n]["u"] = 0.5 * (min(us) + max(us))
        return nodes[n]["u"]

    mean_u(root)
    for n in nodes:
        n["r"] = 1.0 - ((n["age"] / max_depth) ** 0.44 if max_depth > 0 else 0.0)
    nodes[root]["r"] = 0.0

    focal_taxa = {i for i, t in enumerate(data["taxa"]["taxon"]) if t in FOCAL}
    focal_nodes = {taxon_to_node[i] for i in focal_taxa if taxon_to_node[i] >= 0}
    links = []
    for a, b in zip(data["links"]["a"], data["links"]["b"]):
        na, nb = taxon_to_node[a], taxon_to_node[b]
        if na >= 0 and nb >= 0:
            links.append((na, nb, a in focal_taxa or b in focal_taxa))
    return root, nodes, leaves, links, focal_nodes


def path_between(nodes, a, b):
    anc_a, cur = [], a
    while cur != -1:
        anc_a.append(cur)
        cur = nodes[cur]["parent"]
    pos_a = {n: i for i, n in enumerate(anc_a)}
    anc_b, cur = [], b
    while cur != -1:
        if cur in pos_a:
            return anc_a[: pos_a[cur] + 1] + list(reversed(anc_b))
        anc_b.append(cur)
        cur = nodes[cur]["parent"]
    return anc_a + list(reversed(anc_b))


def build_serengeti_svg(out_svg, cx=1250, cy=485, R=450, angle_deg=-146.0, beta=0.72, W=1860, H=1120,
                        *, about=False):
    root, nodes, leaves, links, focal_nodes = layout_serengeti(about=about)
    branch_width = 2.6 if about else 1.75
    paper = "#fcf6ea" if about else "#f6f8fa"
    a0 = math.radians(angle_deg)

    def xy(r, u):
        ang = a0 + u * 2.0 * math.pi
        return cx + r * R * math.cos(ang), cy + r * R * math.sin(ang)

    for n in nodes:
        n["x"], n["y"] = xy(n["r"], n["u"])

    bg_paths, fg_paths = [], []
    for na, nb, is_focal in links:
        chain = path_between(nodes, na, nb)
        if len(chain) < 2:
            continue
        pts = [(nodes[k]["x"], nodes[k]["y"]) for k in chain]
        m = len(pts)
        p0, p1 = pts[0], pts[-1]
        bundled = [
            (
                beta * px + (1.0 - beta) * (p0[0] + (idx / (m - 1)) * (p1[0] - p0[0])),
                beta * py + (1.0 - beta) * (p0[1] + (idx / (m - 1)) * (p1[1] - p0[1])),
            )
            for idx, (px, py) in enumerate(pts)
        ]
        if len(bundled) == 2:
            d = f"M{bundled[0][0]:.1f} {bundled[0][1]:.1f}L{bundled[1][0]:.1f} {bundled[1][1]:.1f}"
        else:
            segs = [f"M{bundled[0][0]:.1f} {bundled[0][1]:.1f}"]
            for j in range(1, len(bundled) - 1):
                mx = 0.5 * (bundled[j][0] + bundled[j + 1][0])
                my = 0.5 * (bundled[j][1] + bundled[j + 1][1])
                segs.append(f"Q{bundled[j][0]:.1f} {bundled[j][1]:.1f} {mx:.1f} {my:.1f}")
            segs.append(f"L{bundled[-1][0]:.1f} {bundled[-1][1]:.1f}")
            d = "".join(segs)
        (fg_paths if is_focal else bg_paths).append(d)

    focal_anc = set()
    for fn in focal_nodes:
        cur = fn
        while cur != -1:
            focal_anc.add(cur)
            cur = nodes[cur]["parent"]

    by_col, focal_paths = {}, []
    for idx, n in enumerate(nodes):
        if n["parent"] < 0:
            continue
        par = nodes[n["parent"]]
        col = age_color(0.5 * (par["age"] + n["age"]))
        if n["parent"] == root:
            d = f"M{par['x']:.1f} {par['y']:.1f}L{n['x']:.1f} {n['y']:.1f}"
        else:
            u0, u1 = par["u"], n["u"]
            steps = max(2, int(abs(u1 - u0) * 120))
            pts = [xy(par["r"], u0 + (u1 - u0) * k / steps) for k in range(steps + 1)]
            pts.append((n["x"], n["y"]))
            d = "M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in pts)
        if idx in focal_anc and n["parent"] in focal_anc and len(nodes[n["parent"]]["kids"]) <= 3:
            focal_paths.append(d)
        else:
            by_col.setdefault(col, []).append(d)

    tree_els = [f'<path d="{"".join(ds)}" stroke="{col}" stroke-width="{branch_width}" opacity="0.88"/>' for col, ds in by_col.items()]
    tree_els += [f'<path d="{d}" stroke="#df7a32" stroke-width="2.9" opacity="1"/>' for d in focal_paths]
    rings = [
        f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{R * rf:.1f}" fill="none" stroke="{col}" stroke-width="1.0" stroke-dasharray="3 6" opacity="0.25"/>'
        for rf, col in [(0.45, "#248fa8"), (0.72, "#5ca338"), (1.0, "#df7a32")]
    ]
    tip_dots = []
    for leaf in leaves:
        n = nodes[leaf]
        pos = f'cx="{n["x"]:.1f}" cy="{n["y"]:.1f}"'
        if leaf not in focal_nodes:
            tip_dots.append(f'<circle {pos} r="1.8" fill="{age_color(n["age"])}" opacity="0.82"/>')
        elif not about:
            tip_dots.append(f'<circle {pos} r="5.5" fill="#ffffff" stroke="#df7a32" stroke-width="2.4"/>'
                            f'<circle {pos} r="2.2" fill="#df7a32"/>')
        elif n["name"] == ELEPHANT:
            tip_dots.append(f'<circle {pos} r="13" fill="{INK}" stroke="white" stroke-width="3"/>')
        else:
            tip_dots.append(f'<circle {pos} r="9" fill="white" stroke="#d96920" stroke-width="6"/>')

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">
  <circle cx="{cx:.1f}" cy="{cy:.1f}" r="{R * 1.03:.1f}" fill="{paper}" opacity="0.65"/>
  <g>{"".join(rings)}</g>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="{"".join(bg_paths)}" stroke="#3b7ea1" stroke-width="0.95" opacity="0.22"/>
    <path d="{"".join(fg_paths)}" stroke="#df7a32" stroke-width="1.35" opacity="0.42"/>
    {"".join(tree_els)}
  </g>
  <g>{"".join(tip_dots)}</g>
</svg>
'''
    Path(out_svg).write_text(svg)


def isolate_hyrax(tmp):
    """Mask and tone the photograph. All coordinates refer to the 1152 × 1280 crop."""
    photo = Path(__file__).with_name("hyrax-serengeti.jpg")
    mask = Path(__file__).with_name("hyrax-mask.svg")
    body, alpha, cutout = tmp / "body.png", tmp / "alpha.png", tmp / "cutout.png"
    subprocess.run(["rsvg-convert", str(mask), "-o", str(body)], check=True)

    # Recover the fine dark hairs against the smooth savanna from the difference
    # between the local average and the photo. Limit this to the head and back.
    subprocess.run(
        [
            "magick", str(photo), "-colorspace", "Gray",
            "(", "+clone", "-blur", "0x5", ")", "+swap", "-compose", "MinusSrc",
            "-composite", "-level", "2%,14%",
            "(", "-size", "1152x1280", "xc:black", "-fill", "white", "-draw",
            "path 'M 258,555 L 305,286 380,230 548,144 563,36 996,36 1042,570 822,580 754,491 371,477 Z'",
            "-blur", "0x10", ")", "-compose", "Multiply", "-composite",
            "(", str(body), "-blur", "0x2.5", ")", "-compose", "Lighten", "-composite", str(alpha),
        ],
        check=True,
    )

    # Lift the reflection in the shadowed eye. Posterise only the warm print
    # layer so the original colour and fine fur texture survive the blend.
    subprocess.run(
        [
            "magick", str(photo),
            "(", "+clone", "-colorspace", "Gray", "-colorspace", "sRGB", "-level", "10%,34%", "-clamp", ")",
            "(", "-size", "1152x1280", "xc:black", "-fill", "white", "-draw", "ellipse 764,340 30,13 0,360",
            "-blur", "0x6", "-alpha", "off", ")", "-alpha", "off", "-compose", "Over", "-composite",
            "-unsharp", "0x2+0.46+0.020", "-gamma", "1.1",
            "(", "+clone", "-colorspace", "Gray", "-colorspace", "sRGB",
            "+dither", "-posterize", "14",
            "(", "-size", "1x1", "xc:#35475c", "xc:#5b5050", "xc:#b9875b", "xc:#f2d6a5", "xc:white",
            "+append", "-resize", "256x1!", ")", "-clut", ")",
            "-define", "compose:args=55", "-compose", "Blend", "-composite",
            str(alpha), "-compose", "CopyOpacity", "-composite", str(cutout),
        ],
        check=True,
    )
    return cutout


def build_about():
    # Turn the three focal tips towards the whiskers. Keep the full tree visible.
    with tempfile.TemporaryDirectory() as td:
        svg = Path(td) / "tree.svg"
        tree = Path(td) / "tree.png"
        build_serengeti_svg(svg, cx=1318, cy=540, R=478, angle_deg=-148, W=1920, H=1080, about=True)
        subprocess.run(["rsvg-convert", str(svg), "-o", str(tree)], check=True)
        source = isolate_hyrax(Path(td))
        subprocess.run(
            [
                "magick", str(tree), "-background", "white", "-alpha", "remove",
                "(", str(source), "-resize", "916x", ")", "-geometry", "+74+14", "-compose", "Over", "-composite",
                "-resize", "960x", "-strip", "-quality", "90", "-define", "webp:method=6",
                str(OUT / "hyrax-about.webp"),
            ],
            check=True,
        )


def build_plate(plate_path: Path):
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        base = tmp / "base.png"
        cutout = tmp / "cutout.png"
        tree_svg = tmp / "tree.svg"
        tree_png = tmp / "tree.png"
        subprocess.run(
            [
                "magick", str(plate_path),
                "-colorspace", "Gray", "-level", "4%,95%", "-fuzz", "3%",
                "-trim", "+repage", "-bordercolor", "white", "-border", "12",
                "(", "-size", "1x1", f"xc:{INK}", "xc:#ffffff", "+append", ")", "-clut",
                "-resize", "1680x960!", str(base),
            ],
            check=True,
        )
        subprocess.run(
            [
                "magick", str(base), "-alpha", "set", "-fuzz", "4%", "-fill", "none",
                "-draw", "color 0,0 floodfill", "-draw", "color 1679,0 floodfill",
                "-draw", "color 0,959 floodfill", "-draw", "color 1679,959 floodfill",
                str(cutout),
            ],
            check=True,
        )
        build_serengeti_svg(tree_svg)
        subprocess.run(["rsvg-convert", str(tree_svg), "-o", str(tree_png)], check=True)
        subprocess.run(
            [
                "magick", "-size", "1860x1120", "xc:#ffffff",
                str(tree_png), "-compose", "Over", "-composite",
                "(", str(cutout), "-resize", "1320x", ")", "-geometry", "+40+330", "-compose", "Over", "-composite",
                "-trim", "+repage", "-bordercolor", "white", "-border", "16",
                "-resize", "960x", "-strip", "-quality", "84", "-define", "webp:method=6",
                str(OUT / "hyrax.webp"),
            ],
            check=True,
        )


def build_mark(mark_path: Path):
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        pbm = tmp / "mark.pbm"
        raw = tmp / "mark.svg"
        subprocess.run(["magick", str(mark_path), "-colorspace", "Gray", "-threshold", "50%", "-trim", "+repage", str(pbm)], check=True)
        subprocess.run(["potrace", "-s", "--tight", "-C", INK, "-t", "10", "-O", "0.4", "-o", str(raw), str(pbm)], check=True)
        s = raw.read_text()
        m = re.search(r'viewBox="0 0 ([0-9.]+) ([0-9.]+)"', s)
        w, h = round(float(m.group(1))), round(float(m.group(2)))
        g = re.search(r'<g transform="([^"]+)"[^>]*>(.*?)</g>', s, re.S)
        paths = re.sub(r"\s+", " ", g.group(2)).strip()
        (OUT / "hyrax-small.svg").write_text(
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" fill="{INK}"><g transform="{g.group(1)}">{paths}</g></svg>\n'
        )


if __name__ == "__main__":
    if sys.argv[1:] == ["--about"]:
        build_about()
    elif len(sys.argv) in (2, 3):
        build_plate(Path(sys.argv[1]))
        if len(sys.argv) == 3:
            build_mark(Path(sys.argv[2]))
    else:
        sys.exit("Usage: python3 build/hyrax.py --about | <plate.jpg> [<mark.jpg>]")
    print({f.name: f.stat().st_size for f in sorted(OUT.glob("hyrax*"))})
