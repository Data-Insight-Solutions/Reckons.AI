/**
 * F318.1 — starting and stopping a local job's processes the same way on Linux, macOS and Windows.
 *
 * Linux and macOS behave exactly as before: argv is spawned as given, a job gets its own process
 * group, a stop signals the group, and a command string runs in /bin/bash. Only Windows differs:
 *
 *  - npm, npx and tsx are .cmd shims there, which Node will not spawn without a shell, and a shell
 *    would re-parse the arguments. They are resolved to node plus the script each shim runs.
 *  - Windows has no process groups and no SIGTERM for console programs. A job's tree is stopped
 *    with `taskkill /T /F`, which is always forceful; nothing gentler reaches a console tree.
 *  - There is no /bin/bash. A command string is parsed here instead: leading NAME=value
 *    assignments and $NAME / ${NAME} / ${NAME:-default} expansions are supported, because the job
 *    and schedule definitions use them. Pipes, &&, ;, redirection, globs and $(…) are REFUSED
 *    with that reason, never run in a different meaning (kb:cross-platform-queue).
 *
 * WEAKNESS, said out loud: the Windows paths are verified by unit tests here and by the CI runner
 * smoke (scripts/agent/queue-smoke.ts), not yet on a person's Windows machine (F318.1 done-test).
 */
import { execFileSync, execSync, spawnSync, type ExecSyncOptions, type SpawnOptions } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export type Resolved = { file: string; args: string[] };
type ResolveOpts = { platform?: NodeJS.Platform; cwd?: string; nodePath?: string; exists?: (p: string) => boolean };

const shimName = (cmd: string): string => path.win32.basename(cmd).toLowerCase().replace(/\.(cmd|bat|ps1|exe)$/, '');

