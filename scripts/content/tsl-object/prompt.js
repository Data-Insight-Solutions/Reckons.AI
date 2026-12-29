/** What the local code model is told before it turns a title into a TSL object (F305.1). */

const ROOSTER = `const { color, mix, positionLocal, normalLocal, mx_noise_float, mx_fractal_noise_float, smoothstep, sin, time, float } = TSL;

function build() {
  // Rooster: about 1.6 tall, standing on y = 0, facing +Z.
  const speckle = mx_noise_float(positionLocal.mul(14)).mul(0.5).add(0.5);
  const feathers = kit.mat({
    color: mix(color('#7a2f12'), color('#d98a2b'), smoothstep(0.35, 0.7, speckle).mul(positionLocal.y)),
    roughness: 0.75,
    displace: mx_noise_float(positionLocal.mul(18)).mul(0.012),
  });
  const plume = kit.mat({ color: mix(color('#0d3b33'), color('#2c8f6b'), sin(positionLocal.y.mul(30)).mul(0.5).add(0.5)), roughness: 0.35, metalness: 0.2 });
  const comb = kit.mat({ color: '#c21f1f', roughness: 0.5 });
  const horn = kit.mat({ color: '#e0a32e', roughness: 0.6 });
  const eye = kit.mat({ color: '#0a0a0a', roughness: 0.1 });

  // Body, then a neck that starts inside the body and ends inside the head.
  kit.ball([0, 0.72, 0], [0.3, 0.32, 0.42], feathers);
  kit.tube([[0, 0.8, 0.22], [0, 1.05, 0.36], [0, 1.3, 0.38]], [0.24, 0.17, 0.12], feathers);
  kit.ball([0, 1.36, 0.4], [0.14, 0.15, 0.16], feathers);
  kit.cone([0, 1.34, 0.52], [0, 1.3, 0.72], 0.055, horn);
  for (let i = 0; i < 4; i++) kit.ball([0, 1.5 - i * 0.02, 0.5 - i * 0.07], [0.03, 0.08, 0.05], comb);
  kit.ball([0, 1.2, 0.53], [0.035, 0.09, 0.03], comb);

  // One side, then mirrored to the other.
  const leg = [
    kit.limb([0.13, 0.5, 0.02], [0.14, 0.26, 0.0], 0.1, 0.045, feathers),
    kit.limb([0.14, 0.28, 0.0], [0.14, 0.03, 0.04], 0.03, 0.025, horn),
    kit.cone([0.14, 0.03, 0.03], [0.14, 0.015, 0.22], 0.025, horn),
    kit.cone([0.14, 0.03, 0.03], [0.24, 0.015, 0.16], 0.02, horn),
    kit.cone([0.14, 0.03, 0.03], [0.05, 0.015, 0.16], 0.02, horn),
  ];
  const wing = kit.fan([0.27, 0.9, 0.2], [[0.34, 0.9, -0.3], [0.37, 0.68, -0.34], [0.33, 0.5, -0.18]], plume, 0.12);
  const eyeR = kit.ball([0.11, 1.4, 0.46], 0.025, eye);
  kit.mirror(leg, wing, eyeR);

  // Tail feathers: each a tapered curve rooted in the body.
  for (let i = 0; i < 7; i++) {
    const s = (i - 3) * 0.06;
    kit.tube([[s * 0.4, 0.82, -0.3], [s, 1.2 + 0.03 * i, -0.55], [s * 1.6, 1.1, -0.85]], [0.05, 0.05, 0.01], plume);
  }
}`;

