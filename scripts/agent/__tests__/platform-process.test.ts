import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { NeedsBashError, parseSimpleCommand, resolveCommand, stopTree, treeSpawnOptions } from '../lib/platform-process.js';

// F318.1 — the queue core on Linux, macOS and Windows. The Windows branches are exercised here with
// platform injected; the CI runner smoke (scripts/agent/queue-smoke.ts) runs them for real.

describe('resolveCommand', () => {
  const NODE = 'C:\\Program Files\\nodejs\\node.exe';
  const has = (...paths: string[]) => (p: string) => paths.includes(p);

  it('leaves argv alone on Linux and macOS', () => {
    for (const platform of ['linux', 'darwin'] as const) {
      expect(resolveCommand(['npx', 'tsx', 'a.ts'], { platform })).toEqual({ file: 'npx', args: ['tsx', 'a.ts'] });
    }
  });
  it('on Windows, runs npm and npx through node and the npm scripts beside node.exe', () => {
    const npx = 'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js';
    const npm = 'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js';
    const exists = has(npx, npm);
    expect(resolveCommand(['npx', 'tsx', 'a.ts'], { platform: 'win32', nodePath: NODE, exists })).toEqual({ file: NODE, args: [npx, 'tsx', 'a.ts'] });
    expect(resolveCommand(['npm.cmd', 'run', 'x'], { platform: 'win32', nodePath: NODE, exists })).toEqual({ file: NODE, args: [npm, 'run', 'x'] });
  });
  it('on Windows, runs tsx through its own cli script, from a .bin path or from cwd', () => {
    const cli = 'C:\\repo\\node_modules\\tsx\\dist\\cli.mjs';
    const exists = has(cli);
    expect(resolveCommand(['C:\\repo\\node_modules\\.bin\\tsx', 'a.ts'], { platform: 'win32', nodePath: NODE, exists })).toEqual({ file: NODE, args: [cli, 'a.ts'] });
    expect(resolveCommand(['tsx', 'a.ts'], { platform: 'win32', nodePath: NODE, cwd: 'C:\\repo', exists })).toEqual({ file: NODE, args: [cli, 'a.ts'] });
  });
  it('on Windows, maps node to this node, and leaves real executables and unresolvable shims as given', () => {
    expect(resolveCommand(['node', '-e', '1'], { platform: 'win32', nodePath: NODE })).toEqual({ file: NODE, args: ['-e', '1'] });
    expect(resolveCommand(['ffmpeg', '-version'], { platform: 'win32', nodePath: NODE, exists: () => false })).toEqual({ file: 'ffmpeg', args: ['-version'] });
    expect(resolveCommand(['npx', 'x'], { platform: 'win32', nodePath: NODE, exists: () => false })).toEqual({ file: 'npx', args: ['x'] });
  });
});

describe('treeSpawnOptions and stopTree', () => {
  it('gives a job its own process group on POSIX, and a hidden window and no group on Windows', () => {
    expect(treeSpawnOptions('linux')).toEqual({ detached: true });
    expect(treeSpawnOptions('win32')).toEqual({ detached: false, windowsHide: true });
  });
  it('on Windows, stops the whole tree with taskkill /T /F, gentle or not', () => {
    const calls: unknown[][] = [];
    const run = (cmd: string, args: string[]) => { calls.push([cmd, ...args]); };
    stopTree(4242, false, 'win32', run);
    stopTree(4242, true, 'win32', run);
    expect(calls).toEqual([['taskkill', '/pid', '4242', '/T', '/F'], ['taskkill', '/pid', '4242', '/T', '/F']]);
  });
  it('never throws for a process that is already gone', () => {
    expect(() => stopTree(2 ** 30, true, 'linux')).not.toThrow();
  });
});

describe('parseSimpleCommand (Windows has no /bin/bash)', () => {
  const env = { OLLAMA_BASE_URL: '', HOME_URL: 'https://example.test' };
  it('splits words, honours quotes and escapes', () => {
    expect(parseSimpleCommand(`npx tsx a.ts --title="two words" --x='it''s' a\\ b`, env).argv).toEqual(['npx', 'tsx', 'a.ts', '--title=two words', '--x=its', 'a b']);
  });
  it('takes leading NAME=value as environment, and expands $NAME, ${NAME} and ${NAME:-default}', () => {
    expect(parseSimpleCommand('OLLAMA_BASE_URL=http://localhost:11434 npx tsx a.ts --limit=40', env))
      .toEqual({ env: { OLLAMA_BASE_URL: 'http://localhost:11434' }, argv: ['npx', 'tsx', 'a.ts', '--limit=40'] });
    expect(parseSimpleCommand('npx tsx a.ts --url=${HOME_URL} --b=${OLLAMA_BASE_URL:-http://localhost:11434} --c=$HOME_URL', env).argv)
      .toEqual(['npx', 'tsx', 'a.ts', '--url=https://example.test', '--b=http://localhost:11434', '--c=https://example.test']);
  });
  it('refuses shell syntax it would otherwise run in a different meaning, naming the reason', () => {
    for (const [cmd, why] of [
      ['a | b', 'operator'], ['a && b', 'operator'], ['a; b', 'operator'], ['a > out.txt', 'operator'],
      ['echo $(date)', 'substitution'], ['echo `date`', 'operator'], ['ls *.ts', 'glob'], ['cat ~/x', 'home'], ['A=1', 'no command'],
    ] as const) {
      expect(() => parseSimpleCommand(cmd, env), cmd).toThrow(NeedsBashError);
      expect(() => parseSimpleCommand(cmd, env), cmd).toThrow(why);
    }
  });
  it('every command the jobs graph defines runs on Windows without bash', () => {
    const ttl = readFileSync('static/reckons-jobs.ttl', 'utf8');
    const commands = [...ttl.matchAll(/kpred:command\s+"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string);
    expect(commands.length).toBeGreaterThan(50);
    const refused = commands.filter((c) => { try { parseSimpleCommand(c, {}); return false; } catch { return true; } });
    expect(refused).toEqual([]);
  });
});
