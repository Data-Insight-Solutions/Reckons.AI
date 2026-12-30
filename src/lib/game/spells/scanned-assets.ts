/** What stands in the three rooms but cannot be picked up (F314): scanned things, materials and the views outside. Embedded like the models, so the game needs no other site and works offline. The words, addresses and licenses are in the spellbook. */
const things = import.meta.glob<string>('../../../../static/assets/spells/*.glb', { eager: true, query: '?url&inline', import: 'default' });
const pictures = import.meta.glob<string>('../../../../static/assets/spells/*.webp', { eager: true, query: '?url&inline', import: 'default' });
const named = (files: Record<string, string>): Readonly<Record<string, string>> => Object.fromEntries(Object.entries(files).map(([path, data]) => [`assets/spells/${path.split('/').pop()}`, data]));
export const THING_DATA = named(things), PICTURE_DATA = named(pictures);
export function pictureData(name: string): string {
  const data = PICTURE_DATA[`assets/spells/${name}.webp`]; if (!data) throw new Error(`spell-canvas-assets: ${name} is not embedded.`); return data;
}