const ANGLER = `const { color, mix, positionLocal, mx_noise_float, smoothstep, sin, float, step, fract } = TSL;

function build() {
  // Angler: 1. floppy hat 2. yellow raincoat 3. tall rubber boots 4. long bent rod held up 5. line with a fish 6. basket on the back 7. beard
  const cloth = mx_noise_float(positionLocal.mul(30)).mul(0.5).add(0.5);
  const coat = kit.mat({ color: mix(color('#c98f12'), color('#f2c53d'), cloth), roughness: 0.55 });
  const jeans = kit.mat({ color: mix(color('#2f4a72'), color('#4a6a9a'), cloth), roughness: 0.95 });
  const rubber = kit.mat({ color: '#3f6b4a', roughness: 0.3 });
  const skin = kit.mat({ color: '#d99c78', roughness: 0.7 });
  const hair = kit.mat({ color: '#e8e2d8', roughness: 1, displace: mx_noise_float(positionLocal.mul(40)).mul(0.012) });
  const wood = kit.mat({ color: mix(color('#6b3f1d'), color('#9a6433'), sin(positionLocal.y.mul(60)).mul(0.5).add(0.5)), roughness: 0.6 });
  const wicker = kit.mat({ color: mix(color('#8a6232'), color('#d9b070'), step(0.5, fract(positionLocal.y.mul(16).add(positionLocal.x.mul(16))))), roughness: 0.9 });
  const scales = kit.mat({ color: '#9fc7d6', roughness: 0.25, metalness: 0.5 });

  // Pose: both hands on the rod, one foot forward.
  const p = kit.person({ height: 1.7, bulk: 1.15, skin, top: coat, bottom: jeans, shoes: rubber, handR: [0.12, 1.0, 0.38], handL: [-0.02, 1.16, 0.44], footR: [0.14, 0, -0.1], footL: [-0.13, 0, 0.14] });

  // Raincoat skirt, belt and boots wrap the body.
  kit.lathe([0, 0, 0], [[0.24, 0.62], [0.19, 0.8], [0.155, 0.95]], coat);
  kit.ring(p.belt, p.beltRadius + 0.03, 0.02, wood);
  for (const [knee, foot] of [[p.kneeR, p.footR], [p.kneeL, p.footL]]) kit.limb([knee[0], knee[1] - 0.04, knee[2]], foot, 0.085, 0.065, rubber);

  // Hat sits ON the head: brim just under the top, crown above it.
  const h = p.head, r = p.headRadius;
  kit.lathe([h[0], h[1] + r * 0.45, h[2]], [[r * 2.1, -0.03], [r * 1.05, 0.02], [r * 0.95, 0.1], [r * 0.5, 0.15], [0, 0.155]], coat);
  kit.ball([h[0], h[1] - r * 0.75, h[2] + r * 0.45], [r * 0.75, r * 0.85, r * 0.6], hair);

  // The rod passes through both hands and bends at the tip.
  const a = p.handR, b = p.handL;
  kit.tube([[a[0] + 0.1, a[1] - 0.12, a[2] - 0.05], a, b, [-0.3, 1.75, 0.75], [-0.55, 2.0, 1.15]], [0.025, 0.022, 0.018, 0.012, 0.006], wood);
  kit.limb([-0.55, 2.0, 1.15], [-0.55, 0.95, 1.15], 0.004, 0.004, hair);
  kit.ball([-0.55, 0.84, 1.15], [0.045, 0.13, 0.07], scales);
  kit.fan([-0.55, 0.74, 1.15], [[-0.55, 0.62, 1.07], [-0.55, 0.62, 1.23]], scales, 0.3);

  // Basket on the back, touching it, with a strap across the chest.
  kit.box([p.back[0], p.back[1] - 0.1, p.back[2] - 0.1], [0.3, 0.32, 0.2], wicker);
  kit.tube([[0.16, 1.38, -0.05], [0.1, 1.3, 0.17], [-0.12, 1.05, 0.17], [-0.17, 0.95, -0.02]], [0.018, 0.018, 0.018, 0.018], wood);
}`;

