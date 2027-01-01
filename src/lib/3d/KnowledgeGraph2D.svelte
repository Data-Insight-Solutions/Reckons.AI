<script lang="ts">
  /**
   * KnowledgeGraph2D — canvas-based 2D force-directed graph.
   * Same prop interface as KnowledgeGraph.svelte so the parent can swap them.
   * Physics constants mirror the 3D version; camScale bridges the unit gap.
   */
  import { onMount, onDestroy, untrack } from 'svelte';
  import type { Source, Statement } from '$lib/rdf/types';
  import { termKey, iriFromNodeKey, isIRI, isLit, isMetaPredicate, displayLiteralLabel } from '$lib/rdf/types';
  import { parseGraphDate } from '$lib/rdf/parse-date';
  import { buildNodeTimes, fineTickInterval, fineTickLabel, timelineRange, undatedCount } from '$lib/rdf/timeline-layout';
  import { buildMapLayout, statedAccuracy, type MapFrame } from '$lib/rdf/map-layout';
  import { drawLines, drawTiles, pixelsPerMeter, scaleBar, TileStore, type MapPicture } from '$lib/geo/basemap';
  import MapPanel from '$lib/components/MapPanel.svelte';
  import { typeMap } from '$lib/stores/entity-types.svelte';
  import { RDF_TYPE, RDFS_LABEL, type EntityTypeDef, type GeometryName } from '$lib/rdf/entity-types';
  import { leapNodeKeys } from '$lib/rdf/kb-leap';
  import { buildHierarchyAnchors } from '$lib/rdf/hierarchy';
  import { isQuestionEnd, questionEndKey } from '$lib/rdf/graph-view';
  import { standingOf, nodeStanding, type Standing } from '$lib/rdf/statement-standing';
  import { standingStyle, nodeStyle } from '$lib/rdf/standing-style';
  import { hopDistances, adjacencyFromPairs } from '$lib/rdf/n-hop';
  import { icon2dOverrides } from '$lib/stores/icon2d-overrides.svelte';
  import type { GhostGraph, GhostNode } from '$lib/rdf/ghost-graph';
  import type { CanvasOverlay } from '$lib/rdf/compare-overlay';
  import { compareAnchorsFor, VENN, type CompareView } from '$lib/rdf/compare-venn';

  let {
    statements = [],
    leaps,
    topologyStatements = null,
    flooredStatementIds = null,
    selected = null,
    highlighted = [],
    dimMode = false,
    litStatementIds = null,
    quietStatementIds = null,
    targetKey = null,
    historyTimestamp = null,
    sources = [],
    showSourceNodes = true,
    labelPriorityKeys = null,
    viewportInsets = undefined,
    layout = 'force',
    timelineZoom = 1,
    timelineCenter = null,
    timelineTimeSource = 'event' as 'event' | 'ingested',
    nodeOrder = [] as string[],
    pinnedPositions = new Map<string, { x: number; y: number }>(),
    interactiveKeys = null as Set<string> | null,
    ghostGraph = null as GhostGraph | null,
    ghostAnchorKey = null as string | null,
    flyToGhost = false,
    compareOverlay = null as CanvasOverlay | null,
    compare = null as CompareView | null,
    podMode = false,
    focusKey = null as string | null,
    highlightedEdges = [] as Array<{ s: string; o: string; p?: string }>,
    onflyend = () => {},
    onselect = () => {},
    onarrivalstatus = (_isArrival: boolean) => {},
    onhover = () => {},
    onnodemove = () => {},
    onhovermove = () => {},
    onmarkersmove = () => {},
    onlabelsmove = () => {},
    onsettledchange = (_settled: boolean) => {},
    ontimelinepan = () => {},
    onreorder = (_order: string[]) => {},
    onnodepin = (_key: string, _x: number, _y: number) => {}
  } = $props<{
    statements?: Statement[];
    /** Keys of the entities with a leap. The page leaves those facts out of `statements`, so it names them here. */
    leaps?: string[];
    /**
     * Statements allowed to create visible edges. Full `statements` are still consumed for
     * labels, entity types, icons and detail/source metadata.
     */
    topologyStatements?: Statement[] | null;
    /** Statements removed by the detail floor — see the guard in the build loop. */
    flooredStatementIds?: Set<string> | null;
    selected?: string | null;
    highlighted?: string[];
    dimMode?: boolean;
    /**
     * F223.11: ids of the facts a filter lights. When given, an edge is lit only if ITS fact is in it
     * (not merely because both ends matched). null = edges follow their ends, as before.
     */
    litStatementIds?: Set<string> | null;
    /** F223.11: facts shown at a second, quieter strength (what a focused proposal option cites). */
    quietStatementIds?: Set<string> | null;
    targetKey?: string | null;
    historyTimestamp?: number | null;
    sources?: any[];
    /** Provenance is log-level structure; the statements view hides it by default. */
    showSourceNodes?: boolean;
    /** Keep key hubs labelled when ordinary overlap culling would hide them. */
    labelPriorityKeys?: Set<string> | null;
    /**
     * Pixels of canvas hidden behind floating panels on each side. The graph is CENTRED ON WHAT
     * THE USER CAN SEE rather than on the canvas rectangle.
     *
     * Without this the default force layout puts nodes at world origin and the camera sits at the
     * canvas centre, so with Shelly's panel open (~370px) and the filters and notification stacks
     * beside it, roughly half the viewport is covered and the graph settles underneath them. It
     * reads as "the nodes are bunched up" because the visible half is crowded while the hidden half
     * holds the rest. No amount of repulsion tuning fixes that — measured 2026-09-18, sweeping
     * REPEL, BASE_REST and CENTER across both renderers moved the spread by less than noise,
     * because those constants scale the whole layout and the camera simply refits. Zooming is not
     * spreading; the fix is to aim the camera at the space that is actually free.
     */
    viewportInsets?: { left?: number; right?: number; top?: number; bottom?: number };
    layout?: 'force' | 'focus' | 'source' | 'type' | 'hub' | 'timeline' | 'order' | 'hierarchy' | 'map' | 'compare';
    timelineZoom?: number;
    timelineCenter?: number | null;
    timelineTimeSource?: 'event' | 'ingested';
    nodeOrder?: string[];
    ghostGraph?: GhostGraph | null;
    ghostAnchorKey?: string | null;
    flyToGhost?: boolean;
    /** F264.2: an incoming note drawn over this canvas (ghosts where they would attach; repeats thicken a held edge). Draws only; changes nothing. */
    compareOverlay?: CanvasOverlay | null;
    /** F306.2: a comparison of two provenances drawn as a venn diagram (layout 'compare'). Draws only; changes nothing. */
    compare?: CompareView | null;
    podMode?: boolean;
    /** When set/changed, the camera flies to center this node (review-item focus). */
    focusKey?: string | null;
    /** Specific edges (by node-key pair, optionally the local predicate name) to render brighter — e.g. the exact triple a review card is showing. */
    highlightedEdges?: Array<{ s: string; o: string; p?: string }>;
    onflyend?: () => void;
    onselect?: (key: string | null, ctrlKey?: boolean) => void;
    /** Fires whenever the selected node's pod-arrival status changes (F29.3). */
    onarrivalstatus?: (isArrival: boolean) => void;
    onhover?: (key: string | null) => void;
    onnodemove?: (key: string, x: number, y: number) => void;
    onhovermove?: (key: string | null, label: string | null, x: number, y: number) => void;
    onmarkersmove?: (markers: Array<{ key: string; label: string; color: string; x: number; y: number }>) => void;
    onlabelsmove?: (labels: Array<{ key: string; label: string; x: number; y: number; opacity: number }>) => void;
    /** Exposes the simulation's real cooling boundary to UI/performance consumers. */
    onsettledchange?: (settled: boolean) => void;
    ontimelinepan?: (center: number) => void;
    onreorder?: (order: string[]) => void;
    /**
     * F285.0: where a person placed markers in the free (force) layout, by marker key, in world units.
     * The force layout holds a placed marker exactly there; every other layout ignores it.
     */
    pinnedPositions?: Map<string, { x: number; y: number }>;
    /** F285.0: a marker was dragged and dropped in the free layout. The caller decides whether to keep it. */
    onnodepin?: (key: string, x: number, y: number) => void;
    /**
     * F285.1: interactive mode. When given, the edges are not drawn and only these markers are
     * drawn, labelled and clickable. The others stay in the simulation, so turning the mode on or
     * off changes what is shown, never where anything is.
     */
    interactiveKeys?: Set<string> | null;
  }>();

  const isHistoryMode = $derived(historyTimestamp !== null);

  /**
   * A filtered-out node is GHOSTED, not removed: it keeps its place in the force simulation
   * — still repelling, still pulled by its links — and renders at this alpha. The graph's
   * shape therefore holds still while you filter, instead of d3 re-solving a different graph
   * under your cursor and throwing away the layout you had learned.
   */
  const GHOST_ALPHA = 0.18;

  /** Set, not the array: the draw loop tests this per node per frame (was O(n²) via .includes). */
  const highlightSet = $derived(new Set(highlighted as string[]));

  // ── Types ────────────────────────────────────────────────────────────────────
  type Node = {
    key: string; label: string;
    kind: 'concept' | 'literal';
    x: number; y: number; vx: number; vy: number;
    degree: number;
    /** Full text for hover display (literals: full value; IRIs: label only) */
    fullText?: string;
    /** F223.9: the standing of the facts touching this marker; a question's own end is 'question'. */
    standing?: Standing;
    /** F223.9: this marker is one question's missing end (drawn hollow, marked '?'). */
    questionEnd?: boolean;
  };
  type Edge = { id?: string; a: Node; b: Node; predicate: string; confidence: number; semanticDist: number; isSourceEdge?: boolean; standing?: Standing; };
  type Marker = { key: string; label: string; color: string; x: number; y: number; };

  // ── Graph data ───────────────────────────────────────────────────────────────
  // Plain (non-reactive) — mutated by effects + RAF loop
  let nodes: Node[] = [];
  let edges: Edge[] = [];
  const nodePositionCache = new Map<string, { x: number; y: number }>();

  const nodeTypeMap = $derived.by(() => {
    const map = new Map<string, EntityTypeDef>();
    const tm = typeMap();
    for (const st of statements as Statement[]) {
      if (st.p.value === RDF_TYPE && st.s.kind === 'iri') {
        const def = tm.get(st.o.value);
        if (def) map.set(termKey(st.s), def);
      }
    }
    // Source nodes → Document type
    const docType = tm.get('urn:kbase:type/Document');
    if (docType) {
      for (const src of sources as any[]) {
        map.set(`src:${src.id}`, docType);
      }
    }
    return map;
  });

  /** Set of node keys that have a KB Leap defined. */
  const leapKeys = $derived(leaps ? new Set<string>(leaps) : leapNodeKeys(statements as Statement[]));

  /**
   * Pod mode (F29 Currents): "arrival" nodes are touched ONLY by pending
   * statements — they haven't been accepted into the graph yet. In pod mode
   * they render translucent and gently drifting until reviewed.
   */
  const arrivalKeys = $derived.by(() => {
    if (!podMode) return new Set<string>();
    const pendingTouched = new Set<string>();
    const settledTouched = new Set<string>();
    for (const st of statements as Statement[]) {
      if (st.status === 'rejected' || st.status === 'superseded') continue;
      const bucket = st.status === 'pending' ? pendingTouched : settledTouched;
      bucket.add(termKey(st.s));
      bucket.add(termKey(st.o));
    }
    return new Set([...pendingTouched].filter((k) => !settledTouched.has(k)));
  });

  // Report the selected node's arrival status to the parent (pod accept/dismiss UI).
  $effect(() => {
    onarrivalstatus(selected !== null && arrivalKeys.has(selected));
  });

  /** Per-entity icon image URL — editor overrides take priority, then kpred:icon2d KB statements. */
  const entityIconUrlMap = $derived.by(() => {
    const map = new Map<string, string>();
    for (const st of statements as Statement[]) {
      if (st.p.value === 'urn:kbase:predicate/icon2d' && st.s.kind === 'iri' && st.o.kind === 'literal') {
        const url = st.o.value;
        if (url.startsWith('/') || url.startsWith('http') || url.startsWith('data:')) {
          map.set(termKey(st.s), url);
        }
      }
    }
    // Editor-level overrides take priority
    for (const [iri, url] of icon2dOverrides()) {
      map.set('i:' + iri, url);
    }
    return map;
  });

  /** Cache loaded Image objects for entity icon URLs. */
  const iconImageCache = new Map<string, HTMLImageElement>();
  function getIconImage(url: string): HTMLImageElement | null {
    const cached = iconImageCache.get(url);
    if (cached) return cached.complete ? cached : null;
    const img = new Image();
    img.src = url;
    iconImageCache.set(url, img);
    return null; // will be available next frame
  }

  function edgeDist(isLit: boolean, pred: string, conf: number): number {
    let d = 1.0;
    if (isLit)           d *= 0.70;
    if (pred === 'type') d *= 0.65;
    if (conf > 0.85)     d *= 0.88;
    else if (conf < 0.5) d *= 1.25;
    return d;
  }

  $effect(() => {
    // After a leap fly, seed position cache so new nodes spawn at the camera destination
    if (flyCenterWorld) {
      nodePositionCache.clear();
      // Setting flyCenterWorld as fallback — individual nodes get jitter added below
    }
    const spawnCenter = flyCenterWorld;
    // Clear fly center after one rebuild cycle
    flyCenterWorld = null;

    const nodeMap = new Map<string, Node>();
    const e: Edge[] = [];
    const touching = new Map<string, Statement[]>();
    const topologyIds = topologyStatements === null
      ? null
      : new Set((topologyStatements as Statement[]).map((st) => st.id));
    for (const st of statements as Statement[]) {
      if (st.status === 'rejected' || st.status === 'superseded') continue;
      // THE DETAIL FLOOR HAS TO BE CONSULTED BEFORE ANY NODE IS CREATED, not only in the
      // topology branch below. rdf:type and rdfs:label each mint a node of their own, and both
      // classify as RECORD — so at a `decisions` floor they are hidden and were STILL creating
      // the node, which is why filtering to decisions left almost every node on screen. It
      // decorates freely and creates nothing: a label on a node that survives for other reasons
      // is welcome; a label that RESURRECTS a hidden node is the bug.
      const floored = flooredStatementIds?.has(st.id) ?? false;
      if (st.p.value === RDF_TYPE) {
        const k = termKey(st.s);
        if (!floored && !nodeMap.has(k) && st.s.kind === 'iri') {
          const label = st.s.value.split('/').pop() ?? st.s.value;
          const c = nodePositionCache.get(k);
          const x = c?.x ?? (spawnCenter?.x ?? 0) + (Math.random() - 0.5) * 8;
          const y = c?.y ?? (spawnCenter?.y ?? 0) + (Math.random() - 0.5) * 8;
          nodeMap.set(k, { key: k, label, kind: 'concept', x, y, vx: 0, vy: 0, degree: 0 });
        }
        continue;
      }
      // Metadata predicates are node properties, not graph edges
      if (isMetaPredicate(st.p.value)) continue;
      // rdfs:label sets the display name of the subject node, not an edge
      if (st.p.value === RDFS_LABEL && st.o.kind === 'literal') {
        const k = termKey(st.s);
        const existing = nodeMap.get(k);
        if (existing) {
          existing.label = st.o.value;
        } else if (!floored && st.s.kind === 'iri') {
          const c = nodePositionCache.get(k);
          const x = c?.x ?? (spawnCenter?.x ?? 0) + (Math.random() - 0.5) * 8;
          const y = c?.y ?? (spawnCenter?.y ?? 0) + (Math.random() - 0.5) * 8;
          nodeMap.set(k, { key: k, label: st.o.value, kind: 'concept', x, y, vx: 0, vy: 0, degree: 0 });
        }
        continue;
      }
      if (topologyIds && !topologyIds.has(st.id)) {
        // ...but a fact the DETAIL FLOOR removed is a different case: resurrecting its subject
        // here would undo exactly what the floor was asked to do. A dictated note whose every
        // edge is provenance would keep its node and the graph would look unfiltered.
        if (floored) continue;
        // Attribute-only entities still deserve a node; only the unique literal leaf disappears.
        const k = termKey(st.s);
        if (!nodeMap.has(k) && st.s.kind === 'iri') {
          const label = st.s.value.split('/').pop() ?? st.s.value;
          const c = nodePositionCache.get(k);
          const x = c?.x ?? (spawnCenter?.x ?? 0) + (Math.random() - 0.5) * 8;
          const y = c?.y ?? (spawnCenter?.y ?? 0) + (Math.random() - 0.5) * 8;
          nodeMap.set(k, { key: k, label, kind: 'concept', x, y, vx: 0, vy: 0, degree: 0 });
        }
        continue;
      }
      const qEnd = isQuestionEnd(st);
      for (const term of [st.s, st.o]) {
        const isQ = qEnd && term === st.o;
        const k = isQ ? questionEndKey(st.id) : termKey(term);
        if (!nodeMap.has(k)) {
          const isLiteral = isLit(term);
          // Guard against a missing value (e.g. a partial/placeholder fact from
          // F32) so one malformed statement can't crash the whole graph render.
          const val = term.value ?? '';
          const fullVal = isLiteral ? val : undefined;
          const label = isQ ? '?' : isIRI(term) ? val.split('/').pop() ?? val
            : isLiteral ? displayLiteralLabel(val)
            : `_:${val}`;
          const c = nodePositionCache.get(k);
          const x = c?.x ?? (spawnCenter?.x ?? 0) + (Math.random() - 0.5) * 8;
          const y = c?.y ?? (spawnCenter?.y ?? 0) + (Math.random() - 0.5) * 8;
          nodeMap.set(k, { key: k, label, kind: isIRI(term) ? 'concept' : 'literal', x, y, vx: 0, vy: 0, degree: 0, fullText: fullVal, questionEnd: isQ || undefined });
        }
      }
      const a = nodeMap.get(termKey(st.s))!;
      const b = nodeMap.get(qEnd ? questionEndKey(st.id) : termKey(st.o))!;
      a.degree++; b.degree++;
      const pred = st.p.value.split('/').pop() ?? st.p.value;
      const sd = standingOf(st);
      e.push({ id: st.id, a, b, predicate: pred, confidence: st.confidence,
        semanticDist: edgeDist(!isIRI(st.o), pred, st.confidence), standing: sd });
      for (const n of [a, b]) { const l = touching.get(n.key); if (l) l.push(st); else touching.set(n.key, [st]); }
    }
    for (const [k, sts] of touching) { const n = nodeMap.get(k); if (n) n.standing = n.questionEnd ? 'question' : nodeStanding(sts); }
    // ── Inject source document nodes + edges ──────────────────────────────────
    const entitySources = new Map<string, Set<string>>();
    for (const st of statements as Statement[]) {
      if (st.status === 'rejected' || st.status === 'superseded' || !st.sourceId) continue;
      for (const term of [st.s, st.o]) {
        if (term.kind !== 'iri') continue;
        const k = termKey(term);
        if (!nodeMap.has(k)) continue; // only visible entity nodes
        if (!entitySources.has(k)) entitySources.set(k, new Set());
        entitySources.get(k)!.add(st.sourceId);
      }
    }
    for (const src of (showSourceNodes ? sources : []) as any[]) {
      const srcKey = `src:${src.id}`;
      const c = nodePositionCache.get(srcKey);
      const x = c?.x ?? (spawnCenter?.x ?? 0) + (Math.random() - 0.5) * 12;
      const y = c?.y ?? (spawnCenter?.y ?? 0) + (Math.random() - 0.5) * 12;
      nodeMap.set(srcKey, { key: srcKey, label: src.title ?? src.id, kind: 'concept', x, y, vx: 0, vy: 0, degree: 0 });
    }
    // One edge per unique (entity, source) pair
    for (const [nk, srcIds] of entitySources) {
      const entityNode = nodeMap.get(nk);
      if (!entityNode) continue;
      for (const sid of srcIds) {
        const srcNode = nodeMap.get(`src:${sid}`);
        if (!srcNode) continue;
        srcNode.degree++;
        e.push({ a: entityNode, b: srcNode, predicate: '◆source', confidence: 1.0, semanticDist: 2.5, isSourceEdge: true });
      }
    }

    nodes = [...nodeMap.values()];
    edges = e;
    // New topology is a new layout problem. An edited value, or a fact that is not drawn, is not:
    // in the free layout the markers then stay exactly where they are.
    const drawn = shapeOf(nodes, edges);
    if (layout !== 'force' || drawn !== lastShape) reheat();
    lastShape = drawn;
    rebuildLayout();
  });
  let lastShape = '';
  const shapeOf = (ns: Node[], es: Edge[]) => ns.map((n) => n.key).join('\n') + '\n\n' + es.map((x) => `${x.a.key} ${x.b.key}`).join('\n');

  // Separate effect for layout/selection changes (nodes don't change, just anchors)
  $effect(() => {
    if (layout === 'focus') void selected; // the only layout arranged around the selection
    layout; timelineZoom; timelineCenter; timelineTimeSource; compare; // reactive deps
    reheat(); // anchors moved, so the nodes have somewhere new to go
    rebuildLayout();
  });

  // ── Layout ───────────────────────────────────────────────────────────────────
  const SOURCE_COLORS = ['#1a9b8e', '#3d7cf5', '#e8534b', '#9b6ee0', '#e8b84b', '#5db876'];
  const HUB_COLORS   = ['#ff6b35', '#3d7cf5', '#9b6ee0', '#e8534b', '#e8b84b', '#5db876'];
  const FOCUS_R = 5.5; // world units — matches 3D

  let activeAnchors  = new Map<string, { x: number; y: number }>();
  let anchorStrength = 0.25;
  let markerData: Marker[] = [];
  let nodeColorMap   = new Map<string, string>();
  let hubNodeKeys: string[] = [];

  /* ── COOLING SCHEDULE (F141) — the simulation must TERMINATE ────────────────
   *
   * Measured 2026-08-19 against a PRODUCTION build on an RTX 3090: a 110-line graph took 8.7s to
   * come to rest and a 451-line graph NEVER came to rest inside 45 seconds, still moving at a mean
   * pixel delta of 4.9. That is not slowness, it is the absence of a termination condition —
   * grepping this component for `alpha`, `cooling` or `alphaDecay` returned zero matches. The only
   * damping was a constant per-frame DAMP, so the forces re-injected energy at full strength
   * forever and an unresolvable configuration sat in a limit cycle. starter-guide's delta trace
   * showed exactly that: 2.33 -> 3.57 -> decay, oscillating rather than converging.
   *
   * So alpha decays toward zero and SCALES THE FORCES (not the damping, and not the position
   * integration). As alpha falls, no new energy enters, DAMP bleeds off what remains, and the
   * system reaches rest deterministically — the same mechanism d3-force uses.
   *
   * THE SECOND WIN IS CPU AT REST. Below SIM_ALPHA_MIN the whole physics block is skipped, so a
   * settled graph costs nothing instead of running an O(n^2) repulsion loop every frame forever.
   * That is what turns a graph that has finished into a graph that has stopped.
   */
  const SIM_ALPHA_DECAY = 0.0228;
  // d3's 0.001 tail takes ~300 ticks in total, but everything after 0.05 contributes only 5% of
  // the accumulated force while keeping the O(n²) loop alive for ~170 extra frames. The perceptual
  // floor retains 95% of the layout work and reaches a real idle state in ~2.2s at 60Hz.
  const SIM_ALPHA_MIN   = 0.05;
  let simAlpha = 1;
  let reportedSettled = false;
  let lastEmittedSettled: boolean | null = null;

  function emitSettled(settled: boolean) {
    if (lastEmittedSettled === settled) return;
    lastEmittedSettled = settled;
    onsettledchange(settled);
  }

  /**
   * Put energy back in — deliberately, and only on events that genuinely change the layout problem.
   *
   * Reheating on anything else defeats the point: a simulation re-heated every frame never cools,
   * which is the state this component was already in.
   */
  function reheat(to = 1) {
    simAlpha = Math.max(simAlpha, to);
    if (simAlpha >= SIM_ALPHA_MIN) {
      reportedSettled = false;
      // A renderer remount can inherit `true` from the parent's previous graph mode. Publish the
      // initial cooling state as well as later reheats so the external probe cannot stay stale.
      emitSettled(false);
    }
  }

  function rebuildLayout() {
    if (layout === 'focus') {
      activeAnchors  = buildFocusAnchors();
      anchorStrength = 0.72;
      markerData     = [];
      nodeColorMap   = new Map();
      hubNodeKeys    = [];
    } else if (layout === 'source') {
      const r = buildSourceAnchors();
      activeAnchors  = r.anchors; markerData = r.markers;
      scheduleStructuredFit2D(activeAnchors, 'source');
      anchorStrength = 0.80; nodeColorMap = r.nodeColors; hubNodeKeys = [];
    } else if (layout === 'type') {
      const r = buildTypeAnchors();
      activeAnchors  = r.anchors; markerData = r.markers;
      anchorStrength = 0.82; nodeColorMap = new Map(); hubNodeKeys = [];
    } else if (layout === 'hub') {
      const r = buildHubAnchors();
      activeAnchors  = r.anchors; markerData = r.markers;
      scheduleStructuredFit2D(activeAnchors, 'hub');
      anchorStrength = 0.78; nodeColorMap = r.nodeColors; hubNodeKeys = r.hubKeys;
    } else if (layout === 'timeline') {
      const r = buildTimelineAnchors2D();
      activeAnchors = r.anchors; markerData = r.markers;
      scheduleStructuredFit2D(activeAnchors, 'timeline', TIMELINE_SPREAD_X / 2);
      anchorStrength = 0.85; nodeColorMap = new Map(); hubNodeKeys = [];
    } else if (layout === 'order') {
      activeAnchors  = buildOrderAnchors();
      anchorStrength = 0.90;
      markerData     = [];
      nodeColorMap   = new Map();
      hubNodeKeys    = [];
    } else if (layout === 'map') {
      activeAnchors = buildMapAnchors2D(); markerData = [];
      // Coordinates are a STATED position, not a suggestion for a cooling force — same reasoning
      // as the hierarchy branch. Seeding each node at its anchor stops the simulation settling
      // halfway between the real place and wherever the previous layout left it.
      for (const node of nodes) {
        const anchor = activeAnchors.get(node.key);
        if (!anchor) continue;
        node.x = anchor.x;
        node.y = anchor.y;
        node.vx = 0;
        node.vy = 0;
      }
      scheduleStructuredFit2D(activeAnchors, 'map');
      anchorStrength = 0.90;
      nodeColorMap = new Map(); hubNodeKeys = [];
    } else if (layout === 'compare' && compare) {
      // F306.2: a venn diagram. Anchors are STATED positions (which side holds the claim), so
      // markers are seeded at them like the map and hierarchy layouts rather than left to cool toward them.
      activeAnchors = compareAnchorsFor(compare.model, nodes.map((n) => n.key));
      for (const node of nodes) {
        const anchor = activeAnchors.get(node.key);
        if (!anchor) continue;
        node.x = anchor.x; node.y = anchor.y; node.vx = 0; node.vy = 0;
      }
      scheduleStructuredFit2D(activeAnchors, 'compare');
      anchorStrength = 0.85;
      markerData = [
        { key: 'cmp-a', label: compare.titleA, color: compare.colors.a, x: -VENN.OFFSET - 3, y: -VENN.RADIUS - 1.2 },
        { key: 'cmp-b', label: compare.titleB, color: compare.colors.b, x: VENN.OFFSET + 3, y: -VENN.RADIUS - 1.2 },
      ];
      nodeColorMap = new Map();
      for (const [k, c] of compare.model.entityCategory) nodeColorMap.set(k, compare.colors[c]);
      hubNodeKeys = [];
    } else if (layout === 'hierarchy') {
      activeAnchors  = buildHierarchyAnchors(statements as Statement[], nodes, edges);
      // A tree is a stated structure, not a suggestion for a cooling force. Starting every node
      // at its authoritative anchor prevents the simulation from cooling halfway to the layout.
      for (const node of nodes) {
        const anchor = activeAnchors.get(node.key);
        if (!anchor) continue;
        node.x = anchor.x;
        node.y = anchor.y;
        node.vx = 0;
        node.vy = 0;
      }
      scheduleStructuredFit2D(activeAnchors, 'hierarchy');
      anchorStrength = 0.85;
      markerData     = [];
      nodeColorMap   = new Map();
      hubNodeKeys    = [];
    } else {
      activeAnchors  = new Map(); markerData = []; nodeColorMap = new Map(); hubNodeKeys = [];
      anchorStrength = 0.25;
    }
  }

  /**
   * MAP ANCHORS — real coordinates, and an honest lane for everything without them.
   *
   * The projection and the placement rules live in rdf/map-layout.ts so the 3D renderer consumes
   * the same implementation rather than a second copy (the pattern rdf/timeline-layout.ts set after
   * the two renderers drifted apart on undated nodes).
   *
   * NORTH IS UP, AND THAT HAS TO BE SAID IN CODE. The layout's y grows northward and a canvas counts
   * downward. Until 2026-12-31 this copied y straight across, so every map was drawn upside down.
   *
   * WHAT HAS NO PLACE IS NOT DRAWN. It used to wait in a band "below the map", but below a map is
   * south: once there is ground under it, a band of markers reads as things in Arkansas. They are
   * listed by name in the panel instead, and never given a position.
   */
  function buildMapAnchors2D(): Map<string, { x: number; y: number }> {
    const layoutResult = buildMapLayout(statements as Statement[], { spread: 20, allEntities: nodes.map((n) => n.key) });
    mapFrame = layoutResult.frame;
    mapAccuracy = statedAccuracy(statements as Statement[]);
    // Entities are keyed here as they are in the scene; a map entry for something not drawn is dropped.
    const anchors = new Map<string, { x: number; y: number }>();
    const spots = new Map<string, string[]>();
    mapInherited = new Set();
    for (const n of nodes) {
      const a = layoutResult.anchors.get(n.key) ?? layoutResult.anchors.get(iriFromNodeKey(n.key) ?? '');
      if (!a) continue;
      anchors.set(n.key, { x: a.x, y: -a.y });
      if (a.origin === 'inherited') mapInherited.add(n.key);
      const spot = `${a.x.toFixed(5)},${a.y.toFixed(5)}`;
      spots.set(spot, [...(spots.get(spot) ?? []), n.key]);
    }
    // Several things at one place: the one that states it stays put, the others stand in rings around it.
    mapNudge = new Map();
    for (const keys of spots.values()) {
      if (keys.length < 2) continue;
      keys.sort((a, b) => Number(mapInherited.has(a)) - Number(mapInherited.has(b)));
      for (let i = 1, ring = 1, at = 0; i < keys.length; i++) {
        const angle = (at / Math.min(ring * 6, keys.length - i + at)) * Math.PI * 2 - Math.PI / 2;
        mapNudge.set(keys[i], { x: Math.cos(angle) * 26 * ring, y: Math.sin(angle) * 26 * ring });
        if (++at >= ring * 6) { ring++; at = 0; }
      }
    }
    mapPlaced = anchors.size;
    mapMissing = nodes.filter((n) => !anchors.has(n.key) && !n.key.startsWith('src:') && n.kind === 'concept').map((n) => ({ key: n.key, label: n.label })).sort((a, b) => a.label.localeCompare(b.label));
    return anchors;
  }
  let mapFrame: MapFrame | null = null;
  let mapAccuracy = new Map<string, number>();
  let mapInherited = new Set<string>();
  /** Pixels, not map units: things at one place stay apart by the same amount at every zoom. */
  let mapNudge = new Map<string, { x: number; y: number }>();
  let mapPlaced = $state(0);
  let mapMissing = $state.raw<{ key: string; label: string }[]>([]);
  const MAP_PICTURE_KEY = 'reckons:map-picture';
  const keptPicture = typeof localStorage === 'undefined' ? null : localStorage.getItem(MAP_PICTURE_KEY);
  /** Lines only until the person asks for a picture: asking a map server for one tells it where they are looking. */
  let mapPicture = $state<MapPicture>(keptPicture === 'map' || keptPicture === 'satellite' ? keptPicture : 'lines');
  const mapTiles = new TileStore();
  let mapFailed = $state(false);
  let mapTilesReady = $state(0);
  /** A marker with no place is not on the map, so it is not drawn, named or clickable there. */
  const offMap = (key: string) => layout === 'map' && !activeAnchors.has(key);
  const mapScale = $derived.by(() => (layout === 'map' && mapPlaced && mapFrame && reportedCamScale ? scaleBar(pixelsPerMeter(mapFrame, reportedCamScale, mapMidLat(mapFrame))) : null));
  const mapMidLat = (f: MapFrame) => ((2 * Math.atan(Math.exp((f.yMid * Math.PI) / 180)) - Math.PI / 2) * 180) / Math.PI;
  /** Ground first, in screen pixels, before the camera transform is applied. */
  function drawGround(ctx2d: CanvasRenderingContext2D, width: number, height: number) {
    if (!mapFrame) return;
    const view = { width, height, camX, camY, camScale }, pictured = mapPicture !== 'lines';
    drawTiles(ctx2d, mapFrame, view, mapPicture, mapTiles);
    drawLines(ctx2d, mapFrame, view, pictured ? { line: 'rgba(20,30,40,0.28)', text: '#101820', halo: 'rgba(255,255,255,0.85)' } : { line: 'rgba(140,160,180,0.22)', text: '#9fb0c2', halo: 'rgba(10,16,24,0.8)' });
    mapFailed = mapTiles.failed > 0; mapTilesReady = mapTiles.ready;
    // How far off a rough position may be.
    for (const [key, meters] of mapAccuracy) {
      const at = activeAnchors.get(key) ?? activeAnchors.get(`i:${key}`);
      if (!at) continue;
      const r = meters * pixelsPerMeter(mapFrame, camScale, mapMidLat(mapFrame));
      if (r < 6) continue;
      ctx2d.beginPath(); ctx2d.arc(at.x * camScale + width / 2 + camX, at.y * camScale + height / 2 + camY, r, 0, Math.PI * 2);
      ctx2d.fillStyle = 'rgba(26,155,142,0.14)'; ctx2d.fill(); ctx2d.strokeStyle = 'rgba(26,155,142,0.8)'; ctx2d.lineWidth = 1.5; ctx2d.stroke();
    }
    // Exactly on its place, every frame: no force may move something off the spot it states.
    for (const n of nodes) {
      const a = activeAnchors.get(n.key); if (!a) continue;
      const by = mapNudge.get(n.key);
      n.x = a.x + (by ? by.x / camScale : 0); n.y = a.y + (by ? by.y / camScale : 0); n.vx = 0; n.vy = 0;
    }
  }
  function zoomMap(by: number) {
    const next = Math.max(MIN_CAMERA_SCALE, Math.min(maxCameraScale(), camScale * by));
    camX *= next / camScale; camY *= next / camScale; camScale = next; reportedCamScale = next; userMovedCamera = true;
  }
  function fitMap() { userMovedCamera = false; scheduleStructuredFit2D(activeAnchors, 'map'); }

  /** World width of the time axis. Zoom changes the dates across it, never its width. */
  const TIMELINE_SPREAD_X = 40;

  function buildTimelineAnchors2D(): { anchors: Map<string, { x: number; y: number }>; markers: Marker[] } {
    // One shared rule (rdf/timeline-layout.ts). In event mode an UNDATED node is deliberately
    // absent from this map: it goes to the undated lane below the axis rather than being
    // placed at its ingestion time, which is a date the graph does not actually have.
    const nodeTime = buildNodeTimes(statements as Statement[], timelineTimeSource === 'ingested' ? 'ingested' : 'event');
    const range = timelineRange(nodeTime);
    if (!range) return { anchors: new Map(), markers: [] };
    const { dataMin, dataRange } = range;
    const visibleRange = dataRange / timelineZoom;
    const center = timelineCenter ?? (dataMin + dataRange / 2);
    const viewMin = center - visibleRange / 2;
    const viewMax = center + visibleRange / 2;

    const SPREAD_X = TIMELINE_SPREAD_X;
    const SPREAD_Y = 12;
    const UNDATED_ROWS = 5;

    const anchors = new Map<string, { x: number; y: number }>();
    for (const n of nodes) {
      const t = nodeTime.get(n.key);
      if (t !== undefined) {
        const frac = (t - viewMin) / (viewMax - viewMin);
        const x = (frac - 0.5) * SPREAD_X;
        const hash = n.key.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
        const y = ((hash % 100) / 100 - 0.5) * SPREAD_Y;
        anchors.set(n.key, { x, y });
      } else {
        // UNDATED LANE. Two things matter here and the first attempt got the second wrong.
        // (1) Spread across the width rather than stacking on one point — starter-everyday
        //     puts 165 nodes here, and one coordinate just replaces the old wall with a
        //     smaller one. (2) CLEAR THE AXIS BAND. Dated nodes occupy y in ±SPREAD_Y/2, so a
        //     lane at 0.72×SPREAD_Y sat barely two units below them and visibly overlapped;
        //     it has to start below the whole band and use enough rows that 165 nodes are not
        //     shoulder to shoulder.
        const hash = n.key.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
        const x = ((hash % 997) / 997 - 0.5) * SPREAD_X;
        const row = (hash >> 3) % UNDATED_ROWS;
        anchors.set(n.key, { x, y: -SPREAD_Y * 1.15 - row * 1.5 });
      }
    }

    // Adaptive tick marks
    const markers: Marker[] = [];
    const MS_HOUR = 3600000; const MS_DAY = 86400000;
    const MS_WEEK = MS_DAY * 7; const MS_MONTH = MS_DAY * 30; const MS_YEAR = MS_DAY * 365;
    let tickInterval: number;
    let formatTick: (d: Date) => string;

    const fine = fineTickInterval(visibleRange);
    if (fine !== null) {
      tickInterval = fine;
      formatTick = (d) => fineTickLabel(d, fine);
    } else if (visibleRange <= MS_DAY * 2) {
      tickInterval = MS_HOUR * (visibleRange <= MS_HOUR * 12 ? 1 : 3);
      formatTick = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    } else if (visibleRange <= MS_WEEK * 2) {
      tickInterval = MS_DAY;
      formatTick = (d) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    } else if (visibleRange <= MS_MONTH * 3) {
      tickInterval = MS_WEEK;
      formatTick = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    } else if (visibleRange <= MS_YEAR * 2) {
      tickInterval = MS_MONTH;
      formatTick = (d) => d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
    } else {
      tickInterval = MS_YEAR;
      formatTick = (d) => d.getFullYear().toString();
    }

    const firstTick = Math.ceil(viewMin / tickInterval) * tickInterval;
    let idx = 0;
    for (let ts = firstTick; ts <= viewMax; ts += tickInterval) {
      const frac = (ts - viewMin) / (viewMax - viewMin);
      const x = (frac - 0.5) * SPREAD_X;
      markers.push({ key: `tl-${idx++}`, label: formatTick(new Date(ts)), color: '#7a8a9d', x, y: -SPREAD_Y * 0.5 - 1.5 });
    }

    // Name the lane. An unlabelled band of parked nodes is just a different mystery; saying
    // "no date (165)" reports the absence, which is the point of parking them.
    const undated = undatedCount(nodes.map((n) => n.key), nodeTime);
    if (undated > 0) {
      markers.push({
        key: 'undated-lane',
        label: `no date (${undated})`,
        color: '#6b7a8f',
        x: -SPREAD_X / 2,
        y: -SPREAD_Y * 1.15 + 1.2,
      });
    }

    return { anchors, markers };
  }

  function buildFocusAnchors(): Map<string, { x: number; y: number }> {
    if (!selected) return new Map();
    // Shared traversal (rdf/n-hop.ts). This used to walk the whole EDGE LIST for every
    // dequeued node — O(V*E) — because no adjacency map existed. Building one first makes
    // it O(V+E), which matters on the large graphs the focus layout is most useful on.
    const dist = hopDistances(adjacencyFromPairs(edges.map((e) => [e.a.key, e.b.key] as const)), selected);
    const anchors = new Map<string, { x: number; y: number }>([[selected, { x: 0, y: 0 }]]);
    const angleMap = new Map<string, number>();
    const maxD = dist.size > 0 ? Math.max(...dist.values()) : 0;

    const outGroups = new Map<string, string[]>(); const inGroups = new Map<string, string[]>();
    for (const e of edges) {
      if (e.a.key === selected && dist.get(e.b.key) === 1) {
        if (!outGroups.has(e.predicate)) outGroups.set(e.predicate, []);
        if (!outGroups.get(e.predicate)!.includes(e.b.key)) outGroups.get(e.predicate)!.push(e.b.key);
      }
      if (e.b.key === selected && dist.get(e.a.key) === 1) {
        if (!inGroups.has(e.predicate)) inGroups.set(e.predicate, []);
        if (!inGroups.get(e.predicate)!.includes(e.a.key)) inGroups.get(e.predicate)!.push(e.a.key);
      }
    }
    const outCount = [...outGroups.values()].reduce((s, a) => s + a.length, 0);
    const inCount  = [...inGroups.values()].reduce((s, a) => s + a.length, 0);
    const total    = outCount + inCount;
    if (total > 0) {
      const GAP = 0.30;
      let outArc: number, inArc: number, outStart: number, inStart: number;
      if (inCount === 0)  { outArc = 2*Math.PI; outStart = -Math.PI; inArc = 0; inStart = 0; }
      else if (outCount === 0) { inArc = 2*Math.PI; inStart = -Math.PI; outArc = 0; outStart = 0; }
      else {
        const fOut = Math.max(0.22, Math.min(0.78, outCount / total));
        outArc = fOut*(2*Math.PI)-GAP; inArc = (1-fOut)*(2*Math.PI)-GAP;
        outStart = Math.PI/2 - outArc/2; inStart = -Math.PI/2 - inArc/2;
      }
      const placeArc = (groups: Map<string, string[]>, tot: number, start: number, arc: number) => {
        let angle = start;
        for (const [, keys] of groups) {
          if (!keys.length) continue;
          const sector = arc * (keys.length / tot);
          const mid = angle + sector / 2;
          keys.forEach((k, i) => {
            const fa = keys.length === 1 ? mid : angle + (i + 0.5) * (sector / keys.length);
            anchors.set(k, { x: FOCUS_R*Math.cos(fa), y: FOCUS_R*Math.sin(fa) });
            angleMap.set(k, fa);
          });
          angle += sector;
        }
      };
      placeArc(outGroups, outCount, outStart, outArc);
      placeArc(inGroups,  inCount,  inStart,  inArc);
    }
    for (let hop = 2; hop <= maxD; hop++) {
      const hopNodes = [...dist.entries()].filter(([,d]) => d === hop).map(([k]) => k);
      const parentGroups = new Map<string, string[]>();
      for (const k of hopNodes) {
        let pk: string | null = null;
        for (const e of edges) {
          if (e.a.key === k && dist.get(e.b.key) === hop-1) { pk = e.b.key; break; }
          if (e.b.key === k && dist.get(e.a.key) === hop-1) { pk = e.a.key; break; }
        }
        const g = pk ?? '__none__';
        if (!parentGroups.has(g)) parentGroups.set(g, []);
        parentGroups.get(g)!.push(k);
      }
      const r = hop * FOCUS_R;
      for (const [pk, siblings] of parentGroups) {
        const base = pk === '__none__' ? 0 : (angleMap.get(pk) ?? 0);
        const fan  = Math.min(Math.PI*0.35, Math.PI*0.7/Math.max(siblings.length, 1));
        siblings.forEach((k, i) => {
          const fa = base + (siblings.length === 1 ? 0 : (i - (siblings.length-1)/2) * fan);
          anchors.set(k, { x: r*Math.cos(fa), y: r*Math.sin(fa) });
          angleMap.set(k, fa);
        });
      }
    }
    const unreachable = nodes.filter(n => !anchors.has(n.key));
    unreachable.forEach((n, i) => {
      const r2 = (maxD + 2.5) * FOCUS_R;
      const theta = (2*Math.PI*i) / Math.max(unreachable.length, 1);
      anchors.set(n.key, { x: r2*Math.cos(theta), y: r2*Math.sin(theta) });
    });
    return anchors;
  }

  function buildSourceAnchors() {
    // Clustering still works when the detail floor hides provenance nodes.
    // These anchors position entities; they do not add source nodes or links.
    const recordedIds = new Set((statements as Statement[]).filter((st) => st.status !== 'rejected' && st.status !== 'superseded').map((st) => st.sourceId));
    const srcNodes = (sources as Source[]).filter((source) => source.kind !== 'analysis' && recordedIds.has(source.id))
      .map((source) => ({ key: `src:${source.id}`, label: source.title }));
    if (!srcNodes.length) return { anchors: new Map<string, {x:number;y:number}>(), markers: [] as Marker[], nodeColors: new Map<string, string>() };

    // Arrange source nodes in a circle
    const R = srcNodes.length === 1 ? 0 : 16;
    const srcAnchor = new Map<string, { x: number; y: number }>();
    srcNodes.forEach((sn, i) => {
      const theta = (2 * Math.PI * i) / srcNodes.length - Math.PI / 2;
      srcAnchor.set(sn.key, { x: R * Math.cos(theta), y: R * Math.sin(theta) });
    });

    // Map sourceId → srcKey for lookup
    const sidToKey = new Map<string, string>();
    for (const sn of srcNodes) sidToKey.set(sn.key.slice(4), sn.key);

    // Map each entity node → its source IDs
    const nodeSrcs = new Map<string, Set<string>>();
    for (const st of statements as Statement[]) {
      if (st.status === 'rejected' || st.status === 'superseded' || !st.sourceId) continue;
      for (const term of [st.s, st.o]) {
        const k = termKey(term);
        if (k.startsWith('src:')) continue;
        if (!nodeSrcs.has(k)) nodeSrcs.set(k, new Set());
        nodeSrcs.get(k)!.add(st.sourceId);
      }
    }

    // Compute hub nodes for fallback
    const hubNodes = nodes
      .filter(n => !n.key.startsWith('src:'))
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 5);
    const hubKeySet = new Set(hubNodes.map(h => h.key));

    const anchors = new Map<string, { x: number; y: number }>();
    const nodeColors = new Map<string, string>();

    // Place source nodes at circle positions
    for (const sn of srcNodes) {
      const pos = srcAnchor.get(sn.key)!;
      anchors.set(sn.key, pos);
      const idx = srcNodes.indexOf(sn);
      nodeColors.set(sn.key, SOURCE_COLORS[idx % SOURCE_COLORS.length]);
    }

    // Place entity nodes near their source(s)
    for (const [nk, srcs] of nodeSrcs) {
      let ax = 0, ay = 0, cnt = 0, firstColor = '';
      for (const sid of srcs) {
        const srcKey = sidToKey.get(sid);
        if (srcKey) {
          const a = srcAnchor.get(srcKey);
          if (a) { ax += a.x; ay += a.y; cnt++; }
          if (!firstColor) {
            const idx = srcNodes.findIndex(sn => sn.key === srcKey);
            if (idx >= 0) firstColor = SOURCE_COLORS[idx % SOURCE_COLORS.length];
          }
        }
      }

      // Fallback 1: cluster near a connected hub
      if (cnt === 0) {
        for (const e of edges) {
          if (e.isSourceEdge) continue;
          const other = e.a.key === nk ? e.b.key : e.b.key === nk ? e.a.key : null;
          if (other && hubKeySet.has(other)) {
            const ha = anchors.get(other);
            if (ha) { ax = ha.x; ay = ha.y; cnt = 1; break; }
          }
        }
      }

      // Fallback 2: center (cluster naturally via force)
      if (cnt === 0) { ax = 0; ay = 0; cnt = 1; }
      else { ax /= cnt; ay /= cnt; }

      anchors.set(nk, { x: ax, y: ay });
      if (firstColor) nodeColors.set(nk, firstColor);
    }

    const markers: Marker[] = srcNodes.map((sn, i) => ({
      key: sn.key, label: sn.label,
      color: SOURCE_COLORS[i % SOURCE_COLORS.length],
      x: srcAnchor.get(sn.key)!.x, y: srcAnchor.get(sn.key)!.y
    }));
    return { anchors, markers, nodeColors };
  }

  function buildTypeAnchors() {
    const tm = typeMap();
    const nodeTypeIri = new Map<string, string>();
    for (const st of statements as Statement[]) {
      if (st.status === 'rejected' || st.status === 'superseded') continue;
      if (st.p.value === RDF_TYPE && st.s.kind === 'iri') nodeTypeIri.set(termKey(st.s), st.o.value);
    }
    const typeList = [...new Set(nodeTypeIri.values())];
    if (!typeList.length) return { anchors: new Map<string, {x:number;y:number}>(), markers: [] as Marker[] };
    const R = typeList.length === 1 ? 0 : 18;
    const typeAnchor = new Map<string, { x: number; y: number }>();
    typeList.forEach((iri, i) => {
      const theta = (2*Math.PI*i)/typeList.length - Math.PI/2;
      typeAnchor.set(iri, { x: R*Math.cos(theta), y: R*Math.sin(theta) });
    });
    const anchors = new Map<string, { x: number; y: number }>();
    for (const n of nodes) {
      const iri = nodeTypeIri.get(n.key);
      anchors.set(n.key, iri && typeAnchor.has(iri) ? { ...typeAnchor.get(iri)! } : { x: 0, y: 0 });
    }
    const markers: Marker[] = typeList.map(iri => {
      const def = tm.get(iri); const p = typeAnchor.get(iri)!;
      return { key: iri, label: def?.label ?? iri.split('/').pop() ?? iri, color: def?.color ?? '#e8b84b', x: p.x, y: p.y };
    });
    return { anchors, markers };
  }

  // ── Order layout: grid positions based on nodeOrder array ───────────────────
  function buildOrderAnchors(): Map<string, { x: number; y: number }> {
    const anchors = new Map<string, { x: number; y: number }>();
    if (!nodeOrder.length) return anchors;
    // Lay out nodes in a grid, reading left-to-right then down
    const cols = Math.max(1, Math.ceil(Math.sqrt(nodeOrder.length * 1.5)));
    const spacing = 8; // world units between nodes
    for (let i = 0; i < nodeOrder.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const totalCols = Math.min(cols, nodeOrder.length - row * cols);
      const x = (col - (totalCols - 1) / 2) * spacing;
      const y = (row - Math.floor(nodeOrder.length / cols) / 2) * spacing;
      anchors.set(nodeOrder[i], { x, y });
    }
    return anchors;
  }

  function buildHubAnchors() {
    const empty = { anchors: new Map<string, {x:number;y:number}>(), markers: [] as Marker[], nodeColors: new Map<string, string>(), hubKeys: [] as string[] };
    if (!nodes.length) return empty;
    const sorted = [...nodes].sort((a, b) => b.degree - a.degree);
    const N = Math.min(6, sorted.filter(n => n.degree > 1).length);
    if (!N) return empty;
    const hubNodes  = sorted.slice(0, N);
    const hubKeySet = new Set(hubNodes.map(n => n.key));
    const R = N === 1 ? 0 : 16;
    const hubPos = new Map<string, { x: number; y: number }>();
    hubNodes.forEach((n, i) => {
      const theta = (2*Math.PI*i)/N - Math.PI/2;
      hubPos.set(n.key, { x: R*Math.cos(theta), y: R*Math.sin(theta) });
    });
    const nodeHubIdx = new Map<string, number>();
    for (const node of nodes) {
      if (hubKeySet.has(node.key)) continue;
      let bestIdx = 0, bestCnt = -1;
      hubNodes.forEach((hub, i) => {
        const cnt = edges.filter(e => (e.a.key === node.key && e.b.key === hub.key) || (e.b.key === node.key && e.a.key === hub.key)).length;
        if (cnt > bestCnt) { bestCnt = cnt; bestIdx = i; }
      });
      nodeHubIdx.set(node.key, bestIdx);
    }
    const anchors = new Map<string, { x: number; y: number }>();
    for (const hub of hubNodes) anchors.set(hub.key, hubPos.get(hub.key)!);
    for (const node of nodes) {
      if (hubKeySet.has(node.key)) continue;
      anchors.set(node.key, { ...hubPos.get(hubNodes[nodeHubIdx.get(node.key) ?? 0].key)! });
    }
    const nodeColors = new Map<string, string>();
    hubNodes.forEach((hub, i) => nodeColors.set(hub.key, HUB_COLORS[i % HUB_COLORS.length]));
    for (const node of nodes) {
      if (hubKeySet.has(node.key)) continue;
      nodeColors.set(node.key, HUB_COLORS[(nodeHubIdx.get(node.key) ?? 0) % HUB_COLORS.length]);
    }
    const markers: Marker[] = hubNodes.map((n, i) => ({
      key: n.key, label: n.label, color: HUB_COLORS[i % HUB_COLORS.length],
      x: hubPos.get(n.key)!.x, y: hubPos.get(n.key)!.y
    }));
    return { anchors, markers, nodeColors, hubKeys: hubNodes.map(n => n.key) };
  }

  // ── Canvas + camera ──────────────────────────────────────────────────────────
  let canvasEl = $state<HTMLCanvasElement | null>(null);
  // Camera: center of canvas = world origin (0,0); scale = px per world unit
  const MIN_CAMERA_SCALE = 0.05;
  /** A map of a whole country still has to open up to one garden: 20 pixels to the meter at most. */
  const maxCameraScale = () => (layout === 'map' && mapFrame ? Math.max(400, 40 * 20 / pixelsPerMeter(mapFrame, 40, mapMidLat(mapFrame))) : 400);
  let camX = 0, camY = 0, camScale = 40;
  /* Once the user has panned or zoomed, the camera is theirs and the inset offset stops applying. */
  let userMovedCamera = false;
  /** Half the left/right (and top/bottom) imbalance: the shift that centres on the free space. */
  const insetOffset = $derived({
    x: (((viewportInsets?.left ?? 0) - (viewportInsets?.right ?? 0)) / 2),
    y: (((viewportInsets?.top ?? 0) - (viewportInsets?.bottom ?? 0)) / 2),
  });

  /*
   * The FORCE layout has no camera fit — the structured fit above runs only for hub, hierarchy,
   * map and source — so its resting camera stayed at (0,0), the canvas centre, forever. That is
   * the default view, and the one that looked clumped. Offsetting the resting camera aims it at
   * the free space instead. It stops the moment the user pans or zooms: after that the camera is
   * theirs, and moving it under them would be worse than any amount of crowding.
   */
  /*
   * EVERY LAYOUT THAT DOES NOT RUN A CAMERA FIT, not just 'force'.
   *
   * First version checked `layout !== 'force'` and fixed only the free layout — Matt, 2026-09-18:
   * "Free layout mode is doing better with spread out nodes, others like focus aren't fixed yet."
   * scheduleStructuredFit2D covers hub, hierarchy, map and source and applies the offset itself;
   * focus, type, timeline and order run NEITHER path, so their camera sat at the canvas centre and
   * the graph stayed behind the panels. Listing the fitted layouts and offsetting everything else
   * fails in the safe direction: a new layout gets the offset by default rather than silently
   * missing out, which is how this gap happened in the first place.
   */
  const STRUCTURED_FIT_LAYOUTS = new Set(['hub', 'hierarchy', 'map', 'source', 'compare', 'timeline']);

  /**
   * A NEW LAYOUT IS A NEW PICTURE, so the old framing does not carry over.
   *
   * userMovedCamera latches true on the first pan or zoom and was reset NOWHERE — not on a
   * layout change, not ever. That is right while you are looking at one arrangement (moving
   * the camera under someone is worse than any amount of crowding) and wrong the moment the
   * arrangement is replaced: switching to timeline after having dragged the free layout left
   * the camera parked wherever that drag ended, aimed at nothing, with the offset that would
   * have centred it permanently switched off. It reads as a view stuck where you left it.
   *
   * Reset on layout change only. A pan within one layout still belongs to the user.
   */
  // Not initialised from `layout` here: reading a prop at module scope captures only its first
  // value (svelte state_referenced_locally). Seeded on the effect's first run instead.
  let framedLayout: typeof layout | undefined;
  $effect(() => {
    if (framedLayout !== undefined && layout !== framedLayout) userMovedCamera = false;
    framedLayout = layout;
    if (userMovedCamera || STRUCTURED_FIT_LAYOUTS.has(layout)) return;
    camX = insetOffset.x;
    camY = insetOffset.y;
  });
  let reportedCamScale = $state(40);
  let prevW = 0, prevH = 0;
  // Cached viewport rect — updated once per tick to avoid repeated layout queries
  let _rect = { left: 0, top: 0, width: 0, height: 0 };

  /** Frame structured anchors as a whole instead of cropping their outer clusters below overlays. */
  // Numbers, not the object: the page re-measures twice a second and hands over a new object each time.
  const coveredWidth = $derived((viewportInsets?.left ?? 0) + (viewportInsets?.right ?? 0));
  const insetX = $derived(insetOffset.x);
  // Panels are measured after the first layout, and open and close later. Frame again when they do.
  $effect(() => {
    void coveredWidth; void insetX;
    untrack(() => {
      if (userMovedCamera) return;
      if (layout === 'timeline') scheduleStructuredFit2D(activeAnchors, 'timeline', TIMELINE_SPREAD_X / 2);
      else if (layout === 'source') scheduleStructuredFit2D(activeAnchors, 'source');
    });
  });

  /*
   * `halfWidth` frames a fixed span instead of the anchors. The timeline needs it: at the resting
   * scale its axis is 1600px wide, so on a 1440px screen the earliest and latest things sat outside
   * the canvas, and with two things that was all of them (F332). Its anchors cannot be the frame,
   * because zooming in on a date pushes the others far outside the axis on purpose. Dragging the
   * time slider re-runs the layout, so a camera the person has moved is left alone.
   */
  function scheduleStructuredFit2D(anchors: Map<string, { x: number; y: number }>, expectedLayout: 'hub' | 'hierarchy' | 'map' | 'source' | 'compare' | 'timeline', halfWidth?: number) {
    requestAnimationFrame(() => {
      if (layout !== expectedLayout || activeAnchors !== anchors || anchors.size === 0) return;
      if (halfWidth !== undefined && userMovedCamera) return;
      const width = canvasEl?.clientWidth ?? _rect.width;
      // On a phone the map's own buttons lie across the bottom; keep every place above them.
      const under = expectedLayout === 'map' && width <= 640 ? 220 : 0;
      const height = (canvasEl?.clientHeight ?? _rect.height) - under;
      if (width <= 0 || height <= 0) return;
      const points = [...anchors.values()];
      const minX = halfWidth !== undefined ? -halfWidth : Math.min(...points.map((point) => point.x));
      const maxX = halfWidth !== undefined ? halfWidth : Math.max(...points.map((point) => point.x));
      const minY = Math.min(...points.map((point) => point.y));
      const maxY = Math.max(...points.map((point) => point.y));
      // Nodes render at a screen-space radius (nodeRadius * 4), so reserve that radius separately
      // from the responsive outer gutter. A fixed 72px gutter plus the old 4x minimum zoom cropped
      // large hierarchies on a short phone pane and then prevented the user from zooming them out.
      const nodeMargin = Math.max(20, ...nodes.map((node) => nodeRadius(node) * 4));
      // On roomy canvases reserve the floating search/nav bands as well as the bare viewport edge.
      // Compact panes still cap this at 12%, so a short mobile hierarchy does not lose its canvas.
      const outerGutter = Math.min(88, width * 0.12, height * 0.12);
      const inset = nodeMargin + outerGutter;
      // Source anchors are cluster centers; leave room for the entities around each center.
      const clusterPadding = expectedLayout === 'source' ? 8 : 0;
      const covered = halfWidth !== undefined || expectedLayout === 'source' ? coveredWidth : 0;
      const fitX = Math.max(1, width - covered - inset * 2) / Math.max(maxX - minX + clusterPadding, 1);
      const fitY = Math.max(1, height - inset * 2) / Math.max(maxY - minY + clusterPadding, 1);
      camScale = Math.max(MIN_CAMERA_SCALE, Math.min(40, fitX, fitY));
      reportedCamScale = camScale;
      camX = -((minX + maxX) / 2) * camScale + insetOffset.x;
      camY = -((minY + maxY) / 2) * camScale + insetOffset.y - under / 2;
    });
  }

  // ── Ghost graph + camera fly (leap transition) ──────────────────────────────
  const GHOST_OFFSET = 35;  // world units from anchor to ghost cluster center
  const GHOST_SPREAD = 8;   // radius of ghost node layout

  type FlyAnim = {
    startTime: number; duration: number;
    sx: number; sy: number; ss: number; // start cam
    tx: number; ty: number; ts: number; // target cam
  };
  let flyAnim: FlyAnim | null = null;
  let flyProgress = 0; // 0–1, exposed for ghost alpha ramp

  // Ghost fade-in: ramps 0→1 over time when ghost becomes visible
  let ghostFade = 0;       // current fade progress (0–1)
  let ghostFadeTarget = 0; // 1 when ghost should be visible, 0 when hidden
  const GHOST_FADE_SPEED = 0.6; // per second — takes ~1.7s to fully appear

  function cubicInOut(t: number): number {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  // React to ghost graph appearing/disappearing
  $effect(() => {
    ghostFadeTarget = (ghostGraph && ghostAnchorKey) ? 1 : 0;
    if (ghostFadeTarget === 0) ghostFade = 0; // reset immediately on hide
  });

  /** World-space center the camera last flew to — used to seed new node positions after data swap. */
  let flyCenterWorld: { x: number; y: number } | null = null;

  $effect(() => {
    if (!flyToGhost || !ghostGraph || !ghostAnchorKey) return;
    const anchor = nodes.find(n => n.key === ghostAnchorKey);
    if (!anchor) return;
    const gx = anchor.x + GHOST_OFFSET;
    const gy = anchor.y;
    flyCenterWorld = { x: gx, y: gy };
    const targetScale = camScale * 1.2;
    flyAnim = {
      startTime: performance.now(),
      duration: 1800, // longer, smoother slide
      sx: camX, sy: camY, ss: camScale,
      tx: -gx * targetScale, ty: -gy * targetScale, ts: targetScale,
    };
  });

  // Fly the camera to a node when focusKey changes (e.g. selecting a review item)
  $effect(() => {
    if (!focusKey) return;
    const n = nodes.find((nd) => nd.key === focusKey);
    if (!n) return;
    const ts = Math.max(camScale, 55); // gentle zoom-in, never zoom out
    flyAnim = {
      startTime: performance.now(),
      duration: 700,
      sx: camX, sy: camY, ss: camScale,
      tx: -n.x * ts, ty: -n.y * ts, ts
    };
  });

  function worldToScreen(wx: number, wy: number): { x: number; y: number } {
    // Returns viewport (fixed-position) coordinates using cached rect
    return {
      x: wx * camScale + _rect.width  / 2 + camX + _rect.left,
      y: wy * camScale + _rect.height / 2 + camY + _rect.top
    };
  }

  function nodeRadius(n: Node): number {
    return 5 + Math.min(4, Math.sqrt(n.degree));
  }

  /**
   * Preserve the familiar 20–36px node size at normal zoom, but let nodes shrink with the world
   * below 4x. Keeping a fixed screen radius while fitting a 100-level tree turned its overview into
   * one opaque pile even though every anchor was technically in frame.
   */
  /** House colour tokens (docs/STYLE_GUIDE.md) for the canvas, read once and cached; the canvas cannot use var(). */
  const cssVarCache = new Map<string, string>();
  function houseColor(name: string, fallback: string): string {
    let v = cssVarCache.get(name);
    if (v === undefined) {
      try { v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); } catch { v = ''; }
      v = v || fallback;
      cssVarCache.set(name, v);
    }
    return v;
  }
  const STANDING_FALLBACK = { '--data': '#6b4399', '--ink-2': '#b8c5d4' } as const;
  /** The standing a marker is DRAWN with: only a question's own end is hollow-question; a subject keeps its other standing. */
  function drawnNodeStanding(n: Node): Standing {
    if (n.questionEnd) return 'question';
    return n.standing === 'question' || !n.standing ? 'held' : n.standing;
  }

  function nodeWorldRadius(n: Node): number {
    return nodeRadius(n) * Math.min(4, camScale) / camScale;
  }

  /** Draw a 2D shape on ctx2d centered at (cx,cy) with half-size r. Path is open — caller fills/strokes. */
  function applyShape(ctx2d: CanvasRenderingContext2D, cx: number, cy: number, r: number, geom: GeometryName) {
    ctx2d.beginPath();
    switch (geom) {
      case 'sphere':
      case 'dodecahedron':
        // Circle
        ctx2d.arc(cx, cy, r, 0, Math.PI * 2);
        break;
      case 'box':
        // Square
        ctx2d.rect(cx - r, cy - r, r * 2, r * 2);
        break;
      case 'box-flat':
        // Wide flat rect (document)
        ctx2d.rect(cx - r * 1.5, cy - r * 0.55, r * 3, r * 1.1);
        break;
      case 'capsule':
      case 'cylinder': {
        // Tall rounded pill
        const pw = r * 0.72, ph = r * 1.35, rad = pw * 0.55;
        ctx2d.roundRect(cx - pw, cy - ph, pw * 2, ph * 2, rad);
        break;
      }
      case 'cone':
      case 'tetrahedron': {
        // Upward-pointing triangle
        const h3 = r * 1.15;
        ctx2d.moveTo(cx,          cy - h3);
        ctx2d.lineTo(cx + r,      cy + h3 * 0.55);
        ctx2d.lineTo(cx - r,      cy + h3 * 0.55);
        ctx2d.closePath();
        break;
      }
      case 'tetrahedron-inv': {
        // Inverted triangle (pyramid pointing down) — knowledge base
        const h4 = r * 1.15;
        ctx2d.moveTo(cx,          cy + h4);
        ctx2d.lineTo(cx + r,      cy - h4 * 0.55);
        ctx2d.lineTo(cx - r,      cy - h4 * 0.55);
        ctx2d.closePath();
        break;
      }
      case 'octahedron': {
        // Diamond
        ctx2d.moveTo(cx,      cy - r * 1.2);
        ctx2d.lineTo(cx + r,  cy);
        ctx2d.lineTo(cx,      cy + r * 1.2);
        ctx2d.lineTo(cx - r,  cy);
        ctx2d.closePath();
        break;
      }
      case 'icosahedron': {
        // Hexagon
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 3) * i - Math.PI / 6;
          i === 0 ? ctx2d.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a))
                  : ctx2d.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
        }
        ctx2d.closePath();
        break;
      }
      case 'torus': {
        // Ring — two arcs (outer fill minus inner)
        ctx2d.arc(cx, cy, r,        0, Math.PI * 2);
        ctx2d.moveTo(cx + r * 0.52, cy);
        ctx2d.arc(cx, cy, r * 0.52, 0, Math.PI * 2, true); // inner hole (counterclockwise)
        break;
      }
      case 'torus-knot': {
        // 6-point star
        const outer = r, inner = r * 0.45;
        for (let i = 0; i < 12; i++) {
          const a = (Math.PI / 6) * i - Math.PI / 2;
          const rr = i % 2 === 0 ? outer : inner;
          i === 0 ? ctx2d.moveTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a))
                  : ctx2d.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a));
        }
        ctx2d.closePath();
        break;
      }
      default:
        ctx2d.arc(cx, cy, r, 0, Math.PI * 2);
    }
  }

  function draw(ctx2d: CanvasRenderingContext2D, w: number, h: number) {
    ctx2d.clearRect(0, 0, w, h);
    if (layout === 'map') drawGround(ctx2d, w, h);
    ctx2d.save();
    ctx2d.translate(w / 2 + camX, h / 2 + camY);
    ctx2d.scale(camScale, camScale);

    const isHistory = isHistoryMode;
    // History washes the WHOLE canvas — you are looking at the past, and all of it is past.
    // A filter does not: it is a lens over the present, so the matched nodes stay at full
    // strength and only the unmatched go quiet (per-node, below). Folding dimMode in here
    // dimmed the matches too, which is why filtering used to grey out the entire graph
    // instead of picking something out of it.
    const baseAlpha = isHistory ? 0.45 : 1.0;

    // Draw layout markers
    if (layout === 'compare' && compare) {
      // The two circles of the venn diagram: translucent fill, a firmer rim, in each side's colour.
      // The lens where they overlap picks up both fills, so "in both" reads as a place, not a label.
      for (const [cx, col] of [[-VENN.OFFSET, compare.colors.a], [VENN.OFFSET, compare.colors.b]] as const) {
        ctx2d.beginPath(); ctx2d.arc(cx, 0, VENN.RADIUS, 0, Math.PI * 2);
        ctx2d.fillStyle = col; ctx2d.globalAlpha = 0.07 * baseAlpha; ctx2d.fill();
        ctx2d.strokeStyle = col; ctx2d.lineWidth = 0.06 / camScale * 40;
        ctx2d.globalAlpha = 0.5 * baseAlpha; ctx2d.stroke();
      }
    } else if (layout === 'timeline' && markerData.length > 0) {
      // Timeline: axis line + tick marks
      const axisY = markerData[0]?.y ?? -7.5;
      ctx2d.beginPath();
      ctx2d.moveTo(-21, axisY); ctx2d.lineTo(21, axisY);
      ctx2d.strokeStyle = '#7a8a9d'; ctx2d.lineWidth = 0.03;
      ctx2d.globalAlpha = 0.4 * baseAlpha; ctx2d.stroke();
      for (const m of markerData) {
        ctx2d.beginPath();
        ctx2d.moveTo(m.x, m.y - 0.5); ctx2d.lineTo(m.x, m.y + 0.5);
        ctx2d.strokeStyle = m.color; ctx2d.lineWidth = 0.04;
        ctx2d.globalAlpha = 0.5 * baseAlpha; ctx2d.stroke();
      }
    } else {
      // Standard cluster markers (rings)
      for (const m of markerData) {
        ctx2d.beginPath(); ctx2d.arc(m.x, m.y, 0.35, 0, Math.PI * 2);
        ctx2d.fillStyle = m.color; ctx2d.globalAlpha = 0.55 * baseAlpha; ctx2d.fill();
        ctx2d.beginPath(); ctx2d.arc(m.x, m.y, 2.0, 0, Math.PI * 2);
        ctx2d.strokeStyle = m.color; ctx2d.lineWidth = 0.055 / camScale * 40;
        ctx2d.globalAlpha = 0.10 * baseAlpha; ctx2d.stroke();
      }
    }

    // Edges (none in interactive mode, F285.1)
    for (const e of edges) {
      if (interactiveKeys) break;
      if (offMap(e.a.key) || offMap(e.b.key)) continue;
      const isSel = selected && (e.a.key === selected || e.b.key === selected);
      const isHov = hoveredKey && (e.a.key === hoveredKey || e.b.key === hoveredKey);
      // Specific-triple highlight (e.g. a review card's exact statement) — brighter than plain selection
      const isEdgeHL = highlightedEdges.some((he: { s: string; o: string; p?: string }) =>
        ((e.a.key === he.s && e.b.key === he.o) || (e.a.key === he.o && e.b.key === he.s)) &&
        (!he.p || e.predicate === he.p)
      );
      ctx2d.beginPath(); ctx2d.moveTo(e.a.x, e.a.y); ctx2d.lineTo(e.b.x, e.b.y);
      if (isEdgeHL) {
        ctx2d.strokeStyle = '#ffd23f';
        ctx2d.lineWidth = 0.10 / camScale * 40;
      } else if (layout === 'compare' && compare && e.id && compare.model.statementCategory.has(e.id)) {
        ctx2d.strokeStyle = compare.colors[compare.model.statementCategory.get(e.id)!];
        ctx2d.lineWidth = (isSel ? 0.09 : 0.06) / camScale * 40;
      } else if (e.isSourceEdge) {
        ctx2d.strokeStyle = isSel ? 'rgba(96,165,250,0.45)' : isHov ? 'rgba(96,165,250,0.30)' : 'rgba(96,165,250,0.08)';
        ctx2d.lineWidth = (isSel ? 0.04 : 0.02) / camScale * 40;
      } else {
        ctx2d.strokeStyle = isSel ? 'rgba(255,107,53,0.65)' : isHov ? 'rgba(255,107,53,0.40)' : 'rgba(255,107,53,0.20)';
        ctx2d.lineWidth = (isSel ? 0.06 : 0.035) / camScale * 40;
      }
      // A ghosted node keeps its PLACE in the simulation but must not keep its VOICE. An edge
      // is only as loud as its quieter endpoint: unless both ends survive the filter, the edge
      // is scenery — it shows you the graph's shape is still there without competing with the
      // thing you asked to see. Selection and hover always cut through.
      // Compare layout: statements from neither side stay in the picture, quietly.
      const cmpQuiet = layout === 'compare' && !!compare && !e.isSourceEdge && !(e.id && compare.model.statementCategory.has(e.id));
      const edgeLive =
        !cmpQuiet && (!dimMode ||
        (highlightSet.has(e.a.key) && highlightSet.has(e.b.key)) ||
        isSel || isHov);
      // F223.10: a proposed edge is dashed in the house secondary colour; a question's edge is dashed
      // at half strength. Dimming multiplies on top, so a question never looks like a dimmed fact.
      const eSt = e.standing && !e.isSourceEdge && !isEdgeHL ? standingStyle(e.standing) : null;
      let strength = 1;
      if (eSt && (eSt.dashed || eSt.colorVar)) {
        if (eSt.colorVar) ctx2d.strokeStyle = houseColor(eSt.colorVar, STANDING_FALLBACK[eSt.colorVar]);
        if (eSt.dashed) ctx2d.setLineDash([0.45, 0.3]);
        ctx2d.lineWidth = Math.max(ctx2d.lineWidth, 0.05 / camScale * 40);
        strength = eSt.strength;
      }
      ctx2d.globalAlpha = (isEdgeHL ? 1 : edgeLive ? baseAlpha : GHOST_ALPHA * baseAlpha) * (eSt && eSt.colorVar ? Math.max(strength, 0.85) : strength);
      ctx2d.stroke();
      ctx2d.setLineDash([]);
    }

    // Compare on the canvas (F264.2): the incoming note over the person's own marks, in the ghost amber.
    if (compareOverlay) {
      const AMBER = '#f59e0b';
      const lw = (v: number) => v / camScale * 40;
      // A held statement that something repeats or reinforces is drawn thicker (one step per repeat).
      for (const w of compareOverlay.weighted) {
        for (const e of edges) {
          if (!(((e.a.key === w.s && e.b.key === w.o) || (e.a.key === w.o && e.b.key === w.s)) && e.predicate === w.p)) continue;
          ctx2d.beginPath(); ctx2d.moveTo(e.a.x, e.a.y); ctx2d.lineTo(e.b.x, e.b.y);
          ctx2d.strokeStyle = AMBER; ctx2d.lineWidth = lw(0.035 + 0.05 * w.weight);
          ctx2d.globalAlpha = 0.55 * baseAlpha; ctx2d.stroke();
        }
      }
      // Ghosts fan out from the mark they attach to; unattached ones wait in a row at the top-left of it all.
      const perAnchor = new Map<string, number>();
      let loose = 0;
      for (const g of compareOverlay.ghosts) {
        const anchor = g.attachKey ? nodes.find((n) => n.key === g.attachKey) : null;
        const idx = g.attachKey ? (perAnchor.get(g.attachKey) ?? 0) : loose++;
        if (g.attachKey) perAnchor.set(g.attachKey, idx + 1);
        const theta = -Math.PI / 4 + idx * 0.9;
        const gx = anchor ? anchor.x + 2.6 * Math.cos(theta) : -8 + idx * 2;
        const gy = anchor ? anchor.y + 2.6 * Math.sin(theta) : -8;
        const r = 0.45;
        const col = g.contradiction ? houseColor('--danger', '#e5484d') : AMBER;
        if (anchor) {
          ctx2d.beginPath(); ctx2d.moveTo(anchor.x, anchor.y); ctx2d.lineTo(gx, gy);
          ctx2d.setLineDash([0.45, 0.3]); ctx2d.strokeStyle = col; ctx2d.lineWidth = lw(0.04);
          ctx2d.globalAlpha = 0.7 * baseAlpha; ctx2d.stroke(); ctx2d.setLineDash([]);
        }
        ctx2d.beginPath(); ctx2d.arc(gx, gy, r, 0, Math.PI * 2);
        ctx2d.fillStyle = AMBER; ctx2d.globalAlpha = GHOST_ALPHA * baseAlpha; ctx2d.fill();
        ctx2d.strokeStyle = col; ctx2d.lineWidth = lw(0.05); ctx2d.globalAlpha = 0.85 * baseAlpha; ctx2d.stroke();
        ctx2d.fillStyle = col; ctx2d.globalAlpha = 0.9 * baseAlpha;
        ctx2d.font = `${r * 1.6}px sans-serif`; ctx2d.textAlign = 'center'; ctx2d.textBaseline = 'top';
        ctx2d.fillText(g.label, gx, gy + r * 1.3);
      }
      ctx2d.globalAlpha = baseAlpha;
    }

    // Ghost graph preview — target KB rendered in the distance, fades in smoothly
    if (ghostGraph && ghostAnchorKey && ghostFade > 0.01) {
      const anchor = nodes.find(n => n.key === ghostAnchorKey);
      if (anchor) {
        const gNodes = ghostGraph.nodes;
        const gEdges = ghostGraph.edges;
        const ghostR = 0.35 / camScale * 40 * 0.1;

        // ghostFade (0→1) controls overall visibility; ramps slowly on appear, fast during fly
        const GA = ghostFade * 0.7; // max alpha 0.7 at full fade

        // Ghost cluster center — offset far from the anchor
        const gcx = anchor.x + GHOST_OFFSET;
        const gcy = anchor.y;

        // Long connecting edge from anchor to ghost cluster
        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.moveTo(anchor.x, anchor.y);
        ctx2d.lineTo(gcx, gcy);
        ctx2d.strokeStyle = '#f59e0b';
        ctx2d.lineWidth = 0.05 / camScale * 40;
        ctx2d.setLineDash([0.6, 0.4]);
        ctx2d.globalAlpha = GA * 0.5;
        ctx2d.stroke();
        ctx2d.restore();

        // Position ghost nodes in a radial layout around the ghost center
        const ghostPositions = new Map<string, { x: number; y: number }>();
        const hubs = gNodes.filter((gn: GhostNode) => gn.isHub);
        const others = gNodes.filter((gn: GhostNode) => !gn.isHub);

        for (let gi = 0; gi < hubs.length; gi++) {
          const theta = (2 * Math.PI * gi) / Math.max(hubs.length, 1) - Math.PI / 2;
          const r2 = GHOST_SPREAD * 0.5;
          ghostPositions.set(hubs[gi].iri, { x: gcx + r2 * Math.cos(theta), y: gcy + r2 * Math.sin(theta) });
        }

        for (let gi = 0; gi < others.length; gi++) {
          const theta = (2 * Math.PI * gi) / Math.max(others.length, 1) - Math.PI / 2;
          ghostPositions.set(others[gi].iri, { x: gcx + GHOST_SPREAD * Math.cos(theta), y: gcy + GHOST_SPREAD * Math.sin(theta) });
        }

        // Ghost edges
        ctx2d.globalAlpha = GA * 0.4;
        ctx2d.strokeStyle = '#f59e0b';
        ctx2d.lineWidth = 0.02 / camScale * 40;
        for (const ge of gEdges) {
          const sp = ghostPositions.get(ge.source);
          const tp = ghostPositions.get(ge.target);
          if (!sp || !tp) continue;
          ctx2d.beginPath();
          ctx2d.moveTo(sp.x, sp.y);
          ctx2d.lineTo(tp.x, tp.y);
          ctx2d.stroke();
        }

        // Ghost nodes — hubs larger + brighter
        for (const g of gNodes) {
          const pos = ghostPositions.get(g.iri);
          if (!pos) continue;
          ctx2d.globalAlpha = g.isHub ? GA * 1.3 : GA * 0.8;
          ctx2d.beginPath();
          ctx2d.arc(pos.x, pos.y, g.isHub ? ghostR * 1.8 : ghostR, 0, Math.PI * 2);
          ctx2d.fillStyle = '#f59e0b';
          ctx2d.fill();
        }

        // Ghost labels (hubs only — appear after ghost is ~40% faded in)
        if (ghostFade > 0.4) {
          const labelAlpha = (ghostFade - 0.4) / 0.6; // 0→1 from 40%→100% fade
          ctx2d.globalAlpha = labelAlpha * 0.6;
          ctx2d.fillStyle = '#f59e0b';
          ctx2d.font = `${ghostR * 2}px sans-serif`;
          ctx2d.textAlign = 'center';
          ctx2d.textBaseline = 'top';
          for (const g of hubs) {
            const pos = ghostPositions.get(g.iri);
            if (!pos) continue;
            const label = g.label.length > 20 ? g.label.slice(0, 18) + '...' : g.label;
            ctx2d.fillText(label, pos.x, pos.y + ghostR * 2.5);
          }
        }

        // Entity count badge at ghost center (appears after ~30% fade)
        if (ghostFade > 0.3) {
          const badgeAlpha = (ghostFade - 0.3) / 0.7;
          ctx2d.globalAlpha = badgeAlpha * 0.5;
          ctx2d.fillStyle = '#f59e0b';
          ctx2d.font = `bold ${ghostR * 2.5}px sans-serif`;
          ctx2d.textAlign = 'center';
          ctx2d.textBaseline = 'bottom';
          ctx2d.fillText(`${ghostGraph.totalEntities} entities`, gcx, gcy + GHOST_SPREAD + ghostR * 4);
        }

        ctx2d.globalAlpha = baseAlpha;
      }
    }

    // Nodes
    const tm = nodeTypeMap;
    for (const n of nodes) {
      if ((interactiveKeys && !interactiveKeys.has(n.key)) || offMap(n.key)) continue; // F285.1
      const outsideCompare = layout === 'compare' && !!compare && !n.key.startsWith('src:') && !compare.model.entityCategory.has(n.key);
      // F306.2: ghosts drawn at full size stacked into a bright mass under the diagram on real data
      // (about a hundred of them, 2026-12-02); smaller, they read as the scenery they are.
      const r        = nodeWorldRadius(n) * (outsideCompare ? 0.45 : layout === 'map' ? 0.5 : 1); // on a map, small enough to see the spot under it
      const isSel    = n.key === selected;
      const isHov    = n.key === hoveredKey;
      const isHL     = highlightSet.has(n.key);
      const isDimmed = (dimMode && !isHL && !isSel) || outsideCompare;
      const typeDef  = tm.get(n.key);
      const overrideColor = nodeColorMap.get(n.key);
      const baseColor = overrideColor ?? typeDef?.color ?? (n.kind === 'literal' ? '#3d7cf5' : '#1a9b8e');
      const geom: GeometryName = typeDef?.geometry ?? (n.kind === 'literal' ? 'sphere' : 'octahedron');
      const drawR = isHov ? r * 1.25 : r;

      // Pod mode: arrivals drift gently and render translucent until accepted.
      const isArrival = podMode && arrivalKeys.has(n.key);
      let podBob = 0;
      if (isArrival) {
        let h = 0;
        for (let i = 0; i < n.key.length; i++) h = (h * 31 + n.key.charCodeAt(i)) | 0;
        podBob = Math.sin(performance.now() / 900 + (h % 628) / 100) * r * 0.35;
      }
      const podAlphaScale = isArrival ? 0.5 : 1;

      ctx2d.save();
      if (isArrival) ctx2d.translate(0, podBob);

      ctx2d.globalAlpha = (isDimmed ? GHOST_ALPHA * baseAlpha : baseAlpha) * podAlphaScale;

      // Pod arrival ring — soft sky-blue dashed halo (a current carried it in)
      if (isArrival) {
        ctx2d.beginPath(); ctx2d.arc(n.x, n.y, r * 1.7, 0, Math.PI * 2);
        ctx2d.strokeStyle = '#38bdf8'; ctx2d.lineWidth = r * 0.14;
        ctx2d.setLineDash([r * 0.5, r * 0.3]);
        ctx2d.globalAlpha = 0.55 * baseAlpha;
        ctx2d.stroke();
        ctx2d.setLineDash([]);
        ctx2d.globalAlpha = (isDimmed ? GHOST_ALPHA * baseAlpha : baseAlpha) * podAlphaScale;
      }

      // Leap ring (amber dashed ring for KB Leap nodes)
      if (leapKeys.has(n.key)) {
        ctx2d.save();
        ctx2d.beginPath(); ctx2d.arc(n.x, n.y, r * 1.6, 0, Math.PI * 2);
        ctx2d.strokeStyle = '#f59e0b'; ctx2d.lineWidth = r * 0.18;
        ctx2d.setLineDash([r * 0.4, r * 0.25]);
        ctx2d.globalAlpha = 0.7 * baseAlpha; ctx2d.stroke();
        ctx2d.restore();
      }

      // Selection ring
      if (isSel) {
        ctx2d.beginPath(); ctx2d.arc(n.x, n.y, r * 1.8, 0, Math.PI * 2);
        ctx2d.strokeStyle = '#ff6b35'; ctx2d.lineWidth = r * 0.22;
        ctx2d.globalAlpha = 0.85 * baseAlpha; ctx2d.stroke();
      }

      // Node body — shape from entity type geometry
      // F223.10: a marker that exists only in a proposal, or a question's own end, is HOLLOW: a light fill and
      // a dashed outline at full strength (dimming still multiplies on top, as for every marker).
      const dSt = drawnNodeStanding(n);
      const sSty = dSt === 'held' || dSt === 'pending' ? null : nodeStyle(dSt);
      const dimMul = isDimmed ? GHOST_ALPHA : 1;
      const fillAlpha = (sSty?.hollow
        ? (dSt === 'question' ? 0.5 : 0.25) * dimMul * baseAlpha
        : (isDimmed ? 0.22 * baseAlpha : (isHL ? 1.0 : 0.82) * baseAlpha)) * podAlphaScale;
      ctx2d.globalAlpha = fillAlpha;
      ctx2d.fillStyle = baseColor;
      if (geom === 'torus') {
        // Torus: fill the ring area using evenodd winding
        ctx2d.save();
        applyShape(ctx2d, n.x, n.y, drawR, 'torus');
        ctx2d.fill('evenodd');
        ctx2d.restore();
      } else {
        applyShape(ctx2d, n.x, n.y, drawR, geom);
        ctx2d.fill();
        // A light rim, so a marker stands out from forest and water alike.
        if (layout === 'map') { ctx2d.strokeStyle = '#ffffff'; ctx2d.lineWidth = 2 / camScale; ctx2d.stroke(); }
      }

      // F223.10: dashed outline (full strength) for hollow standings, and the '?' mark in a question's end.
      if (sSty?.hollow) {
        const ring = houseColor(sSty.colorVar ?? '--ink-2', STANDING_FALLBACK[sSty.colorVar ?? '--ink-2']);
        applyShape(ctx2d, n.x, n.y, drawR, geom);
        ctx2d.setLineDash([drawR * 0.45, drawR * 0.3]);
        ctx2d.strokeStyle = ring; ctx2d.lineWidth = drawR * 0.16;
        ctx2d.globalAlpha = dimMul * baseAlpha * podAlphaScale; ctx2d.stroke();
        ctx2d.setLineDash([]);
        if (sSty.mark) {
          ctx2d.globalAlpha = dimMul * baseAlpha;
          ctx2d.fillStyle = ring; ctx2d.font = `bold ${drawR * 1.3}px sans-serif`;
          ctx2d.textAlign = 'center'; ctx2d.textBaseline = 'middle';
          ctx2d.fillText(sSty.mark, n.x, n.y);
        }
      }

      // Entity icon — per-entity image URL takes priority, then type emoji
      if (!isDimmed) {
        const iconUrl = entityIconUrlMap.get(n.key);
        const iconImg = iconUrl ? getIconImage(iconUrl) : null;
        if (iconImg) {
          const imgSize = drawR * 2.0;
          ctx2d.globalAlpha = baseAlpha * (isHov ? 1.0 : 0.88);
          ctx2d.drawImage(iconImg, n.x - imgSize / 2, n.y - imgSize / 2, imgSize, imgSize);
        } else if (typeDef?.icon2d) {
          const emojiSize = drawR * 1.35; // world units → font size
          ctx2d.globalAlpha = baseAlpha * (isHov ? 1.0 : 0.88);
          ctx2d.font = `${emojiSize}px serif`;
          ctx2d.textAlign = 'center';
          ctx2d.textBaseline = 'middle';
          ctx2d.fillStyle = 'white';
          ctx2d.fillText(typeDef.icon2d, n.x, n.y);
        }
      }

      // Order number badge
      if (layout === 'order') {
        const orderIdx = nodeOrder.indexOf(n.key);
        if (orderIdx !== -1) {
          const numStr = String(orderIdx + 1);
          const badgeR = r * 0.55;
          const bx = n.x + drawR * 0.75, by = n.y - drawR * 0.75;
          ctx2d.globalAlpha = 0.92 * baseAlpha;
          ctx2d.fillStyle = '#1a9b8e';
          ctx2d.beginPath(); ctx2d.arc(bx, by, badgeR, 0, Math.PI * 2); ctx2d.fill();
          ctx2d.fillStyle = '#fff';
          ctx2d.font = `bold ${badgeR * 1.3}px sans-serif`;
          ctx2d.textAlign = 'center'; ctx2d.textBaseline = 'middle';
          ctx2d.fillText(numStr, bx, by);
        }
      }

      ctx2d.restore(); // matches the per-node save (pod-mode drift translate)
    }
    ctx2d.textAlign = 'left'; ctx2d.textBaseline = 'alphabetic'; // reset canvas text state

    ctx2d.restore();
    ctx2d.globalAlpha = 1.0;
  }

  // ── Physics + render loop ────────────────────────────────────────────────────
  let hoveredKey: string | null = null;
  let rafId = 0;
  let lastTime = 0;

  function tick(time: number) {
    const dt = Math.min((time - lastTime) / 1000, 0.05);
    lastTime = time;

    // Ghost fade-in animation (smooth appearance over time)
    if (ghostFade < ghostFadeTarget) {
      ghostFade = Math.min(ghostFadeTarget, ghostFade + dt * GHOST_FADE_SPEED);
    }

    // Camera fly animation — skip physics during flight
    if (flyAnim) {
      const t = Math.min(1, (time - flyAnim.startTime) / flyAnim.duration);
      const e = cubicInOut(t);
      flyProgress = t;
      camX     = flyAnim.sx + (flyAnim.tx - flyAnim.sx) * e;
      camY     = flyAnim.sy + (flyAnim.ty - flyAnim.sy) * e;
      camScale = flyAnim.ss + (flyAnim.ts - flyAnim.ss) * e;
      // Accelerate ghost to full opacity during fly
      ghostFade = Math.min(1, ghostFade + dt * 2.5);
      if (t >= 1) {
        flyAnim = null;
        onflyend();
      }
    }

    // Physics — tuned for 2D (fewer DOF than 3D, needs stronger damping + wider spacing)
    // Freeze physics during camera fly animation to prevent drift.
    // Skip entirely once cooled: a settled graph must cost nothing (see SIM_ALPHA_DECAY).
    if (!flyAnim && simAlpha >= SIM_ALPHA_MIN) {
    // Small graphs can advance several simulation ticks between paints without hiding input or
    // changing the final layout. This preserves the same force/damping schedule while compressing
    // ~129 cheap ticks into fewer visible frames. Large graphs stay at one tick so O(n²) work never
    // turns one frame into a main-thread stall.
    const pairCount = nodes.length * Math.max(0, nodes.length - 1) / 2;
    const simulationSteps = pairCount <= 10_000 ? 8 : pairCount <= 40_000 ? 4 : pairCount <= 125_000 ? 2 : 1;
    for (let simulationStep = 0; simulationStep < simulationSteps && simAlpha >= SIM_ALPHA_MIN; simulationStep++) {
    /** Force timestep, scaled by the cooling schedule. Damping and integration use raw dt. */
    const fdt = dt * simAlpha;
    const REPEL     = 2.2;
    const SPRING    = layout === 'force' ? 0.15 : 0.08;
    const CENTER    = activeAnchors.size > 0 ? 0.008 : 0.04;
    const DAMP      = 0.78;
    const BASE_REST = 3.2;
    const VEL_FLOOR = 0.001; // clamp micro-velocities to zero to stop jitter
    const LOCK_TIMELINE_X = layout === 'timeline';
    const LOCK_HIERARCHY_Y = layout === 'hierarchy';

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = a.x - b.x, dy = a.y - b.y;
        const d2 = dx*dx + dy*dy + 0.01;
        const f = REPEL / d2, inv = 1 / Math.sqrt(d2);
        a.vx += dx*inv*f*fdt; a.vy += dy*inv*f*fdt;
        b.vx -= dx*inv*f*fdt; b.vy -= dy*inv*f*fdt;
      }
    }
    for (const e of edges) {
      const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y;
      const d = Math.hypot(dx, dy) + 0.001;
      const k = e.isSourceEdge ? SPRING * 0.25 : SPRING;
      /**
       * REVERTED, AND THE REASON IS WORTH KEEPING (2026-09-24).
       *
       * This briefly read `rest = max(BASE_REST * semanticDist, nodeWorldRadius(a) +
       * nodeWorldRadius(b))`, copying the guard 3D has had since F133. It is right in 3D and
       * WRONG HERE, because nodeWorldRadius divides by camScale: 2D nodes hold a fixed SCREEN
       * size, so their world size changes with zoom. That made the spring's rest length a
       * function of the camera — about 1.4 world units at the default camScale of 40 and 10-18
       * below camScale 4 — so zooming out made every spring demand three to five times more
       * room and the whole graph re-expanded and rearranged while the user was navigating.
       * Matt saw it immediately: "some of the nodes get tangled up".
       *
       * THE LESSON: overlap here is a SCREEN-space problem because node size is screen-space,
       * and solving it through a world-space spring couples the simulation to the camera. If
       * 2D needs overlap resolution it wants a post-projection separation pass of its own — the
       * shape of resolveOverlaps in the 3D renderer — not a longer spring.
       */
      const f = (d - BASE_REST * e.semanticDist) * k;
      e.a.vx += (dx/d)*f*fdt*5; e.a.vy += (dy/d)*f*fdt*5;
      e.b.vx -= (dx/d)*f*fdt*5; e.b.vy -= (dy/d)*f*fdt*5;
    }
    for (const n of nodes) {
      if (activeAnchors.size > 0) {
        const anc = activeAnchors.get(n.key);
        if (anc) { n.vx += (anc.x - n.x)*anchorStrength*fdt; n.vy += (anc.y - n.y)*anchorStrength*fdt; }
      }
      n.vx += -n.x * CENTER * fdt; n.vy += -n.y * CENTER * fdt;
      n.vx *= DAMP; n.vy *= DAMP;
      // Clamp micro-velocities to zero — prevents infinite low-amplitude jitter
      if (Math.abs(n.vx) < VEL_FLOOR && Math.abs(n.vy) < VEL_FLOOR) { n.vx = 0; n.vy = 0; }
      n.x += n.vx; n.y += n.vy;
      // TIMELINE: x IS THE DATE (see the matching note in KnowledgeGraph.svelte). Repulsion,
      // springs and centering all push on x, so a node only ever landed NEAR its date. Pin it.
      if (LOCK_TIMELINE_X) {
        const dateAnchor = activeAnchors.get(n.key);
        if (dateAnchor) { n.x = dateAnchor.x; n.vx = 0; }
      }
      if (LOCK_HIERARCHY_Y) {
        const hierarchyAnchor = activeAnchors.get(n.key);
        if (hierarchyAnchor) { n.y = hierarchyAnchor.y; n.vy = 0; }
      }
      // F285.0: a placed marker stays where the person put it; its neighbours still move around it.
      // A marker being dragged is held at the cursor the same way (its pin moves with the pointer).
      const pin = pinFor(n.key);
      if (pin) { n.x = pin.x; n.y = pin.y; n.vx = 0; n.vy = 0; }
      nodePositionCache.set(n.key, { x: n.x, y: n.y });
    }

    // Cool. Once below the floor the block above is skipped entirely and the graph is at rest.
    simAlpha += (0 - simAlpha) * SIM_ALPHA_DECAY;
    if (simAlpha < SIM_ALPHA_MIN) simAlpha = 0;
    } // end adaptive simulation substeps
    } // end if (!flyAnim && simAlpha >= SIM_ALPHA_MIN) — physics freeze / cooled
    if (simAlpha === 0 && !reportedSettled) {
      reportedSettled = true;
      emitSettled(true);
    }

    const el = canvasEl;
    if (el) {
      const w = el.clientWidth, h = el.clientHeight;
      if (w !== prevW || h !== prevH) {
        prevW = w;
        prevH = h;
        // The initial hierarchy fit is viewport-dependent. A phone rotation, split-pane resize,
        // or desktop panel drag must recompute it instead of leaving the tree cropped or tiny.
        if ((layout === 'hierarchy' || layout === 'hub' || layout === 'source' || (layout === 'map' && !userMovedCamera)) && activeAnchors.size > 0) {
          scheduleStructuredFit2D(activeAnchors, layout);
        }
      }
      const dpr = window.devicePixelRatio || 1;
      const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
      if (el.width !== bw || el.height !== bh) { el.width = bw; el.height = bh; }
      // Refresh viewport rect once per frame for worldToScreen (viewport-fixed coordinates)
      const r = el.getBoundingClientRect();
      _rect = { left: r.left, top: r.top, width: r.width, height: r.height };
      const ctx2d = el.getContext('2d');
      if (ctx2d) {
        ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
        draw(ctx2d, w, h);
      }

      // Fire label positions — sort by degree (hubs first), suppress overlapping labels
      {
        const sorted = [...nodes].sort((a, b) => b.degree - a.degree);
        const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
        const labelData: Array<{ key: string; label: string; x: number; y: number; opacity: number }> = [];
        const charW = 6.6; // monospace ~0.6em at 11px
        const lblH = 16;
        for (const n of sorted) {
          const s = worldToScreen(n.x, n.y);
          const lblW = Math.min(n.label.length * charW, 180);
          const lx = s.x - lblW / 2;
          const ly = s.y - lblH - 5;
          const isSel = n.key === selected;
          const isHov = n.key === hoveredKey;
          // F285.1: interactive mode labels only what it shows, and every one of those stays
          // visible, because the label carries the marker's preview.
          if ((interactiveKeys && !interactiveKeys.has(n.key)) || offMap(n.key)) continue;
          // F306.2: an entity from neither side of a comparison is drawn as a ghost; its label stays
          // hidden too, or a hundred other names on real data crowd the diagram (seen 2026-12-02).
          // Hovering or selecting it still names it.
          const outsideCompare = layout === 'compare' && !!compare && !n.key.startsWith('src:') && !compare.model.entityCategory.has(n.key);
          if (outsideCompare && !isSel && !isHov) {
            labelData.push({ key: n.key, label: n.label, x: s.x, y: s.y, opacity: 0 });
            continue;
          }
          // Always show selected/hovered labels
          if (isSel || isHov || labelPriorityKeys?.has(n.key) || interactiveKeys) {
            placed.push({ x: lx, y: ly, w: lblW, h: lblH });
            labelData.push({ key: n.key, label: n.label, x: s.x, y: s.y, opacity: 1.0 });
            continue;
          }
          let overlaps = false;
          for (const p of placed) {
            if (lx < p.x + p.w && lx + lblW > p.x && ly < p.y + p.h && ly + lblH > p.y) {
              overlaps = true; break;
            }
          }
          if (!overlaps) {
            placed.push({ x: lx, y: ly, w: lblW, h: lblH });
            labelData.push({ key: n.key, label: n.label, x: s.x, y: s.y, opacity: 1 });
          } else {
            // Hidden but still in DOM for hover to reveal
            labelData.push({ key: n.key, label: n.label, x: s.x, y: s.y, opacity: 0 });
          }
        }
        onlabelsmove(labelData);
      }

      // Fire marker positions
      if (layout === 'hub' && hubNodeKeys.length) {
        onmarkersmove(hubNodeKeys.flatMap(key => {
          const n = nodes.find(nd => nd.key === key);
          if (!n) return [];
          const s = worldToScreen(n.x, n.y);
          return [{ key, label: n.label, color: nodeColorMap.get(key) ?? '#ff6b35', x: s.x, y: s.y }];
        }));
      } else if (markerData.length) {
        onmarkersmove(markerData.map(m => { const s = worldToScreen(m.x, m.y); return { ...m, x: s.x, y: s.y }; }));
      } else {
        onmarkersmove([]);
      }

      if (selected) {
        const sn = nodes.find(n => n.key === selected);
        if (sn) { const s = worldToScreen(sn.x, sn.y); onnodemove(selected, s.x, s.y); }
      }
      if (hoveredKey) {
        const hn = nodes.find(n => n.key === hoveredKey);
        if (hn) { const s = worldToScreen(hn.x, hn.y); onhovermove(hoveredKey, hn.fullText ?? hn.label, s.x, s.y); }
      } else {
        onhovermove(null, null, 0, 0);
      }
    }

    rafId = requestAnimationFrame(tick);
  }

  // ── Interaction ───────────────────────────────────────────────────────────────
  let isPointerDown = false;
  let isDragging = false;
  let dragStart = { x: 0, y: 0, cx: 0, cy: 0 };
  let dragStartHit: Node | null = null; // node under pointer at drag start — suppresses pan
  let orderDragNode: Node | null = null; // node being dragged in order layout
  /** F285.0: the marker being placed by a drag in the free (force) layout. */
  let freeDragNode: Node | null = null;
  /**
   * F285.0: a drop is held here until the caller's pinnedPositions carries it, so the marker does
   * not spring back for the moment between the drop and the write landing. A pin the caller has
   * caught up with is dropped from this map; the caller's copy is the one that persists.
   */
  const localPins = new Map<string, { x: number; y: number }>();
  $effect(() => {
    for (const [k, p] of pinnedPositions as Map<string, { x: number; y: number }>) {
      const l = localPins.get(k);
      if (l && Math.abs(l.x - p.x) < 0.11 && Math.abs(l.y - p.y) < 0.11) localPins.delete(k);
    }
  });
  /** F285.0: the place a person put this marker, in the free layout only. */
  function pinFor(key: string): { x: number; y: number } | undefined {
    if (layout !== 'force') return undefined;
    return localPins.get(key) ?? (pinnedPositions as Map<string, { x: number; y: number }>).get(key);
  }

  function hitTest(clientX: number, clientY: number): Node | null {
    const el = canvasEl;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    // Use rect.width/height (CSS layout size) — NOT el.width/height (canvas buffer size,
    // defaults to 300×150 until the tick runs and can diverge on HiDPI displays).
    const wx = (clientX - rect.left - rect.width  / 2 - camX) / camScale;
    const wy = (clientY - rect.top  - rect.height / 2 - camY) / camScale;
    for (const n of [...nodes].reverse()) {
      if ((interactiveKeys && !interactiveKeys.has(n.key)) || offMap(n.key)) continue; // F285.1: hidden is not clickable
      // Visual nodes may be sub-pixel in an all-tree overview; interaction remains a 44px target.
      const r = Math.max(nodeWorldRadius(n) * 2.2, 22 / camScale);
      if ((n.x - wx)**2 + (n.y - wy)**2 <= r*r) return n;
    }
    return null;
  }

  // ── Right-click timeline scrubbing state ────────────────────────────
  let timelineDragging = false;
  /** Which mouse button began the current drag; 2 is the right button. */
  let dragButton = 0;
  let timelineDragStartX = 0;
  let timelineDragStartCenter = 0;

  /** Scrub bounds. MUST use the same rule as buildTimelineAnchors2D — until 2026-08-13 this
   *  function excluded the createdAt fallback while the anchor builder included it, so the
   *  scrub range and the node positions disagreed and dragging the timeline felt broken. */
  function getTimelineDataRange(): { dataMin: number; dataMax: number; dataRange: number } | null {
    return timelineRange(
      buildNodeTimes(statements as Statement[], timelineTimeSource === 'ingested' ? 'ingested' : 'event')
    );
  }

  function onPointerDown(e: PointerEvent) {
    // RIGHT-DRAG TRANSLATES THE CAMERA, IN EVERY LAYOUT (Matt, 2026-09-23). It used to be
    // hijacked here for timeline scrubbing, which made the timeline the ONE view where the
    // right button did something else — so the gesture a user had just learned everywhere else
    // stopped working exactly where the view is widest and panning matters most.
    //
    // Scrubbing moves to SHIFT + drag rather than disappearing: the timeline has a zoom slider
    // and a reset, but nothing else pans the time axis, so removing this without a replacement
    // would have taken away the only way to move through time while zoomed in.
    if (e.button === 2 && layout === 'timeline' && e.shiftKey) {
      timelineDragging = true;
      timelineDragStartX = e.clientX;
      const range = getTimelineDataRange();
      timelineDragStartCenter = timelineCenter ?? (range ? (range.dataMin + range.dataRange / 2) : 0);
      canvasEl?.setPointerCapture(e.pointerId);
      return;
    }
    isPointerDown = true;
    isDragging    = false;
    // Which button started this drag. The RIGHT button always means "move the view", even when
    // the press landed on a node — otherwise panning fails wherever the graph is dense, which is
    // exactly where you need it.
    dragButton    = e.button;
    dragStart     = { x: e.clientX, y: e.clientY, cx: camX, cy: camY };
    dragStartHit  = hitTest(e.clientX, e.clientY);
    canvasEl?.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: PointerEvent) {
    if (timelineDragging) {
      const range = getTimelineDataRange();
      if (range) {
        const visibleRange = range.dataRange / timelineZoom;
        const dx = e.clientX - timelineDragStartX;
        const timeDelta = -(dx / (canvasEl?.clientWidth ?? 800)) * visibleRange;
        ontimelinepan(timelineDragStartCenter + timeDelta);
      }
      return;
    }
    // Only pan/drag when a button is held — never on bare hover
    if (isPointerDown) {
      const dx = e.clientX - dragStart.x, dy = e.clientY - dragStart.y;
      if (layout === 'order' && dragStartHit && Math.hypot(dx, dy) > 6) {
        // Order layout: drag node to reorder
        isDragging = true;
        orderDragNode = dragStartHit;
        // Move the node to cursor position in world space
        const wx = (e.clientX - _rect.left - _rect.width / 2 - camX) / camScale;
        const wy = (e.clientY - _rect.top - _rect.height / 2 - camY) / camScale;
        orderDragNode.x = wx;
        orderDragNode.y = wy;
      } else if (layout === 'force' && dragButton === 0 && dragStartHit && !isHistoryMode && Math.hypot(dx, dy) > 6) {
        // F285.0: in the free layout, dragging a marker places it. A press without movement
        // still selects; a right-drag still moves the view (the branch below).
        isDragging = true;
        freeDragNode = dragStartHit;
        const at = {
          x: (e.clientX - _rect.left - _rect.width / 2 - camX) / camScale,
          y: (e.clientY - _rect.top - _rect.height / 2 - camY) / camScale,
        };
        localPins.set(freeDragNode.key, at);
        freeDragNode.x = at.x; freeDragNode.y = at.y; freeDragNode.vx = 0; freeDragNode.vy = 0;
        reheat(0.3); // the neighbours settle around the new place
      } else if ((dragButton === 2 || !dragStartHit) && Math.hypot(dx, dy) > 10) {
        // dragButton === 2 bypasses the "did not start on a node" condition: a right-drag is a
        // camera gesture whatever is under the cursor. Left-drag keeps the old rule, so pressing
        // on a node still selects it rather than sliding the view out from under you.
        isDragging = true;
        camX = dragStart.cx + dx;
        camY = dragStart.cy + dy;
        userMovedCamera = true;
      }
    }
    const hit = hitTest(e.clientX, e.clientY);
    const newKey = hit?.key ?? null;
    if (newKey !== hoveredKey) {
      hoveredKey = newKey;
      onhover(hoveredKey);
    }
  }

  function onPointerUp(e: PointerEvent) {
    if (timelineDragging) {
      endDrag(e.pointerId);
      return;
    }
    // Order layout: finalize reorder on drop
    if (orderDragNode && layout === 'order' && nodeOrder.length > 0) {
      // Find nearest grid slot by distance to each anchor
      const dragKey = orderDragNode.key;
      const dragX = orderDragNode.x, dragY = orderDragNode.y;
      let bestIdx = 0, bestDist = Infinity;
      for (let i = 0; i < nodeOrder.length; i++) {
        const anchor = activeAnchors.get(nodeOrder[i]);
        if (!anchor) continue;
        const d = Math.hypot(dragX - anchor.x, dragY - anchor.y);
        if (d < bestDist) { bestDist = d; bestIdx = i; }
      }
      const curIdx = nodeOrder.indexOf(dragKey);
      if (curIdx !== -1 && curIdx !== bestIdx) {
        const newOrder = [...nodeOrder];
        newOrder.splice(curIdx, 1);
        newOrder.splice(bestIdx, 0, dragKey);
        onreorder(newOrder);
      }
      orderDragNode = null;
    }
    // F285.0: dropping a dragged marker in the free layout places it there.
    if (freeDragNode && layout === 'force') {
      const placed = localPins.get(freeDragNode.key);
      if (placed) onnodepin(freeDragNode.key, placed.x, placed.y);
      freeDragNode = null;
    }
    // Use the node captured at pointerdown (dragStartHit) for selection — the node may
    // have moved by 1-2 physics frames between press and release, so a fresh hit test
    // at the release position can miss it.
    if (!isDragging && !isHistoryMode) {
      const hit = dragStartHit ?? hitTest(e.clientX, e.clientY);
      onselect(hit?.key ?? null, e.ctrlKey);
    }
    endDrag(e.pointerId);
  }

  /**
   * THE ONE PLACE A DRAG ENDS.
   *
   * It used to end in two places that each forgot something, and dragButton was reset in
   * neither — so after a right-drag the flag that makes the right button bypass the
   * "did not start on a node" guard stayed set until the next pointerdown happened to
   * overwrite it. Combined with a pointerup that never arrives, that is a camera which
   * follows a cursor with no button held (Matt, 2026-09-23: the timeline right-drag is
   * "stuck after initial use and release of right click").
   *
   * The capture is released explicitly rather than relying on the implicit release at
   * pointerup, because the paths that call this instead of pointerup are precisely the
   * ones where pointerup did not happen.
   */
  function endDrag(pointerId?: number) {
    isPointerDown = false;
    isDragging    = false;
    dragStartHit  = null;
    dragButton    = 0;
    orderDragNode = null;
    // A free-layout drag that ends here and not in onPointerUp was cancelled: nothing was kept,
    // so the marker goes back to where it was placed before (or back to the simulation).
    if (freeDragNode) { localPins.delete(freeDragNode.key); reheat(0.3); }
    freeDragNode  = null;
    timelineDragging = false;
    if (pointerId !== undefined) {
      try { canvasEl?.releasePointerCapture(pointerId); } catch { /* already released */ }
    }
  }

  function onPointerCancel(e: PointerEvent) {
    endDrag(e.pointerId);
  }

  /**
   * THE SAFETY NET. A right-click can open a native context menu, and a menu that takes the
   * pointer swallows the pointerup that would have ended the drag — the browser then revokes
   * the capture and fires lostpointercapture instead. Without this the drag never ends and the
   * view follows the bare cursor for the rest of the session.
   */
  function onLostPointerCapture() {
    if (isPointerDown || timelineDragging) endDrag();
  }

  /** Belt and braces for the case where the pointer leaves without a release reaching us. */
  function onPointerLeave(e: PointerEvent) {
    if (e.buttons === 0 && (isPointerDown || timelineDragging)) endDrag(e.pointerId);
  }

  function onContextMenu2D(e: Event) {
    if (layout === 'timeline') e.preventDefault();
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const el = canvasEl;
    if (!el) {
      camScale = Math.max(MIN_CAMERA_SCALE, Math.min(maxCameraScale(), camScale * factor));
      reportedCamScale = camScale;
      return;
    }
    const rect = el.getBoundingClientRect();
    // Use rect dimensions (CSS layout) for coordinate accuracy
    const px = e.clientX - rect.left - rect.width  / 2;
    const py = e.clientY - rect.top  - rect.height / 2;
    const newScale = Math.max(MIN_CAMERA_SCALE, Math.min(maxCameraScale(), camScale * factor));
    camX = px - (px - camX) * (newScale / camScale);
    camY = py - (py - camY) * (newScale / camScale);
    userMovedCamera = true;
    camScale = newScale;
    reportedCamScale = camScale;
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────────
  onMount(() => {
    lastTime = performance.now();
    rafId = requestAnimationFrame(tick);
  });
  onDestroy(() => {
    cancelAnimationFrame(rafId);
    onlabelsmove([]);
    onmarkersmove([]);
  });
</script>

<canvas
  bind:this={canvasEl}
  class="graph2d"
  data-camera-scale={reportedCamScale.toFixed(3)}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={onPointerCancel}
  onlostpointercapture={onLostPointerCapture}
  onpointerleave={onPointerLeave}
  onwheel={onWheel}
  data-map-tiles={layout === 'map' ? mapTilesReady : undefined}
  oncontextmenu={onContextMenu2D}
></canvas>
{#if layout === 'map' && mapPlaced}
  <div class="map-place">
    <MapPanel picture={mapPicture} scale={mapScale} placed={mapPlaced} missing={mapMissing} failed={mapFailed}
      onpicture={(p) => { mapPicture = p; localStorage.setItem(MAP_PICTURE_KEY, p); }} onzoom={zoomMap} onfit={fitMap} onselect={(k) => onselect(k)} />
  </div>
{/if}

<style>
  .graph2d {
    width: 100%;
    height: 100%;
    display: block;
    cursor: grab;
    touch-action: none;
    user-select: none;
  }
  .graph2d:active { cursor: grabbing; }
  .map-place { position: absolute; right: 1rem; bottom: 6.5rem; z-index: 20; }
  @media (max-width: 640px) { .map-place { right: 0.5rem; bottom: 9.5rem; } }
</style>
