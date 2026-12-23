import math, re
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT_FILE = ROOT / "assets/brand/gatehouse.svg"
OX, OY = 450, 620
OUT, DIM, PAVE, RED, LEDGE = "#2a0407", "#2570d4", "#1d3a52", "#f75049", "#2f7f88"
CYAN, TEAL, STEEL, GLINT, BLUSH, DEEP, BULB, IRIS = "#8ff0f7", "#5fdbe6", "#7cc3cb", "#eafafb", "#f0d3d7", "#14525b", "#f6dfe0", "#27dfee"
NS = {"s": "http://www.w3.org/2000/svg"}
BADGES = [ET.parse(ROOT / f"assets/badges/{name}.svg").getroot() for name in ("gatehouse", "rank-badge")]


def find(key):
    return next(el for root in BADGES if (el := root.find(f".//*[@id='{key}']")) is not None)


def n(value):
    text = f"{value:.1f}"
    return text[:-2] if text.endswith(".0") else text


def at(u, v, z=0):
    return OX + u - v, OY - (u + v) / 2 - z


def trace(points, close=False):
    return "M" + "L".join(f"{n(x)} {n(y)}" for x, y in points) + ("Z" if close else "")


def route(*points, close=False):
    return trace((at(*q) for q in points), close)


def toward(a, c, d):
    return tuple(x + d * ((y > x) - (y < x)) for x, y in zip(a, c))


def remap(d, to):
    out, x, y = "", 0.0, 0.0
    for cmd, args in re.findall(r"([MLHVZ])([^MLHVZ]*)", d):
        values = [float(a) for a in args.split()]
        if cmd in "ML":
            for i in range(0, len(values), 2):
                x, y = values[i:i + 2]
                out += ("L" if i else cmd) + "{} {}".format(*map(n, to(x, y)))
        elif cmd in "HV":
            x, y = (values[-1], y) if cmd == "H" else (x, values[-1])
            out += cmd + n(to(x, y)[cmd == "V"])
        else:
            out += "Z"
    return out


class B:
    def __init__(self, cu, cv, s=0.96, mirror=False, tall=1):
        self.cu, self.cv, self.s, self.mirror, self.z = cu, cv, s, mirror, s * tall
        self.sx = -1 if mirror else 1

    def spot(self, u, v):
        u, v = (v, u) if self.mirror else (u, v)
        return u * self.s + self.cu, v * self.s + self.cv

    def p(self, u, v, z=0):
        return at(*self.spot(u, v), z * self.z)

    def poly(self, *points):
        return trace((self.p(*q) for q in points), True)

    def line(self, *points):
        return trace(self.p(*q) for q in points)

    def facing(self, west, south):
        return (south, west) if self.mirror else (west, south)

    def wall(self, a, c, z0, z1):
        return self.poly((*a, z0), (*c, z0), (*c, z1), (*a, z1))

    def box(self, u0, u1, v0, v1, z0, z1):
        left, right = self.facing(self.wall((u0, v1), (u0, v0), z0, z1), self.wall((u0, v0), (u1, v0), z0, z1))
        top = self.poly((u0, v0, z1), (u1, v0, z1), (u1, v1, z1), (u0, v1, z1))
        hull = self.poly((u0, v1, z0), (u0, v0, z0), (u1, v0, z0), (u1, v0, z1), (u1, v1, z1), (u0, v1, z1))
        return {"left": left, "right": right, "top": top, "hull": hull}

    def mast(self, u, v, z, height, bars):
        x, y = self.p(u, v, z)
        s, z = self.s, self.z
        d = f"M{n(x)} {n(y)}V{n(y - height * z)}" + "".join(f"M{n(x - w * s)} {n(y - h * z)}H{n(x + w * s)}" for h, w in bars)
        return d, (x, y - height * z - 3)


def g(attrs, *children):
    return f"<g {attrs}>" + "".join(children) + "</g>"


def path(d, attrs=""):
    return f'<path d="{d}" {attrs}/>'


def stroke(d, color, width, extra=""):
    return path(d, f'fill="none" stroke="{color}" stroke-width="{width}"{extra}')


def circle(x, y, r, attrs):
    return f'<circle cx="{n(x)}" cy="{n(y)}" r="{n(r)}" {attrs}/>'


def ellipse(x, y, rx, ry, attrs):
    return f'<ellipse cx="{n(x)}" cy="{n(y)}" rx="{n(rx)}" ry="{n(ry)}" {attrs}/>'


def sides(lit, shade):
    return path(lit, 'fill="url(#nodeLit)"') + path(shade, 'fill="url(#nodeShade)"')


def faces(*boxes, top=BLUSH):
    return "".join(sides(b["left"], b["right"]) + path(b["top"], f'fill="{top}"') for b in boxes)


def outline(d, edge=8):
    return stroke(d, OUT, edge)


def inked(*parts):
    return g(f'stroke="{OUT}" stroke-width="2.6"', *parts)


def solid(*boxes, edge=8, top=BLUSH):
    return outline("".join(b["hull"] for b in boxes), edge) + inked(faces(*boxes, top=top))


def scan(d):
    return path(d, f'fill="url(#nodeScan)" stroke="{GLINT}" stroke-width="1.2" stroke-opacity="0.75"')


def mass(*boxes, edge=8, top=BLUSH):
    return outline("".join(b["hull"] for b in boxes), edge) + "".join(inked(faces(b, top=top)) + scan(b["hull"]) for b in boxes)


def strip(u0, u1, v0, v1, z0, z1, inset=3):
    return ((u0, v1 - inset), (u0, v0 + inset), z0, z1), ((u0 + inset, v0), (u1 - inset, v0), z0, z1)


def bands(b, u0, u1, v0, v1, zs):
    return "".join(b.line((u0, v1, z), (u0, v0, z)) for z in zs), "".join(b.line((u0, v0, z), (u1, v0, z)) for z in zs)


def mullions(b, us, vs, z0, z1):
    return "".join(b.line((u, v, z0), (u, v, z1)) for u in us for v in vs)


def door(b, u, half, height, frame=1.6, mid=1.2, z=0):
    return path(b.wall((u, half), (u, -half), z, z + height), f'fill="{OUT}" stroke="{GLINT}" stroke-width="{frame}"') + stroke(b.line((u, 0, z), (u, 0, z + height)), GLINT, mid)


def entrance(b, u, back, half, z0, z1, wide, tall):
    portal = b.box(u, back, -half, half, z0, z1)
    lintel = (tall + z1 - z0) / 2 + z0
    return solid(portal, edge=6) + scan(portal["hull"]) + door(b, u, wide, tall, z=z0) + stroke(b.line((u, wide + 2, lintel), (u, -wide - 2, lintel)), OUT, 2.2)


def shutters(b, spans, height):
    return path("".join(b.wall(a, c, 0, height) for a, c in spans), f'fill="{OUT}" fill-opacity="0.55" stroke="{OUT}" stroke-width="2"')


def dark(d, width=2.4):
    return stroke(d, "#0f4a52", width)


def bright(d, width=1.8, extra=""):
    return stroke(d, TEAL, width, ' opacity="0.75"' + extra)


def fill(d):
    return path(d, f'fill="{OUT}"')


def cable(d, edge=5, color=STEEL):
    return outline(d, edge) + stroke(d, color, 2.6)


def antenna(d, tip, r=3.6):
    return cable(d, 7, BLUSH) + circle(*tip, r, f'fill="{BULB}" stroke="{OUT}" stroke-width="2"')


def windows(b, *spans):
    lights = "".join(b.line((*toward(a, c, 3), (z0 + z1) / 2), (*toward(c, a, 3), (z0 + z1) / 2)) for a, c, z0, z1 in spans)
    return fill("".join(b.wall(a, c, z0, z1) for a, c, z0, z1 in spans)) + bright(lights, 1.6, ' stroke-dasharray="3 2"')


