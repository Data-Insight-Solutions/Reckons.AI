/**
 * EVERY PACKAGE THE APP SHIPS, AND WHAT IT IS FOR (F334.2).
 *
 * MATT, 2026-12-29: "core dependencies should be highly documented for the critical functions, all core
 * dependencies should be lean and clean. The plugin should have clear warnings on any additional
 * dependencies."
 *
 * A package is CORE only when a function nobody can do without stops working when it is gone; `does`
 * names that function. Everything else belongs to a plugin, and may load only when that plugin is
 * used: in app code it is reached with `import()`. __tests__/dependencies.test.ts holds the list
 * equal to package.json, holds the versions' licenses to what is installed, and follows the start
 * screen's imports to prove that no plugin's package loads with it.
 *
 * Sizes were measured 2026-12-29: `installMb` is the package's own folder in node_modules; `browserKb`
 * is the whole package minified and gzipped with esbuild, so what a visitor downloads is at most that.
 */
import type { PluginId } from './library';

export type Dependency = {
  name: string;
  license: string;
  /** What stops working without it, in plain words. */
  does: string;
  installMb: number;
  /** Absent where the number was not measured. */
  browserKb?: number;
  /** A drawback someone choosing should know. */
  note?: string;
};

export const CORE_DEPENDENCIES: readonly Dependency[] = [
  { name: 'dexie', license: 'Apache-2.0', installMb: 4, browserKb: 32,
    does: 'Keeps your sources and statements in this browser’s own database, and tells the screen when they change.' },
  { name: 'n3', license: 'MIT', installMb: 1, browserKb: 60,
    does: 'Reads and writes the open file format (Turtle) that lets you take a space to any other tool.' },
  { name: 'uuid', license: 'MIT', installMb: 1, browserKb: 4,
    does: 'Gives every statement and source an id that never collides, also when two copies are merged.' },
  { name: 'fflate', license: 'MIT', installMb: 1, browserKb: 12,
    does: 'Packs a space and its files into one file for backup and sharing, and opens it again.' },
  { name: 'bits-ui', license: 'MIT', installMb: 6,
    does: 'Menus, dialogs and tabs that work with a keyboard and a screen reader.' },
  { name: 'three', license: 'MIT', installMb: 24, browserKb: 186,
    does: 'Draws the 3D canvas.',
    note: 'The heaviest part of the core. It loads with the start screen even if you only use Sources or the 2D canvas; making it wait is planned, not done.' },
  { name: '@threlte/core', license: 'MIT', installMb: 1,
    does: 'Connects the 3D canvas to the rest of the screen (the Svelte counterpart of React Three Fiber).' },
  { name: '@threlte/extras', license: 'MIT', installMb: 4,
    does: 'Mouse, touch and camera control on the 3D canvas.' },
];

export type PluginDependency = Dependency & { plugin: PluginId };

export const PLUGIN_DEPENDENCIES: readonly PluginDependency[] = [
  { name: '@huggingface/transformers', plugin: 'browser-ai', license: 'Apache-2.0', installMb: 16, browserKb: 158,
    does: 'Runs small AI models inside the browser: reading, matching names and dictation.',
    note: 'Installing from the code also brings the ONNX runtime, about 340 MB more. A visitor never downloads that.' },
  { name: 'kokoro-js', plugin: 'voice', license: 'Apache-2.0', installMb: 378, browserKb: 896,
    does: 'Reads text aloud on this device.',
    note: 'Its folder is large because it carries a second copy of the browser AI library.' },
  { name: 'hume', plugin: 'voice', license: 'MIT', installMb: 12, browserKb: 130,
    does: 'Talks with the Hume voice service, if you give it a key.' },
  { name: 'pdfjs-dist', plugin: 'read-pdf', license: 'Apache-2.0', installMb: 38, browserKb: 132,
    does: 'Gets the text out of a PDF on this device.' },
  { name: 'tesseract.js', plugin: 'read-photos', license: 'Apache-2.0', installMb: 2, browserKb: 8,
    does: 'Reads the words in a photo or a scan on this device.',
    note: 'Its engine is a separate 44 MB package when installed from the code.' },
  { name: 'gaussian-splat-lite', plugin: '3d-scans', license: 'Apache-2.0', installMb: 16, browserKb: 802,
    does: 'Shows 3D scans of real places on the canvas.' },
  { name: '@dimforge/rapier3d-compat', plugin: 'games', license: 'Apache-2.0', installMb: 15, browserKb: 1607,
    does: 'Makes things fall, roll and collide in simulations and games.' },
  { name: 'marked', plugin: 'publishing', license: 'MIT', installMb: 1, browserKb: 14,
    does: 'Turns written pages into web pages.' },
  { name: 'sanitize-html', plugin: 'publishing', license: 'MIT', installMb: 1, browserKb: 79,
    does: 'Strips anything unsafe out of a page before it is published.' },
  { name: 'qrcode', plugin: 'phone', license: 'MIT', installMb: 1, browserKb: 9,
    does: 'Draws the code a phone scans to open this space.' },
];

export const dependenciesOf = (plugin: PluginId): PluginDependency[] => PLUGIN_DEPENDENCIES.filter((d) => d.plugin === plugin);