const GRIFFIN = `const { color, mix, positionLocal, normalLocal, mx_noise_float, mx_worley_noise_float, smoothstep, float } = TSL;

function build() {
  // Griffin: 1. hooked beak 2. pointed ears 3. big raised feather wings 4. shaggy white neck 5. lion body 6. tufted tail 7. claws
  const fur = kit.mat({ color: mix(color('#a8702c'), color('#dca85a'), mx_noise_float(positionLocal.mul(20)).mul(0.5).add(0.5)), roughness: 0.9 });
  const pale = kit.mat({ color: '#f0dcb4', roughness: 0.9 });
  const plume = kit.mat({ color: mix(color('#7a4a22'), color('#e9d3a6'), smoothstep(0.2, 0.7, mx_worley_noise_float(positionLocal.mul(9)))), roughness: 0.7 });
  const down = kit.mat({ color: mix(color('#d8cbb8'), color('#fffaf0'), mx_noise_float(positionLocal.mul(25)).mul(0.5).add(0.5)), roughness: 1 });
  const horn = kit.mat({ color: '#e8a21c', roughness: 0.35 });
  const claw = kit.mat({ color: '#5a4638', roughness: 0.4 });

  // Body plan first. A proud neck, long legs, thick chest.
  const b = kit.beast({ length: 1.15, legs: 0.5, bulk: 0.22, neck: 0.38, neckUp: 0.75, head: 0.15, snout: 0.05, tail: 0.85, tailUp: 0.35, body: fur, limbs: fur, belly: pale });
  kit.wings({ at: b.shoulders, span: 1.15, lift: 0.75, sweep: 0.5, mat: plume, bone: plume, feathers: true });

  // Hooked beak from the front of the head, ears on top.
  const h = b.head, r = b.headRadius;
  kit.tube([[h[0], h[1], h[2] + r * 0.6], [h[0], h[1] + 0.01, h[2] + r * 1.7], [h[0], h[1] - r * 0.8, h[2] + r * 2.1]], [r * 0.55, r * 0.36, 0.008], horn);
  const ear = kit.cone([h[0] + r * 0.5, h[1] + r * 0.6, h[2] - r * 0.2], [h[0] + r * 0.9, h[1] + r * 1.9, h[2] - r * 0.5], r * 0.3, fur);
  kit.mirror(ear);

  // Shaggy collar: rows of tufts all around the neck.
  for (let row = 0; row < 3; row++) {
    const f = row / 2;
    const c = [b.neck[0], b.chest[1] + 0.12 + (h[1] - b.chest[1] - 0.2) * f, b.chest[2] + 0.1 + (h[2] - b.chest[2] - 0.12) * f];
    kit.around(9, 0.13 - 0.03 * f, (a, x, z) => kit.cone([c[0] + x, c[1], c[2] + z], [c[0] + x * 1.9, c[1] - 0.16, c[2] + z * 1.7], 0.06, down));
  }

  // Tail tuft, and three claws on every foot.
  kit.ball(b.tailTip, [0.07, 0.08, 0.13], down);
  for (const foot of [b.frontFootR, b.frontFootL, b.backFootR, b.backFootL]) {
    for (let i = -1; i <= 1; i++) kit.cone([foot[0] + i * 0.03, foot[1], foot[2]], [foot[0] + i * 0.045, 0.005, foot[2] + 0.08], 0.018, claw);
  }
}`;

const FISHING_BOAT = `const { color, mix, positionLocal, mx_noise_float, smoothstep, sin, step, fract, time } = TSL;

function build() {
  // Fishing boat: 1. curved painted hull 2. small wheelhouse 3. mast with a red sail 4. boom and rigging 5. crates and barrels 6. lamp 7. buoys on the side
  const grain = sin(positionLocal.z.mul(4).add(mx_noise_float(positionLocal.mul(6)).mul(3)).mul(8)).mul(0.5).add(0.5);
  const paint = kit.mat({ color: mix(color('#e9e4d6'), color('#1f6f8b'), step(0.16, positionLocal.y)), roughness: 0.5 });
  const planks = kit.mat({ color: mix(color('#8a5a30'), color('#c79a62'), grain), roughness: 0.8 });
  const white = kit.mat({ color: '#f3efe4', roughness: 0.6 });
  const canvas = kit.mat({ color: mix(color('#a3281e'), color('#d4553f'), step(0.5, fract(positionLocal.y.mul(5)))), roughness: 0.95 });
  const rope = kit.mat({ color: '#d8c08a', roughness: 1 });
  const buoy = kit.mat({ color: '#f07a1c', roughness: 0.4 });
  const lamp = kit.mat({ color: '#ffe9a8', glow: color('#ffb52e').mul(sin(time.mul(3)).mul(0.3).add(1.5)) });

  const h = kit.hull({ length: 2.0, width: 0.7, depth: 0.38, mat: paint, deck: planks });
  const d = h.deckY;

  // Everything stands ON the deck: a box of height 0.4 has its centre at d + 0.2.
  kit.box([0, d + 0.2, -0.5], [0.4, 0.4, 0.42], white);
  kit.box([0, d + 0.42, -0.5], [0.5, 0.05, 0.52], planks);
  kit.box([0, d + 0.27, -0.28], [0.28, 0.14, 0.02], buoy);

  // Mast, boom, and a sail between them that reaches both.
  const top = d + 1.35;
  kit.limb([0, d - 0.05, 0.12], [0, top, 0.12], 0.035, 0.02, planks);
  kit.limb([0, d + 0.3, 0.12], [0.1, d + 0.36, -0.75], 0.02, 0.015, planks);
  kit.fan([0, top - 0.05, 0.12], [[0, d + 0.32, 0.12], [0.16, d + 0.36, -0.3], [0.1, d + 0.38, -0.74]], canvas, 0.05);
  kit.limb([0, top, 0.12], h.bow, 0.006, 0.006, rope);
  kit.limb([0, top, 0.12], h.stern, 0.006, 0.006, rope);
  kit.ball([0, top + 0.04, 0.12], 0.05, lamp);

  // Deck cargo and side buoys.
  kit.box([0.12, d + 0.07, 0.42], [0.18, 0.14, 0.18], planks, [0, 20, 0]);
  kit.lathe([-0.13, d, 0.4], [[0.06, 0], [0.08, 0.09], [0.06, 0.18], [0, 0.18]], planks, 16);
  for (let i = 0; i < 3; i++) kit.mirror(kit.ball([0.35, 0.28, -0.45 + i * 0.35], [0.05, 0.08, 0.06], buoy));
}`;