def footing(b, ru, rv, half=False):
    depth = 8.6 / b.s
    top = b.poly((-ru, rv, 0), (-ru, -rv, 0), (ru, -rv, 0)) if half else b.box(-ru, ru, -rv, rv, -depth, 0)["top"]
    side = b.poly((-ru, rv, 0), (-ru, -rv, 0), (ru, -rv, 0), (ru, -rv, -depth), (-ru, -rv, -depth), (-ru, rv, -depth))
    return inked(path(side, f'fill="{DEEP}"'), path(top, f'fill="{LEDGE}"'))


def porch(b, x, c, wall, z0, z1, front, top):
    a, d = (-c - x, x - c), (x - c, -c - x)
    rim = [(*q, z1) for q in ((2 * x - wall, -wall), (-wall, -wall), (-wall, 2 * x - wall))]
    return b.poly((*a, z0), (*d, z0), (*d, z1), *rim, (*a, z1)), inked(path(b.poly((*a, z1), (*d, z1), *rim), f'fill="{top}"'), path(b.wall(a, d, z0, z1), f'fill="{front}"'))


def command(b):
    r = lambda z: 34 - (z - 16) * 23 / 134
    left = lambda z: ((-r(z), r(z), z), (-r(z), -r(z), z))
    right = lambda z: ((-r(z), -r(z), z), (r(z), -r(z), z))
    face = lambda rim, z0, z1: b.poly(*rim(z0), *rim(z1)[::-1])
    across = lambda rim: "".join(b.line(*rim(z)) for z in (36, 56, 76, 96, 138))
    pod = b.box(-38, 38, -38, 38, 0, 16)
    deck = b.box(-14, 14, -14, 14, 150, 170)
    cap = b.box(-9, 9, -9, 9, 170, 175)
    hull = b.poly((-38, 38, 0), (-38, -38, 0), (38, -38, 0), (38, -38, 16), (34, -34, 16), (11, -11, 150), (11, 11, 150), (-11, 11, 150), (-34, 34, 16), (-38, 38, 16))
    sky = face(left, 116, 126) + face(right, 116, 126)
    vents = (0, 5, 10, 22, 27, 32)
    steps = [porch(b, x, c, 44, z0, z1, DEEP, LEDGE) for x, c, z0, z1 in ((15, 51, -6.8, -3.4), (13.5, 47.5, -3.4, 0))]
    portal, entry = porch(b, 12, 42, r(27), 0, 27, "url(#nodeLit)", LEDGE)
    gate = lambda x, z: b.line((-42 - x, x - 42, 0), (-42 - x, x - 42, z), (x - 42, -42 - x, z), (x - 42, -42 - x, 0))
    mast, tip = b.mast(0, 0, 175, 64, [(26, 13), (42, 8)])
    wx, wy = b.p(12, -12, 170)
    dx, dy = b.p(-11, 7, 170)
    (lit, lines), (shade, glints) = b.facing(
        (face(left, 16, 150), across(left) + b.line((-34, -26, 16), (-11, -3, 150)) + mullions(b, [-38], vents, 4, 12)),
        (face(right, 16, 150), across(right) + b.line((-26, -34, 16), (-3, -11, 150)) + mullions(b, vents, [-38], 4, 12)),
    )
    return (
        footing(b, 44, 44),
        outline("".join(edge for edge, _ in steps)),
        *(markup for _, markup in steps),
        outline(hull),
        inked(faces(pod), sides(lit, shade)),
        dark(lines),
        bright(glints),
        fill(sky),
        bright(b.line((-r(121), r(121) - 4, 121), (-r(121), -r(121) + 2, 121)) + b.line((-r(121) + 2, -r(121), 121), (r(121) - 4, -r(121), 121)), 2.2, ' stroke-dasharray="4 3"'),
        scan(hull),
        outline(portal, 5), entry, scan(portal),
        path(gate(7.5, 17), f'fill="{OUT}" stroke="{GLINT}" stroke-width="1.6"'),
        stroke(b.line((-42, -42, 0), (-42, -42, 17)), GLINT, 1.2),
        stroke(b.line((-49.5, -34.5, 22), (-34.5, -49.5, 22)), OUT, 2.4),
        solid(deck, cap),
        windows(b, *strip(-14, 14, -14, 14, 156, 163)),
        scan(deck["hull"]),
        antenna(mast + f"M{n(wx)} {n(wy)}V{n(wy - 21)}", tip),
        f'<g transform="translate({n(dx)} {n(dy - 6)}) rotate({-24 * b.sx}) scale(0.96)"><path d="M0 7V0" stroke="{OUT}" stroke-width="5"/><ellipse rx="9" ry="4.4" fill="{BLUSH}" stroke="{OUT}" stroke-width="2.6"/><ellipse rx="4" ry="1.8" fill="{DEEP}"/></g>',
    )


def depot(b):
    hall, ridge = b.box(-62, 2, -32, 36, 0, 46), b.box(-52, -8, -20, 24, 46, 58)
    stack = [b.box(18, 56, -20, -4, z, z + 16) for z in (0, 16)]
    load = b.box(18, 56, -9, 7, 54, 70)
    frames = [[b.box(u, u + 4, v, v + 4, 0, 92) for u in (62, 10)] + [b.box(7, 69, v - 1, v + 5, 92, 99)] for v in (30, -36)]
    bridge = b.box(33, 41, -40, 38, 99, 107)
    bays = ((-59, -43), (-40, -24))
    slats = "".join(b.line((a + 2, -32, z), (c - 2, -32, z)) for a, c in bays for z in (6, 11, 16, 21, 26))
    gate, steps = B(*b.spot(-11, 0), b.s, not b.mirror), [b.box(-20, 8, -44 - d, -44, z, z + 4.5) for d, z in ((14, -9), (7, -4.5))]
    ribs = lambda v, *levels: "".join(b.line((u, v, z + 3), (u, v, z + 13)) for u in range(23, 55, 6) for z in levels)
    west, south = b.facing(dark, bright)
    portal = lambda boxes: outline("".join(box["hull"] for box in boxes), 7) + "".join(inked(faces(box)) + scan(box["hull"]) for box in boxes)
    return (
        footing(b, 74, 44),
        portal(frames[0]),
        mass(*stack), south(ribs(-20, 0, 16), 1.6),
        solid(hall),
        shutters(b, [((a, -32), (c, -32)) for a, c in bays], 30),
        west(mullions(b, [-62], (-24, -14, -4, 6, 16, 26), 6, 38)),
        south(slats),
        stroke(b.line((-59, -32, 36), (-24, -32, 36)), CYAN, 2.2),
        scan(hall["hull"]),
        solid(ridge),
        windows(b, *strip(-52, -8, -20, 24, 49, 55)),
        scan(ridge["hull"]),
        *(solid(step, edge=6, top=LEDGE) for step in steps),
        entrance(gate, -40, -32, 11, 0, 31, 8, 20),
        cable(b.line((22, -1, 70), (37, -1, 99), (52, -1, 70)), 5),
        solid(load), south(ribs(-9, 54), 1.6), scan(load["hull"]),
        solid(bridge, edge=7), scan(bridge["hull"]),
        portal(frames[1]),
    )


GX, GY, GR = (float(find("shield-globe").find("s:circle", NS).get(key)) for key in ("cx", "cy", "r"))


def onto(x, y, kx, ky):
    return f'matrix({round(kx, 4)} 0 0 {round(ky, 4)} {n(x - GX * kx)} {n(y - GY * ky)})'


def hologlobe(x, y, r):
    k = r / GR
    return (
        circle(x, y, r, f'fill="{CYAN}" fill-opacity="0.14" stroke="{OUT}" stroke-width="3.4"'),
        f'<g transform="{onto(x, y, k, k)}">' + path(find("globe-wires").get("d"), f'fill="none" stroke="{CYAN}" stroke-width="{n(1.2 / k)}" opacity="0.85"') + "</g>",
        circle(x, y, r, f'fill="url(#nodeScan)" stroke="{GLINT}" stroke-width="1.6"'),
    )


