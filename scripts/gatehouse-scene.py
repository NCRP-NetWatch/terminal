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


def route(*points, close=False):
    return "M" + "L".join(f"{n(x)} {n(y)}" for x, y in (at(*q) for q in points)) + ("Z" if close else "")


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
        elif cmd == "H":
            x = values[-1]
            out += f"H{n(to(x, y)[0])}"
        elif cmd == "V":
            y = values[-1]
            out += f"V{n(to(x, y)[1])}"
        else:
            out += "Z"
    return out


class B:
    def __init__(self, cu, cv, s=0.96, mirror=False):
        self.cu, self.cv, self.s, self.mirror = cu, cv, s, mirror
        self.sx = -1 if mirror else 1

    def p(self, u, v, z=0):
        u, v = (v, u) if self.mirror else (u, v)
        return at(u * self.s + self.cu, v * self.s + self.cv, z * self.s)

    def xy(self, u, v, z=0):
        x, y = self.p(u, v, z)
        return f"{n(x)} {n(y)}"

    def poly(self, *points):
        return "M" + "L".join(self.xy(*q) for q in points) + "Z"

    def line(self, *points):
        return "M" + "L".join(self.xy(*q) for q in points)

    def facing(self, west, south):
        return (south, west) if self.mirror else (west, south)

    def wall(self, a, c, z0, z1):
        return self.poly((*a, z0), (*c, z0), (*c, z1), (*a, z1))

    def box(self, u0, u1, v0, v1, z0, z1):
        left, right = self.facing(self.wall((u0, v1), (u0, v0), z0, z1), self.wall((u0, v0), (u1, v0), z0, z1))
        return {
            "left": left,
            "right": right,
            "top": self.poly((u0, v0, z1), (u1, v0, z1), (u1, v1, z1), (u0, v1, z1)),
            "hull": self.poly((u0, v1, z0), (u0, v0, z0), (u1, v0, z0), (u1, v0, z1), (u1, v1, z1), (u0, v1, z1)),
        }

    def mast(self, u, v, z, height, bars):
        x, y = self.p(u, v, z)
        s = self.s
        d = f"M{n(x)} {n(y)}V{n(y - height * s)}" + "".join(f"M{n(x - w * s)} {n(y - h * s)}H{n(x + w * s)}" for h, w in bars)
        return d, (x, y - height * s - 3)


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


def faces(*boxes, top=BLUSH):
    return "".join(path(b["left"], 'fill="url(#nodeLit)"') + path(b["right"], 'fill="url(#nodeShade)"') + path(b["top"], f'fill="{top}"') for b in boxes)


def outline(d, edge=8):
    return stroke(d, OUT, edge)


def inked(*parts):
    return g(f'stroke="{OUT}" stroke-width="2.6"', *parts)


def solid(*boxes, edge=8, top=BLUSH):
    return outline("".join(b["hull"] for b in boxes), edge) + inked(faces(*boxes, top=top))


def scan(*boxes):
    return path("".join(b["hull"] for b in boxes), f'fill="url(#nodeScan)" stroke="{GLINT}" stroke-width="1.2" stroke-opacity="0.75"')


def mass(*boxes, top=BLUSH):
    return outline("".join(b["hull"] for b in boxes)) + "".join(inked(faces(b, top=top)) + scan(b) for b in boxes)


def strip(u0, u1, v0, v1, z0, z1, inset=3):
    return ((u0, v1 - inset), (u0, v0 + inset), z0, z1), ((u0 + inset, v0), (u1 - inset, v0), z0, z1)


def bands(b, u0, u1, v0, v1, zs):
    return "".join(b.line((u0, v1, z), (u0, v0, z)) for z in zs), "".join(b.line((u0, v0, z), (u1, v0, z)) for z in zs)


def mullions(b, us, v0, z0, z1):
    return "".join(b.line((u, v0, z0), (u, v0, z1)) for u in us)


def door(b, u, half, height, frame=1.6, mid=1.2):
    return path(b.wall((u, half), (u, -half), 0, height), f'fill="{OUT}" fill-opacity="0.6" stroke="{GLINT}" stroke-width="{frame}"') + stroke(b.line((u, 0, 0), (u, 0, height)), GLINT, mid)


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


def footing(b, ru, rv):
    depth = 8.6 / b.s
    top = b.box(-ru, ru, -rv, rv, -depth, 0)["top"]
    side = b.poly((-ru, rv, 0), (-ru, -rv, 0), (ru, -rv, 0), (ru, -rv, -depth), (-ru, -rv, -depth), (-ru, rv, -depth))
    return inked(path(side, f'fill="{DEEP}"'), path(top, f'fill="{LEDGE}"'))


