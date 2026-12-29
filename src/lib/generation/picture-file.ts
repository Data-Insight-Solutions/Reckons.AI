/**
 * An item's picture as the WebP file a job folder takes (F321.3). Decoding it in the browser and writing it again
 * means the runner only ever opens a plain still picture of a known size, whatever the original was.
 */
const MAX_SIDE = 1536;

export async function pictureToWebp(url: string): Promise<Blob> {
  const image = new Image();
  if (/^https?:/.test(url)) image.crossOrigin = 'anonymous';
  image.src = url;
  try { await image.decode(); } catch { throw new Error('That picture could not be read. If it is on another website, download it and add it to the item first.'); }
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/webp', 0.95));
  if (blob?.type !== 'image/webp') throw new Error('This browser cannot prepare the picture. Use desktop Chrome or Edge.');
  return blob;
}
