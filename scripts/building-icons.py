import math
import re
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "assets/icons"


def n(value):
    text = f"{value:.2f}".rstrip("0").rstrip(".")
    return text if text != "-0" else "0"


def xy(*pairs):
    return " ".join(f"{n(x)},{n(y)}" for x, y in pairs)


class I:
    def __init__(self, x, y, k):
        self.x, self.y, self.k = x, y, k

    def p(self, u, v, z=0):
        k = self.k
        return (self.x + (u - v) * k, self.y - (u + v) / 2 * k - z * k)

    def pts(self, *points):
        return xy(*(self.p(*q) for q in points))

    def wall(self, a, c, z0, z1):
        return self.pts((*a, z0), (*c, z0), (*c, z1), (*a, z1))

    def door(self, a, c, height, z=0):
        return face(self.wall(a, c, z, z + height), 0.85, 0.9)

    def box(self, u0, u1, v0, v1, z0, z1):
        top = self.pts((u0, v0, z1), (u1, v0, z1), (u1, v1, z1), (u0, v1, z1))
        hull = self.pts((u0, v1, z0), (u0, v0, z0), (u1, v0, z0), (u1, v0, z1), (u1, v1, z1), (u0, v1, z1))
        return cube(top, self.wall((u0, v1), (u0, v0), z0, z1), self.wall((u0, v0), (u1, v0), z0, z1)), hull

    def ring(self, r, z, cu=0, cv=0):
        return [(cu + r * math.cos(a), cv + r * math.sin(a), z) for a in (math.radians(22.5 + 45 * i) for i in range(8))]

    def prism(self, r, z0, z1, cu=0, cv=0):
        lo, hi = self.ring(r, z0, cu, cv), self.ring(r, z1, cu, cv)
        sides = "".join(face(self.pts(lo[i], lo[i + 1], hi[i + 1], hi[i]), o) for i, o in ((3, 0.45), (4, 0.3), (5, 0.2)))
        return face(self.pts(*hi), 0.75) + sides, self.pts(*hi[6:], *hi[:4], *lo[3:7])

    def dome(self, r, z, height, levels=4):
        rings = [self.ring(r * math.cos(a), z + height * math.sin(a)) for a in (math.pi / 2 * k / levels for k in range(levels))]
        shell = lambda i: self.pts(*(q[i] for q in rings), (0, 0, z + height), *(q[(i + 1) % 8] for q in rings[::-1]))
        hull = self.pts(*rings[0][2:8], rings[1][7], rings[2][7], rings[3][0], rings[3][1], rings[2][2], rings[1][2])
        return poly(hull, 'stroke-width="1.3"') + "".join(face(shell(i), o, 0.9) for i, o in ((2, 0.55), (3, 0.45), (4, 0.3), (5, 0.2), (6, 0.15))), hull

    def slab(self, half, d, z0, z1, front=0.45):
        f = lambda x, z, e=d: (x - e, -x - e, z)
        lo, hi, back = (f(-half, z0), f(half, z0)), (f(half, z1), f(-half, z1)), (f(half, z1, -d), f(-half, z1, -d))
        return face(self.pts(*lo, *hi), front) + face(self.pts(*hi[::-1], *back), 0.75), self.pts(*lo, hi[0], *back, hi[1])


def poly(points, attrs):
    return f'  <polygon points="{points}" {attrs} />\n'


def face(points, opacity, width=1.1):
    return poly(points, f'fill="#000" fill-opacity="{opacity}" stroke-width="{width}"')


def cube(top, left, right):
    return (face(top, 0.75) if top else "") + face(left, 0.45) + face(right, 0.2, 1.3)


def dot(x, y, r, attrs='fill="#000" stroke="none"'):
    return f'  <circle cx="{n(x)}" cy="{n(y)}" r="{n(r)}" {attrs} />\n'


def occlude(*layers):
    defs, body = "", ""
    for index, (markup, _) in enumerate(layers):
        if front := "".join(f'<polygon points="{hull}" />' for _, hull in layers[index + 1:]):
            defs += f'    <mask id="front-{index}"><rect width="48" height="48" fill="#fff" /><g fill="#000" stroke="none">{front}</g></mask>\n'
            markup = f'  <g mask="url(#front-{index})">\n' + markup.replace("  <", "    <") + "  </g>\n"
        body += markup
    return f"  <defs>\n{defs}  </defs>\n" + body


