/**
 * Which npm packages load before anyone asks for them (F334.2): follow the import statements that run
 * at once from a starting file, and stop at `import()`, which waits. Type-only imports are erased by
 * the compiler, so they do not count. Reads text, runs nothing.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const STATIC = /(?:^|[;\n>])\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/g;
const ENDINGS = ['', '.ts', '.svelte', '.svelte.ts', '.js', '/index.ts', '/index.js'];

/** `@scope/name/deep` and `name/deep` both belong to the package. */
export const packageOf = (spec: string): string => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');

function resolveLocal(root: string, from: string, spec: string): string | null {
  const base = spec.startsWith('$lib') ? path.join(root, 'src/lib', spec.slice(4)) : path.resolve(path.dirname(from), spec);
  const clean = base.replace(/\?.*$/, '');
  for (const end of ENDINGS) {
    const p = clean + end;
    if (existsSync(p) && statSync(p).isFile()) return p;
  }
  const ts = clean.replace(/\.js$/, '.ts');
  return existsSync(ts) && statSync(ts).isFile() ? ts : null;
}

/** Package name → the chain of files which first pulled it in, starting file first. */
export function packagesLoadedBy(root: string, entries: string[]): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const parent = new Map<string, string | null>(entries.map((e) => [path.join(root, e), null]));
  const queue = [...parent.keys()];
  const chain = (f: string) => { const out: string[] = []; for (let at: string | null = f; at; at = parent.get(at) ?? null) out.unshift(path.relative(root, at)); return out; };
  while (queue.length) {
    const file = queue.shift()!;
    if (!/\.(ts|js|svelte)$/.test(file)) continue;
    const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/<!--[\s\S]*?-->/g, '');
    for (const [, spec] of code.matchAll(STATIC)) {
      if (spec.startsWith('.') || spec.startsWith('$lib')) {
        const next = resolveLocal(root, file, spec);
        if (next && !parent.has(next)) { parent.set(next, file); queue.push(next); }
      } else if (!spec.startsWith('$') && !spec.startsWith('node:')) {
        const name = packageOf(spec);
        if (!found.has(name)) found.set(name, chain(file));
      }
    }
  }
  return found;
}
