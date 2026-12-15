import math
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

    def door(self, a, c, height):
        return face(self.wall(a, c, 0, height), 0.85, 0.9)

    def box(self, u0, u1, v0, v1, z0, z1):
        top = self.pts((u0, v0, z1), (u1, v0, z1), (u1, v1, z1), (u0, v1, z1))
        hull = self.pts((u0, v1, z0), (u0, v0, z0), (u1, v0, z0), (u1, v0, z1), (u1, v1, z1), (u0, v1, z1))
        return cube(top, self.wall((u0, v1), (u0, v0), z0, z1), self.wall((u0, v0), (u1, v0), z0, z1)), hull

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
    body = occlude((podium, "10,36.5 24,29.5 38,36.5 38,39 24,46 10,39"), (frustum, "11.5,36.5 24,42.75 36.5,36.5 28,14 24,12 20,14"), (deck, "19,14.5 24,17 29,14.5 29,10.5 24,8 19,10.5"))
    body += lines('stroke-width="1.6"', xy(*band(21)), "19.8,12.9 24,15 28.2,12.9")
    body += lines('stroke-width="1.1"', "24,8 24,2", "21.8,4.5 26.2,4.5", "28,10 28,6.5")
    body += lines('stroke-width="0.9" opacity="0.75"', *(xy(*band(y)[:2]) for y in (26.5, 31.5)), "22,15 22,41.75", "15,38.25 15,40.75", "18,39.75 18,42.25")
    body += lines('stroke-width="0.8" opacity="0.6"', *(xy(*band(y)[1:]) for y in (26.5, 31.5)), "26,15 26,41.75", "30,40.5 34,38.5")
    body += dot(24, 1.6, 1)
    body += lines('stroke-width="0.6" opacity="0.5"', "5,8 5,30", "5,14 8,14", "5,22 7,22", "40,6 44,6", "41,9 44,9")
    return svg(body)


def depot():
    b = I(24, 36.5, 0.225)
    seg = b.pts
    slab, back, stack = b.box(-52, 52, -30, 30, 0, 44), b.box(8, 44, -4, 12, 44, 58), b.box(8, 44, -24, -8, 44, 72)
    block, plant = b.box(-46, -12, 0, 26, 44, 114), b.box(-38, -18, 6, 22, 114, 126)
    body = occlude(slab, back, stack, block, plant)
    body += b.door((-46, -30), (-26, -30), 26)
    body += poly(b.wall((-42, 0), (-16, 0), 90, 100), 'fill="#000" fill-opacity="0.85" stroke="none"')
    body += lines('stroke-width="0.9" opacity="0.75"', *(seg((-52, v, 8), (-52, v, 36)) for v in (-20, -10, 0, 10, 20)), seg((-46, 13, 52), (-46, 13, 106)))
    body += lines('stroke-width="0.8" opacity="0.6"', *(seg((a, -30, 0), (a, -30, 26), (c, -30, 26), (c, -30, 0)) for a, c in ((-16, 6), (14, 36))), seg((-12, -30, 13), (2, -30, 13)), seg((18, -30, 13), (32, -30, 13)), seg((8, -24, 58), (44, -24, 58)), seg((26, -24, 46), (26, -24, 70)))
    body += lines('stroke-width="0.6" opacity="0.5"', "3,12 8,12", "3,15 6,15", "3,18 8,18", seg((-58, -36, 0), (52, -36, 0)))
    return svg(body)


def academy():
    b = I(24, 37.5, 0.19)
    tiers = [(6 - h, 6 + h, -h, h, z0, z1) for h, z0, z1 in ((22, 30, 100), (16, 100, 122), (10, 122, 134))]
    seg = b.pts
    body = occlude(b.box(-26, 34, -30, 30, 0, 30), *(b.box(*t) for t in tiers), b.box(-32, -26, -18, 18, 22, 25))
    body += b.door((-26, 14), (-26, -14), 19)
    body += lines('stroke-width="0.9" opacity="0.75"', *(seg((u0, v1, z), (u0, v0, z)) for u0, _, v0, v1, z0, z1 in tiers[:2] for z in range(z0 + 14, z1 - 9, 14)))
    body += lines('stroke-width="0.8" opacity="0.6"', *(seg((u, v0, z0 + 4), (u, v0, z1 - 4)) for u0, u1, v0, _, z0, z1 in tiers[:2] for u in range(u0 + 9, u1 - 4, 9)), seg((-22, -30, 16), (30, -30, 16)))
    x, y = b.p(6, 0, 134)
    gy, r = y - 2.3 - 2.8, 2.8
    body += lines('stroke-width="1.1"', xy((x, y), (x, gy + r)))
    body += dot(x, gy, r, 'fill="#000" fill-opacity="0.45" stroke-width="1.1"')
    body += f'  <ellipse cx="{n(x)}" cy="{n(gy)}" rx="1.2" ry="{r}" stroke-width="0.7" />\n'
    body += lines('stroke-width="0.7"', xy((x - r, gy), (x + r, gy)))
    body += lines('stroke-width="0.6" opacity="0.5"', "41,6 45,6", "42,9 45,9", "3,40 8,40", "3,43 6,43")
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
    ring = lambda r, z, cu=0, cv=0: [(cu + r * math.cos(a), cv + r * math.sin(a), z) for a in (math.radians(22.5 + 45 * i) for i in range(8))]

    def prism(r, z0, z1, cu=0, cv=0):
        lo, hi = ring(r, z0, cu, cv), ring(r, z1, cu, cv)
        sides = "".join(face(seg(lo[i], lo[i + 1], hi[i + 1], hi[i]), o) for i, o in ((3, 0.45), (4, 0.3), (5, 0.2)))
        return face(seg(*hi), 0.75) + sides, seg(*hi[6:], *hi[:4], *lo[3:7])

    roof, beam = 26, 66
    body = occlude(prism(8, 0, 30, 38, -10), prism(6, 30, 34, 38, -10), b.box(-24, 24, -24, 24, 0, roof), prism(15, roof, 29))
    body += face(seg(*ring(11, 29)), 0.9, 1)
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


