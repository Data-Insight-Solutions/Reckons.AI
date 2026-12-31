/** The bytes of a file kept in the program as a data URL. */
export function bundledBytes(data: string): ArrayBuffer {
  if (!data?.startsWith('data:') || !data.includes(';base64,')) throw new Error('spell-canvas-assets: the bundled asset is not embedded.');
  const binary = atob(data.slice(data.indexOf(',') + 1));
  return Uint8Array.from(binary, character => character.charCodeAt(0)).buffer;
}