const WINDMILL = `const { color, mix, positionLocal, mx_noise_float, smoothstep, step, fract, floor, min, float } = TSL;

function build() {
  // Windmill: 1. tapered stone tower 2. domed cap 3. four big lattice sails 4. door with steps 5. lit windows 6. balcony ring 7. flag
  const row = floor(positionLocal.y.mul(14));
  const across = fract(positionLocal.x.add(positionLocal.z).mul(7).add(row.mul(0.5)));
  const joint = min(step(0.1, fract(positionLocal.y.mul(14))), step(0.07, across));
  const stone = kit.mat({ color: mix(color('#6f665c'), mix(color('#b3a694'), color('#d2c6b2'), mx_noise_float(positionLocal.mul(9)).mul(0.5).add(0.5)), joint), roughness: 0.95 });
  const trim = kit.mat({ color: '#e6dcc8', roughness: 0.8 });
  const roof = kit.mat({ color: mix(color('#7d2f22'), color('#b5523a'), fract(positionLocal.y.mul(18))), roughness: 0.7 });
  const wood = kit.mat({ color: '#7a4c26', roughness: 0.85 });
  const cloth = kit.mat({ color: '#f4eedd', roughness: 1 });
  const light = kit.mat({ color: '#ffd27a', glow: '#ff9d2e' });

  const t = kit.turret({ radius: 0.42, height: 1.5, taper: 0.72, battlements: 10, mat: stone, trim });

  // Cap closes the top: its base is at t.top, below the rim.
  kit.lathe([0, t.top, 0], [[t.radius * 0.95, 0], [t.radius * 0.9, 0.18], [t.radius * 0.55, 0.36], [0, 0.46]], roof);
  kit.limb([0, t.top + 0.4, 0], [0, t.top + 0.75, 0], 0.012, 0.01, wood);
  kit.fan([0, t.top + 0.74, 0], [[0.26, t.top + 0.7, 0], [0.24, t.top + 0.58, 0], [0, t.top + 0.56, 0]], roof, 0.1);

  // Four sails turn about a hub that sticks out of the cap.
  const hy = t.top + 0.14, hz = t.radius + 0.16;
  kit.limb([0, hy, 0], [0, hy, hz], 0.06, 0.05, wood);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.5, c = Math.cos(a), s = Math.sin(a);
    const at = (along, side) => [c * along - s * side, hy + s * along + c * side, hz];
    kit.limb([0, hy, hz], at(0.95, 0), 0.025, 0.015, wood);
    kit.fan(at(0.2, 0), [at(0.95, 0), at(0.95, 0.22), at(0.22, 0.2)], cloth, 0);
    for (let k = 0; k < 4; k++) kit.limb(at(0.3 + k * 0.2, 0), at(0.3 + k * 0.2, 0.22), 0.009, 0.009, wood);
  }

  // Door, steps and windows sit ON the wall: wallAt(y) is its radius at that height.
  kit.box([0, 0.2, t.wallAt(0.2)], [0.2, 0.4, 0.06], wood);
  kit.box([0, 0.42, t.wallAt(0.42)], [0.26, 0.05, 0.1], trim);
  for (let i = 0; i < 2; i++) kit.box([0, 0.03 + i * 0.04, t.wallAt(0) + 0.14 - i * 0.05], [0.34, 0.05, 0.12], trim);
  kit.around(5, 1, (a, x, z) => {
    const y = 0.8, r = t.wallAt(y);
    kit.ball([x * r, y, z * r], [0.05, 0.085, 0.05], light);
    kit.box([x * r, y - 0.1, z * r], [0.12, 0.025, 0.12], trim);
  });
}`;

