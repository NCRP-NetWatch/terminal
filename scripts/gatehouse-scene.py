import math, re
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT_FILE = ROOT / "assets/brand/gatehouse.svg"
OX, OY = 450, 620
OUT, DIM, PAVE, RED, LEDGE = "#2a0407", "#2570d4", "#1d3a52", "#f75049", "#2f7f88"
CYAN, TEAL, STEEL, GLINT, BLUSH, DEEP, BULB, IRIS = "#8ff0f7", "#5fdbe6", "#7cc3cb", "#eafafb", "#f0d3d7", "#14525b", "#f6dfe0", "#27dfee"
NS = {"s": "http://www.w3.org/2000/svg"}
BADGES = [ET.parse(ROOT / f"assets/badges/{name}.svg").getroot() for name in ("gateway", "rank-badge")]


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


def solid(*boxes, edge=8, top=BLUSH):
    return outline("".join(b["hull"] for b in boxes), edge) + g(f'stroke="{OUT}" stroke-width="2.6"', faces(*boxes, top=top))


def scan(*boxes):
    return path("".join(b["hull"] for b in boxes), f'fill="url(#nodeScan)" stroke="{GLINT}" stroke-width="1.2" stroke-opacity="0.75"')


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
    return g(f'stroke="{OUT}" stroke-width="2.6"', path(side, f'fill="{DEEP}"'), path(top, f'fill="{LEDGE}"'))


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
        g(f'stroke="{OUT}" stroke-width="2.6"', faces(pod), path(lit, 'fill="url(#nodeLit)"'), path(shade, 'fill="url(#nodeShade)"')),
        dark(lines),
        bright(glints),
        fill(sky + b.wall((-38, 10), (-38, -10), 0, 11)),
        bright(b.line((-r(121), r(121) - 4, 121), (-r(121), -r(121) + 2, 121)) + b.line((-r(121) + 2, -r(121), 121), (r(121) - 4, -r(121), 121)), 2.2, ' stroke-dasharray="4 3"'),
        stroke(frame, GLINT, 1.6),
        scan({"hull": hull}),
        solid(deck, cap),
        windows(b, ((-14, 11), (-14, -11), 156, 163), ((-11, -14), (11, -14), 156, 163)),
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