def academy(b, R=25):
    halves = ((46, 0, 24), (36, 24, 46), (26, 46, 74), (15, 74, 84))
    tiers = [(-h, h, -h, h, z0, z1) for h, z0, z1 in halves]
    boxes = [b.box(*t) for t in tiers]
    stair = [b.box(-46 - 5 * (4 - k), -46, -13, 13, 6 * k, 6 * k + 6) for k in range(4)]
    mast, top = b.mast(0, 0, 84, 7, [])
    west, south = b.facing(dark, bright)
    return (
        footing(b, 54, 54),
        mass(*boxes),
        *(f("".join(d)) for f, d in zip((west, south), zip(*(bands(b, *t[:4], (t[5] - 3,)) for t in tiers[:3])))),
        windows(b, *(span for t in tiers[:3] for span in strip(*t[:4], t[5] - 14, t[5] - 7, 6))),
        outline("".join(step["hull"] for step in stair), 6), *(inked(faces(step)) for step in stair),
        entrance(b, -46, -36, 13, 24, 44, 8, 14),
        cable(mast, 9, BLUSH),
        *hologlobe(top[0], top[1] - R * b.s + 4, R * b.s),
    )


def watchtower(b):
    ox, oy = b.p(0, 0)
    to = lambda x, y: (ox + (x - 450) * b.s * b.sx, oy + (y - 609) * b.s)
    size = lambda el, *keys: (float(el.get(key)) * b.s for key in keys)
    center = lambda el: to(*(float(el.get(key)) for key in ("cx", "cy")))
    monolith, beacon = find("watchtower-monolith"), find("surveillance-beacon")
    silhouette = remap(find("tower-silhouette").get("d"), to)
    lit, shade, cap_lit, cap_shade, cap_top = (remap(p.get("d"), to) for p in monolith.find("s:g", NS).findall("s:path", NS))
    detail_dark, detail_bright, mast, _ = (remap(p.get("d"), to) for p in monolith.findall("s:path", NS))
    tip = monolith.find("s:circle", NS)
    cone, cone_edges, visor = (remap(p.get("d"), to) for p in beacon.findall("s:path", NS))
    ring, pupil = beacon.findall("s:ellipse", NS)
    iris, glint = beacon.findall("s:circle", NS)
    ex, ey = center(iris)
    (lit, lines), (shade, glints) = b.facing((lit + cap_lit, detail_dark), (shade + cap_shade, detail_bright))
    return (
        footing(b, 68, 68),
        outline(silhouette),
        inked(sides(lit, shade), path(cap_top, f'fill="{BLUSH}"')),
        dark(lines),
        bright(glints),
        door(b, -55, 18, 50, 2.4, 2),
        scan(silhouette),
        antenna(mast, center(tip)),
        path(cone, 'fill="url(#cone)" opacity="0.7"'),
        stroke(cone_edges, CYAN, 1.8, ' stroke-dasharray="5 3.5" opacity="0.9"'),
        path(visor, f'fill="{OUT}" stroke="{GLINT}" stroke-width="2.2"'),
        ellipse(ex, ey, *size(ring, "rx", "ry"), f'fill="none" stroke="{IRIS}" stroke-width="2"'),
        circle(ex, ey, *size(iris, "r"), f'fill="{IRIS}"'),
        ellipse(ex, ey, *size(pupil, "rx", "ry"), f'fill="{OUT}"'),
        circle(*center(glint), 1.4, 'fill="#fff"'),
    )


RIM, ROOF, CURB_TOP, PYLON, BEAM, TANK = 11, 26, 29, 17, 66, (38, -10)


def mouth(b, r=RIM, z=CURB_TOP):
    return route(*octagon(b, r, z), close=True)


def tether(b):
    return b.line((0, 0, BEAM), (0, 0, CURB_TOP + 1))


def girder(b, a, t, z0, z1, front=LEDGE):
    ends = lambda d, z: ((-a + d, a + d, z), (a + d, -a + d, z))
    (fl, fr), (bl, br) = ends(-t, z1), ends(t, z1)
    return b.poly(*ends(-t, z0), fr, br, bl, fl), path(b.poly(*ends(-t, z0), fr, fl), f'fill="{front}"') + path(b.poly(fl, fr, br, bl), f'fill="{BLUSH}"')


def wellhouse(b, w=4):
    walls = b.box(-24, 24, -24, 24, 0, ROOF)
    lip, coping = tier(b, 15, ROOF, CURB_TOP, LEDGE, 5)
    posts = [(u, v, b.box(u - w, u + w, v - w, v + w, ROOF, BEAM)) for u, v in ((-PYLON, PYLON), (PYLON, -PYLON))]
    beam, girders = girder(b, PYLON + 6, 4, BEAM, BEAM + 7)
    house, cap = b.box(-7, 7, -7, 7, BEAM + 7, BEAM + 19), b.box(-9, 9, -9, 9, BEAM + 19, BEAM + 22)
    mast, tip = b.mast(0, 0, BEAM + 22, 20, [(11, 5)])
    tu, tv = TANK
    T = B(*b.spot(tu, tv), b.s)
    tank = [tier(T, r, z0, z1, top, 0) for r, z0, z1, top in ((8, 0, 30, BLUSH), (6, 30, 34, LEDGE))]
    west, south = b.facing(dark, bright)
    return (
        cable("".join(b.line((tu - 7, tv, z), (24, tv, z)) for z in (10, 20)), 6),
        outline("".join(hull for hull, _ in tank)),
        *(markup + scan(hull) for hull, markup in tank),
        bright(T.line((-5.6, -5.6, 5), (-5.6, -5.6, 26)), 1.6, ' stroke-dasharray="3 2"'),
        solid(walls),
        door(b, -24, 6, 17),
        windows(b, ((-24, 20), (-24, 10), 10, 18), ((-24, -10), (-24, -20), 10, 18)),
        fill(b.wall((-18, -24), (-2, -24), 8, 21)),
        south("".join(b.line((-16, -24, z), (-4, -24, z)) for z in (11, 14, 17)), 1.6),
        west(b.line((-24, 24, 22), (-24, -24, 22))),
        scan(walls["hull"]),
        coping, scan(lip),
        path(mouth(b), f'fill="{OUT}" stroke="{OUT}" stroke-width="2.6"'),
        g('clip-path="url(#wellMouth)"', stroke("".join(mouth(b, r, CURB_TOP - d) for r, d in ((9, 8), (7, 16), (5, 24))), CYAN, 1, ' opacity="0.45"')),
        stroke(mouth(b, RIM + 0.8), GLINT, 1.2, ' opacity="0.75"'),
        cable(tether(b), 4),
        outline("".join([box["hull"] for *_, box in posts] + [beam, house["hull"], cap["hull"]])),
        *(inked(faces(box)) + "".join(f(d) for f, d in zip((west, south), bands(b, u - w, u + w, v - w, v + w, (38, 50)))) + scan(box["hull"]) for u, v, box in posts),
        inked(girders), scan(beam),
        bright(b.line((-PYLON - 7, PYLON - 1, BEAM + 3.5), (PYLON - 1, -PYLON - 7, BEAM + 3.5)), 1.6, ' stroke-dasharray="3 2"'),
        inked(faces(house)),
        windows(b, *strip(-7, 7, -7, 7, BEAM + 11, BEAM + 15)),
        scan(house["hull"]),
        inked(faces(cap)), scan(cap["hull"]),
        antenna(mast, tip, 3),
    )