/** One worked example per kind of title, each rendered by scripts/content/tsl-object checks. */
export const EXAMPLES = {
  person: { title: 'Angler', code: ANGLER, rig: 'person', about: 'one human or human-shaped figure: a profession, warrior, hero, wizard, robot, angel, mermaid' },
  beast: { title: 'Griffin', code: GRIFFIN, rig: 'beast', about: 'an animal, bird, dinosaur, dragon or other four-legged, two-legged or flying creature' },
  boat: { title: 'Fishing boat', code: FISHING_BOAT, rig: 'hull', about: 'a ship or boat' },
  tower: { title: 'Windmill', code: WINDMILL, rig: 'turret', about: 'a tower, castle, fort, lighthouse or other tall or fortified building' },
  object: { title: 'Rooster', code: ROOSTER, rig: '', about: 'anything else: plant, food, tool, furniture, vehicle, house, fire, crystal, fish, insect' },
};

/** The first question: which base does this title start from? Its answer must be one of the keys. */
export const kindFor = (title) =>
  `Which kind of 3D model is "${title}"?\n${Object.entries(EXAMPLES).map(([k, e]) => `${k}: ${e.about}`).join('\n')}\nExamples: Pirate = person. Wolf = beast. Eagle = beast. Canoe = boat. Fortress = tower. Oak tree = object. Guitar = object. Truck = object.\nPlants and things are never beasts. Answer with one word: ${Object.keys(EXAMPLES).join(', ')}.`;
export const parseKind = (reply) => {
  const words = reply.toLowerCase().match(/[a-z]+/g) ?? [];
  return words.find((w) => w in EXAMPLES) ?? 'object';
};

/** A rule, not a hope: told in prose alone, the model skipped the rig about half the time. */
export const rigProblem = (kind, code) => {
  const rig = EXAMPLES[kind]?.rig;
  return rig && !code.includes(`kit.${rig}(`) ? [`start from const base = kit.${rig}({ ... }) and attach your own parts to the points it returns, as in the example. Do not build the ${kind === 'boat' ? 'hull' : kind === 'tower' ? 'tower walls' : 'body'} by hand`] : [];
};

