/** What the makers of a picture, a 3D object and a clip need to know about the jobs of this computer (F58.14). */
import type { Statement } from '$lib/rdf/types';
import { generationEntity, type GenerationRequest } from '$lib/generation/protocol';
export type Goal = 'picture' | 'model' | 'video';
/** What is made out of the picture. */
export const NEXT = { model: 'splat', video: 'video' } as const;
/** A picture that is a step toward 3D shows one whole thing and nothing around it, because everything in it gets a shape. */
export const FOR_3D = ' One single object, all of it in the picture, seen slightly from above, plain white background, soft even light, no shadow.';
export const ask = (wish: string, goal: Goal) => wish.trim().slice(0, 2000 - FOR_3D.length) + (goal === 'model' ? FOR_3D : '');
export const wishOf = (r: Pick<GenerationRequest, 'prompt'>) => r.prompt.replace(FOR_3D, '');
const P = 'urn:kbase:predicate/';
/** The file of a finished job, and whether somebody has said yes to it. Null when there is none, or when it was rejected. */
export function resultOf(all: readonly Statement[], id: string): { url: string; kept: boolean } | null {
  const me = generationEntity(id), s = all.find((x) => x.s.value === me && [`${P}photo`, `${P}splat`, `${P}video`].includes(x.p.value) && x.status !== 'rejected' && x.status !== 'superseded'); return s ? { url: s.o.value, kept: s.status !== 'pending' } : null;
}
/** What a yes or a no changes: all of the job's own statements, and, on a yes, the picture or shape that the thing had before. */
export function verdict(all: readonly Statement[], r: GenerationRequest, yes: boolean): { id: string; status: 'confirmed' | 'rejected' | 'superseded' }[] {
  const from = `generation-${r.id}`, own = all.filter((s) => s.sourceId === from && s.status === 'pending'), p = P + (r.stage === 'splat' || r.stage === 'video' ? r.stage : 'photo');
  const before = yes && r.forEntity ? all.filter((s) => s.s.value === r.forEntity && s.p.value === p && s.sourceId !== from && (s.status === 'confirmed' || s.status === 'refined')) : [];
  return [...before.map((s) => ({ id: s.id, status: 'superseded' as const })), ...own.map((s) => ({ id: s.id, status: yes ? ('confirmed' as const) : ('rejected' as const) }))];
}
