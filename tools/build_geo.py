"""Georeference the master plan PDF onto satellite imagery.

Inputs
  - Nellai Emirates Master Plan A1.pdf          (the authoritative layout)
  - tools/geo/control-points.json               (ground control points: PDF point <-> satellite pixel)
  - tools/geo/sat-z18.jpg                       (Esri World Imagery mosaic the control points were read from;
                                                 re-download with --download)
  - site/assets/data/layout-3d.json             (layout footprint, used to clip the overlay image)

Outputs
  - site/assets/data/geo.json                   (transform PDF point -> Web Mercator, residuals, bounds)
  - site/assets/img/plan-overlay.webp           (plan clipped to the layout, transparent outside, full resolution)
  - site/assets/img/plan-overlay-sm.webp        (same, lighter for first load / mobile)
  - tools/geo/check-*.jpg                       (outline of the fitted plan drawn on the imagery, for review)

The fit is a similarity transform (uniform scale + rotation + shift), so the plan is never stretched or skewed.
Web Mercator is conformal, so over a site of a few hundred metres a similarity in Mercator space is exact
to well under a centimetre.

Usage: python tools/build_geo.py [--download]
"""
import io
import json
import math
import sys
import urllib.request
from pathlib import Path

import numpy as np
import pymupdf
from PIL import Image, ImageDraw
from shapely import affinity
from shapely.geometry import Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
GEO = ROOT / "tools" / "geo"
PDF = ROOT / "Nellai Emirates Master Plan A1.pdf"
SITE = ROOT / "site"
CP = json.loads((GEO / "control-points.json").read_text(encoding="utf-8"))
Z = CP["imagery"]["zoom"]
TX0, TY0, N = CP["imagery"]["tileX0"], CP["imagery"]["tileY0"], CP["imagery"]["tiles"]
WORLD = 256 * 2 ** Z


def download():
    im = Image.new("RGB", (N * 256, N * 256))
    for i in range(N):
        for j in range(N):
            url = f"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{Z}/{TY0 + j}/{TX0 + i}"
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            im.paste(Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=30).read())).convert("RGB"), (i * 256, j * 256))
    im.save(GEO / f"sat-z{Z}.jpg", quality=92)


def px_to_lnglat(x, y):
    """Pixel in the mosaic -> (lng, lat)."""
    X, Y = TX0 * 256 + x, TY0 * 256 + y
    lng = X / WORLD * 360 - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * Y / WORLD))))
    return lng, lat


