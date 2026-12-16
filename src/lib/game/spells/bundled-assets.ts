/** Reviewed binary assets are bundled as data URLs: no loader fetch, remote URL or decoder CDN. */
const files = import.meta.glob<string>('../../../../static/assets/models/spell-*.glb', { eager: true, query: '?url&inline', import: 'default' });
export const MODEL_DATA: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(files).map(([path, data]) => [`assets/models/${path.split('/').pop()}`, data]));
export const SKY_DATA = Object.values(import.meta.glob<string>('../../../../static/assets/environments/spell-sky.hdr', { eager: true, query: '?url&inline', import: 'default' }))[0];
const backgrounds = import.meta.glob<string>('../../../../static/assets/environments/spell-*.webp', { eager: true, query: '?url&inline', import: 'default' });
export const BACKGROUND_DATA: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(backgrounds).map(([path, data]) => [`assets/environments/${path.split('/').pop()}`, data]));
export function bundledBytes(data: string): ArrayBuffer {
  if (!data?.startsWith('data:') || !data.includes(';base64,')) throw new Error('spell-canvas-assets: the bundled asset is not embedded.');
  const binary = atob(data.slice(data.indexOf(',') + 1));
  return Uint8Array.from(binary, character => character.charCodeAt(0)).buffer;
}
