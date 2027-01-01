/** What a person is asked to make a game (F294.9). MATT, 2026-12-30: "a standard user quiz". */
import type { Question } from '$lib/quiz/quiz';
import { LOOKS, LOOK_IDS, type LookId } from './looks';
import { KINDS, PLAYERS, withLook, type GamePlan, type Kind, type Players } from './plan';

export const COVER: Record<Kind, string> = { claw: '/assets/maker/play-claw.webp', soccer: '/assets/maker/play-soccer.webp' };
export const QUESTIONS: readonly Question<GamePlan>[] = [
  { id: 'kind', ask: 'What do you want to do in your game?', why: 'Each of these is a game that already works. Your answers make it yours.', kind: 'pick', choices: (Object.keys(KINDS) as Kind[]).map((k) => ({ value: k, label: KINDS[k].name, hint: KINDS[k].ask, picture: COVER[k] })), read: (p) => p.kind, write: (p, v) => ({ ...p, kind: v as Kind }) },
  { id: 'place', ask: 'Where does it happen?', kind: 'pick', choices: LOOK_IDS.map((id) => ({ value: id, label: LOOKS[id].name, picture: LOOKS[id].view })), read: (p) => (p.view ? '' : p.look), write: (p, v) => ({ ...withLook(p, v as LookId), view: '' }) },
  { id: 'things', ask: (p) => (p.kind === 'claw' ? 'What can you catch?' : 'What is on the ball?'), why: 'Keep these, or change a name or a picture. A photo stays on this device.', kind: 'own', optional: true },
  { id: 'win', ask: 'And what do you win?', why: (p) => (p.kind === 'claw' ? 'It comes out last, and is the hardest to carry.' : 'It is handed over at the end.'), kind: 'own', optional: true },
  { id: 'players', ask: 'Who will play it?', kind: 'pick', choices: (Object.keys(PLAYERS) as Players[]).map((v) => ({ value: v, label: PLAYERS[v].name, hint: PLAYERS[v].hint })), read: (p) => p.players, write: (p, v) => ({ ...p, players: v as Players }) },
  { id: 'likes', ask: 'Is there something it should feel like?', why: 'A game, a film, a place. Say what you like about it, and what to leave out. It is kept with your game and used when new pictures are drawn; the ready-made pictures stay as they are. Its name, characters and pictures are never copied.', kind: 'own', optional: true },
  { id: 'name', ask: 'What is your game called?', why: 'And what should people know before they start?', kind: 'own', optional: true },
];
