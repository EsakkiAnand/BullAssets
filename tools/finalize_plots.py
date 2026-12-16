"""
Turn the OCR output of build_plots.py into the website's plot data.

    python tools/finalize_plots.py

Reads   tools/out/plots-raw.json
        tools/plot-corrections.json   (optional manual fixes, see below)
Writes  site/assets/data/plots.json
        tools/out/plots-final-review.png and a report of anything still uncertain

plot-corrections.json lets you fix what OCR got wrong, by the plot's "id" in plots-raw.json:
    { "set": { "123": 240 },  "drop": [17],  "scale_refs": { "240": [40, 80] } }
"""
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import pymupdf
from PIL import Image, ImageDraw
from shapely.geometry import Polygon

TOOLS = Path(__file__).parent
ROOT = TOOLS.parent
OUT = TOOLS / "out"
PAGE = [1683.78, 2383.94]

# Plots whose size is printed on the plan, used to convert plan points to feet.
DEFAULT_SCALE_REFS = {
    "240": [40, 80], "239": [40, 80], "301": [40, 80], "302": [40, 80],
    "55": [30, 50], "56": [30, 50], "57": [30, 50], "58": [30, 50], "59": [30, 50],
    "76": [30, 55], "77": [30, 55], "78": [30, 55], "79": [30, 55], "80": [30, 55],
    "170": [30, 55], "171": [30, 55], "172": [30, 55], "173": [30, 55],
}


