/** Objective reducers consume game events, never meshes, bodies, clocks or browser state. */
export type ObjectiveKind = 'keepy-uppy' | 'box-drop';
export type RemovalCause = 'magic' | 'transfigure' | 'collision' | 'ground';
export type ObjectiveEvent =
  | { type: 'tick'; dt: number; levitated: readonly string[] }
  | { type: 'balloon-added'; id: string }
  | { type: 'balloon-removed'; id: string; cause: RemovalCause }
  | { type: 'hazard-removed'; id: string; cause: 'magic' | 'ground' };

export interface ObjectiveState {
  kind: ObjectiveKind;
  status: 'running' | 'won' | 'lost' | 'alternate';
  elapsed: number;
  targetSeconds: number;
  balloons: readonly string[];
  losses: number;
  transformed: number;
  held: Readonly<Record<string, number>>;
  missedBoxes: readonly string[];
  winPath?: 'destroyed' | 'levitated' | 'time';
  message: string;
}

export function startObjective(kind: ObjectiveKind, balloons: readonly string[], targetSeconds = 20): ObjectiveState {
  return { kind, balloons: [...new Set(balloons)], status: 'running', elapsed: 0, targetSeconds,
    losses: 0, transformed: 0, held: {}, missedBoxes: [], message: kind === 'keepy-uppy'
      ? `Keep the balloons off the floor for ${targetSeconds} seconds.`
      : 'Break a falling box, or levitate one for 5 seconds. Five boxes reaching the floor ends the round.' };
}

export function stepObjective(state: ObjectiveState, event: ObjectiveEvent): ObjectiveState {
  if (state.status !== 'running') return state;
  if (event.type === 'tick') {
    if (!Number.isFinite(event.dt) || event.dt <= 0) return state;
    const elapsed = state.elapsed + event.dt;
    // Only consecutive levitation counts; a freeze never appears in this event's levitated list.
    const held = Object.fromEntries(event.levitated.map(id => [id, (state.held[id] ?? 0) + event.dt]));
    if (state.kind === 'box-drop' && Object.values(held).some(seconds => seconds >= 5 - 1e-8)) {
      return { ...state, elapsed, held, status: 'won', winPath: 'levitated', message: 'A very patient box. You held it aloft for five seconds.' };
    }
    if (state.kind === 'keepy-uppy' && elapsed >= state.targetSeconds) {
      return { ...state, elapsed, held, status: 'won', winPath: 'time', message: 'Still floating! Your balloons made it through the round.' };
    }
    return { ...state, elapsed, held };
  }
  if (event.type === 'balloon-added') {
    return state.balloons.includes(event.id) ? state : { ...state, balloons: [...state.balloons, event.id] };
  }
  if (event.type === 'hazard-removed') {
    if (state.kind !== 'box-drop' || state.missedBoxes.includes(event.id)) return state;
    if (event.cause === 'magic') return { ...state, status: 'won', winPath: 'destroyed', message: 'Box, be gone! You broke it before it landed.' };
    const losses = state.losses + 1;
    return { ...state, losses, missedBoxes: [...state.missedBoxes, event.id], status: losses >= 5 ? 'lost' : 'running', message: losses >= 5
      ? 'Five boxes reached the floor. A fresh delivery is ready when you are.' : state.message };
  }
  if (!state.balloons.includes(event.id)) return state; // duplicate collisions cannot charge two losses
  const balloons = state.balloons.filter(id => id !== event.id);
  const magical = event.cause === 'magic' || event.cause === 'transfigure';
  const losses = state.losses + (magical ? 0 : 1);
  const transformed = state.transformed + (event.cause === 'transfigure' ? 1 : 0);
  const next = { ...state, balloons, losses, transformed };
  if (state.kind === 'box-drop') {
    return losses >= 5 ? { ...next, status: 'lost' as const, message: 'Five balloons lost. The Owl has saved a fresh batch.' } : next;
  }
  if (!magical) return { ...next, status: 'lost', message: 'A balloon touched down. Try lifting the lowest one first.' };
  if (balloons.length === 0) return { ...next, status: 'alternate', message: transformed
    ? 'The Great Escape: your balloons found another life in the forest.'
    : 'The Great Escape: every balloon popped. The forest is full of possibilities.' };
  return next;
}
