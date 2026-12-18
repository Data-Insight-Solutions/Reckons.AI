/** Manual queue job. Uses the existing local generation pipeline; leaves proposals outside Git. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { generateStage, type Brief } from '../content/gen-assets';

if (!process.argv.includes('--generate')) {
  console.log('Manual job: queue spell-canvas-assets with --generate. No generation performed.');
} else {
  const root = join(process.env.XDG_STATE_HOME || join(homedir(), '.local/state'), 'reckons/spell-assets', new Date().toISOString().replace(/[:.]/g, '-'));
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const diorama = process.argv.includes('--diorama');
  const objects = diorama ? [
    'a moonlit wizard study, soaring vaulted violet stonework, intricately carved bookshelves, weathered brass astrolabes, candlelight on polished walnut, a tall arched window with distant whimsical towers and a crescent moon, velvet curtains, patterned rugs and subtle cauldron glow',
    'an ember-lit alchemist workshop, honey-coloured timber beams, intricate copper pipework, glowing brick furnace, orderly workbenches and apothecary shelves, intricate hand tools, glassware, sparks behind glass, a deep rear corridor with amber lanterns',
    'a glass-roofed enchanted conservatory opening into a deep ancient forest, delicate iron arches, luminous moss, ferns and twisting roots, tiny warm lamps, glazed tiles, sparkling dew, layers of green foliage receding into blue mist'
  ]
    : ['balloon with a knot and string', 'wooden dropping box', 'small rabbit', 'small bird', 'five-point star', 'iridescent bubble'];
  const names = diorama ? ['moon-study-backdrop', 'ember-workshop-backdrop', 'glass-grove-backdrop'] : ['balloon', 'box', 'rabbit', 'bird', 'star', 'bubble'];
  const report: unknown[] = [];
  for (const [i, object] of objects.entries()) {
    const directory = join(root, names[i]); mkdirSync(directory, { recursive: true });
    const brief: Brief = { slug: names[i], label: `Spell Canvas ${names[i]}`, role: diorama ? 'background' : 'node', seed: 31400 + i, gaussians: diorama ? 65536 : 32768,
      ...(diorama ? { imageSize: { width: 1536, height: 1024 } } : {}),
      imagePrompt: diorama ? `Full-frame immersive storybook environment painting of ${object}. High detail, tactile materials, cinematic light, beautiful miniature craftsmanship with convincing depth, near foreground, middle distance and far vista. View into the scene, not an isolated dollhouse on a base. Fill every edge; no border or surrounding void. Keep the central play area and lower foreground calm and uncluttered, with subtle floor shadows. Empty display plinths at the sides for separately rendered interactive objects. No people, balloons, treasure chests, closed doors, lettering, UI or franchise emblems. Composition must also work cropped to a central portrait view.`
        : `One ${object}, complete silhouette, low-poly handcrafted storybook prop. Deep teal, muted rose, warm brass accents. Generic wizard study, no text, no people, plain dark blue background.`,
      videoPrompt: `A gentle orbit around one ${object}, unchanged shape, soft moonlit studio lighting.` };
    const stages: Record<string, unknown> = {};
    // The current backdrop request is a full-frame image. Only object proposals need a splat.
    for (const stage of diorama ? ['image'] as const : ['image', 'splat'] as const) {
      const receipt = await generateStage(stage, brief, directory); stages[stage] = receipt;
      writeFileSync(join(directory, 'receipt.json'), JSON.stringify({ brief, stages }, null, 2));
      if (!receipt.check.pass) throw new Error(`${names[i]} ${stage} failed its generation checks. Review the private receipt; nothing was published.`);
    }
    report.push({ object: names[i], stages });
  }
  writeFileSync(join(root, 'review.json'), JSON.stringify({ status: 'needs-human-review', assets: report }, null, 2));
  console.log(`${names.length} asset proposals ready for local review in ${root}. No source or public assets changed.`);
}