def schoolhouse(b):
    R, H = 37, 166
    cage = b.box(-R, R, -R, R, 0, H)
    ped = b.box(-16, 16, -16, 16, 0, 6)
    core = b.box(-12, 12, -12, 12, 6, 44)
    emitter = b.box(-5, 5, -5, 5, 150, 162)
    back = b.line((-R, R, 0), (R, R, 0), (R, -R, 0)) + b.line((R, R, 0), (R, R, H))
    grid = "".join(b.line((t, -R, 0), (t, R, 0)) + b.line((-R, t, 0), (R, t, 0)) for t in (-18.5, 0, 18.5))
    tri = b.line((-12, -12, 6), (-R, -R, 0)) + b.line((-12, 12, 6), (-R, R, 0)) + b.line((12, -12, 6), (R, -R, 0))
    cone = b.poly((0, 0, 150), (-12, 12, 44), (-12, -12, 44), (12, -12, 44))
    frame = b.line((-R, R, 0), (-R, R, H)) + b.line((-R, -R, 0), (-R, -R, H)) + b.line((R, -R, 0), (R, -R, H)) + b.line((-R, R, 83), (-R, -R, 83), (R, -R, 83)) + cage["top"]
    beams = b.line((-R, -R, H), (0, 0, H)) + b.line((-R, R, H), (R, -R, H))
    brackets = b.line((-41, 31, 0), (-41, 41, 0), (-31, 41, 0)) + b.line((-41, -31, 0), (-41, -41, 0), (-31, -41, 0)) + b.line((31, -41, 0), (41, -41, 0), (41, -31, 0))
    lx, ly = b.p(0, 0, 150)
    return (
        footing(b, 44, 44),
        stroke(brackets, GLINT, 2.2),
        stroke(grid, CYAN, 1, ' opacity="0.45"'),
        stroke(back, TEAL, 1.6, ' stroke-dasharray="5 4" opacity="0.7"'),
        stroke(tri, CYAN, 1.6, ' stroke-dasharray="4 3"'),
        solid(ped, core),
        bright(b.line((-12, 12, 30), (-12, -12, 30), (12, -12, 30))),
        scan(core),
        path(cone, 'fill="url(#cone)"'),
        path(cage["left"] + cage["right"], f'fill="{CYAN}" fill-opacity="0.1"'),
        path(cage["top"], f'fill="{BLUSH}" fill-opacity="0.16"'),
        path(cage["left"] + cage["right"] + cage["top"], 'fill="url(#nodeScan)" opacity="0.5"'),
        outline(beams, 2.4),
        solid(emitter),
        circle(lx, ly, 2.6, f'fill="{IRIS}" stroke="{OUT}" stroke-width="1.4"'),
        outline(cage["hull"]),
        cable(frame, 6),
        stroke(cage["hull"], GLINT, 1.2, ' stroke-opacity="0.75"'),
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
        g(f'stroke="{OUT}" stroke-width="2.6"', path(lit, 'fill="url(#nodeLit)"'), path(shade, 'fill="url(#nodeShade)"'), path(cap_top, f'fill="{BLUSH}"')),
        dark(lines),
        bright(glints),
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


PLAZA = 56


def gatehouse(b):
    keep = b.box(-28, 28, -28, 28, 0, 46)
    hexagon = b.poly(*((13 * math.cos(math.radians(a)), 13 * math.sin(math.radians(a)), 46) for a in range(15, 375, 60)))
    gate = b.wall((-28, -17), (-28, -28), 0, 26) + b.wall((-28, -28), (-17, -28), 0, 26)
    ice = "".join(b.line((-28, -17, z), (-28, -28, z), (-17, -28, z)) for z in (6, 12, 18))
    parts = [
        footing(b, PLAZA, PLAZA),
        stroke(b.poly((-48, -48), (48, -48), (48, 48), (-48, 48)), CYAN, 1.6, ' stroke-dasharray="6 4" opacity="0.6"'),
        solid(keep),
        windows(b, ((-28, 24), (-28, -13), 33, 38), ((-13, -28), (24, -28), 33, 38)),
        path(hexagon, f'fill="{DEEP}" fill-opacity="0.35" stroke="{TEAL}" stroke-width="1.8"'),
        scan(keep),
        fill(gate),
        bright(ice, 1.6, ' stroke-dasharray="3 2.4"'),
        stroke(b.line((-28, -17, 26), (-28, -28, 26), (-17, -28, 26)), GLINT, 1.6),
    ]
    for u0, u1, v0, v1 in ((-25, -13, 13, 25), (13, 25, -25, -13)):
        body = b.box(u0, u1, v0, v1, 46, 74)
        mast, tip = b.mast((u0 + u1) / 2, (v0 + v1) / 2, 79, 16, [(9, 5)])
        parts += [
            solid(body, edge=6),
            fill(b.wall((u0, v1 - 2), (u0, v0 + 2), 61, 66) + b.wall((u0 + 2, v0), (u1 - 2, v0), 61, 66)),
            scan(body),
            solid(b.box(u0 - 2, u1 + 2, v0 - 2, v1 + 2, 74, 79), edge=5),
            antenna(mast, tip, 2.8),
        ]
    return parts


def access_point(b):
    pylon, cap = b.box(-5, 5, -5, 5, 0, 36), b.box(-7, 7, -7, 7, 36, 40)
    mast, tip = b.mast(0, 0, 40, 12, [(6, 4)])
    return (
        footing(b, 12, 12),
        solid(pylon, edge=6),
        windows(b, ((-5, 4), (-5, -4), 22, 30), ((-4, -5), (4, -5), 22, 30)),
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


def hedge(a, c, gap=3.5, chunk=6, r=4.5, rise=3):
    count = max(1, round(math.dist(a, c) / gap))
    spots = sorted((tuple(p + (q - p) * i / count for p, q in zip(a, c)) for i in range(count + 1)), key=lambda spot: -sum(spot))
    beads = f' stroke-linecap="round" stroke-dasharray="0 {math.dist(at(*a), at(*c)) / count * 0.999:.3f}"'
    rows = lambda part, *zs: "".join(route((*part[0], z), (*part[-1], z)) for z in zs)
    parts = [spots[i:i + chunk + 1] for i in range(0, count, chunk)]
    return [(spots[0], (stroke(rows(spots, 0), "#000", r, f' opacity="0.35" stroke-linecap="round" transform="translate({n(r * 0.35)} 0)"'), stroke(rows(spots, rise, rise + 2.5), OUT, 2 * r + 4, beads)))] + [
        (part[len(part) // 2], stroke(rows(part, rise), "url(#nodeShade)", 2 * r, beads) + stroke(rows(part, rise + 2.5), "url(#nodeLit)", 2 * r, beads) + stroke(rows(part, rise, rise + 2.5), "url(#nodeScan)", 2 * r, beads + ' opacity="0.6"'))
        for part in parts
    ]


def shrub(spot, r=5):
    return tree(spot, r, r * 0.4)


def plinth(spot, ru, rv, h, mirror=False):
    box = B(*spot, 1, mirror).box(-ru, ru, -rv, rv, 0, h)
    return spot, (solid(box, edge=4, top=LEDGE), scan(box))


def planter(spot, r=7):
    return [plinth(spot, r, r, 5), tree(spot)]


def bench(side, spot, across=False):
    return plinth(spot, 6, 1.6, 3, side != across)


def bollard(spot):
    return lamp(spot, 9, r=2.8)


def lot(side, t0, t1, o0, o1):
    (u0, v0), (u1, v1) = along(side, t1, o0), along(side, t0, o1)
    return u0, u1, v0, v1


def water(side, t0, t1, o0, o1, rim=3):
    u0, u1, v0, v1 = lot(side, t0, t1, o0, o1)
    b, um, vm = B(0, 0, 1), (u0 + u1) / 2, (v0 + v1) / 2
    sheet = b.poly(*((u, v, rim) for u, v in ((u0 + 2, v0 + 2), (u1 - 2, v0 + 2), (u1 - 2, v1 - 2), (u0 + 2, v1 - 2))))
    a, c = ((u0 + 8, vm), (u1 - 8, vm)) if u1 - u0 > v1 - v0 else ((um, v0 + 8), (um, v1 - 8))
    return (u1, v1), (
        solid(b.box(u0, u1, v0, v1, 0, rim), edge=4, top=LEDGE),
        path(sheet, f'fill="{DEEP}"'),
        path(sheet, f'fill="{CYAN}" fill-opacity="0.2"'),
        path(sheet, 'fill="url(#nodeScan)" opacity="0.5"'),
        stroke(route((*a, rim), (*c, rim)), GLINT, 1.2, ' stroke-dasharray="10 6" opacity="0.6"'),
    )


def bed(side, t0, t1, o, gap=14, half=4):
    u0, u1, v0, v1 = lot(side, t0, t1, o - half, o + half)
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


def drum(x, y, rx, h):
    def shape(side, top=None):
        return ellipse(x, y, rx, rx / 2, side) + f'<rect x="{n(x - rx)}" y="{n(y - h)}" width="{n(2 * rx)}" height="{n(h)}" {side}/>' + ellipse(x, y - h, rx, rx / 2, top or side)
    return shape


def cast(shape, side, top, edge=6):
    return shape(f'fill="{OUT}" stroke="{OUT}" stroke-width="{edge}"') + shape(f'fill="{side}"', f'fill="{top}" stroke="{OUT}" stroke-width="2.6"')


def fountain(x, y, rx=56, rim=7, stand=10, lift=46, rise=28, k=0.128):
    pool, wy = rx - 7, y - rim + 1
    plinth, top = drum(x, wy, 11, stand), wy - stand
    ring = lambda r, t: (x + r * pool * math.cos(t), wy + r * pool / 2 * math.sin(t))
    arcs = [(math.sin(t) > 0, ring(0.92, t), ring(0.3, t)) for t in (math.radians(15 + 30 * i) for i in range(12))]
    spray = lambda front: "".join(f"M{n(sx)} {n(sy)}Q{n((sx + ex) / 2)} {n((sy + ey) / 2 - rise)} {n(ex)} {n(ey)}" for side, (sx, sy), (ex, ey) in arcs if side == front)
    jets = lambda front: g('fill="none" style="--travel: -8"', stroke(spray(front), CYAN, 1, ' opacity="0.35"'), stroke(spray(front), GLINT, 1.6, ' class="jet" stroke-linecap="round" stroke-dasharray="2 6"'))
    globe = find("shield-globe").find("s:circle", NS)
    cx, cy, r = (float(globe.get(key)) for key in ("cx", "cy", "r"))
    art = (
        cast(drum(x, y, rx, rim), DEEP, LEDGE),
        ellipse(x, wy, pool, pool / 2, f'fill="{CYAN}" fill-opacity="0.2"'),
        ellipse(x, wy, pool, pool / 2, 'fill="url(#nodeScan)" opacity="0.5"'),
        cast(plinth, DEEP, BLUSH, 5),
        ellipse(x, top, 5, 2.5, f'fill="{IRIS}" stroke="{OUT}" stroke-width="1.4"'),
    )
    silhouette = plinth('fill="#000" stroke="#000" stroke-width="5"')
    hidden = f'<mask id="plinth"><rect x="{n(x - rx)}" y="{n(wy - 2 * rise)}" width="{2 * rx}" height="{n(rx + 2 * rise)}" fill="#fff"/>{silhouette}</mask>'
    emblem = g(f'class="emblem" transform="translate({n(x - cx * k)} {n(top - lift - cy * k)}) scale({k})"',
        circle(cx, cy, r, f'fill="{CYAN}" fill-opacity="0.08" stroke="{CYAN}" stroke-width="8"'),
        stroke(find("globe-wires").get("d"), CYAN, 5, ' opacity="0.4"'),
        path(find("shield-shape").get("d"), f'fill="{CYAN}" fill-opacity="0.55" fill-rule="evenodd" stroke="{GLINT}" stroke-width="5"'),
        stroke(find("shield-mark").find("s:path", NS).get("d"), DEEP, 3.6),
    )
    beam = path(f"M{n(x - 2.5)} {n(top)}L{n(x + 2.5)} {n(top)}L{n(x + r * k)} {n(top - lift)}L{n(x - r * k)} {n(top - lift)}Z", 'fill="url(#cone)"')
    ripples = "".join(ellipse(x, wy, pool * 0.85, pool * 0.425, f'class="ripple" style="--lag: {i}" vector-effect="non-scaling-stroke"') for i in range(3))
    layer = g('class="fountain"', g('mask="url(#plinth)"', g(f'fill="none" stroke="{CYAN}" stroke-width="1.2" opacity="0.7"', ripples), jets(False)), beam, emblem, jets(True))
    return art, hidden, layer


GU, LANE, WALK = 250, 8, 6
G = B(GU, GU)
REACH = PLAZA * G.s
HORIZON = at(GU + REACH, GU + REACH)[1] - 12
CELL, FAR, WALL, FADE = 2 * REACH / 3, 2400, 320, 300
ROAD, SLOTS = 2 * LANE, (180, 330, 480)
CURB = 2 - ROAD - WALK
FOUNTAIN, SQUARE, RING, VERGE, PARK = 41, 62, 14, -ROAD - 10, CURB - 42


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
    ("schoolhouse", schoolhouse, 1, 2, (44, 44)),
)]
FREE = [(side, SLOTS[slot]) for side in (0, 1) for slot in range(len(SLOTS)) if all((near, plot) != (side, slot) for _, _, near, plot, _, _ in NODES)]
STOPS = [(side, (b.cu, b.cv)) for _, _, side, _, _, b in NODES] + [(side, along(side, t, PARK - 12)) for side, t in FREE]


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


def link(index, node, side, slot, size, b):
    mates = sorted(other for _, _, near, other, _, _ in NODES if near == side)
    off = LANE * (2 * mates.index(slot) - len(mates) + 1) / max(len(mates) - 1, 1)
    inset, (cu, cv) = min(size) - 8, flip(side, (b.cu, b.cv))
    points = [flip(side, q) for q in ((GU, GU), (GU, GU + off), (cu + inset, GU + off), (cu + inset, cv + inset), (cu, cv))]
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


def walks(lo, hi):
    for side, spot in STOPS:
        start, (cu, cv) = flip(side, tuple(min(max(c, lo), hi) for c in spot)), flip(side, spot)
        yield [flip(side, q) for q in dict.fromkeys((start, (cu, start[1]), (cu, cv)))]


def edging(lo, hi, off=10):
    for side in (0, 1):
        far = min((flip(side, spot)[0] for near, spot in STOPS if near == side), default=lo) + 14
        if far < lo - 30:
            yield from bed(side, int(GU - REACH - lo) + 24, int(GU - REACH - far), hi - GU - off)


def clear(side, t, margin=12):
    return all(near != side or abs(t - SLOTS[slot]) > span + margin for _, _, near, slot, (_, span), _ in NODES)


def garden(side, t, o=PARK, half=30):
    rows = ((t - half, o + half, t + half, o + half), (t - half, o - half, t - half, o + half), (t + half, o - half, t + half, o + half))
    return [mass for t0, o0, t1, o1 in rows for mass in hedge(along(side, t0, o0), along(side, t1, o1))] + [
        tree(along(side, t, o + 14), 10, 14),
        *(bench(side, along(side, t + dt, o - 2), True) for dt in (-12, 12)),
        *(shrub(along(side, t + dt, o + 20)) for dt in (-20, 20)),
        *(cypress(along(side, t + dt, o - half - 4)) for dt in (-10, 10)),
    ]


def pond(side, t, o=PARK):
    return [
        water(side, t - 26, t + 26, o - 9, o + 9),
        *(cypress(along(side, t + dt, o)) for dt in (-34, 34)),
        *(bench(side, along(side, t + dt, o - 16)) for dt in (-14, 14)),
        *(shrub(along(side, t + dt, o + 16)) for dt in (-20, 20)),
    ]


def court(lo, hi, gap=18):
    rows = (((lo, lo + gap), (lo, hi)), ((lo, hi), (hi - gap, hi)), ((lo + gap, lo), (hi, lo)), ((hi, lo), (hi, hi - gap)))
    return [mass for a, c in rows for mass in hedge(a, c)] + [tree(((lo + hi) / 2,) * 2, 11, 16)]


def glow(spot, rx):
    return ellipse(*at(*spot), rx, rx / 2, 'fill="url(#pool)"')


def square(lo, hi):
    return route((hi, hi), (lo, hi), (lo, lo), (hi, lo), close=True)


def grounds(lamps, mesh=CELL / 3, near=-450):
    spans = [(along(side, 0), along(side, FAR)) for side in (0, 1)]
    lawn = GU + REACH
    grass = "".join(route((near, t), (lawn, t)) + route((t, near), (t, lawn)) for t in (lawn - i * mesh for i in range(int((lawn - near) / mesh) + 1)))
    paved = [square(q0, q1), square(c0, c1) + square(c0 + RING, c1 - RING), *(band(points, WALK / 2) for points in walks(q0 + WALK / 2, q1 - WALK / 2)), *(band(span, ROAD + WALK) for span in spans)]
    return (
        path(square(near, lawn), 'fill="#0f3440" fill-opacity="0.55"'),
        path(grass, f'fill="none" stroke="{DIM}" stroke-opacity="0.3" vector-effect="non-scaling-stroke"'),
        stroke("".join(paved), DIM, 3),
        *(path(d, f'fill="{PAVE}" fill-rule="evenodd"') for d in paved),
        stroke(square(q0 + WALK, q1 - WALK) + square(c0 + WALK, c1 - WALK), CYAN, 1.2, ' stroke-dasharray="6 4" opacity="0.35"'),
        glow((FOUNTAIN, FOUNTAIN), 110),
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


q0, q1 = FOUNTAIN - SQUARE, FOUNTAIN + SQUARE
c0, c1 = q1 - 8, GU - REACH + 8
links = [link(index, node, side, slot, size, b) for index, (node, _, side, slot, size, b) in enumerate(NODES)]
buildings = [(node, b, "".join(draw(b))) for node, draw, _, _, _, b in NODES]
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
scenery = [(shrub if i % 2 else palm)(along(side, t, VERGE)) for side in (0, 1) for i, t in enumerate(range(40, reach, 28)) if clear(side, t) and inside(side, t, VERGE)]
scenery += [lamp(along(side, t, ROAD + 4), 36, flip(side, (0, -12))) for side in (0, 1) for t in lamps]
scenery += court(c0 + RING, c1 - RING) + [mass for spot in ((q0 + 10, q1 - 10), (q1 - 10, q0 + 10)) for mass in planter(spot)]
scenery += [mass for index, (side, t) in enumerate(FREE) for mass in (garden, pond)[index % 2](side, t)] + [*edging(q0 + WALK / 2, q1 - WALK / 2)]
basin, hidden, spring = fountain(*at(FOUNTAIN, FOUNTAIN))
masses = [((GU, GU), g('class="home" stroke-linejoin="round"', home)), ((FOUNTAIN, FOUNTAIN), g('class="basin" stroke-linejoin="round"', *basin))]
masses += [((b.cu, b.cv), g(f'class="building" data-node="{node}" stroke-linejoin="round"', markup)) for node, b, markup in buildings]
masses += [(spot, g(f'opacity="{n(fog(*spot))}" stroke-linejoin="round"', *markup)) for spot, markup in scenery]
walls = g('class="data-wall" mask="url(#reach)" stroke-linejoin="round"', *data_wall((GU - REACH, GU + REACH), (edge, GU + REACH)), *data_wall((GU + REACH, GU - REACH), (GU + REACH, edge)))
art = access + walls + "".join(markup for _, markup in sorted(masses, key=lambda item: -sum(item[0])))
halos = "".join(halo(node, b, markup) for node, b, markup in buildings)

svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {h}" preserveAspectRatio="xMidYMax">
  <defs>
    <linearGradient id="nodeLit" gradientUnits="userSpaceOnUse" x1="450" y1="{y}" x2="450" y2="{y + h}"><stop offset="0" stop-color="#d3b3ba"/><stop offset="0.3" stop-color="{STEEL}"/><stop offset="0.75" stop-color="#2fd6e4"/><stop offset="1" stop-color="#45bfca"/></linearGradient>
    <linearGradient id="nodeShade" gradientUnits="userSpaceOnUse" x1="450" y1="{y}" x2="450" y2="{y + h}"><stop offset="0" stop-color="#6a4b55"/><stop offset="0.35" stop-color="#2f6068"/><stop offset="1" stop-color="{DEEP}"/></linearGradient>
    <radialGradient id="pool"><stop offset="0" stop-color="#5fb8ff" stop-opacity="0.45"/><stop offset="1" stop-color="#5fb8ff" stop-opacity="0"/></radialGradient>
    <radialGradient id="lampGlow"><stop offset="0" stop-color="#fff" stop-opacity="0.8"/><stop offset="1" stop-color="{CYAN}" stop-opacity="0"/></radialGradient>
    <linearGradient id="cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{CYAN}" stop-opacity="0.5"/><stop offset="1" stop-color="{IRIS}" stop-opacity="0.06"/></linearGradient>
    {hidden}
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
  {spring}
  <g class="halos">{halos}</g>
</svg>
"""

open(OUT_FILE, "w", encoding="utf-8", newline="\n").write(svg)
