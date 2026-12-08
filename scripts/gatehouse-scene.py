import math, re
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BADGE, OUT_FILE = ROOT / "assets/badges/gateway.svg", ROOT / "assets/brand/gatehouse.svg"
OX, OY = 450, 620
VIEW = (30, 270, 840, 416)
OUT = "#2a0407"
INK, RULE, DIM = "#0e0e17", "#1b3145", "#2570d4"
NS = {"s": "http://www.w3.org/2000/svg"}


def n(value):
    text = f"{value:.1f}"
    return text[:-2] if text.endswith(".0") else text


def at(u, v, z=0):
    return OX + u - v, OY - (u + v) / 2 - z


def route(*points, close=False):
    return "M" + "L".join(f"{n(x)} {n(y)}" for x, y in (at(*q) for q in points)) + ("Z" if close else "")


def toward(a, c, d):
    return tuple(x + d * ((y > x) - (y < x)) for x, y in zip(a, c))


class B:
    def __init__(self, cu, cv, s=0.96):
        self.cu, self.cv, self.s = cu, cv, s

    def p(self, u, v, z=0):
        return at(u * self.s + self.cu, v * self.s + self.cv, z * self.s)

    def xy(self, u, v, z=0):
        x, y = self.p(u, v, z)
        return f"{n(x)} {n(y)}"

    def poly(self, *points):
        return "M" + "L".join(self.xy(*q) for q in points) + "Z"

    def line(self, *points):
        return "M" + "L".join(self.xy(*q) for q in points)

    def wall(self, a, c, z0, z1):
        return self.poly((*a, z0), (*c, z0), (*c, z1), (*a, z1))

    def box(self, u0, u1, v0, v1, z0, z1):
        return {
            "left": self.wall((u0, v1), (u0, v0), z0, z1),
            "right": self.wall((u0, v0), (u1, v0), z0, z1),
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


def faces(*boxes):
    return "".join(path(b["left"], 'fill="url(#nodeLit)"') + path(b["right"], 'fill="url(#nodeShade)"') + path(b["top"], 'fill="#f0d3d7"') for b in boxes)


def outline(d, edge=8):
    return path(d, f'fill="none" stroke="{OUT}" stroke-width="{edge}"')


def solid(*boxes, edge=8):
    return outline("".join(b["hull"] for b in boxes), edge) + g(f'stroke="{OUT}" stroke-width="2.6"', faces(*boxes))


def scan(*boxes):
    return path("".join(b["hull"] for b in boxes), 'fill="url(#nodeScan)" stroke="#eafafb" stroke-width="1.2" stroke-opacity="0.75"')


def dark(d, width=2.4):
    return path(d, f'fill="none" stroke="#0f4a52" stroke-width="{width}"')


def bright(d, width=1.8, extra=""):
    return path(d, f'fill="none" stroke="#5fdbe6" stroke-width="{width}" opacity="0.75"{extra}')


def fill(d):
    return path(d, f'fill="{OUT}"')


def cable(d, color, edge=7):
    return outline(d, edge) + path(d, f'fill="none" stroke="{color}" stroke-width="2.6"')


def antenna(d, tip, r=3.6):
    cx, cy = tip
    return cable(d, "#f0d3d7") + f'<circle cx="{n(cx)}" cy="{n(cy)}" r="{r}" fill="#f6dfe0" stroke="{OUT}" stroke-width="2"/>'


def windows(b, *spans):
    lights = "".join(b.line((*toward(a, c, 3), (z0 + z1) / 2), (*toward(c, a, 3), (z0 + z1) / 2)) for a, c, z0, z1 in spans)
    return fill("".join(b.wall(a, c, z0, z1) for a, c, z0, z1 in spans)) + bright(lights, 1.6, ' stroke-dasharray="3 2"')


def footing(b, ru, rv):
    depth = 8.6 / b.s
    top = b.box(-ru, ru, -rv, rv, -depth, 0)["top"]
    side = b.poly((-ru, rv, 0), (-ru, -rv, 0), (ru, -rv, 0), (ru, -rv, -depth), (-ru, -rv, -depth), (-ru, rv, -depth))
    return g(f'stroke="{OUT}" stroke-width="2.6"', path(side, 'fill="#14525b"'), path(top, 'fill="#2f7f88"'))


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
    return (
        footing(b, 44, 44),
        outline(hull),
        g(f'stroke="{OUT}" stroke-width="2.6"', faces(pod), path(face_l(16, 150), 'fill="url(#nodeLit)"'), path(face_r(16, 150), 'fill="url(#nodeShade)"')),
        dark("".join(across_l(z) for z in bands) + b.line((-34, -26, 16), (-11, -3, 150)) + steps),
        bright("".join(across_r(z) for z in bands) + b.line((-26, -34, 16), (-3, -11, 150)) + vents),
        fill(sky + b.wall((-38, 10), (-38, -10), 0, 11)),
        bright(b.line((-r(121), r(121) - 4, 121), (-r(121), -r(121) + 2, 121)) + b.line((-r(121) + 2, -r(121), 121), (r(121) - 4, -r(121), 121)), 2.2, ' stroke-dasharray="4 3"'),
        path(frame, 'fill="none" stroke="#eafafb" stroke-width="1.6"'),
        scan({"hull": hull}),
        solid(deck, cap),
        windows(b, ((-14, 11), (-14, -11), 156, 163), ((-11, -14), (11, -14), 156, 163)),
        scan(deck),
        antenna(mast + f"M{n(wx)} {n(wy)}V{n(wy - 21)}", tip),
        f'<g transform="translate({n(dx)} {n(dy - 6)}) rotate(-24) scale(0.96)"><path d="M0 7V0" stroke="{OUT}" stroke-width="5"/><ellipse rx="9" ry="4.4" fill="#f0d3d7" stroke="{OUT}" stroke-width="2.6"/><ellipse rx="4" ry="1.8" fill="#14525b"/></g>',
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
    return (
        footing(b, 58, 37),
        solid(slab),
        path("".join(b.wall((a, -30), (c, -30), 0, 26) for a, c in doors), f'fill="{OUT}" fill-opacity="0.55" stroke="{OUT}" stroke-width="2"'),
        dark(ribs),
        bright(slats + b.line((-50, -30, 39), (50, -30, 39))),
        path(b.line((-42, -30, 2), (-26, -30, 2)), 'fill="none" stroke="#8ff0f7" stroke-width="2.4"'),
        scan(slab),
        solid(canopy, edge=4),
        solid(back), scan(back), solid(low), scan(low), solid(high),
        bright(corrugation, 1.4),
        dark(container_doors, 1.8),
        scan(high),
        solid(block),
        windows(b, ((-42, 0), (-16, 0), 92, 100), ((-42, 0), (-16, 0), 62, 68)),
        dark(seams),
        scan(block),
        solid(plant, edge=5),
        dark(grille, 1.6),
        f'<ellipse cx="{n(fan_x)}" cy="{n(fan_y)}" rx="6.2" ry="3.1" fill="#14525b" stroke="{OUT}" stroke-width="1.6"/>',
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
        path(brackets, 'fill="none" stroke="#eafafb" stroke-width="2.2"'),
        path(grid, 'fill="none" stroke="#8ff0f7" stroke-width="1" opacity="0.45"'),
        path(back, 'fill="none" stroke="#5fdbe6" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.7"'),
        path(tri, 'fill="none" stroke="#8ff0f7" stroke-width="1.6" stroke-dasharray="4 3"'),
        solid(ped, core),
        bright(b.line((-12, 12, 30), (-12, -12, 30), (12, -12, 30))),
        scan(core),
        path(cone, 'fill="url(#cone)"'),
        path(cage["left"] + cage["right"], 'fill="#8ff0f7" fill-opacity="0.1"'),
        path(cage["top"], 'fill="#f0d3d7" fill-opacity="0.16"'),
        path(cage["left"] + cage["right"] + cage["top"], 'fill="url(#nodeScan)" opacity="0.5"'),
        path(beams, f'fill="none" stroke="{OUT}" stroke-width="2.4"'),
        solid(emitter),
        f'<circle cx="{n(lx)}" cy="{n(ly)}" r="2.6" fill="#27dfee" stroke="{OUT}" stroke-width="1.4"/>',
        outline(cage["hull"]),
        cable(frame, "#7cc3cb", 6),
        path(cage["hull"], 'fill="none" stroke="#eafafb" stroke-width="1.2" stroke-opacity="0.75"'),
    )


def watchtower(b):
    root = ET.parse(BADGE).getroot()
    find = lambda key: root.find(f".//*[@id='{key}']")
    ox, oy = b.p(0, 0)
    to = lambda x, y: (ox + (x - 450) * b.s, oy + (y - 609) * b.s)
    num = lambda el, key: float(el.get(key))
    size = lambda el, key: n(num(el, key) * b.s)

    def remap(d):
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

    monolith, beacon = find("watchtower-monolith"), find("surveillance-beacon")
    silhouette = remap(find("tower-silhouette").get("d"))
    lit, shade, cap_lit, cap_shade, cap_top = (remap(p.get("d")) for p in monolith.find("s:g", NS).findall("s:path", NS))
    detail_dark, detail_bright, mast, _ = (remap(p.get("d")) for p in monolith.findall("s:path", NS))
    tip = monolith.find("s:circle", NS)
    cone, cone_edges, visor = (remap(p.get("d")) for p in beacon.findall("s:path", NS))
    ring, pupil = beacon.findall("s:ellipse", NS)
    iris, glint = beacon.findall("s:circle", NS)
    ex, ey = to(num(iris, "cx"), num(iris, "cy"))
    gx, gy = to(num(glint, "cx"), num(glint, "cy"))
    return (
        footing(b, 68, 68),
        outline(silhouette),
        g(f'stroke="{OUT}" stroke-width="2.6"', path(lit + cap_lit, 'fill="url(#nodeLit)"'), path(shade + cap_shade, 'fill="url(#nodeShade)"'), path(cap_top, 'fill="#f0d3d7"')),
        dark(detail_dark),
        bright(detail_bright),
        path(silhouette, 'fill="url(#nodeScan)" stroke="#eafafb" stroke-width="1.2" stroke-opacity="0.75"'),
        antenna(mast, to(num(tip, "cx"), num(tip, "cy"))),
        path(cone, 'fill="url(#cone)" opacity="0.7"'),
        path(cone_edges, 'fill="none" stroke="#8ff0f7" stroke-width="1.8" stroke-dasharray="5 3.5" opacity="0.9"'),
        path(visor, f'fill="{OUT}" stroke="#eafafb" stroke-width="2.2"'),
        f'<ellipse cx="{n(ex)}" cy="{n(ey)}" rx="{size(ring, "rx")}" ry="{size(ring, "ry")}" fill="none" stroke="#27dfee" stroke-width="2"/>',
        f'<circle cx="{n(ex)}" cy="{n(ey)}" r="{size(iris, "r")}" fill="#27dfee"/>',
        f'<ellipse cx="{n(ex)}" cy="{n(ey)}" rx="{size(pupil, "rx")}" ry="{size(pupil, "ry")}" fill="{OUT}"/>',
        f'<circle cx="{n(gx)}" cy="{n(gy)}" r="1.4" fill="#fff"/>',
    )


PLAZA = 56


def gatehouse(b):
    keep = b.box(-28, 28, -28, 28, 0, 46)
    hexagon = b.poly(*((13 * math.cos(math.radians(a)), 13 * math.sin(math.radians(a)), 46) for a in range(15, 375, 60)))
    gate = b.wall((-28, -17), (-28, -28), 0, 26) + b.wall((-28, -28), (-17, -28), 0, 26)
    ice = "".join(b.line((-28, -17, z), (-28, -28, z), (-17, -28, z)) for z in (6, 12, 18))
    gx, gy = b.p(-28, -28, 0)
    parts = [
        footing(b, PLAZA, PLAZA),
        path(b.poly((-48, -48), (48, -48), (48, 48), (-48, 48)), 'fill="none" stroke="#8ff0f7" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.6"'),
        cable(f"M{n(gx)} {n(gy)}V{VIEW[1] + VIEW[3]}", "#8ff0f7"),
        solid(keep),
        windows(b, ((-28, 24), (-28, -13), 33, 38), ((-13, -28), (24, -28), 33, 38)),
        path(hexagon, 'fill="#14525b" fill-opacity="0.35" stroke="#5fdbe6" stroke-width="1.8"'),
        scan(keep),
        fill(gate),
        bright(ice, 1.6, ' stroke-dasharray="3 2.4"'),
        path(b.line((-28, -17, 26), (-28, -28, 26), (-17, -28, 26)), 'fill="none" stroke="#eafafb" stroke-width="1.6"'),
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


G, T, D, C, S = B(0, 0), B(0, 144, 0.5), B(144, 0), B(-52, 256), B(256, -52)
NODES = [
    ("command", C, command, (44, 44), [(0, 0), (C.cu, 0), (C.cu, C.cv)]),
    ("watchtower", T, watchtower, (68, 68), [(0, 0), (0, T.cv)]),
    ("depot", D, depot, (58, 37), [(0, 0), (D.cu, 0)]),
    ("schoolhouse", S, schoolhouse, (44, 44), [(0, 0), (0, S.cv), (S.cu, S.cv)]),
]


def link(node, b, ru, rv, points):
    corners = [at(*q) for q in points]
    travel = sum(math.dist(p, q) for p, q in zip(corners, corners[1:]))
    ou, ov = toward(*points[-2:], PLAZA * G.s + 12)
    square = lambda r: route((ou - r, ov - r), (ou + r, ov - r), (ou + r, ov + r), (ou - r, ov + r), close=True)
    mu, mv, arm = ru * b.s + 10, rv * b.s + 10, 14
    marks = "".join(route((b.cu + su * (mu - arm), b.cv + sv * mv), (b.cu + su * mu, b.cv + sv * mv), (b.cu + su * mu, b.cv + sv * (mv - arm))) for su, sv in ((-1, 1), (-1, -1), (1, -1), (1, 1)))
    use = lambda attrs: f'<use href="#lane-{node}" {attrs}/>'
    return (
        f'<path id="lane-{node}" d="{route(*points)}"/>',
        g(f'class="link" data-node="{node}" color="{DIM}" style="--travel: -{n(travel)}"',
            use(f'stroke="{RULE}" stroke-width="12"'),
            use('class="core" stroke="currentColor" stroke-width="3"'),
            path(square(9), f'fill="{INK}" stroke="currentColor" stroke-width="2.4"'),
            path(square(2.6), 'fill="currentColor"'),
            use('class="pulse" stroke="#fff" stroke-width="3" stroke-linecap="butt" stroke-dasharray="24 9999" stroke-dashoffset="24"'),
            path(marks, 'class="mark" stroke="currentColor" stroke-width="2.4" opacity="0"'),
        ),
    )


links = [link(node, b, ru, rv, points) for node, b, _, (ru, rv), points in NODES]
buildings = [(f'data-node="{node}"', b, draw) for node, b, draw, _, _ in NODES] + [('class="home"', G, gatehouse)]
art = "".join(g(f'{attrs} stroke-linejoin="round"', *draw(b)) for attrs, b, draw in sorted(buildings, key=lambda item: -(item[1].cu + item[1].cv)))
x, y, w, h = VIEW

svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {h}" preserveAspectRatio="xMidYMax">
  <defs>
    <linearGradient id="nodeLit" gradientUnits="userSpaceOnUse" x1="450" y1="{y}" x2="450" y2="{y + h}"><stop offset="0" stop-color="#d3b3ba"/><stop offset="0.3" stop-color="#7cc3cb"/><stop offset="0.75" stop-color="#2fd6e4"/><stop offset="1" stop-color="#45bfca"/></linearGradient>
    <linearGradient id="nodeShade" gradientUnits="userSpaceOnUse" x1="450" y1="{y}" x2="450" y2="{y + h}"><stop offset="0" stop-color="#6a4b55"/><stop offset="0.35" stop-color="#2f6068"/><stop offset="1" stop-color="#14525b"/></linearGradient>
    <linearGradient id="cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ff0f7" stop-opacity="0.5"/><stop offset="1" stop-color="#27dfee" stop-opacity="0.06"/></linearGradient>
    <pattern id="nodeScan" width="900" height="20" patternUnits="userSpaceOnUse"><rect y="3" width="900" height="8" fill="#e5868c" opacity="0.28"/><path d="M0 2H900M0 12H900" stroke="#0f5a63" stroke-width="1.4" stroke-opacity="0.35"/></pattern>
    <filter id="projection" filterUnits="userSpaceOnUse" x="{x}" y="{y}" width="{w}" height="{h}" color-interpolation-filters="sRGB"><feColorMatrix values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0"/><feComponentTransfer><feFuncR type="linear" slope="1.1"/><feFuncG type="linear" slope="1.1"/><feFuncB type="linear" slope="1.1"/></feComponentTransfer><feColorMatrix values="0.393 0.769 0.189 0 0 0.349 0.686 0.168 0 0 0.272 0.534 0.131 0 0 0 0 0 1 0"/><feColorMatrix type="hueRotate" values="165"/><feColorMatrix type="saturate" values="4"/></filter>
    {"".join(lane for lane, _ in links)}
  </defs>
  <g class="links" fill="none" stroke-linecap="round" stroke-linejoin="round">{"".join(group for _, group in links)}</g>
  <g filter="url(#projection)">{art}</g>
</svg>
"""

open(OUT_FILE, "w", encoding="utf-8", newline="\n").write(svg)