def main():
    raw = json.loads((OUT / "plots-raw.json").read_text())
    corr_path = TOOLS / "plot-corrections.json"
    corr = json.loads(corr_path.read_text()) if corr_path.exists() else {}
    drop = set(corr.get("drop", []))
    raw = [r for r in raw if r["id"] not in drop]
    geoms = {r["id"]: Polygon(r["poly"]) for r in raw}

    # Neighbours: plots that share a boundary.
    nbr = defaultdict(set)
    items = list(raw)
    for i, a in enumerate(items):
        ga = geoms[a["id"]].buffer(1.2)
        for b in items[i + 1:]:
            if ga.intersects(geoms[b["id"]]):
                nbr[a["id"]].add(b["id"])
                nbr[b["id"]].add(a["id"])

    # Choose each plot's number from the OCR candidates.
    # Some plots carry two consecutive numbers on the plan (e.g. "529 / 530"): keep both.
    no, alt = {}, {}
    for r in raw:
        cs = [(int(t), sc) for t, sc in r.get("candidates", []) if t.isdigit() and int(t) > 0]
        good = [(n, sc) for n, sc in cs if sc >= 0.85]
        nums = {n for n, _ in good}
        # Longest run of consecutive numbers read inside the plot (e.g. 619, 620, 621).
        runs = []
        for n in sorted(nums):
            if n >= 10 and n - 1 not in nums:
                run = [n]
                while run[-1] + 1 in nums:
                    run.append(run[-1] + 1)
                if len(run) > 1:
                    runs.append(run)
        if runs:
            run = max(runs, key=lambda r_: (len(r_), r_[0]))
            no[r["id"]] = run[0]
            alt[r["id"]] = run[1:]
            continue
        if not cs:
            continue
        best_n, best_s = cs[0]
        for n, sc in cs:
            if len(str(n)) > len(str(best_n)) and sc >= best_s - 0.08:
                best_n, best_s = n, sc
        if best_s >= 0.6:
            no[r["id"]] = best_n
    for k, v in corr.get("set", {}).items():
        if isinstance(v, list):
            no[int(k)] = int(v[0])
            alt[int(k)] = [int(x) for x in v[1:]]
        else:
            no[int(k)] = int(v)
            alt.pop(int(k), None)

    # Duplicates: keep the most confident reading, let the others be re-inferred.
    def resolve_duplicates():
        by_no = defaultdict(list)
        for i, n in no.items():
            by_no[n].append(i)
            for x in alt.get(i, []):
                by_no[x].append(i)
        fixed = set(int(k) for k in corr.get("set", {}))
        for n, ids in by_no.items():
            if len(ids) > 1:
                ids.sort(key=lambda i: (i in fixed, conf_of(i)), reverse=True)
                for i in ids[1:]:
                    no.pop(i, None)
                    alt.pop(i, None)

    conf = {r["id"]: r.get("conf", 0) for r in raw}
    cands = {r["id"]: [int(c[0]) for c in r.get("candidates", [])] for r in raw}

    def conf_of(i):
        return conf.get(i, 0)

    resolve_duplicates()

    # Fill gaps from neighbours in the same row: between n-1 and n+1 sits n.
    for _ in range(6):
        used = set(no.values()) | {x for v in alt.values() for x in v}
        changed = False
        for r in raw:
            i = r["id"]
            if i in no:
                continue
            ns = sorted([no[j] for j in nbr[i] if j in no] + [x for j in nbr[i] for x in alt.get(j, [])])
            guess = None
            for a in ns:
                for b in ns:
                    if b - a == 2 and (a + 1) not in used:
                        guess = a + 1
            if guess is None:
                for c in cands[i]:
                    if c not in used and any(abs(c - n) == 1 for n in ns):
                        guess = c
                        break
            if guess is None and len(ns) == 1:
                for c in (ns[0] + 1, ns[0] - 1):
                    if c > 0 and c not in used and c in cands[i]:
                        guess = c
            if guess is not None:
                no[i] = guess
                used.add(guess)
                changed = True
        if not changed:
            break

    # Scale: plan points to feet, from plots with printed sizes.
    refs = dict(DEFAULT_SCALE_REFS)
    refs.update(corr.get("scale_refs", {}))
    id_by_no = {n: i for i, n in no.items()}
    ks = []
    for n, (w, d) in refs.items():
        i = id_by_no.get(int(n))
        if i is None:
            continue
        r = next(x for x in raw if x["id"] == i)
        s0, s1 = r["sides_pt"]
        ks += [w / s0, d / s1]
    ks.sort()
    k = ks[len(ks) // 2] if ks else 0.85
    spread = (ks[-1] - ks[0]) / k if ks else 0
    print(f"scale: {k:.4f} ft per point from {len(ks)} measurements (spread {spread:.1%})")

    plots = []
    for r in raw:
        if r["id"] not in no:
            continue
        s0, s1 = r["sides_pt"]
        plots.append({
            "no": no[r["id"]],
            **({"also": alt[r["id"]]} if alt.get(r["id"]) else {}),
            "type": r["cat"],
            "w": round(s0 * k),
            "d": round(s1 * k),
            "area": int(round(r["area_pt2"] * k * k / 10.0) * 10),
            "facing": r["facing"],
            "c": r["centroid"],
            "poly": r["poly"],
            "_id": r["id"],
        })
    plots.sort(key=lambda p: p["no"])

    # Blocks: groups of plots that touch each other.
    parent = {p["_id"]: p["_id"] for p in plots}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    ids = set(parent)
    for a in ids:
        for b in nbr[a]:
            if b in ids:
                parent[find(a)] = find(b)
    groups = defaultdict(list)
    for p in plots:
        groups[find(p["_id"])].append(p)
    blocks = []
    for g in sorted(groups.values(), key=lambda ps: min(q["no"] for q in ps)):
        g.sort(key=lambda q: q["no"])
        lo = g[0]["no"]
        hi = max(max([q["no"]] + q.get("also", [])) for q in g)
        blocks.append({"label": f"Plots {lo}–{hi}" if hi != lo else f"Plot {lo}", "nos": [q["no"] for q in g]})
    for n, b in enumerate(blocks, 1):
        b["id"] = f"b{n}"
    block_of = {n: b["id"] for b in blocks for n in b["nos"]}
    for p in plots:
        p["block"] = block_of[p["no"]]

    # Areas the plan marks "Owners Use": no plot number, not for sale, but part of the layout.
    reserved = []
    for r in sorted((r for r in raw if r["id"] not in no and r["cat"] == "owners"), key=lambda r: (r["centroid"][1], r["centroid"][0])):
        s0, s1 = r["sides_pt"]
        reserved.append({
            "id": f"owners-{len(reserved) + 1}",
            "type": "owners",
            "label": "Owners' use",
            "w": round(s0 * k), "d": round(s1 * k),
            "area": int(round(r["area_pt2"] * k * k / 10.0) * 10),
            "facing": r["facing"], "c": r["centroid"], "poly": r["poly"],
        })
    left = [r["id"] for r in raw if r["id"] not in no and r["cat"] != "owners"]
    if left:
        print("WARNING: outlines with no plot number that are not Owners' use:", left)

    out = {
        "source": "Nellai Emirates Master Plan A1.pdf",
        "note": "Generated by tools/build_plots.py and tools/finalize_plots.py. Sizes are approximate, read from the plan.",
        "page": PAGE,
        "ftPerPt": round(k, 4),
        "plots": [{key: v for key, v in p.items() if not key.startswith("_")} for p in plots],
        "blocks": blocks,
        "reserved": reserved,
    }
    dest = ROOT / "site" / "assets" / "data" / "plots.json"
    dest.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")

    # Report
    nums = [p["no"] for p in plots] + [x for p in plots for x in p.get("also", [])]
    print("plots carrying more than one number on the plan:", sum(1 for p in plots if p.get("also")))
    dup = [n for n, c in Counter(nums).items() if c > 1]
    if dup:
        print("numbers used twice:", dup)
    top = max(nums)
    top = max(n for n in nums if n < 700)
    missing = [n for n in range(1, top + 1) if n not in set(nums)]
    print("readings above 700 (likely misreads):", [n for n in nums if n >= 700])
    unnamed = [r["id"] for r in raw if r["id"] not in no]
    print(f"wrote {dest.name}: {len(plots)} plots, {len(blocks)} blocks, numbers 1-{top}")
    print(f"plots without a number ({len(unnamed)}): ids {unnamed[:40]}")
    print(f"numbers not found ({len(missing)}): {missing[:80]}")
    print("by type:", Counter(p["type"] for p in plots))
    review(raw, no, alt, unnamed)


def review(raw, no, alt, unnamed):
    page = pymupdf.open(ROOT / "Nellai Emirates Master Plan A1.pdf")[0]
    z = 3
    pix = page.get_pixmap(matrix=pymupdf.Matrix(z, z))
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    d = ImageDraw.Draw(img)
    for r in raw:
        ok = r["id"] in no
        d.polygon([(x * z, y * z) for x, y in r["poly"]], outline=(0, 150, 0) if ok else (230, 0, 0), width=3)
        x, y = r["centroid"]
        label = "/".join(str(x) for x in [no.get(r["id"], "?")] + alt.get(r["id"], [])) + f" #{r['id']}"
        d.rectangle((x * z - 16, y * z + 12, x * z + 46, y * z + 28), fill=(255, 255, 255))
        d.text((x * z - 14, y * z + 13), label, fill=(200, 0, 200) if ok else (230, 0, 0))
    img.save(OUT / "plots-final-review.png")


if __name__ == "__main__":
    main()
