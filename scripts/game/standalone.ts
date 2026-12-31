/**
 * Builds each game as one HTML file that plays by itself, also without the internet (F294.16): code, pictures and
 * sounds are all in the page. They go to static/play/, are made with every build and are not committed.
 * By hand: npx tsx scripts/game/standalone.ts
 *
 * The app adds a person's own answers and pictures to a copy of it (src/lib/game/maker/file.ts).
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { svelte, vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { build, type Plugin, type Rollup } from 'vite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), of = (...p: string[]) => path.join(ROOT, ...p);
export const GAMES = { claw: 'Candy claw', soccer: 'Soccer shootout' } as const;
export type Game = keyof typeof GAMES;
const KIND: Record<string, string> = { webp: 'image/webp', mp3: 'audio/mpeg' };
const text = (file: string) => readFileSync(of(file), 'utf8').trim();
const plain = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function filesOf(game: Game): Record<string, string> {
  const out: Record<string, string> = {};
  for (const dir of [`/assets/${game}`, `/sound/${game}`]) for (const f of readdirSync(of('static', dir)).sort()) {
    const kind = KIND[path.extname(f).slice(1)]; if (kind) out[`${dir}/${f}`] = `data:${kind};base64,${readFileSync(of('static', dir, f)).toString('base64')}`;
  }
  return out;
}

export async function standalone(game: Game): Promise<string> {
  const made = await build({
    root: ROOT, configFile: false, mode: 'production', logLevel: 'error', publicDir: false, 
    // In the app a game somebody made comes from the browser's storage; here it comes from the page.
    resolve: { alias: [{ find: '$lib/game/maker/games', replacement: of('src/lib/game/alone/games.ts') }, { find: '$lib', replacement: of('src/lib') }] }, define: { 'import.meta.env.DEV': 'false' },
    plugins: [svelte({ configFile: false, preprocess: vitePreprocess(), emitCss: true })],
    build: { write: false, cssCodeSplit: false, modulePreload: false, assetsInlineLimit: 0, reportCompressedSize: false, rollupOptions: { input: of(`src/lib/game/alone/${game}.ts`), output: { format: 'iife', codeSplitting: false } as Rollup.OutputOptions } },
  }) as Rollup.RollupOutput;
  const chunks = made.output.filter((o) => o.type === 'chunk'), code = chunks.map((o) => o.code).join('\n');
  const stray = chunks.flatMap((o) => o.moduleIds).find((id) => /\/dexie\/|\/lib\/storage\/db/.test(id)); if (stray) throw new Error(`${game}: the app's storage came along: ${stray}`);
  const files = filesOf(game);
  // The app's own letter shapes stay out: they are 300 kB, and their license is for use on a site.
  const css = made.output.filter((o) => o.type === 'asset' && o.fileName.endsWith('.css')).map((o) => String((o as Rollup.OutputAsset).source)).join('\n').replace(/@font-face\s*{[^}]*}/g, '').replace(/url\((['"]?)(\/assets\/[^'")]+)\1\)/g, (all, _q, url: string) => { if (!files[url]) throw new Error(`${game}: ${url} is not in the file`); return `url(${files[url]})`; });
  const credits = [text(`static/assets/licenses/${game}.txt`), text(`static/assets/licenses/${game}-sounds.txt`), text('static/assets/licenses/maker.txt'), `The code\n\nReckons.AI\n${text('LICENSE')}`, `three.js\n${text('node_modules/three/LICENSE')}`, `Svelte\n${text('node_modules/svelte/LICENSE.md')}`].join('\n\n――――――――――\n\n');
  // Nothing may be asked of the internet: the page itself forbids it.
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="reckons-plays" content="${game}"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';img-src data: blob:;media-src data: blob:;connect-src data: blob:"><title>${GAMES[game]}</title><!--game-head--><style>${css.replace(/<\/style/gi, '<\\/style')}
:root{--font-display:system-ui,sans-serif;--font-body:system-ui,sans-serif;--font-mono:system-ui,sans-serif}</style></head><body><noscript>This is a game. Open the file in a web browser such as Chrome, Edge, Firefox or Safari.</noscript><script type="text/plain" id="game-credits">${plain(credits)}</script><script type="application/json" id="game-files">${JSON.stringify(files)}</script><!--game-more--><script>${code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}</script></body></html>`;
}
export async function writeAll(): Promise<void> {
  mkdirSync(of('static/play'), { recursive: true });
  for (const game of Object.keys(GAMES) as Game[]) writeFileSync(of(`static/play/${game}.html`), await standalone(game));
}

/** Makes them before the app is built, and when they are first asked for while developing. */
export function standaloneGames(): Plugin {
  const once = new Map<Game, Promise<string>>(); let all: Promise<void> | null = null;
  return {
    name: 'standalone-games',
    async buildStart() { if (this.environment.mode === 'build') await (all ??= writeAll()); },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const game = /^\/play\/(\w+)\.html(?:\?|$)/.exec(req.url ?? '')?.[1] as Game | undefined; if (!game || !Object.hasOwn(GAMES, game)) return next();
        if (!once.has(game)) { const p = standalone(game); once.set(game, p); p.catch(() => once.delete(game)); }
        once.get(game)!.then((html) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); }, next);
      });
    },
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await writeAll();
