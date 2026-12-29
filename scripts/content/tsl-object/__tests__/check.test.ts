import { describe, expect, it } from 'vitest';
import { addMissingTSL, checkSource, extractCode, numericIndexes } from '../check';
import { EXAMPLES, kindFor, parseKind, rigProblem, STYLE_HINTS } from '../prompt';

const body = (s: string): string => `function build() { ${s} }`;

describe('generated TSL object code', () => {
  it.each(Object.entries(EXAMPLES))('accepts the %s example the prompt teaches', (kind, { code }) => {
    expect(checkSource(code)).toEqual([]);
    expect(rigProblem(kind, code)).toEqual([]);
  });

  it('sorts a title into a kind and insists on its rig', () => {
    expect(kindFor('Dragon')).toContain('"Dragon"');
    expect(parseKind('Beast.')).toBe('beast');
    expect(parseKind('no idea')).toBe('object');
    expect(rigProblem('boat', 'function build() {}')[0]).toContain('kit.hull');
  });

  it.each([
    ['fetch("https://x.test")', 'fetch'],
    ['window.location = "x"', 'window'],
    ['document.body', 'document'],
    ['new Function("return 1")()', 'Function'],
    ['globalThis.x', 'globalThis'],
    ['kit.constructor("x")', '.constructor'],
    ['const { constructor: c } = kit;', '.constructor'],
    ['const { ["constr" + "uctor"]: c } = kit;', 'computed'],
    ['import("x")', 'imports'],
    ['while (true) {}', 'while'],
    ['for (;;) {}', 'while'],
    ['this.x', 'this'],
  ])('refuses %s', (code, reason) => {
    expect(checkSource(body(code)).join('\n')).toContain(reason);
  });

  it('names a missing TSL import so the model can add it', () => {
    expect(checkSource(body('kit.mat({ color: mix(1, 2, 3) })'))[0]).toMatch(/mix is not defined.*destructuring/);
  });

  it('lists a forgotten TSL function itself, but never a name TSL does not have', () => {
    const fixed = addMissingTSL('function build() { min(1, 2); fetch(1); }', (n) => n === 'min');
    expect(fixed).toMatch(/^const { min } = TSL; function build/);
    expect(checkSource(fixed)).toHaveLength(1);
    expect(checkSource(fixed)[0]).toContain('fetch');
  });

  it('asks for build() when it is missing', () => {
    expect(checkSource('const a = 1;')).toEqual(['there is no top-level function build() { ... }']);
  });

  it('turns every index into a number, so a string cannot name a hidden member', () => {
    const code = numericIndexes('const k = "constructor"; const a = [1, 2]; const r = [kit[k], a[a[0] - 0], a[1]];');
    expect(code).toContain('kit[+(k)]');
    expect(new Function('kit', `${code} return r;`)({})).toEqual([undefined, 2, 2]);
  });

  it('takes the longest code block and drops imports and exports', () => {
    const reply = 'Plan:\n```js\nx\n```\n```js\nimport { mix } from "three/tsl";\nexport default function build() { return 1; }\n```';
    expect(extractCode(reply)).toBe('function build() { return 1; }');
  });

  it('merges a fine mesh onto a coarse one for low poly, and fits it to the stage', async () => {
    const THREE = await import('three/webgpu');
    const TSL = await import('three/tsl');
    const { dressModel, SURFACES } = await import('../surfaces.js');
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(7, 64, 48), new THREE.MeshStandardMaterial()));
    const plain = dressModel(scene, TSL, 'original'), low = dressModel(scene, TSL, 'lowpoly');
    expect(Math.max(...plain.size)).toBeCloseTo(2);
    expect(low.triangles).toBeGreaterThan(100);
    expect(low.triangles).toBeLessThan(plain.triangles);
    for (const name of Object.keys(SURFACES)) expect(dressModel(scene, TSL, name, 0.15).parts).toBe(1);
  });

  it('has a request hint for every style the kit can draw', async () => {
    const { STYLES } = await import('../kit.js');
    expect(Object.keys(STYLE_HINTS).sort()).toEqual(Object.keys(STYLES).sort());
  });
});
