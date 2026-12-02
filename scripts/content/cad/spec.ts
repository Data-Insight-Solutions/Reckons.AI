/**
 * F299.1 (kb:cad-creation) — a part described as DATA: a kind plus named numeric parameters.
 *
 * The dimensions are facts. The solid is built from them and later checked against them, so a
 * part's record can never drift from what was asked for. Everything here is pure (no files, no
 * Python), which is what lets the rules be unit-tested without a CAD kernel installed.
 *
 * Units: millimetres for lengths, plain counts for counts. A value outside the plausible range
 * is REFUSED rather than clamped: a silently clamped dimension is a part that is not the one
 * the spec described.
 */
import { createHash } from 'crypto';

export type PartKind = 'bracket' | 'enclosure' | 'ring';

export interface PartSpec {
  kind: PartKind;
  /** Short lowercase id, used in folder and file names. */
  name: string;
  params: Record<string, number>;
}

/** How far each border stone is sunk into the face plate so it fuses solidly with it. Must match
 *  the value generate.ts emits into the build123d script — both must agree for the bounding-box
 *  promise to hold. (A fixed construction constant, not a part dimension.) */
export const BORDER_STONE_SINK_MM = 0.2;

/** Total length of the ring's inscription ("CONFERENCE CHAMPION") in em units, running along a
 *  side panel's height. Measured ~12.5em at font_size 1.0mm in the shipped font; 13 is a safe
 *  over-estimate so the fit check is conservative. */
export const INSCRIPTION_EM_WIDTH = 13.0;

interface ParamRule {
  min: number;
  max: number;
  integer?: boolean;
}

/** The accepted parameters per kind. Every one is REQUIRED: there are no silent defaults. */
export const PARAM_RULES: Record<PartKind, Record<string, ParamRule>> = {
  // L-bracket: a base plate (width x depth) with an upright wall (width x height), both `thickness` thick.
  bracket: {
    width_mm: { min: 5, max: 500 },
    height_mm: { min: 5, max: 500 },
    depth_mm: { min: 5, max: 500 },
    thickness_mm: { min: 0.5, max: 50 },
    hole_diameter_mm: { min: 1, max: 50 },
    hole_count: { min: 0, max: 12, integer: true },
    fillet_mm: { min: 0, max: 50 },
  },
  // Box with a lid lip: open top, rounded vertical corners, a rebate at the rim for a lid to sit in.
  enclosure: {
    width_mm: { min: 10, max: 500 },
    depth_mm: { min: 10, max: 500 },
    height_mm: { min: 5, max: 500 },
    wall_mm: { min: 0.8, max: 20 },
    corner_radius_mm: { min: 0.5, max: 100 },
    lip_height_mm: { min: 0.5, max: 20 },
  },
  // Championship ring (F299.5): a shank tube (finger axis = Z) with a face plate on +Y, a
  // marquise centre stone, four border stones, and a generic inscription engraved on one side
  // panel of the face (the other side stays plain — Matt's decision, nothing private engraved).
  // The inscription text is a design constant of the kind ("CONFERENCE CHAMPION"), not a
  // parameter: the parameters below are the dimensions only.
  ring: {
    inner_diameter_mm: { min: 10, max: 40 },
    band_thickness_mm: { min: 0.5, max: 10 },
    band_width_mm: { min: 1, max: 20 },
    face_width_mm: { min: 5, max: 100 },
    face_height_mm: { min: 5, max: 100 },
    face_depth_mm: { min: 0.5, max: 20 },
    face_embed_mm: { min: 0.1, max: 10 },
    center_stone_width_mm: { min: 1, max: 50 },
    center_stone_height_mm: { min: 1, max: 50 },
    center_stone_length_mm: { min: 0.5, max: 20 },
    stone_embed_mm: { min: 0.05, max: 5 },
    border_stone_size_mm: { min: 0.5, max: 20 },
    border_stone_length_mm: { min: 0.3, max: 10 },
    border_stone_gap_mm: { min: 0.2, max: 20 },
    engrave_depth_mm: { min: 0.1, max: 2 },
    engrave_font_size_mm: { min: 0.5, max: 5 },
  },
};

/** Every parameter name any kind accepts (the graph stores one predicate per name). */
export const ALL_PARAM_NAMES: string[] = [
  ...new Set(Object.values(PARAM_RULES).flatMap((r) => Object.keys(r))),
].sort();

