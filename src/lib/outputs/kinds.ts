/**
 * What the knowledge here can turn into, and the editor for each (F58.14). MATT, 2026-12-30: "Reckoning output types, should have custom
 * editor panels … story can guide, or someone could open reckoning and select that same asset type as the story does, from
 * whatever space." So an output type is one row here: a story step, a link and Reckoning all open it with ?make=<id>.
 */
import type { Component } from 'svelte';
export interface EditorProps { /** The entity that is selected, or ''. */ about: string; onclose: () => void }
export interface OutputKind { name: string; says: string; /** It starts from the selected thing. */ fromSelected?: true; /** A page with more room for the same thing. */ page?: string; /** Fetched when it is opened, so that nobody loads it for nothing. */ editor: () => Promise<{ default: Component<EditorProps> }> }
export const OUTPUTS = {
  meme: { name: 'Meme', says: 'A picture, a few words, and what you mean by it.', fromSelected: true, page: '/meme', editor: () => import('./MemePanel.svelte') },
  book: { name: 'Picture book', says: 'Eight pages with a character, to read, print or send.', page: '/book', editor: () => import('./BookPanel.svelte') },
  game: { name: 'Game', says: 'A claw machine or a soccer goal with your own prizes.', page: '/interact', editor: () => import('./GamePanel.svelte') },
  picture: { name: 'Picture', says: 'Drawn by your own computer for the selected thing.', fromSelected: true, editor: () => import('./PicturePanel.svelte') },
  model: { name: '3D model', says: 'First a picture, then a 3D object made from it, on your own computer.', fromSelected: true, editor: () => import('./ModelPanel.svelte') },
} satisfies Record<string, OutputKind>;
export type OutputId = keyof typeof OUTPUTS;
export const OUTPUT_IDS = Object.keys(OUTPUTS) as OutputId[];
export const isOutput = (v: unknown): v is OutputId => typeof v === 'string' && Object.hasOwn(OUTPUTS, v);
