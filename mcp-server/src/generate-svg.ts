/**
 * svg_generate — prompt-guided, graph-grounded SVG asset drafting, generated
 * by a LOCAL Ollama model (qwen4 by default; see `ollama-client.ts`). Same
 * opt-in gate (`OLLAMA_BASE_URL`) as `kb_generate_page` / `kb_local_extract`.
 *
 * This is F58's missing LOCAL generation backend: a text model cannot paint a
 * raster image, but it can emit SVG — so vector assets (entity icons first)
 * generate offline with no image model and no cloud call.
 *
 * Agent tier (F74.3): ground → prompt → VALIDATE → emit a proposal. The
 * validator here is deterministic (no model, no network) and is the part that
 * makes a local model trustworthy: a returned SVG either parses as one safe
 * `<svg>` root or it is rejected and regenerated. The harness
 * (`scripts/content/gen-svg.ts`) adds a rasterize-to-non-blank gate on top.
 *
 * PROPOSAL ONLY: this module never writes to any KB or file. It returns the
 * SVG text, the validation verdict, and (when an entity is named) a pending
 * `kpred:icon2d` proposal for a human to review.
 */

import { ETHICS_PREAMBLE } from './ethics-preamble.js';
import { ollamaChat, type OllamaChatMessage } from './ollama-client.js';
import { slugify } from './page-markdown.js';

/** Default generation model: qwen4 is the measured leader at local SVG emission. */
export const OLLAMA_SVG_MODEL = process.env.OLLAMA_SVG_MODEL ?? 'qwen4:latest';

/** Reject an icon larger than this — an icon is small; big output means the model ran away. */
export const MAX_SVG_BYTES = 24_000;
/** Diagrams legitimately carry more (labels, many nodes/edges), so they get a higher ceiling. */
export const MAX_DIAGRAM_BYTES = 48_000;

/** Shared safety clause — identical in both modes; this is the injection boundary. */
const SVG_SAFETY_RULES =
  `NO <script>, <foreignObject>, <iframe>, <image>, event handlers (onload=, onclick=, …),
external references (href/xlink:href to http(s)/data/javascript), or embedded raster data.
Internal references (url(#id), href="#id") are allowed for gradients and defs.`;

export const SVG_SYSTEM_PROMPT =
  ETHICS_PREAMBLE +
  `You are an expert vector illustrator for a knowledge-graph product. You output ONE
self-contained SVG document and NOTHING else — no markdown fences, no prose, no explanation.
Hard rules:
1. Exactly one root <svg> element with a viewBox and width/height attributes.
2. ${SVG_SAFETY_RULES}
3. Flat, clean vector shapes — a small palette of solid colors, rounded forms, legible at 32px.
4. When GRAPH CONTEXT is given, let the facts and relationships shape the imagery; never invent
   facts, but you may invent visual form freely (making an asset is expression, not a claim).
5. Keep it compact — an icon, not an illustration.`;

export const SVG_DIAGRAM_SYSTEM_PROMPT =
  ETHICS_PREAMBLE +
  `You are an expert information designer. You render a knowledge subgraph as ONE self-contained
SVG node-link diagram and output NOTHING else — no markdown fences, no prose.
Hard rules:
1. Exactly one root <svg> element with a viewBox and width/height attributes.
2. ${SVG_SAFETY_RULES}
3. Draw the entities in GRAPH CONTEXT as labelled nodes (a shape plus its NAME as readable <text>),
   and the relationships between them as connecting lines or arrows. Prefer short, legible labels.
4. Lay nodes out so edges cross as little as possible; keep text inside the viewBox and non-overlapping.
5. Use ONLY the entities and relationships present in GRAPH CONTEXT — never invent nodes or edges.
   Visual form (positions, colors, shapes) is yours to choose.
6. A clean, flat diagram with a small palette — not an illustration, not a decorative scene.`;

