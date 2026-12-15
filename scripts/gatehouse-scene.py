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


def door(b, u, half, height, frame=1.6, mid=1.2):
    return path(b.wall((u, half), (u, -half), 0, height), f'fill="{OUT}" fill-opacity="0.6" stroke="{GLINT}" stroke-width="{frame}"') + stroke(b.line((u, 0, 0), (u, 0, height)), GLINT, mid)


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
    frame = b.line((-38, 13, 0), (-38, 13, 13), (-38, -13, 13), (-38, -13, 0))
    steps = b.line((-41, 10, 0), (-41, -10, 0)) + b.line((-44, 10, 0), (-44, -10, 0))
    vents = mullions(b, (-28, -23, -18, 18, 23, 28), [-38], 4, 12)
    mast, tip = b.mast(0, 0, 175, 64, [(26, 13), (42, 8)])
    wx, wy = b.p(12, -12, 170)
    dx, dy = b.p(-11, 7, 170)
    (lit, lines), (shade, glints) = b.facing(
        (face(left, 16, 150), across(left) + b.line((-34, -26, 16), (-11, -3, 150)) + steps),
        (face(right, 16, 150), across(right) + b.line((-26, -34, 16), (-3, -11, 150)) + vents),
    )
    return (
        footing(b, 44, 44),
        outline(hull),
        inked(faces(pod), sides(lit, shade)),
        dark(lines),
        bright(glints),
        fill(sky + b.wall((-38, 10), (-38, -10), 0, 11)),
        bright(b.line((-r(121), r(121) - 4, 121), (-r(121), -r(121) + 2, 121)) + b.line((-r(121) + 2, -r(121), 121), (r(121) - 4, -r(121), 121)), 2.2, ' stroke-dasharray="4 3"'),
        stroke(frame, GLINT, 1.6),
        scan(hull),
        solid(deck, cap),
        windows(b, *strip(-14, 14, -14, 14, 156, 163)),
        scan(deck["hull"]),
        antenna(mast + f"M{n(wx)} {n(wy)}V{n(wy - 21)}", tip),
        f'<g transform="translate({n(dx)} {n(dy - 6)}) rotate({-24 * b.sx}) scale(0.96)"><path d="M0 7V0" stroke="{OUT}" stroke-width="5"/><ellipse rx="9" ry="4.4" fill="{BLUSH}" stroke="{OUT}" stroke-width="2.6"/><ellipse rx="4" ry="1.8" fill="{DEEP}"/></g>',
    )


