/** The whole book as one web page that needs nothing else: to send, to keep, or to print. */
import type { Book } from './plan';
export const plain = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const fileName = (title: string) => `${title.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 50) || 'book'}.html`;
/** pictures: one for each page, as data. head: the book itself, so that it can be opened again and changed. There is no script in it and no address, so it opens anywhere and calls nobody. */
export function bookFile(b: Book, pictures: readonly string[], head = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${plain(b.title)}</title>${head}<style>
*{box-sizing:border-box}body{margin:0;background:#f6efe2;color:#2b2620;font:clamp(1.3rem,3.4vw,1.9rem)/1.5 Georgia,serif}header,section{min-height:100vh;display:grid;place-content:center;justify-items:center;gap:4vh;padding:4vh 5vw;text-align:center}
h1{font-size:clamp(2.2rem,8vw,4.4rem);line-height:1.1;margin:0;max-width:14ch;text-wrap:balance}img{display:block;width:min(88vw,68vh);border-radius:14px}p{margin:0;max-width:30ch;text-wrap:pretty}small{color:#6d6357}
@page{margin:12mm}@media print{body{background:#fff;font-size:20pt}header,section{min-height:0;height:96vh;break-after:page;padding:0}section:last-of-type{break-after:auto}img{width:auto;height:66vh}}
</style></head><body><header><h1>${plain(b.title)}</h1>${pictures[0] ? `<img src="${pictures[0]}" alt="">` : ''}${b.by ? `<p>by ${plain(b.by)}</p>` : ''}</header>${b.pages.map((p, i) => `<section><img src="${pictures[i] ?? ''}" alt="Page ${i + 1}"><p>${plain(p.text)}</p></section>`).join('')}</body></html>`;
}
