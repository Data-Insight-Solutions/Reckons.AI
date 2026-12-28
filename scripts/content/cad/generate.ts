/**
 * F299.1 — spec -> build123d Python. PURE and DETERMINISTIC: the same spec yields the same
 * script, byte for byte, so a part is reproducible from its record and the script is diffable.
 *
 * The script takes the output folder as argv[1] (never embedded), writes part.step and part.stl
 * there, and prints one line `RECEIPT_JSON:{...}` with the measurements taken FROM the solid
 * (volume, bounding box, versions). The TypeScript side never trusts its own arithmetic for those.
 */
import { assertValidSpec, BORDER_STONE_SINK_MM, canonicalSpecJson, type PartSpec } from './spec';

// Number literal for Python: finite and plain, never exponent form for the sizes we accept.
const n = (v: number) => String(Number(v.toFixed(6)));

/** The ring's engraved inscription — Matt's decision, a generic conference title, nothing private. */
const INSCRIPTION_TEXT = 'CONFERENCE CHAMPION';

/** How far the inscription text overhangs the face surface, so the boolean cut is clean. */
const TEXT_OVERHANG_MM = 0.1;

function bracketBody(p: Record<string, number>): string {
  return `# L-bracket: base plate on z in [0, t], upright wall on y in [d - t, d]; x is centred.
w, h, d, t = ${n(p.width_mm)}, ${n(p.height_mm)}, ${n(p.depth_mm)}, ${n(p.thickness_mm)}
hole_d, hole_n, fil = ${n(p.hole_diameter_mm)}, ${n(p.hole_count)}, ${n(p.fillet_mm)}

with BuildPart() as bp:
    with BuildSketch(Plane.YZ):
        with BuildLine():
            Polyline((0, 0), (d, 0), (d, h), (d - t, h), (d - t, t), (0, t), close=True)
        make_face()
    extrude(amount=w / 2, both=True)
    if fil > 0:
        inner = bp.edges().filter_by(Axis.X).filter_by_position(Axis.Y, d - t - 0.01, d - t + 0.01).filter_by_position(Axis.Z, t - 0.01, t + 0.01)
        fillet(inner, radius=fil)
    if hole_n > 0:
        pitch = w / hole_n
        for i in range(int(hole_n)):
            x = -w / 2 + pitch * (i + 0.5)
            with Locations((x, (d - t) / 2, 0)):
                Cylinder(radius=hole_d / 2, height=t * 3, mode=Mode.SUBTRACT)
part = bp.part`;
}

function enclosureBody(p: Record<string, number>): string {
  return `# Enclosure body: open top, rounded vertical corners, a rebate at the rim for a lid to sit in.
w, d, h = ${n(p.width_mm)}, ${n(p.depth_mm)}, ${n(p.height_mm)}
wall, r, lip = ${n(p.wall_mm)}, ${n(p.corner_radius_mm)}, ${n(p.lip_height_mm)}

with BuildPart() as bp:
    with BuildSketch(Plane.XY):
        RectangleRounded(w, d, r)
    extrude(amount=h)
    with BuildSketch(Plane.XY.offset(wall)):
        RectangleRounded(w - 2 * wall, d - 2 * wall, max(r - wall, 0.1))
    extrude(amount=h, mode=Mode.SUBTRACT)
    with BuildSketch(Plane.XY.offset(h - lip)):
        RectangleRounded(w - wall, d - wall, max(r - wall / 2, 0.1))
    extrude(amount=lip, mode=Mode.SUBTRACT)
part = bp.part`;
}

