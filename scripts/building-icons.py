import math
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "assets/icons"


def n(value):
    text = f"{value:.2f}".rstrip("0").rstrip(".")
    return text if text != "-0" else "0"


class I:
    def __init__(self, x, y, k):
        self.x, self.y, self.k = x, y, k

    def p(self, u, v, z=0):
        k = self.k
        return (self.x + (u - v) * k, self.y - (u + v) / 2 * k - z * k)

    def pts(self, *points):
        return " ".join(f"{n(x)},{n(y)}" for x, y in (self.p(*q) for q in points))

    def box(self, u0, u1, v0, v1, z0, z1):
        return {
            "left": self.pts((u0, v1, z0), (u0, v0, z0), (u0, v0, z1), (u0, v1, z1)),
            "right": self.pts((u0, v0, z0), (u1, v0, z0), (u1, v0, z1), (u0, v0, z1)),
            "top": self.pts((u0, v0, z1), (u1, v0, z1), (u1, v1, z1), (u0, v1, z1)),
            "hull": self.pts((u0, v1, z0), (u0, v0, z0), (u1, v0, z0), (u1, v0, z1), (u1, v1, z1), (u0, v1, z1)),
        }

    def slab(self, half, d, z0, z1, front=0.45):
        f = lambda x, z, e=d: (x - e, -x - e, z)
        face = self.pts(f(-half, z0), f(half, z0), f(half, z1), f(-half, z1))
        top = self.pts(f(-half, z1), f(half, z1), f(half, z1, -d), f(-half, z1, -d))
        hull = self.pts(f(-half, z0), f(half, z0), f(half, z1), f(half, z1, -d), f(-half, z1, -d), f(-half, z1))
        return poly(face, f'fill="#000" fill-opacity="{front}" stroke-width="1.1"') + poly(top, 'fill="#000" fill-opacity="0.75" stroke-width="1.1"'), hull


def solid(b, top=0.75, left=0.45, right=0.2):
    return (f'  <polygon points="{b["top"]}" fill="#000" fill-opacity="{top}" stroke-width="1.1" />\n'
            f'  <polygon points="{b["left"]}" fill="#000" fill-opacity="{left}" stroke-width="1.1" />\n'
            f'  <polygon points="{b["right"]}" fill="#000" fill-opacity="{right}" stroke-width="1.3" />\n')


def poly(points, attrs):
    return f'  <polygon points="{points}" {attrs} />\n'


def occlude(*layers):
    defs, body = "", ""
    for index, (markup, _) in enumerate(layers):
        front = "".join(f'<polygon points="{hull}" />' for _, hull in layers[index + 1:])
        if not front:
            body += markup
            continue
        defs += f'    <mask id="front-{index}"><rect width="48" height="48" fill="#fff" /><g fill="#000" stroke="none">{front}</g></mask>\n'
        body += f'  <g mask="url(#front-{index})">\n' + markup.replace("  <", "    <") + "  </g>\n"
    return f"  <defs>\n{defs}  </defs>\n" + body


def element(points):
    pairs = points.split()
    if len(pairs) != 2:
        return f'    <polyline points="{points}" />\n'
    (x1, y1), (x2, y2) = (pair.split(",") for pair in pairs)
    return f'    <line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" />\n'


def lines(attrs, *segments):
    body = "".join(element(s) for s in segments)
    return f"  <g {attrs}>\n{body}  </g>\n"


