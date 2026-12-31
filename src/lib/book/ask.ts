/**
 * Changing a book by saying so (F294.11). MATT, 2026-12-30: "I want Shelly chat option for making changes too."
 * Everyday wishes are read here, by rule, on this device and at once. A wish that no rule knows goes to a language model
 * only when the person has chosen one, and what comes back is checked like anything else that is typed.
 */
import { PLACES, POSES, type Place, type Pose } from './kit';
import { LIMITS, emptyPage, finished, placeOf, type Book, type BookPage, type OwnPlace } from './plan';

export interface Change { book: Book; /** The page to show, or -1 for the cover. */ at: number; say: string }
const PLACE_WORDS: Record<Place, RegExp> = {
  bedroom: /\b(bed ?room|in bed|bed)\b/, lane: /\b(lane|street|village|town|rain(y|ing)?)\b/, 'forest-floor': /\b(moss(y)?|mushrooms?|ferns?|green forest|forest|woods)\b/, hill: /\b(hill|meadow|wind(y)?|grass|sunny)\b/,
  'dark-forest': /\b((dark|foggy|scary|spooky) (forest|woods)|fog(gy)?|spooky)\b/, 'night-path': /\b(firefl(y|ies)|night)\b/, lake: /\b(lake|water|moon(lit|light)?|pond)\b/, oak: /\b(oak|tree|sun(rise|set))\b/, hearth: /\b(fire ?(place|side)?|hearth|chimney)\b/,
};
const POSE_WORDS: Record<Pose, RegExp> = {
  'arms-up': /\b(arms?( up| in the air)?|cheers?|cheering|celebrat\w+|hurrah|stretch\w*)\b/, 'look-up': /\blook\w* up\b/, 'look-down': /\b(look\w* down|sad|crouch\w*)\b/, walk: /\bwalk(s|ing)?\b/, run: /\brun(s|ning)?\b/, jump: /\b(jump|hop|danc)(s|es|ing|e)?\b/,
  cry: /\b(cry|cries|crying|tears)\b/, lantern: /\b(lantern|lamp)\b/, asleep: /\b(sleep(s|ing)?|asleep|lie(s)? down)\b/, front: /\b(stand(s|ing)?|look\w* at (me|you|us))\b/,
};
const NUMBER = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'], NTH = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const PAGE = new RegExp(`\\bpage (?:number )?(\\d+|${NUMBER.join('|')})\\b`);
const QUOTED = /["“”«»]([^"“”«»]+)["“”«»]/, bare = (v: string) => v.trim().replace(/^["“”«»']+|["“”«»']+$/g, '').trim(), safe = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The longest word wins, so that "dark forest" is not the green one. */
function which<T extends string>(all: Record<T, RegExp>, t: string): T | null { let best: T | null = null, long = 0; for (const k of Object.keys(all) as T[]) { const m = all[k].exec(t)?.[0].length ?? 0; if (m > long) { best = k; long = m; } } return best; }
/** Every name in the book is the name it is given. */
export function rename(b: Book, to: string): Book { const re = new RegExp(`(?<![\\p{L}\\p{N}])${safe(b.hero)}(?![\\p{L}\\p{N}])`, 'gu'), put = (t: string) => t.replace(re, () => to); return { ...b, hero: to, title: put(b.title), pages: b.pages.map((p) => ({ ...p, text: put(p.text) })) }; }
const list = (a: string[]) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;