/** What to spawn for a job's argv. Unchanged everywhere but Windows (see the header). Pure but for `exists`. */
export function resolveCommand(argv: readonly string[], opts: ResolveOpts = {}): Resolved {
  const [first, ...rest] = argv;
  const platform = opts.platform ?? process.platform;
  if (platform !== 'win32' || first === undefined) return { file: first, args: rest };
  const node = opts.nodePath ?? process.execPath;
  const exists = opts.exists ?? existsSync;
  const name = shimName(first);
  if (name === 'node') return { file: node, args: rest };
  if (name === 'npm' || name === 'npx') {
    // Node's Windows installer (and setup-node, nvm-windows) puts npm beside node.exe.
    const cli = path.win32.join(path.win32.dirname(node), 'node_modules', 'npm', 'bin', `${name}-cli.js`);
    if (exists(cli)) return { file: node, args: [cli, ...rest] };
  }
  if (name === 'tsx') {
    // node_modules/.bin/tsx(.cmd) -> node_modules/tsx/dist/cli.mjs; a bare `tsx` resolves from cwd.
    const fromBin = /[\\/]node_modules[\\/]\.bin[\\/]/i.test(first)
      ? path.win32.join(path.win32.dirname(first), '..', 'tsx', 'dist', 'cli.mjs') : undefined;
    const fromCwd = path.win32.join(opts.cwd ?? process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const cli = [fromBin, fromCwd].find((p) => p !== undefined && exists(p));
    if (cli) return { file: node, args: [cli, ...rest] };
  }
  return { file: first, args: rest };
}

/** Spawn options that let stopTree reach every process of a job. */
export function treeSpawnOptions(platform: NodeJS.Platform = process.platform): Pick<SpawnOptions, 'detached' | 'windowsHide'> {
  // POSIX: its own process group, so a group signal reaches grandchildren. Windows: detached would open
  // a console window per job, and taskkill /T finds the tree by parent id without a group.
  return platform === 'win32' ? { detached: false, windowsHide: true } : { detached: true };
}

type Run = (cmd: string, args: string[], opts: { windowsHide: boolean; stdio: 'ignore' }) => unknown;

/**
 * Stop a job's whole process tree. `force` is SIGKILL on POSIX (SIGTERM otherwise). On Windows every
 * stop is `taskkill /T /F`: there is no gentler signal a console tree will act on. Never throws.
 */
export function stopTree(pid: number, force: boolean, platform: NodeJS.Platform = process.platform, run: Run = spawnSync): void {
  if (platform === 'win32') {
    try { run('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { /* already gone */ }
    return;
  }
  try { process.kill(-pid, force ? 'SIGKILL' : 'SIGTERM'); } catch { /* already gone */ }
}

/** A command a Windows machine cannot run without bash. Carries the reason; exit status 2. */
export class NeedsBashError extends Error {
  readonly status = 2;
  readonly stdout = '';
  readonly stderr: string;
  constructor(reason: string, command: string) {
    super(`needs bash, which this Windows machine does not run (${reason}): ${command}. Run it in WSL2, or write it without shell syntax.`);
    this.stderr = this.message;
  }
}

export type ParsedCommand = { env: Record<string, string>; argv: string[] };

/**
 * Parse a simple command line the way bash would for the cases our job definitions use: quoting,
 * backslash escapes, leading NAME=value assignments and $NAME / ${NAME} / ${NAME:-default}
 * expansion from `env`. Anything else bash would treat specially throws NeedsBashError. Pure.
 */
export function parseSimpleCommand(command: string, env: NodeJS.ProcessEnv = process.env): ParsedCommand {
  const tokens: { text: string; bareAssign: boolean }[] = [];
  let cur = '';
  let inToken = false;
  let quoted = false; // whether any part of the current token was quoted
  let i = 0;
  const refuse = (why: string): never => { throw new NeedsBashError(why, command); };
  const expand = (): string => {
    // at command[i] === '$'
    const rest = command.slice(i + 1);
    if (rest.startsWith('(')) refuse('command substitution $(…)');
    const braced = /^\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/.exec(rest);
    if (braced) { i += 1 + braced[0].length; const v = env[braced[1]]; return v !== undefined && v !== '' ? v : (braced[2] ?? ''); }
    if (rest.startsWith('{')) refuse('a ${…} form other than ${NAME} or ${NAME:-default}');
    const bare = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
    if (bare) { i += 1 + bare[0].length; return env[bare[0]] ?? ''; }
    refuse(`a special parameter after $`);
    return '';
  };
  const end = () => {
    if (!inToken) return;
    tokens.push({ text: cur, bareAssign: !quoted && /^[A-Za-z_][A-Za-z0-9_]*=/.test(cur) });
    cur = ''; inToken = false; quoted = false;
  };
  while (i < command.length) {
    const c = command[i];
    if (c === ' ' || c === '\t') { end(); i++; continue; }
    if (c === '\n' || c === '\r') refuse('more than one line');
    if ('|&;<>()`'.includes(c)) refuse(`the shell operator ${JSON.stringify(c)}`);
    if (c === '*' || c === '?' || c === '[') refuse(`the glob character ${JSON.stringify(c)}`);
    if (c === '~' && !inToken) refuse('~ for the home folder');
    inToken = true;
    if (c === "'") {
      const close = command.indexOf("'", i + 1);
      if (close < 0) refuse('an unclosed single quote');
      cur += command.slice(i + 1, close); quoted = true; i = close + 1; continue;
    }
    if (c === '"') {
      quoted = true; i++;
      while (i < command.length && command[i] !== '"') {
        if (command[i] === '\\' && i + 1 < command.length && '"\\$`'.includes(command[i + 1])) { cur += command[i + 1]; i += 2; continue; }
        if (command[i] === '`') refuse('command substitution with backticks');
        if (command[i] === '$') { cur += expand(); continue; }
        cur += command[i]; i++;
      }
      if (i >= command.length) refuse('an unclosed double quote');
      i++; continue;
    }
    if (c === '\\') { if (i + 1 < command.length) { cur += command[i + 1]; i += 2; } else i++; continue; }
    if (c === '$') { cur += expand(); continue; }
    cur += c; i++;
  }
  end();
  const assigns: Record<string, string> = {};
  let k = 0;
  for (; k < tokens.length && tokens[k].bareAssign; k++) {
    const t = tokens[k].text, eq = t.indexOf('=');
    assigns[t.slice(0, eq)] = t.slice(eq + 1);
  }
  const argv = tokens.slice(k).map((t) => t.text);
  if (argv.length === 0) refuse('no command after the assignments');
  return { env: assigns, argv };
}

/**
 * Run a command string synchronously, as execSync would with shell /bin/bash. On Windows it is
 * parsed (parseSimpleCommand) and run without a shell; a command needing bash throws NeedsBashError
 * (status 2, stderr names the reason), which callers already treat as a failed command.
 */
export function execCommandSync(command: string, options: ExecSyncOptions = {}, platform: NodeJS.Platform = process.platform): string | Buffer {
  if (platform !== 'win32') return execSync(command, { ...options, shell: '/bin/bash' });
  const base = options.env ?? process.env;
  const parsed = parseSimpleCommand(command, base);
  const cwd = typeof options.cwd === 'string' ? options.cwd : options.cwd?.toString();
  const { file, args } = resolveCommand(parsed.argv, { platform, cwd });
  return execFileSync(file, args, { ...options, env: { ...base, ...parsed.env }, windowsHide: true });
}