def svg(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none" stroke="#000" stroke-linejoin="round" stroke-linecap="round">\n{body}</svg>\n'


def xy(x, y):
    return f"{n(x)},{n(y)}"


def watchtower():
    body = ""
    for w, front, h, ledge in ((9, 43.5, 4.5, "15,34.5 17,33.5 17,35 24,38.5 31,35 31,33.5 33,34.5 24,39"), (7, 38.5, 4, "17,31 19,30 19,30.5 24,33 29,30.5 29,30 31,31 24,34.5")):
        side = front - w / 2
        body += poly(ledge, 'fill="#000" fill-opacity="0.75" stroke-width="1.1"')
        body += poly(f"{xy(24 - w, side)} {xy(24, front)} {xy(24, front - h)} {xy(24 - w, side - h)}", 'fill="#000" fill-opacity="0.45" stroke-width="1.1"')
        body += poly(f"{xy(24, front)} {xy(24 + w, side)} {xy(24 + w, side - h)} {xy(24, front - h)}", 'fill="#000" fill-opacity="0.2" stroke-width="1.3"')
    body += poly("19,30.5 24,33 24,13.5 19,11", 'fill="#000" fill-opacity="0.45" stroke-width="1.1"')
    body += poly("24,33 29,30.5 29,11 24,13.5", 'fill="#000" fill-opacity="0.2" stroke-width="1.3"')
    body += poly("18,9 24,6 30,9 24,12", 'fill="#000" fill-opacity="0.75" stroke-width="1.1"')
    body += poly("18,9 24,12 24,13.5 18,10.5", 'fill="#000" fill-opacity="0.45" stroke-width="1.1"')
    body += poly("24,12 30,9 30,10.5 24,13.5", 'fill="#000" fill-opacity="0.2" stroke-width="1.3"')
    body += '  <path d="M20.5 13 H27.5 L30 15.5 L27.5 18 H20.5 L18 15.5 Z M21 15.5 A3 1.7 0 0 0 27 15.5 A3 1.7 0 0 0 21 15.5 Z" fill="#000" fill-opacity="0.85" fill-rule="evenodd" stroke-width="1.1" />\n'
    body += '  <circle cx="24" cy="15.5" r="1.1" fill="#000" stroke="none" />\n'
    body += lines('stroke-width="1.1"', "24,6 24,1.5", "22,3.5 26,3.5")
    body += lines('stroke-width="0.9" opacity="0.75"', "20.6,14.3 20.6,30.3", "22.2,15.1 22.2,31.1", "20.5,33.8 20.5,36.2", "18,36.6 18,40", "21,38.1 21,41.4")
    body += lines('stroke-width="0.8" opacity="0.6"', "25.8,18.6 25.8,31.1", "27.4,17.8 27.4,30.3", "19,22 24,24.5 29,22", "27.5,33.8 27.5,36.2", "30,36.6 30,40", "27,38.1 27,41.4")
    body += poly("26.6,42.2 28.8,41.1 28.8,38.6 26.6,39.7", 'fill="#000" fill-opacity="0.85" stroke-width="0.8"')
    body += lines('stroke-width="0.6" opacity="0.5" stroke-dasharray="1.4 1.2"', "19,25.7 10,44", "29,25.7 38,44")
    body += lines('stroke-width="0.6" opacity="0.5"', "12,15.5 16,15.5", "32,15.5 36,15.5", "6,44 10,46 14,46", "42,44 38,46 34,46")
    return svg(body)


def command():
    f = lambda y: 4 + 8.5 * (y - 14) / 22.5
    band = lambda y, d=0: f"{xy(24 - f(y), y)} {xy(24, y + f(y) / 2)} {xy(24 + f(y), y)}"
    podium = poly("10,36.5 24,29.5 38,36.5 24,43.5", 'fill="#000" fill-opacity="0.75" stroke-width="1.1"')
    podium += poly("10,36.5 24,43.5 24,46 10,39", 'fill="#000" fill-opacity="0.45" stroke-width="1.1"')
    podium += poly("24,43.5 38,36.5 38,39 24,46", 'fill="#000" fill-opacity="0.2" stroke-width="1.3"')
    frustum = poly("11.5,36.5 24,42.75 24,16 20,14", 'fill="#000" fill-opacity="0.45" stroke-width="1.1"')
    frustum += poly("24,42.75 36.5,36.5 28,14 24,16", 'fill="#000" fill-opacity="0.2" stroke-width="1.3"')
    deck = poly("19,10.5 24,8 29,10.5 24,13", 'fill="#000" fill-opacity="0.75" stroke-width="1.1"')
    deck += poly("19,10.5 24,13 24,17 19,14.5", 'fill="#000" fill-opacity="0.45" stroke-width="1.1"')
    deck += poly("24,13 29,10.5 29,14.5 24,17", 'fill="#000" fill-opacity="0.2" stroke-width="1.3"')
    body = occlude((podium, "10,36.5 24,29.5 38,36.5 38,39 24,46 10,39"), (frustum, "11.5,36.5 24,42.75 36.5,36.5 28,14 24,12 20,14"), (deck, "19,14.5 24,17 29,14.5 29,10.5 24,8 19,10.5"))
    body += lines('stroke-width="1.6"', band(21), "19.8,12.9 24,15 28.2,12.9")
    body += lines('stroke-width="1.1"', "24,8 24,2", "21.8,4.5 26.2,4.5", "28,10 28,6.5")
    body += lines('stroke-width="0.9" opacity="0.75"', band(26.5)[: band(26.5).rfind(" ")], band(31.5)[: band(31.5).rfind(" ")], "22,15 22,41.75", "15,38.25 15,40.75", "18,39.75 18,42.25")
    body += lines('stroke-width="0.8" opacity="0.6"', band(26.5)[band(26.5).find(" ") + 1:], band(31.5)[band(31.5).find(" ") + 1:], "26,15 26,41.75", "30,40.5 34,38.5")
    body += '  <circle cx="24" cy="1.6" r="1" fill="#000" stroke="none" />\n'
    body += lines('stroke-width="0.6" opacity="0.5"', "5,8 5,30", "5,14 8,14", "5,22 7,22", "40,6 44,6", "41,9 44,9")
    return svg(body)


def depot():
    b = I(24, 36.5, 0.225)
    slab, block = b.box(-52, 52, -30, 30, 0, 44), b.box(-46, -12, 0, 26, 44, 114)
    back, stack = b.box(8, 44, -4, 12, 44, 58), b.box(8, 44, -24, -8, 44, 72)
    plant = b.box(-38, -18, 6, 22, 114, 126)
    seg = lambda *q: b.pts(*q)
    body = occlude(*((solid(box), box["hull"]) for box in (slab, back, stack, block, plant)))
    body += poly(seg((-46, -30, 0), (-26, -30, 0), (-26, -30, 26), (-46, -30, 26)), 'fill="#000" fill-opacity="0.85" stroke-width="0.9"')
    body += poly(seg((-42, 0, 90), (-16, 0, 90), (-16, 0, 100), (-42, 0, 100)), 'fill="#000" fill-opacity="0.85" stroke="none"')
    body += lines('stroke-width="0.9" opacity="0.75"', *(seg((-52, v, 8), (-52, v, 36)) for v in (-20, -10, 0, 10, 20)), seg((-46, 13, 52), (-46, 13, 106)))
    body += lines('stroke-width="0.8" opacity="0.6"', *(seg((a, -30, 0), (a, -30, 26), (c, -30, 26), (c, -30, 0)) for a, c in ((-16, 6), (14, 36))), seg((-12, -30, 13), (2, -30, 13)), seg((18, -30, 13), (32, -30, 13)), seg((8, -24, 58), (44, -24, 58)), seg((26, -24, 46), (26, -24, 70)))
    body += lines('stroke-width="0.6" opacity="0.5"', "3,12 8,12", "3,15 6,15", "3,18 8,18", seg((-58, -36, 0), (52, -36, 0)))
    return svg(body)


def academy():
    b = I(24, 37.5, 0.19)
    tiers = [(6 - h, 6 + h, -h, h, z0, z1) for h, z0, z1 in ((22, 30, 100), (16, 100, 122), (10, 122, 134))]
    podium, canopy = b.box(-26, 34, -30, 30, 0, 30), b.box(-32, -26, -18, 18, 22, 25)
    seg = lambda *q: b.pts(*q)
    body = occlude(*((solid(box), box["hull"]) for box in (podium, *(b.box(*t) for t in tiers), canopy)))
    body += poly(seg((-26, 14, 0), (-26, -14, 0), (-26, -14, 19), (-26, 14, 19)), 'fill="#000" fill-opacity="0.85" stroke-width="0.9"')
    body += lines('stroke-width="0.9" opacity="0.75"', *(seg((u0, v1, z), (u0, v0, z)) for u0, _, v0, v1, z0, z1 in tiers[:2] for z in range(z0 + 14, z1 - 9, 14)))
    body += lines('stroke-width="0.8" opacity="0.6"', *(seg((u, v0, z0 + 4), (u, v0, z1 - 4)) for u0, u1, v0, _, z0, z1 in tiers[:2] for u in range(u0 + 9, u1 - 4, 9)), seg((-22, -30, 16), (30, -30, 16)))
    x, y = b.p(6, 0, 134)
    gy, r = y - 2.3 - 2.8, 2.8
    body += lines('stroke-width="1.1"', f"{xy(x, y)} {xy(x, gy + r)}")
    body += f'  <circle cx="{n(x)}" cy="{n(gy)}" r="{r}" fill="#000" fill-opacity="0.45" stroke-width="1.1" />\n'
    body += f'  <ellipse cx="{n(x)}" cy="{n(gy)}" rx="1.2" ry="{r}" stroke-width="0.7" />\n'
    body += lines('stroke-width="0.7"', f"{xy(x - r, gy)} {xy(x + r, gy)}")
    body += lines('stroke-width="0.6" opacity="0.5"', "41,6 45,6", "42,9 45,9", "3,40 8,40", "3,43 6,43")
    return svg(body)


def gatehouse():
    b = I(24, 31, 0.2)
    seg = lambda *q: b.pts(*q)
    a, t, T, H, W = 45, 9, 11, 74, 50
    front = lambda x, z, d=t: (x - d, -x - d, z)
    towers = [(b.box(u - T, u + T, v - T, v + T, 0, H), b.box(u - T - 2, u + T + 2, v - T - 2, v + T + 2, H, H + 5), (u, v)) for u, v in ((-a, a), (a, -a))]
    body = lines('stroke-width="0.6" stroke-dasharray="1.4 1.2" opacity="0.5"', seg((-62, 62, 0), (-62, -62, 0), (62, -62, 0)))
    body += occlude(b.slab(a, t, 0, W), b.slab(24, t + 2, W, W + 6), b.slab(14, t + 4, W + 6, W + 12), *((solid(box), box["hull"]) for tower, cap, _ in towers for box in (tower, cap)))
    body += poly(seg(front(-13, 0), front(13, 0), front(13, 28), front(-13, 28)), 'fill="#000" fill-opacity="0.85" stroke-width="0.9"')
    hx, hy = b.p(*front(0, 39))
    cell = lambda cx, cy, r=1.5: " ".join(xy(cx + r * math.sin(math.radians(60 * i)), cy - r * math.cos(math.radians(60 * i))) for i in range(6))
    body += "".join(poly(cell(cx, cy), 'stroke-width="0.6"') for cx, cy in ((hx, hy - 1.1), (hx - 1.3, hy + 1.1), (hx + 1.3, hy + 1.1)))
    masts = []
    for _, _, (cu, cv) in towers:
        x, y = b.p(cu, cv, H + 5)
        masts += [f"{xy(x, y)} {xy(x, y - 5)}", f"{xy(x - 1.6, y - 3)} {xy(x + 1.6, y - 3)}"]
        body += f'  <circle cx="{n(x)}" cy="{n(y - 5.6)}" r="0.8" fill="#000" stroke="none" />\n'
    body += lines('stroke-width="1.1"', *masts)
    body += lines('stroke-width="0.6" opacity="0.5"', "3,5 8,5", "3,8 6,8")
    return svg(body)


def wellhouse():
    b = I(24, 35.5, 0.34)
    seg = lambda *q: b.pts(*q)
    ring = lambda r, z, cu=0, cv=0: [(cu + r * math.cos(a), cv + r * math.sin(a), z) for a in (math.radians(22.5 + 45 * i) for i in range(8))]

    def prism(r, z0, z1, cu=0, cv=0):
        lo, hi = ring(r, z0, cu, cv), ring(r, z1, cu, cv)
        faces = "".join(poly(seg(lo[i], lo[i + 1], hi[i + 1], hi[i]), f'fill="#000" fill-opacity="{o}" stroke-width="1.1"') for i, o in ((3, 0.45), (4, 0.3), (5, 0.2)))
        return poly(seg(*hi), 'fill="#000" fill-opacity="0.75" stroke-width="1.1"') + faces, seg(*hi[6:], *hi[:4], *lo[3:7])

    roof, beam = 26, 66
    walls, house = b.box(-24, 24, -24, 24, 0, roof), b.box(-7, 7, -7, 7, beam + 7, beam + 19)
    pylons = [b.box(u - 4, u + 4, v - 4, v + 4, roof, beam) for u, v in ((-17, 17), (17, -17))]
    body = occlude((solid(walls), walls["hull"]), prism(15, roof, 29))
    body += poly(seg(*ring(11, 29)), 'fill="#000" fill-opacity="0.9" stroke-width="1"')
    body += poly(seg((-24, 5, 0), (-24, -5, 0), (-24, -5, 16), (-24, 5, 16)), 'fill="#000" fill-opacity="0.85" stroke-width="0.9"')
    body += lines('stroke-width="0.8" opacity="0.6"', *(seg((-16, -24, z), (-4, -24, z)) for z in (10, 14, 18)))
    body += lines('stroke-width="1.1"', seg((0, 0, beam), (0, 0, 29)))
    body += "".join(solid(box) for box in pylons)
    body += b.slab(23, 4, beam, beam + 7, 0.3)[0]
    body += solid(house)
    x, y = b.p(0, 0, beam + 19)
    body += lines('stroke-width="1.1"', f"{xy(x, y)} {xy(x, 1.8)}", f"{xy(x - 2, 3.6)} {xy(x + 2, 3.6)}")
    body += f'  <circle cx="{n(x)}" cy="1.4" r="1" fill="#000" stroke="none" />\n'
    tank, cap = prism(8, 0, 30, 8, -36), prism(6, 30, 34, 8, -36)
    body += tank[0] + cap[0]
    body += lines('stroke-width="0.6" opacity="0.5"', "3,8 8,8", "3,11 6,11")
    return svg(body)


for name, build in (("watchtower", watchtower), ("command", command), ("logistics", depot), ("academy", academy), ("gatehouse", gatehouse), ("wellhouse", wellhouse)):
    open(OUT / f"{name}.svg", "w", encoding="utf-8", newline="\n").write(build())