export interface GenerateSvgParams {
  prompt: string;
  /** Entity IRI/slug the icon is for; when set, the result carries a kpred:icon2d proposal. */
  entity?: string;
  /** Asset slug (defaults to a slug of the entity or the prompt). */
  slug?: string;
  /** Canvas size hint passed to the model; default 128 (icon) / 360 (diagram). */
  size?: number;
  /** Override the generation model (default qwen4). */
  model?: string;
  /**
   * 'icon' (default): a compact entity icon; carries a kpred:icon2d proposal.
   * 'diagram': render the GRAPH CONTEXT subgraph as a labelled node-link diagram.
   * Diagram placement predicate is still an open question, so diagram mode emits
   * no proposal yet — it returns the validated SVG for a human to place.
   */
  mode?: 'icon' | 'diagram';
}

export interface SvgValidation {
  valid: boolean;
  issues: string[];
  elementCount: number;
  bytes: number;
}

export interface SvgProposal {
  subject: string;
  predicate: string;
  object: string;
  type: 'suggestion';
  agent: string;
  note: string;
}

export interface GenerateSvgResult {
  svg: string;
  slug: string;
  validation: SvgValidation;
  /** Present only when an entity was named (icon2d needs a subject). */
  proposal?: SvgProposal;
}

const ICON2D_PREDICATE = 'urn:kbase:predicate/icon2d';
const UNSAFE_PATTERNS: Array<[RegExp, string]> = [
  [/<script[\s>]/i, 'contains <script>'],
  [/<foreignObject[\s>]/i, 'contains <foreignObject>'],
  [/<iframe[\s>]/i, 'contains <iframe>'],
  [/<image[\s>]/i, 'contains <image> (raster embed)'],
  [/\son[a-z]+\s*=/i, 'contains an inline event handler (on…=)'],
  [/(?:xlink:)?href\s*=\s*["']?\s*(?:https?:|data:|javascript:)/i, 'contains an external/dangerous href'],
  [/url\(\s*["']?\s*(?:https?:|data:|javascript:)/i, 'references an external url()'],
];

/**
 * Pull the SVG out of a raw model response: drop any markdown fence and keep
 * from the first `<svg` to the last `</svg>`. Returns '' if no <svg> is found.
 */
export function extractSvg(raw: string): string {
  if (!raw) return '';
  let s = raw.replace(/```[a-zA-Z]*\n?/g, '').trim();
  const start = s.search(/<svg[\s>]/i);
  if (start < 0) return '';
  const endIdx = s.toLowerCase().lastIndexOf('</svg>');
  if (endIdx < 0) return '';
  return s.slice(start, endIdx + '</svg>'.length).trim();
}

/**
 * Deterministic structural + safety check. No model, no network — unit-testable.
 * True well-formedness and non-blank rendering are confirmed downstream by the
 * rasterizer in the harness; this gate catches structure and injection.
 */
export function validateSvg(svg: string, maxBytes: number = MAX_SVG_BYTES): SvgValidation {
  const issues: string[] = [];
  const bytes = Buffer.byteLength(svg, 'utf8');
  const trimmed = svg.trim();

  if (!trimmed) {
    return { valid: false, issues: ['empty'], elementCount: 0, bytes: 0 };
  }
  if (!/^<svg[\s>]/i.test(trimmed)) issues.push('does not start with a root <svg> element');
  if (!/<\/svg>\s*$/i.test(trimmed)) issues.push('does not end with </svg>');
  // exactly one root: no second <svg> opening tag
  const svgOpens = (trimmed.match(/<svg[\s>]/gi) ?? []).length;
  if (svgOpens > 1) issues.push('more than one <svg> element');
  if (!/viewBox\s*=/.test(trimmed) && !(/\bwidth\s*=/.test(trimmed) && /\bheight\s*=/.test(trimmed))) {
    issues.push('no viewBox or width/height');
  }
  for (const [re, msg] of UNSAFE_PATTERNS) {
    if (re.test(trimmed)) issues.push(msg);
  }
  if (bytes > maxBytes) issues.push(`too large (${bytes} > ${maxBytes} bytes)`);

  const elementCount = (trimmed.match(/<[a-zA-Z][\w:-]*/g) ?? []).length;
  if (elementCount < 2) issues.push('suspiciously few elements (likely truncated)');

  return { valid: issues.length === 0, issues, elementCount, bytes };
}

/**
 * Encode an SVG as a base64 `data:image/svg+xml` URL. SVG is text, so the asset
 * rides inside the proposal's object value with no binary sidecar: the review
 * queue (F58.4) and the 2D graph both render it from this URL via an <img>,
 * where the browser can neither execute script nor fetch external resources.
 * That isolation is why no sanitizer is needed to show it — and the whole
 * "compact the resource requirement" point: no image model, no blob store, no
 * asset-upload pipeline, just text that travels in the queue we already have.
 */
export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function buildUserPrompt(params: GenerateSvgParams, graphContext: string): string {
  const diagram = params.mode === 'diagram';
  const size = params.size && params.size > 0 ? params.size : diagram ? 360 : 128;
  if (diagram) {
    return [
      `TASK: ${params.prompt || 'Render this subgraph as a labelled node-link diagram.'}`,
      `CANVAS: about ${size} wide, transparent background.`,
      '',
      'GRAPH CONTEXT (the entities and relationships to draw):',
      graphContext || '(no subgraph provided — nothing to diagram)',
      '',
      'Output the diagram SVG now. One <svg> element, nothing else.',
    ].join('\n');
  }
  return [
    `PROMPT: ${params.prompt}`,
    `CANVAS: ${size}x${size}, transparent background.`,
    '',
    'GRAPH CONTEXT:',
    graphContext || '(no specific facts — generate from the prompt alone)',
    '',
    'Output the SVG now. One <svg> element, nothing else.',
  ].join('\n');
}

/**
 * Generate an SVG from a prompt + a pre-built graph-context block via a local
 * Ollama model, with thinking disabled and a generous output budget. Validates
 * the result; on failure, retries once with the issues fed back. The returned
 * SVG may still be invalid (check `validation.valid`) — the caller decides.
 */
export async function generateSvg(
  params: GenerateSvgParams,
  graphContext: string,
): Promise<GenerateSvgResult> {
  const model = params.model ?? OLLAMA_SVG_MODEL;
  const diagram = params.mode === 'diagram';
  const maxBytes = diagram ? MAX_DIAGRAM_BYTES : MAX_SVG_BYTES;
  const messages: OllamaChatMessage[] = [
    { role: 'system', content: diagram ? SVG_DIAGRAM_SYSTEM_PROMPT : SVG_SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(params, graphContext) },
  ];
  const chatOpts = {
    model,
    think: false,
    options: { num_ctx: 8192, num_predict: diagram ? 6000 : 4000, temperature: 0.6 },
  };

  let raw = await ollamaChat(messages, chatOpts);
  let svg = extractSvg(raw);
  let validation = validateSvg(svg, maxBytes);

  if (!validation.valid) {
    const retryMessages: OllamaChatMessage[] = [
      ...messages,
      { role: 'assistant', content: raw },
      {
        role: 'user',
        content:
          `That SVG was rejected: ${validation.issues.join('; ')}. ` +
          `Return ONE corrected, self-contained <svg> element only — no prose, no fence, ` +
          `no <script>/<image>/external references.`,
      },
    ];
    raw = await ollamaChat(retryMessages, chatOpts);
    const retrySvg = extractSvg(raw);
    const retryValidation = validateSvg(retrySvg, maxBytes);
    // keep the retry only if it is at least as good
    if (retryValidation.valid || retryValidation.issues.length < validation.issues.length) {
      svg = retrySvg;
      validation = retryValidation;
    }
  }

  const slug =
    (params.slug && slugify(params.slug)) ||
    (params.entity && slugify(params.entity.split('/').pop() ?? params.entity)) ||
    slugify(params.prompt.slice(0, 40)) ||
    'icon';

  const result: GenerateSvgResult = { svg, slug, validation };
  // icon mode maps cleanly to kpred:icon2d; diagram placement is an open question, so no proposal yet.
  if (params.entity && !diagram) {
    // A valid SVG travels inline as a self-contained data URL so the review queue renders it
    // immediately (F58.4) and the 2D graph renders it on accept; an invalid one has no asset
    // worth inlining, so it falls back to the suggested file path. The path stays in the note
    // either way, for the human who moves an accepted asset into static/svg/.
    const object = validation.valid ? svgToDataUrl(svg) : `/svg/${slug}.svg`;
    result.proposal = {
      subject: params.entity,
      predicate: ICON2D_PREDICATE,
      object,
      type: 'suggestion',
      agent: 'qwen4-svg',
      note: `${params.prompt} — asset: /svg/${slug}.svg`,
    };
  }
  return result;
}
