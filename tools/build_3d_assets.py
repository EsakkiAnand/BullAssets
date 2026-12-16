"""
Build the 3D layout data and plan textures from the master plan PDF.

    python tools/build_3d_assets.py "Nellai Emirates Master Plan A1.pdf"

Writes:
    site/assets/data/layout-3d.json     plot-type, road and park outlines (PDF points)
    site/assets/img/plan-texture.webp    plan image draped over the 3D model (4096 px)
    site/assets/img/plan-texture-sm.webp the same at 2048 px, for phones

Plot types are recognised by their fill colour on the plan (see CATS).
Shapes are processed in the order the PDF paints them, and each shape is cut out
of the shapes beneath it, so the 3D blocks never overlap.

Needs: pip install pymupdf shapely pillow
"""
import json
import math
import sys
from pathlib import Path

import pymupdf
from PIL import Image
from shapely.geometry import MultiPolygon, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"

CATS = {
    (0.945, 0.706, 0.459): "signature",
    (0.612, 0.827, 0.702): "premium",
    (0.565, 0.812, 0.902): "elite",
    (0.929, 0.729, 0.796): "classic",
    (0.878, 0.843, 0.737): "commercial",
    (0.875, 0.875, 0.333): "owners",
    (0.267, 0.710, 0.286): "park",
    (0.0, 0.0, 0.0): "road",
}


def subpaths(drawing):
    """Split a PDF drawing into closed point lists, flattening curves."""
    out, cur, last = [], [], None

    def add(pt):
        if cur and abs(cur[-1][0] - pt[0]) < 0.05 and abs(cur[-1][1] - pt[1]) < 0.05:
            return
        cur.append(pt)

    for it in drawing["items"]:
        kind = it[0]
        if kind == "re":
            r = it[1]
            out.append([(r.x0, r.y0), (r.x1, r.y0), (r.x1, r.y1), (r.x0, r.y1)])
            last = None
            continue
        if kind == "qu":
            q = it[1]
            out.append([(q.ul.x, q.ul.y), (q.ur.x, q.ur.y), (q.lr.x, q.lr.y), (q.ll.x, q.ll.y)])
            last = None
            continue
        start = it[1]
        if last is None or abs(last.x - start.x) > 0.05 or abs(last.y - start.y) > 0.05:
            if len(cur) > 2:
                out.append(cur)
            cur = []
            add((start.x, start.y))
        if kind == "l":
            add((it[2].x, it[2].y))
            last = it[2]
        elif kind == "c":
            p0, p1, p2, p3 = it[1], it[2], it[3], it[4]
            for i in range(1, 7):
                t = i / 6
                mt = 1 - t
                add((
                    mt ** 3 * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t ** 3 * p3.x,
                    mt ** 3 * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t ** 3 * p3.y,
                ))
            last = p3
    if len(cur) > 2:
        out.append(cur)
    return out


def to_geom(drawing):
    """Even-odd style: the largest ring is the outline, rings inside it are holes."""
    rings = [Polygon(s).buffer(0) for s in subpaths(drawing) if len(s) > 2]
    rings = [r for r in rings if r.area > 4]
    if not rings:
        return None
    rings.sort(key=lambda g: -g.area)
    geom = rings[0]
    for r in rings[1:]:
        geom = geom.difference(r) if geom.contains(r.representative_point()) else geom.union(r)
    return geom.buffer(0)


def polys(geom):
    if geom.is_empty:
        return []
    if isinstance(geom, Polygon):
        return [geom]
    if isinstance(geom, MultiPolygon):
        return list(geom.geoms)
    return [g for g in getattr(geom, "geoms", []) if isinstance(g, Polygon)]


def ring(coords):
    pts = [[round(x, 1), round(y, 1)] for x, y in coords]
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts.pop()
    return pts


def main(pdf_path):
    doc = pymupdf.open(pdf_path)
    page = doc[0]
    W, H = page.rect.width, page.rect.height

    painted = []  # [category, geometry] in paint order
    roads = []
    for dr in page.get_drawings():
        fill = dr.get("fill")
        if fill is None:
            continue
        cat = CATS.get(tuple(round(c, 3) for c in fill))
        if not cat:
            continue
        r = dr["rect"]
        if cat == "road":
            if r.width * r.height < 2000:  # text glyphs
                continue
            outline = max(subpaths(dr), key=lambda s: Polygon(s).buffer(0).area)
            roads.append(Polygon(outline).buffer(0))
            continue
        if cat != "park" and r.y0 > H * 0.73 and r.x1 < W * 0.4:  # legend swatches
            continue
        geom = to_geom(dr)
        if geom is None:
            continue
        # Whatever this shape covers is no longer visible beneath it.
        for item in painted:
            if item[1].intersects(geom):
                item[1] = item[1].difference(geom).buffer(0)
        painted.append([cat, geom])

    shapes = {"road": [{"o": ring(p.exterior.coords), "h": []} for g in roads for p in polys(g)]}
    for cat in sorted(set(c for c, _ in painted)):
        merged = unary_union([g for c, g in painted if c == cat]).buffer(0)
        merged = merged.simplify(0.15, preserve_topology=True)
        shapes[cat] = [
            {"o": ring(p.exterior.coords), "h": [ring(i.coords) for i in p.interiors if Polygon(i).area > 2]}
            for p in polys(merged) if p.area > 6
        ]

    xs = [pt[0] for v in shapes.values() for s in v for pt in s["o"]]
    ys = [pt[1] for v in shapes.values() for s in v for pt in s["o"]]
    bbox = [math.floor(min(xs)) - 4, math.floor(min(ys)) - 4, math.ceil(max(xs)) + 4, math.ceil(max(ys)) + 4]

    out = SITE / "assets" / "data" / "layout-3d.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"source": Path(pdf_path).name, "units": "pdf-pt", "bbox": bbox, "shapes": shapes},
                              separators=(",", ":")))
    print("wrote", out, {k: len(v) for k, v in shapes.items()}, "bbox", bbox)

    x0, y0, x1, y1 = bbox
    for name, size in (("plan-texture.webp", 4096), ("plan-texture-sm.webp", 2048)):
        zoom = size / max(x1 - x0, y1 - y0) * 1.01
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=pymupdf.Rect(x0, y0, x1, y1))
        img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
        scale = size / max(img.size)
        img = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
        img.save(SITE / "assets" / "img" / name, quality=84, method=6)
        print("wrote", name, img.size)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(ROOT / "Nellai Emirates Master Plan A1.pdf"))