def depot(b):
    slab = b.box(-52, 52, -30, 30, 0, 44)
    canopy = b.box(-48, 48, -37, -30, 30, 33)
    block = b.box(-46, -12, 0, 26, 44, 114)
    plant = b.box(-34, -18, 9, 21, 114, 123)
    back = b.box(8, 44, -4, 12, 44, 58)
    low = b.box(8, 44, -24, -8, 44, 58)
    high = b.box(8, 44, -24, -8, 58, 72)
    doors = [(-44, -24), (-16, 4), (12, 32)]
    slats = "".join(b.line((a + 2, -30, z), (c - 2, -30, z)) for a, c in doors[1:] for z in (5, 10, 15, 20))
    ribs = mullions(b, [-52], (-22, -15, -8, -1, 6, 13, 20), 6, 36)
    corrugation = "".join(b.line((u, -24, z0), (u, -24, z1)) for u in range(12, 44, 5) for z0, z1 in ((46, 56), (60, 70)))
    container_doors = b.line((8, -16, 46), (8, -16, 70)) + b.line((8, -24, 58), (8, -8, 58)) + b.line((8, 4, 46), (8, 4, 56))
    seams = mullions(b, [-46], (7, 14, 21), 50, 108)
    grille = mullions(b, [-34], (12, 15, 18), 116, 121) + b.line((-31, 9, 117.5), (-21, 9, 117.5))
    fan_x, fan_y = b.p(-26, 15, 123)
    west, south = b.facing(dark, bright)
    return (
        footing(b, 58, 37),
        solid(slab),
        shutters(b, [((a, -30), (c, -30)) for a, c in doors], 26),
        west(ribs),
        south(slats + b.line((-50, -30, 39), (50, -30, 39))),
        stroke(b.line((-42, -30, 2), (-26, -30, 2)), CYAN, 2.4),
        scan(slab["hull"]),
        solid(canopy, edge=4),
        mass(back), mass(low), solid(high),
        south(corrugation, 1.4),
        west(container_doors, 1.8),
        scan(high["hull"]),
        solid(block),
        windows(b, ((-42, 0), (-16, 0), 92, 100), ((-42, 0), (-16, 0), 62, 68)),
        west(seams),
        scan(block["hull"]),
        solid(plant, edge=5),
        west(grille, 1.6),
        ellipse(fan_x, fan_y, 6.2, 3.1, f'fill="{DEEP}" stroke="{OUT}" stroke-width="1.6"'),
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


def academy(b, c=(6, 0)):
    tiers = [(c[0] - h, c[0] + h, c[1] - h, c[1] + h, z0, z1) for h, z0, z1 in ((22, 30, 100), (16, 100, 122), (10, 122, 134))]
    boxes = [b.box(-26, 34, -30, 30, 0, 30)] + [b.box(*t) for t in tiers]
    canopy = b.box(-32, -26, -18, 18, 22, 25)
    mast, top = b.mast(*c, 134, 12, [])
    R = 14 * b.s
    west, south = b.facing(dark, bright)
    return (
        footing(b, 40, 40),
        mass(*boxes),
        shutters(b, [((-26, v + 10), (-26, v + 2)) for v in (-16, -6, 4)], 19),
        west(mullions(b, [-26], (-26, -21, 21, 26), 4, 26) + "".join(bands(b, *t[:4], range(t[4] + 10, t[5] - 9, 10))[0] for t in tiers)),
        south("".join(mullions(b, range(u0 + 6, u1 - 3, 6), [v0], z0 + 3, z1 - 3) for u0, u1, v0, _, z0, z1 in tiers), 1.4),
        windows(b, ((-22, -30), (30, -30), 12, 20), *(span for t in tiers for span in strip(*t[:4], t[5] - 8, t[5] - 4))),
        solid(canopy, edge=5),
        stroke(b.line((-32, 16, 23.5), (-32, -16, 23.5)), CYAN, 1.6, ' stroke-dasharray="4 3"'),
        scan(canopy["hull"]),
        cable(mast, 7, BLUSH),
        *hologlobe(top[0], top[1] - R + 4, R),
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


def grille(b, *spans, pitch=4.5, color=TEAL, width=1.4):
    along = lambda a, c, t: tuple(p + (q - p) * t for p, q in zip(a, c))
    rails = ""
    for a, c, z0, z1 in spans:
        k = max(1, int(max(abs(q - p) for p, q in zip(a, c)) // pitch))
        rails += "".join(b.line((*along(a, c, (i + 0.5) / k), z0 + 1), (*along(a, c, (i + 0.5) / k), z1 - 1)) for i in range(k))
    return fill("".join(b.wall(a, c, z0, z1) for a, c, z0, z1 in spans)) + stroke(rails, color, width, ' opacity="0.8"')


def bridewell(b):
    block, port, ops = b.box(-14, 36, -50, 50, 0, 44), b.box(-38, -14, -26, 26, 0, 28), b.box(2, 30, 16, 44, 44, 64)
    west, south = b.facing(dark, bright)
    pad = B(*b.spot(16, 30), b.s)
    rim, deck = tier(pad, 12, 64, 66, DEEP, 4)
    return (
        footing(b, 42, 56),
        solid(block),
        grille(b, *strip(-14, 36, -50, 50, 29, 36), *strip(-14, 36, -50, 50, 12, 19)),
        *(f(d) for f, d in zip((west, south), bands(b, -14, 36, -50, 50, (24, 40)))),
        scan(block["hull"]),
        solid(ops),
        windows(b, *strip(2, 30, 16, 44, 52, 58)),
        scan(ops["hull"]),
        rim, deck,
        stroke(route(*octagon(pad, 8.5, 66.2), close=True), CYAN, 1.4, ' stroke-dasharray="4 3"'),
        stroke(pad.line((-4, 0, 66.2), (4, 0, 66.2)) + pad.line((0, -4, 66.2), (0, 4, 66.2)), GLINT, 1.6),
        scan(rim),
        solid(port),
        grille(b, ((-38, 18), (-38, -18), 0, 20), pitch=4, color=GLINT, width=1.8),
        stroke(b.line((-38, 18, 0), (-38, 18, 20), (-38, -18, 20), (-38, -18, 0)), GLINT, 1.8),
        stroke(b.line((-38, 17, 1), (-38, -17, 1)), CYAN, 2.4, ' stroke-dasharray="4 3"'),
        path(b.wall((-38, 18), (-38, -18), 22, 25), f'fill="{BULB}" stroke="{OUT}" stroke-width="1.2"'),
        south(b.line((-36, -26, 24), (-16, -26, 24)) + b.line((-36, -26, 12), (-16, -26, 12))),
        scan(port["hull"]),
    )


def collator(b, levels=((10, -2), (22, 2), (34, -2), (46, 2))):
    base = b.box(-14, 14, -14, 14, 0, 10)
    stack = [part for z, o in levels for part in ((b.box(-16, 16, o - 16, o + 16, z, z + 3), ""), (b.box(-11, 11, -11, 11, z + 3, z + 12), windows(b, *strip(-11, 11, -11, 11, z + 5, z + 10))))][:-1]
    feed = b.box(-3, 3, -8, 8, 49, 52)
    sheet = b.wall((0, 7), (0, -7), 51, 69)
    west, south = b.facing(dark, bright)
    return (
        footing(b, 18, 18),
        solid(base),
        door(b, -14, 4, 8, 1.4, 1),
        scan(base["hull"]),
        outline("".join(box["hull"] for box, _ in stack)),
        *(inked(faces(box)) + glass + scan(box["hull"]) for box, glass in stack),
        west("".join(b.line((-16, o + 16, z + 1.5), (-16, o - 16, z + 1.5)) for z, o in levels), 1.6),
        south("".join(b.line((-16, o - 16, z + 1.5), (16, o - 16, z + 1.5)) for z, o in levels), 1.4),
        solid(feed, edge=4),
        fill(b.poly((-1, -6.5, 52), (-1, 6.5, 52), (1, 6.5, 52), (1, -6.5, 52))),
        path(sheet, f'fill="{CYAN}" fill-opacity="0.16" stroke="{OUT}" stroke-width="3.4"'),
        path(sheet, f'fill="url(#nodeScan)" stroke="{GLINT}" stroke-width="1.6"'),
        stroke(b.line((0, 5, 65), (0, 0, 65)), GLINT, 2.4),
        stroke("".join(b.line((0, 5, z), (0, -5 + 4 * (z < 57), z)) for z in (55, 58, 61)), GLINT, 1.2, ' opacity="0.8"'),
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


def access_point(b):
    pylon, cap = b.box(-5, 5, -5, 5, 0, 36), b.box(-7, 7, -7, 7, 36, 40)
    mast, tip = b.mast(0, 0, 40, 12, [(6, 4)])
    return (
        footing(b, 12, 12),
        solid(pylon, edge=6),
        windows(b, *strip(-5, 5, -5, 5, 22, 30, 1)),
        scan(pylon["hull"]),
        solid(cap, edge=5),
        antenna(mast, tip, 2.6),
    )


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


def tree(spot, r=8, stem=12):
    (bx, by), (x, y) = at(*spot), at(*spot, stem)
    puffs = ((x - r * 0.62, y - r * 0.55, r * 0.72, "nodeLit"), (x + r * 0.62, y - r * 0.55, r * 0.72, "nodeShade"), (x, y - r * 1.25, r, "nodeLit"))
    blobs = "".join(circle(*p, "") for *p, _ in puffs)
    return spot, (
        shadow(bx, by, r),
        cable(f"M{n(bx)} {n(by)}V{n(y)}"),
        g(f'fill="{OUT}" stroke="{OUT}" stroke-width="5"', blobs),
        *(circle(*p, f'fill="url(#{key})"') for *p, key in puffs),
        g('fill="url(#nodeScan)" opacity="0.6"', blobs),
    )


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


def hedge(a0, a1, d, z=7, t=6):
    w, (b0, b1, f0, f1) = B(0, 0, 1), (ground(a, e) for e in (d - t, d) for a in (a0, a1))
    front, top = w.poly((*f0, 0), (*f1, 0), (*f1, z), (*f0, z)), w.poly((*b0, z), (*b1, z), (*f1, z), (*f0, z))
    crown, beads = w.line((*b0, z), (*b1, z)), ' stroke-linecap="round" stroke-dasharray="0 6"'
    return ground((a0 + a1) / 2, d - t / 2), (
        outline(w.poly((*f0, 0), (*f1, 0), (*f1, z), (*b1, z), (*b0, z), (*f0, z)), 5),
        stroke(crown, OUT, 8, beads),
        inked(path(front, 'fill="url(#nodeShade)"'), path(top, 'fill="url(#nodeLit)"')),
        stroke(crown, "url(#nodeLit)", 5, beads),
        scan(front),
    )


def planter(spot, r=7):
    box = B(*spot, 1).box(-r, r, -r, r, 0, 5)
    return [(spot, (mass(box, edge=4, top=LEDGE),)), tree(spot)]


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


GU, WALK, PLAZA = 250, 6, 56
G = B(GU, GU)
REACH = PLAZA * G.s
HORIZON = at(GU, GU)[1] - 14
CELL, FAR, WALL, FADE = 2 * REACH / 3, 2400, 320, 300
GAP, BACK, VERGE, ROAD, STUB, SEAL, LAWN = 20, 4, 12, 36, 6, 44, 320


def flip(side, point):
    return point[::-1] if side else point


def ground(a, d):
    return GU + a - d, GU - a - d


def depth(u, v):
    return GU - (u + v) / 2


def drop(p, d):
    k = d - depth(*p)
    return p[0] - k, p[1] - k


def site(node, draw, side, size, s=0.96, front="u", tall=1):
    deep, span = (r * s for r in (size if front == "u" else size[::-1]))
    return node, draw, side, deep, (deep + span) / 2, s, (front == "u") != side, tall


def row(*plots):
    edge = [REACH, REACH]
    for node, draw, side, deep, h, s, mirror, tall in plots:
        edge[side] += GAP + ROOM.get(node, 0) + h
        if draw: yield node, draw, side, deep, h, B(*ground((2 * side - 1) * edge[side], BACK + h), s, mirror, tall)
        edge[side] += h


ANNEXES = (("wellhouse", wellhouse, "watchtower", (24, 24)), ("callbox", callbox, "command", (11, 11)), ("collator", collator, "command", (18, 18)))
ROOM = {host: sum(sum(size) / 2 + GAP / 2 for *_, near, size in ANNEXES if near == host) for _, _, host, _ in ANNEXES}
NODES = list(row(*(site(*plot) for plot in (
    ("watchtower", watchtower, 0, (68, 68), 0.5),
    ("", None, 0, (40, 40), 1.1),
    ("bridewell", bridewell, 0, (42, 56)),
    ("command", command, 1, (44, 44)),
    ("depot", depot, 1, (58, 37), 0.96, "v"),
    ("academy", academy, 1, (40, 40), 1.1, "u", 1.48),
))))
HOST = {node: (side, deep, b) for node, _, side, deep, _, b in NODES}
EDGE = max(abs(b.cu - b.cv) / 2 + h for *_, h, b in NODES) + 14
D0 = max(depth(b.cu, b.cv) + h for *_, h, b in NODES) + VERGE
D1 = D0 + ROAD


def stub(side, deep, b):
    cu, cv = flip(side, (b.cu, b.cv))
    return flip(side, (cu, cv - deep - STUB))


def annex(node, draw, host, size, before):
    side, deep, b = HOST[host]
    h, (su, sv) = sum(size) / 2, flip(side, stub(side, deep, b))
    r = h + 14 + before
    w = ground((su - sv) / 2 + r, max(D0 - VERGE - before - r, BACK + h))
    own = [flip(side, (w[0] - 2 * r, w[1])), flip(side, w)]
    return node, draw, side, B(*flip(side, w), 1, bool(side)), own


SUBNODES = [annex(*spec, sum(sum(size) for *_, near, size in ANNEXES[:i] if near == spec[2])) for i, spec in enumerate(ANNEXES)]


HOSTS = {node: host for node, _, host, _ in ANNEXES}


def offsets():
    for host in dict.fromkeys(HOSTS.values()):
        subs = sorted((own for node, *_, own in SUBNODES if HOSTS[node] == host), key=lambda own: depth(*own[0]))
        yield from ((tuple(own[0]), 4 * (i + 1)) for i, own in enumerate(subs))


SHIFT = dict(offsets())


def along(own, k):
    t = k / abs(own[1][0] - own[0][0] - own[1][1] + own[0][1]) * 2
    return tuple(p + (q - p) * t for p, q in zip(*own))


def lanes():
    tails = [(node, side, s, lambda d, s=s, b=b: [drop(s, d), s, (b.cu, b.cv)]) for node, _, side, deep, _, b in NODES for s in [stub(side, deep, b)]]
    tails += [(node, side, p, lambda d, p=p, own=own: [drop(p, d), p, own[1]]) for node, _, side, _, own in SUBNODES for p in [along(own, SHIFT[tuple(own[0])])]]
    for side in (0, 1):
        mates = sorted((item for item in tails if item[1] == side), key=lambda item: abs(item[2][0] - item[2][1]))
        for j, (node, _, _, tail) in enumerate(mates):
            e, d = (2 * side - 1) * 4 * (len(mates) - j), D0 + WALK + (j + 0.5) * (ROAD - 2 * WALK) / len(mates)
            yield node, [(GU, GU), ground(e, 0), ground(e, d), *tail(d)]


LANES = dict(lanes())
SITES = [(node, draw, side, b) for node, draw, side, _, _, b in NODES] + [(node, draw, side, b) for node, draw, side, b, *_ in SUBNODES]
WELL = next(b for node, _, _, b, *_ in SUBNODES if node == "wellhouse")
WALKS = [[(b.cu, b.cv), s := stub(side, deep, b), drop(s, D0 + 1)] for _, _, side, deep, _, b in NODES]
WALKS += [own[::-1] for *_, own in SUBNODES]


def avenues():
    for host, _, side, deep, _, b in NODES:
        subs = [(own, SHIFT[tuple(own[0])]) for name, *_, own in SUBNODES if HOSTS[name] == host]
        if subs:
            s, k = stub(side, deep, b), max(k for _, k in subs)
            a, top = (1 - 2 * side) * k / 2, min(depth(*along(own, k)) for own, k in subs)
            yield [(u + a, v - a) for u, v in (drop(s, top), drop(s, D0 + 1))], (WALK + k) / 2


AVENUES = list(avenues())
COURT = B(*ground(0, D1 + SEAL - WALK), 1)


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
    tip = min(pts, key=lambda p: p[1])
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


def plane(*corners):
    return route(*(ground(*q) for q in corners), close=True)


def swath(d0, d1, reach=EDGE):
    return plane((-reach - d0, d0), (reach + d0, d0), (reach + d1, d1), (-reach - d1, d1))


def grounds(lamps, mesh=CELL / 3):
    lawn = swath(0, LAWN)
    hi = GU + REACH + math.ceil((EDGE - REACH) / mesh) * mesh
    lo = GU - EDGE - 2 * LAWN
    grass = "".join(route((lo, t), (hi, t)) + route((t, lo), (t, hi)) for t in (hi - i * mesh for i in range(int((hi - lo) / mesh) + 1)))
    paved = [swath(D0, D1), plane((-10, 40), (10, 40), (10, D0 + 1), (-10, D0 + 1)), COURT.poly((SEAL, SEAL), (-SEAL, SEAL), (-SEAL, -SEAL), (SEAL, -SEAL)), *(band(q, WALK / 2) for q in WALKS), *(band(q, half) for q, half in AVENUES)]
    mid = (D0 + D1) / 2
    return (
        f'<clipPath id="lawn"><path d="{lawn}"/></clipPath>',
        path(lawn, 'fill="#0f3440" fill-opacity="0.55"'),
        g('clip-path="url(#lawn)"', path(grass, f'fill="none" stroke="{DIM}" stroke-opacity="0.3" vector-effect="non-scaling-stroke"')),
        stroke("".join(paved), DIM, 3),
        *(path(d, f'fill="{PAVE}" fill-rule="evenodd"') for d in paved),
        stroke(COURT.poly((SEAL - WALK, SEAL - WALK), (WALK - SEAL, SEAL - WALK), (WALK - SEAL, WALK - SEAL), (SEAL - WALK, WALK - SEAL)), CYAN, 1.2, ' stroke-dasharray="6 4" opacity="0.35"'),
        seal(COURT.cu, COURT.cv, SEAL - 8, 0.115),
        glow((WELL.cu, WELL.cv), 60),
        path(swath(D0 + WALK, D1 - WALK), f'fill="#0f1b2a" stroke="{DIM}" stroke-width="1.5"'),
        stroke(route(ground(-EDGE - mid, mid), ground(EDGE + mid, mid)), CYAN, 1.2, ' stroke-dasharray="9 11" opacity="0.3"'),
        *(glow(spot, 26) for spot in lamps),
    )


def verge(side, posts, end):
    cuts = [24, *(t for a in sorted(abs(a) for a in posts if a * side > 0) for t in (a - 9, a + 9)), end]
    spans = list(zip(*[iter(cuts)] * 2))
    for index, (a0, a1) in enumerate(spans):
        if index == 1:
            yield from (tree(ground(side * (a0 + (a1 - a0) * k), D1 + 9), r, r * 1.3) for k, r in ((1 / 3, 7), (2 / 3, 9)))
        else:
            yield hedge(side * a0, side * (a1 - 12 * (index == len(spans) - 1)), D1 + 10)
    yield cypress(ground(side * (spans[-1][1] - 4), D1 + 8))


def fog(u, v):
    return 0.95 - 0.5 * min(max((u + v) / 560, 0), 1)


def lattice():
    base, k = GU - REACH, int(FAR / CELL)
    return "".join(route((t, GU - FAR), (t, GU + FAR)) + route((GU - FAR, t), (GU + FAR, t)) for t in (base + i * CELL for i in range(-k, k + 1)))


def blackwall(specs=((5, 1, 1), (23, 9, 0.1), (37, 14, 0.1))):
    patterns = "".join(f'<pattern id="bars{width}" width="{width}" height="8" patternUnits="userSpaceOnUse"><rect width="{bar}" height="8" fill="{RED}" fill-opacity="{opacity}"/></pattern>' for width, bar, opacity in specs)
    bars = "".join(f'<rect x="{OX - FAR}" y="{n(HORIZON - WALL)}" width="{2 * FAR}" height="{WALL + 2}" fill="url(#bars{width})"/>' for width, *_ in specs)
    return patterns, g('class="blackwall" mask="url(#wallSides)"', g('mask="url(#wallRise)"', bars, f'<path d="M{OX - FAR} {n(HORIZON)}H{OX + FAR}" stroke="{RED}"/>'))


def fade(key, attrs, *stops):
    return f'<{key} {attrs}>' + "".join(f'<stop offset="{o}" stop-color="#fff" stop-opacity="{a}"/>' for o, a in stops) + f"</{key}>"


def mask(key, gradient, top, height):
    area = f'x="{OX - FAR}" y="{n(top)}" width="{2 * FAR}" height="{n(height)}"'
    return f'<mask id="{key}" maskUnits="userSpaceOnUse" {area}><rect {area} fill="url(#{gradient})"/></mask>'


links = [link(index, node, LANES[node]) for index, (node, *_) in enumerate([*NODES, *SUBNODES])]
buildings = [(node, b, "".join(draw(b))) for node, draw, _, b in SITES]
guides, routes = ("".join(part) for part in zip(*links))
pit, well = abyss(WELL)
patterns, barrier = blackwall()
home = "".join(gatehouse(G))
access = "".join(g('class="access-point" opacity="0.6" stroke-linejoin="round"', *access_point(B(*ground(side * (EDGE + 30), 12)))) for side in (-1, 1))
core = access + home + "".join(markup for *_, markup in buildings) + routes
corners = [COURT.spot(u, v) for u in (-SEAL, SEAL) for v in (-SEAL, SEAL)] + [ground(side * EDGE, 0) for side in (-1, 1)]
xs, ys = zip(*points(core), *(at(*q) for q in corners))
half = max(OX - min(xs), max(xs) - OX) + 6
x, y = OX - half, math.floor(min(ys) - 6)
w, h = 2 * half, math.ceil(max(ys) + 6) - y
edge = x - FADE - OX + GU + EDGE
posts = [(q[2][0] - q[2][1]) / 2 for q in WALKS[:len(NODES)]]
gates = [ground(side * 18, D0 + 3) for side in (-1, 1)]
lamps = [ground(a, D1 - 2) for a in posts] + gates
gaps = [(2 * side - 1) * (abs(b.cu - b.cv) / 2 - h - GAP / 2) for node, _, side, _, h, b in NODES if node not in ROOM]
scenery = [item for a in gaps for item in (palm(ground(a - 5, D0 - 13), 44, 17, 4), palm(ground(a + 6, D0 - 6), 30, 13, -3))]
scenery += [lamp(ground(a, D1 - 2), 36, flip(a > 0, (12, 0))) for a in posts]
scenery += [lamp(spot, 26, flip(spot[0] > spot[1], (6, -6)), 3.6) for spot in gates]

scenery += [item for side in (-1, 1) for item in verge(side, posts, min(EDGE + D1 - 8, (half - 12) / 2))]
scenery += [item for side in (-1, 1) for item in (tree(ground(side * (EDGE - 4), D0 - 12)), cypress(ground(side * (EDGE - 12), 12)))]
scenery += [*planter(COURT.spot(SEAL - 10, 10 - SEAL)), *planter(COURT.spot(10 - SEAL, SEAL - 10))]
masses = [((GU, GU), g('class="home" stroke-linejoin="round"', home))]
masses += [((b.cu, b.cv), g(f'class="building" data-node="{node}" stroke-linejoin="round"', markup)) for node, b, markup in buildings]
masses += [(spot, g(f'opacity="{n(fog(*spot))}" stroke-linejoin="round"', *markup)) for spot, markup in scenery]
walls = g('class="data-wall" mask="url(#reach)" stroke-linejoin="round"',
    *data_wall(ground(-EDGE, 0), ground(-REACH, 0)), *data_wall(ground(REACH, 0), ground(EDGE, 0)),
    *data_wall(ground(-EDGE, 0), (edge, GU + EDGE)), *data_wall(ground(EDGE, 0), (GU + EDGE, edge)))
art = access + walls + "".join(markup for _, markup in sorted(masses, key=lambda item: -sum(item[0])))
halos = "".join(halo(node, markup) for node, _, markup in buildings)


svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="{n(x)} {y} {n(w)} {h}" preserveAspectRatio="xMidYMax">
  <defs>
    <linearGradient id="nodeLit" gradientUnits="userSpaceOnUse" x1="{OX}" y1="{y}" x2="{OX}" y2="{y + h}"><stop offset="0" stop-color="#d3b3ba"/><stop offset="0.3" stop-color="{STEEL}"/><stop offset="0.75" stop-color="#2fd6e4"/><stop offset="1" stop-color="#45bfca"/></linearGradient>
    <linearGradient id="nodeShade" gradientUnits="userSpaceOnUse" x1="{OX}" y1="{y}" x2="{OX}" y2="{y + h}"><stop offset="0" stop-color="#6a4b55"/><stop offset="0.35" stop-color="#2f6068"/><stop offset="1" stop-color="{DEEP}"/></linearGradient>
    <radialGradient id="pool"><stop offset="0" stop-color="#5fb8ff" stop-opacity="0.45"/><stop offset="1" stop-color="#5fb8ff" stop-opacity="0"/></radialGradient>
    <radialGradient id="lampGlow"><stop offset="0" stop-color="#fff" stop-opacity="0.8"/><stop offset="1" stop-color="{CYAN}" stop-opacity="0"/></radialGradient>
    <linearGradient id="cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{CYAN}" stop-opacity="0.5"/><stop offset="1" stop-color="{IRIS}" stop-opacity="0.06"/></linearGradient>
    <radialGradient id="abyss"><stop offset="0" stop-color="{RED}" stop-opacity="0.95"/><stop offset="0.55" stop-color="{RED}" stop-opacity="0.4"/><stop offset="1" stop-color="{RED}" stop-opacity="0"/></radialGradient>
    {pit}
    <pattern id="nodeScan" width="900" height="20" patternUnits="userSpaceOnUse"><rect y="3" width="900" height="8" fill="#e5868c" opacity="0.28"/><path d="M0 2H900M0 12H900" stroke="#0f5a63" stroke-width="1.4" stroke-opacity="0.35"/></pattern>
    <filter id="projection" filterUnits="userSpaceOnUse" x="{n(x - FADE)}" y="{y}" width="{n(w + 2 * FADE)}" height="{h + FADE}" color-interpolation-filters="sRGB"><feColorMatrix values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0"/><feComponentTransfer><feFuncR type="linear" slope="1.1"/><feFuncG type="linear" slope="1.1"/><feFuncB type="linear" slope="1.1"/></feComponentTransfer><feColorMatrix values="0.393 0.769 0.189 0 0 0.349 0.686 0.168 0 0 0.272 0.534 0.131 0 0 0 0 0 1 0"/><feColorMatrix type="hueRotate" values="165"/><feColorMatrix type="saturate" values="4"/></filter>
    {patterns}
    {fade("linearGradient", f'id="sides" gradientUnits="userSpaceOnUse" x1="{OX - FAR}" y1="0" x2="{OX + FAR}" y2="0"', (0.27, 0), (0.41, 0.35), (0.467, 1), (0.533, 1), (0.59, 0.35), (0.73, 0))}
    {fade("linearGradient", f'id="rise" gradientUnits="userSpaceOnUse" x1="0" y1="{n(HORIZON - WALL)}" x2="0" y2="{n(HORIZON)}"', (0, 0), (1, 1))}
    {fade("radialGradient", f'id="glow" gradientUnits="userSpaceOnUse" cx="{OX}" cy="{n(HORIZON)}" r="1100" gradientTransform="matrix(1 0 0 0.55 0 {n(HORIZON * 0.45)})"', (0, 1), (0.4, 0.7), (1, 0))}
    {fade("linearGradient", f'id="outskirts" gradientUnits="userSpaceOnUse" x1="{n(x - FADE)}" y1="0" x2="{n(x + w + FADE)}" y2="0"', (0, 0), (round(FADE / (w + 2 * FADE), 3), 1), (round(1 - FADE / (w + 2 * FADE), 3), 1), (1, 0))}
    {mask("wallSides", "sides", HORIZON - WALL, WALL + 4)}{mask("wallRise", "rise", HORIZON - WALL, WALL + 4)}{mask("floor", "glow", HORIZON, FAR)}{mask("reach", "outskirts", HORIZON - 40, FAR)}
    {guides}
  </defs>
  {barrier}
  <g class="floor" mask="url(#floor)" fill="none" stroke="{DIM}" opacity="0.5">{path(lattice(), 'vector-effect="non-scaling-stroke"')}</g>
  <g class="grounds" mask="url(#floor)">{"".join(grounds(lamps))}</g>
  <g class="links" fill="none" stroke-linecap="round" stroke-linejoin="round">{routes}</g>
  <g filter="url(#projection)">{art}</g>
  {well}
  <g class="halos">{halos}</g>
</svg>
"""

open(OUT_FILE, "w", encoding="utf-8", newline="\n").write(svg)
