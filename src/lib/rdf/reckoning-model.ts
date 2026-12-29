import type { Statement } from './types';
import type { ParsedOption, ParsedProposal } from './reckoning-proposal';
import { figurePicturePrompt, modelPicturePrompt } from '../generation/mesh-prompt';

/**
 * F321.3: "Make a 3D model" as something a Reckoning can aim at (Matt, 2026-12-28: "as a reckoning output goal
 * type"). The ways to get there are fixed, so no language model is asked: the options are written by rule, from
 * the item, whether it has a picture, and the person's words. Pure.
 */
export type ItemPicture = { /** `statement:<id>`, or `icon` / `preview` for one added in the editor. */ ref: string; url: string };

const PICTURE_RANK: Record<string, number> = {
  'urn:kbase:predicate/photo': 0, 'urn:kbase:asset/preview': 1, 'urn:kbase:meta/gifPreview': 2, 'urn:kbase:predicate/icon2d': 3, 'urn:kbase:asset/icon': 4,
};
/** A flat drawing or an emoji says nothing about depth, so only photographs and renderings count. */
const isPhotoLike = (url: string): boolean =>
  (/^data:image\/(png|jpe?g|webp|gif|avif)/i.test(url) || /^(https?:|blob:|\/)/.test(url)) && !/\.svg(\?|#|$)/i.test(url);

/** The pictures an item has that a model could be made from, best first. */
export function itemPictures(all: readonly Statement[], iri: string, added: { icon?: string; preview?: string } = {}): ItemPicture[] {
  const rows = all
    .filter((st) => st.s.value === iri && st.p.value in PICTURE_RANK && st.o.kind === 'literal' && st.status !== 'rejected' && st.status !== 'superseded')
    .sort((a, b) => Number(a.status === 'pending') - Number(b.status === 'pending') || PICTURE_RANK[a.p.value] - PICTURE_RANK[b.p.value])
    .map((st) => ({ ref: `statement:${st.id}`, url: st.o.value }));
  const own = [...(added.preview ? [{ ref: 'preview', url: added.preview }] : []), ...rows, ...(added.icon ? [{ ref: 'icon', url: added.icon }] : [])];
  return own.filter((p, i) => isPhotoLike(p.url) && own.findIndex((q) => q.url === p.url) === i);
}

export function modelProposal(i: { itemIri: string; itemLabel: string; words: string; picture: string | null; citations: readonly string[] }): ParsedProposal {
  const words = i.words.trim();
  const what = (words ? `${i.itemLabel}: ${words}` : i.itemLabel).slice(0, 300);
  const drawing = modelPicturePrompt(words || i.itemLabel).slice(0, 600);
  const base = { statements: [], missingInputs: [], citations: i.citations.slice(0, 20) };
  const options: Omit<ParsedOption, 'key'>[] = [
    ...(i.picture ? [{
      ...base, label: `Make it from the picture ${i.itemLabel} already has`,
      rationale: 'Keeps the shape and colors of that picture. The sides it does not show are invented.',
      jobs: [{ kind: 'mesh' as const, prompt: what, item: i.itemIri, picture: i.picture }],
    }] : []),
    {
      ...base, label: 'Draw a new picture, then make the model from it',
      rationale: `Your words decide how it looks. The drawing shows one object on a plain background, which suits this step best.${i.picture ? ' It will not look like the picture you have.' : ''}`,
      jobs: [{ kind: 'image' as const, prompt: drawing }, { kind: 'mesh' as const, prompt: what, item: i.itemIri, from: 0 }],
    },
    {
      ...base, label: 'For a person or character: draw them standing, then make the model',
      rationale: 'Arms out, hands empty, face showing, so body parts do not melt together. Faces and fingers on a whole figure still come out simple.',
      jobs: [{ kind: 'image' as const, prompt: figurePicturePrompt((words || i.itemLabel).slice(0, 200)).slice(0, 600) }, { kind: 'mesh' as const, prompt: what, item: i.itemIri, from: 0 }],
    },
    {
      ...base, label: 'Draw the picture only, and decide after seeing it',
      rationale: 'Takes seconds instead of minutes. If you like the picture, start another Reckoning to make the model from it.',
      jobs: [{ kind: 'image' as const, prompt: drawing, item: i.itemIri }],
    },
  ];
  return { options: options.map((o, n) => ({ ...o, key: 'abcd'[n] })), recommendedKey: 'a' };
}