def element(points):
    pairs = points.split()
    if len(pairs) != 2:
        return f'    <polyline points="{points}" />\n'
    (x1, y1), (x2, y2) = (pair.split(",") for pair in pairs)
    return f'    <line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" />\n'


def lines(attrs, *segments):
    return f"  <g {attrs}>\n" + "".join(element(s) for s in segments) + "  </g>\n"


def svg(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none" stroke="#000" stroke-linejoin="round" stroke-linecap="round">\n{body}</svg>\n'


def watchtower():
    body = ""
    for w, front, h, ledge in ((9, 43.5, 4.5, "15,34.5 17,33.5 17,35 24,38.5 31,35 31,33.5 33,34.5 24,39"), (7, 38.5, 4, "17,31 19,30 19,30.5 24,33 29,30.5 29,30 31,31 24,34.5")):
        side = front - w / 2
        body += cube(ledge, xy((24 - w, side), (24, front), (24, front - h), (24 - w, side - h)), xy((24, front), (24 + w, side), (24 + w, side - h), (24, front - h)))
    body += cube("", "19,30.5 24,33 24,13.5 19,11", "24,33 29,30.5 29,11 24,13.5")
    body += cube("18,9 24,6 30,9 24,12", "18,9 24,12 24,13.5 18,10.5", "24,12 30,9 30,10.5 24,13.5")
    body += '  <path d="M20.5 13 H27.5 L30 15.5 L27.5 18 H20.5 L18 15.5 Z M21 15.5 A3 1.7 0 0 0 27 15.5 A3 1.7 0 0 0 21 15.5 Z" fill="#000" fill-opacity="0.85" fill-rule="evenodd" stroke-width="1.1" />\n'
    body += dot(24, 15.5, 1.1)
    body += lines('stroke-width="1.1"', "24,6 24,1.5", "22,3.5 26,3.5")
    body += lines('stroke-width="0.9" opacity="0.75"', "20.6,14.3 20.6,30.3", "22.2,15.1 22.2,31.1", "20.5,33.8 20.5,36.2", "18,36.6 18,40", "21,38.1 21,41.4")
    body += lines('stroke-width="0.8" opacity="0.6"', "25.8,18.6 25.8,31.1", "27.4,17.8 27.4,30.3", "19,22 24,24.5 29,22", "27.5,33.8 27.5,36.2", "30,36.6 30,40", "27,38.1 27,41.4")
    body += face("26.6,42.2 28.8,41.1 28.8,38.6 26.6,39.7", 0.85, 0.8)
    body += lines('stroke-width="0.6" opacity="0.5" stroke-dasharray="1.4 1.2"', "19,25.7 10,44", "29,25.7 38,44")
    body += lines('stroke-width="0.6" opacity="0.5"', "12,15.5 16,15.5", "32,15.5 36,15.5", "6,44 10,46 14,46", "42,44 38,46 34,46")
    return svg(body)


def command():
    f = lambda y: 4 + 8.5 * (y - 14) / 22.5
    band = lambda y: ((24 - f(y), y), (24, y + f(y) / 2), (24 + f(y), y))
    podium = cube("10,36.5 24,29.5 38,36.5 24,43.5", "10,36.5 24,43.5 24,46 10,39", "24,43.5 38,36.5 38,39 24,46")
    frustum = cube("", "11.5,36.5 24,42.75 24,16 20,14", "24,42.75 36.5,36.5 28,14 24,16")
    deck = cube("19,10.5 24,8 29,10.5 24,13", "19,10.5 24,13 24,17 19,14.5", "24,13 29,10.5 29,14.5 24,17")
    porch = face("19.4,41.9 28.6,41.9 28.6,38.6 24,40.9 19.4,38.6", 0.75) + face("19.4,41.9 28.6,41.9 28.6,46.9 19.4,46.9", 0.3)
    body = occlude((podium, "10,36.5 24,29.5 38,36.5 38,39 24,46 10,39"), (frustum, "11.5,36.5 24,42.75 36.5,36.5 28,14 24,12 20,14"), (porch, "19.4,46.9 28.6,46.9 28.6,38.6 24,40.9 19.4,38.6"), (deck, "19,14.5 24,17 29,14.5 29,10.5 24,8 19,10.5"))
    body += lines('stroke-width="1.6"', xy(*band(21)), "19.8,12.9 24,15 28.2,12.9")
    body += lines('stroke-width="1.1"', "24,8 24,2", "21.8,4.5 26.2,4.5", "28,10 28,6.5")
    body += lines('stroke-width="0.9" opacity="0.75"', *(xy(*band(y)[:2]) for y in (26.5, 31.5)), "22,15 22,39.4", "15,38.25 15,40.75", "18,39.75 18,42.25")
    body += lines('stroke-width="0.8" opacity="0.6"', *(xy(*band(y)[1:]) for y in (26.5, 31.5)), "26,15 26,39.4", "32,40.2 32,42.2", "35,38.7 35,40.7")
    body += face("21.6,43.7 26.4,43.7 26.4,46.9 21.6,46.9", 0.85, 0.9)
    body += dot(24, 1.6, 1)
    body += lines('stroke-width="0.6" opacity="0.5"', "5,8 5,30", "5,14 8,14", "5,22 7,22", "40,6 44,6", "41,9 44,9")
    return svg(body)


def depot():
    b = I(24, 36, 0.205)
    seg = b.pts
    legs = lambda v: [b.box(u, u + 5, v, v + 5, 0, 92) for u in (61, 9)] + [b.box(6, 69, v - 1, v + 6, 92, 100)]
    hall, stack = b.box(-62, 2, -32, 36, 0, 46), b.box(18, 56, -20, -4, 0, 30)
    body = occlude(*legs(30), stack, hall, b.box(-52, -8, -20, 24, 46, 58), b.box(18, 56, -9, 7, 54, 70), b.box(33, 41, -40, 38, 100, 108), *legs(-36), b.box(-22, 0, -40, -32, 0, 31))
    body += b.door((-19, -40), (-3, -40), 21)
    body += lines('stroke-width="0.9" opacity="0.75"', *(seg((-62, v, 8), (-62, v, 38)) for v in (-20, -6, 8, 22)))
    body += lines('stroke-width="0.8" opacity="0.6"', *(seg((a, -32, 0), (a, -32, 28), (c, -32, 28), (c, -32, 0)) for a, c in ((-59, -43), (-40, -24))))
    body += lines('stroke-width="0.6" opacity="0.5"', "3,8 8,8", "3,11 6,11", "3,14 8,14")
    return svg(body)


def academy():
    b = I(24, 34.5, 0.23)
    tiers = [(-h, h, -h, h, z0, z1) for h, z0, z1 in ((46, 0, 24), (36, 24, 46), (26, 46, 74), (15, 74, 84))]
    seg = b.pts
    body = occlude(*(b.box(*t) for t in tiers), b.box(-62, -46, -13, 13, 0, 12), b.box(-54, -46, -13, 13, 12, 24), b.box(-46, -36, -13, 13, 24, 44))
    body += b.door((-46, 8), (-46, -8), 14, 24)
    body += lines('stroke-width="1.2" stroke-dasharray="0.6 1.1" opacity="0.75"', *(seg((u0 + 5, v0, z1 - 10), (u1 - 5, v0, z1 - 10)) for u0, u1, v0, _, _, z1 in tiers[:3]))
    x, y = b.p(0, 0, 84)
    r = 4.4
    gy = y - r - 1.2
    body += lines('stroke-width="1.3"', xy((x, y), (x, gy + r)))
    body += dot(x, gy, r, 'fill="#000" fill-opacity="0.45" stroke-width="1.1"')
    body += f'  <ellipse cx="{n(x)}" cy="{n(gy)}" rx="1.9" ry="{r}" stroke-width="0.7" />\n'
    body += lines('stroke-width="0.7"', xy((x - r, gy), (x + r, gy)))
    body += lines('stroke-width="0.6" opacity="0.5"', "41,6 45,6", "42,9 45,9", "3,43 8,43", "3,46 6,46")
    return svg(body)


def gatehouse():
    b = I(24, 31, 0.2)
    a, t, T, H, W = 45, 9, 11, 74, 50
    front = lambda x, *z: (x - t, -x - t, *z)
    towers = ((-a, a), (a, -a))
    body = lines('stroke-width="0.6" stroke-dasharray="1.4 1.2" opacity="0.5"', b.pts((-62, 62, 0), (-62, -62, 0), (62, -62, 0)))
    body += occlude(b.slab(a, t, 0, W), b.slab(24, t + 2, W, W + 6), b.slab(14, t + 4, W + 6, W + 12), *(b.box(u - T - e, u + T + e, v - T - e, v + T + e, z0, z1) for u, v in towers for e, z0, z1 in ((0, 0, H), (2, H, H + 5))))
    body += b.door(front(-13), front(13), 28)
    hx, hy = b.p(*front(0, 39))
    cell = lambda cx, cy, r=1.5: xy(*((cx + r * math.sin(math.radians(60 * i)), cy - r * math.cos(math.radians(60 * i))) for i in range(6)))
    body += "".join(poly(cell(cx, cy), 'stroke-width="0.6"') for cx, cy in ((hx, hy - 1.1), (hx - 1.3, hy + 1.1), (hx + 1.3, hy + 1.1)))
    masts = []
    for u, v in towers:
        x, y = b.p(u, v, H + 5)
        masts += [xy((x, y), (x, y - 5)), xy((x - 1.6, y - 3), (x + 1.6, y - 3))]
        body += dot(x, y - 5.6, 0.8)
    body += lines('stroke-width="1.1"', *masts)
    body += lines('stroke-width="0.6" opacity="0.5"', "3,5 8,5", "3,8 6,8")
    return svg(body)


def wellhouse():
    b = I(24, 35.5, 0.34)
    seg = b.pts

    roof, beam = 26, 66
    body = occlude(b.prism(8, 0, 30, 38, -10), b.prism(6, 30, 34, 38, -10), b.box(-24, 24, -24, 24, 0, roof), b.prism(15, roof, 29))
    body += face(seg(*b.ring(11, 29)), 0.9, 1)
    body += b.door((-24, 5), (-24, -5), 16)
    body += lines('stroke-width="0.8" opacity="0.6"', *(seg((-16, -24, z), (-4, -24, z)) for z in (10, 14, 18)))
    body += lines('stroke-width="1.1"', seg((0, 0, beam), (0, 0, 29)))
    body += "".join(b.box(u - 4, u + 4, v - 4, v + 4, roof, beam)[0] for u, v in ((-17, 17), (17, -17)))
    body += b.slab(23, 4, beam, beam + 7, 0.3)[0]
    body += b.box(-7, 7, -7, 7, beam + 7, beam + 19)[0]
    x, y = b.p(0, 0, beam + 19)
    body += lines('stroke-width="1.1"', xy((x, y), (x, 1.8)), xy((x - 2, 3.6), (x + 2, 3.6)))
    body += dot(x, 1.4, 1)
    body += lines('stroke-width="0.6" opacity="0.5"', "3,8 8,8", "3,11 6,11")
    return svg(body)


def warren():
    b = I(24, 33.5, 0.38)
    seg = b.pts
    base = b.box(-29, 27, -27, 27, -6, 0)
    body = occlude(base, b.box(0, 24, -21, 21, 0, 21), b.box(-2, 26, -23, 23, 21, 26), b.box(5, 20, -14, 14, 26, 33), b.box(-7, 2, -16, 16, 0, 34))
    body += b.door((-7, 10), (-7, -10), 23)
    body += lines('stroke-width="1.1"', seg((-7, 7, 28.5), (-7, -7, 28.5)))
    body += face(seg((-7, 10, 0), (-26, 10, 0), (-26, -10, 0), (-7, -10, 0)), 0.15, 1)
    body += lines('stroke-width="1" opacity="0.8"', *(seg((u, 10, 0), (u, -10, 0)) for u in (-21, -16, -11)))
    body += "".join(poly(b.wall((u, -21), (u + 4, -21), z, z + 6), 'fill="#000" fill-opacity="0.85" stroke="none"') for u in (6, 12, 18) for z in (3, 12))
    body += lines('stroke-width="0.6" opacity="0.5"', "3,8 8,8", "3,11 6,11", "40,8 45,8")
    return svg(body)


def commission():
    b = I(24, 36.5, 0.45)
    seg = b.pts
    columns = [b.box(-14, -10, v - 2, v + 2, 5, 34) for v in (17.5, 10.5, -10.5, -17.5)]
    body = occlude(b.box(-19.5, -14.5, -10, 10, 0, 2.5), b.box(-14.5, 18, -20, 20, 0, 5), b.box(-9, 18, -20, 20, 5, 34), *columns, b.box(-14.5, 18, -20, 20, 34, 40), b.box(-3, 14, -10, 10, 40, 48))
    body += b.door((-9, 4), (-9, -4), 20, 5)
    body += lines('stroke-width="0.9" opacity="0.7"', *(seg((u, -20, 11), (u, -20, 28)) for u in (-3, 2, 7, 12)))
    body += lines('stroke-width="1.3"', seg((5, 0, 48), (5, 0, 69)), seg((5, 15, 65), (5, -15, 65)))
    body += lines('stroke-width="1"', *(seg((5, v, 65), (5, v + 5, 55), (5, v - 5, 55), (5, v, 65)) for v in (15, -15)))
    body += lines('stroke-width="0.6" opacity="0.5"', "3,8 8,8", "3,11 6,11", "40,42 45,42")
    return svg(body)


def bridewell():
    b = I(23, 33, 0.21)
    seg = b.pts
    body = occlude(b.prism(74, 0, 30), b.prism(58, 30, 60), b.dome(42, 60, 42), b.box(-17, 17, -87, -68, -8, 0), b.box(-15, 15, -79, -60, 0, 26))
    along = lambda i, t, z, r=74: tuple(p + (q - p) * t for p, q in zip(b.ring(r, z)[i], b.ring(r, z)[i + 1]))
    bars = [(i, t) for i, ts in ((3, (0.2, 0.4, 0.6, 0.8)), (4, (0.12, 0.31, 0.5, 0.69, 0.88))) for t in ts]
    body += lines('stroke-width="1.3"', *(seg(along(i, t, 7), along(i, t, 22)) for i, t in bars))
    body += lines('stroke-width="1.1"', *(seg(along(i, t, 37, 58), along(i, t, 52, 58)) for i in (3, 4, 5) for t in (0.2, 0.4, 0.6, 0.8)))
    body += b.door((9, -79), (-9, -79), 17)
    body += lines('stroke-width="1.1"', seg((0, 0, 102), (0, 0, 115)))
    body += lines('stroke-width="0.6" opacity="0.5"', "3,6 8,6", "3,9 6,9", "40,46 45,46")
    return svg(body)


def collator():
    b = I(24, 37.4, 0.4)
    seg = b.pts
    levels = ((16, -2), (28, 2), (40, -2), (52, 2))
    stack = [b.box(-14, 14, -14, 14, 0, 16)] + [box for z, o in levels for box in (b.box(o - 16, o + 16, -16, 16, z, z + 3), b.box(-11, 11, -11, 11, z + 3, z + 12))][:-1]
    body = occlude(*stack, b.box(-8, 8, -3, 3, 55, 58))
    body += b.door((6, -14), (-6, -14), 12)
    body += face(b.wall((7, 0), (-7, 0), 57, 75), 0.15, 1.1)
    body += lines('stroke-width="0.9"', seg((5, 0, 71), (0, 0, 71)))
    body += lines('stroke-width="0.6" opacity="0.8"', *(seg((5, 0, z), (-5 + 4 * (z < 63), 0, z)) for z in (61, 64, 67)))
    body += lines('stroke-width="1.3" stroke-dasharray="0.6 0.9" opacity="0.7"', *(seg((-9, -11, z + 7.5), (9, -11, z + 7.5)) for z, _ in levels[:3]))
    body += lines('stroke-width="0.6" opacity="0.5"', "3,8 8,8", "3,11 6,11", "40,40 45,40")
    return svg(body)


def drawing(text):
    return "".join(re.sub(r'<metadata>.*?</metadata>|\sxmlns:c2pa="[^"]*"', "", text, flags=re.S).split())


for name, build in (("watchtower", watchtower), ("command", command), ("logistics", depot), ("academy", academy), ("gatehouse", gatehouse), ("wellhouse", wellhouse), ("warren", warren), ("commission", commission), ("bridewell", bridewell), ("collator", collator)):
    path, art = OUT / f"{name}.svg", build()
    if not path.exists() or drawing(path.read_text(encoding="utf-8")) != drawing(art):
        path.write_text(art, encoding="utf-8", newline="\n")
