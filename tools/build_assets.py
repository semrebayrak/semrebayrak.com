"""Builds the binary assets of the scroll world (public/world/*).

    python3 tools/build_assets.py portrait <photo.jpg> <depth.npy> <mask.png>
    python3 tools/build_assets.py land <world-atlas land-50m.json>
    python3 tools/build_assets.py glyphs <Anybody[wdth,wght].ttf>

depth.npy is the raw output of Depth Anything V2 (small) at the photo's size;
mask.png is the person cut out of the white background.
Needs numpy, opencv-python, Pillow, fonttools, skia-pathops.
"""
import json, os, sys
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "world")


def portrait(photo, depth, mask):
    import cv2
    from PIL import Image
    im = cv2.imread(photo).astype(np.float32) / 255
    d = np.load(depth)
    m = (cv2.imread(mask, 0) > 127).astype(np.float32)
    h, w = m.shape
    lum = im @ np.array([0.114, 0.587, 0.299], np.float32)
    lo, hi = np.percentile(d[m > 0], [0.5, 99.8])
    d = np.clip((d - lo) / (hi - lo), 0, 1)
    # the chest leans as far forward as the nose in a frontal shot: ease it back
    y = np.linspace(0, 1, h)[:, None]
    d = d * (1 - 0.55 * np.clip((y - 0.62) / 0.38, 0, 1))
    # grow the depth outwards past the silhouette so bilinear reads do not fall off a cliff
    me = cv2.erode(m, np.ones((5, 5), np.uint8))
    num, den = cv2.GaussianBlur(d * me, (0, 0), 6), cv2.GaussianBlur(me, (0, 0), 6)
    d = np.where(me > 0, d, num / np.maximum(den, 1e-4))
    d = cv2.GaussianBlur(d, (0, 0), 1.2)
    # local contrast: brows, lashes and hair strands carry the likeness
    big = cv2.GaussianBlur(lum, (0, 0), 14)
    lum = np.clip(lum + 0.45 * (lum - big), 0, 1)
    rgb = np.dstack([lum, d, m])
    rgb = cv2.resize(rgb, (640, 640), interpolation=cv2.INTER_AREA)
    Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)).save(
        os.path.join(OUT, "portrait.webp"), lossless=True, method=6)


def land(topo):
    from PIL import Image, ImageDraw
    t = json.load(open(topo))
    sx, sy = t["transform"]["scale"]; tx, ty = t["transform"]["translate"]
    arcs = []
    for a in t["arcs"]:
        x = y = 0; pts = []
        for dx, dy in a:
            x += dx; y += dy
            pts.append((x * sx + tx, y * sy + ty))
        arcs.append(pts)
    def ring(ids):
        out = []
        for i in ids:
            p = arcs[i] if i >= 0 else arcs[~i][::-1]
            out += p if not out else p[1:]
        return out
    W, H, S = 1440, 720, 2
    im = Image.new("L", (W * S, H * S), 0); dr = ImageDraw.Draw(im)
    def fill(pts, v):
        # unwrap rings that cross the antimeridian, then draw all three copies
        out, off = [], 0
        for i, (lon, lat) in enumerate(pts):
            if i and lon - pts[i - 1][0] > 180: off -= 360
            if i and lon - pts[i - 1][0] < -180: off += 360
            out.append((lon + off, lat))
        if abs(out[-1][0] - out[0][0]) > 180:  # a ring around the pole: close it there
            out += [(out[-1][0], -90), (out[0][0], -90)]
        for k in (-360, 0, 360):
            dr.polygon([((x + k + 180) / 360 * W * S, (90 - y) / 180 * H * S) for x, y in out], fill=v)
    for g in t["objects"]["land"]["geometries"]:
        polys = g["arcs"] if g["type"] == "MultiPolygon" else [g["arcs"]]
        for poly in polys:
            fill(ring(poly[0]), 255)
            for hole in poly[1:]:
                fill(ring(hole), 0)
    im = im.resize((W, H), Image.BOX).point(lambda v: 255 if v > 110 else 0).convert("1")
    im.save(os.path.join(OUT, "land.png"), optimize=True)


def glyphs(ttf):
    from fontTools.ttLib import TTFont
    from fontTools.varLib import instancer
    from fontTools.pens.basePen import BasePen
    def face(wdth, wght, chars):
        f = instancer.instantiateVariableFont(TTFont(ttf), {"wdth": wdth, "wght": wght},
                                              overlap=instancer.OverlapMode.REMOVE)
        gs, cmap = f.getGlyphSet(), f.getBestCmap()
        class Pen(BasePen):
            def __init__(s): super().__init__(gs); s.o = []
            def _moveTo(s, p): s.o += ["m", *map(round, p)]
            def _lineTo(s, p): s.o += ["l", *map(round, p)]
            def _qCurveToOne(s, c, p): s.o += ["q", *map(round, p), *map(round, c)]
        g = {}
        for ch in chars:
            pen = Pen(); gs[cmap[ord(ch)]].draw(pen)
            g[ch] = {"ha": round(gs[cmap[ord(ch)]].width), "o": " ".join(map(str, pen.o))}
        os2 = f["OS/2"]
        return {"glyphs": g, "resolution": f["head"].unitsPerEm, "familyName": "Anybody",
                "ascender": os2.sCapHeight, "descender": 0, "underlineThickness": 0,
                "boundingBox": {"xMin": 0, "xMax": 0, "yMin": 0, "yMax": os2.sCapHeight}}
    # the first name is set wider, so both halves of the name come out equally long
    json.dump({"first": face(77.6, 900, "EMRE"), "last": face(50, 900, "BAYRAK"), "year": face(110, 900, "0123456789")},
              open(os.path.join(OUT, "glyphs.json"), "w"), separators=(",", ":"))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    globals()[sys.argv[1]](*sys.argv[2:])
