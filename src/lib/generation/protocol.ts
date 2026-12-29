/** F166.1: a file queue of bounded generation requests, never executable commands. */
export const GENERATION_DIR = '.reckons-generation';
export const GENERATION_STAGES = ['image', 'video', 'splat', 'mesh'] as const;
export type GenerationStage = typeof GENERATION_STAGES[number];
export const OUTPUT_FILES = { image: 'image.webp', video: 'video.webm', splat: 'splat.ply', mesh: 'model.glb' } as const;
export const STAGE_LABELS = { image: 'Image', video: 'Video', splat: 'Gaussian splat', mesh: '3D model' } as const;

export interface GenerationRequest {
  version: 1;
  id: string;
  spaceId: string;
  stage: GenerationStage;
  prompt: string;
  seed: number;
  /** A completed image job in this same workspace and space. */
  parentId?: string;
  /**
   * F321.3, 3D model only: the SHA-256 of a picture the browser copied into the job folder as image.webp, for an
   * item that already has one. Exactly one of parentId and this names what the model is made from.
   */
  pictureSha256?: string;
  /** F278: the hub entity this asset is made for. A kept result links it to that hub; absent for free-form jobs. */
  forEntity?: string;
}
export interface GenerationReceipt {
  stage: GenerationStage;
  tool: { name: string; version: string; license: string };
  models: { file: string; sha256: string; license: string }[];
  input: { prompt?: string; imageSha256?: string };
  output: { file: string; sha256: string; bytes: number };
  check: { pass: boolean };
  settings: Record<string, string | number>;
  ranAt: string;
  durationS: number;
  /** The asset QA loop's record (F281): each attempt, which one this output is, and what is still open. */
  qa?: GenerationQa;
}
/** One attempt of the QA fix loop (F281.3). `defects` come from the vision model's fixed list. */
export interface GenerationQaAttempt {
  seed: number;
  pass: boolean;
  problems: string[];
  notes: string[];
  reviewed: boolean;
  reviewUnreadable?: boolean;
  defects: string[];
  score?: number;
}
export interface GenerationQa {
  version: 1;
  budget: number;
  attempts: GenerationQaAttempt[];
  /** Index into attempts of the output this receipt describes. */
  chosen: number;
  /** clean: passed and reviewed with nothing found; draft-with-notes: passed, something open; failed: no attempt passed. */
  verdict: 'clean' | 'draft-with-notes' | 'failed';
  fixed: string[];
  open: string[];
  reviewModel?: string;
}
export interface GenerationJob {
  request: GenerationRequest;
  state: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  error?: string;
  receipt?: GenerationReceipt;
}
export interface GenerationCapabilities {
  version: 1;
  workspaceId: string;
  heartbeat: number;
  stages: { stage: GenerationStage; available: boolean; reason?: string }[];
  /** Present only when the agent watcher wrote this (watcher.json): whether its runner is on, stopped after idling, or another process serves the folder. */
  runner?: 'on' | 'stopped' | 'external';
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HASH = /^[0-9a-f]{64}$/;
export function validJobId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value);
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function parseRequest(value: unknown): GenerationRequest {
  if (!record(value) || value.version !== 1 || !validJobId(value.id)
    || typeof value.spaceId !== 'string' || !value.spaceId || value.spaceId.length > 200
    || !GENERATION_STAGES.includes(value.stage as GenerationStage)
    || typeof value.prompt !== 'string' || !value.prompt.trim() || value.prompt.length > 2000
    || !Number.isInteger(value.seed) || Number(value.seed) < 0 || Number(value.seed) > 2147483647
    || (value.stage !== 'image' && value.pictureSha256 === undefined && !validJobId(value.parentId))
    || (value.pictureSha256 !== undefined && (value.stage !== 'mesh' || value.parentId !== undefined
      || typeof value.pictureSha256 !== 'string' || !HASH.test(value.pictureSha256)))
    || (value.stage === 'image' && value.parentId !== undefined)
    || (value.forEntity !== undefined && (typeof value.forEntity !== 'string' || !value.forEntity || value.forEntity.length > 500))) {
    throw new Error('Invalid generation request');
  }
  // Drop unknown fields: the queue cannot supply a command, path, model, or extra CLI arguments.
  return {
    version: 1, id: value.id, spaceId: value.spaceId, stage: value.stage as GenerationStage,
    prompt: value.prompt, seed: value.seed as number,
    ...(value.parentId ? { parentId: value.parentId as string } : {}),
    ...(value.pictureSha256 ? { pictureSha256: value.pictureSha256 as string } : {}),
    ...(value.forEntity ? { forEntity: value.forEntity as string } : {}),
  };
}

export function sameRequest(a: GenerationRequest, b: GenerationRequest): boolean {
  return JSON.stringify(parseRequest(a)) === JSON.stringify(parseRequest(b));
}