def main():
    if "--download" in sys.argv or not (GEO / f"sat-z{Z}.jpg").exists():
        download()

    pts = CP["points"]
    P = np.array([p["pdf"][0] + 1j * p["pdf"][1] for p in pts])
    Q = np.array([p["image"][0] + 1j * p["image"][1] for p in pts])
    A = np.stack([P, np.ones_like(P)], 1)
    (a, b), *_ = np.linalg.lstsq(A, Q, rcond=None)
    lat0 = px_to_lnglat(*CP["imagery"]["centre"])[1]
    m_per_px = 156543.03392 * math.cos(math.radians(lat0)) / 2 ** Z
    resid = np.abs(A @ np.array([a, b]) - Q) * m_per_px
    scale = abs(a) * m_per_px
    rot = math.degrees(math.atan2(a.imag, a.real))
    print(f"scale {scale:.4f} m per PDF point ({scale / 0.3048:.4f} ft), rotation {rot:+.2f} deg")
    for p, r in zip(pts, resid):
        print(f"  {p['name']:28s} {r:5.2f} m")
    rms = float(np.sqrt(np.mean(resid ** 2)))
    print(f"  RMS {rms:.2f} m")

    # Layout footprint (plots, roads, parks) in PDF points, used to clip the overlay picture.
    lay = json.loads((SITE / "assets/data/layout-3d.json").read_text(encoding="utf-8"))
    polys = [Polygon(s["o"], s.get("h", [])).buffer(0) for v in lay["shapes"].values() for s in v]
    foot = unary_union([g.buffer(1.5) for g in polys if g.area > 1]).buffer(-1.5)
    mask_geom = foot.buffer(3)
    x0, y0, x1, y1 = [round(v) for v in mask_geom.bounds]

    # Transform expressed in normalised Web Mercator units (0..1), which both Google Maps and Leaflet can use:
    # world = (a * pdf + b) / WORLD, with world.x east and world.y south.
    A_w = a / WORLD
    B_w = (b + TX0 * 256 + 1j * TY0 * 256) / WORLD

    def to_lnglat(x, y):
        w = A_w * complex(x, y) + B_w
        lng = w.real * 360 - 180
        lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * w.imag))))
        return [round(lng, 7), round(lat, 7)]

    corners = [to_lnglat(x, y) for x, y in [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]]
    lngs, lats = [c[0] for c in corners], [c[1] for c in corners]
    centroid = foot.centroid
    out = {
        "source": PDF.name,
        "method": "Similarity transform (uniform scale, rotation, shift) fitted by least squares to ground control points "
                  "read from the layout's compound wall in Esri World Imagery.",
        "imagery": CP["imagery"]["source"],
        "pin": CP["pin"],
        "transform": {"a": [A_w.real, A_w.imag], "b": [B_w.real, B_w.imag],
                      "note": "world = a*pdf + b as complex numbers; world in Web Mercator units 0..1 (x east, y south)"},
        "metresPerPdfPoint": round(scale, 5),
        "rotationDeg": round(rot, 3),
        "rmsMetres": round(rms, 2),
        "controlPoints": [{"name": p["name"], "pdf": p["pdf"], "lngLat": list(px_to_lnglat(*p["image"])), "residualM": round(float(r), 2)}
                          for p, r in zip(pts, resid)],
        "overlay": {"pdfBox": [x0, y0, x1, y1], "image": "assets/img/plan-overlay.webp", "imageSm": "assets/img/plan-overlay-sm.webp"},
        "centre": to_lnglat(centroid.x, centroid.y),
        "bounds": [[min(lngs), min(lats)], [max(lngs), max(lats)]],
        "outline": [to_lnglat(x, y) for x, y in (foot.convex_hull.exterior.coords if foot.geom_type != "Polygon" else foot.exterior.coords)],
    }
    (SITE / "assets/data/geo.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    print("wrote geo.json, overlay box", out["overlay"]["pdfBox"], "centre", out["centre"])

    # Overlay pictures: the PDF itself, clipped to the layout footprint (so the legend, title and margins go).
    page = pymupdf.open(PDF)[0]
    for name, k in (("plan-overlay.webp", 2.6), ("plan-overlay-sm.webp", 1.1)):
        pix = page.get_pixmap(matrix=pymupdf.Matrix(k, k), clip=pymupdf.Rect(x0, y0, x1, y1))
        img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples).convert("RGBA")
        m = Image.new("L", img.size, 0)
        dr = ImageDraw.Draw(m)
        geoms = mask_geom.geoms if hasattr(mask_geom, "geoms") else [mask_geom]
        for g in geoms:
            dr.polygon([((x - x0) * k, (y - y0) * k) for x, y in g.exterior.coords], fill=255)
            for h in g.interiors:
                dr.polygon([((x - x0) * k, (y - y0) * k) for x, y in h.coords], fill=0)
        img.putalpha(m)
        dest = SITE / "assets/img" / name
        img.save(dest, quality=88, method=6)
        print(f"wrote {name}: {img.size[0]}x{img.size[1]}, {dest.stat().st_size // 1024} KB")

    # Review images: fitted outline + plot lines over the imagery.
    sat = Image.open(GEO / f"sat-z{Z}.jpg").convert("RGB")
    dr = ImageDraw.Draw(sat)
    M = [a.real, -a.imag, a.imag, a.real, b.real, b.imag]
    plots = json.loads((SITE / "assets/data/plots.json").read_text(encoding="utf-8"))["plots"]
    for p in plots:
        g = affinity.affine_transform(Polygon(p["poly"]), M)
        dr.line(list(g.exterior.coords), fill=(0, 255, 255), width=1)
    for g in (foot.geoms if hasattr(foot, "geoms") else [foot]):
        dr.line(list(affinity.affine_transform(g, M).exterior.coords), fill=(255, 0, 255), width=2)
    for p in pts:
        x, y = p["image"]
        dr.ellipse((x - 5, y - 5, x + 5, y + 5), outline=(255, 255, 0), width=2)
    sat.save(GEO / "check-full.jpg", quality=88)
    print("wrote tools/geo/check-full.jpg")


if __name__ == "__main__":
    main()
