/**
 * VIEW PARAMETERS — the F309.1 registry.
 *
 * Matt, 2026-11-25: "We need to add query filter and story support to ALL filter and layout
 * features." The app already mirrors its view state (perspective, layout, filters, selection,
 * camera, spotlight) into URL query parameters: applyViewParams reads them on load and a writer
 * $effect in src/routes/(app)/+page.svelte writes them back. Until now that knowledge lived in
 * two hand-maintained lists inside the page file — the parser's whitelist and the writer's
 * write/delete branches. This module makes it ONE registry: every parameter the page knows about
 * has exactly one ViewParamSpec, and parseViewParams / writeViewParams implement the same
 * validation the page applies today.
 *
 * THE PAGE IS WIRED TO THIS MODULE: applyViewParams parses once through parseViewParams and the
 * writer $effect writes once through writeViewParams (F309.1's second half, after council
 * review). The wiring changed behaviour in two places the council ruled on rather than changed
 * silently: the legacy 'provenance' alias for perspective= is now a first-class spec feature
 * (ViewParamSpec.aliases), and layout=map is accepted (+page.svelte's hand-maintained whitelist
 * was missing it — a shared link to the map layout opened the force layout; see the layout
 * spec's note). The unit tests in __tests__/view-params.test.ts are the per-parameter ones
 * F309.1's done-test asks for.
 *
 * scripts/offline/view-params-check.ts (script tier; npm run check:view-params) keeps the
 * registry honest: it fails when a data-view-param attribute on a control file names an
 * unregistered parameter, when a registered spec with a real control has no attribute anywhere,
 * or when a registered parameter has no test named after it.
 */

import { GRAPH_FILTERS } from '../types/turtle-chat.js';
import { OUTPUT_IDS } from '../outputs/kinds.js';

/** How a parameter's value is encoded in the URL and validated on the way in. */
export type ViewParamKind = 'enum' | 'list' | 'string' | 'flag';

export interface ViewParamSpec {
  /** The URL query parameter name, e.g. 'layout'. */
  name: string;
  /**
   * The visible label of the UI control the parameter belongs to, or 'url-only' when the page has
   * no labelled control for it (canvas clicks, story-step links and visual-test URLs stand in for these).
   */
  control: string;
  kind: ViewParamKind;
  /** kind 'enum': the values the parser accepts. Anything else is ignored (parse gives undefined). */
  values?: readonly string[];
  /**
   * Accepted-but-canonical URL spellings, mapped to a value in `values` before validation
   * (e.g. the legacy 'provenance' for perspective). parseViewParams maps an alias to its value;
   * writeViewParams never writes an alias — it only ever emits a value from `values`.
   */
  aliases?: Readonly<Record<string, string>>;
  /**
   * The value the app holds when the parameter is absent. writeViewParams deletes a parameter
   * whose value equals its spec's default — a left-behind filter param would reapply on the next
   * load, which is why the page's writer deletes defaults instead of keeping them (see the writer
   * $effect's comment in +page.svelte).
   */
  default?: string;
  /**
   * False = the page reads this parameter but never writes it back (today: shelly= and cam=).
   * writeViewParams never writes or deletes a written:false parameter, matching the page's writer.
   */
  written: boolean;
  note?: string;
}

/**
 * Every view parameter that applyViewParams reads and the writer effect writes — plus `view`,
 * which lives outside both (read at +page.svelte:969, written inline by the Saved view select at
 * +page.svelte:2854). Do not invent a parameter; do not leave one out. Line numbers cite
 * applyViewParams / the writer $effect in src/routes/(app)/+page.svelte as of dev 805956fe.
 */