def descent(b, u0, u1, half, depth, steps=4):
    pit = b.poly((u0, half, 0), (u0, -half, 0), (u1, -half, 0), (u1, half, 0))
    run, drop = (u1 - u0) / steps, depth / steps
    tread = lambda k: b.poly(*((u0 + e * run, v, -k * drop) for e, v in ((k, half), (k, -half), (k + 1, -half), (k + 1, half))))
    treads = "".join(path(tread(k), f'fill="{CYAN}" fill-opacity="{n(0.9 - 0.2 * k)}" stroke="{OUT}" stroke-width="1"') for k in reversed(range(steps)))
    return f'<clipPath id="descent"><path d="{pit}"/></clipPath>' + path(pit, f'fill="{OUT}" stroke="{OUT}" stroke-width="4"') + g('clip-path="url(#descent)"', treads) + stroke(b.line((u1, half, 0), (u0, half, 0), (u0, -half, 0), (u1, -half, 0)), GLINT, 1.8)


def warren(b):
    hall = b.box(0, 24, -21, 21, 0, 21)
    slab, upper, light = b.box(-2, 26, -23, 23, 21, 25), b.box(4, 21, -15, 15, 25, 31), b.box(8, 17, -9, 9, 31, 37)
    portal = b.box(-6, 1, -15, 15, 0, 32)
    niches = [((u, -21), (u + 4, -21), z, z + 6) for u in (5.5, 11.5, 17.5) for z in (3, 12)]
    tree = lambda u, v: "".join(cypress(b.spot(u, v), 21, 4.5)[1])
    return (
        footing(b, 27, 27),
        solid(hall),
        fill("".join(b.wall(*niche) for niche in niches)),
        bright("".join(b.line((*toward(a, c, 0.9), z0 + 3), (*toward(c, a, 0.9), z0 + 3)) for a, c, z0, _ in niches), 1.6),
        scan(hall["hull"]),
        solid(slab, edge=6), scan(slab["hull"]),
        solid(upper, edge=5), scan(upper["hull"]),
        solid(light, edge=5), windows(b, *strip(8, 17, -9, 9, 32, 36, 1)),
        tree(-14, 20),
        descent(b, -25, -6, 10, 6),
        solid(portal), scan(portal["hull"]),
        fill(b.wall((-6, 10), (-6, -10), 0, 22)),
        stroke(b.line((-6, 10, 0), (-6, 10, 22), (-6, -10, 22), (-6, -10, 0)), GLINT, 1.8),
        path(b.wall((-6, 7), (-6, -7), 25.5, 28.5), f'fill="{CYAN}" stroke="{OUT}" stroke-width="1.6"'),
        tree(-6, -21.5),
    )


def abyss(b):
    x, y = b.p(0, 0, CURB_TOP)
    pit = f'<clipPath id="wellMouth"><path d="{mouth(b)}"/></clipPath>'
    return pit, g('class="well"',
        g('class="blackwall" clip-path="url(#wellMouth)"', ellipse(x, y + 3 * b.s, RIM * 1.3 * b.s, RIM * 0.75 * b.s, 'fill="url(#abyss)"')),
        g('fill="none" style="--travel: -8"', stroke(tether(b), GLINT, 1.6, ' class="tether" stroke-linecap="round" stroke-dasharray="2 6"')),
    )


def callbox(b):
    body, roof, lantern, cap = b.box(-6, 6, -6, 6, 0, 34), b.box(-8, 8, -8, 8, 34, 38), b.box(-3, 3, -3, 3, 38, 45), b.box(-4, 4, -4, 4, 45, 47)
    west, south = b.facing(dark, bright)
    x, y = b.p(0, 0, 41.5)
    return (
        footing(b, 11, 11),
        solid(body),
        door(b, -6, 4, 23, 1.4, 1),
        fill(b.wall((-4, -6), (4, -6), 11, 22)),
        south("".join(b.line((-2.5, -6, z), (2.5, -6, z)) for z in (14, 16.5, 19)), 1.4),
        windows(b, *strip(-6, 6, -6, 6, 27, 32, 1)),
        scan(body["hull"]),
        solid(roof, edge=5), scan(roof["hull"]),
        circle(x, y, 13, 'fill="url(#lampGlow)"'),
        solid(lantern, edge=4),
        windows(b, *strip(-3, 3, -3, 3, 39.5, 43.5, 0.6)),
        solid(cap, edge=4),
    )


def cage(b, r, z0, z1, bars=6):
    rim = octagon(b, r, 0)
    along = lambda i, t, z: (*(p + (q - p) * t for p, q in zip(rim[i][:2], rim[i + 1][:2])), z * b.s)
    slots = "".join(route(along(i, 0.1, z0), along(i, 0.9, z0), along(i, 0.9, z1), along(i, 0.1, z1), close=True) for i in (3, 4, 5))
    rods = "".join(route(along(i, 0.1 + 0.8 * (k + 0.5) / bars, z0 + 1), along(i, 0.1 + 0.8 * (k + 0.5) / bars, z1 - 1)) for i in (3, 4, 5) for k in range(bars))
    return fill(slots) + stroke(rods, GLINT, 2, ' opacity="0.85"')


def dome(b, r, z, height, levels=4):
    rings = [octagon(b, r * math.cos(a), z + height * math.sin(a)) for a in (math.pi / 2 * k / levels for k in range(levels))]
    crown = b.p(0, 0, z + height)
    tone = {1: "url(#nodeLit)", 2: "url(#nodeLit)", 3: "url(#nodeLit)", 4: LEDGE}
    shell = lambda i: trace([at(*ring[i]) for ring in rings] + [crown] + [at(*ring[(i + 1) % 8]) for ring in rings[::-1]], True)
    hull = trace(convex([at(*q) for ring in rings for q in ring] + [crown]), True)
    bands = "".join(route(*ring[2:7], ring[7]) for ring in rings[1:3])
    return hull, outline(hull, 4) + g(f'stroke="{OUT}" stroke-width="1.8"', *(path(shell(i), f'fill="{tone.get(i, "url(#nodeShade)")}"') for i in (0, 7, 1, 6, 2, 5, 3, 4))) + stroke(bands, OUT, 1.4, ' opacity="0.55"')


def bridewell(b):
    levels = ((74, 0, 30), (58, 30, 60))
    base, footer = tier(b, 82, -9, 0, LEDGE, 8)
    stack = [*(tier(b, *level, BLUSH, 0) for level in levels), dome(b, 42, 60, 42)]
    steps = [b.box(-95, -72, -20, 20, -9, -4.5), b.box(-87, -72, -17, 17, -4.5, 0)]
    mast, tip = b.mast(0, 0, 102, 13, [])
    return (
        footer, scan(base),
        outline("".join(hull for hull, _ in stack)),
        *(markup + scan(hull) for hull, markup in stack),
        *(cage(b, r, z0 + 7, z1 - 8) for r, z0, z1 in levels),
        bright("".join(route(*octagon(b, r, z1 - 3)[3:7]) for r, _, z1 in levels)),
        antenna(mast, tip),
        *(solid(step, edge=6, top=LEDGE) for step in steps),
        entrance(b, -79, -60, 15, 0, 26, 9, 17),
    )


def collator(b, levels=((16, -2), (28, 2), (40, -2), (52, 2))):
    base = b.box(-14, 14, -14, 14, 0, 16)
    stack = [part for z, o in levels for part in ((b.box(-16, 16, o - 16, o + 16, z, z + 3), ""), (b.box(-11, 11, -11, 11, z + 3, z + 12), windows(b, *strip(-11, 11, -11, 11, z + 5, z + 10))))][:-1]
    feed = b.box(-3, 3, -8, 8, 55, 58)
    sheet = b.wall((0, 7), (0, -7), 57, 75)
    west, south = b.facing(dark, bright)
    return (
        footing(b, 18, 18),
        solid(base),
        door(b, -14, 6, 12, 1.4, 1),
        scan(base["hull"]),
        outline("".join(box["hull"] for box, _ in stack)),
        *(inked(faces(box)) + glass + scan(box["hull"]) for box, glass in stack),
        west("".join(b.line((-16, o + 16, z + 1.5), (-16, o - 16, z + 1.5)) for z, o in levels), 1.6),
        south("".join(b.line((-16, o - 16, z + 1.5), (16, o - 16, z + 1.5)) for z, o in levels), 1.4),
        solid(feed, edge=4),
        fill(b.poly((-1, -6.5, 58), (-1, 6.5, 58), (1, 6.5, 58), (1, -6.5, 58))),
        path(sheet, f'fill="{CYAN}" fill-opacity="0.16" stroke="{OUT}" stroke-width="3.4"'),
        path(sheet, f'fill="url(#nodeScan)" stroke="{GLINT}" stroke-width="1.6"'),
        stroke(b.line((0, 5, 71), (0, 0, 71)), GLINT, 2.4),
        stroke("".join(b.line((0, 5, z), (0, -5 + 4 * (z < 63), z)) for z in (61, 64, 67)), GLINT, 1.2, ' opacity="0.8"'),
    )


