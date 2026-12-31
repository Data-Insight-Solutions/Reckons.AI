/** A meme and what it is about, as one web page without a script or an address that is called: the picture first, the rest one tap away. */
import { fileName, plain } from '$lib/book/file';
import { nameOf, okLink, said, type Meme } from './plan';
export const memeFileName = (m: Meme) => fileName(nameOf(m));
export function memeFile(m: Meme, picture: string, head = ''): string {
  const link = okLink(m.link), about = m.news || m.means || link;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${plain(nameOf(m))}</title>${head}<style>
body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:1.2rem;padding:1rem;box-sizing:border-box;background:#14181d;color:#e8ebee;font:1.1rem/1.5 system-ui,sans-serif}img{display:block;max-width:min(94vw,46rem);max-height:84vh;border-radius:12px}details{width:min(94vw,40rem)}summary{cursor:pointer;padding:.6rem 0}p{margin:.4rem 0}a{color:#6fd3c7;overflow-wrap:anywhere}
</style></head><body><img src="${picture}" alt="${plain(said(m) || nameOf(m))}">${about ? `<details><summary>What this is about</summary>${m.news ? `<p><b>What happened.</b> ${plain(m.news)}</p>` : ''}${m.means ? `<p><b>What I mean.</b> ${plain(m.means)}</p>` : ''}${link ? `<p><a href="${plain(link)}" rel="noopener noreferrer">${plain(link)}</a></p>` : ''}</details>` : ''}</body></html>`;
}