export const VIEW_PARAMS: readonly ViewParamSpec[] = [
  {
    name: 'perspective', control: 'Perspective', kind: 'enum',
    values: ['statements', 'sources'], default: 'statements', written: true,
    aliases: { provenance: 'sources' },
    note: "The legacy alias 'provenance' (+page.svelte:465 accepted it by hand) is a spec alias: parseViewParams maps it to the canonical value before validation, so 'perspective=provenance' parses like the canonical spelling, and writeViewParams never writes an alias — only a value from the spec's values list.",
  },
  {
    name: 'layout', control: 'Layout', kind: 'enum',
    values: ['force', 'focus', 'source', 'type', 'hub', 'timeline', 'order', 'hierarchy', 'compare', 'map'],
    default: 'force', written: true,
    note: "These ten are LAYOUTS' values in order (+page.svelte:696-719). The page's old hand-maintained whitelist (+page.svelte:467) was missing the tenth, 'map' (offered since it was added to LAYOUTS; enabled when GPS coordinates exist), so a shared link to the map layout opened the force layout on load; the council ruled this a bug, not a product decision, and this registry accepts all ten.",
  },
  { name: 'interactive', control: 'Interactive', kind: 'flag', written: true },
  { name: 'physics', control: 'Physics', kind: 'flag', written: true, note: 'F285.4. Only in interactive mode; ignored from a link when the device asks for reduced motion.' },
  {
    name: 'a', control: 'Compare', kind: 'string', written: true,
    note: 'First compared provenance; read and written only while layout=compare (F306.2).',
  },
  {
    name: 'b', control: 'Compare', kind: 'string', written: true,
    note: 'Second compared provenance; read and written only while layout=compare (F306.2).',
  },
  {
    name: 'shelly', control: 'url-only', kind: 'enum',
    values: ['learn', 'chat', 'explore'], written: false,
    note: "Read-only today: the page reads it via shellyTabParam (+page.svelte:472) but the URL writer does not write shelly= yet (roadmap F309.1). 'learn' is the word on the tab, 'tutorial' the name in code (shelly-bridge.svelte.ts:39-41).",
  },
  {
    name: 'sel', control: 'url-only', kind: 'string', written: true,
    note: 'Selected entity key; chosen by clicking the canvas, not by a labelled control. An empty value clears the selection (+page.svelte:474-476).',
  },
  {
    name: 'f', control: 'Filters', kind: 'list', values: GRAPH_FILTERS, written: true,
    note: 'Active filter chips. The page does not validate list items against values (it casts); parseViewParams matches — it splits and drops empties but validates no items. values documents the known filters (src/lib/types/turtle-chat.ts).',
  },
  {
    name: 'focus', control: 'url-only', written: true, kind: 'string',
    note: 'F223.11 proposal-option focus; established by story steps and links. The writer deletes focus and cite together when the focus is cleared (+page.svelte:612).',
  },
  {
    name: 'cite', control: 'url-only', kind: 'list', written: true,
    note: "Cited option ids; the page's writer writes cite only when focus is present and non-empty (+page.svelte:612), so a URL carrying cite= without focus= is inert on load.",
  },
  { name: 'src', control: 'provenance filter menu', kind: 'list', written: true },
  { name: 'types', control: 'type filter menu', kind: 'list', written: true },
  {
    name: 'detail', control: 'Detail', kind: 'enum',
    values: ['all', 'detailed', 'evidence', 'judgments', 'decisions', 'hubs'], default: 'detailed', written: true,
    note: 'The DETAIL_LEVELS ids (+page.svelte:666-682); the page validates detail= against them (+page.svelte:486-487).',
  },
  {
    name: 'cam', control: 'url-only', kind: 'string', written: false,
    note: 'Aims the 3D camera for visual tests: parseCameraSpec accepts the preset names front|iso|top|side or an "azimuth,elevation[,distance]" triple in degrees (src/lib/3d/camera-presets.ts). The URL writer never writes cam=, so a camera a test aims never leaks into a shared URL.',
  },
  {
    name: 'lit', control: 'url-only', kind: 'list', written: true,
    note: 'Spotlit entity keys (i:<iri>) — the story-mode link target F309 asks for ("lit=<iris> spotlights from a link").',
  },
  {
    name: 'sels', control: 'url-only', kind: 'list', written: true,
    note: 'Multi-selection (Ctrl/Cmd-click, F309.2); distinct from the single sel=.',
  },
  {
    name: 'make', control: 'url-only', kind: 'enum', values: OUTPUT_IDS, written: true,
    note: 'The editor open beside the canvas (F58.14): a story step, a link and Reckoning open it the same way, and the filter row has no button for it. An empty value closes it. The selected entity (sel=) is what it is about.',
  },
  {
    name: 'view', control: 'Saved view', kind: 'string', written: true,
    note: 'Saved research-view id. Lives outside applyViewParams and the writer effect: the Saved view select writes it inline (+page.svelte:2854) and the page reads it at +page.svelte:969 (the saved-view state). Values are dynamic (one per saved view), so kind is string, not enum.',
  },
];