def hexes(x, y, r):
    cell = lambda cx, cy: trace(((cx + r * math.sin(a), cy - r * math.cos(a)) for a in (math.radians(60 * i) for i in range(6))), True)
    w = r * math.sqrt(3) / 2
    return path(cell(x, y - r * 0.75) + cell(x - w, y + r * 0.75) + cell(x + w, y + r * 0.75), f'fill="{DEEP}" fill-opacity="0.6" stroke="{GLINT}" stroke-width="1.6"') + circle(x, y - r * 0.75, r * 0.22, f'fill="{RED}"')


def gatehouse(b, a=45, T=11, t=9, H=74, W=50, door=13, arch=28):
    gate, faces_gate = girder(b, a, t, 0, W, "url(#nodeLit)")
    steps = [girder(b, half, t + 2 * k, W + 6 * (k - 1), W + 6 * k, "url(#nodeLit)") for k, half in ((1, 24), (2, 14))]
    front = lambda x, *z: (x - t, -x - t, *z)
    passage = b.poly(front(-door, 0), front(door, 0), front(door, arch), front(-door, arch))
    ice = "".join(b.line(front(-door + 2, z), front(door - 2, z)) for z in (8, 15, 22))
    west, south = b.facing(dark, bright)
    parts = [
        footing(b, PLAZA, PLAZA, True),
        stroke(b.poly((-48, 18), (-48, -48), (18, -48)), CYAN, 1.6, ' stroke-dasharray="6 4" opacity="0.6"'),
        outline(gate + "".join(hull for hull, _ in steps)),
        inked(faces_gate),
        path(passage, f'fill="{OUT}" stroke="{OUT}" stroke-width="2"'),
        bright(ice, 1.6, ' stroke-dasharray="3 2.4"'),
        stroke(b.line(front(-door, 0), front(-door, arch), front(door, arch), front(door, 0)), GLINT, 1.8),
        windows(b, *((front(x0), front(x1), z, z + 6) for z in (30, 14) for x0, x1 in ((-a + 4, -20), (20, a - 4)))),
        hexes(*b.p(*front(0, arch + 11)), 5.2 * b.s),
        scan(gate),
        *(inked(markup) + scan(hull) for hull, markup in steps),
    ]
    for u, v in ((-a, a), (a, -a)):
        tower, cap = b.box(u - T, u + T, v - T, v + T, 0, H), b.box(u - T - 2, u + T + 2, v - T - 2, v + T + 2, H, H + 5)
        mast, tip = b.mast(u, v, H + 5, 16, [(9, 5)])
        parts += [
            solid(tower, cap),
            west(bands(b, u - T, u + T, v - T, v + T, (16, 30, 44))[0]),
            south(mullions(b, (u - 5, u, u + 5), [v - T], 4, H - 14), 1.4),
            windows(b, *strip(u - T, u + T, v - T, v + T, H - 12, H - 6)),
            scan(tower["hull"]), scan(cap["hull"]),
            antenna(mast, tip, 2.8),
        ]
    return parts


def lamp(spot, height, arm=(0, 0), r=4.6):
    b = B(*spot, 1)
    hx, hy = b.p(*arm, height)
    return spot, (
        cable(b.line((0, 0, 0), (0, 0, height), (*arm, height))),
        circle(hx, hy + r * 0.43, r * 2, 'fill="url(#lampGlow)"'),
        ellipse(hx, hy + r / 3, r, r / 2, f'fill="#fff" stroke="{OUT}" stroke-width="1.4"'),
    )


def shadow(x, y, r):
    return ellipse(x + r * 0.35, y, r, r / 2, 'fill="#000" opacity="0.35"')


def palm(spot, height=38, r=17, lean=4):
    (bx, by), (x, y) = at(*spot), at(*spot, height)
    x += lean

    def frond(dx, dy, lift, w=2.6):
        cx, cy, k = x + dx / 2, y - lift, w / math.hypot(dx, dy)
        return f"M{n(x)} {n(y)}Q{n(cx - dy * k)} {n(cy + dx * k)} {n(x + dx)} {n(y + dy)}Q{n(cx + dy * k)} {n(cy - dx * k)} {n(x)} {n(y)}Z"
    lit, shade = ("".join(frond(k * dx, dy, lift) for dx, dy, lift in ((r * 0.5, -7, 9), (r, 6, 9), (r * 0.6, 12, 5))) for k in (-1, 1))
    return spot, (
        shadow(bx + lean, by, r * 0.7),
        cable(f"M{n(bx)} {n(by)}Q{n(bx)} {n((by + y) / 2)} {n(x)} {n(y)}"),
        outline(lit + shade, 4),
        path(shade, 'fill="url(#nodeShade)"'),
        path(lit, 'fill="url(#nodeLit)"'),
    )


def cypress(spot, h=30, r=6):
    (bx, by), (x, y) = at(*spot), at(*spot, 3)
    left, right = (f"M{n(x)} {n(y - h)}C{n(x + k * r)} {n(y - h * 0.6)} {n(x + k * r * 1.5)} {n(y - 2)} {n(x)} {n(y)}Z" for k in (-1, 1))
    return spot, (
        shadow(bx, by, r),
        cable(f"M{n(bx)} {n(by)}V{n(y)}"),
        outline(left + right, 5),
        sides(left, right),
        path(left + right, 'fill="url(#nodeScan)" opacity="0.6"'),
    )


def data_wall(a, c, height=20, step=36):
    w = B(0, 0, 1)
    span = max(abs(c[0] - a[0]), abs(c[1] - a[1]))
    posts = [toward(a, c, d) for d in range(0, int(span), step)] + [c]
    panel = w.wall(a, c, 0, height)
    return (
        path(panel, f'fill="{CYAN}" fill-opacity="0.08"'),
        path(panel, 'fill="url(#nodeScan)" opacity="0.5"'),
        bright(w.line((*a, height / 2), (*c, height / 2)), 1.2, ' stroke-dasharray="4 3"'),
        cable(w.line((*a, height), (*c, height))),
        *(solid(w.box(u - 2.5, u + 2.5, v - 2.5, v + 2.5, 0, height + 4), edge=5) for u, v in posts),
    )


def octagon(b, r, z):
    return [(b.cu + r * b.s * math.cos(a), b.cv + r * b.s * math.sin(a), z * b.s) for a in (math.radians(22.5 + 45 * i) for i in range(8))]


def tier(b, r, z0, z1, top, edge):
    lo, hi = octagon(b, r, z0), octagon(b, r, z1)
    hull = route(*hi[6:], *hi[:4], *lo[3:7], close=True)
    facets = (path(route(lo[i], lo[i + 1], hi[i + 1], hi[i], close=True), f'fill="{paint}"') for i, paint in ((3, "url(#nodeLit)"), (4, LEDGE), (5, "url(#nodeShade)")))
    return hull, (outline(hull, edge) if edge else "") + inked(*facets, path(route(*hi, close=True), f'fill="{top}"'))


def burst(cu, cv, r0, r1, rays):
    return "".join(route(*((cu + s * math.cos(a), cv + s * math.sin(a)) for s in (r0, r1))) for a in (2 * math.pi * i / rays for i in range(rays)))