export function parseJob(value: unknown, request: GenerationRequest): GenerationJob {
  if (!record(value) || !sameRequest(parseRequest(value.request), request)
    || !['queued', 'running', 'completed', 'failed', 'cancelled'].includes(String(value.state))) {
    throw new Error('Generation result does not match this request');
  }
  if (value.state === 'completed') validateReceipt(value.receipt, request);
  return value as unknown as GenerationJob;
}

/**
 * The receipt's seed is the requested one, or the QA loop reseeded (F281.3): then its record must start
 * at the requested seed, and the chosen attempt must be the seed the receipt says it used. Pure.
 */
function seedAccounted(value: Record<string, unknown>, requested: number): boolean {
  const used = (value.settings as Record<string, unknown>).seed;
  if (used === requested) return true;
  const qa = value.qa;
  if (!record(qa) || !Array.isArray(qa.attempts) || !Number.isInteger(qa.chosen)) return false;
  const attempts = qa.attempts as unknown[];
  const first = attempts[0];
  const chosen = attempts[qa.chosen as number];
  return record(first) && first.seed === requested && record(chosen) && chosen.seed === used;
}
export function validateReceipt(value: unknown, request: GenerationRequest): asserts value is GenerationReceipt {
  if (!record(value) || value.stage !== request.stage || !record(value.check) || value.check.pass !== true
    || !record(value.output) || value.output.file !== OUTPUT_FILES[request.stage]
    || typeof value.output.sha256 !== 'string' || !HASH.test(value.output.sha256)
    || !Number.isSafeInteger(value.output.bytes) || Number(value.output.bytes) <= 0 || Number(value.output.bytes) > 100 * 1024 * 1024
    || !record(value.tool) || typeof value.tool.name !== 'string' || typeof value.tool.version !== 'string'
    || typeof value.tool.license !== 'string' || !Array.isArray(value.models) || !value.models.length
    || !value.models.every((m) => record(m) && typeof m.file === 'string' && typeof m.license === 'string'
      && typeof m.sha256 === 'string' && HASH.test(m.sha256))
    || !record(value.input) || (request.stage !== 'splat' && request.stage !== 'mesh' && value.input.prompt !== request.prompt)
    || (request.parentId && (typeof value.input.imageSha256 !== 'string' || !HASH.test(value.input.imageSha256)))
    || (request.pictureSha256 && value.input.imageSha256 !== request.pictureSha256)
    || !record(value.settings) || !seedAccounted(value, request.seed)
    || typeof value.ranAt !== 'string' || !Number.isFinite(Date.parse(value.ranAt))
    || typeof value.durationS !== 'number' || !Number.isFinite(value.durationS) || value.durationS < 0) {
    throw new Error('Generation receipt is missing, failed, or inconsistent');
  }
}

export function parseCapabilities(value: unknown, now = Date.now()): GenerationCapabilities {
  if (!record(value) || value.version !== 1 || !validJobId(value.workspaceId) || typeof value.heartbeat !== 'number'
    || Math.abs(now - value.heartbeat) > 30_000 || !Array.isArray(value.stages)
    || value.stages.length !== FIRST_STAGES.length
    || !FIRST_STAGES.every(stage => entriesOf(value.stages, stage).length === 1)) {
    throw new Error('The local generation runner is offline. Start it for this workspace, then reconnect.');
  }
  const { moreStages, ...rest } = value;
  const later = LATER_STAGES.map((stage) => {
    const found = entriesOf(moreStages, stage);
    return found.length === 1 ? found[0] : { stage, available: false, reason: `${STAGE_LABELS[stage]}: this runner is older than the app. Update Reckons.AI on the runner machine.` };
  });
  return { ...rest, stages: [...value.stages, ...later] } as unknown as GenerationCapabilities;
}
/**
 * An app from before 3D models refuses a report whose `stages` is not exactly the first three, so a later stage
 * travels beside them. That way an older app keeps working with a newer runner, and the other way round.
 */
const FIRST_STAGES = ['image', 'video', 'splat'] as const;
const LATER_STAGES = ['mesh'] as const;
type StageReport = GenerationCapabilities['stages'][number];
const entriesOf = (list: unknown, stage: GenerationStage): StageReport[] => (Array.isArray(list) ? list : [])
  .filter((s): s is StageReport => record(s) && s.stage === stage && typeof s.available === 'boolean'
    && (s.reason === undefined || typeof s.reason === 'string'));
/** What a runner writes for its stages; parseCapabilities joins them again. */
export function reportStages(all: StageReport[]): { stages: StageReport[]; moreStages: StageReport[] } {
  const first = (s: StageReport) => (FIRST_STAGES as readonly string[]).includes(s.stage);
  return { stages: all.filter(first), moreStages: all.filter((s) => !first(s)) };
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyOutput(bytes: ArrayBuffer, receipt: GenerationReceipt): Promise<void> {
  const hash = await sha256Hex(bytes);
  if (bytes.byteLength !== receipt.output.bytes || hash !== receipt.output.sha256) {
    throw new Error('Generated file does not match its receipt');
  }
}

export const generationEntity = (id: string) => `urn:kbase:concept/generated-${id}`;