/** Reads one wish. Null when it is not understood: then nothing is changed. */
export function understand(wish: string, book: Book, at: number): Change | null {
  const said = wish.replace(/\s+/g, ' ').trim(), last = book.pages.length - 1; let m: RegExpExecArray | null; if (!said) return null;
  const done = (b: Book, to: number, say: string): Change => ({ book: finished(b), at: Math.max(-1, Math.min(to, b.pages.length - 1)), say });
  const quote = QUOTED.exec(said)?.[1].trim(), t = said.replace(QUOTED, ' ').toLowerCase();
  // The name, the title and who made it.
  if (!/\bpage\b/.test(t) && !/\b(title|cover|book|story)\b/.test(t) && (m = /^(?:please )?(?:(?:call|name|rename) (?:him|her|it|them|(?:the )?badger|[\p{L}]+)|(?:his|her|its|their|the badger['’]s|the) name (?:is|should be)|change (?:his|her|its|their|the) name)(?: to)? (.+)$/iu.exec(said))) { const to = bare(m[1]).replace(/[.!]$/, '').slice(0, LIMITS.hero); if (to) return done(rename(book, to), at, `The badger is called ${to} now, on every page.`); }
  if ((m = /\b(?:title|cover|call (?:the |this |my |our )?(?:book|story))\b(?: (?:should|must))?(?: (?:be|is|to|say|says|read))*:? (.+)$/i.exec(said)) && !/^(page|please)$/i.test(m[1])) { const to = (quote ?? bare(m[1])).slice(0, LIMITS.title); return done({ ...book, title: to }, -1, `The cover says “${to}” now.`); }
  if ((m = /^(?:it (?:is|was) |it's |this (?:is|was) )?(?:written|made|a book) by (.+)$/i.exec(said))) { const to = bare(m[1]).replace(/[.!]$/, '').slice(0, LIMITS.by); return done({ ...book, by: to }, -1, `The cover says that ${to} made it.`); }
  // Which page.
  const all = /\b(every|all|each)( the)? pages?\b/.test(t); let n = at;
  if ((m = PAGE.exec(t))) { const i = Number(m[1]) || NUMBER.indexOf(m[1]) + 1; if (i) n = i - 1; }
  if ((m = /\b([a-z]+) page\b/.exec(t))) { if (m[1] === 'last') n = last; else if (m[1] === 'next') n = at + 1; else if (m[1] === 'previous') n = at - 1; else if (NTH.includes(m[1])) n = NTH.indexOf(m[1]); }
  if (n > last || (n < 0 && at >= 0)) return { book, at, say: `There is no such page. The book has ${last + 1}.` };
  const fresh = (p: BookPage): { p: BookPage; what: string[] } => {
    const what: string[] = []; let q = { ...p };
    const words = quote ?? (m = /\b(?:should say|must say|says?|reads?|text(?: is| to)|words(?: are| to)):? (.+)$/i.exec(said))?.[1], rest = words && !quote ? said.slice(0, m!.index).toLowerCase() : t;
    const own = book.places?.find((p) => rest.includes(p.name.toLowerCase().replace(/^the /, ''))), place = own?.id ?? which(PLACE_WORDS, rest), pose = which(POSE_WORDS, rest);
    if (words) { q.text = bare(words).slice(0, LIMITS.text); what.push('the new words'); }
    if (place) { q = { ...q, place, own: '' }; what.push(`the picture “${placeOf(book, place).name}”`); }
    if (/\b(nobody|no one|no badger|without (the badger|anybody|him|her|them)|empty place)\b/.test(rest) || rest.includes(`without ${book.hero.toLowerCase()}`)) { q = { ...q, pose: 'nobody', own: '' }; what.push('nobody in it'); }
    else if (pose) { q = { ...q, pose, own: '' }; what.push(`${book.hero} ${POSES[pose].replace(/^./, (c) => c.toLowerCase())}`); }
    if (/\b(turn (\S+ )?(\S+ )?around|other way|flip|mirror)\b/.test(rest)) { q.flip = !q.flip; what.push(`${book.hero} facing the other way`); }
    return { p: q, what };
  };
  const words = /\bpages?\b/.test(t);
  if (words && /\b(delete|remove|take out|throw away|drop)\b/.test(t)) { if (n < 0) return null; if (last === 0) return { book, at, say: 'A book needs one page at least.' }; return done({ ...book, pages: book.pages.filter((_, i) => i !== n) }, Math.min(n, last - 1), `Page ${n + 1} is out of the book.`); }
  if (words && /\b(add|insert|new|another|one more)\b/.test(t)) {
    if (last + 1 >= LIMITS.pages) return { book, at, say: `A book holds ${LIMITS.pages} pages, and this one is full.` };
    const to = /\b(at the end)\b/.test(t) ? last : /\bbefore\b/.test(t) ? n - 1 : n, { p } = fresh(emptyPage(book.pages[Math.max(0, n)])), pages = [...book.pages]; pages.splice(to + 1, 0, p); return done({ ...book, pages }, to + 1, `There is a new page ${to + 2}.${p.text ? '' : ' What should it say?'}`);
  }
  if (words && n >= 0 && (m = /\bmove\b.*\b(earlier|up|forward|back|later|down)\b/.exec(t))) { const to = n + (/earlier|up|forward/.test(m[1]) ? -1 : 1); if (to < 0 || to > last) return { book, at, say: 'It is at the end of the row already.' }; const pages = [...book.pages], [x] = pages.splice(n, 1); pages.splice(to, 0, x); return done({ ...book, pages }, to, `It is page ${to + 1} now.`); }
  // One word for another, everywhere.
  if ((m = /^(?:please )?(?:change|replace|swap|turn) (?:the word )?(.+?) (?:to|with|by|for|into) (.+?)(?: (?:everywhere|in the whole book|on every page))?[.!]?$/i.exec(said))) {
    const old = bare(m[1]), now = bare(m[2]), re = new RegExp(`(?<![\\p{L}\\p{N}])${safe(old)}(?![\\p{L}\\p{N}])`, 'giu'); if (old.toLowerCase() === book.hero.toLowerCase()) return done(rename(book, now.slice(0, LIMITS.hero)), at, `The badger is called ${now} now, on every page.`);
    let hits = 0; const put = (v: string) => v.replace(re, (x) => { hits++; return x[0] !== x[0].toLowerCase() ? now[0].toUpperCase() + now.slice(1) : now; }), b = { ...book, title: put(book.title), pages: book.pages.map((p) => ({ ...p, text: put(p.text) })) }; if (hits) return done(b, at, `“${old}” is “${now}” now, in ${hits} ${hits === 1 ? 'place' : 'places'}.`);
  }
  if (n < 0 && !all) return null;
  const { what } = fresh(book.pages[Math.max(0, n)]); if (!what.length) return null;
  return done({ ...book, pages: book.pages.map((p, i) => (all || i === n ? fresh(p).p : p)) }, all ? at : n, `${all ? 'Every page' : `Page ${n + 1}`} has ${list(what)}.`);
}

export const HELP = 'Try: “page 3 at the lake, running”, “page 2 says "Splash!"”, “call him Otto”, “change puddle to pond”, “add a page” or “take out page 5”.';
/** What a model is told. It sees this book and nothing else that the person keeps here. */
export const modelRules = (b: Book) => `You change a picture book for a family. Answer with one JSON object and nothing else.
{"say": one short sentence about what you did, "title": string, "hero": string, "pages": [{"text": string, "place": string, "pose": string, "flip": boolean}]}
Give back the WHOLE book, with only the changes that were asked for. If a new story is asked for, write 8 pages with a beginning, a problem and a kind ending.
Each text is one or two short sentences, at most ${LIMITS.text} letters. At most ${LIMITS.pages} pages. The hero is ${b.looks || 'a badger with an orange hat, a teal coat and red boots'}.
place is one of: ${[...(b.places ?? []).map((p) => [p.id, p] as const), ...Object.entries(PLACES)].map(([k, v]) => `${k} (${v.name})`).join(', ')}.
pose is one of: ${Object.entries(POSES).map(([k, v]) => `${k} (${v})`).join(', ')}, nobody (an empty place).
The book now: ${JSON.stringify({ title: b.title, hero: b.hero, pages: b.pages.map((p) => ({ text: p.text, place: p.place, pose: p.pose, flip: p.flip })) })}`;
/** A model's answer as a change, or null. Its own pictures stay with the pages whose words did not move. */
export function fromModel(reply: string, book: Book, at: number): Change | null {
  try {
    const o = JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)) as { say?: unknown; title?: unknown; hero?: unknown; pages?: unknown }; if (!Array.isArray(o.pages) || !o.pages.length) return null;
    const next = safeBook({ ...o, by: book.by, looks: book.looks, wears: book.wears, cast: book.cast, places: book.places, pages: o.pages.map((p: Partial<BookPage>, i) => ({ ...p, own: book.pages[i]?.own && book.pages[i].text === p?.text ? book.pages[i].own : '' })) }); if (!next || !next.pages.some((p) => p.text)) return null;
    const first = next.pages.findIndex((p, i) => JSON.stringify(p) !== JSON.stringify(book.pages[i])); return { book: next, at: first < 0 ? at : first, say: typeof o.say === 'string' && o.say ? o.say.slice(0, 200) : 'Done.' };
  } catch { return null; }
}
/** A book from somewhere else: a link, a file or a model. Every part is checked, and what does not fit is left out. */
export function safeBook(u: unknown): Book | null {
  const o = u as Partial<Record<keyof Book, unknown>> | null, str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 700_000) : ''); if (!o || typeof o !== 'object' || !Array.isArray(o.pages)) return null;
  return finished({ title: str(o.title), by: str(o.by), hero: str(o.hero), looks: str(o.looks), wears: str(o.wears), cast: Object.fromEntries((Object.keys(POSES) as Pose[]).map((k) => [k, str((o.cast as Record<string, unknown> | undefined)?.[k])])), places: (Array.isArray(o.places) ? o.places.slice(0, 4) : []).map((p: Record<string, unknown> | null) => ({ id: str(p?.id), name: str(p?.name), looks: str(p?.looks), like: str(p?.like), picture: str(p?.picture) }) as OwnPlace), pages: o.pages.slice(0, LIMITS.pages).map((p: Record<string, unknown> | null) => ({ text: str(p?.text), place: str(p?.place) as Place, pose: str(p?.pose) as Pose, flip: p?.flip === true, own: str(p?.own) })) });
}