def seal(cu, cv, r=44, k=0.14, rays=48):
    (x, y), q = at(cu, cv), math.sqrt(2)
    rings = "".join(ellipse(x, y, s * q, s / q, "") for s in (r, r - 3, r - 12))
    return g('stroke-linejoin="round"',
        ellipse(x, y, r * q, r / q, f'fill="{PAVE}"'),
        ellipse(x, y, r * q, r / q, f'fill="{DEEP}" fill-opacity="0.45"'),
        g(f'fill="none" stroke="{CYAN}" stroke-width="1.2" opacity="0.55"', rings),
        stroke(burst(cu, cv, r - 11, r - 4, rays), CYAN, 1.2, ' opacity="0.35"'),
        g(f'transform="{onto(x, y, k, k / 2)}"',
            circle(GX, GY, GR, f'fill="{CYAN}" fill-opacity="0.06" stroke="{CYAN}" stroke-width="10" stroke-opacity="0.5"'),
            stroke(find("globe-wires").get("d"), CYAN, 8, ' opacity="0.3"'),
            path(find("shield-shape").get("d"), f'fill="{CYAN}" fill-opacity="0.35" fill-rule="evenodd" stroke="{GLINT}" stroke-width="9"'),
            stroke(find("shield-mark").find("s:path", NS).get("d"), GLINT, 6, ' opacity="0.6"'),
        ),
    )


PITCH, INNER, OUTER, REACH = 380, 122, 96, 104
WALK, ROAD, PLINTH, CELL = 7, 30, 22, PITCH / 9
FAR, WALL, FADE, PLAZA = 2400, 420, 260, 60
G = B(0, 0, 1.24)
BACK = PITCH + OUTER
HORIZON = at(BACK, BACK)[1] - 26


def flip(side, point):
    return point[::-1] if side else point


def on(side, t, d=0):
    return flip(side, (t, PITCH - d))


CAMPUS = (
    ("watchtower", watchtower, 0, 0, 0.6, 68, False),
    ("bridewell", bridewell, 0, -PITCH, 0.92, 78, False),
    ("command", command, 0, PITCH, 1.26, 40, False),
    ("depot", depot, 1, -PITCH, 1.02, 74, True),
    ("academy", academy, 1, 0, 1.06, 56, False),
)
ANNEXES = (
    ("wellhouse", wellhouse, "watchtower", 24),
    ("warren", warren, "watchtower", 27),
    ("callbox", callbox, "command", 11),
    ("collator", collator, "command", 18),
)
NODES = [(node, draw, side, t, reach * s, B(*on(side, t), s, bool(side) == broadside)) for node, draw, side, t, s, reach, broadside in CAMPUS]
HOST = {node: (side, t, reach) for node, _, side, t, reach, _ in NODES}
ARMS = {PITCH: ((0, -1), (1, -1)), 0: ((None, -1), (None, 1)), -PITCH: ((None, 1), (None, -1))}


def annexes(start=36, gap=30):
    used, placed = {}, [(wing, t, reach) for side, t, reach in HOST.values() for wing in ((0, 1) if t == PITCH else (side,))]
    for node, draw, host, r in ANNEXES:
        side, t, reach = HOST[host]
        arm = min(((host, side if wing is None else wing, way) for wing, way in ARMS[t]), key=lambda key: used.get(key, 0))
        _, wing, way = arm
        near = used.get(arm, reach + start + (way > 0) * r / 2)
        spot = t + way * (near + r)
        if any(wing == w and abs(spot - c) < r + size for w, c, size in placed):
            raise SystemExit(f"No room for {node} beside {host}: raise PITCH")
        used[arm] = near + 2 * r + gap
        placed.append((wing, spot, r))
        yield node, draw, wing, spot, r, B(*on(wing, spot), 1, not wing), t


SUBNODES = list(annexes())
END = max([PITCH + 104] + [r + 30 - spot for *_, spot, r, _, _ in SUBNODES])
FRONT = PITCH - INNER
SITES = [(node, draw, b) for node, draw, *_, b in NODES] + [(node, draw, b) for node, draw, *_, b, _ in SUBNODES]
WELL = next(b for node, _, b in SITES if node == "wellhouse")
DECK = [(BACK, BACK), (BACK, -END), (FRONT, -END), (FRONT, -REACH), (-REACH, -REACH), (-REACH, FRONT), (-END, FRONT), (-END, BACK)]
COURT = B(186, 186, 1)


def lanes(gap=7, verge=22):
    for node, _, side, t, *_ in NODES:
        if t >= 0:
            yield node, [(0, 0), (t, t) if t else on(side, t)]
    for side in (0, 1):
        stops = [(t, node, False) for node, _, wing, t, *_ in NODES if wing == side and t < 0]
        stops += [(spot, node, t == PITCH) for node, _, wing, spot, *_, t in SUBNODES if wing == side]
        avenue = sorted(((spot, node) for spot, node, central in stops if central), reverse=True)
        for index, (spot, node) in enumerate(avenue, 1):
            k = index * min(gap, verge / len(avenue)) / 2
            yield node, [(0, 0), flip(side, (-k, k)), flip(side, (spot, spot + 2 * k)), on(side, spot)]
        for way in (-1, 1):
            road = sorted((way * spot, node) for spot, node, central in stops if not central and way * spot > 0)
            step = min(gap, verge / max(len(road), 1))
            for index, (reach, node) in enumerate(road, 1):
                k, d = way * index * step, INNER - ROAD / 2 + (index - (len(road) + 1) / 2) * step
                yield node, [(0, 0), flip(side, (k, 0)), on(side, k, d), on(side, way * reach, d), on(side, way * reach)]


LANES = dict(lanes())


def points(markup):
    markup = re.sub(r'<g transform="[^"]*">.*?</g>', "", markup)
    shapes = " ".join(re.findall(r' d="([^"]*)"', markup))
    tips = [(float(x), float(y) - float(r)) for x, y, r in re.findall(r'cx="([^"]*)" cy="([^"]*)" r="([^"]*)"', markup)]
    return [(float(x), float(y)) for x, y in re.findall(r"(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)", shapes)] + tips


def cross(o, a, c):
    return (a[0] - o[0]) * (c[1] - o[1]) - (a[1] - o[1]) * (c[0] - o[0])


def convex(pts):
    def chain(seq):
        out = []
        for p in seq:
            while len(out) > 1 and cross(out[-2], out[-1], p) <= 0:
                out.pop()
            out.append(p)
        return out[:-1]
    pts = sorted(set(pts))
    return chain(pts) + chain(pts[::-1])


def link(index, node, points):
    corners = [at(*q) for q in points]
    travel = sum(math.dist(p, q) for p, q in zip(corners, corners[1:]))
    use = lambda attrs: f'<use href="#lane-{node}" {attrs}/>'
    return (
        f'<path id="lane-{node}" d="{route(*points)}"/>',
        g(f'class="link" data-node="{node}" color="{DIM}" style="--travel: -{n(travel)}; --lag: {index}"',
            use('class="core" stroke="currentColor" stroke-width="3"'),
            use('class="pulse" stroke="#fff" stroke-width="3" stroke-linecap="butt" stroke-dasharray="24 9999" stroke-dashoffset="24"'),
        ),
    )


def halo(node, markup, pad=10, arm=18):
    pts = points(markup)
    xs, ys = zip(*pts)
    x0, y0, x1, y1 = min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad
    lock = "".join(f"M{n(x + sx * arm)} {n(y)}H{n(x)}V{n(y + sy * arm)}" for x, y, sx, sy in ((x0, y0, 1, 1), (x1, y0, -1, 1), (x1, y1, -1, -1), (x0, y1, 1, -1)))
    top = [p for p in pts if p[1] < min(ys) + 0.5]
    tip = sum(p[0] for p in top) / len(top), min(ys)
    return g(f'class="halo" data-node="{node}" data-tip="{n(tip[0])} {n(tip[1])}"',
        path(trace(convex(pts), True), 'class="hit" fill="none" pointer-events="all"'),
        path(lock, 'class="lock" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" opacity="0"'),
    )


