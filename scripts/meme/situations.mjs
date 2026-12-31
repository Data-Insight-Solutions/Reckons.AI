/**
 * The drawings of the meme maker (F161), drawn 2026-12-30 with FLUX.2 klein 4B (Apache-2.0) through static/runner.mjs.
 * Each is a situation that everybody knows from memes, with our own characters: the well-known photos belong to
 * somebody, and they show somebody's face. So there are no people here, and no drawing that repeats a well-known one.
 *   npm run runner            first, in another window
 *   node scripts/meme/situations.mjs OUT_FOLDER PORT CODE_FILE [name ...]
 */
import { readFileSync, writeFileSync } from 'node:fs';
const STYLE = 'Bold colorful cartoon illustration, thick clean ink outlines, flat bright colors, funny expressive faces, simple uncluttered background. No text, no letters, no signs with writing.';
export const DRAWN = {
  'two-doors': ['A nervous sweating badger in an orange knitted hat stands in the middle of a hallway with its back to the viewer, looking back over its shoulder with a worried face, between exactly two big closed doors: the left door is red, the right door is blue. Plain pale wall, a lot of empty wall above the doors.', 31],
  'all-fine': ['A calm smiling turtle sits in an armchair in a living room and drinks a cup of tea, while water pours through the ceiling, furniture floats around, and the flood reaches the armrests. The turtle does not care.', 12],
  'new-thing': ['A fox walks along a park path hand in hand with a squirrel. The fox turns its head back and stares with big heart-shaped eyes at a shiny golden bicycle standing behind them. The squirrel looks shocked and offended at the fox.', 13],
  'no-yes': ['A comic with exactly two panels, one above the other, divided by one black line. The same round green frog with a tall white chef hat sits at the left edge of both panels behind a small table. UPPER PANEL: the frog is disgusted, eyes shut, tongue out, and pushes a plate away with both hands. LOWER PANEL: the frog is delighted, big smile, sparkling eyes, and hugs a plate. The right half of both panels is one plain pale color and completely empty.', 32],
  'waiting': ['A very old sloth with a long white beard sits on a bench at a bus stop, covered in cobwebs, plants growing over its legs, looking at a wristwatch. Empty road.', 15],
  'big-plan': ['A wild-eyed raccoon with messy fur waves its arms in front of a wall covered with pinned blank papers and photos connected by red string, explaining a mad theory.', 16],
  'too-late': ['A goat in a party hat holding a present arrives cheerfully through an open door into a room where the party is over: popped balloons, empty plates, confetti on the floor, one tired owl sweeping with a broom.', 17],
  'victory': ['A tiny hamster in a red cape stands proudly on top of a small anthill like a mountain hero, fists on hips, dramatic sunrise rays behind, wind in the cape.', 18],
  'surprise': ['Close-up of an owl with enormous round shocked eyes and a wide open beak, feathers standing up in all directions, both wings pressed to its cheeks. Plain teal background.', 29],
};
const [out, port, codeFile, ...only] = process.argv.slice(2), at = `http://localhost:${port}`, h = { authorization: `Bearer ${readFileSync(codeFile, 'utf8').trim()}`, 'content-type': 'application/json' };
for (const [name, [what, seed]] of Object.entries(DRAWN)) {
  if (only.length && !only.includes(name)) continue;
  const { id, error } = await (await fetch(`${at}/jobs`, { method: 'POST', headers: h, body: JSON.stringify({ kind: 'picture', prompt: `${what} ${STYLE}`, width: 1024, height: 1024, seed }) })).json(); if (error) throw new Error(error);
  for (;;) { await new Promise((r) => setTimeout(r, 500)); const s = await (await fetch(`${at}/jobs/${id}`, { headers: h })).json(); if (s.state === 'done') break; if (s.state === 'failed') throw new Error(s.error); }
  writeFileSync(`${out}/${name}.img`, Buffer.from(await (await fetch(`${at}/jobs/${id}/result`, { headers: h })).arrayBuffer())); console.log(name);
}