/** Parsed view state: one entry per parameter the URL carries; absent parameters are undefined. */
export type ViewParamValues = Record<string, string | string[] | boolean | undefined>;

/**
 * The same validation the page applies today, plus the spec's aliases: an alias maps to its
 * canonical value before the checks below run. Enum values outside the spec's values are ignored
 * (undefined); lists split on ',' dropping empty items; flags are true only when present with
 * '1'; strings pass through raw. Absent enum/string/list parameters stay undefined; absent flags
 * collapse to false — the page distinguishes "absent" from "present but not '1'" only to avoid a
 * pointless state write, and the writer deletes the flag either way, so the URL ends up identical.
 */
export function parseViewParams(params: URLSearchParams): ViewParamValues {
  const out: ViewParamValues = {};
  for (const spec of VIEW_PARAMS) {
    let raw = params.get(spec.name);
    // An alias maps to its canonical value BEFORE validation, so the legacy 'provenance'
    // goes through the same whitelist check as a canonical value would.
    if (raw !== null && spec.aliases && Object.prototype.hasOwnProperty.call(spec.aliases, raw)) {
      raw = spec.aliases[raw];
    }
    switch (spec.kind) {
      case 'enum':
        if (raw !== null && spec.values?.includes(raw)) out[spec.name] = raw;
        break;
      case 'list':
        // Present-but-empty ('f=') parses to []; the page treats an empty filter list as absent.
        if (raw !== null) out[spec.name] = raw.split(',').filter(Boolean);
        break;
      case 'flag':
        out[spec.name] = raw === '1';
        break;
      case 'string':
        if (raw !== null) out[spec.name] = raw;
        break;
    }
  }
  return out;
}

/**
 * The inverse of parseViewParams, on a COPY of base so unrelated parameters (kb=, step=, …)
 * survive. `values` describes the WHOLE view state of the written parameters: every written:true
 * spec not given a value is deleted, matching the page's writer, which rebuilds the whole URL on
 * every state change. A value equal to its spec's default, an empty list, an unknown enum value
 * and an undefined value all DELETE the parameter — a left-behind param would reapply on the next
 * load, which is the bug the page's writer comment describes.
 */
export function writeViewParams(values: ViewParamValues, base?: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams(base?.toString() ?? '');
  for (const spec of VIEW_PARAMS) {
    if (!spec.written) continue;
    const v = values[spec.name];
    switch (spec.kind) {
      case 'flag':
        if (v === true) out.set(spec.name, '1'); else out.delete(spec.name);
        break;
      case 'list': {
        const items = Array.isArray(v) ? v.filter(Boolean).map(String) : [];
        if (items.length > 0) out.set(spec.name, items.join(',')); else out.delete(spec.name);
        break;
      }
      case 'enum': {
        const s = v === undefined ? '' : String(v);
        // An enum value the parser would reject never reaches the URL: delete it, same as absent.
        if (s !== '' && spec.values?.includes(s) && s !== spec.default) out.set(spec.name, s);
        else out.delete(spec.name);
        break;
      }
      case 'string': {
        const s = v === undefined ? '' : String(v);
        if (s !== '' && s !== spec.default) out.set(spec.name, s); else out.delete(spec.name);
        break;
      }
    }
  }
  return out;
}