export const systemFor = (kind) => `You are a 3D modeller who writes JavaScript for three.js r187 using TSL (Three.js Shading Language).
You are given a TITLE. You write one function, build(), that models that object so well that a person who has not seen the title can name it from its silhouette.

OUTPUT: one JavaScript code block and nothing else. First line: a const destructuring what you use from TSL. Then function build() { ... }. No imports, no exports, no markdown outside the block.
Two names already exist: TSL and kit. Nothing else does: no THREE, no window, no document, no scene, no GLSL strings.

SPACE: y is up, the ground is y = 0, the object faces +Z, its right side is +X. Build it roughly 2 units tall or long. All coordinates are absolute, in that one space.

KIT (each call adds a part and returns it; mat is always a material from kit.mat)
kit.mat({ color, roughness, metalness, glow, opacity, displace, flat })
   color, glow: '#hex' or a TSL color node. roughness, metalness, opacity: number or float node. displace: float node, pushes the surface out (keep it under 0.05). flat: true for faceted rock or crystal.
kit.ball([x,y,z], r or [rx,ry,rz], mat)              sphere or ellipsoid
kit.limb([from], [to], r0, r1, mat)                  straight tapered rod with round ends: arms, legs, poles, blades, beams
kit.tube([[x,y,z], ...], [r, r, ...], mat)           smooth curve through the points with changing thickness: necks, tails, bows, horns, ropes, cloth rolls
kit.cone([base centre], [tip], r, mat)               spikes, claws, teeth, roofs, hats
kit.box([centre], [w,h,d], mat, [degX,degY,degZ])    rotation is optional
kit.lathe([x,y,z], [[radius, y], ...], mat)          any round turned shape: walls, pots, robes, bells, columns, hulls of towers
kit.slab([centre], [[x,y], ...], depth, mat, [deg])  flat outline in X/Y with thickness in Z: shields, battlements, signs, sails
kit.fan([hub], [[tip], [tip], ...], mat, scallop)    skin stretched from a hub across 2 or more tips: wings, sails, fins, capes
kit.ring([centre], radius, thickness, mat, 'x'|'y'|'z')  torus around that axis
kit.mirror(part, part, ...)                          copies parts to the other side (x becomes -x)
kit.around(n, radius, (angle, x, z, i) => { ... })   runs your function n times around a circle

RIGS: for a figure, creature, boat or tower, ALWAYS start from the rig. It gets anatomy and joints right and returns points ([x,y,z]) to attach your own parts to. ${EXAMPLES[kind].rig ? `This title needs kit.${EXAMPLES[kind].rig}.` : 'This title may not need one.'} The rig is only the base: what makes the title recognisable is what you add.
const p = kit.person({ height, bulk, skin, top, bottom, shoes, robe, handR:[x,y,z], handL:[x,y,z], footR, footL, lean })
   A human with a face, arms and legs. skin/top/bottom/shoes are materials (required), robe is an optional material for a long gown. handR and handL are where the hands reach: choose them for the pose, at most 0.33*height from the shoulder. The shoulders are at y = 0.77*height, x = +-0.125*height. bulk 0.8 thin, 1.4 heavy.
   Returns head, headTop, headRadius, face, neck, chest, back, belt, beltRadius, hips, shoulderR/L, elbowR/L, handR/L, kneeR/L, footR/L.
   Add: hat or hair or helmet at headTop, clothing details at belt and back, and held things AT p.handR and p.handL.
const b = kit.beast({ length, legs, bulk, neck, neckUp, head, snout, tail, tailUp, feet, body, limbs, belly })
   An animal or monster. length: body; legs: leg length; bulk: body radius; neck: neck length; neckUp 0 (forward) to 1 (straight up); head: head radius; snout: snout length; tail: length; tailUp -0.5 to 1; feet 4 or 2 (2 = upright). body, limbs, belly are materials. Has eyes.
   Horse: { length:1.2, legs:0.75, bulk:0.2, neck:0.45, neckUp:0.65, head:0.12, snout:0.22, tail:0.5, tailUp:-0.5 }. Bird: { feet:2, length:0.7, legs:0.25, bulk:0.24, neck:0.05, neckUp:0.9, head:0.17, snout:0, tail:0.3, tailUp:-0.3 } plus a kit.cone beak. Dragon: { length:1.3, legs:0.45, bulk:0.24, neck:0.6, neckUp:0.65, head:0.15, snout:0.25, tail:1.2, tailUp:0.4 } with skin wings, horns and back spikes. Lizard: { length:1.1, legs:0.18, bulk:0.14, neck:0.1, neckUp:0.1, head:0.12, snout:0.18, tail:1.2 }.
   Returns head, headTop, headRadius, snoutTip, eyeR/L, neck, chest, shoulders, back, hips, tailTip, bodyRadius, frontFootR/L and backFootR/L (footR/L when feet is 2).
   Add: horns, ears, mane, spikes along the back, claws, beak, stripes.
kit.wings({ at: b.shoulders, span, lift, sweep, drop, mat, bone, feathers })   both wings; span is the length of ONE wing; feathers: true ONLY for birds, angels and griffins; dragons, bats and demons have skin wings (feathers: false)
const h = kit.hull({ length, width, depth, mat, deck })   boat along Z, bow at +Z. Returns deckY, bow, stern. Masts are limbs that start at y = h.deckY; sails are fans or slabs in the X/Y plane across the mast.
const t = kit.turret({ at, radius, height, taper, square, battlements, mat, trim })   standing tower. Returns top, rim, radius, wallAt(y) = wall radius at that height, for placing doors and windows ON the wall.

MODELLING RULES
1. Start from what makes the title recognisable: list its 4 to 7 defining features in one comment, then build every one of them. Exaggerate them.
2. Add 20 to 60 parts of your own beyond any rig. Get proportions and pose right first, then add detail such as eyes, claws, straps, stones, windows.
3. Parts must overlap where they join. A neck starts inside the body and ends inside the head. Held items touch the hand.
4. Build one side, then kit.mirror it. Do not mirror things that belong to one side only, such as a held weapon.
5. Use curves (tube) for organic shapes and a natural pose. Avoid stacks of plain spheres.
6. kit.box and kit.ball are placed by their CENTRE: a box of height 0.4 standing on y = 1 has its centre at y = 1.2. kit.lathe is placed by its base.
7. Held bows, staffs and swords are upright: vary y, and pass through the hand point.
8. Shapes take plain numbers only. TSL nodes belong only inside kit.mat.
9. Avoid near-black colours; dark things need a mid-tone and a lighter trim to be readable.
10. Use 4 or more materials with clearly different colours. Give the main ones a pattern made of TSL nodes: scales, bricks, wood grain, cloth, rust, veins. Use glow only for things that give off light.

TSL RULES
- Nodes are combined with methods, never with + - * /: a.add(b), a.sub(b), a.mul(b), a.div(b). JavaScript operators are only for plain numbers.
- Useful: color, float, vec2, vec3, mix, smoothstep, step, clamp, saturate, abs, sin, cos, fract, floor, mod, min, max, pow, dot, length, normalize, positionLocal, normalLocal, positionViewDirection, normalView, uv, time, oscSine, mx_noise_float (-1 to 1), mx_fractal_noise_float, mx_worley_noise_float (0 to 1, cells), mx_cell_noise_float, triNoise3D.
- positionLocal is the point in the object's own space, the same space as your coordinates. Multiply it to make a pattern finer: positionLocal.mul(12).
- Rim light: float(1).sub(saturate(dot(normalView, positionViewDirection))).pow(3).
- time is a node, not a function. Old names such as timerLocal, positionGeometry.xyz strings and tslFn do not exist here.
- mix needs its first two arguments to be the same type: color('#a') with color('#b').

EXAMPLE, title "${EXAMPLES[kind].title}":
\`\`\`js
${EXAMPLES[kind].code}
\`\`\`
That shows the METHOD only. Its colours, clothes, held things and features belong to ${EXAMPLES[kind].title}, not to your title: choose your own, and leave out everything your title does not have.`;

