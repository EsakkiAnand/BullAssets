"""
Extract individual plots from the master plan PDF.

    python tools/build_plots.py ["Nellai Emirates Master Plan A1.pdf"] [--no-ocr]

How it works
  1. The plan is rendered at high resolution. Each enclosed patch of a legend colour,
     bounded by the thin black plot lines, is one plot.
  2. The plot number is read with OCR from a sharper render of each plot
     (the PDF stores numbers as outlines, not text).
  3. Approximate area, frontage/depth and road facing come from the geometry.
     A side "faces a road" when the area just outside it is road (solid black).

Writes  tools/out/plots-raw.json    every plot, with OCR candidates and confidence
        tools/out/plots-review.png  the plan with each plot outlined and numbered, for checking
Then:   python tools/finalize_plots.py   -> site/assets/data/plots.json

Needs: pip install pymupdf shapely pillow numpy opencv-python-headless rapidocr_onnxruntime
"""
import json
import math
import re
import sys
from pathlib import Path

import cv2
import numpy as np
import pymupdf
from PIL import Image, ImageDraw
from shapely.geometry import Polygon

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(__file__).parent / "out"

COLORS = {  # legend colours (RGB 0-255)
    "signature": (241, 180, 117),
    "premium": (156, 211, 179),
    "elite": (144, 207, 230),
    "classic": (237, 186, 203),
    "commercial": (224, 215, 188),
    "owners": (223, 223, 85),
}
SEG_ZOOM = 5    # 360 dpi for finding plots
OCR_ZOOM = 9    # 648 dpi for reading numbers
MIN_AREA_PT2 = 150


def render(page, zoom, clip=None):
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip)
    return np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)[:, :, :3]