export function validateSpec(spec: unknown): string[] {
  const problems: string[] = [];
  if (!spec || typeof spec !== 'object') return ['spec is not an object'];
  const s = spec as Partial<PartSpec>;
  if (!s.kind || !(s.kind in PARAM_RULES)) return [`unknown part kind ${JSON.stringify(s.kind)} (expected ${Object.keys(PARAM_RULES).join(' or ')})`];
  if (typeof s.name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(s.name)) problems.push('name must be 1-40 chars of a-z, 0-9 and hyphen');
  if (!s.params || typeof s.params !== 'object') return [...problems, 'params missing'];
  const rules = PARAM_RULES[s.kind];
  for (const [k, rule] of Object.entries(rules)) {
    const v = s.params[k];
    if (v === undefined) { problems.push(`missing parameter ${k}`); continue; }
    if (typeof v !== 'number' || !Number.isFinite(v)) { problems.push(`${k} must be a finite number`); continue; }
    if (v < 0) { problems.push(`${k} is negative (${v})`); continue; }
    if (rule.integer && !Number.isInteger(v)) problems.push(`${k} must be a whole number (${v})`);
    if (v < rule.min || v > rule.max) problems.push(`${k} = ${v} is outside ${rule.min}..${rule.max}`);
  }
  for (const k of Object.keys(s.params)) if (!(k in rules)) problems.push(`unknown parameter ${k} for ${s.kind}`);
  if (problems.length) return problems;

  const p = s.params as Record<string, number>;
  if (s.kind === 'bracket') {
    if (p.thickness_mm * 2 >= Math.min(p.height_mm, p.depth_mm)) problems.push('thickness is too large for the height and depth');
    if (p.hole_count > 0) {
      if (p.hole_diameter_mm >= p.depth_mm - p.thickness_mm) problems.push('hole does not fit in the base plate (diameter >= depth - thickness)');
      if (p.hole_count * p.hole_diameter_mm * 1.5 > p.width_mm) problems.push('holes do not fit across the width');
    }
    if (p.fillet_mm >= Math.min(p.height_mm - p.thickness_mm, p.depth_mm - p.thickness_mm)) problems.push('fillet is larger than the leg it blends into');
  } else if (s.kind === 'enclosure') {
    if (p.wall_mm * 2 >= Math.min(p.width_mm, p.depth_mm)) problems.push('wall is too thick for the width and depth');
    if (p.corner_radius_mm * 2 >= Math.min(p.width_mm, p.depth_mm)) problems.push('corner radius is too large for the width and depth');
    if (p.wall_mm + p.lip_height_mm >= p.height_mm) problems.push('wall plus lip height must be less than the height');
  } else {
    // ring: the face plate and stones must fit on the face, the inscription on the side panel it
    // is engraved on, and the centre stone must be the highest point so the bounding box is
    // determined by it (see expectedBbox).
    if (p.face_embed_mm >= p.band_thickness_mm) problems.push('face plate embeds as deep as the band is thick (it would sink into the finger hole)');
    if (p.center_stone_width_mm > p.face_width_mm) problems.push('centre stone is wider than the face plate');
    if (p.center_stone_height_mm > p.face_height_mm) problems.push('centre stone is taller than the face plate');
    if (p.center_stone_width_mm / 2 + p.border_stone_gap_mm + p.border_stone_size_mm > p.face_width_mm / 2) problems.push('border stones do not fit within the face plate (across the width)');
    if (p.center_stone_height_mm / 2 + p.border_stone_gap_mm + p.border_stone_size_mm > p.face_height_mm / 2) problems.push('border stones do not fit within the face plate (top to bottom)');
    const centreProtrusion = p.center_stone_length_mm - p.stone_embed_mm;
    if (centreProtrusion < p.face_depth_mm) problems.push('centre stone does not protrude beyond the face plate (the face would be the highest point, not the stone)');
    if (centreProtrusion < p.border_stone_length_mm - BORDER_STONE_SINK_MM) problems.push('centre stone does not protrude beyond the border stones');
    if (INSCRIPTION_EM_WIDTH * p.engrave_font_size_mm > p.face_height_mm) problems.push('the inscription is longer than the side panel it is engraved on');
    if (p.engrave_font_size_mm > p.face_depth_mm) problems.push('the inscription glyphs are taller than the side panel is deep');
  }
  return problems;
}

export function assertValidSpec(spec: unknown): asserts spec is PartSpec {
  const problems = validateSpec(spec);
  if (problems.length) throw new Error(`invalid part spec: ${problems.join('; ')}`);
}

/** Canonical JSON: keys sorted, so the same spec hashes the same however it was written. */
export function canonicalSpecJson(spec: PartSpec): string {
  const sorted = Object.fromEntries(Object.keys(spec.params).sort().map((k) => [k, spec.params[k]]));
  return JSON.stringify({ kind: spec.kind, name: spec.name, params: sorted });
}

export function specSha256(spec: PartSpec): string {
  return createHash('sha256').update(canonicalSpecJson(spec)).digest('hex');
}

/** The bounding box (x, y, z extents, mm) the spec promises. The solid is checked against it. */
export function expectedBbox(spec: PartSpec): { x: number; y: number; z: number } {
  const p = spec.params;
  if (spec.kind === 'ring') {
    const rOut = p.inner_diameter_mm / 2 + p.band_thickness_mm;
    // Cross-validation guarantees the centre stone is the highest point (+Y) and the face is the
    // widest plate, so the box is: band or face across X, the centre stone out in +Y down to the
    // band's -Y rim, and the face (or band) across Z.
    return {
      x: Math.max(2 * rOut, p.face_width_mm),
      y: 2 * rOut - p.face_embed_mm + p.face_depth_mm - p.stone_embed_mm + p.center_stone_length_mm,
      z: Math.max(p.band_width_mm, p.face_height_mm),
    };
  }
  return { x: p.width_mm, y: p.depth_mm, z: p.height_mm };
}