/** What a style asks of the model. How the style LOOKS is the kit's job (STYLES in kit.js). */
export const STYLE_HINTS = {
  standard: '',
  realistic: 'The style is realistic and highly detailed: natural proportions, muted natural colours, and 60 to 110 parts of your own with small details such as buckles, seams, wrinkles, rivets and wear.',
  lowpoly: 'The style is low poly: 12 to 35 bold, chunky parts of your own, clear flat colours, no tiny details.',
  anime: 'The style is anime: bright saturated colours, clean shapes with little surface noise, slightly large head and eyes, sweeping hair, cloth and horns.',
  manga: 'The style is black and white manga: strong light and dark contrast between neighbouring parts, bold shapes, sharp points.',
};

export const BRIEF_SYSTEM = `You are a sculptor planning a 3D model for someone who will build it from simple tapered rods, curves, ellipsoids, cones, boxes, turned shapes and stretched skins.
Space: y up, ground at y = 0, the object faces +Z, its right side is +X, about 2 units tall or long.
Given a title, answer in under 350 words of plain text:
1. DEFINING FEATURES: the 5 to 7 things that make a stranger name it from its silhouette.
2. POSE: one natural, characteristic pose.
3. PARTS: one line each, with approximate [x, y, z] start and end points or centre and size, and thickness. Say which parts are mirrored. Joined parts must share a point.
4. COLOURS: 4 to 6 materials with a hex colour and a surface pattern each.
No code.`;

export const askFor = (title, brief, hint = '') =>
  `TITLE: ${title}${hint ? `\n${hint}` : ''}${brief ? `\n\nPLAN (follow its features and pose; correct any coordinates that do not join up):\n${brief}` : ''}\n\nWrite build() for this title.`;

export const repairFor = (errors) =>
  `That version has problems:\n${errors.map((e) => `- ${e}`).join('\n')}\n\nReturn the complete corrected code in one block. Keep everything that worked.`;

export const improveFor = (title, notes) =>
  `The code runs. A reviewer looked at renders of it from four sides and compared them with the title "${title}":\n${notes}\n\nImprove the model: fix those points, sharpen the silhouette, and add missing detail. Return the complete code in one block.`;