def callbox():
    b = I(24, 42.5, 0.74)
    seg = b.pts
    body = occlude(b.box(-6, 6, -6, 6, 0, 34), b.box(-8, 8, -8, 8, 34, 38), b.box(-3, 3, -3, 3, 38, 45), b.box(-4, 4, -4, 4, 45, 47))
    body += b.door((-6, 4), (-6, -4), 23)
    body += poly(b.wall((-4, -6), (4, -6), 11, 22), 'fill="#000" fill-opacity="0.85" stroke="none"')
    body += lines('stroke-width="0.9" opacity="0.75"', seg((-6, 5, 29.5), (-6, -5, 29.5)))
    body += lines('stroke-width="0.8" opacity="0.6"', seg((-5, -6, 29.5), (5, -6, 29.5)))
    body += lines('stroke-width="0.6" opacity="0.5"', "3,8 8,8", "3,11 6,11", "40,40 45,40")
    return svg(body)


def bridewell():
    b = I(24, 36, 0.25)
    seg = b.pts
    pad = [(30 + 11 * math.cos(a), 16 + 11 * math.sin(a), 64) for a in (math.radians(22.5 + 45 * i) for i in range(8))]
    body = occlude(b.box(-50, 50, -14, 36, 0, 44), b.box(-26, 26, -38, -14, 0, 28), b.box(16, 44, 2, 30, 44, 64))
    body += face(seg(*pad), 0.85, 0.8)
    body += lines('stroke-width="0.7"', seg((24, 16, 64), (36, 16, 64)), seg((30, 10, 64), (30, 22, 64)))
    body += "".join(face(b.wall((u, -38), (u - 5, -38), 0, 20), 0.85, 0) for u in range(18, -18, -7))
    body += lines('stroke-width="0.9"', seg((18, -38, 23.5), (-18, -38, 23.5)))
    body += lines('stroke-width="1.5" stroke-dasharray="0.5 1" opacity="0.8"', *(seg(a, c) for z in (15.5, 32.5) for a, c in (((-50, -11, z), (-50, 33, z)), ((-47, -14, z), (-28, -14, z)), ((28, -14, z), (47, -14, z)))), seg((-26, -14, 32.5), (26, -14, 32.5)))
    body += lines('stroke-width="0.8" opacity="0.6"', seg((-26, -38, 12), (-26, -14, 12)), seg((16, 2, 55), (16, 30, 55)))
    body += lines('stroke-width="0.6" opacity="0.5"', "3,6 8,6", "3,9 6,9", "40,42 45,42")
    return svg(body)


def collator():
    b = I(24, 36.4, 0.42)
    seg = b.pts
    levels = ((10, -2), (22, 2), (34, -2), (46, 2))
    stack = [b.box(-14, 14, -14, 14, 0, 10)] + [box for z, o in levels for box in (b.box(o - 16, o + 16, -16, 16, z, z + 3), b.box(-11, 11, -11, 11, z + 3, z + 12))][:-1]
    body = occlude(*stack, b.box(-8, 8, -3, 3, 49, 52))
    body += b.door((4, -14), (-4, -14), 8)
    body += face(b.wall((7, 0), (-7, 0), 51, 69), 0.15, 1.1)
    body += lines('stroke-width="0.9"', seg((5, 0, 65), (0, 0, 65)))
    body += lines('stroke-width="0.6" opacity="0.8"', *(seg((5, 0, z), (-5 + 4 * (z < 57), 0, z)) for z in (55, 58, 61)))
    body += lines('stroke-width="1.3" stroke-dasharray="0.6 0.9" opacity="0.7"', *(seg((-9, -11, z + 7.5), (9, -11, z + 7.5)) for z, _ in levels[:3]))
    body += lines('stroke-width="0.6" opacity="0.5"', "3,8 8,8", "3,11 6,11", "40,40 45,40")
    return svg(body)


for name, build in (("watchtower", watchtower), ("command", command), ("logistics", depot), ("academy", academy), ("gatehouse", gatehouse), ("wellhouse", wellhouse), ("callbox", callbox), ("bridewell", bridewell), ("collator", collator)):
    open(OUT / f"{name}.svg", "w", encoding="utf-8", newline="\n").write(build())