function ringBody(p: Record<string, number>): string {
  return `# Championship ring (F299.5): shank tube (finger axis = Z), face plate on +Y, a marquise
# centre stone, four border stones, and a generic inscription engraved on one side panel
# (the other side stays plain).
r_in   = ${n(p.inner_diameter_mm)} / 2
r_out  = r_in + ${n(p.band_thickness_mm)}
band_w = ${n(p.band_width_mm)}
face_w, face_h, face_d = ${n(p.face_width_mm)}, ${n(p.face_height_mm)}, ${n(p.face_depth_mm)}
face_emb = ${n(p.face_embed_mm)}
cs_w, cs_h, cs_l = ${n(p.center_stone_width_mm)}, ${n(p.center_stone_height_mm)}, ${n(p.center_stone_length_mm)}
stone_emb = ${n(p.stone_embed_mm)}
bs_s, bs_l, bs_gap = ${n(p.border_stone_size_mm)}, ${n(p.border_stone_length_mm)}, ${n(p.border_stone_gap_mm)}
engrave = ${n(p.engrave_depth_mm)}
font = ${n(p.engrave_font_size_mm)}
bs_sink = ${n(BORDER_STONE_SINK_MM)}
overhang = ${n(TEXT_OVERHANG_MM)}

# 1. shank: a cylindrical tube about the Z axis (the finger)
with BuildPart() as bandbp:
    with BuildSketch(Plane.XY):
        Circle(r_out)
    extrude(amount=band_w / 2, both=True)
    with BuildSketch(Plane.XY):
        Circle(r_in)
    extrude(amount=band_w, both=True, mode=Mode.SUBTRACT)
part = bandbp.part

# 2. face plate on +Y, sunk face_emb into the band so it fuses
y_face_out = r_out - face_emb + face_d
part = part.fuse(Box(length=face_w, width=face_d, height=face_h).translate((0, r_out - face_emb + face_d / 2, 0)))

# 3. marquise centre stone (near-stadium) on the face, sunk stone_emb into it
with BuildPart() as csbp:
    with BuildSketch(Plane.XZ):
        RectangleRounded(cs_w, cs_h, cs_h / 2 - 0.05)
    extrude(amount=cs_l)
part = part.fuse(csbp.part.translate((0, y_face_out - stone_emb + cs_l, 0)))

# 4. four border stones flanking the centre stone, sunk bs_sink into the face
bsx = cs_w / 2 + bs_gap + bs_s / 2
bsz = cs_h / 2 + bs_gap + bs_s / 2
for bx, bz in ((bsx, 0), (-bsx, 0), (0, bsz), (0, -bsz)):
    part = part.fuse(Box(length=bs_s, width=bs_l, height=bs_s).translate((bx, y_face_out - bs_sink + bs_l / 2, bz)))

# 5. inscription engraved into the +X side panel (the other side stays plain), running along
#    the face's height. The text solid is cut from engrave into the panel to overhang past it,
#    so it reads legibly from the side and cannot enlarge the solid.
with BuildPart() as tbp:
    with BuildSketch(Plane.XY):
        Text("${INSCRIPTION_TEXT}", font_size=font, align=Align.CENTER)
    extrude(amount=engrave + overhang)
part = part.cut(tbp.part.rotate(Axis.Y, -90).translate((face_w / 2 + overhang, r_out - face_emb + face_d / 2, 0)))
`;
}

export function specToBuild123d(spec: PartSpec): string {
  assertValidSpec(spec);
  const body = spec.kind === 'bracket' ? bracketBody(spec.params)
    : spec.kind === 'enclosure' ? enclosureBody(spec.params)
    : ringBody(spec.params);
  return `# Generated by scripts/content/cad/generate.ts from this part spec. Do not hand-edit:
# ${canonicalSpecJson(spec)}
import json, os, sys
import build123d
from build123d import *

${body}

if not part.is_valid:
    raise SystemExit("build123d produced an invalid solid")

# Sit the part on z = 0, centred on x and y, so every output shares one origin convention.
bb = part.bounding_box()
part = Pos(-(bb.min.X + bb.max.X) / 2, -(bb.min.Y + bb.max.Y) / 2, -bb.min.Z) * part
bb = part.bounding_box()

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
export_step(part, os.path.join(out, "part.step"))
export_stl(part, os.path.join(out, "part.stl"))

try:
    ocp_version = __import__("OCP").__version__
except Exception:
    ocp_version = "unknown"
print("RECEIPT_JSON:" + json.dumps({
    "volume_mm3": part.volume,
    "bbox_mm": {"x": bb.size.X, "y": bb.size.Y, "z": bb.size.Z},
    "build123d": build123d.__version__,
    "ocp": ocp_version,
    "python": sys.version.split()[0],
}, sort_keys=True))
`;
}