def find_plots(page):
    W, H = page.rect.width, page.rect.height
    clip = pymupdf.Rect(150, 250, 1570, 2290)  # the layout area of the sheet
    img = render(page, SEG_ZOOM, clip)
    z = SEG_ZOOM
    img16 = img.astype(np.int16)
    dark = (img16.sum(axis=2) < 140).astype(np.uint8)
    plots = []
    for cat, rgb in COLORS.items():
        mask = np.ones(img.shape[:2], np.int16) * 0
        for ch in range(3):
            mask += np.abs(img16[:, :, ch] - rgb[ch])
        mask = (mask < 45).astype(np.uint8)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
        n, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=4)
        for k in range(1, n):
            if stats[k, cv2.CC_STAT_AREA] < MIN_AREA_PT2 * z * z * 0.6:
                continue
            x, y, w, h = stats[k, :4]
            comp = (labels[y:y + h, x:x + w] == k).astype(np.uint8)
            contours, _ = cv2.findContours(comp, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            c = max(contours, key=cv2.contourArea)
            c = cv2.approxPolyDP(c, 0.9 * z, True)
            pts = [(clip.x0 + (x + p[0][0]) / z, clip.y0 + (y + p[0][1]) / z) for p in c]
            if len(pts) < 3:
                continue
            g = Polygon(pts).buffer(0)
            if g.is_empty:
                continue
            if g.geom_type != "Polygon":
                g = max(g.geoms, key=lambda q: q.area)
            if g.area < MIN_AREA_PT2:
                continue
            if g.bounds[1] > H * 0.73 and g.bounds[2] < W * 0.4:
                continue  # legend swatches
            g = g.buffer(0.35, join_style=2)  # grow back by half a line width so neighbours meet
            plots.append({"cat": cat, "geom": g})
    return plots, dark, clip


def is_road(dark, clip, x, y):
    z = SEG_ZOOM
    px, py = int((x - clip.x0) * z), int((y - clip.y0) * z)
    if not (0 <= py < dark.shape[0] and 0 <= px < dark.shape[1]):
        return False
    r = 2
    return dark[max(0, py - r):py + r + 1, max(0, px - r):px + r + 1].mean() > 0.6


def facing(g, dark, clip):
    """Directions (North/East/South/West) where a side of the plot meets a road. North is up on the plan."""
    mrr = g.minimum_rotated_rectangle
    pts = list(mrr.exterior.coords)[:4]
    c = g.centroid
    out = []
    for i in range(4):
        a, b = pts[i], pts[(i + 1) % 4]
        if math.dist(a, b) < 6:
            continue
        mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
        nx, ny = mx - c.x, my - c.y
        ln = math.hypot(nx, ny) or 1
        nx, ny = nx / ln, ny / ln
        hits = 0
        for t in (0.2, 0.35, 0.5, 0.65, 0.8):
            sx, sy = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
            if is_road(dark, clip, sx + nx * 6, sy + ny * 6) and is_road(dark, clip, sx + nx * 10, sy + ny * 10):
                hits += 1
        if hits >= 3:
            ang = (math.degrees(math.atan2(nx, -ny)) + 360) % 360  # 0 = north, 90 = east
            d = ["North", "East", "South", "West"][int(((ang + 45) % 360) // 90)]
            if d not in out:
                out.append(d)
    return out


def read_number(page, g, ocr):
    """OCR the plot number: the digits-only token nearest the plot's centre."""
    x0, y0, x1, y1 = g.bounds
    clip = pymupdf.Rect(x0 - 1, y0 - 1, x1 + 1, y1 + 1)
    z = OCR_ZOOM
    img = Image.fromarray(render(page, z, clip).copy())
    mask = Image.new("L", img.size, 0)
    inner = g.buffer(-1.0)
    ring = (inner if not inner.is_empty and inner.geom_type == "Polygon" else g).exterior.coords
    ImageDraw.Draw(mask).polygon([((x - clip.x0) * z, (y - clip.y0) * z) for x, y in ring], fill=255)
    img = Image.composite(img, Image.new("RGB", img.size, "white"), mask)

    mrr = g.minimum_rotated_rectangle
    pts = list(mrr.exterior.coords)
    base = math.degrees(math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]))
    cx, cy = (g.centroid.x - clip.x0) * z, (g.centroid.y - clip.y0) * z
    found = []
    for k in range(4):
        ang = base + 90 * k
        rot = img.rotate(ang, resample=Image.BICUBIC, expand=True, fillcolor="white")
        res, _ = ocr(np.asarray(rot), use_cls=False)
        if not res:
            continue
        w0, h0 = img.size
        w1, h1 = rot.size
        a = math.radians(ang)
        dx, dy = cx - w0 / 2, cy - h0 / 2
        rcx = w1 / 2 + dx * math.cos(a) + dy * math.sin(a)
        rcy = h1 / 2 - dx * math.sin(a) + dy * math.cos(a)
        diag = math.hypot(w1, h1)
        for box, text, conf in res:
            t = text.strip().replace(" ", "")
            if not re.fullmatch(r"\d{1,3}", t):
                continue
            bw, bh = math.dist(box[0], box[1]), math.dist(box[1], box[2])
            if bw < bh * 0.6:
                continue
            bx = sum(b[0] for b in box) / 4
            by = sum(b[1] for b in box) / 4
            dist = math.hypot(bx - rcx, by - rcy) / diag
            found.append((float(conf) - dist * 1.6, t, float(conf)))
    found.sort(reverse=True)
    if not found:
        return {"no": None, "conf": 0.0, "candidates": []}
    return {"no": int(found[0][1]), "conf": round(found[0][2], 3),
            "candidates": [[f[1], round(f[0], 2)] for f in found[:4]]}


def review(page, results, name):
    z = 3
    img = Image.fromarray(render(page, z).copy())
    d = ImageDraw.Draw(img)
    for r in results:
        ok = r.get("no") and r.get("conf", 0) > 0.85
        d.polygon([(x * z, y * z) for x, y in r["poly"]], outline=(0, 150, 0) if ok else (230, 0, 0), width=3)
        x, y = r["centroid"]
        label = str(r.get("no")) + " " + "".join(f[0] for f in r["facing"])
        d.rectangle((x * z - 14, y * z + 10, x * z + 40, y * z + 26), fill=(255, 255, 255))
        d.text((x * z - 12, y * z + 11), label, fill=(200, 0, 200))
    img.save(OUT / name)


def main(pdf_path, use_ocr=True):
    OUT.mkdir(exist_ok=True)
    page = pymupdf.open(pdf_path)[0]
    plots, dark, clip = find_plots(page)
    print("plots found:", len(plots), {c: sum(p["cat"] == c for p in plots) for c in COLORS}, flush=True)

    ocr = None
    if use_ocr:
        from rapidocr_onnxruntime import RapidOCR
        ocr = RapidOCR()
    results = []
    for i, p in enumerate(plots):
        g = p["geom"]
        mrr = g.minimum_rotated_rectangle
        pts = list(mrr.exterior.coords)[:4]
        sides = sorted([math.dist(pts[0], pts[1]), math.dist(pts[1], pts[2])])
        r = {
            "id": i,
            "cat": p["cat"],
            "no": None,
            "conf": 0.0,
            "area_pt2": round(g.area, 1),
            "sides_pt": [round(s, 2) for s in sides],
            "facing": facing(g, dark, clip),
            "centroid": [round(g.centroid.x, 1), round(g.centroid.y, 1)],
            "poly": [[round(x, 1), round(y, 1)] for x, y in list(g.exterior.coords)[:-1]],
        }
        if ocr:
            r.update(read_number(page, g, ocr))
            if i % 50 == 0:
                print(f"  {i}/{len(plots)} read {r['no']} {r['candidates'][:2]}", flush=True)
        results.append(r)

    (OUT / "plots-raw.json").write_text(json.dumps(results))
    review(page, results, "plots-review.png")
    if ocr:
        nos = [r["no"] for r in results if r["no"]]
        print("numbers read:", len(nos), "unique:", len(set(nos)), "low confidence:",
              sum(1 for r in results if r["conf"] < 0.85))


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    main(args[0] if args else str(ROOT / "Nellai Emirates Master Plan A1.pdf"), use_ocr="--no-ocr" not in sys.argv)
