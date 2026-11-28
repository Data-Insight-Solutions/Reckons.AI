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
  const objects = diorama ? ['architectural dollhouse diorama of a moonlit wizard study, arched opening onto distant whimsical towers under a crescent moon, layered violet stonework, carved shelves, brass lanterns, floating candles, hanging plants, circular woven rug, gentle cauldron glow, physically modeled depth and occlusion, empty foreground for a game, no flat painted furniture, original architecture with no franchise emblems']
    : ['balloon with a knot and string', 'wooden dropping box', 'small rabbit', 'small bird', 'five-point star', 'iridescent bubble'];
  const names = diorama ? ['moon-study-diorama'] : ['balloon', 'box', 'rabbit', 'bird', 'star', 'bubble'];
  const report: unknown[] = [];
  for (const [i, object] of objects.entries()) {
    const directory = join(root, names[i]); mkdirSync(directory, { recursive: true });
    const brief: Brief = { slug: names[i], label: `Spell Canvas ${names[i]}`, role: diorama ? 'background' : 'node', seed: 31400 + i, gaussians: diorama ? 65536 : 32768,
      imagePrompt: diorama ? `${object}. High quality miniature craftsmanship, soft violet and warm brass, convincing ambient occlusion and shadows, near/middle/far layers. No text or people.`
        : `One ${object}, complete silhouette, low-poly handcrafted storybook prop. Deep teal, muted rose, warm brass accents. Generic wizard study, no text, no people, plain dark blue background.`,
      videoPrompt: `A gentle orbit around one ${object}, unchanged shape, soft moonlit studio lighting.` };
    const stages: Record<string, unknown> = {};
    for (const stage of ['image', 'splat'] as const) {
      const receipt = await generateStage(stage, brief, directory); stages[stage] = receipt;
      writeFileSync(join(directory, 'receipt.json'), JSON.stringify({ brief, stages }, null, 2));
      if (!receipt.check.pass) throw new Error(`${names[i]} ${stage} failed its generation checks. Review the private receipt; nothing was published.`);
    }
    report.push({ object: names[i], stages });
  }
  writeFileSync(join(root, 'review.json'), JSON.stringify({ status: 'needs-human-review', assets: report }, null, 2));
  console.log(`${names.length} asset proposals ready for local review in ${root}. No source or public assets changed.`);
}
