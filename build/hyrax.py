#!/usr/bin/env python3
"""Draws the site's hyrax from a photograph: assets/img/hyrax.svg (engraved in level lines) and assets/img/hyrax-small.svg (solid).

Photo: "Rock Hyrax Table Mountain" by Kaldari, 2018, CC0,
https://commons.wikimedia.org/wiki/File:Rock_Hyrax_Table_Mountain.jpg (1600 x 1200).

  uv venv v && uv pip install --python v/bin/python "rembg[cpu]" pillow numpy opencv-python-headless potracer
  v/bin/python build/hyrax.py photo.jpg

Not part of a release: run it again only to change the drawing. rembg downloads its cut-out model (170 MB) the first time.
Each line is as thick as the photo is dark there. The eye, the ear, the nose and the mouth are redrawn by hand at their place in the
photo, since lines this wide apart would lose them.
"""
import sys
from pathlib import Path

import cv2
import numpy as np
import potrace
from PIL import Image
from rembg import new_session, remove

OUT = Path(__file__).resolve().parent.parent / "assets/img"
INK = "#1d2733"
X0, Y0, X1, Y1 = 285, 330, 1261, 895  # the animal in the photo
S = 2  # working pixels per photo pixel
PITCH = 14.5  # working pixels between lines

photo = Image.open(sys.argv[1]).convert("RGB")
cut = np.array(remove(photo, session=new_session("isnet-general-use"), only_mask=True, post_process_mask=True))
grey = cv2.cvtColor(np.array(photo), cv2.COLOR_RGB2GRAY)
big = lambda a: cv2.resize(a[Y0:Y1, X0:X1], None, fx=S, fy=S, interpolation=cv2.INTER_CUBIC)
mask = (cv2.GaussianBlur(big(cut), (0, 0), 2.5) > 127).astype(np.uint8)
grey = big(grey).astype(np.float32)
H, W = mask.shape
w = mask.astype(np.float32)
Y, X = np.mgrid[0:H, 0:W].astype(np.float32)


def blur(a, sx, sy):
    """A blur that does not mix in the background."""
    return cv2.GaussianBlur(a * w, (0, 0), sigmaX=sx, sigmaY=sy) / np.maximum(cv2.GaussianBlur(w, (0, 0), sigmaX=sx, sigmaY=sy), 1e-3)


def spot(cx, cy, rx, ry, rot=0.0, soft=0.25):
    c, s = np.cos(rot), np.sin(rot)
    u = ((X - cx) * c + (Y - cy) * s) / rx
    v = (-(X - cx) * s + (Y - cy) * c) / ry
    return np.clip((1 - np.hypot(u, v)) / soft + 0.5, 0, 1)


# light: finer on the head than on the body
head = 1 / (1 + np.exp((X - 660) / 70))
light = head * blur(grey, 13, 7) + (1 - head) * blur(grey, 34, 16)
lo, hi = np.percentile(light[mask > 0], 3), np.percentile(light[mask > 0], 97)
light = np.clip((light - lo) / (hi - lo), 0, 1) * 0.9
EYE = (264, 274)
light = np.maximum(light, 0.95 * spot(*EYE, 62, 50)) * (1 - spot(*EYE, 35, 31, 0, 0.12))
light = np.maximum(light, 0.9 * spot(540, 176, 68, 100, 0.18)) * (1 - 0.97 * spot(546, 184, 36, 70, 0.18, 0.4))  # ear
light = light * (1 - spot(66, 338, 44, 40)) * (1 - 0.9 * spot(150, 428, 60, 14, 0.12, 0.6))  # nose, mouth

num = lambda v: f"{v / S:.1f}".rstrip("0").rstrip(".")
lines = []
grid = np.arange(0, W, 9)
for y in np.arange(PITCH / 2, H, PITCH):
    r = int(min(H - 1, round(y)))
    ends = np.flatnonzero(np.diff(np.r_[0, mask[r], 0]))
    for a, b in zip(ends[::2], ends[1::2]):
        if b - a < 40:
            continue
        x = [a] + [g for g in grid if a + 4 < g < b - 4] + [b - 1]
        t = [PITCH / 2 * (1 - 0.8 * light[r, i]) for i in x]
        t[0] *= 0.55
        t[-1] *= 0.55
        keep = [0]  # leave out points on a straight run
        for i in range(1, len(x) - 1):
            k = keep[-1]
            on = t[k] + (t[i + 1] - t[k]) * (x[i] - x[k]) / (x[i + 1] - x[k])
            if abs(on - t[i]) > 0.16 or x[i] - x[k] > 120:
                keep.append(i)
        keep.append(len(x) - 1)
        edge = [(x[i], y - t[i]) for i in keep] + [(x[i], y + t[i]) for i in reversed(keep)]
        lines.append("M" + "L".join(f"{num(px)} {num(py)}" for px, py in edge) + "z")
eye = f'<circle cx="{num(EYE[0])}" cy="{num(EYE[1])}" r="15.5"/><circle cx="{num(EYE[0] - 10)}" cy="{num(EYE[1] - 10)}" r="3.4" fill="#fff"/>'
(OUT / "hyrax.svg").write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W // S} {H // S}" fill="{INK}"><path d="{"".join(lines)}"/>{eye}</svg>\n')

# the solid one, turned until both feet stand on one level
TURN = 9.7
pad = 200
R = cv2.getRotationMatrix2D((W / 2 + pad, H / 2 + pad), TURN, 1)
solid = cv2.warpAffine(np.pad(w, pad), R, (W + 2 * pad, H + 2 * pad))
solid = cv2.GaussianBlur(solid, (0, 0), 5) > 0.5
ys, xs = np.flatnonzero(solid.any(1)), np.flatnonzero(solid.any(0))
ox, oy = xs[0], ys[0]
solid = solid[oy : ys[-1] + 1, ox : xs[-1] + 1]


def at(x, y):
    px, py = R @ np.array([x * S + pad, y * S + pad, 1])
    return f"{(px - ox) / S:.0f} {(py - oy) / S:.0f}"


pt = lambda p: f"{p.x / S:.0f} {p.y / S:.0f}"
outline = ""
for curve in potrace.Bitmap(Image.fromarray(np.where(solid, 0, 255).astype(np.uint8))).trace(turdsize=400, opttolerance=1.2, alphamax=1.1):
    outline += "M" + pt(curve.start_point)
    for s in curve.segments:
        outline += f"L{pt(s.c)}L{pt(s.end_point)}" if s.is_corner else f"C{pt(s.c1)} {pt(s.c2)} {pt(s.end_point)}"
    outline += "z"
ex, ey = at(133, 138).split()
face = f'<circle cx="{ex}" cy="{ey}" r="14" fill="#fff"/><path d="M{at(250, 116)}C{at(240, 80)} {at(256, 50)} {at(290, 50)}" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round"/>'
(OUT / "hyrax-small.svg").write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {solid.shape[1] // S} {solid.shape[0] // S}" fill="{INK}"><path d="{outline}"/>{face}</svg>\n')
print({f.name: f.stat().st_size for f in OUT.glob("hyrax*.svg")})