def command(b):
    r = lambda z: 34 - (z - 16) * 23 / 134
    face_l = lambda z0, z1: b.poly((-r(z0), r(z0), z0), (-r(z0), -r(z0), z0), (-r(z1), -r(z1), z1), (-r(z1), r(z1), z1))
    face_r = lambda z0, z1: b.poly((-r(z0), -r(z0), z0), (r(z0), -r(z0), z0), (r(z1), -r(z1), z1), (-r(z1), -r(z1), z1))
    across_l = lambda z: b.line((-r(z), r(z), z), (-r(z), -r(z), z))
    across_r = lambda z: b.line((-r(z), -r(z), z), (r(z), -r(z), z))
    pod = b.box(-38, 38, -38, 38, 0, 16)
    deck = b.box(-14, 14, -14, 14, 150, 170)
    cap = b.box(-9, 9, -9, 9, 170, 175)
    hull = b.poly((-38, 38, 0), (-38, -38, 0), (38, -38, 0), (38, -38, 16), (34, -34, 16), (11, -11, 150), (11, 11, 150), (-11, 11, 150), (-34, 34, 16), (-38, 38, 16))
    bands = [36, 56, 76, 96, 138]
    sky = face_l(116, 126) + face_r(116, 126)
    frame = b.line((-38, 13, 0), (-38, 13, 13), (-38, -13, 13), (-38, -13, 0))
    steps = b.line((-41, 10, 0), (-41, -10, 0)) + b.line((-44, 10, 0), (-44, -10, 0))
    vents = "".join(b.line((u, -38, 4), (u, -38, 12)) for u in (-28, -23, -18, 18, 23, 28))
    mast, tip = b.mast(0, 0, 175, 64, [(26, 13), (42, 8)])
    wx, wy = b.p(12, -12, 170)
    dx, dy = b.p(-11, 7, 170)
    (lit, lines), (shade, glints) = b.facing(
        (face_l(16, 150), "".join(across_l(z) for z in bands) + b.line((-34, -26, 16), (-11, -3, 150)) + steps),
        (face_r(16, 150), "".join(across_r(z) for z in bands) + b.line((-26, -34, 16), (-3, -11, 150)) + vents),
    )
    return (
        footing(b, 44, 44),
        outline(hull),
        inked(faces(pod), path(lit, 'fill="url(#nodeLit)"'), path(shade, 'fill="url(#nodeShade)"')),
        dark(lines),
        bright(glints),
        fill(sky + b.wall((-38, 10), (-38, -10), 0, 11)),
        bright(b.line((-r(121), r(121) - 4, 121), (-r(121), -r(121) + 2, 121)) + b.line((-r(121) + 2, -r(121), 121), (r(121) - 4, -r(121), 121)), 2.2, ' stroke-dasharray="4 3"'),
        stroke(frame, GLINT, 1.6),
        scan({"hull": hull}),
        solid(deck, cap),
        windows(b, *strip(-14, 14, -14, 14, 156, 163)),
        scan(deck),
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
    ribs = "".join(b.line((-52, v, 6), (-52, v, 36)) for v in (-22, -15, -8, -1, 6, 13, 20))
    corrugation = "".join(b.line((u, -24, z0), (u, -24, z1)) for u in range(12, 44, 5) for z0, z1 in ((46, 56), (60, 70)))
    container_doors = b.line((8, -16, 46), (8, -16, 70)) + b.line((8, -24, 58), (8, -8, 58)) + b.line((8, 4, 46), (8, 4, 56))
    seams = "".join(b.line((-46, v, 50), (-46, v, 108)) for v in (7, 14, 21))
    grille = "".join(b.line((-34, v, 116), (-34, v, 121)) for v in (12, 15, 18)) + b.line((-31, 9, 117.5), (-21, 9, 117.5))
    fan_x, fan_y = b.p(-26, 15, 123)
    west, south = b.facing(dark, bright)
    return (
        footing(b, 58, 37),
        solid(slab),
        path("".join(b.wall((a, -30), (c, -30), 0, 26) for a, c in doors), f'fill="{OUT}" fill-opacity="0.55" stroke="{OUT}" stroke-width="2"'),
        west(ribs),
        south(slats + b.line((-50, -30, 39), (50, -30, 39))),
        stroke(b.line((-42, -30, 2), (-26, -30, 2)), CYAN, 2.4),
        scan(slab),
        solid(canopy, edge=4),
        solid(back), scan(back), solid(low), scan(low), solid(high),
        south(corrugation, 1.4),
        west(container_doors, 1.8),
        scan(high),
        solid(block),
        windows(b, ((-42, 0), (-16, 0), 92, 100), ((-42, 0), (-16, 0), 62, 68)),
        west(seams),
        scan(block),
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
    bays = [(v + 2, v + 10) for v in (-16, -6, 4)]
    mast, top = b.mast(*c, 134, 12, [])
    R = 14 * b.s
    west, south = b.facing(dark, bright)
    return (
        footing(b, 40, 40),
        mass(*boxes),
        path("".join(b.wall((-26, c1), (-26, c0), 0, 19) for c0, c1 in bays), f'fill="{OUT}" fill-opacity="0.55" stroke="{OUT}" stroke-width="2"'),
        west("".join(b.line((-26, v, 4), (-26, v, 26)) for v in (-26, -21, 21, 26)) + "".join(bands(b, *t[:4], range(t[4] + 10, t[5] - 9, 10))[0] for t in tiers)),
        south("".join(mullions(b, range(u0 + 6, u1 - 3, 6), v0, z0 + 3, z1 - 3) for u0, u1, v0, _, z0, z1 in tiers), 1.4),
        windows(b, ((-22, -30), (30, -30), 12, 20), *(span for t in tiers for span in strip(*t[:4], t[5] - 8, t[5] - 4))),
        solid(canopy, edge=5),
        stroke(b.line((-32, 16, 23.5), (-32, -16, 23.5)), CYAN, 1.6, ' stroke-dasharray="4 3"'),
        scan(canopy),
        cable(mast, 7, BLUSH),
        *hologlobe(top[0], top[1] - R + 4, R),
    )


def watchtower(b):
    ox, oy = b.p(0, 0)
    to = lambda x, y: (ox + (x - 450) * b.s * b.sx, oy + (y - 609) * b.s)
    num = lambda el, key: float(el.get(key))
    size = lambda el, *keys: (num(el, key) * b.s for key in keys)
    monolith, beacon = find("watchtower-monolith"), find("surveillance-beacon")
    silhouette = remap(find("tower-silhouette").get("d"), to)
    lit, shade, cap_lit, cap_shade, cap_top = (remap(p.get("d"), to) for p in monolith.find("s:g", NS).findall("s:path", NS))
    detail_dark, detail_bright, mast, _ = (remap(p.get("d"), to) for p in monolith.findall("s:path", NS))
    tip = monolith.find("s:circle", NS)
    cone, cone_edges, visor = (remap(p.get("d"), to) for p in beacon.findall("s:path", NS))
    ring, pupil = beacon.findall("s:ellipse", NS)
    iris, glint = beacon.findall("s:circle", NS)
    ex, ey = to(num(iris, "cx"), num(iris, "cy"))
    gx, gy = to(num(glint, "cx"), num(glint, "cy"))
    (lit, lines), (shade, glints) = b.facing((lit + cap_lit, detail_dark), (shade + cap_shade, detail_bright))
    return (
        footing(b, 68, 68),
        outline(silhouette),
        inked(path(lit, 'fill="url(#nodeLit)"'), path(shade, 'fill="url(#nodeShade)"'), path(cap_top, f'fill="{BLUSH}"')),
        dark(lines),
        bright(glints),
        door(b, -55, 18, 50, 2.4, 2),
        path(silhouette, f'fill="url(#nodeScan)" stroke="{GLINT}" stroke-width="1.2" stroke-opacity="0.75"'),
        antenna(mast, to(num(tip, "cx"), num(tip, "cy"))),
        path(cone, 'fill="url(#cone)" opacity="0.7"'),
        stroke(cone_edges, CYAN, 1.8, ' stroke-dasharray="5 3.5" opacity="0.9"'),
        path(visor, f'fill="{OUT}" stroke="{GLINT}" stroke-width="2.2"'),
        ellipse(ex, ey, *size(ring, "rx", "ry"), f'fill="none" stroke="{IRIS}" stroke-width="2"'),
        circle(ex, ey, *size(iris, "r"), f'fill="{IRIS}"'),
        ellipse(ex, ey, *size(pupil, "rx", "ry"), f'fill="{OUT}"'),
        circle(gx, gy, 1.4, 'fill="#fff"'),
    )


RIM, ROOF, CURB_TOP, PYLON, BEAM, TANK = 11, 26, 29, 17, 66, (8, -36)


def mouth(b, r=RIM, z=CURB_TOP):
    return route(*octagon(b.cu, b.cv, r * b.s, z * b.s), close=True)


def girder(b, a, t, z0, z1, front=LEDGE):
    ends = lambda d, z: ((-a + d, a + d, z), (a + d, -a + d, z))
    (fl, fr), (bl, br) = ends(-t, z1), ends(t, z1)
    return b.poly(*ends(-t, z0), fr, br, bl, fl), path(b.poly(*ends(-t, z0), fr, fl), f'fill="{front}"') + path(b.poly(fl, fr, br, bl), f'fill="{BLUSH}"')


def wellhouse(b, w=4):
    s = b.s
    walls = b.box(-24, 24, -24, 24, 0, ROOF)
    lip, coping = tier(b.cu, b.cv, 15 * s, ROOF * s, CURB_TOP * s, LEDGE, 5)
    posts = [(u, v, b.box(u - w, u + w, v - w, v + w, ROOF, BEAM)) for u, v in ((-PYLON, PYLON), (PYLON, -PYLON))]
    beam, girders = girder(b, PYLON + 6, 4, BEAM, BEAM + 7)
    house, cap = b.box(-7, 7, -7, 7, BEAM + 7, BEAM + 19), b.box(-9, 9, -9, 9, BEAM + 19, BEAM + 22)
    mast, tip = b.mast(0, 0, BEAM + 22, 20, [(11, 5)])
    tu, tv = TANK[::-1] if b.mirror else TANK
    T = B(b.cu + tu * s, b.cv + tv * s, s)
    tank = [tier(T.cu, T.cv, r * s, z0 * s, z1 * s, top, 0) for r, z0, z1, top in ((8, 0, 30, BLUSH), (6, 30, 34, LEDGE))]
    west, south = b.facing(dark, bright)
    return (
        outline(walls["hull"]),
        inked(faces(walls)),
        door(b, -24, 6, 17),
        windows(b, ((-24, 20), (-24, 10), 10, 18), ((-24, -10), (-24, -20), 10, 18)),
        fill(b.wall((-18, -24), (-2, -24), 8, 21)),
        south("".join(b.line((-16, -24, z), (-4, -24, z)) for z in (11, 14, 17)), 1.6),
        west(b.line((-24, 24, 22), (-24, -24, 22))),
        scan(walls),
        coping, scan({"hull": lip}),
        path(mouth(b), f'fill="{OUT}" stroke="{OUT}" stroke-width="2.6"'),
        g('clip-path="url(#wellMouth)"', stroke("".join(mouth(b, r, CURB_TOP - d) for r, d in ((9, 8), (7, 16), (5, 24))), CYAN, 1, ' opacity="0.45"')),
        stroke(mouth(b, RIM + 0.8), GLINT, 1.2, ' opacity="0.75"'),
        cable(b.line((0, 0, BEAM), (0, 0, CURB_TOP + 1)), 4),
        outline("".join([box["hull"] for *_, box in posts] + [beam, house["hull"], cap["hull"]])),
        *(inked(faces(box)) + "".join(f(d) for f, d in zip((west, south), bands(b, u - w, u + w, v - w, v + w, (38, 50)))) + scan(box) for u, v, box in posts),
        inked(girders), scan({"hull": beam}),
        bright(b.line((-PYLON - 7, PYLON - 1, BEAM + 3.5), (PYLON - 1, -PYLON - 7, BEAM + 3.5)), 1.6, ' stroke-dasharray="3 2"'),
        inked(faces(house)),
        windows(b, *strip(-7, 7, -7, 7, BEAM + 11, BEAM + 15)),
        scan(house),
        inked(faces(cap)), scan(cap),
        antenna(mast, tip, 3),
        cable("".join(b.line((tu, tv + 7, z), (tu, -24, z)) for z in (10, 20)), 6),
        outline("".join(hull for hull, _ in tank)),
        *(markup + scan({"hull": hull}) for hull, markup in tank),
        bright(T.line((-5.6, -5.6, 5), (-5.6, -5.6, 26)), 1.6, ' stroke-dasharray="3 2"'),
    )


def abyss(b):
    x, y = b.p(0, 0, CURB_TOP)
    tether = b.line((0, 0, BEAM), (0, 0, CURB_TOP + 1))
    pit = f'<clipPath id="wellMouth"><path d="{mouth(b)}"/></clipPath>'
    return pit, g('class="well"',
        g('class="blackwall" clip-path="url(#wellMouth)"', ellipse(x, y + 3 * b.s, RIM * 1.3 * b.s, RIM * 0.75 * b.s, 'fill="url(#abyss)"')),
        g('fill="none" style="--travel: -8"', stroke(tether, GLINT, 1.6, ' class="tether" stroke-linecap="round" stroke-dasharray="2 6"')),
    )


PLAZA = 56


def hexes(x, y, r):
    cell = lambda cx, cy: "M" + "L".join(f"{n(cx + r * math.sin(a))} {n(cy - r * math.cos(a))}" for a in (math.radians(60 * i) for i in range(6))) + "Z"
    w = r * math.sqrt(3) / 2
    return path(cell(x, y - r * 0.75) + cell(x - w, y + r * 0.75) + cell(x + w, y + r * 0.75), f'fill="{DEEP}" fill-opacity="0.6" stroke="{GLINT}" stroke-width="1.6"') + circle(x, y - r * 0.75, r * 0.22, f'fill="{RED}"')


def gatehouse(b, a=45, T=11, t=9, H=74, W=50, door=13, arch=28):
    gate, faces_gate = girder(b, a, t, 0, W, "url(#nodeLit)")
    steps = [girder(b, half, t + 2 * k, W + 6 * (k - 1), W + 6 * k, "url(#nodeLit)") for k, half in ((1, 24), (2, 14))]
    front = lambda x, z, d=t: (x - d, -x - d, z)
    passage = b.poly(front(-door, 0), front(door, 0), front(door, arch), front(-door, arch))
    ice = "".join(b.line(front(-door + 2, z), front(door - 2, z)) for z in (8, 15, 22))
    west, south = b.facing(dark, bright)
    parts = [
        footing(b, PLAZA, PLAZA),
        stroke(b.poly((-48, -48), (48, -48), (48, 48), (-48, 48)), CYAN, 1.6, ' stroke-dasharray="6 4" opacity="0.6"'),
        outline(gate + "".join(hull for hull, _ in steps)),
        inked(faces_gate),
        path(passage, f'fill="{OUT}" stroke="{OUT}" stroke-width="2"'),
        bright(ice, 1.6, ' stroke-dasharray="3 2.4"'),
        stroke(b.line(front(-door, 0), front(-door, arch), front(door, arch), front(door, 0)), GLINT, 1.8),
        windows(b, (front(-a + 4, 0)[:2], front(-20, 0)[:2], 30, 36), (front(20, 0)[:2], front(a - 4, 0)[:2], 30, 36), (front(-a + 4, 0)[:2], front(-20, 0)[:2], 14, 20), (front(20, 0)[:2], front(a - 4, 0)[:2], 14, 20)),
        hexes(*b.p(*front(0, arch + 11)), 5.2 * b.s),
        scan({"hull": gate}),
        *(inked(markup) + scan({"hull": hull}) for hull, markup in steps),
    ]
    for u, v in ((-a, a), (a, -a)):
        tower, cap = b.box(u - T, u + T, v - T, v + T, 0, H), b.box(u - T - 2, u + T + 2, v - T - 2, v + T + 2, H, H + 5)
        mast, tip = b.mast(u, v, H + 5, 16, [(9, 5)])
        parts += [
            outline(tower["hull"] + cap["hull"]),
            inked(faces(tower), faces(cap)),
            west(bands(b, u - T, u + T, v - T, v + T, (16, 30, 44))[0]),
            south(mullions(b, (u - 5, u, u + 5), v - T, 4, H - 14), 1.4),
            windows(b, *strip(u - T, u + T, v - T, v + T, H - 12, H - 6)),
            scan(tower), scan(cap),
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
        scan(pylon),
        solid(cap, edge=5),
        antenna(mast, tip, 2.6),
    )


def lamp(spot, height=36, arm=(0, 0), r=4.6):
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
    return spot, (
        shadow(bx, by, r),
        cable(f"M{n(bx)} {n(by)}V{n(y)}"),
        g(f'fill="{OUT}" stroke="{OUT}" stroke-width="5"', *(circle(*p, "") for *p, _ in puffs)),
        *(circle(*p, f'fill="url(#{key})"') for *p, key in puffs),
        g('fill="url(#nodeScan)" opacity="0.6"', *(circle(*p, "") for *p, _ in puffs)),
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
        path(left, 'fill="url(#nodeLit)"'),
        path(right, 'fill="url(#nodeShade)"'),
        path(left + right, 'fill="url(#nodeScan)" opacity="0.6"'),
    )


def tuft(spot, h=10):
    x, y = at(*spot)
    blades = "".join(f"M{n(x)} {n(y)}Q{n(x + dx * 0.2)} {n(y - h * 0.6)} {n(x + dx)} {n(y - h + abs(dx) * 0.5)}" for dx in (-6, -3, 0, 3, 6))
    return spot, (stroke(blades, OUT, 3, ' stroke-linecap="round"'), stroke(blades, "url(#nodeLit)", 1.2, ' stroke-linecap="round"'))


def shrub(spot, r=5):
    return tree(spot, r, r * 0.4)


def planter(spot, r=7):
    box = B(*spot, 1).box(-r, r, -r, r, 0, 5)
    return [(spot, (solid(box, edge=4, top=LEDGE), scan(box))), tree(spot)]


def bollard(spot):
    return lamp(spot, 9, r=2.8)


def bed(side, t0, t1, o, gap=14, half=4):
    (u0, v0), (u1, v1) = along(side, t1, o - half), along(side, t0, o + half)
    box = B(0, 0, 1).box(u0, u1, v0, v1, 0, 1.5)
    return [((u1, v1), (solid(box, edge=3, top=DEEP), scan(box))), *((tuft if k % 2 else bollard)(along(side, t, o)) for k, t in enumerate(range(t0 + gap // 2, t1 - 4, gap))), cypress(along(side, t1 + 8, o))]


def data_wall(a, c, height=20, step=36):
    w = B(0, 0, 1)
    span = abs(c[0] - a[0]) + abs(c[1] - a[1])
    posts = [toward(a, c, d) for d in range(0, int(span), step)] + [c]
    panel = w.wall(a, c, 0, height)
    return (
        path(panel, f'fill="{CYAN}" fill-opacity="0.08"'),
        path(panel, 'fill="url(#nodeScan)" opacity="0.5"'),
        bright(w.line((*a, height / 2), (*c, height / 2)), 1.2, ' stroke-dasharray="4 3"'),
        cable(w.line((*a, height), (*c, height))),
        *(solid(w.box(u - 2.5, u + 2.5, v - 2.5, v + 2.5, 0, height + 4), edge=5) for u, v in posts),
    )


def octagon(cu, cv, r, z=0):
    return [(cu + r * math.cos(a), cv + r * math.sin(a), z) for a in (math.radians(22.5 + 45 * i) for i in range(8))]


def tier(cu, cv, r, z0, z1, top=BLUSH, edge=6):
    lo, hi = octagon(cu, cv, r, z0), octagon(cu, cv, r, z1)
    hull = route(*hi[6:], *hi[:4], *lo[3:7], close=True)
    faces = zip((route(lo[i], lo[i + 1], hi[i + 1], hi[i], close=True) for i in (3, 4, 5)), ("url(#nodeLit)", LEDGE, "url(#nodeShade)"))
    return hull, (outline(hull, edge) if edge else "") + inked(*(path(d, f'fill="{fill}"') for d, fill in faces), path(route(*hi, close=True), f'fill="{top}"'))


def burst(cu, cv, r0, r1, rays, z=0):
    return "".join(route(*((cu + s * math.cos(a), cv + s * math.sin(a), z) for s in (r0, r1))) for a in (2 * math.pi * i / rays for i in range(rays)))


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


GU, LANE, WALK = 250, 8, 6
G = B(GU, GU)
REACH = PLAZA * G.s
HORIZON = at(GU + REACH, GU + REACH)[1] - 12
CELL, FAR, WALL, FADE = 2 * REACH / 3, 2400, 320, 300
ROAD, SLOTS = 2 * LANE, (180, 330, 480)
CURB = 2 - ROAD - WALK
WELLSPOT, SQUARE, VERGE = 41, 62, -ROAD - 10


def flip(side, point):
    return point[::-1] if side else point


def along(side, t, off=0):
    return flip(side, (GU - REACH - t, GU + off))


def site(node, draw, side, slot, size, s=0.96, front="u"):
    mirror = (front == "u") != side
    depth, span = (r * s for r in (size if mirror != side else size[::-1]))
    return node, draw, side, slot, (depth, span), B(*along(side, SLOTS[slot], CURB - depth), s, mirror)


NODES = [site(*plot) for plot in (
    ("command", command, 0, 0, (44, 44)),
    ("watchtower", watchtower, 0, 2, (68, 68), 0.5),
    ("depot", depot, 1, 0, (58, 37), 0.96, "v"),
    ("academy", academy, 1, 2, (40, 40)),
)]
WELL = B(WELLSPOT, WELLSPOT, 1)
SUBNODES = [("wellhouse", wellhouse, "watchtower", WELL)]
HOST = {node: (side, b) for node, _, side, _, _, b in NODES}
SITES = [(node, draw, side, b) for node, draw, side, _, _, b in NODES] + [(node, draw, HOST[host][0], b) for node, draw, host, b in SUBNODES]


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


def offset(side, slot):
    mates = sorted(other for _, _, near, other, _, _ in NODES if near == side)
    return LANE * (2 * mates.index(slot) - len(mates) + 1) / max(len(mates) - 1, 1)


def lane(side, off, inset, b):
    cu, cv = flip(side, (b.cu, b.cv))
    return [flip(side, q) for q in ((GU, GU), (GU, GU + off), (cu + inset, GU + off), (cu + inset, cv + inset), (cu, cv))]


def walkway(side, b):
    lo, hi = q0 + WALK / 2, q1 - WALK / 2
    start, (cu, cv) = flip(side, tuple(min(max(c, lo), hi) for c in (b.cu, b.cv))), flip(side, (b.cu, b.cv))
    return [flip(side, q) for q in dict.fromkeys((start, (cu, start[1]), (cu, cv)))]


def branch(side, host, b):
    out = walkway(side, host)[::-1]
    (su, _), (wu, wv) = flip(side, out[-1]), flip(side, (b.cu, b.cv))
    return [*out, flip(side, (su, wv)), flip(side, (wu, wv))]


def link(index, node, points, own=None):
    corners = [at(*q) for q in points]
    travel = sum(math.dist(p, q) for p, q in zip(corners, corners[1:]))
    use = lambda key, attrs: f'<use href="#{key}-{node}" {attrs}/>'
    return (
        f'<path id="lane-{node}" d="{route(*points)}"/>' + (f'<path id="own-{node}" d="{route(*own)}"/>' if own else ""),
        g(f'class="link" data-node="{node}" color="{DIM}" style="--travel: -{n(travel)}; --lag: {index}"',
            use("own" if own else "lane", 'class="core" stroke="currentColor" stroke-width="3"'),
            use("lane", 'class="pulse" stroke="#fff" stroke-width="3" stroke-linecap="butt" stroke-dasharray="24 9999" stroke-dashoffset="24"'),
        ),
    )


def halo(node, b, markup, pad=10, arm=18):
    pts = points(markup)
    xs, ys = zip(*pts)
    x0, y0, x1, y1 = min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad
    lock = "".join(f"M{n(x + sx * arm)} {n(y)}H{n(x)}V{n(y + sy * arm)}" for x, y, sx, sy in ((x0, y0, 1, 1), (x1, y0, -1, 1), (x1, y1, -1, -1), (x0, y1, 1, -1)))
    tip = min(pts, key=lambda p: p[1])
    return g(f'class="halo" data-node="{node}" data-tip="{n(tip[0])} {n(tip[1])}"',
        path("M" + "L".join(f"{n(x)} {n(y)}" for x, y in convex(pts)) + "Z", 'class="hit" fill="none" pointer-events="all"'),
        path(lock, 'class="lock" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" opacity="0"'),
    )


def band(points, half):
    steps = [tuple((c > a) - (c < a) for a, c in zip(p, q)) for p, q in zip(points, points[1:])]
    miters = [(-a[1] - (a != c) * c[1], a[0] + (a != c) * c[0]) for a, c in zip([steps[0], *steps], [*steps, steps[-1]])]
    left, right = zip(*(((u + half * du, v + half * dv), (u - half * du, v - half * dv)) for (u, v), (du, dv) in zip(points, miters)))
    return route(*left, *right[::-1], close=True)


def walks():
    for _, _, side, b in SITES:
        if len(points := walkway(side, b)) > 1:
            yield points


def edging(lo, hi, off=10):
    for side in (0, 1):
        far = min((flip(side, (b.cu, b.cv))[0] for _, _, near, _, _, b in NODES if near == side), default=lo) + 14
        if far < lo - 30:
            yield from bed(side, int(GU - REACH - lo) + 24, int(GU - REACH - far), hi - GU - off)


def clear(t, margin=12):
    return all(abs(t - SLOTS[slot]) > span + margin for _, _, _, slot, (_, span), _ in NODES)


def glow(spot, rx):
    return ellipse(*at(*spot), rx, rx / 2, 'fill="url(#pool)"')


def square(lo, hi):
    return route((hi, hi), (lo, hi), (lo, lo), (hi, lo), close=True)


def grounds(lamps, mesh=CELL / 3, near=-450):
    spans = [(along(side, 0), along(side, FAR)) for side in (0, 1)]
    lawn = GU + REACH
    grass = "".join(route((near, t), (lawn, t)) + route((t, near), (t, lawn)) for t in (lawn - i * mesh for i in range(int((lawn - near) / mesh) + 1)))
    paved = [square(q0, q1), square(c0, c1), *(band(points, WALK / 2) for points in walks()), *(band(span, ROAD + WALK) for span in spans)]
    return (
        path(square(near, lawn), 'fill="#0f3440" fill-opacity="0.55"'),
        path(grass, f'fill="none" stroke="{DIM}" stroke-opacity="0.3" vector-effect="non-scaling-stroke"'),
        stroke("".join(paved), DIM, 3),
        *(path(d, f'fill="{PAVE}" fill-rule="evenodd"') for d in paved),
        stroke(square(q0 + WALK, q1 - WALK) + square(c0 + WALK, c1 - WALK), CYAN, 1.2, ' stroke-dasharray="6 4" opacity="0.35"'),
        seal(*((c0 + c1) / 2,) * 2),
        glow((WELLSPOT, WELLSPOT), 110),
        path("".join(band(span, ROAD) for span in spans), f'fill="#0f1b2a" stroke="{DIM}" stroke-width="1.5"'),
        stroke("".join(route(*span) for span in spans), CYAN, 1.2, ' stroke-dasharray="9 11" opacity="0.3"'),
        *(glow(along(side, t, LANE), 26) for side in (0, 1) for t in lamps),
    )


def fog(u, v):
    return 0.95 - 0.5 * min(max((u + v) / 560, 0), 1)


def lattice():
    base, k = GU - REACH, int(FAR / CELL)
    return "".join(route((t, GU - FAR), (t, GU + FAR)) + route((GU - FAR, t), (GU + FAR, t)) for t in (base + i * CELL for i in range(-k, k + 1)))


def blackwall():
    bars = "".join(f'<rect x="{OX - FAR}" y="{n(HORIZON - WALL)}" width="{2 * FAR}" height="{WALL + 2}" fill="url(#{key})"/>' for key in ("bars5", "bars23", "bars37"))
    return g('class="blackwall" mask="url(#wallSides)"', g('mask="url(#wallRise)"', bars, f'<path d="M{OX - FAR} {n(HORIZON)}H{OX + FAR}" stroke="{RED}"/>'))


def bars(key, width, bar, opacity=1):
    return f'<pattern id="{key}" width="{width}" height="8" patternUnits="userSpaceOnUse"><rect width="{bar}" height="8" fill="{RED}" fill-opacity="{opacity}"/></pattern>'


def fade(key, attrs, *stops):
    return f'<{key} {attrs}>' + "".join(f'<stop offset="{o}" stop-color="#fff" stop-opacity="{a}"/>' for o, a in stops) + f"</{key}>"


def mask(key, gradient, top, height):
    return f'<mask id="{key}" maskUnits="userSpaceOnUse" x="{OX - FAR}" y="{n(top)}" width="{2 * FAR}" height="{n(height)}"><rect x="{OX - FAR}" y="{n(top)}" width="{2 * FAR}" height="{n(height)}" fill="url(#{gradient})"/></mask>'


q0, q1 = WELLSPOT - SQUARE, WELLSPOT + SQUARE
c0, c1 = q1 - 8, GU - REACH + 8
LANES = {node: lane(side, offset(side, slot), min(size) - 8, b) for node, _, side, slot, size, b in NODES}
links = [link(index, node, points) for index, (node, points) in enumerate(LANES.items())]
links += [link(len(NODES) + index, node, [*LANES[host], *own[1:]], own) for index, (node, host, own) in enumerate((node, host, branch(*HOST[host], b)) for node, _, host, b in SUBNODES)]
buildings = [(node, b, "".join(draw(b))) for node, draw, _, b in SITES]
pit, well = abyss(WELL)
home = "".join(gatehouse(G))
access = "".join(g('class="access-point" opacity="0.6" stroke-linejoin="round"', *access_point(B(*along(side, sum(SLOTS[:2]) / 2, REACH + 36)))) for side in (0, 1))
core = access + home + "".join(markup for *_, markup in buildings) + "".join(group for _, group in links)
xs, ys = zip(*points(core), *(at(u, v) for u in (q0, q1) for v in (q0, q1)))
half = max(OX - min(xs), max(xs) - OX) + 6
x, y = OX - half, math.floor(min(ys) - 6)
w, h = 2 * half, math.ceil(max(ys) + 6) - y
reach, edge = int(OX - REACH - x), x - FADE - OX + GU + REACH
inside = lambda side, t, off: x + 12 <= at(*along(side, t, off))[0] <= x + w - 12
lamps = [t for t in range(32, reach, 64) if inside(0, t, ROAD + 4)]
scenery = [(shrub if i % 2 else palm)(along(side, t, VERGE)) for side in (0, 1) for i, t in enumerate(range(40, reach, 28)) if clear(t) and inside(side, t, VERGE)]
scenery += [lamp(along(side, t, ROAD + 4), 36, flip(side, (0, -12))) for side in (0, 1) for t in lamps]
scenery += [mass for spot in ((q0 + 10, q1 - 10), (q1 - 10, q0 + 10)) for mass in planter(spot)] + [*edging(q0 + WALK / 2, q1 - WALK / 2)]
masses = [((GU, GU), g('class="home" stroke-linejoin="round"', home))]
masses += [((b.cu, b.cv), g(f'class="building" data-node="{node}" stroke-linejoin="round"', markup)) for node, b, markup in buildings]
masses += [(spot, g(f'opacity="{n(fog(*spot))}" stroke-linejoin="round"', *markup)) for spot, markup in scenery]
walls = g('class="data-wall" mask="url(#reach)" stroke-linejoin="round"', *data_wall((GU - REACH, GU + REACH), (edge, GU + REACH)), *data_wall((GU + REACH, GU - REACH), (GU + REACH, edge)))
art = access + walls + "".join(markup for _, markup in sorted(masses, key=lambda item: -sum(item[0])))
halos = "".join(halo(node, b, markup) for node, b, markup in buildings)

svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="{n(x)} {y} {n(w)} {h}" preserveAspectRatio="xMidYMax">
  <defs>
    <linearGradient id="nodeLit" gradientUnits="userSpaceOnUse" x1="450" y1="{y}" x2="450" y2="{y + h}"><stop offset="0" stop-color="#d3b3ba"/><stop offset="0.3" stop-color="{STEEL}"/><stop offset="0.75" stop-color="#2fd6e4"/><stop offset="1" stop-color="#45bfca"/></linearGradient>
    <linearGradient id="nodeShade" gradientUnits="userSpaceOnUse" x1="450" y1="{y}" x2="450" y2="{y + h}"><stop offset="0" stop-color="#6a4b55"/><stop offset="0.35" stop-color="#2f6068"/><stop offset="1" stop-color="{DEEP}"/></linearGradient>
    <radialGradient id="pool"><stop offset="0" stop-color="#5fb8ff" stop-opacity="0.45"/><stop offset="1" stop-color="#5fb8ff" stop-opacity="0"/></radialGradient>
    <radialGradient id="lampGlow"><stop offset="0" stop-color="#fff" stop-opacity="0.8"/><stop offset="1" stop-color="{CYAN}" stop-opacity="0"/></radialGradient>
    <linearGradient id="cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{CYAN}" stop-opacity="0.5"/><stop offset="1" stop-color="{IRIS}" stop-opacity="0.06"/></linearGradient>
    <radialGradient id="abyss"><stop offset="0" stop-color="{RED}" stop-opacity="0.95"/><stop offset="0.55" stop-color="{RED}" stop-opacity="0.4"/><stop offset="1" stop-color="{RED}" stop-opacity="0"/></radialGradient>
    {pit}
    <pattern id="nodeScan" width="900" height="20" patternUnits="userSpaceOnUse"><rect y="3" width="900" height="8" fill="#e5868c" opacity="0.28"/><path d="M0 2H900M0 12H900" stroke="#0f5a63" stroke-width="1.4" stroke-opacity="0.35"/></pattern>
    <filter id="projection" filterUnits="userSpaceOnUse" x="{n(x - FADE)}" y="{y}" width="{n(w + 2 * FADE)}" height="{h + FADE}" color-interpolation-filters="sRGB"><feColorMatrix values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0"/><feComponentTransfer><feFuncR type="linear" slope="1.1"/><feFuncG type="linear" slope="1.1"/><feFuncB type="linear" slope="1.1"/></feComponentTransfer><feColorMatrix values="0.393 0.769 0.189 0 0 0.349 0.686 0.168 0 0 0.272 0.534 0.131 0 0 0 0 0 1 0"/><feColorMatrix type="hueRotate" values="165"/><feColorMatrix type="saturate" values="4"/></filter>
    {bars("bars5", 5, 1)}{bars("bars23", 23, 9, 0.1)}{bars("bars37", 37, 14, 0.1)}
    {fade("linearGradient", f'id="sides" gradientUnits="userSpaceOnUse" x1="{OX - FAR}" y1="0" x2="{OX + FAR}" y2="0"', (0.27, 0), (0.41, 0.35), (0.467, 1), (0.533, 1), (0.59, 0.35), (0.73, 0))}
    {fade("linearGradient", f'id="rise" gradientUnits="userSpaceOnUse" x1="0" y1="{n(HORIZON - WALL)}" x2="0" y2="{n(HORIZON)}"', (0, 0), (1, 1))}
    {fade("radialGradient", f'id="glow" gradientUnits="userSpaceOnUse" cx="{OX}" cy="{n(HORIZON)}" r="1100" gradientTransform="matrix(1 0 0 0.55 0 {n(HORIZON * 0.45)})"', (0, 1), (0.4, 0.7), (1, 0))}
    {fade("linearGradient", f'id="outskirts" gradientUnits="userSpaceOnUse" x1="{n(x - FADE)}" y1="0" x2="{n(x + w + FADE)}" y2="0"', (0, 0), (round(FADE / (w + 2 * FADE), 3), 1), (round(1 - FADE / (w + 2 * FADE), 3), 1), (1, 0))}
    {mask("wallSides", "sides", HORIZON - WALL, WALL + 4)}{mask("wallRise", "rise", HORIZON - WALL, WALL + 4)}{mask("floor", "glow", HORIZON, FAR)}{mask("reach", "outskirts", HORIZON - 40, FAR)}
    {"".join(lane for lane, _ in links)}
  </defs>
  {blackwall()}
  <g class="floor" mask="url(#floor)" fill="none" stroke="{DIM}" opacity="0.5">{path(lattice(), 'vector-effect="non-scaling-stroke"')}</g>
  <g class="grounds" mask="url(#floor)">{"".join(grounds(lamps))}</g>
  <g class="links" fill="none" stroke-linecap="round" stroke-linejoin="round">{"".join(group for _, group in links)}</g>
  <g filter="url(#projection)">{art}</g>
  {well}
  <g class="halos">{halos}</g>
</svg>
"""

open(OUT_FILE, "w", encoding="utf-8", newline="\n").write(svg)
