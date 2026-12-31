/**
 * What the knowledge here can turn into, the editor for each, and what can make it (F58.14). MATT, 2026-12-30: "Reckoning output
 * types, should have custom editor panels … story can guide, or someone could open reckoning and select that same asset type
 * as the story does, from whatever space." So an output type is one row here: a story step, a link and Reckoning all open it
 * with ?make=<id>. And: "Make a PDF, etc should all be in the pick list, greyed out asset types means you need to connect more
 * plugins … Services should be clearly listed per asset type." So a row also names every plugin that can make it.
 */
import type { Component } from 'svelte';
import type { MakeKey } from '$lib/plugins/facets';
import type { PluginId } from '$lib/plugins/library';
export interface EditorProps { /** The entity that is selected, or ''. */ about: string; onclose: () => void }
/** One way to make it: every plugin named here has to be connected. */
export interface Way { by: PluginId[]; gives: string; /** It works on another page and not in this editor, so it does not make the type ready here. */ on?: { page: string; name: string } }
export interface OutputKind {
  name: string; says: string;
  /** It starts from the selected thing. */ fromSelected?: true;
  /** A page with more room for the same thing. */ page?: string;
  /** What makes it when nothing is connected. Without this, one of the ways has to be ready. */ here?: string;
  ways: Way[];
  /** Its editor offers the connections itself. */ connectsInside?: true;
  /** Fetched when it is opened, so that nobody loads it for nothing. */ editor: () => Promise<{ default: Component<EditorProps> }>;
}
export const OUTPUTS = {
  pdf: { name: 'PDF', says: 'What is known about a thing, or about everything here, as a document.', fromSelected: true, here: 'Your browser. No AI.', ways: [], editor: () => import('./PdfPanel.svelte') },
  meme: { name: 'Meme', says: 'A picture, a few words, and what you mean by it.', fromSelected: true, page: '/meme', here: 'This page, with nine drawings or your own picture. No AI.', ways: [], editor: () => import('./MemePanel.svelte') },
  book: { name: 'Picture book', says: 'Eight pages with a character, to read, print or send.', page: '/book', here: 'This page, with a badger and nine places. No AI.', ways: [{ by: ['draw-books'], gives: 'a story and a character of your own, from one sentence', on: { page: '/book', name: 'the book page' } }], editor: () => import('./BookPanel.svelte') },
  game: { name: 'Game', says: 'A claw machine or a soccer goal with your own prizes.', page: '/interact', here: 'This page, with the things that come with it. No AI.', ways: [{ by: ['make-pictures'], gives: 'new pictures for the things in it' }], editor: () => import('./GamePanel.svelte') },
  music: { name: 'Music', says: 'A tune to play behind a story, or a piece from a description.', page: '/sound', here: 'This page makes simple tunes by rule. No AI.', ways: [{ by: ['make-music'], gives: 'up to two minutes from a description' }], editor: () => import('./MusicPanel.svelte') },
  voice: { name: 'Spoken text', says: 'A text read aloud, as a sound file.', page: '/sound', here: 'A small voice inside this browser. It downloads 88 MB once and reads English.', ways: [], editor: () => import('./VoicePanel.svelte') },
  picture: { name: 'Picture', says: 'Drawn from a description, for the selected thing.', fromSelected: true, ways: [{ by: ['make-pictures'], gives: 'a picture from a description' }], editor: () => import('./PicturePanel.svelte') },
  model: { name: '3D model', says: 'Find a ready-made one, or make one by way of a picture.', connectsInside: true, fromSelected: true, ways: [{ by: ['poly-haven'], gives: 'ready-made realistic objects, free' }, { by: ['sketchfab'], gives: 'ready-made objects by many makers, free' }, { by: ['free-objects'], gives: 'trees and simple shapes that you download, free' }, { by: ['3d-shops'], gives: 'objects that you bought in a shop' }, { by: ['make-pictures', 'make-splats'], gives: 'an object you can turn around (a Gaussian splat)' }, { by: ['meshy'], gives: 'small models as icons for a type of thing', on: { page: '/settings/entity-types', name: 'Types of thing' } }], editor: () => import('./ModelPanel.svelte') },
  video: { name: 'Video', says: 'First a picture, then a short clip in which it moves.', fromSelected: true, ways: [{ by: ['make-pictures', 'make-video'], gives: 'a short clip without sound' }], editor: () => import('./VideoPanel.svelte') },
} satisfies Record<MakeKey, OutputKind>;
export type OutputId = keyof typeof OUTPUTS;
export const OUTPUT_IDS = Object.keys(OUTPUTS) as OutputId[];
export const isOutput = (v: unknown): v is OutputId => typeof v === 'string' && Object.hasOwn(OUTPUTS, v);
/** Can it be made here and now? */
export const isReady = (k: OutputKind, connected: (id: PluginId) => boolean): boolean => !!k.here || k.ways.some((w) => !w.on && w.by.every(connected));