def band(points, half):
    steps = [tuple((c - a) / math.dist(p, q) for a, c in zip(p, q)) for p, q in zip(points, points[1:])]
    miters = [tuple(k / (1 + a[0] * c[0] + a[1] * c[1]) for k in (-a[1] - c[1], a[0] + c[0])) for a, c in zip([steps[0], *steps], [*steps, steps[-1]])]
    left, right = zip(*(((u + half * du, v + half * dv), (u - half * du, v - half * dv)) for (u, v), (du, dv) in zip(points, miters)))
    return route(*left, *right[::-1], close=True)


def glow(spot, rx):
    return ellipse(*at(*spot), rx, rx / 2, 'fill="url(#pool)"')


def plinth(points, drop):
    down = lambda q: (*q, -drop)
    walls = [(q[0] == p[0], route(p, q, down(q), down(p), close=True)) for p, q in zip(points, points[1:] + points[:1])]
    return "".join(path("".join(d for west, d in walls if west == lit), f'fill="{color}" stroke="{DIM}" stroke-width="1.2" stroke-opacity="0.55"') for lit, color in ((True, "#17405c"), (False, "#0f2b40")))


def strip_of(side, t0, t1, d0, d1):
    return route(on(side, t0, d0), on(side, t1, d0), on(side, t1, d1), on(side, t0, d1), close=True)


def grounds(lamps):
    deck, d = route(*DECK, close=True), INNER - ROAD
    turf = "".join(route((k * CELL, -END), (k * CELL, BACK)) + route((-END, k * CELL), (BACK, k * CELL)) for k in range(-14, 13))
    roads = [strip_of(side, -END, FRONT + ROAD, d, INNER) for side in (0, 1)]
    spurs = [band([(0, 0), on(side, 0)], 17) for side in (0, 1)] + [band([(-60, -60), (PITCH, PITCH)], 24)]
    spurs += [band([on(side, t, d), on(side, t)], 17) for _, _, side, t, *_ in NODES if t < 0]
    paths = [band([flip(side, (spot, spot)) if t == PITCH else on(side, spot, d), on(side, spot)], WALK) for _, _, side, spot, *_, t in SUBNODES]
    paved = [*roads, *spurs, *paths, COURT.poly((62, 62), (-62, 62), (-62, -62), (62, -62))]
    return (
        f'<clipPath id="deck"><path d="{deck}"/></clipPath>',
        plinth(DECK, PLINTH),
        path(deck, 'fill="#0c2130"'),
        g('clip-path="url(#deck)"', path(turf, f'fill="none" stroke="{DIM}" stroke-opacity="0.22" vector-effect="non-scaling-stroke"')),
        stroke("".join(paved), DIM, 3),
        *(path(shape, f'fill="{PAVE}" fill-rule="evenodd"') for shape in paved),
        *(path(shape, 'fill="#0f1b2a"') for shape in roads),
        stroke(deck, "#5fb8ff", 2, ' stroke-linejoin="round" opacity="0.7"'),
        stroke(COURT.poly((56, 56), (-56, 56), (-56, -56), (56, -56)), CYAN, 1.2, ' stroke-dasharray="6 4" opacity="0.35"'),
        glow((WELL.cu, WELL.cv), 64),
        *(glow(spot, 26) for spot in lamps),
    )


def tower(kind, x, w, h):
    y, l, r, m = HORIZON - h, x - w / 2, x + w / 2, x
    tops = {
        "slab": [(l, y), (r, y)],
        "step": [(l, y + h * 0.18), (l + w * 0.3, y + h * 0.18), (l + w * 0.3, y), (r, y)],
        "gable": [(l, y + w * 0.5), (l + w * 0.6, y), (r, y + w * 0.34)],
        "slant": [(l, y + w * 0.45), (l + w * 0.4, y), (r, y)],
        "crown": [(l, y), (l + w * 0.68, y), (r, y + h * 0.2)],
        "spire": [(l, y + h * 0.42), (m - w * 0.3, y + h * 0.42), (m - w * 0.3, y + h * 0.3), (m - w * 0.13, y + h * 0.3), (m - w * 0.13, y + h * 0.14), (m - 1.2, y + h * 0.14), (m - 1.2, y), (m + 1.2, y), (m + 1.2, y + h * 0.14), (m + w * 0.13, y + h * 0.14), (m + w * 0.13, y + h * 0.3), (m + w * 0.3, y + h * 0.3), (m + w * 0.3, y + h * 0.42), (r, y + h * 0.42)],
        "needle": [(l, y + h * 0.36), (m - w * 0.22, y + h * 0.36), (m - w * 0.1, y + h * 0.16), (m - 1.2, y + h * 0.16), (m - 1.2, y), (m + 1.2, y), (m + 1.2, y + h * 0.16), (m + w * 0.1, y + h * 0.16), (m + w * 0.22, y + h * 0.36), (r, y + h * 0.36)],
    }
    return trace([(l, HORIZON + 1), *tops[kind], (r, HORIZON + 1)], True)


SKYLINE = (
    ("#2a0d15", 27, 0.6, "slab crown step slab spire slab slant step slab needle slab crown", (92, 134, 108, 74, 176, 122, 146, 88, 116, 168, 98, 138)),
    ("#0b0b13", 34, 0.9, "slab spire step gable slab crown needle slab slant slab step slab", (58, 172, 104, 128, 66, 116, 158, 84, 132, 52, 120, 92)),
)


def skyline(reach=940, clear=64):
    for color, width, light, kinds, heights in SKYLINE:
        shapes, lines, lamps, kinds = "", "", "", kinds.split()
        for side in (-1, 1):
            x, index = clear, 0 if side < 0 else 5
            while x < reach:
                w = width * (0.75 + 0.5 * (index * 7 % 5) / 4)
                h = heights[index % len(heights)] * (1 - 0.85 * (x / reach) ** 2) * min(1, 0.5 + (x - clear) / 240)
                cx, wall = OX + side * (x + w / 2), HORIZON - h * 0.52
                shapes += tower(kinds[index % len(kinds)], cx, w, h)
                if h > 45:
                    lines += f"M{n(cx - w / 2)} {n(wall)}H{n(cx + w / 2)}" if index % 2 else ""
                    lamps += "".join(f"M{n(cx + w * dx)} {n(HORIZON - h * dy)}h2.4v2h-2.4Z" for dx, dy in ((-0.3, 0.44), (0.18, 0.34), (-0.06, 0.2))[index % 3:])
                x, index = x + w + (0 if index % 3 else width * 0.22), index + 1
        base = f"M{OX - reach} {n(HORIZON + 1)}L{OX - reach + 60} {n(HORIZON - 7)}H{OX + reach - 60}L{OX + reach} {n(HORIZON + 1)}Z"
        yield path(shapes + base, f'fill="{color}"') + stroke(lines, "#e0686d", 1.1, f' opacity="{light * 0.6:.2f}"') + path(lamps, f'fill="#f3b0b3" opacity="{light}"')


def lattice():
    k = int(FAR / CELL)
    return "".join(route((t, -FAR), (t, FAR)) + route((-FAR, t), (FAR, t)) for t in (i * CELL for i in range(-k, k + 1)))


def blackwall(specs=((5, 1, 1), (23, 9, 0.1), (37, 14, 0.1))):
    patterns = "".join(f'<pattern id="bars{width}" width="{width}" height="8" patternUnits="userSpaceOnUse"><rect width="{bar}" height="8" fill="{RED}" fill-opacity="{opacity}"/></pattern>' for width, bar, opacity in specs)
    bars = "".join(f'<rect x="{OX - FAR}" y="{n(HORIZON - WALL)}" width="{2 * FAR}" height="{WALL + 2}" fill="url(#bars{width})"/>' for width, *_ in specs)
    return patterns, g('class="blackwall" mask="url(#wallSides)"', ellipse(OX, HORIZON, 1350, 270, 'fill="url(#ember)"'), g('mask="url(#wallRise)"', bars, f'<path d="M{OX - FAR} {n(HORIZON)}H{OX + FAR}" stroke="{RED}"/>'))


def fade(key, attrs, *stops):
    return f'<{key} {attrs}>' + "".join(f'<stop offset="{o}" stop-color="#fff" stop-opacity="{a}"/>' for o, a in stops) + f"</{key}>"


def mask(key, gradient, top, height):
    area = f'x="{OX - FAR}" y="{n(top)}" width="{2 * FAR}" height="{n(height)}"'
    return f'<mask id="{key}" maskUnits="userSpaceOnUse" {area}><rect {area} fill="url(#{gradient})"/></mask>'


links = [link(index, node, LANES[node]) for index, (node, *_) in enumerate(SITES)]
buildings = [(node, b, "".join(draw(b))) for node, draw, b in SITES]
guides, routes = ("".join(part) for part in zip(*links))
pit, well = abyss(WELL)
patterns, barrier = blackwall()
home = "".join(gatehouse(G))
core = home + "".join(markup for *_, markup in buildings) + routes
xs, ys = zip(*points(core), *(at(*q, -PLINTH) for q in DECK))
half = max(OX - min(xs), max(xs) - OX) + 6
x, y = OX - half, math.floor(min(ys) - 6)
w, h = 2 * half, math.ceil(max(ys) + 6) - y
kerb = INNER - ROAD - 5
lamps = [on(side, t, kerb) for side in (0, 1) for t in (-PITCH / 2, 40, PITCH / 2 + 20)]
scenery = [lamp(spot, 34, flip(spot[1] > spot[0], (-12, 0))) for spot in lamps]
filled = [(side, spot, r) for _, _, side, spot, r, *_ in SUBNODES]
for side in (0, 1):
    for middle in (-PITCH / 2, PITCH / 2):
        if not any(s == side and abs(spot - middle) < r + 34 for s, spot, r in filled):
            scenery += [palm(on(side, middle - 14, -46), 46, 17, 4), palm(on(side, middle + 12, -34), 32, 13, -3)]
    scenery += [cypress(on(side, -END + 14, -64), 30, 6)]
scenery += [cypress(COURT.spot(u, v), 34, 7) for u, v in ((-52, 52), (52, -52), (0, 52), (52, 0))]
masses = [((0, 0), g('class="home" stroke-linejoin="round"', home))]
masses += [((b.cu, b.cv), g(f'class="building" data-node="{node}" stroke-linejoin="round"', markup)) for node, b, markup in buildings]
masses += [(spot, g('opacity="0.8" stroke-linejoin="round"', *markup)) for spot, markup in scenery]
edge = BACK - 8
walls = g('class="data-wall" stroke-linejoin="round"', *data_wall((edge, edge), (8 - END, edge), step=66), *data_wall((edge, edge), (edge, 8 - END), step=66))
art = walls + "".join(markup for _, markup in sorted(masses, key=lambda item: -sum(item[0])))
halos = "".join(halo(node, markup) for node, _, markup in buildings)


svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="{n(x)} {y} {n(w)} {h}" preserveAspectRatio="xMidYMax">
  <defs>
    <linearGradient id="nodeLit" gradientUnits="userSpaceOnUse" x1="{OX}" y1="{y}" x2="{OX}" y2="{y + h}"><stop offset="0" stop-color="#d3b3ba"/><stop offset="0.3" stop-color="{STEEL}"/><stop offset="0.75" stop-color="#2fd6e4"/><stop offset="1" stop-color="#45bfca"/></linearGradient>
    <linearGradient id="nodeShade" gradientUnits="userSpaceOnUse" x1="{OX}" y1="{y}" x2="{OX}" y2="{y + h}"><stop offset="0" stop-color="#6a4b55"/><stop offset="0.35" stop-color="#2f6068"/><stop offset="1" stop-color="{DEEP}"/></linearGradient>
    <radialGradient id="pool"><stop offset="0" stop-color="#5fb8ff" stop-opacity="0.45"/><stop offset="1" stop-color="#5fb8ff" stop-opacity="0"/></radialGradient>
    <radialGradient id="ember"><stop offset="0" stop-color="{RED}" stop-opacity="0.55"/><stop offset="0.5" stop-color="{RED}" stop-opacity="0.28"/><stop offset="1" stop-color="{RED}" stop-opacity="0"/></radialGradient>
    <radialGradient id="lampGlow"><stop offset="0" stop-color="#fff" stop-opacity="0.8"/><stop offset="1" stop-color="{CYAN}" stop-opacity="0"/></radialGradient>
    <linearGradient id="cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{CYAN}" stop-opacity="0.5"/><stop offset="1" stop-color="{IRIS}" stop-opacity="0.06"/></linearGradient>
    <radialGradient id="abyss"><stop offset="0" stop-color="{RED}" stop-opacity="0.95"/><stop offset="0.55" stop-color="{RED}" stop-opacity="0.4"/><stop offset="1" stop-color="{RED}" stop-opacity="0"/></radialGradient>
    {pit}
    <pattern id="nodeScan" width="900" height="20" patternUnits="userSpaceOnUse"><rect y="3" width="900" height="8" fill="#e5868c" opacity="0.28"/><path d="M0 2H900M0 12H900" stroke="#0f5a63" stroke-width="1.4" stroke-opacity="0.35"/></pattern>
    <filter id="projection" filterUnits="userSpaceOnUse" x="{n(x - FADE)}" y="{y}" width="{n(w + 2 * FADE)}" height="{h + FADE}" color-interpolation-filters="sRGB"><feColorMatrix values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0"/><feComponentTransfer><feFuncR type="linear" slope="1.1"/><feFuncG type="linear" slope="1.1"/><feFuncB type="linear" slope="1.1"/></feComponentTransfer><feColorMatrix values="0.393 0.769 0.189 0 0 0.349 0.686 0.168 0 0 0.272 0.534 0.131 0 0 0 0 0 1 0"/><feColorMatrix type="hueRotate" values="165"/><feColorMatrix type="saturate" values="4"/></filter>
    {patterns}
    {fade("linearGradient", f'id="sides" gradientUnits="userSpaceOnUse" x1="{OX - FAR}" y1="0" x2="{OX + FAR}" y2="0"', (0.2, 0), (0.36, 0.3), (0.46, 0.9), (0.54, 0.9), (0.64, 0.3), (0.8, 0))}
    {fade("linearGradient", f'id="rise" gradientUnits="userSpaceOnUse" x1="0" y1="{n(HORIZON - WALL)}" x2="0" y2="{n(HORIZON)}"', (0, 0), (1, 1))}
    {fade("radialGradient", f'id="glow" gradientUnits="userSpaceOnUse" cx="{OX}" cy="{n(HORIZON)}" r="1100" gradientTransform="matrix(1 0 0 0.55 0 {n(HORIZON * 0.45)})"', (0, 1), (0.4, 0.7), (1, 0))}
    {mask("wallSides", "sides", HORIZON - WALL, WALL + 2)}{mask("wallRise", "rise", HORIZON - WALL, WALL + 4)}{mask("floor", "glow", HORIZON, FAR)}
    {guides}
  </defs>
  {barrier}
  <g class="skyline">{"".join(skyline())}</g>
  <g class="floor" mask="url(#floor)" fill="none" stroke="{DIM}" opacity="0.5">{path(lattice(), 'vector-effect="non-scaling-stroke"')}</g>
  <g class="grounds">{"".join(grounds(lamps))}</g>
  <g class="links" fill="none" stroke-linecap="round" stroke-linejoin="round">{routes}</g>
  {seal(COURT.cu, COURT.cv, 54, 0.17)}
  <g filter="url(#projection)">{art}</g>
  {well}
  <g class="halos">{halos}</g>
</svg>
"""

open(OUT_FILE, "w", encoding="utf-8", newline="\n").write(svg)
