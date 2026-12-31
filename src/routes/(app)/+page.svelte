<script lang="ts">
  import { projectSpaceView } from '$lib/rdf/space-view';
  import { statementsTouching, newReckoningId } from '$lib/rdf/reckoning-entity';
  import { saveReckoning } from '$lib/stores/reckoning.svelte';
  import { SELECTED_NODE_SCALE } from '$lib/3d/preview-collage';
  import { goto } from '$app/navigation';
  import { parseCameraSpec, type CameraSpec } from '$lib/3d/camera-presets';
  import { buildGraphView, hubNodeKeys, hubOnlyEdges } from '$lib/rdf/graph-view';
  import { ALTITUDE_RANK, liftedAltitudes, type Altitude } from '$lib/rdf/fact-altitude';
  import { connectedComponents, nHopNeighbours } from '$lib/rdf/n-hop';
  import { bestSuggestion, type GraphLayout } from '$lib/rdf/view-suggestions';
  import { computeCompare, compareLegend, resolveCompareColors, type CompareModel, type CompareView } from '$lib/rdf/compare-venn';
  import { embedMany, isEmbedderReady } from '$lib/embed';
  import { statedCoordinates } from '$lib/rdf/map-layout';
  import GraphCanvas from '$lib/components/GraphCanvas.svelte';
  import type { ComponentProps } from 'svelte';
  import type KnowledgeGraph from '$lib/3d/KnowledgeGraph.svelte';
  import type KnowledgeGraph2D from '$lib/3d/KnowledgeGraph2D.svelte';
  import GraphLabels from '$lib/components/GraphLabels.svelte';
  import PhysicsField from '$lib/components/PhysicsField.svelte';
  import { declaredBehaviors, PHYSICS_PRED, type Behavior } from '$lib/rdf/physics-behavior';
  import OptionDecision from '$lib/components/OptionDecision.svelte';
  import ReviewVerdict from '$lib/components/ReviewVerdict.svelte';
  import { copyText } from '$lib/utils/clipboard';
  import AssetGlbViewer from '$lib/components/AssetGlbViewer.svelte';
  import ThreeExampleViewer from '$lib/components/ThreeExampleViewer.svelte';
  import ThreeExampleEditor from '$lib/components/ThreeExampleEditor.svelte';
  import { threeExampleMapFrom, THREE_EXAMPLE_PREDICATE, backgroundThreeExampleFrom, BACKGROUND_THREE_EXAMPLE_PREDICATE } from '$lib/3d/three-example';
  import ThreeExampleBackground from '$lib/components/ThreeExampleBackground.svelte';
  import CameraPlayer from '$lib/components/CameraPlayer.svelte';
  import CameraStill from '$lib/components/CameraStill.svelte';
  import { liveStreamMapFrom } from '$lib/cameras/live-stream';
  import { DEFAULT_GO2RTC_BASE } from '$lib/cameras/go2rtc';
  import BackgroundExampleControls from '$lib/components/BackgroundExampleControls.svelte';
  import type { ThreeExampleSession } from '$lib/3d/three-example-session.svelte';
  import { setMeta } from '$lib/stores/space-room';
  import { splatDemand } from '$lib/stores/splat-demand.svelte';
  import AssetSplatViewer from '$lib/components/AssetSplatViewer.svelte';
  import SplatPlacementControls from '$lib/components/SplatPlacementControls.svelte';
  import BackgroundSettingsControls from '$lib/components/BackgroundSettingsControls.svelte';
  import PlacementBar from '$lib/components/PlacementBar.svelte';
  import { placement as placementMode, stopPlacing } from '$lib/stores/placement-mode.svelte';
  import { audioMapFrom } from '$lib/sound/sounds';
  import { splatMapFrom, backgroundSplatFrom, splatOrientationFor, SPACE_SUBJECT, BACKGROUND_SPLAT_PREDICATE } from '$lib/3d/splat';
  import { focusOnMount } from '$lib/actions/focus-on-mount';
  import StatementCard from '$lib/components/StatementCard.svelte';
  import LandingPage from '$lib/components/LandingPage.svelte';
  import SourcesPanel from '$lib/components/SourcesPanel.svelte';
  import SourcesExplorer from '$lib/components/SourcesExplorer.svelte';
  import { officialKbActive } from '$lib/stores/official-kb.svelte';
  import { buildProvenanceIndex, createProvenanceControls, sourcePlaces, sourceRecordIri, type projectProvenance } from '$lib/rdf/provenance-view';
  import RelationBuilder from '$lib/components/RelationBuilder.svelte';
  import Select from '$lib/components/ui/Select.svelte';
  import Tooltip from '$lib/components/ui/Tooltip.svelte';
  import SearchBar from '$lib/components/SearchBar.svelte';
  import {
    statements,
    sources,
    confirmedStatements,
    pendingStatements,
    updateStatement,
    addStatements,
    loaded,
    setStatus
  } from '$lib/stores/kb.svelte';
  import { termKey, iriFromNodeKey, looksLikeTermKey, type Statement, type Source } from '$lib/rdf/types';
  import { positionsFrom, positionWrites } from '$lib/rdf/node-positions';
  import { playPath } from '$lib/game/spells/navigation';
  import { declaredInteractions, interactionFor } from '$lib/rdf/interactions';
  import { SKOS_ALT_LABEL, buildAliasStatements, entityAnswersTo } from '$lib/rdf/merge-aliases';
  import MergeReview from '$lib/components/MergeReview.svelte';
  import { allTypes, typeMap } from '$lib/stores/entity-types.svelte';
  import {
    RDF_TYPE, KB_URL, KB_LOCAL_PATH,
    KB_ICON2D, KB_ICON3D, KB_MESHY_TASK_ID, KB_MESHY_STATUS,
    KB_COLOR, KB_DESCRIPTION, KB_SCHEMA_PREDICATE
  } from '$lib/rdf/entity-types';
  import { setGlb, clearGlb, glbOverrides } from '$lib/stores/glb-overrides.svelte';
  import { podViewEnabled } from '$lib/stores/pod-view.svelte';
  import { gifOverrides, setGif, clearGif } from '$lib/stores/gif-overrides.svelte';
  import { icon2dOverrides, setIcon2d, clearIcon2d } from '$lib/stores/icon2d-overrides.svelte';
  import { LEAP_PRED, LEAP_LABEL_PRED, getLeap, leapNodeKeys } from '$lib/rdf/kb-leap';
  import { findDichotomies } from '$lib/rdf/dichotomy';
  import { findKbByStableId, switchToKb, createKb, registerStableId, getCurrentKbId, kbUrl } from '$lib/storage/kb-registry';

  // Predicates that are internal KB metadata — never shown as graph edges/nodes
  const GRAPH_EXCLUDED_PREDICATES = new Set([
    KB_ICON2D, KB_ICON3D, KB_MESHY_TASK_ID, KB_MESHY_STATUS,
    KB_COLOR, KB_DESCRIPTION, KB_SCHEMA_PREDICATE,
    LEAP_PRED, LEAP_LABEL_PRED,
  ]);
  import { isIRI, isLit } from '$lib/rdf/types';
  import { requestShellyChat, setShellyChatOpen, shellyChatOpen, openShellyOn, shellyTabParam, shellyViewAdjust, clearShellyViewAdjust, shellySpotlight, setSpotlightKeys, activeStoryId, exploreOpen, startExplore, stopExplore } from '$lib/stores/shelly-bridge.svelte';
  import AdaptivePanel from '$lib/components/AdaptivePanel.svelte';
  import OutputPanel from '$lib/outputs/OutputPanel.svelte';
  import { isOutput, type OutputId } from '$lib/outputs/kinds';
  import { entityProtection } from '$lib/rdf/protected-entities';
  import { buildEntitySet, defaultSetName, isEntitySet, setMembers } from '$lib/rdf/entity-sets';
  import { isCompact } from '$lib/stores/viewport.svelte';
  import { Popover } from 'bits-ui';
  import { analysisRunning, lastAnalysisError } from '$lib/stores/auto-analyze.svelte';
  import { onMount, untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { aiOn, settings, updateSettings } from '$lib/stores/settings.svelte';
  import { page } from '$app/state';
  import type { GraphFilter } from '$lib/types/turtle-chat';
  import { parseViewParams, writeViewParams, type ViewParamValues } from '$lib/view-state/view-params';
  import { updateQuery } from '$lib/view-state/url-writer';
  import { standingOf } from '$lib/rdf/statement-standing';
  import { passesStandingFilters, statementNodeKeys, focusOption, type OptionFocus } from '$lib/rdf/standing-filter';
  import { getSettings, saveSettings } from '$lib/storage/db';
  import { entityDescription, hoverDetail } from '$lib/rdf/entity-description';
  import { previewModeFrom, legacyFlagsFor, PREVIEW_MODES, PREVIEW_MODE_LABELS, PREVIEW_MODE_HINTS } from '$lib/storage/preview-mode';
  import { shouldSuggest2D, dismissPerfSuggestion, resetPerfMonitor, currentFps } from '$lib/stores/perf-monitor.svelte';
  import { pushNotification, dismissNotification, notificationStackHeight, setNotificationsSuppressed } from '$lib/stores/notifications.svelte';

  function checkWebGL(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      const c = document.createElement('canvas');
      // Threlte/Three render on WebGL2 by default, so test that first, then fall back
      // to WebGL1. The old check required window.WebGLRenderingContext AND only tried
      // 'webgl', so a browser offering webgl2 could still read as "unavailable" and
      // force the graph to 2D.
      return !!(c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'));
    } catch { return false; }
  }

  // WebGL capability is checked ON DEMAND when a non-empty graph actually wants 3D. Creating a
  // disposable context is not a cheap feature query: a production CPU profile measured this call
  // at ~225ms on an RTX 3090. The old initializer + settings effect + onMount could each create one
  // on the empty landing page, and the cost was then attributed unpredictably to an IndexedDB
  // completion or animation frame. One on-demand check is enough when a graph actually mounts.
  let webglAvailable = $state(false);
  let webglChecked = $state(false);
  // Default to attempting 3D. Do NOT seed this from webglAvailable — that value is
  // false during SSR, which would stick use2D=true (2D) on a fresh load. The gate
  // (use2D || !webglAvailable) handles the no-WebGL case reactively instead.
  let use2D = $state(settings().prefer2D ?? false);
  let graph3DReady = $state(false);
  let graphSettled = $state(false);

  let selected = $state<string | null>(null);
  let perspective = $state<'statements' | 'sources'>('statements');

  /*
   * REVISITING THE LANDING IS A REQUEST, NEVER A SIDE EFFECT (Matt, 2026-09-18: "I can't really
   * get back to the landing without clearing cache").
   *
   * Once you have a graph, `visible.length === 0` is never true again, so the landing became
   * unreachable — the only way back was wiping site data, which also wipes the user's graphs. That
   * is a bad trade for wanting to re-read the pitch or hand someone a demo.
   *
   * It is deliberately driven by ?welcome and NOTHING else. The emptiness branch must stay exactly
   * as narrow as it is: filters used to splice statements out of `visible`, so filtering to zero
   * matches tripped that branch and drew the MARKETING LANDING PAGE over somebody's own graph (see
   * the note on `visible` below). An explicit parameter cannot be reached by accident, is
   * bookmarkable, and touches no stored data.
   */
  const showWelcome = $derived(page.url.searchParams.has('welcome'));


  let provenanceControls = $state(createProvenanceControls());
  /** F332: the add form in the Sources view. */
  let addingSource = $state(false);
  let sourceScene = $state<ReturnType<typeof projectProvenance> | null>(null);
  const canvasMode = $derived(perspective === 'statements' || provenanceControls.presentation === 'graph');
  const sourceLabels = $derived(perspective === 'sources' && sourceScene
    ? new Set([...sourceScene.nodes].filter(([, node]) => node.kind !== 'entity').map(([key]) => key)) : null);
  const sceneSources = $derived(perspective === 'sources' ? sourceScene && [...sourceScene.sources, ...sourceScene.shelved].map((item) => item.source ??
    { id: item.id, title: item.title, uri: '', kind: 'note' as const, ingestedAt: 0 }) || [] : sources());
  let statementsLayout = 'force';
  let sourcesLayout = 'source';
  /** A node picked in the graph, from either renderer. Ctrl/Cmd adds to the multi-selection in Statements. */
  /**
   * The selection a story step made (not the reader). On a phone it stays on the canvas, and the full-screen detail
   * sheet waits for a tap on the "details" chip: opened by the step, the sheet covered the story's caption and the very
   * thing the step pointed at (Matt, 2026-11-25: "heavily test mobile and desktop for full story"; F292.5).
   */
  let storySelection = $state(false);
  /** What is being made beside the canvas (F58.14), or null. While it is open the selected thing is what it is about, and its details wait. */
  let making = $state<OutputId | null>(null);
  function handleGraphSelect(k: string | null, ctrlKey?: boolean) {
    storySelection = false;
    if (!autoExpandAssets) collapseAsset(); // manual mode: a graph click collapses; auto mode: the effect re-syncs
    // F309.2 (Matt, 2026-11-25, asking for selection of several at once): Ctrl/Cmd-click builds a multi-selection in every perspective.
    if (ctrlKey && k) {
      const next = new Set(multiSelected);
      if (next.has(k)) next.delete(k); else next.add(k);
      multiSelected = next;
    } else {
      multiSelected = new Set();
      navHistory = [];
      selected = k;
    }
  }

  function switchPerspective(next: 'statements' | 'sources') {
    if (next === perspective) return;
    if (perspective === 'statements') statementsLayout = layout; else sourcesLayout = layout;
    perspective = next;
    layout = (next === 'sources' ? sourcesLayout : statementsLayout) as typeof layout;
    selected = null; multiSelected = new Set(); navHistory = [];
  }
  function showEntitySource(source: { id: string; key: string }) {
    // An explicit jump must reveal its target even after the source picker was filtered or full.
    provenanceControls = {
      ...createProvenanceControls(),
      presentation: provenanceControls.presentation,
      selectedIds: [source.id], initialized: true,
    };
    switchPerspective('sources');
    selected = source.key;
  }
  function selectGraphNode(key: string | null) {
    storySelection = false;
    if (perspective === 'sources' && key) {
      const containing = sourceScene?.sources.flatMap((source) => source.groups.filter((group) => group.members.includes(key)).map((group) => group.key)) ?? [];
      provenanceControls.expanded = new Set([...provenanceControls.expanded, ...containing]);
    }
    selected = key;
  }
  let hoverTarget = $state<string | null>(null);
  /** Pod view (F29.3): whether the currently selected node is an unaccepted arrival. */
  let selectedIsArrival = $state(false);

  /** Scale-and-fade reveal used for GIF previews — gentle so it doesn't startle. */
  function gifReveal(_node: Element, { duration = 300 } = {}) {
    return {
      duration,
      css: (t: number) => {
        const e = cubicOut(t);
        return `opacity: ${e}; transform: scale(${0.88 + 0.12 * e});`;
      }
    };
  }

  // ── GIF long-hover overlay ────────────────────────────────────────────────
  let gifHoverKey = $state<string | null>(null);    // node key currently being timed
  let gifActiveKey = $state<string | null>(null);   // node key whose GIF is showing
  let gifPointerX = $state(0);
  let gifPointerY = $state(0);
  let gifTimer: ReturnType<typeof setTimeout> | null = null;

  // iriFromNodeKey is shared ($lib/rdf/types): 'i:<iri>' -> iri, anything else (a literal
  // 'l:...' or blank node) -> null. A literal can never be a subject, so every action that
  // writes statements ABOUT the selected node must go through it and bail on null — never fall
  // back to the raw key (that produced `<l:high||> skos:altLabel ...`, an unparseable export).
  /** The selected node as an IRI, or null when it is a literal / blank node. */
  const selectedIri = $derived(iriFromNodeKey(selected));

  function onGraphPointerMove(e: PointerEvent) {
    gifPointerX = e.clientX;
    gifPointerY = e.clientY;
  }

  /**
   * Hover content tooltip — full text for a literal; for an entity, its description (F322).
   * Matt, 2026-12-03 (his words on kb:entity-hover-description): with no visual preview, the description is the hover detail.
   * So an entity with a preview image shows the image (below), and one without shows its description, read from
   * skos:definition, kpred:description, rdfs:comment or schema.org/description (entity-description.ts).
   */
  const hoverContent = $derived.by(() => {
    const key = hoverTarget;
    if (!key) return null;
    // Literal nodes: key starts with 'l:'
    if (key.startsWith('l:')) {
      const val = key.slice(2);
      if (val.length <= 48) return null; // already fully visible in label
      return val.length > 300 ? val.slice(0, 297) + '...' : val;
    }
    const iri = iriFromNodeKey(key);
    if (!iri) return null;
    const detail = hoverDetail({ hasVisualPreview: previewUrlFor(iri) != null, description: entityDescription(confirmedStatements(), iri) });
    return detail?.kind === 'description' ? detail.text : null;
  });

  /** Metadata fields for the currently hovered entity (for hover overlay). */
  const hoverMeta = $derived.by(() => {
    const iri = iriFromNodeKey(hoverTarget);
    if (!iri) return null;
    const typeStmt = confirmedStatements().find(
      s => s.s.kind === 'iri' && s.s.value === iri && s.p.value === RDF_TYPE
    );
    if (!typeStmt) return null;
    const typeDef = allTypes().find(t => t.iri === typeStmt.o.value);
    if (!typeDef?.schemaPredicates?.length) return null;
    const fields: { label: string; value: string }[] = [];
    for (const predIri of typeDef.schemaPredicates) {
      const st = [...confirmedStatements()].sort((a, b) => b.updatedAt - a.updatedAt).find(
        s => s.s.kind === 'iri' && s.s.value === iri && s.p.value === predIri && s.o.kind === 'literal'
      );
      if (st) fields.push({ label: predIri.split('/').pop() ?? predIri, value: st.o.value });
    }
    return fields.length > 0 ? { iri, typeDef, fields } : null;
  });

  $effect(() => {
    const key = hoverTarget;
    const iri = iriFromNodeKey(key);
    const hasGif = previewUrlFor(iri) != null;
    const hasMeta = hoverMeta != null;

    if (gifTimer) { clearTimeout(gifTimer); gifTimer = null; }

    if (!hasGif && !hasMeta) {
      gifHoverKey = null;
      gifActiveKey = null;
      return;
    }

    if (key === gifHoverKey) return; // same node, already timing or showing
    gifHoverKey = key;
    gifActiveKey = null;
    gifTimer = setTimeout(() => {
      gifActiveKey = gifHoverKey;
    }, 350);
  });

  /** Description of the selected entity (shown in the node panel; essential on touch devices, which have no hover). */
  const selectedContent = $derived.by(() => {
    if (!selected) return null;
    if (selected.startsWith('l:')) {
      const val = selected.slice(2);
      return val.length <= 48 ? null : (val.length > 500 ? val.slice(0, 497) + '...' : val);
    }
    // The same resolver as the hover (F322): on a touch device, tapping is the only way to reach the description.
    return entityDescription(confirmedStatements(), iriFromNodeKey(selected), 500);
  });

  // ── Schema metadata fields (for selected entity) ──────────────────────────
  let showSchemaFields = $state(false);
  let schemaSaves = $state(0), schemaSaveMessage = $state('');
  async function saveSchemaField(entityIri: string, predicateIri: string, value: string) {
    schemaSaves++; schemaSaveMessage = '';
    try { await setSchemaField(entityIri, predicateIri, value); schemaSaveMessage = 'Saved'; }
    catch (error) { schemaSaveMessage = `Could not save: ${error instanceof Error ? error.message : String(error)}`; }
    finally { schemaSaves--; }
  }

  const schemaFieldValues = $derived.by(() => {
    if (!selected || !nodeDetails?.typeDef?.schemaPredicates?.length) return new Map<string, string>();
    const entityIri = iriFromNodeKey(selected);
    if (!entityIri) return new Map<string, string>();
    const map = new Map<string, string>();
    for (const predicateIri of nodeDetails.typeDef.schemaPredicates) {
      const st = confirmedStatements().find(
        s => s.s.kind === 'iri' && s.s.value === entityIri
          && s.p.value === predicateIri
          && s.o.kind === 'literal'
      );
      if (st) map.set(predicateIri, st.o.value);
    }
    return map;
  });

  async function setSchemaField(entityIri: string, predicateIri: string, value: string) {
    const existing = [...confirmedStatements()].sort((a, b) => b.updatedAt - a.updatedAt).find(
      s => s.s.kind === 'iri' && s.s.value === entityIri
        && s.p.value === predicateIri
        && s.o.kind === 'literal'
        && s.status !== 'rejected' && s.status !== 'superseded'
    );
    const trimmed = value.trim();
    if (existing) {
      if (existing.o.value === trimmed) return;
      // One write keeps live consumers from observing a missing required field between
      // rejection and replacement. Pending proposals remain separate from authored edits.
      if (trimmed) await updateStatement(existing.id, { o: { ...existing.o, value: trimmed }, status: 'refined' });
      else await setStatus(existing.id, 'rejected');
      return;
    }
    if (!trimmed) return;
    const { v4: uuidv4 } = await import('uuid');
    const now = Date.now();
    await addStatements([{
      id: uuidv4(),
      s: { kind: 'iri', value: entityIri },
      p: { kind: 'iri', value: predicateIri },
      o: { kind: 'literal', value: trimmed },
      g: { kind: 'iri', value: 'urn:kbase:source/manual' },
      sourceId: 'manual',
      confidence: 1.0,
      status: 'confirmed',
      createdAt: now,
      updatedAt: now
    }]);
  }

  function predicateInputType(predicateIri: string): string {
    const slug = (predicateIri.split('/').pop() ?? predicateIri).toLowerCase();
    if (slug.includes('date') || slug.endsWith('-at') || slug.includes('born') || slug.includes('founded')) return 'date';
    if (slug.includes('count') || slug.includes('-number') || slug.split('-').includes('age') || slug.includes('member')) return 'number';
    if (slug.includes('email')) return 'email';
    return 'text';
  }
  let nodeLabels = $state<Array<{ key: string; label: string; x: number; y: number; opacity: number }>>([]);
  // Throttle the label/preview DOM overlay to ~30fps. The force sim emits new
  // label positions every frame; re-rendering the overlay (and its preview
  // images) that often is wasted work on image/GLB-heavy graphs. Leading + a
  // trailing update so the final settled position always lands.
  type NodeLabel = { key: string; label: string; x: number; y: number; opacity: number };
  let _labelLast = 0;
  let _labelTrail: ReturnType<typeof setTimeout> | null = null;
  const LABEL_THROTTLE_MS = 33;
  function setNodeLabels(labels: NodeLabel[]) {
    const now = performance.now();
    if (_labelTrail) { clearTimeout(_labelTrail); _labelTrail = null; }
    if (now - _labelLast >= LABEL_THROTTLE_MS) {
      _labelLast = now;
      nodeLabels = labels;
    } else {
      _labelTrail = setTimeout(() => { _labelLast = performance.now(); nodeLabels = labels; _labelTrail = null; }, LABEL_THROTTLE_MS);
    }
  }
  let labelFontSize = $state(14); // Matt, 2026-11-26: "We should bump up default text size to 14px" (was 11)
  let markerLabels = $state<Array<{ key: string; label: string; color: string; x: number; y: number }>>([]);
  let navHistory = $state<string[]>([]);
  let activeFilters = $state<Set<GraphFilter>>(new Set());
  /** F223.11: the proposal option shown on the canvas, and the fact ids it cites (quiet strength). */
  let focusOptionId = $state<string | null>(null);
  let focusCited = $state<string[]>([]);
  let selectedSources = $state<Set<string>>(new Set());
  let selectedTypes = $state<Set<string>>(new Set()); // entity type IRIs
  let showSourcesPanel = $state(false);
  let hubLimit = $state(5);
  let layout = $state<GraphLayout>('force');
  /** F285.1: interactive mode, a single on/off switch over the free layout (Matt, 2026-11-07). */
  let interactive = $state(false);
  /** F285.4: in interactive mode, the previews are solid things that fall, float, swing and can be thrown. */
  let physics = $state(false);
  /** F306.2: the two provenances the compare layout draws, from ?layout=compare&a=<id>&b=<id> or the pickers. */
  let compareA = $state<string | null>(null);
  let compareB = $state<string | null>(null);
  /** Pod view (F29 Currents): pending-only arrival nodes render translucent + drifting.
   *  Toggled on the Graph tab (/kb currents section); honoured here via the shared store. */
  const podMode = $derived(podViewEnabled());
  let nodeOrder = $state<string[]>([]); // ordered node keys for 'order' layout
  let timelineZoom = $state(1);
  // Timeline zoom is chosen on a log2 scale: 2^-2 = 0.25x (tighter than the full range) to 10x.
  const TIMELINE_ZOOM_MIN_EXP = -2;
  const TIMELINE_ZOOM_MAX_EXP = Math.log2(10);
  const formatTimelineZoom = (z: number) => `${z < 1 ? z.toFixed(2).replace(/0$/, '') : z < 10 ? z.toFixed(1).replace(/\.0$/, '') : z.toFixed(0)}x`;
  let timelineCenter = $state<number | null>(null);
  let timelineTimeSource = $state<'event' | 'ingested'>('event');
  /** Sources carry the day they were added and no event date, so their time layout can only use that (F332). */
  const drawnTimeSource = $derived(perspective === 'sources' ? 'ingested' : timelineTimeSource);

  // Keep labelFontSize and renderer in sync with settings (e.g. changed from settings page).
  // Only react to a REAL renderer-preference change. Re-running the expensive WebGL probe because
  // an unrelated setting changed made a label-size edit capable of stalling the graph.
  $effect(() => { const sz = settings().nodeLabelFontSize; if (sz != null) labelFontSize = sz; });
  let appliedPrefer2D = settings().prefer2D;
  $effect(() => {
    const p = settings().prefer2D;
    if (p != null && p !== appliedPrefer2D) {
      appliedPrefer2D = p;
      use2D = p;
      // A user explicitly choosing 3D gets a fresh capability check. The graph effect below owns
      // the check so this settings reaction itself stays cheap and cannot create a context while
      // the landing page is still empty.
      if (!p) webglChecked = false;
    }
  });

  // ── URL query param sync ──────────────────────────────────────────────────
  // Read initial view state from URL params (enables Shelly-recommended views
  // to be bookmarked and shared within the same browser/device).
  let cameraSpec = $state<CameraSpec | null>(null);

  /**
   * ONE PARSER FOR THE VIEW (F309, Matt 2026-11-25: "tie in story mode to any UI available filter and layout, with
   * query paramters"). Page load, links and story steps (story:view, through the Shelly bridge's `params`) all apply
   * the view through this, so anything the UI can show, a link and a story can show. Each parameter applies only
   * when present: a story step that names no filter leaves the filters as they are.
   */
  function applyViewParams(params: URLSearchParams, fromStory = false) {
    // ONE PARSE (F309.1): every registered parameter is read from the registry's validated
    // object instead of params.get(...). The legacy 'provenance' alias and the layout=map value
    // are the registry's now, so the hand-maintained whitelist this function used to carry is
    // gone; what stays is each side effect's condition, exactly as it was.
    const v = parseViewParams(params);
    if (v.perspective === 'sources') switchPerspective('sources');
    if (params.has('make')) making = isOutput(v.make) ? v.make : null;
    if (typeof v.layout === 'string') layout = v.layout as typeof layout;
    // The old gate was PRESENCE, not value: a story step that names no interactive leaves the
    // toggle as it is. parseViewParams collapses an absent flag to false, so the presence check
    // stays on the raw params.
    if (params.has('interactive')) interactive = v.interactive === true;
    // Someone who asked their device for less motion is not surprised by it from a link; the switch still works.
    if (params.has('physics')) physics = v.physics === true && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (v.layout === 'compare') { compareA = (v.a as string | undefined) ?? null; compareB = (v.b as string | undefined) ?? null; }
    // shelly=learn|chat|explore opens Shelly on that tab (Matt, 2026-11-25: "auto open Shelly"); an open panel is left
    // where the reader has it.
    const shellyTab = shellyTabParam(typeof v.shelly === 'string' ? v.shelly : null);
    if (shellyTab && !shellyChatOpen()) openShellyOn(shellyTab);
    const sel = v.sel;
    // An empty sel= clears the selection (a story step that selects nothing starts clean, F309).
    if (typeof sel === 'string') { selected = sel === '' ? null : sel; storySelection = fromStory && selected !== null; }
    if (Array.isArray(v.f) && v.f.length > 0) activeFilters = new Set(v.f as GraphFilter[]);
    // F223.11: ?focus=<option id>&cite=<fact ids> lights one proposal option (see focusOption).
    focusOptionId = typeof v.focus === 'string' ? v.focus : null;
    focusCited = Array.isArray(v.cite) ? v.cite : [];
    if (Array.isArray(v.src) && v.src.length > 0) selectedSources = new Set(v.src);
    if (Array.isArray(v.types) && v.types.length > 0) selectedTypes = new Set(v.types);
    const d = v.detail;
    if (typeof d === 'string' && DETAIL_LEVELS.some((l) => l.id === d)) detailLevel = d as DetailId;
    // ?cam=iso | top | side | front | "az,el[,dist]" — aims the 3D camera. Absent keeps the
    // historical straight-on view, so every existing screenshot baseline is unaffected.
    // Exists so visual tests can shoot from an angle that can actually SEE the z axis
    // (revealsDepth in camera-presets.ts); a head-on camera cannot.
    cameraSpec = parseCameraSpec(typeof v.cam === 'string' ? v.cam : null);
    // F309: the spotlight a story makes (lit entities, the rest dimmed) is a parameter too, so a link can make one.
    if (Array.isArray(v.lit)) setSpotlightKeys(v.lit);
    // F309.2: several selected at once (Ctrl/Cmd-click) travel as `sels`, distinct from the single selection `sel`.
    if (Array.isArray(v.sels)) multiSelected = new Set(v.sels);
  }

  onMount(async () => {
    // SvelteKit 3 types $app/state's page.url.searchParams as ReadonlyURLSearchParams (set/append/
    // delete/sort removed), so a MUTABLE copy is rebuilt from the string before it is handed on.
    applyViewParams(new URLSearchParams(page.url.searchParams.toString()));

    const s = await getSettings();
    if (s.nodeLabelFontSize != null) labelFontSize = s.nodeLabelFontSize;

  });

  /*
   * THE SHELLY TIP WAITS FOR A GRAPH (Matt, 2026-09-18: "Shelly should be relevant in graph view,
   * as with most notifications").
   *
   * It used to fire from onMount, so a first-time visitor met it on the LANDING page — an
   * interruption sitting above the logo, offering "a guided tour of your graph" before they had a
   * graph, or any idea what Shelly was. It is the first thing 140k LinkedIn impressions' worth of
   * traffic saw. A notification that arrives before the thing it refers to is not onboarding, it
   * is noise, and it trains people to dismiss the next one.
   *
   * `oneTime` already dedupes by id, so re-running as the graph loads is harmless; untrack keeps
   * the push from making notification state a dependency of this effect.
   */
  // Once Shelly has been open (opened by a link, by a story, or by hand), the tip that introduces her is moot.
  let shellyMet = false;
  $effect(() => {
    if (shellyChatOpen()) { shellyMet = true; untrack(() => dismissNotification('tip-shelly-explore')); return; }
    if (showingLanding || shellyMet) return;
    untrack(() => {
      pushNotification({
        id: 'tip-shelly-explore',
        type: 'info',
        oneTime: true,
        title: 'Meet Shelly',
        body: !aiOn('chat') ? 'Guides and stories for finding your way around.' : 'Ask questions, add knowledge, or take a guided tour of your graph.',
        action: { label: !aiOn('chat') ? 'Open Shelly' : 'Open Shelly chat', onclick: () => setShellyChatOpen(true) }
      });
    });
  });

  /** Above this many things, slowness is offered the hubs filter as well as 2D. A suggestion, never a cap. */
  const HUBS_SUGGEST_ENTITIES = 150;
  // Push a notification when 3D performance is poor
  $effect(() => {
    const shouldShow = shouldSuggest2D() && !use2D && webglAvailable;
    const fps = currentFps();
    const hasOverrides = glbOverrides().size > 0;
    // untrack: notification state must not become a reactive dependency here
    untrack(() => {
      if (shouldShow) {
        pushNotification({
          id: 'perf-3d',
          type: 'warn',
          title: `${fps} fps — 3D is slow`,
          body: hasOverrides
            ? 'Removing custom 3D models may help.'
            : 'Consider switching to 2D for better performance.',
          ondismiss: dismissPerfSuggestion,
          action: { label: 'Switch to 2D', onclick: () => { use2D = true; resetPerfMonitor(); dismissNotification('perf-3d'); updateSettings({ prefer2D: true }); } }
        });
        // A big canvas is slow in either renderer, so offer the filter that draws less, not only the
        // cheaper renderer. Hubs are the most connected things; the detail control brings the rest back.
        if (!detail.hubsOnly && canvasProjection.entities.size > HUBS_SUGGEST_ENTITIES) {
          pushNotification({
            id: 'perf-hubs',
            type: 'info',
            title: `${canvasProjection.entities.size} things on the canvas`,
            body: 'Show only the most connected ones? The detail control in view settings brings the rest back.',
            action: { label: 'Show hubs only', onclick: () => { detailLevel = 'hubs'; resetPerfMonitor(); dismissNotification('perf-hubs'); } },
          });
        }
      } else {
        dismissNotification('perf-3d');
        dismissNotification('perf-hubs');
      }
    });
  });


  // Sync view state → URL whenever it changes (replaceState: no history entry)
  $effect(() => {
    /*
     * Start from the CURRENT params, not an empty set. Rebuilding from scratch dropped every
     * param this block does not itself write — `?kb=` above all, which names the graph being
     * looked at. Opening a link to a specific graph and then touching any view control silently
     * rewrote the URL to one that no longer said which graph it was.
     *
     * READ IT UNTRACKED. `replaceState` below updates `page.url`, so reading the store's params
     * reactively made this effect its own trigger: write URL -> store changes -> effect reruns ->
     * write URL. The graph still painted, so it did not look like a loop — it looked like a hang.
     * Caught by the deploy gate ("docs graph never laid out nodes") and measured at a 42,868 ms
     * frame by `perf-crawl --clicks` on the "Getting started" button. Bisected to this hunk.
     *
     * The current params are an INPUT to the write, never a reason to write again.
     */
    // Start from the address as it IS, not the page store: the story player writes step= too, and a
    // write built from a stale address drops it (story-walk e2e, CI on #688, 2026-11-25). In SvelteKit 3
    // replaceState is async, so the address is read inside updateQuery, after every earlier write has
    // landed (CI run 48483797687, 2026-12-10); see $lib/view-state/url-writer.
    // F309.1: the page hands its state to the registry as ONE object and writeViewParams applies
    // the rules the write/delete branches used to carry inline. Each of these must DELETE when
    // empty: rebuilding from scratch got that for free, carrying the existing params forward does
    // not, and a filter param left behind after the filter is cleared would reapply it on the next
    // load. The registry's defaults do the same deletion: 'force' layout, 'detailed' detail and
    // the 'statements' perspective stay out of the URL by themselves.
    // F309: the spotlight and a multi-selection travel in the URL like every other part of the view.
    const litKeys = shellySpotlight();
    const values: ViewParamValues = {
      perspective,
      layout,
      interactive: interactiveOn,
      physics: physicsOn,
      // The compare layout's two provenances travel in the URL (F306.2), and only while it is
      // on — and only together: the old writer deleted both unless BOTH were present.
      a: layout === 'compare' && compareA && compareB ? compareA : undefined,
      b: layout === 'compare' && compareA && compareB ? compareB : undefined,
      sel: selected ?? undefined,
      f: activeFilters.size > 0 ? [...activeFilters] : undefined,
      focus: focusOptionId || undefined,
      cite: focusOptionId && focusCited.length > 0 ? focusCited : undefined,
      src: selectedSources.size > 0 ? [...selectedSources] : undefined,
      types: selectedTypes.size > 0 ? [...selectedTypes] : undefined,
      detail: detailLevel,
      lit: litKeys.length > 0 ? litKeys : undefined,
      sels: multiSelected.size > 0 ? [...multiSelected] : undefined,
      make: making ?? undefined,
    };
    const graphPerspective = perspective;
    // view= lives outside this effect (the Saved view select writes it; the saved-view state reads it);
    // carry it through from the address so the registry's whole-state delete does not drop it.
    void updateQuery((params) => writeViewParams({ ...values, view: params.get('view') ?? undefined }, params),
      () => ({ ...page.state, graphPerspective }));
  });
  // Auto-populate nodeOrder when switching to order layout
  $effect(() => {
    if (layout === 'order' && nodeOrder.length === 0 && allNodes.size > 0) {
      // Seed order: sort by degree (highest-connected first), then alphabetical
      const sorted = [...allNodes].sort((a, b) => {
        const da = nodeDegrees.get(a) ?? 0, db = nodeDegrees.get(b) ?? 0;
        if (db !== da) return db - da;
        return a.localeCompare(b);
      });
      nodeOrder = sorted;
    }
  });

  let showMergeUI = $state(false);
  let showMergeReview = $state(false);
  let showRelationUI = $state(false);
  let mergeTarget = $state('');
  let showSourceFilter = $state(false);
  let showTypeFilter = $state(false);
  // Compact viewports show the filter/layout overlay as a bottom sheet behind a
  // FAB (it's an always-on panel on desktop, which would block the graph on a
  // phone). Desktop keeps the SnapPanel always open. (F36 phase 2b)
  let filterSheetOpen = $state(false);
  /** Show shared literal values ("production", "high") as category nodes. Unique literals
   *  are NEVER nodes — they are attributes (F83). */
  let showCategoryNodes = $state(true);

  // DETAIL — a hierarchy of how much of the graph to draw, coarsest at the top.
  //
  // Matt, 2026-08-28: "very cluttered with just a few notes to review... a filter set to detailed
  // (above log), and allow users to select higher levels, up to Hubs as highest."
  //
  // Measured across 26 graphs, 73.4% of all facts classify as record or log, and the capture path
  // mints provenance edges faster than it mints anything a person would open. So DETAILED IS THE
  // DEFAULT and logs are hidden until asked for — the opposite of this control's first draft,
  // which defaulted to drawing everything on the theory that hiding by default is dishonest. It
  // is not dishonest when the count of what is hidden is on screen beside the control; it is just
  // legible. `all` is one click away and says exactly what it costs.
  //
  // HUBS IS THE TOP RUNG, not a separate filter: the ladder is one question asked at six
  // magnifications — how much structure do I want to see at once — and "only the nodes holding
  // this graph together" is the coarsest honest answer to it.
  type DetailId = 'all' | 'detailed' | 'evidence' | 'judgments' | 'decisions' | 'hubs';
  const DETAIL_LEVELS: {
    id: DetailId; label: string; floor: Altitude | null; hubsOnly?: boolean; title: string;
  }[] = [
    { id: 'all', label: 'all', floor: null,
      title: 'Everything, including logs — timestamps, provenance, "this happened" facts — and its own identity-and-settings record' },
    { id: 'detailed', label: 'detailed', floor: 'record',
      title: 'Above logs. Records and up: file links, provenance, types — the default' },
    { id: 'evidence', label: 'evidence', floor: 'evidence',
      title: 'Measurements and up — drops mechanical records a script settles' },
    { id: 'judgments', label: 'judgments', floor: 'judgment',
      title: 'Verdicts no check can settle, and the decisions above them' },
    { id: 'decisions', label: 'decisions', floor: 'decision',
      title: 'Only facts that foreclose options' },
    { id: 'hubs', label: 'hubs', floor: 'record', hubsOnly: true,
      title: 'Only the nodes holding this graph together, and how they connect to each other' },
  ];

  let detailLevel = $state<DetailId>('detailed');
  /**
   * Layout options as data, so LAYOUT and DETAIL can render as two matching dropdowns.
   *
   * Matt, 2026-08-28, twice: the detail control belongs beside layout, and "Layout should also be
   * dropdown". Eight chips wrapping over three lines were pushing detail onto its own row below,
   * which is why it kept reading as a separate thing no matter which group it lived in. Two
   * selects side by side is the shape that actually says "these are the same kind of control".
   *
   * `available` keeps the conditional options honest: clustering by source is meaningless with one
   * source, and by type with no types.
   */
  const LAYOUTS: { value: typeof layout; label: string; title: string; available?: () => boolean; blocked?: () => string | null }[] = [
    { value: 'force', label: 'free', title: 'Free force layout — nodes repel, links pull them together' },
    { value: 'focus', label: 'focus', title: 'Focus the selected node and its neighbours; push the rest away' },
    { value: 'source', label: 'source', title: 'Cluster nodes by the source they came from',
      available: () => sources().filter((s) => s.kind !== 'analysis').length > 1 },
    { value: 'type', label: 'type', title: 'Cluster nodes by entity type',
      available: () => activeEntityTypes.length > 0 },
    { value: 'hub', label: 'hub', title: 'Pull the most-connected hubs toward the centre' },
    { value: 'timeline', label: 'time', title: 'Lay nodes out left-to-right on a timeline by date' },
    // value stays "order" (URL/state); label is "arrange" so it is not confused with structural
    // hnav ordering — this is a manual drag grid.
    { value: 'order', label: 'arrange', title: 'Hand-arrange nodes on a grid — drag to reorder' },
    { value: 'hierarchy', label: 'tree', title: 'Hierarchical tree — prerequisites above, from skos:broader and kpred:depends-on' },
    // OFFERED ONLY WHEN THE GRAPH HAS SOMETHING TO PLACE. Most graphs hold no coordinates at all,
    // and a map layout that opens empty reads as a broken feature rather than as an absent fact.
    // The same `available` gate already hides 'source' and 'type' for the same reason.
    // ALWAYS OFFERED, never silently absent: with fewer than two provenances the menu item says so
    // (see `blocked`) rather than opening an empty layout.
    { value: 'compare', label: 'compare', title: 'A comparison as a venn diagram: only the first on the left, only the second on the right, what both hold in the middle',
      available: () => perspective === 'statements',
      blocked: () => (compareSources.length < 2 ? `needs two documents (only ${compareSources.length} here)` : null) },
    { value: 'map', label: 'map', title: 'On a map, by latitude and longitude. What has no place is listed beside it.',
      available: () => statedCoordinates(statements()).size > 0 },
  ];
  const availableLayouts = $derived(LAYOUTS.filter((l) => l.available?.() ?? true));

  // ── Compare layout (F306.2) ────────────────────────────────────────────────────
  /** Provenances that hold at least one live statement in the knowledge base, oldest first. */
  const compareSources = $derived.by(() => {
    const held = new Set(visible.map((st) => st.sourceId));
    return sources().filter((src) => src.kind !== 'analysis' && held.has(src.id)).sort((x, y) => x.ingestedAt - y.ingestedAt);
  });
  const compareReady = $derived(
    layout === 'compare' && perspective === 'statements' && !!compareA && !!compareB && compareA !== compareB
      && compareSources.some((src) => src.id === compareA) && compareSources.some((src) => src.id === compareB),
  );
  // Opening the layout without (valid) provenances picks the two oldest, so it never opens empty when it can draw.
  $effect(() => {
    if (layout !== 'compare' || compareSources.length < 2) return;
    const ids = compareSources.map((src) => src.id);
    if (compareA && compareB && compareA !== compareB && ids.includes(compareA) && ids.includes(compareB)) return;
    compareA = ids.includes(compareA ?? '') ? compareA : ids.find((id) => id !== compareB) ?? ids[0];
    compareB = ids.includes(compareB ?? '') && compareB !== compareA ? compareB : ids.find((id) => id !== compareA) ?? ids[1];
  });
  let compareModel = $state<CompareModel | null>(null);
  let compareToken = 0;
  /** Matching by meaning loads the embedding model; until it is on the device (or asked for) only identical statements are shared. */
  let compareByMeaning = $state(false);
  $effect(() => {
    if (!compareReady) { compareModel = null; return; }
    const stmts = visible, a = compareA!, b = compareB!, asked = compareByMeaning;
    const token = ++compareToken;
    (async () => {
      let embed: typeof embedMany | undefined;
      try { if (asked || (await isEmbedderReady())) embed = embedMany; } catch { embed = undefined; }
      let model: CompareModel;
      try { model = await computeCompare(stmts, a, b, { embedMany: embed }); }
      catch { model = await computeCompare(stmts, a, b); } // a refused or failed model: identical statements only, and the legend says so
      if (token === compareToken) compareModel = model;
    })();
  });
  const sourceTitle = (id: string | null) => {
    const t = sources().find((src) => src.id === id)?.title ?? id ?? '';
    return t.length > 28 ? `${t.slice(0, 27)}…` : t;
  };
  const compareView = $derived.by((): CompareView | null => compareReady && compareModel
    ? { model: compareModel, colors: resolveCompareColors(settings().compareColors), titleA: sourceTitle(compareA), titleB: sourceTitle(compareB) } : null);
  /** The layout the renderers draw: 'compare' only once there is something to draw, otherwise the free layout. */
  /** A link or a story can ask for the map where nothing has a place; an empty map would be a blank screen, so the free layout is drawn. */
  const onMap = $derived(layout === 'map' && statedCoordinates(statements()).size > 0);
  /** A map is flat: the 3D view has no map, so choosing one always draws it in 2D (the person's own 2D/3D choice is kept). */
  const flat = $derived(use2D || !webglAvailable || onMap || (interactive && layout === 'force' && perspective === 'statements'));
  /** There is no 3D map, so asking for 3D leaves it. */
  function leaveFlat() { use2D = false; interactive = false; if (layout === 'map') layout = 'force'; void updateSettings({ prefer2D: false }); }
  const drawnLayout = $derived((layout === 'compare' && !compareView) || (layout === 'map' && !onMap) ? 'force' : layout);
  /**
   * F285.1: interactive mode is a view of the free layout, in the 2D view, over the facts (not the
   * provenance view). It enters from the free layout and stays in it: toggling it changes what is
   * shown, never where anything is. From the 3D view, turning it on draws in 2D; turning it off goes back.
   */
  const interactiveAvailable = $derived(drawnLayout === 'force' && perspective === 'statements');
  const interactiveOn = $derived(interactive && interactiveAvailable);
  const physicsOn = $derived(physics && interactiveOn);
  const compareLegendRows = $derived(compareView ? compareLegend(compareView.model, { a: compareView.titleA, b: compareView.titleB }, compareView.colors) : []);
  // Chip + popover, matching the previews control. Matt, 2026-08-28: "I like the previews dropdown
  // styling much better than the new ones on graph view." A bare <select> inherits the browser's
  // widget and reads as foreign against an overlay built entirely from chips — and it was the
  // thing stretching to fill its row. The chip sizes to its own label by construction.
  let showLayoutMenu = $state(false);
  let showDetailMenu = $state(false);
  /**
   * Which nodes are ALLOWED to be hubs (Matt, 2026-08-28: "In type settings we 'allow hub
   * classification'. By default files and log types are not able to become hubs").
   *
   * This is the TYPE gate. It is the second of two: graph-view.ts independently refuses hub
   * status to any node whose every edge is a record or a log, which is what actually catches a
   * dictated note — captured note entities carry no rdf:type at all, so a type gate alone would
   * never have seen them.
   */
  const hubEligible = $derived.by(() => {
    const types = typeMap();
    const typeOf = new Map<string, string>();
    for (const st of visible) {
      if (st.p.value === RDF_TYPE && st.s.kind === 'iri' && st.o.kind === 'iri') {
        typeOf.set(termKey(st.s), st.o.value);
      }
    }
    return (nodeKey: string) => {
      const iri = typeOf.get(nodeKey);
      if (!iri) return true;            // untyped nodes are handled by the substantive-degree rule
      return types.get(iri)?.allowHub !== false;
    };
  });

  const detail = $derived(DETAIL_LEVELS.find((d) => d.id === detailLevel) ?? DETAIL_LEVELS[1]);

  // Build a set of subject IRIs matching the selected entity types
  const typedSubjects = $derived.by(() => {
    if (selectedTypes.size === 0) return null;
    const all = statements();
    const subjects = new Set<string>();
    for (const st of all) {
      if (st.p.value === RDF_TYPE && selectedTypes.has(st.o.value)) {
        subjects.add(st.s.value);
      }
    }
    return subjects;
  });

  // A FILTER IS A LENS, NOT A DELETION.
  //
  // `visible` is the graph's TOPOLOGY: every statement that is part of the graph at all.
  // Only structural exclusions are dropped here — rejected/superseded facts and meta
  // predicates are not "filtered out", they are not graph content in the first place.
  //
  // User filters do NOT belong in this set. They used to be: each active filter spliced
  // statements out of the array before buildGraphView, so the filtered nodes never reached
  // the force simulation. Two things followed, both bad. The layout JUMPED — d3 re-solves a
  // different graph, so the node you were looking at moved, and the shape you had learned
  // was gone. And filtering to zero matches emptied `visible` entirely, which tripped the
  // `visible.length === 0` branch below and drew the MARKETING LANDING PAGE over the user's
  // own graph.
  //
  // Filters now resolve to a set of matching node KEYS (see filterMatch) and the graph dims
  // the rest to 0.18 alpha — present, still pulling on their neighbours, just quiet. The
  // hubs/islands/leaps filters already worked this way; the status/source/type ones did not.
  // Now there is one mechanism.
  const visible = $derived.by(() =>
    perspective === 'sources' ? sourceScene?.statements ?? [] : statements().filter((s) =>
      s.status !== 'rejected' &&
      s.status !== 'superseded' &&
      !GRAPH_EXCLUDED_PREDICATES.has(s.p.value)
    )
  );
  /*
   * ONE ANSWER TO "IS THE LANDING ON SCREEN", because two answers drifted apart the day ?welcome
   * shipped. The graph chrome was gated on `visible.length > 0` with the comment "hidden on
   * landing page (no nodes yet)" — true only while the landing implied an empty graph. ?welcome
   * broke that assumption immediately: the filter panel rendered over the marketing page, because
   * there WERE nodes, just nothing showing them. Every surface that means "the landing is up" now
   * reads this instead of re-deriving it.
   */
  const showingLanding = $derived(showWelcome || (visible.length === 0 && perspective !== 'sources'));

  /*
   * NOT THE SAME THING AS THE LANDING, and conflating them broke the source picker.
   *
   * In the sources perspective with nothing picked yet, `visible.length === 0` is also true — but
   * that is a legitimate GRAPH state ("choose up to five sources"), not the marketing page. The
   * first version of showingLanding lumped them together, which would have hidden SourcesExplorer
   * exactly when a user needed it to pick their first source.
   */
  const showingSourcesEmpty = $derived(!showWelcome && perspective === 'sources' && visible.length === 0);
  // The landing is a page for someone who has not started yet, so it is the one place a
  // notification cannot be about anything they did. Deferred while it shows — see the note on
  // setNotificationsSuppressed — and released the moment there is a graph.
  $effect(() => {
    setNotificationsSuppressed(showingLanding || making !== null);
  });

  // Run before the graph branch updates, so a 3D graph does not mount a throwaway 2D canvas first.
  // No graph means no context allocation; once facts arrive, the saved renderer preference is
  // authoritative and the capability probe runs exactly once when 3D is requested.
  $effect.pre(() => {
    if (showingLanding || use2D || webglChecked) return;
    webglChecked = true;
    webglAvailable = checkWebGL();
  });
  $effect(() => {
    if (showingLanding || use2D || !webglAvailable) graph3DReady = false;
  });

  /** The option shown on the canvas (F223.11), or null. Computed from the same facts the canvas draws. */
  const optionFocus = $derived<OptionFocus | null>(
    focusOptionId ? focusOption(visible, focusOptionId, { citations: focusCited }) : null,
  );
  /**
   * Fact ids that pass every fact-level filter, so the canvas lights an EDGE only when its own
   * fact matches (F223.11). null = no fact-level filter: nothing is dimmed on that account.
   */
  // F292.2: while a story step lights markers, an edge is lit when it touches one of them (no layout change).
  const spotlightKeys = $derived(new Set(shellySpotlight()));
  /**
   * TITLES WITHOUT HOVER (Matt, 2026-11-25: "when we highlight we should be showing title without the need for
   * hover"): lit entities and multi-selected ones are always labelled, exempt from overlap culling, in 2D and 3D, alongside
   * the source labels the sources perspective already pins.
   */
  const labelPriority = $derived.by(() => {
    const keys = new Set<string>(sourceLabels ?? []);
    for (const k of spotlightKeys) keys.add(k);
    for (const k of multiSelected) keys.add(k);
    return keys.size > 0 ? keys : null;
  });
  const litStatementIds = $derived.by(() => {
    const status = [...activeFilters].some((f) => f === 'confirmed' || f === 'pending' || f === 'proposed' || f === 'questions');
    const spot = spotlightKeys.size > 0;
    if (!status && !optionFocus && !spot) return null;
    const ids = new Set<string>();
    for (const s of visible) {
      if (spot) { const [a, b] = statementNodeKeys(s); if (!spotlightKeys.has(a) && !spotlightKeys.has(b)) continue; }
      if (status && !passesStandingFilters(s, activeFilters)) continue;
      if (optionFocus && !optionFocus.lit.has(s.id)) continue;
      if (nodeSetMatch) { const [a, b] = statementNodeKeys(s); if (!nodeSetMatch.has(a) || !nodeSetMatch.has(b)) continue; }
      ids.add(s.id);
    }
    return ids;
  });
  const quietStatementIds = $derived(optionFocus ? optionFocus.quiet : null);

  /**
   * Statement-level filters (status · source · entity type · no-source · no-type), resolved
   * to the node keys they keep. A node is kept if ANY statement touching it passes every
   * active filter — the filters AND together, as they did when they were chained `.filter`s.
   *
   * null = no statement-level filter is active (everything matches; nothing to dim).
   */
  const filterMatch = $derived.by(() => {
    const wantStatus = [...activeFilters].some((f) => f === 'confirmed' || f === 'pending' || f === 'proposed' || f === 'questions');
    const wantFocus = optionFocus !== null;
    const wantSource = selectedSources.size > 0;
    const wantType = typedSubjects !== null;
    const wantNoSource = activeFilters.has('no-source');
    const wantNoType = activeFilters.has('no-type');
    if (!wantStatus && !wantFocus && !wantSource && !wantType && !wantNoSource && !wantNoType) return null;

    const keys = new Set<string>();
    for (const s of visible) {
      if (wantStatus && !passesStandingFilters(s, activeFilters)) continue;
      if (wantFocus && !optionFocus!.lit.has(s.id) && !optionFocus!.quiet.has(s.id)) continue;
      if (wantSource && !selectedSources.has(s.sourceId)) continue;
      if (wantNoSource && s.sourceId !== 'manual') continue;
      if (wantType && !(typedSubjects!.has(s.s.value) || typedSubjects!.has(s.o.value))) continue;
      if (
        wantNoType &&
        !(
          (s.s.kind === 'iri' && untypedSubjectIris.has(s.s.value)) ||
          (s.o.kind === 'iri' && untypedSubjectIris.has(s.o.value))
        )
      )
        continue;
      // A question's missing end is its own marker (F223.9), so it is matched under its own key.
      for (const k of statementNodeKeys(s)) keys.add(k);
    }
    return keys;
  });

  // F83 graph legibility: LITERALS ARE ATTRIBUTES, NOT NODES — unless they are shared.
  //
  // Every object used to become a node, so a 265-character kpred:description became one.
  // The roadmap has 1,888 triples but only 233 real entities, and it was rendering as
  // ~1,234 nodes — most of them dangling walls of text. Unusable on a phone, and the
  // roadmap is the first graph anyone opens.
  //
  // A literal earns a node by being SHARED ("production", 53 features — a real category).
  // A value that appears once connects nothing; it belongs in the node panel, not on the
  // canvas. Nodes: 1,234 -> 271, and every one of them means something.
  //
  // The altitude floor rides HERE rather than in `visible` on purpose. Splicing statements out
  // of `visible` is the mistake documented above: it empties the topology, and an empty
  // `visible` draws the marketing landing page over the user's own graph.
  const activeSpaceView = $derived(settings().researchViews?.find(v => v.id === page.url.searchParams.get('view')));
  // NO GENERIC CAP (Matt, 2026-10-27: "a generic load limit is not effective"). A saved view narrows
  // the canvas to what it names; otherwise everything the filters allow is drawn, and when that is
  // slow the performance notice below offers the hubs filter, which the reader can see and undo.
  const canvasProjection = $derived(projectSpaceView(visible, {
    view: activeSpaceView, limit: 0,
    focus: selected?.startsWith('i:') ? selected.slice(2) : undefined,
  }));
  const graphView = $derived(
    buildGraphView(perspective === 'sources' ? visible : canvasProjection.statements, {
      categoryNodes: showCategoryNodes,
      minAltitude: perspective === 'sources' ? undefined : detail.floor ?? undefined,
      spaceMetadata: detailLevel === 'all',
    }),
  );


  // The hubs rung, applied AFTER the altitude floor. It reads `graphView.edges` rather than
  // `drawn` deliberately: `nodeDegrees` is built from `drawn`, so deriving the rung's hub set
  // from `drawn` would close a cycle.
  const detailHubKeys = $derived(detail.hubsOnly ? hubNodeKeys(graphView.edges, hubLimit, { eligible: hubEligible }) : []);

  /** Statements the canvas actually draws. */
  const drawn = $derived(
    perspective === 'sources' ? sourceScene?.edges ?? [] : detail.hubsOnly ? hubOnlyEdges(graphView.edges, detailHubKeys) : graphView.edges,
  );

  /** Distinct entities at the drawn edges' ends — what the canvas itself drew, independent of how many labels a renderer chose to hide. */
  const drawnEntityCount = $derived.by(() => {
    const shown = new Set<string>();
    for (const e of drawn) { shown.add(termKey(e.s)); shown.add(termKey(e.o)); }
    return shown.size;
  });

  /** Everything the detail ladder took off the canvas — the floor AND the hubs rung. */
  const detailHidden = $derived.by(() => {
    const shown = new Set<string>();
    for (const e of drawn) { shown.add(termKey(e.s)); shown.add(termKey(e.o)); }
    let extraNodes = 0;
    const beforeRung = new Set<string>();
    for (const e of graphView.edges) { beforeRung.add(termKey(e.s)); beforeRung.add(termKey(e.o)); }
    for (const key of beforeRung) if (!shown.has(key)) extraNodes++;
    return {
      statements: graphView.hidden.statements + (graphView.edges.length - drawn.length),
      nodes: graphView.hidden.nodes + extraNodes,
    };
  });
  /** Literal facts that belong to a node rather than the canvas (node panel reads these). */
  const nodeAttributes = $derived(graphView.attributes);

  // ── Context-aware view suggestions (F85) ───────────────────────────────────
  //
  // Offer the right force/filter for what is ACTUALLY on screen — "47 of these facts carry
  // dates spanning 8 months; want a timeline?" — and say nothing otherwise.
  //
  // A suggestion must be EARNED BY THE DATA. An unearned one is corrosive: it teaches the
  // user to ignore the suggester, and then the one good suggestion goes unread with all the
  // rest. So: at most ONE at a time, it carries its evidence, and it is one-time
  // dismissable. A menu of five things to try is not help, it is homework.
  let suggestedId = $state<string | null>(null);

  $effect(() => {
    const suggestion = bestSuggestion({
      visible: drawn,
      nodeCount: allNodes.size,
      layout,
      selectedTypes,
      sourceCount: selectedSources.size || new Set(drawn.map((s) => s.sourceId)).size,
    });

    if (!suggestion || suggestion.id === suggestedId) return;
    suggestedId = suggestion.id;

    pushNotification({
      id: `view-suggestion:${suggestion.id}`,
      type: 'info',
      title: suggestion.headline,
      body: suggestion.evidence,          // the evidence is SHOWN, never implied
      oneTime: true,                       // dismissed once = never nagged again
      action: {
        label: 'apply',
        onclick: () => {
          if (suggestion.adjust.layout) layout = suggestion.adjust.layout;
          if (suggestion.adjust.filters) activeFilters = new Set(suggestion.adjust.filters);
          dismissNotification(`view-suggestion:${suggestion.id}`);
        },
      },
    });
  });

  // Compute node degrees and build adjacency
  const { nodeDegrees, adjacency, allNodes } = $derived.by(() => {
    const degrees = new Map<string, number>();
    const adj = new Map<string, Set<string>>();
    const nodes = new Set<string>();

    for (const st of drawn) {
      const sk = termKey(st.s);
      const ok = termKey(st.o);

      degrees.set(sk, (degrees.get(sk) ?? 0) + 1);
      degrees.set(ok, (degrees.get(ok) ?? 0) + 1);

      nodes.add(sk);
      nodes.add(ok);

      if (!adj.has(sk)) adj.set(sk, new Set());
      if (!adj.has(ok)) adj.set(ok, new Set());
      adj.get(sk)!.add(ok);
      adj.get(ok)!.add(sk);
    }

    return { nodeDegrees: degrees, adjacency: adj, allNodes: nodes };
  });

  // Find connected components using BFS
  // kb:dichotomy — entities that say drastically different things about themselves. A CONFLICT
  // to fix before merge, or a natural dichotomy (was sales, now technical) to preserve through
  // one. Filterable like hubs/islands because these tensions are where review pays off most.
  const dichotomyList = $derived(findDichotomies(visible));
  const dichotomyKeys = $derived([...new Set(dichotomyList.map((d) => d.key))]);
  const conflictCount = $derived(dichotomyList.filter((d) => d.kind === 'conflict').length);

  const islandNodes = $derived.by(() => {
    const smallComponentNodes = new Set<string>();

    // Shared traversal (rdf/n-hop.ts). allNodes is passed explicitly because an isolated
    // node has no adjacency entry and would otherwise vanish — and isolated nodes are
    // exactly what this filter exists to surface.
    for (const component of connectedComponents(adjacency, allNodes)) {
      if (component.size <= 3) {
        component.forEach((n) => smallComponentNodes.add(n));
      }
    }

    return Array.from(smallComponentNodes);
  });

  // Hub threshold: median degree × 2 or 3, whichever is higher — only truly connected nodes qualify
  // Same rule as the depth ladder's top rung — one definition, in rdf/graph-view.ts.
  const hubs = $derived(hubNodeKeys(drawn, hubLimit, { eligible: hubEligible }));

  // All entity IRIs (subjects + non-type-definition objects) in the confirmed KB
  // that have no rdf:type statement. Includes entities that only appear as objects.
  const untypedSubjectIris = $derived.by(() => {
    const stmts = statements().filter(s => s.status === 'confirmed' || s.status === 'refined');
    const allEntityIris = new Set<string>();
    const typedIris = new Set<string>();    // have an rdf:type as subject
    const typeDefIris = new Set<string>(); // appear as object of rdf:type → are type IRIs, not entities
    for (const st of stmts) {
      if (st.s.kind === 'iri') allEntityIris.add(st.s.value);
      if (st.o.kind === 'iri') {
        if (st.p.value === RDF_TYPE) typeDefIris.add(st.o.value);
        else allEntityIris.add(st.o.value);
      }
      if (st.p.value === RDF_TYPE && st.s.kind === 'iri') typedIris.add(st.s.value);
    }
    for (const iri of typeDefIris) allEntityIris.delete(iri);
    return new Set([...allEntityIris].filter(iri => !typedIris.has(iri)));
  });

  // Node keys for entities with leap targets (used for highlighting)
  const leapKeys = $derived([...leapNodeKeys(statements())]);

  // Selecting a SET node spotlights the set + its members (F65): the group lights
  // up, everything else dims — so a set is something you can see and act on.
  const selectedSetKeys = $derived.by(() => {
    if (!selected?.startsWith('i:')) return [] as string[];
    const iri = selected.slice(2);
    if (!isEntitySet(iri, statements())) return [];
    return [selected, ...setMembers(iri, statements()).map(m => `i:${m}`)];
  });

  /**
   * Node-set filters (hubs · islands · leaps): properties of a node, not of a statement.
   * UNIONed — "hubs + islands" asks for both kinds at once, which is how they have always
   * behaved. null = none active.
   */
  const nodeSetMatch = $derived.by(() => {
    if (!activeFilters.has('hubs') && !activeFilters.has('islands') && !activeFilters.has('leaps') && !activeFilters.has('dichotomy')) return null;
    return new Set(
      Array.from(activeFilters).flatMap((f) =>
        f === 'hubs' ? hubs : f === 'islands' ? islandNodes : f === 'leaps' ? leapKeys : f === 'dichotomy' ? dichotomyKeys : ([] as string[])
      )
    );
  });

  /**
   * Every node that survives the active filters. The two mechanisms AND together: asking for
   * "hubs" and "pending" means hubs that are pending, not hubs plus everything pending.
   *
   * null = no filter is active, so nothing is dimmed.
   */
  const matchedKeys = $derived.by(() => {
    if (filterMatch === null) return nodeSetMatch;
    if (nodeSetMatch === null) return filterMatch;
    return new Set([...filterMatch].filter((k) => nodeSetMatch.has(k)));
  });

  // Shared dim/highlight state — used by both the graph components and the label overlay.
  // Nothing here REMOVES a node: the unmatched keep their place in the force simulation and
  // render at 0.18 alpha, so the graph's shape holds still while you look through the lens.
  const dimMode = $derived(matchedKeys !== null || selectedSetKeys.length > 0 || shellySpotlight().length > 0);
  const highlightedSet = $derived(new Set([
    ...(matchedKeys ?? []),
    ...shellySpotlight(),
    ...selectedSetKeys
  ]));

  // Visible-accurate filter counts (exclude GRAPH_EXCLUDED_PREDICATES like the graph does)
  const visibleConfirmedCount = $derived(
    statements().filter(s =>
      (s.status === 'confirmed' || s.status === 'refined') &&
      !GRAPH_EXCLUDED_PREDICATES.has(s.p.value)
    ).length
  );
  // F223.9: counts by standing, for the legend and the proposed / questions chips.
  const visibleProposedCount = $derived(
    statements().filter(s => standingOf(s) === 'proposed' && !GRAPH_EXCLUDED_PREDICATES.has(s.p.value)).length
  );
  const visibleQuestionCount = $derived(
    statements().filter(s => standingOf(s) === 'question' && s.status !== 'rejected' && s.status !== 'superseded' && !GRAPH_EXCLUDED_PREDICATES.has(s.p.value)).length
  );
  const visiblePendingCount = $derived(
    statements().filter(s =>
      s.status === 'pending' &&
      !GRAPH_EXCLUDED_PREDICATES.has(s.p.value)
    ).length
  );

  // Statements that were added manually (no ingested source)
  const manualStatements = $derived(
    statements().filter(s =>
      (s.status === 'confirmed' || s.status === 'refined') && s.sourceId === 'manual'
    )
  );

  const selectedStatements = $derived(
    selected ? visible.filter((s) => termKey(s.s) === selected || termKey(s.o) === selected) : []
  );

  function toggleFilter(filter: GraphFilter) {
    if (activeFilters.has(filter)) {
      activeFilters.delete(filter);
    } else {
      activeFilters.add(filter);
    }
    activeFilters = new Set(activeFilters);
    selected = null;
  }

  function toggleSource(sourceId: string) {
    if (selectedSources.has(sourceId)) {
      selectedSources.delete(sourceId);
    } else {
      selectedSources.add(sourceId);
    }
    selectedSources = new Set(selectedSources);
  }

  function toggleType(iri: string) {
    if (selectedTypes.has(iri)) {
      selectedTypes.delete(iri);
    } else {
      selectedTypes.add(iri);
    }
    selectedTypes = new Set(selectedTypes);
    selected = null;
  }

  // Count entities per type (confirmed/refined only, consistent with untypedSubjectIris)
  const typeCounts = $derived.by(() => {
    const map = new Map<string, number>();
    for (const st of statements()) {
      if (st.p.value === RDF_TYPE && (st.status === 'confirmed' || st.status === 'refined')) {
        map.set(st.o.value, (map.get(st.o.value) ?? 0) + 1);
      }
    }
    return map;
  });

  // Only show type chips for types that actually appear in the KB
  const activeEntityTypes = $derived(
    allTypes().filter((t) => (typeCounts.get(t.iri) ?? 0) > 0)
  );

  // ── Data for RelationBuilder ──────────────────────────────────────────────

  /** All nodes currently visible: key (termKey), display label, raw IRI */
  const graphNodeList = $derived.by(() => {
    const map = new Map<string, { key: string; label: string; iri: string }>();
    for (const st of visible) {
      for (const term of [st.s, st.o]) {
        const k = termKey(term);
        if (map.has(k)) continue;
        const label = isIRI(term)
          ? (term.value.split('/').pop() ?? term.value)
          : isLit(term)
            ? term.value.slice(0, 48)
            : `_:${term.value}`;
        const iri = isIRI(term) ? term.value : k;
        map.set(k, { key: k, label, iri });
      }
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  });

  /** Unique predicate slug names from the visible graph */
  const existingPredicates = $derived.by(() => {
    const set = new Set<string>();
    for (const st of visible) {
      const slug = st.p.value.split('/').pop() ?? st.p.value;
      if (slug !== 'type') set.add(slug); // skip rdf:type
    }
    return [...set].sort();
  });

  /**
   * Each entity's own label (rdfs:label), so the detail panel says "Business card, back", not the IRI's tail
   * "dis-business-card-back" (seen in the site story, 2026-11-25). The label editor writes rdfs:label, and the heading
   * never read it back, so an edited label looked unsaved. The canvas already drew these names.
   */
  const entityLabels = $derived.by(() => {
    const m = new Map<string, string>();
    for (const st of statements()) {
      if (st.p.value !== 'http://www.w3.org/2000/01/rdf-schema#label' || st.s.kind !== 'iri' || st.o.kind !== 'literal') continue;
      if (st.status === 'rejected' || st.status === 'superseded') continue;
      if (!m.has(st.s.value) || st.status === 'confirmed') m.set(st.s.value, st.o.value);
    }
    return m;
  });

  // Decode a termKey into a human-readable short label
  function keyLabel(key: string): string {
    if (key.startsWith('i:')) {
      const iri = key.slice(2);
      return entityLabels.get(iri) ?? iri.split('/').pop() ?? iri;
    }
    if (key.startsWith('l:')) {
      // l:value|datatype|lang — take just the value part
      return key.slice(2).split('|')[0].slice(0, 48) || key;
    }
    if (key.startsWith('src:')) {
      const srcId = key.slice(4);
      const src = sources().find(s => s.id === srcId);
      return src?.title ?? srcId;
    }
    return key; // blank node
  }

  // Node details modal — shown for any layout when a node is selected
  const nodeDetails = $derived.by(() => {
    if (!selected) return null;
    const label = keyLabel(selected);

    // Source document node — show entities sourced from it
    if (selected.startsWith('src:')) {
      const srcId = selected.slice(4);
      const src = sources().find(s => s.id === srcId);
      const docType = allTypes().find(t => t.iri === 'urn:kbase:type/Document') ?? null;
      const srcStmts = visible.filter(s => s.sourceId === srcId);
      const entityIris = new Set<string>();
      for (const s of srcStmts) {
        if (s.s.kind === 'iri') entityIris.add(s.s.value);
      }
      const outgoing = [...entityIris].slice(0, 30).map(iri => ({
        predicate: 'sources',
        target: iri.split('/').pop() ?? iri,
        targetKey: `i:${iri}`,
        status: 'confirmed' as const
      }));
      return { label: src?.title ?? srcId, typeDef: docType, outgoing, incoming: [] };
    }

    const typeStmt = visible.find(s => termKey(s.s) === selected && s.p.value === RDF_TYPE);
    const typeDef = typeStmt ? allTypes().find(t => t.iri === typeStmt.o.value) ?? null : null;
    const outgoing = visible
      .filter(s => termKey(s.s) === selected && s.p.value !== RDF_TYPE)
      .map(s => ({
        predicate: s.p.value.split('/').pop() ?? s.p.value,
        target: s.o.kind === 'iri' ? (s.o.value.split('/').pop() ?? s.o.value) : s.o.value.slice(0, 48),
        targetKey: termKey(s.o),
        status: s.status
      }));
    const incoming = visible
      .filter(s => termKey(s.o) === selected)
      .map(s => ({
        predicate: s.p.value.split('/').pop() ?? s.p.value,
        source: s.s.kind === 'iri' ? (s.s.value.split('/').pop() ?? s.s.value) : s.s.value.slice(0, 48),
        sourceKey: termKey(s.s),
        status: s.status
      }));

    return { label, typeDef, outgoing, incoming };
  });

  // Use all current claims touching the node, independent of graph filters and connection limits.
  // The Sources index supplies the same deduplicated IDs, labels and missing-metadata fallbacks.
  const nodeSources = $derived.by(() => {
    if (perspective !== 'statements' || !selected || selected.startsWith('src:')) return [];
    const related = statements().filter((s) =>
      s.status !== 'rejected' && s.status !== 'superseded' &&
      (termKey(s.s) === selected || termKey(s.o) === selected));
    return buildProvenanceIndex(related, sources()).sources.filter((source) => source.statements.length > 0);
  });

  // ── Edge-zone / swipe actions ───────────────────────────────────────────────

  let confirmingDelete = $state(false);
  let expandedTriples = $state(false);

  // All non-rejected triples that involve the selected entity (as s or o),
  // across ALL statements — not just the currently-visible filtered subset.
  const deleteTargets = $derived(
    selected
      ? statements().filter(
          (s) =>
            s.status !== 'rejected' &&
            s.status !== 'superseded' &&
            (termKey(s.s) === selected || termKey(s.o) === selected)
        )
      : []
  );

  async function confirmDelete() {
    if (!selected) return;
    for (const st of deleteTargets) {
      await setStatus(st.id, 'rejected');
    }
    confirmingDelete = false;
    selected = null;
  }

  // Deleting some nodes would break features (a type others use, a type
  // definition, a nav/leap node). Flag those so we always confirm first.
  const deleteProtection = $derived.by(() =>
    selected?.startsWith('i:')
      ? entityProtection(selected.slice(2), statements())
      : { protected: false as const }
  );

  function deleteSelected() {
    if (!selected) return;
    if (deleteTargets.length > 1 || deleteProtection.protected) {
      confirmingDelete = true;
    } else {
      confirmDelete();
    }
  }

  // ── Pod view: accept/dismiss an arrival (F29.3) ─────────────────────────────
  // An "arrival" node is touched only by pending statements (see arrivalKeys in
  // KnowledgeGraph2D). Accept confirms every pending statement touching the node;
  // dismiss rejects them. Both act across ALL statements, not just the visible set.
  async function acceptArrival() {
    if (!selected) return;
    const targets = deleteTargets.filter((s) => s.status === 'pending');
    for (const st of targets) await setStatus(st.id, 'confirmed');
    selected = null;
  }

  async function dismissArrival() {
    if (!selected) return;
    const targets = deleteTargets.filter((s) => s.status === 'pending');
    for (const st of targets) await setStatus(st.id, 'rejected');
    selected = null;
  }

  // Reset confirmation state whenever the selected entity changes.
  // Safe: reads `selected` (dependency), writes `confirmingDelete` (not read here → no cycle).
  $effect(() => {
    selected;
    confirmingDelete = false;
    addingLink = false;
    newLinkValue = '';
    expandedTriples = false;
  });

  // ── Entity links (URL / local-path) ──────────────────────────────────────
  const entityLinks = $derived.by(() => {
    if (!selected || !selected.startsWith('i:')) return { urls: [] as import('$lib/rdf/types').Statement[], localPaths: [] as import('$lib/rdf/types').Statement[] };
    const entityIri = selected.slice(2);
    const all = statements().filter(s =>
      s.s.kind === 'iri' && s.s.value === entityIri &&
      s.status !== 'rejected' && s.status !== 'superseded'
    );
    return {
      urls: all.filter(s => s.p.value === KB_URL),
      localPaths: all.filter(s => s.p.value === KB_LOCAL_PATH)
    };
  });

  let addingLink = $state(false);
  let newLinkKind = $state<'url' | 'local-path'>('url');
  let newLinkValue = $state('');

  // ── Per-entity GLB model override (editor-level, not stored in KB) ────────
  const entityIcon3dUrl = $derived.by(() => {
    if (!selected || !selected.startsWith('i:')) return '';
    return glbOverrides().get(selected.slice(2)) ?? '';
  });

  let editingIcon3d = $state(false);
  let icon3dDraft = $state('');

  async function saveEntityIcon3d() {
    if (!selected) return;
    const entityIri = iriFromNodeKey(selected);
    if (!entityIri) return;
    if (icon3dDraft.trim()) {
      await setGlb(entityIri, icon3dDraft.trim());
    } else {
      await clearGlb(entityIri);
    }
    editingIcon3d = false;
    icon3dDraft = '';
  }

  async function clearEntityIcon3d() {
    if (!selected) return;
    const entityIri = iriFromNodeKey(selected);
    if (!entityIri) return;
    await clearGlb(entityIri);
    editingIcon3d = false;
  }

  // ── Preview images ──────────────────────────────────────────────────────────
  // Two sources: editor-assigned blobs (gifOverrides, IndexedDB) and graph-declared
  // image URLs/paths — a `p:photo` or `meta/gifPreview` literal whose value is a
  // rooted path ("/starter-assets/alex.svg"), http(s) URL, or data: URI. The latter
  // lets a plain static .ttl (e.g. the starter graph) ship local photos with no
  // binary bundling.
  const PREVIEW_URL_PREDICATES = new Set([
    'urn:kbase:predicate/photo',
    'urn:kbase:meta/gifPreview',
    // icon2d doubles as a node image (visual-review steps store their screenshot
    // here). In 2D it draws as the canvas icon; feeding it to the preview map lets
    // it also show as a hover/overlay thumbnail — the only image path in 3D.
    'urn:kbase:predicate/icon2d',
  ]);
  const previewUrlMap = $derived.by(() => {
    const m = new Map<string, string>();
    // An entity can declare more than one image. Which one wins must not depend on the order
    // the file listed them in (a reviewed starter sorts by id), so the animated preview
    // outranks the photo, which outranks the icon image.
    const rank: Record<string, number> = {
      'urn:kbase:meta/gifPreview': 3, 'urn:kbase:predicate/photo': 2, 'urn:kbase:predicate/icon2d': 1,
    };
    const best: Record<string, number> = {};
    for (const s of statements()) {
      if (!PREVIEW_URL_PREDICATES.has(s.p.value)) continue;
      if (s.s.kind !== 'iri' || s.o.kind !== 'literal') continue;
      const v = s.o.value;
      if (!(v.startsWith('/') || v.startsWith('http') || v.startsWith('data:'))) continue;
      const r = rank[s.p.value] ?? 0;
      if (r < (best[s.s.value] ?? 0)) continue;
      best[s.s.value] = r;
      m.set(s.s.value, v);
    }
    return m;
  });
  /** Resolve an entity's preview image src: editor blob first, then a graph URL. */
  function previewUrlFor(iri: string | null): string | null {
    if (!iri) return null;
    return gifOverrides().get(iri) ?? previewUrlMap.get(iri) ?? null;
  }
  /** One mode replacing the old alwaysShowPreviews / autoExpandAssets pair; see preview-mode.ts. */
  const previewMode = $derived(previewModeFrom(settings()));
  /** When on, preview images render on every node (no hover). Slower to paint. */
  const alwaysPreviews = $derived(previewMode === 'all');
  let showPreviewMenu = $state(false);

  /**
   * F133 all-previews MODIFIER — node keys the simulation must leave room for.
   *
   * Showing every preview at once was already possible (this toggle predates F133), but nothing
   * told the LAYOUT that a node had grown from a glyph into a 96px thumbnail, so the previews
   * piled on top of each other and the option was close to unusable on any real graph. Handing
   * the sim this set is what turns "render them all" into "and you can actually see them".
   *
   * Null when the modifier is off, so the simulation keeps its previous behaviour exactly.
   * Deliberately NOT filtered to visible statements: keys that aren't in the scene are simply
   * never looked up, and filtering would re-derive the node set the graph already owns.
   */
  /**
   * Clicking a preview thumbnail expands the asset AND selects its node.
   *
   * The thumbnail calls stopPropagation so the click never reaches the canvas, which was fine when
   * previews only appeared on the already-selected node. Once "preview all" covers every node with
   * its own image, that same stopPropagation left no way to open node details at all — the
   * thumbnail sits exactly where you would have clicked the node. Reported from the running app,
   * 2026-08-14. Mirrors the plain-click branch of the graph's onselect so a thumbnail click and a
   * node click leave the app in the same state.
   */
  function openNodeFromThumb(key: string) {
    splatDemand.request(key); // opening an entity asks for its on-demand splat (no-op for any other entity)
    expandedAssetKey = key;
    assetFullscreen = false;
    if (selected !== key) {
      multiSelected = new Set();
      navHistory = [];
      selected = key;
    }
  }

  const previewNodeKeys = $derived.by(() => {
    if (!alwaysPreviews) return null;
    const keys = new Set<string>();
    const add = (iri: string) => {
      const key = 'i:' + iri;
      // Under an active filter, only the highlighted nodes count as shown.
      if (dimMode && !highlightedSet.has(key)) return;
      keys.add(key);
    };
    for (const iri of previewUrlMap.keys()) add(iri);
    for (const iri of gifOverrides().keys()) add(iri);
    for (const iri of glbModelMap.keys()) add(iri);
    for (const iri of videoMap.keys()) add(iri);
    for (const iri of liveStreamMap.keys()) add(iri);
    return keys.size > 0 ? keys : null;
  });
  /** F285.2: the action each entity declares for a click in interactive mode (open or leap). */
  const declaredActions = $derived(declaredInteractions(statements()));
  /**
   * F285.1: what interactive mode keeps — every entity with a preview (image, GIF, video or 3D
   * model), and (F285.2) every entity that declares an action. Null when the mode is off.
   */
  const interactableKeys = $derived.by(() => {
    if (!interactiveOn) return null;
    const keys = new Set<string>();
    for (const m of [previewUrlMap, gifOverrides(), glbModelMap, videoMap, liveStreamMap, declaredActions]) for (const iri of m.keys()) keys.add('i:' + iri);
    return keys;
  });
  const behaviors = $derived(declaredBehaviors(statements()));
  /** F285.4: where the graph drew each preview at the moment physics was turned on. The graph itself never moves. */
  let physicsStart = $state.raw<{ key: string; label: string; x: number; y: number }[] | null>(null);
  $effect(() => {
    if (!physicsOn) { physicsStart = null; return; }
    if (untrack(() => physicsStart) || !graphSettled || !interactableKeys) return;
    const shown = nodeLabels.filter((n) => interactableKeys.has(n.key));
    // The label stands above its marker, and the picture above the label.
    if (shown.length) physicsStart = shown.map((n) => ({ key: n.key, label: n.label, x: n.x, y: n.y - nodePreviewSize / 2 - 12 }));
  });
  const physicsItems = $derived(physicsStart?.map((n) => { const b = behaviors.get(iriFromNodeKey(n.key) ?? ''); return { ...n, behavior: b?.behavior ?? ('fall' as Behavior), from: b?.from ? 'i:' + b.from : null }; }) ?? null);
  const NOTHING_DRAWN = new Set<string>();
  /** How a thing moves is a fact about it, written when the person picks it, as a place is when they drop a marker. */
  async function setBehavior(key: string, behavior: Behavior) {
    const iri = iriFromNodeKey(key);
    if (!iri) return;
    const held = statements().filter((st) => st.s.value === iri && st.p.value === PHYSICS_PRED && st.status !== 'rejected' && st.status !== 'superseded').sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
    if (held) { await updateStatement(held.id, { o: { kind: 'literal', value: behavior } }); return; }
    const { v4: uuid } = await import('uuid'), now = Date.now();
    await addStatements([{ id: uuid(), s: { kind: 'iri', value: iri }, p: { kind: 'iri', value: PHYSICS_PRED }, o: { kind: 'literal', value: behavior }, g: { kind: 'iri', value: 'urn:kbase:source/manual' }, sourceId: 'manual', confidence: 1, status: 'confirmed', createdAt: now, updatedAt: now }]);
  }
  /**
   * F285.2: a click in interactive mode runs the entity's action. Leap goes where the entity links
   * (another knowledge base, a page, a website); open shows the preview large, or the entity's panel when
   * it has no preview. Both are read-only (Matt, 2026-12-01: "Open and leap").
   */
  async function runInteraction(key: string) {
    const iri = iriFromNodeKey(key);
    const leap = key.startsWith('i:') ? getLeap(statements(), key) : null;
    const action = interactionFor(iri ? declaredActions.get(iri) : undefined, !!leap);
    if (action === 'leap') {
      multiSelected = new Set(); navHistory = []; selected = key;
      await jumpToLeap();
      return;
    }
    if (nodeAssetFor(iri)) openNodeFromThumb(key);
    else handleGraphSelect(key);
  }
  /** F285.2: what a click on this entity will do, for its button's label. */
  function interactionLabel(key: string, label: string): string {
    const iri = iriFromNodeKey(key);
    const leap = key.startsWith('i:') ? getLeap(statements(), key) : null;
    return interactionFor(iri ? declaredActions.get(iri) : undefined, !!leap) === 'leap'
      ? `Leap from ${label} to ${leap?.label ?? leap?.target ?? 'its link'}`
      : `Open ${label}`;
  }
  /**
   * Should this node paint a preview because "preview all" is on? Shares one rule with
   * previewNodeKeys so the RENDERING and the LAYOUT cannot disagree — if they did, the simulation
   * would make room for a thumbnail that never paints, or paint one it left no room for.
   */
  function previewsShownFor(key: string): boolean {
    if (!alwaysPreviews) return false;
    return !dimMode || highlightedSet.has(key);
  }

  /** "Normal" preview thumbnail size (px), adjustable in Settings. */
  const nodePreviewSize = $derived(settings().nodePreviewSize ?? 96);

  // ── Asset viewer: normal thumbnail → large (covers most of graph) → fullscreen.
  // Click a node image to expand; click empty graph to collapse; fullscreen for
  // rich asset types. expandedAssetKey holds the node whose image is enlarged.
  let expandedAssetKey = $state<string | null>(null);
  let assetFullscreen = $state(false);
  // Rich assets beyond images: 3D models (glbModel) and video. Resolved per node
  // so the viewer can render <img> / <video> / a GLB canvas.
  const glbModelMap = $derived.by(() => {
    const m = new Map<string, string>();
    for (const s of statements()) {
      if (s.p.value === 'urn:kbase:meta/glbModel' && s.s.kind === 'iri' && s.o.kind === 'literal') {
        const v = s.o.value;
        if (v.startsWith('/') || v.startsWith('http') || v.startsWith('data:')) m.set(s.s.value, v);
      }
    }
    return m;
  });
  const videoMap = $derived.by(() => {
    const m = new Map<string, string>();
    for (const s of statements()) {
      if (s.p.value === 'urn:kbase:predicate/video' && s.s.kind === 'iri' && s.o.kind === 'literal') {
        const v = s.o.value;
        if (v.startsWith('/') || v.startsWith('http') || v.startsWith('data:')) m.set(s.s.value, v);
      }
    }
    return m;
  });
  const audioMap = $derived(audioMapFrom(statements()));
  // Gaussian splats (F58.9.2) and the space's background splat (F58.9.3).
  const splatMap = $derived(splatMapFrom(statements()));
  const backgroundSplat = $derived(backgroundSplatFrom(statements()));
  /** Set (or, with null, clear) the space's background splat — a setting, so one replaceable meta triple. */
  async function setBackgroundSplat(url: string | null) {
    // One background at a time: a splat replaces an example background.
    if (url && backgroundExample) await setMeta(SPACE_SUBJECT, BACKGROUND_THREE_EXAMPLE_PREDICATE, '');
    await setSchemaField(SPACE_SUBJECT, BACKGROUND_SPLAT_PREDICATE, url ?? '');
  }
  const backgroundExample = $derived(backgroundThreeExampleFrom(statements()));
  let backgroundExampleLive = $state(false);
  let backgroundInteract = $state(false);
  /** The running example background's session, bound up from ThreeExampleBackground so the panel uses it too. */
  let backgroundExampleSession = $state<ThreeExampleSession>();
  /** Set (or clear) the space's background Three.js example; it replaces a background splat. Never starts it. */
  async function setBackgroundExample(url: string | null) {
    if (officialKbActive()) return;
    if (url && backgroundSplat) await setMeta(SPACE_SUBJECT, BACKGROUND_SPLAT_PREDICATE, '');
    await setMeta(SPACE_SUBJECT, BACKGROUND_THREE_EXAMPLE_PREDICATE, url ?? '');
  }
  const threeExampleMap = $derived(threeExampleMapFrom(statements()));
  async function setThreeExample(iri: string, url: string) {
    if (officialKbActive()) return;
    // Imported metadata can contain multiple values. Removing the attachment clears them all.
    for (const s of statements().filter(s => s.s.value === iri && s.p.value === THREE_EXAMPLE_PREDICATE
      && s.status !== 'rejected' && s.status !== 'superseded')) await setStatus(s.id, 'rejected');
    await setSchemaField(iri, THREE_EXAMPLE_PREDICATE, url);
  }
  // F115 (kb:camera-wall): a camera entity names its stream in the user's go2rtc; its marker shows a
  // still frame and the opened asset plays live. For 'camera' the asset url is the stream NAME.
  const liveStreamMap = $derived(liveStreamMapFrom(statements()));
  const go2rtcBase = $derived(settings().go2rtcBaseUrl || DEFAULT_GO2RTC_BASE);
  type NodeAsset = { kind: 'image' | 'video' | 'audio' | 'glb' | 'splat' | 'three' | 'camera'; url: string };
  function nodeAssetFor(iri: string | null): NodeAsset | null {
    if (!iri) return null;
    const stream = liveStreamMap.get(iri); if (stream) return { kind: 'camera', url: stream };
    const example = threeExampleMap.get(iri); if (example) return { kind: 'three', url: example };
    const glb = glbModelMap.get(iri); if (glb) return { kind: 'glb', url: glb };
    const splat = splatMap.get(iri); if (splat) return { kind: 'splat', url: splat };
    const vid = videoMap.get(iri);   if (vid) return { kind: 'video', url: vid };
    const sound = audioMap.get(iri); if (sound) return { kind: 'audio', url: sound };
    const img = previewUrlFor(iri);  if (img) return { kind: 'image', url: img };
    return null;
  }
  const expandedAsset = $derived(nodeAssetFor(expandedAssetKey ? iriFromNodeKey(expandedAssetKey) : null));
  function collapseAsset() { expandedAssetKey = null; assetFullscreen = false; }

  /**
   * How much room the side panels are taking, so an expanded asset can centre in what is left.
   *
   * Measured from the live DOM rather than assumed from the AdaptivePanel defaults: both panels are
   * SnapPanels the user can drag and resize between 240 and 800px, so any hardcoded gutter is
   * wrong as soon as somebody widens one.
   *
   * An earlier version only counted panels crossing the vertical MIDDLE of the window, on the
   * reasoning that a panel above the image is not in its way. That was measured wrong and the
   * screenshot showed it: the filter panel ends around y=345 while the middle is 360, so it scored
   * as "not in the way" and the image was drawn straight over it. The image is up to 78vh tall and
   * vertically centred, so it covers most of the window height — any panel on a side is in its
   * way in practice. Reserving for every visible panel is both simpler and right.
   */
  let assetGutters = $state({ left: 0, right: 0 });

  /*
   * MEASURED ALWAYS, NOT ONLY FOR AN EXPANDED ASSET (2026-09-18).
   *
   * This was gated on `expandedAssetKey`, so the one thing that needed the numbers most — the
   * GRAPH CAMERA — never got them. With Shelly's panel open and the filter stack beside it, roughly
   * half the viewport is covered, but the default force layout has no camera fit and rests at the
   * canvas centre, so the graph settled underneath the panels and read as "the nodes are bunched
   * up". Sweeping REPEL, BASE_REST and CENTER across both renderers moved the spread by less than
   * noise, because those constants scale the layout and the camera just refits. The lever was never
   * the physics; it was aiming the camera at the space that is actually free.
   *
   * The same measurement now serves both consumers, rather than a second copy that would drift from
   * this one's hard-won rule about which panels count.
   */
  $effect(() => {
    if (assetFullscreen) return;
    const measure = () => {
      const midX = window.innerWidth / 2;
      let left = 0, right = 0;
      // The Sources panel is not a SnapPanel, so the camera did not know it was there and drew the
      // first source underneath it (F332). On a phone it spans the width, and is not a gutter.
      for (const el of document.querySelectorAll('.snap-panel, .graph-mode .source-picker')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (el.classList.contains('source-picker') && r.width > midX) continue;
        // Assign by which half the panel's CENTRE is in, so a wide panel straddling the middle
        // does not claim a gutter on both sides and squeeze the image to nothing.
        if ((r.left + r.right) / 2 < midX) left = Math.max(left, r.right);
        else right = Math.max(right, window.innerWidth - r.left);
      }
      assetGutters = { left, right };
    };
    measure();
    // Panels can be dragged or resized while the asset is open, and the window can change.
    const ro = new ResizeObserver(measure);
    for (const el of document.querySelectorAll('.snap-panel')) ro.observe(el);
    window.addEventListener('resize', measure);
    const t = setInterval(measure, 500); // catches drags, which resize nothing
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); clearInterval(t); };
  });
  const autoExpandAssets = $derived(previewMode === 'auto');

  // Auto-expand: when on, the selected node's asset opens large automatically as
  // navigation moves node to node (story/explore walkthroughs). Keeps fullscreen
  // if the user went there. Manual mode leaves expansion to a thumbnail click.
  // Placement mode (F58.9.16): the large preview covered the graph, so the person could not see the
  // splat move inside the background. Starting placement collapses it and keeps it collapsed.
  $effect(() => { if (placementMode.iri) collapseAsset(); });
  $effect(() => {
    if (!autoExpandAssets || placementMode.iri) return;
    const a = selected ? nodeAssetFor(iriFromNodeKey(selected)) : null;
    if (a) expandedAssetKey = selected;
    else { expandedAssetKey = null; assetFullscreen = false; }
  });

  // ── GIF assignment ────────────────────────────────────────────────────────
  const entityGifUrl = $derived.by(() => {
    if (!selected?.startsWith('i:')) return null;
    return previewUrlFor(selected.slice(2));
  });

  async function assignEntityGif(file: File) {
    if (!selected?.startsWith('i:')) return;
    const iri = selected.slice(2);
    await setGif(iri, file, file.name);
  }

  async function clearEntityGif() {
    if (!selected?.startsWith('i:')) return;
    const iri = selected.slice(2);
    await clearGif(iri);
  }

  // ── Per-entity 2D icon override ──────────────────────────────────────────
  const entityIcon2dUrl = $derived.by(() => {
    if (!selected?.startsWith('i:')) return '';
    return icon2dOverrides().get(selected.slice(2)) ?? '';
  });

  let editingIcon2d = $state(false);
  let icon2dDraft = $state('');

  async function saveEntityIcon2d() {
    if (!selected) return;
    const entityIri = iriFromNodeKey(selected);
    if (!entityIri) return;
    if (icon2dDraft.trim()) {
      await setIcon2d(entityIri, icon2dDraft.trim());
    } else {
      await clearIcon2d(entityIri);
    }
    editingIcon2d = false;
    icon2dDraft = '';
  }

  async function clearEntityIcon2d() {
    if (!selected) return;
    const entityIri = iriFromNodeKey(selected);
    if (!entityIri) return;
    await clearIcon2d(entityIri);
    editingIcon2d = false;
  }

  async function saveLink() {
    if (!selected || !newLinkValue.trim()) { addingLink = false; return; }
    const entityIri = iriFromNodeKey(selected);
    if (!entityIri) return;
    const now = Date.now();
    const { v4: uuidv4 } = await import('uuid');
    await addStatements([{
      id: uuidv4(),
      s: { kind: 'iri', value: entityIri },
      p: { kind: 'iri', value: newLinkKind === 'url' ? KB_URL : KB_LOCAL_PATH },
      o: { kind: 'literal', value: newLinkValue.trim() },
      g: { kind: 'iri', value: 'urn:kbase:source/manual' },
      sourceId: 'manual',
      confidence: 1.0,
      status: 'confirmed',
      createdAt: now,
      updatedAt: now
    }]);
    newLinkValue = '';
    addingLink = false;
  }

  function onLinkKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') { e.preventDefault(); saveLink(); }
    if (e.key === 'Escape') { addingLink = false; newLinkValue = ''; }
  }

  async function removeLink(stId: string) {
    await setStatus(stId, 'rejected');
  }

  // ── KB Leaps ──────────────────────────────────────────────────────────────
  let addingLeap   = $state(false);
  let newLeapId    = $state('');
  let newLeapLabel = $state('');

  const entityLeap = $derived.by(() => {
    if (!selected || !selected.startsWith('i:')) return null;
    return getLeap(statements(), selected);
  });

  // Ghost graph preview for leap nodes
  import type { GhostGraph } from '$lib/rdf/ghost-graph';
  let ghostGraph = $state<GhostGraph | null>(null);
  let ghostAnchorKey = $state<string | null>(null);

  $effect(() => {
    const leap = entityLeap;
    const sel = selected;
    if (!leap || leap.kind !== 'kb') {
      ghostGraph = null;
      ghostAnchorKey = null;
      return;
    }
    ghostAnchorKey = sel;

    // Try docs KB first (static TTL file)
    const docsEntry = DOCS_KB_MAP[leap.target];
    if (docsEntry) {
      import('$lib/rdf/ghost-graph').then(({ fetchGhostGraph }) =>
        fetchGhostGraph(docsEntry.file).then(g => {
          if (selected === sel) ghostGraph = g;
        }).catch(() => { ghostGraph = null; })
      );
      return;
    }

    // Try existing KB in IndexedDB
    const found = findKbByStableId(leap.target);
    if (found) {
      import('$lib/rdf/ghost-graph').then(async ({ parseGhostGraph }) => {
        const { KBaseDB } = await import('$lib/storage/db');
        const tempDb = new KBaseDB(found.id);
        await tempDb.open();
        const stmts = await tempDb.statements.toArray();
        tempDb.close();
        // Build a minimal TTL from statements for the parser
        const lines = stmts
          .filter(s => s.status === 'confirmed' || s.status === 'refined')
          .map(s => {
            const sv = s.s.kind === 'iri' ? `<${s.s.value}>` : `"${s.s.value}"`;
            const ov = s.o.kind === 'iri' ? `<${s.o.value}>` : `"${s.o.value.replace(/"/g, '\\"')}"`;
            return `${sv} <${s.p.value}> ${ov} .`;
          });
        const g = await parseGhostGraph(lines.join('\n'));
        if (selected === sel) ghostGraph = g;
      }).catch(() => { ghostGraph = null; });
      return;
    }

    ghostGraph = null;
  });

  async function saveLeap() {
    if (!selected || !newLeapId.trim()) return;
    const entityIri = iriFromNodeKey(selected);
    if (!entityIri) return;
    const { v4: uuidv4 } = await import('uuid');
    const now = Date.now();
    const stmts: Parameters<typeof addStatements>[0] = [{
      id: uuidv4(),
      s: { kind: 'iri', value: entityIri },
      p: { kind: 'iri', value: LEAP_PRED },
      o: { kind: 'literal', value: newLeapId.trim() },
      g: { kind: 'iri', value: 'urn:kbase:source/manual' },
      sourceId: 'manual',
      confidence: 1.0,
      status: 'confirmed',
      createdAt: now,
      updatedAt: now
    }];
    if (newLeapLabel.trim()) {
      stmts.push({
        id: uuidv4(),
        s: { kind: 'iri', value: entityIri },
        p: { kind: 'iri', value: LEAP_LABEL_PRED },
        o: { kind: 'literal', value: newLeapLabel.trim() },
        g: { kind: 'iri', value: 'urn:kbase:source/manual' },
        sourceId: 'manual',
        confidence: 1.0,
        status: 'confirmed',
        createdAt: now,
        updatedAt: now
      });
    }
    await addStatements(stmts);
    addingLeap = false;
    newLeapId = '';
    newLeapLabel = '';
  }

  async function removeLeap() {
    if (!entityLeap) return;
    for (const id of entityLeap.statementIds) await setStatus(id, 'rejected');
  }

  /** Map of docs sub-graph stable IDs to their static file paths. */
  const DOCS_KB_MAP: Record<string, { file: string; name: string }> = {
    'a1b2c3d4-e5f6-4a00-b000-000000000000': { file: '/starter-guide.ttl', name: 'Documentation Hub' },
    'a1b2c3d4-e5f6-4a01-b001-000000000001': { file: '/docs-triples-rdf.ttl', name: 'Triples & RDF' },
    'a1b2c3d4-e5f6-4a02-b002-000000000002': { file: '/docs-llm.ttl', name: 'Language Models' },
    'a1b2c3d4-e5f6-4a03-b003-000000000003': { file: '/docs-use-cases.ttl', name: 'Use Cases' },
    'a1b2c3d4-e5f6-4a04-b004-000000000004': { file: '/docs-features.ttl', name: 'Features' },
    'a1b2c3d4-e5f6-4a05-b005-000000000005': { file: '/docs-integrations-tech.ttl', name: 'Integrations & Tech' },
    'a1b2c3d4-e5f6-4a06-b006-000000000006': { file: '/docs-tips-security.ttl', name: 'Tips & Security' },
    'a1b2c3d4-e5f6-4a07-b007-000000000007': { file: '/docs-timeline-ecosystem.ttl', name: 'Timeline & Ecosystem' },
    'a1b2c3d4-e5f6-4a08-b008-000000000008': { file: '/docs-architecture.ttl', name: 'Architecture & Design' },
    'a1b2c3d4-e5f6-4a09-b009-000000000009': { file: '/docs-testing.ttl', name: 'Test Suite & Visual Regression' },
  };

  let leapImporting = $state(false);
  let flyToGhost = $state(false);
  /** Target retained while the 2D camera finishes its departure animation. */
  let pendingLeapKbId: string | null = null;

  /** Called by KnowledgeGraph2D when camera fly animation completes. */
  function handleFlyEnd() {
    flyToGhost = false;
    if (!pendingLeapKbId) return;
    const kbId = pendingLeapKbId;
    pendingLeapKbId = null;
    // Finish the visual departure, then perform a real graph switch. Merely replacing the arrays
    // would leave the store singleton and Dexie live query attached to the graph we just left.
    switchToKb(kbId);
  }

  /** Start the 2D departure animation, or perform a direct durable switch in 3D. */
  async function startLeapTransition(kbId: string) {
    if ((use2D || !webglAvailable) && ghostGraph) {
      pendingLeapKbId = kbId;
      flyToGhost = true;
    } else {
      switchToKb(kbId);
    }
  }

  async function jumpToLeap() {
    if (!entityLeap) return;
    if (entityLeap.kind === 'url') {
      window.open(entityLeap.target, '_blank', 'noopener');
      return;
    }
    if (entityLeap.kind === 'app') {
      goto(entityLeap.target);
      return;
    }

    // KB leap — load target data and transition
    const docsEntry = DOCS_KB_MAP[entityLeap.target];
    const found = findKbByStableId(entityLeap.target);
    if (found && !docsEntry) {
      // Existing user KB in IndexedDB — read its data
      try {
        const { KBaseDB } = await import('$lib/storage/db');
        const tempDb = new KBaseDB(found.id);
        await tempDb.open();
        const [stmts, srcs] = await Promise.all([
          tempDb.statements.toArray(),
          tempDb.sources.orderBy('ingestedAt').reverse().toArray(),
        ]);
        tempDb.close();
        await startLeapTransition(found.id);
      } catch (e) {
        // Fallback to reload
        switchToKb(found.id);
      }
      return;
    }

    // Auto-import known docs sub-graphs (always fetch fresh TTL)
    if (docsEntry) {
      leapImporting = true;
      try {
        const resp = await fetch(docsEntry.file);
        if (!resp.ok) throw new Error(`Failed to fetch ${docsEntry.file}`);
        const ttlText = await resp.text();
        const { importTurtleFull } = await import('$lib/rdf/import-ttl');
        const { KBaseDB, DEFAULT_SETTINGS } = await import('$lib/storage/db');
        const { v4: uuidv4 } = await import('uuid');

        const { statements: rawStmts } = await importTurtleFull(ttlText);
        // Reuse existing KB entry or create new one
        const kbEntry = found ?? createKb(docsEntry.name);
        const tempDb = new KBaseDB(kbEntry.id);
        await tempDb.open();
        await tempDb.settings.put({ ...DEFAULT_SETTINGS, kbTitle: docsEntry.name, kbStableId: entityLeap.target });
        // Clear old data for docs KBs (always use fresh TTL)
        if (found) {
          await tempDb.statements.clear();
          await tempDb.sources.clear();
        }

        const now = Date.now();
        const sourceId = uuidv4();
        const src: Source = {
          id: sourceId, title: docsEntry.name,
          uri: `file://${docsEntry.file}`, kind: 'document',
          trustLevel: 'trusted', ingestedAt: now,
        };
        await tempDb.sources.put(src);

        const stmts = rawStmts
          .filter(s => s.status === 'confirmed' || s.status === 'refined' || s.status === 'pending')
          .map(s => ({
            ...s, id: uuidv4(), sourceId,
            g: { kind: 'iri' as const, value: `urn:kbase:source/${sourceId}` },
            status: 'confirmed' as const, createdAt: now, updatedAt: now,
          }));
        await tempDb.statements.bulkPut(stmts);
        registerStableId(kbEntry.id, entityLeap.target, stmts.length);
        tempDb.close();
        await startLeapTransition(kbEntry.id);
      } catch (e) {
        alert(`Failed to import docs graph: ${e instanceof Error ? e.message : String(e)}`);
        flyToGhost = false;
        pendingLeapKbId = null;
      } finally {
        leapImporting = false;
      }
    } else {
      alert(`Graph not found on this device.\n\nStable ID: ${entityLeap.target.slice(0, 8).toUpperCase()}\n\nImport the target graph's .ttl file as a new graph first\n(Ingest page → upload file → "as new graph" button).`);
    }
  }

  // ── Entity label editing ──────────────────────────────────────────────────
  const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
  let editingLabel = $state(false);
  let labelDraft = $state('');

  // Reset schema fields panel when selected entity changes
  $effect(() => { if (selected) showSchemaFields = false; });

  function startEditLabel() {
    if (!nodeDetails) return;
    labelDraft = nodeDetails.label;
    editingLabel = true;
  }

  // F285.0: where a person placed entities in the free layout, read from the loaded facts.
  const pinnedPositions = $derived.by(() => {
    const out = new Map<string, { x: number; y: number }>();
    if (perspective === 'sources') return sourcePlaces(positionsFrom(statements()));
    for (const [iri, p] of positionsFrom(statements())) out.set(termKey({ kind: 'iri', value: iri }), p);
    return out;
  });

  /**
   * F285.0: a marker dropped in the free layout is kept where it was put, as hnav:x and hnav:y on
   * the entity. Dragging is the deliberate act, so the facts are confirmed and manual, like a
   * label edit. A literal is not a thing with a place, so only entities are kept.
   */
  async function pinNode(key: string, x: number, y: number) {
    // In the Sources view only a source has a place of its own: a set is a summary of the moment, and
    // moving an entity here must not rearrange the Statements view.
    const iri = perspective === 'sources' ? sourceRecordIri(key) : iriFromNodeKey(key);
    if (!iri) return;
    const all = statements();
    const { updates, adds } = positionWrites(iri, x, y, all);
    for (const u of updates) {
      const cur = all.find((st) => st.id === u.id);
      if (cur) await updateStatement(u.id, { o: { ...cur.o, value: u.value } });
    }
    if (adds.length) await addStatements(adds);
  }

  async function saveLabel() {
    if (!selected || !labelDraft.trim()) { editingLabel = false; return; }
    const entityIri = iriFromNodeKey(selected);
    if (!entityIri) return;
    const now = Date.now();
    const existing = statements().find(
      s => s.s.kind === 'iri' && s.s.value === entityIri && s.p.value === RDFS_LABEL
    );
    if (existing) {
      await updateStatement(existing.id, { o: { kind: 'literal', value: labelDraft.trim() } });
    } else {
      const { v4: uuid } = await import('uuid');
      await addStatements([{
        id: uuid(),
        s: { kind: 'iri', value: entityIri },
        p: { kind: 'iri', value: RDFS_LABEL },
        o: { kind: 'literal', value: labelDraft.trim() },
        g: { kind: 'iri', value: 'urn:kbase:source/manual' },
        sourceId: 'manual',
        confidence: 1.0,
        status: 'confirmed',
        createdAt: now,
        updatedAt: now
      }]);
    }
    editingLabel = false;
  }

  // ── Synonyms on this node (kb:node-synonyms, F104 phase 2) ────────────────
  //
  // "PUT THE VOCABULARY WHERE THE USER ALREADY IS" — a synonym added while looking at the node
  // costs nothing; the same synonym added in a separate taxonomy manager costs a context
  // switch and will therefore not be added. So aliases live beside the label, not in a new
  // surface. skos:altLabel rather than a bespoke predicate: the graph is already SKOS, and
  // this round-trips to any other SKOS tool for free.
  let aliasDraft = $state('');
  let addingAlias = $state(false);

  const nodeAliases = $derived.by(() => {
    if (!selected) return [] as Statement[];
    const iri = iriFromNodeKey(selected);
    if (!iri) return [] as Statement[];
    return statements().filter(
      s => s.s.kind === 'iri' && s.s.value === iri && s.p.value === SKOS_ALT_LABEL &&
           s.o.kind === 'literal' && s.status !== 'rejected' && s.status !== 'superseded'
    );
  });

  async function addAlias() {
    const value = aliasDraft.trim();
    if (!selected || !value) { addingAlias = false; aliasDraft = ''; return; }
    const entityIri = iriFromNodeKey(selected);
    if (!entityIri) { addingAlias = false; aliasDraft = ''; return; }
    // An alias the entity already answers to is not a new name. entityAnswersTo covers the
    // primary label too, so "add the name it is already called" is a no-op rather than a
    // duplicate row.
    if (entityAnswersTo(entityIri, value, statements())) { addingAlias = false; aliasDraft = ''; return; }
    const { v4: uuid } = await import('uuid');
    // Confirmed, not pending: the user typed it while looking at the node. That IS the review.
    await addStatements(buildAliasStatements(
      entityIri,
      [value],
      { g: { kind: 'iri', value: 'urn:kbase:source/manual' }, sourceId: 'manual' },
      uuid,
    ));
    aliasDraft = '';
    addingAlias = false;
  }

  function onAliasKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') { e.preventDefault(); addAlias(); }
    if (e.key === 'Escape') { aliasDraft = ''; addingAlias = false; }
  }

  // Rejected, not deleted: an alias is a fact, and the graph keeps what it was told even when
  // a human disagrees with it. It stops matching search and stops showing here.
  const removeAlias = (id: string) => setStatus(id, 'rejected');

  function onLabelKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') { e.preventDefault(); saveLabel(); }
    if (e.key === 'Escape') { editingLabel = false; }
  }

  // ── Shelly view adjustments ───────────────────────────────────────────────
  $effect(() => {
    const adj = shellyViewAdjust();
    if (!adj) return;
    if (adj.selectEntity) selected = `i:${adj.selectEntity}`;
    if (adj.layout) layout = adj.layout;
    if (adj.filters) activeFilters = new Set(adj.filters);
    // F309: a whole view as query parameters (a story step's story:view), through the same parser a link uses.
    if (adj.params) applyViewParams(new URLSearchParams(adj.params), activeStoryId() !== null);
    clearShellyViewAdjust();
  });

  // ── Keyboard graph navigation ─────────────────────────────────────────────
  $effect(() => {
    function onKeydown(e: KeyboardEvent) {
      // Don't intercept when user is typing
      const tag = (e.target as Element)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      // A playing story owns the left and right arrows (F292.2): they step the story, not the canvas.
      if (activeStoryId() !== null && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;

      if (e.key === 'Escape') {
        selected = null;
        navHistory = [];
        showMergeUI = false;
        showRelationUI = false;
        showMergeReview = false;
        return;
      }

      if (e.key === 'Backspace' && !showMergeUI && !showRelationUI) {
        // Navigate back in history
        if (navHistory.length > 0) {
          selected = navHistory[navHistory.length - 1];
          navHistory = navHistory.slice(0, -1);
        } else {
          selected = null;
        }
        e.preventDefault();
        return;
      }

      if (!selected || !nodeDetails) return;

      const conns = [
        ...nodeDetails.outgoing.map(r => r.targetKey),
        ...nodeDetails.incoming.map(r => r.sourceKey)
      ].filter((k, i, arr) => arr.indexOf(k) === i && k !== selected); // unique, exclude self

      if (conns.length === 0) return;

      // Tab / ArrowRight: cycle forward through connections
      if ((e.key === 'Tab' && !e.shiftKey) || e.key === 'ArrowRight') {
        e.preventDefault();
        // Find where we currently are in conns (if we navigated here from one of them)
        const lastNav = navHistory[navHistory.length - 1];
        const curIdx = lastNav ? conns.indexOf(lastNav) : -1;
        const next = conns[(curIdx + 1) % conns.length];
        navHistory = [...navHistory, selected];
        selected = next;
        return;
      }

      // Shift+Tab / ArrowLeft: cycle backward
      if ((e.key === 'Tab' && e.shiftKey) || e.key === 'ArrowLeft') {
        e.preventDefault();
        const lastNav = navHistory[navHistory.length - 1];
        const curIdx = lastNav ? conns.indexOf(lastNav) : 0;
        const prev = conns[(curIdx - 1 + conns.length) % conns.length];
        navHistory = [...navHistory, selected];
        selected = prev;
        return;
      }
    }

    window.addEventListener('keydown', onKeydown);
    return () => window.removeEventListener('keydown', onKeydown);
  });

  // ── Ctrl+click multi-select ──────────────────────────────────────────────
  let multiSelected = $state(new Set<string>());

  // F332: START FROM SOURCES. /?add=source opens the Sources view with its add form, on the free canvas.
  $effect(() => {
    if (page.url.searchParams.get('add') !== 'source') return;
    untrack(() => {
      switchPerspective('sources');
      layout = 'force';
      addingSource = true;
      // Used up: left in the address, a reload would open the form again.
      void updateQuery((params) => { params.delete('add'); return params; }, () => ({ ...page.state }));
    });
  });
  // A space that holds sources and no statements yet opens on its sources, not on the landing page.
  let openedOnSources = false;
  $effect(() => {
    if (openedOnSources || !loaded()) return;
    openedOnSources = true;
    untrack(() => {
      if (showWelcome || perspective !== 'statements' || statements().length > 0 || sources().length === 0) return;
      switchPerspective('sources');
      layout = 'force';
    });
  });

  // Opened from the nav's add quick menu (/?add=set). A set is made from nodes chosen here, so
  // there is no form to open — say how, once, where the nodes are.
  $effect(() => {
    if (page.url.searchParams.get('add') !== 'set') return;
    untrack(() => pushNotification({
      id: 'add-set-hint',
      type: 'info',
      title: 'Make a collection',
      body: 'Ctrl/Cmd-click two or more nodes, then choose "group as collection" in the panel.',
    }));
  });

  const multiSelectedList = $derived(
    [...multiSelected]
      .map(k => graphNodeList.find(n => n.key === k))
      .filter(Boolean) as { key: string; label: string; iri: string }[]
  );

  // Is the currently-selected node an entity set? (drives set-specific actions)
  const selectedIsSet = $derived(selected != null && selected.startsWith('i:') && isEntitySet(selected.slice(2), statements()));
  const selectedSetMemberCount = $derived(
    selected != null && selected.startsWith('i:') ? setMembers(selected.slice(2), statements()).length : 0
  );
  /** Turn a selected set into a multi-selection of its members, to act on the group. */
  function selectSetMembers() {
    if (!selected?.startsWith('i:')) return;
    const members = setMembers(selected.slice(2), statements());
    if (members.length === 0) return;
    multiSelected = new Set(members.map(m => `i:${m}`));
    selected = null; // hand off to the multi-select action panel
  }

  /**
   * F223.12.1: 'Reckon with these'. The facts that touch the picked entities become the situation of a new
   * Reckoning entity, and the Reckoning page opens with them already chosen. An action on the existing selection,
   * not a new place to go.
   */
  async function reckonWithIris(iris: string[]) {
    const rows = statementsTouching(statements(), new Set(iris));
    if (rows.length === 0) {
      pushNotification({ id: 'reckon-empty', type: 'info', title: 'Nothing to reckon with', body: 'No statements touch what you selected.' });
      return;
    }
    const id = newReckoningId();
    try {
      if (!(await saveReckoning(id, rows.map((r) => r.id), ''))) throw new Error('this data is read-only');
    } catch (e) {
      pushNotification({ id: 'reckon-failed', type: 'warn', title: 'Reckoning not saved', body: e instanceof Error ? e.message : String(e) });
      return;
    }
    await goto(`/reckoning?r=${id}`);
  }

  // Batch-select several nodes → group them into a reusable "set" (F65). The set
  // is a first-class node (skos:Collection) linked to each member via skos:member,
  // so it round-trips in TTL and can be re-selected to act on the whole group.
  async function createSetFromSelection() {
    const members = multiSelectedList.map(n => n.iri);
    if (members.length < 2) return;
    const name = defaultSetName(members, (iri) => multiSelectedList.find(n => n.iri === iri)?.label ?? iri);
    const { setIri, statements } = buildEntitySet(name, members);
    await addStatements(statements);
    multiSelected = new Set();
    selected = `i:${setIri}`;
  }

  /**
   * Perform the merge after the user has reviewed conflicts in MergeReview.
   * keepKey  — termKey of the entity whose IRI is kept
   * conflicts — pairs of {keepId, rejectId} from conflict resolution
   */
  async function mergeConcepts(keepKey: string, conflictChoices: { keepId: string; rejectId: string }[]) {
    if (!selected || !mergeTarget.trim()) return;
    const { updateStatement, setStatus } = await import('$lib/stores/kb.svelte');

    // Merging is only defined between two IRI entities. A literal node cannot be kept (it would
    // be wrapped as an IRI subject) or dropped into an entity, so refuse rather than guess.
    const keepIri  = iriFromNodeKey(keepKey);
    if (!keepIri || !iriFromNodeKey(selected) || looksLikeTermKey(mergeTarget.trim())) return;
    const dropKey  = keepKey === selected ? `i:${mergeTarget}` : selected;
    const keepNode = { kind: 'iri' as const, value: keepIri };

    // 1. Reject the losing side of each conflict
    for (const { rejectId } of conflictChoices) {
      await setStatus(rejectId, 'rejected');
    }

    // 2. Redirect all of dropKey's statements to keepIri
    const toRedirect = statements().filter(
      s => (termKey(s.s) === dropKey || termKey(s.o) === dropKey) &&
           s.status !== 'rejected' && s.status !== 'superseded'
    );
    for (const st of toRedirect) {
      const patch: Partial<typeof st> = {};
      if (termKey(st.s) === dropKey) patch.s = keepNode;
      if (termKey(st.o) === dropKey) patch.o = keepNode;
      if (Object.keys(patch).length > 0) await updateStatement(st.id, patch);
    }

    showMergeReview = false;
    showMergeUI = false;
    mergeTarget = '';
    selected = null;
  }

  async function handleCreateRelation(
    predicateSlug: string,
    targetIri: string,
    newTypeDef?: import('$lib/rdf/entity-types').EntityTypeDef
  ) {
    if (!selected) return;
    const { addStatements } = await import('$lib/stores/kb.svelte');
    const { v4: uuid } = await import('uuid');

    // Extract subject IRI from termKey (strip leading "i:")
    const subjectIri = iriFromNodeKey(selected);
    if (!subjectIri) return;
    const now = Date.now();
    const stmts: any[] = [];

    // If creating a new node, first add its rdf:type statement
    if (newTypeDef) {
      stmts.push({
        id: uuid(),
        s: { kind: 'iri', value: targetIri },
        p: { kind: 'iri', value: RDF_TYPE },
        o: { kind: 'iri', value: newTypeDef.iri },
        g: { kind: 'iri', value: 'urn:kbase:source/manual' },
        sourceId: 'manual',
        confidence: 1.0,
        status: 'confirmed',
        createdAt: now,
        updatedAt: now
      });
    }

    // Create the relation itself
    stmts.push({
      id: uuid(),
      s: { kind: 'iri', value: subjectIri },
      p: { kind: 'iri', value: `urn:kbase:predicate/${predicateSlug.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` },
      o: { kind: 'iri', value: targetIri },
      g: { kind: 'iri', value: 'urn:kbase:source/manual' },
      sourceId: 'manual',
      confidence: 1.0,
      status: 'confirmed',
      createdAt: now,
      updatedAt: now
    });

    await addStatements(stmts);
    showRelationUI = false;
  }

  /*
   * PROPS FOR THE ONE GRAPH CANVAS (F92). STABLE OBJECTS WITH GETTERS, NOT OBJECT LITERALS IN THE
   * TEMPLATE. A literal is rebuilt whenever ANY value it reads changes, handing the renderer a fresh
   * value for every prop at once; the renderers restart their layout on that and never report
   * settled (caught by tests/e2e/provenance-view and ui-priority-regressions). A getter keeps each
   * prop tracking only its own inputs, exactly as the inline attributes it replaces did.
   */
  const graphHighlighted = $derived([...highlightedSet]);
  const graphProps2d: ComponentProps<typeof KnowledgeGraph2D> = {
    get statements() { return visible; },
    get leaps() { return leapKeys; },
    get topologyStatements() { return drawn; },
    get flooredStatementIds() { return graphView.hidden.statementIds; },
    get selected() { return selected; },
    get layout() { return drawnLayout; },
    get compare() { return compareView; },
    get timelineZoom() { return timelineZoom; },
    get timelineCenter() { return timelineCenter; },
    get timelineTimeSource() { return drawnTimeSource; },
    get sources() { return sceneSources; },
    get labelPriorityKeys() { return labelPriority; },
    get viewportInsets() { return assetGutters; },
    get showSourceNodes() { return perspective === 'statements' && detailLevel === 'all'; },
    get targetKey() { return hoverTarget; },
    // F285.2: in interactive mode a plain click runs the entity's action; Ctrl/Cmd-click still multi-selects.
    onselect: (k, ctrl) => { if (interactiveOn && k && !ctrl) void runInteraction(k); else handleGraphSelect(k, ctrl); },
    onhover: (k) => (hoverTarget = k),
    onlabelsmove: setNodeLabels,
    onmarkersmove: (m) => { markerLabels = perspective === 'sources' && layout !== 'timeline' ? [] : m; },
    onsettledchange: (settled) => { graphSettled = settled; },
    ontimelinepan: (c) => { timelineCenter = c; },
    get nodeOrder() { return nodeOrder; },
    onreorder: (order) => { nodeOrder = order; },
    get pinnedPositions() { return pinnedPositions; },
    get interactiveKeys() { return physicsStart ? NOTHING_DRAWN : interactableKeys; },
    onnodepin: (key, x, y) => { void pinNode(key, x, y); },
    get highlighted() { return graphHighlighted; },
    get dimMode() { return perspective === 'statements' && dimMode; },
    get litStatementIds() { return litStatementIds; },
    get quietStatementIds() { return quietStatementIds; },
    get podMode() { return podMode; },
    get ghostGraph() { return ghostGraph; },
    get ghostAnchorKey() { return ghostAnchorKey; },
    get flyToGhost() { return flyToGhost; },
    onflyend: handleFlyEnd,
    onarrivalstatus: (v) => (selectedIsArrival = v),
  };
  const graphProps3d: ComponentProps<typeof KnowledgeGraph> = {
    get cameraSpec() { return cameraSpec; },
    get statements() { return visible; },
    get leaps() { return leapKeys; },
    get topologyStatements() { return drawn; },
    get flooredStatementIds() { return graphView.hidden.statementIds; },
    get selected() { return selected; },
    get layout() { return drawnLayout; },
    get compare() { return compareView; },
    get timelineZoom() { return timelineZoom; },
    get timelineCenter() { return timelineCenter; },
    get timelineTimeSource() { return drawnTimeSource; },
    get previewKeys() { return previewNodeKeys; },
    get previewSizePx() { return nodePreviewSize; },
    get sources() { return sceneSources; },
    get labelPriorityKeys() { return labelPriority; },
    get viewportInsets() { return assetGutters; },
    get targetKey() { return hoverTarget; },
    onselect: handleGraphSelect,
    onhover: (k) => (hoverTarget = k),
    onlabelsmove: setNodeLabels,
    onmarkersmove: (m) => { markerLabels = perspective === 'sources' && layout !== 'timeline' ? [] : m; },
    onsettledchange: (settled) => { graphSettled = settled; },
    ontimelinepan: (c) => { timelineCenter = c; },
    onready: () => (graph3DReady = true),
    get highlighted() { return graphHighlighted; },
    get dimMode() { return perspective === 'statements' && dimMode; },
  };
</script>

<svelte:window onkeydown={(e) => {
  if (e.key === 'Escape' && placementMode.iri) { stopPlacing(); return; }
  if (e.key === 'Escape' && expandedAssetKey) {
    if (assetFullscreen) assetFullscreen = false; else collapseAsset();
  }
}} />

<!-- Placement mode (F58.9.16): the large preview is collapsed and this compact bar floats over the graph. -->
{#if placementMode.iri}
  <PlacementBar iri={placementMode.iri} />
{/if}

{#snippet graphTools()}
  {@const game = playPath(confirmedStatements())}
  {#if game}
    <div class="overlay-group"><a class="chip" href={kbUrl(getCurrentKbId(), game)}>{game === '/spells' ? 'Enter interactive view' : 'Play'}</a></div>
  {/if}
  <div class="overlay-group"><span class="group-label mono">make</span><button class="chip" class:active={making !== null} aria-pressed={making !== null} data-view-param="make" title="Make a meme, a book, a game, a picture or a 3D model" onclick={() => { making = making ? null : 'meme'; filterSheetOpen = false; }}><span class="lbl mono">{making ? 'close the maker' : 'something new'}</span></button></div>
  <!-- FORCE -->
  <div class="overlay-group">
    <!-- "layout", not "view" (Matt, 2026-09-24: "I think view would be more of the Statements vs
         Sources, and Explore versus review. I think these are graph node layouts still").
         VIEW IS ALREADY TAKEN: kterm:explore-view, kterm:review-view and kterm:graph-view all
         claim it in static/reckons-terminology.ttl, so using it here for the ARRANGEMENT OF
         NODES made one word mean two things on the same screen.
         The earlier rename to "view" was avoiding a real collision — the heading used to read
         "force", which is itself a layout name — but that collision is gone now that the chip
         shows the CURRENT layout rather than a fixed word, so "layout" no longer clashes with
         anything beside it. -->
    <span class="group-label mono">layout</span>
    <div class="chip-row">
      <Popover.Root bind:open={showLayoutMenu}>
        <Popover.Trigger>
          {#snippet child({ props })}
            <button {...props} class="chip" class:active={showLayoutMenu}
              title={availableLayouts.find((l) => l.value === layout)?.title} data-testid="layout-trigger">
              <span class="lbl mono">{availableLayouts.find((l) => l.value === layout)?.label ?? layout}</span>
              <span class="arr mono">{showLayoutMenu ? '▲' : '▼'}</span>
            </button>
          {/snippet}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content class="filter-popover" sideOffset={6}>
            {#each availableLayouts as l (l.value)}
              {@const why = l.blocked?.() ?? null}
              <button class="chip small" class:active={layout === l.value} title={why ?? l.title}
                disabled={!!why} data-testid={`layout-${l.value}`} data-view-param="layout"
                onclick={() => { layout = l.value; showLayoutMenu = false; }}>
                <span class="lbl mono">{l.label}{#if why}<span class="muted"> · {why}</span>{/if}</span>
              </button>
            {/each}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {#if interactiveAvailable}
        <!-- F285.1: one on/off switch (Matt, 2026-11-07: "a single toggle off/on for now"). -->
        <button class="chip" class:active={interactiveOn} aria-pressed={interactiveOn} data-testid="interactive-toggle" data-view-param="interactive"
          title={interactiveOn ? 'Back to the full view: connections and every entity' : 'Interactive: hide the connections and show only what has a preview, as previews'}
          onclick={() => (interactive = !interactive)}>
          <span class="lbl mono">interactive</span>
        </button>
        {#if interactiveOn && interactableKeys?.size}
          <button class="chip" class:active={physicsOn} aria-pressed={physicsOn} data-testid="physics-toggle" data-view-param="physics"
            title={physicsOn ? 'Stop, and put everything back where it was' : 'Physics: the previews fall, float and swing, and can be picked up and thrown'}
            onclick={() => (physics = !physics)}>
            <span class="lbl mono">physics</span>
          </button>
        {/if}
        {#if interactiveOn && interactableKeys?.size === 0}
          <span class="muted mono interactive-empty" data-testid="interactive-empty">nothing here has a preview yet</span>
        {/if}
      {/if}

      {#if perspective === 'statements'}
      <Popover.Root bind:open={showDetailMenu}>
        <Popover.Trigger>
          {#snippet child({ props })}
            <button {...props} class="chip" class:active={detailLevel !== 'detailed' || showDetailMenu}
              title={detail.title}>
              <span class="lbl mono">{detail.label}</span>
              <span class="arr mono">{showDetailMenu ? '▲' : '▼'}</span>
            </button>
          {/snippet}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content class="filter-popover" sideOffset={6}>
            {#each DETAIL_LEVELS as level (level.id)}
              <button class="chip small" class:active={detailLevel === level.id} title={level.title} data-view-param="detail"
                onclick={() => { detailLevel = level.id; showDetailMenu = false; }}>
                <span class="lbl mono">{level.label}</span>
              </button>
            {/each}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {:else}
        <button class="chip" onclick={() => provenanceControls.expanded = provenanceControls.expanded.size
          ? new Set() : new Set(sourceScene?.sources.flatMap((source) => source.groups.map((group) => group.key)) ?? [])}>
          {provenanceControls.expanded.size ? 'Collapse sets' : 'Expand sets'}
        </button>
      {/if}
    </div>
    <!--
      HIDDEN MUST BE VISIBLY HIDDEN (Matt's own condition on this feature). A canvas that is
      quietly missing 900 facts is not a cleaner graph, it is a graph that lies about its size.
      The node count is the one that answers "is it less cluttered"; the fact count is the one
      that answers "what did that cost me".
    -->
    {#if perspective === 'statements' && detailHidden.statements > 0}
      <span class="depth-hidden mono" title="Hidden from the canvas only. Every fact is still in the graph, and still listed in a node's panel.">
        {detailHidden.nodes} node{detailHidden.nodes === 1 ? '' : 's'} ·
        {detailHidden.statements} fact{detailHidden.statements === 1 ? '' : 's'} hidden
      </span>
    {/if}
    {#if podMode}
      <span class="pod-indicator mono" title="Pod view is on — arrivals from your currents drift in translucent until you accept them. Toggle it on the Graph tab.">🐋 pod</span>
    {/if}
  </div>

  <!-- COMPARE (F306.2): the two provenances and the legend. Present only while the layout is on. -->
  {#if layout === 'compare'}
    <div class="overlay-group compare-panel" data-testid="compare-panel">
      <span class="group-label mono">compare</span>
      {#if compareSources.length < 2}
        <p class="compare-note mono" data-testid="compare-needs-sources">The compare layout needs two documents; only {compareSources.length} here. Add another from ingest, then come back.</p>
      {:else}
        <div class="compare-pickers">
          <label class="compare-pick mono"><span class="compare-swatch" style="background: {resolveCompareColors(settings().compareColors).a}"></span>
            <select class="detail-select" aria-label="First source" data-testid="compare-source-a" data-view-param="a" value={compareA ?? ''} onchange={(e) => (compareA = e.currentTarget.value)}>
              {#each compareSources as src (src.id)}<option value={src.id} disabled={src.id === compareB}>{src.title}</option>{/each}
            </select></label>
          <label class="compare-pick mono"><span class="compare-swatch" style="background: {resolveCompareColors(settings().compareColors).b}"></span>
            <select class="detail-select" aria-label="Second source" data-testid="compare-source-b" data-view-param="b" value={compareB ?? ''} onchange={(e) => (compareB = e.currentTarget.value)}>
              {#each compareSources as src (src.id)}<option value={src.id} disabled={src.id === compareA}>{src.title}</option>{/each}
            </select></label>
        </div>
        {#if compareView}
          <ul class="compare-legend mono" data-testid="compare-legend" aria-label="Compare legend">
            {#each compareLegendRows as row (row.id)}
              <li data-testid={`compare-legend-${row.id}`} data-count={row.count}><span class="compare-swatch" style="background: {row.color}"></span>{row.count} {row.label}</li>
            {/each}
          </ul>
          <p class="compare-note mono" data-testid="compare-matched-by">
            {#if compareView.model.matchedBy === 'meaning'}Shared = both say it, matched by meaning as well as exact wording.
            {:else}Shared = identical statements only.
              <button class="chip small" onclick={() => (compareByMeaning = true)} title="Loads the embedding model if it is not on this device yet">also match by meaning</button>{/if}
            {#if compareView.model.counts.outside > 0}{compareView.model.counts.outside} statement{compareView.model.counts.outside === 1 ? '' : 's'} from somewhere else stay quiet below.{/if}
          </p>
        {/if}
      {/if}
    </div>
  {/if}

  <!-- PREVIEWS — one mode, not two booleans that can contradict each other. "preview all" spreads
       every thumbnail so they are all visible; "auto-expand" blows the selected one up to cover
       most of the graph. Both at once meant the overlay hid the collage, so they are exclusive. -->
  <div class="overlay-group">
    <span class="group-label mono">previews</span>
    <div class="chip-row">
      <Popover.Root bind:open={showPreviewMenu}>
        <Popover.Trigger>
          {#snippet child({ props })}
            <button
              {...props}
              class="chip"
              class:active={previewMode !== 'manual' || showPreviewMenu}
              title={PREVIEW_MODE_HINTS[previewMode]}
            >
              <span class="lbl mono">{PREVIEW_MODE_LABELS[previewMode]}</span>
              <span class="arr mono">{showPreviewMenu ? '▲' : '▼'}</span>
            </button>
          {/snippet}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content class="filter-popover" sideOffset={6}>
            {#each PREVIEW_MODES as mode (mode)}
              <button
                class="chip small"
                class:active={previewMode === mode}
                title={PREVIEW_MODE_HINTS[mode]}
                onclick={() => {
                  updateSettings({ previewMode: mode, ...legacyFlagsFor(mode) });
                  showPreviewMenu = false;
                }}
              >
                <span class="lbl mono">{PREVIEW_MODE_LABELS[mode]}</span>
              </button>
            {/each}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  </div>

  <!-- BACKGROUND (F58.9.16) — whatever the space has behind it. A splat: surround or backdrop, scale,
       focal point (3D only; the settings are not drawn in 2D), the same component the Graphs tab uses.
       A Three.js example: its name, Load/Stop and Interact, driven by the SAME session as the floating bar. -->
  {#if (backgroundSplat && !use2D && webglAvailable) || backgroundExample}
  <details class="background-disclosure" data-testid="graph-background-settings">
    <summary class="mono">Background</summary>
    <div class="overlay-group background-controls">
    {#if backgroundSplat && !use2D && webglAvailable}<BackgroundSettingsControls />{/if}
    {#if backgroundExample && backgroundExampleSession}
      <div class="bg-example-row mono" role="group" aria-label="Background in view settings">
        <BackgroundExampleControls session={backgroundExampleSession} url={backgroundExample} bind:interact={backgroundInteract}
          onclear={() => setBackgroundExample(null)} />
      </div>
    {/if}
    </div>
  </details>
  {/if}

  <!-- TIMELINE CONTROLS (visible only when timeline layout is active) -->
  {#if layout === 'timeline'}
  <div class="overlay-group">
    <span class="group-label mono">timeline</span>
    <div class="timeline-controls">
      <div class="timeline-row">
        <span class="timeline-label mono">zoom</span>
        <!-- Logarithmic, 0.25x to 10x (Matt, 2026-10-07: "it needs to go tighter together, and
             also not up to 50x"). Below 1x the dated entries draw closer than the full range; a
             linear 1-50 slider spent almost all of its travel on zooms nobody used. -->
        <input
          type="range"
          min={TIMELINE_ZOOM_MIN_EXP}
          max={TIMELINE_ZOOM_MAX_EXP}
          step="any"
          value={Math.log2(timelineZoom)}
          oninput={(e) => (timelineZoom = 2 ** Number((e.currentTarget as HTMLInputElement).value))}
          aria-label="Timeline zoom"
          class="timeline-slider"
        />
        <span class="timeline-value mono">{formatTimelineZoom(timelineZoom)}</span>
      </div>
      {#if perspective === 'sources'}
        <p class="muted mono">by the day each source was added</p>
      {:else}
      <div class="timeline-row">
        <span class="timeline-label mono">show</span>
        <div class="chip-row">
          <button
            class="chip chip-sm"
            class:active={timelineTimeSource === 'event'}
            onclick={() => { timelineTimeSource = 'event'; timelineCenter = null; }}
          ><span class="lbl mono">event dates</span></button>
          <button
            class="chip chip-sm"
            class:active={timelineTimeSource === 'ingested'}
            onclick={() => { timelineTimeSource = 'ingested'; timelineCenter = null; }}
          ><span class="lbl mono">ingested</span></button>
        </div>
      </div>
      {/if}
      {#if timelineCenter !== null}
      <div class="timeline-row">
        <button
          class="chip chip-sm"
          onclick={() => { timelineCenter = null; timelineZoom = 1; }}
        ><span class="lbl mono">reset view</span></button>
      </div>
      {/if}
    </div>
  </div>
  {/if}

  <div class="chip-row" role="group" aria-label="Graph renderer">
    <button class="chip" aria-pressed={flat} onclick={() => { use2D = true; updateSettings({ prefer2D: true }); }}>2D</button>
    <button class="chip" aria-pressed={!flat} onclick={leaveFlat}>3D</button>
  </div>
{/snippet}

<!-- Graph chrome: hidden whenever the landing is up (see showingLanding). -->
{#if !showingLanding && (statements().length > 0 || sources().length > 0)}
  <div class="perspective-switch" class:banner-offset={officialKbActive()} role="group" aria-label="Graph perspective">
    <button aria-pressed={perspective === 'statements'} data-view-param="perspective" onclick={() => switchPerspective('statements')}>Statements</button>
    <button aria-pressed={perspective === 'sources'} data-view-param="perspective" onclick={() => switchPerspective('sources')}>Sources</button>
  </div>
{/if}

<!-- Graph chrome. Hidden for the marketing landing, but NOT for the sources-empty state,
     which is where somebody picks their first source. -->
{#if perspective === 'sources' && !showingLanding}
  <SourcesExplorer statements={statements()} sources={sources()} bind:controls={provenanceControls} bind:selected
    bind:adding={addingSource}
    showAll={layout === 'force' || layout === 'timeline'} onscene={(scene) => sourceScene = scene} {graphTools} assetFor={nodeAssetFor}
    onentity={(key) => { switchPerspective('statements'); selected = key; }} />
{/if}
{#if canvasMode}
<div class="viewport">
  <section
    class="graph"
    aria-label={perspective === 'sources' ? 'Sources graph' : showingLanding ? 'Getting started' : 'Knowledge graph'}
    onpointermove={onGraphPointerMove}
    class:graph-landing={showingLanding}
    data-graph-renderer={showingLanding ? 'landing' : flat ? '2d' : '3d'}
    data-graph-ready={graph3DReady}
    data-graph-perspective={perspective}
    data-provenance-nodes={perspective === 'sources' ? sourceScene?.nodes.size : undefined}
    data-provenance-links={perspective === 'sources' ? sourceScene?.edges.length : undefined}
    data-drawn-entities={perspective === 'statements' ? drawnEntityCount : undefined}
    data-graph-settled={showingLanding || graphSettled}
    data-spotlit-count={shellySpotlight().length}
    class:bg-example-live={backgroundExampleLive && !showingLanding}
    class:bg-example-interact={backgroundInteract && !showingLanding}
  >
  {#if backgroundExample && perspective === 'statements' && !showingLanding}
    {#key backgroundExample}
      <ThreeExampleBackground url={backgroundExample} bind:live={backgroundExampleLive} bind:interact={backgroundInteract} bind:session={backgroundExampleSession} />
    {/key}
  {/if}
  {#if showingSourcesEmpty}
    {#if sources().length === 0 && statements().length === 0}
      <div class="sources-empty"><h2>Start with a source</h2><p>Add a document, a note or a link. Then write statements from it.</p>
        {#if !addingSource}<button class="cta" onclick={() => (addingSource = true)}>Add a source</button>{/if}</div>
    {:else}
      <div class="sources-empty"><h2>Select sources to explore</h2><p>Choose up to five sources from the source picker.</p></div>
    {/if}
  {:else if showingLanding}
    <LandingPage />
  {:else}
    <GraphCanvas
      renderer={flat ? '2d' : '3d'}
      props2d={graphProps2d}
      props3d={graphProps3d}
    >
      {#snippet onFailure(error)}
        <div class="no-webgl">
          <p class="no-webgl-title mono">3D graph error</p>
          <p class="no-webgl-sub">{(error as Error)?.message ?? 'WebGL context could not be created.'}</p>
          <button class="cta" style="margin-top:0.75rem;" onclick={() => { use2D = true; resetPerfMonitor(); updateSettings({ prefer2D: true }); }}>switch to 2D view →</button>
        </div>
      {/snippet}
    </GraphCanvas>
  {/if}

  </section>
</div>
{/if}

<!-- Floating filter UI overlay — hidden whenever the landing is up (see showingLanding).
     Desktop: always-open SnapPanel. Compact: bottom sheet behind the FAB below. -->
{#if perspective === 'statements' && isCompact() && !showingLanding && !filterSheetOpen}
  <button class="filter-fab mono" onclick={() => (filterSheetOpen = true)} aria-label="View settings">☰ view settings</button>
{/if}
{#if perspective === 'statements' && !showingLanding}
<!-- The desktop panel shows only a header snippet, never `title` (that is the phone sheet's), so the
     panel had no visible name on desktop (Matt's 0.2.6 dev review). Phones keep the sheet's title row. -->
{#snippet viewSettingsHeader()}
  <div class="vs-header mono">view settings</div>
{/snippet}
<AdaptivePanel corner="top-left" width={360} minWidth={240} maxWidth={800} zIndex={300} title="View settings" header={isCompact() ? undefined : viewSettingsHeader} open={isCompact() ? filterSheetOpen : true} onOpenChange={(o) => (filterSheetOpen = o)}>
  <!-- Saved views only: with none saved, a picker with one choice explained nothing (Matt, 2026-10-27). -->
  {#if (settings().researchViews ?? []).length > 0}
    <div class="focused-view-controls">
      <label>Saved view<select aria-label="Saved view" data-view-param="view" value={activeSpaceView?.id ?? ''} onchange={e => { const v = e.currentTarget.value; void updateQuery((params) => { if (v) params.set('view', v); else params.delete('view'); }, () => page.state); }}>
        <option value="">Whole space</option>{#each settings().researchViews ?? [] as view}<option value={view.id}>{view.name}</option>{/each}
      </select></label>
      {#if activeSpaceView}
        <!-- Counts named things only: a value such as "10 kWh" is drawn as a node but is not one of them. -->
        <p data-testid="space-view-count">Showing {canvasProjection.entities.size} of {canvasProjection.candidateEntities} things{#if canvasProjection.hiddenStatements > 0}; {canvasProjection.hiddenStatements} statements are hidden from the canvas and still in this space{/if}.</p>
      {/if}
    </div>
  {/if}

<div class="overlay-inner">

  <!-- FILTERS -->
  <div class="overlay-group">
    <span class="group-label mono">filters</span>
    <div class="chip-row">
      <button class="chip" class:active={activeFilters.has('hubs')} onclick={() => toggleFilter('hubs')} data-view-param="f" title="Show only highly-connected hub nodes">
        <span class="num">{hubs.length}</span>
        <span class="lbl mono">hubs</span>
      </button>
      <button class="chip" class:active={activeFilters.has('islands')} onclick={() => toggleFilter('islands')} data-view-param="f" title="Show only isolated nodes with no connections">
        <span class="num">{islandNodes.length}</span>
        <span class="lbl mono">islands</span>
      </button>
      {#if dichotomyKeys.length > 0}
        <button class="chip" class:active={activeFilters.has('dichotomy')} onclick={() => toggleFilter('dichotomy')} data-view-param="f"
          title="Entities that say drastically different things about themselves — conflicts to fix, or natural dichotomies to preserve. The best place to look before a merge.">
          <span class="num" class:has-conflict={conflictCount > 0}>{dichotomyKeys.length}</span>
          <span class="lbl mono">dichotomy{conflictCount > 0 ? ` (${conflictCount}⚠)` : ''}</span>
        </button>
      {/if}
      {#if leapKeys.length > 0}
        <button class="chip" class:active={activeFilters.has('leaps')} onclick={() => toggleFilter('leaps')} data-view-param="f" title="Cross-graph leap nodes — jump to another graph">
          <span class="num">{leapKeys.length}</span>
          <span class="lbl mono">jumps</span>
        </button>
      {/if}
      <button class="chip" class:active={activeFilters.has('confirmed')} onclick={() => toggleFilter('confirmed')} data-view-param="f" title="Show confirmed facts">
        <span class="num">{visibleConfirmedCount}</span>
        <span class="lbl mono">confirmed</span>
      </button>
      <button class="chip" class:active={activeFilters.has('pending')} onclick={() => toggleFilter('pending')} data-view-param="f" title="Show pending facts awaiting your review">
        <span class="num">{visiblePendingCount}</span>
        <span class="lbl mono">pending</span>
      </button>
      <!-- F223.11: proposals and questions, beside confirmed and pending. Shown only when the space holds one. -->
      {#if visibleProposedCount > 0 || activeFilters.has('proposed')}
        <button class="chip" class:active={activeFilters.has('proposed')} onclick={() => toggleFilter('proposed')} data-view-param="f" title="Show only facts that belong to a proposal's options">
          <span class="num">{visibleProposedCount}</span>
          <span class="lbl mono">proposed</span>
        </button>
      {/if}
      {#if visibleQuestionCount > 0 || activeFilters.has('questions')}
        <button class="chip" class:active={activeFilters.has('questions')} onclick={() => toggleFilter('questions')} data-view-param="f" title="Show only open questions: facts whose answer is not known yet">
          <span class="num">{visibleQuestionCount}</span>
          <span class="lbl mono">questions</span>
        </button>
      {/if}
      {#if focusOptionId}
        <button class="chip active" onclick={() => { focusOptionId = null; focusCited = []; }} title="Stop showing one proposal option">
          <span class="lbl mono">option {focusOptionId} ✕</span>
        </button>
        <OptionDecision optionId={focusOptionId} />
      {/if}
      <!-- Sources filter chip -->
      <Popover.Root bind:open={showSourceFilter} onOpenChange={(o) => { if (o) showTypeFilter = false; }}>
        <Popover.Trigger>
          {#snippet child({ props })}
            <button
              {...props}
              class="chip"
              class:active={selectedSources.size > 0 || activeFilters.has('no-source') || showSourceFilter}
            >
              <span class="num">{selectedSources.size > 0 || activeFilters.has('no-source') ? selectedSources.size + (activeFilters.has('no-source') ? 1 : 0) : sources().filter(s => s.kind !== 'analysis').length}</span>
              <span class="lbl mono">sources</span>
              <span class="arr mono">{showSourceFilter ? '▲' : '▼'}</span>
            </button>
          {/snippet}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content class="filter-popover" sideOffset={6}>
            {#each sources().filter(s => s.kind !== 'analysis') as src (src.id)}
              <button class="chip small" class:active={selectedSources.has(src.id)} data-view-param="src" onclick={() => toggleSource(src.id)}>
                {src.title.length > 24 ? src.title.slice(0, 24) + '…' : src.title}
              </button>
            {/each}
            {#if manualStatements.length > 0}
              <button
                class="chip small"
                class:active={activeFilters.has('no-source')}
                onclick={() => toggleFilter('no-source')} data-view-param="f"
              >
                <span class="lbl mono">manual</span>
                <span class="num">{manualStatements.length}</span>
              </button>
            {/if}
            {#if selectedSources.size > 0 || activeFilters.has('no-source')}
              <button class="chip small chip-clear" data-view-param="src" onclick={() => { selectedSources = new Set(); activeFilters.delete('no-source'); activeFilters = new Set(activeFilters); }}>clear</button>
            {/if}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      <!-- Types filter chip -->
      {#if activeEntityTypes.length > 0 || untypedSubjectIris.size > 0}
        <Popover.Root bind:open={showTypeFilter} onOpenChange={(o) => { if (o) showSourceFilter = false; }}>
          <Popover.Trigger>
            {#snippet child({ props })}
              <button
                {...props}
                class="chip"
                class:active={selectedTypes.size > 0 || activeFilters.has('no-type') || showTypeFilter}
              >
                <span class="num">{selectedTypes.size > 0 || activeFilters.has('no-type') ? selectedTypes.size + (activeFilters.has('no-type') ? 1 : 0) : activeEntityTypes.length}</span>
                <span class="lbl mono">types</span>
                <span class="arr mono">{showTypeFilter ? '▲' : '▼'}</span>
              </button>
            {/snippet}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content class="filter-popover" sideOffset={6}>
              {#each activeEntityTypes as t}
                <button
                  class="chip small type-chip"
                  class:active={selectedTypes.has(t.iri)}
                  onclick={() => toggleType(t.iri)} data-view-param="types"
                  style="--type-color: {t.color}"
                >
                  <span class="type-dot" style="background: {t.color}"></span>
                  <span class="lbl mono">{t.label}</span>
                  <span class="num">{typeCounts.get(t.iri) ?? 0}</span>
                </button>
              {/each}
              {#if untypedSubjectIris.size > 0}
                <button
                  class="chip small"
                  class:active={activeFilters.has('no-type')}
                  onclick={() => toggleFilter('no-type')} data-view-param="f"
                >
                  <span class="lbl mono">no type</span>
                  <span class="num">{untypedSubjectIris.size}</span>
                </button>
              {/if}
              {#if selectedTypes.size > 0 || activeFilters.has('no-type')}
                <button class="chip small chip-clear" data-view-param="types" onclick={() => { selectedTypes = new Set(); activeFilters.delete('no-type'); activeFilters = new Set(activeFilters); }}>clear</button>
              {/if}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      {/if}
    </div>
    <!-- F223.10: names how the canvas draws a fact's standing. Shape and line carry it, never colour alone. -->
    {#if visibleProposedCount + visibleQuestionCount > 0}
      <ul class="standing-legend mono" aria-label="How facts are drawn">
        <li><span class="sw sw-held"></span>held: solid line</li>
        {#if visibleProposedCount > 0}<li><span class="sw sw-proposed"></span>proposed: dashed, hollow</li>{/if}
        {#if visibleQuestionCount > 0}<li><span class="sw sw-question">?</span>question: dashed, hollow, half strength</li>{/if}
      </ul>
    {/if}
  </div>

  {@render graphTools()}

  <!-- Graph package & sync lives in the GRAPHS tab (/kb), alongside sources, predicates
       and the graph registry. It was buried in this filter panel behind a disclosure,
       collapsed "so the panel stays short" — which was the tell: it did not belong here.
       A filter panel should filter. Graph management has its own tab because it matters. -->

</div>
</AdaptivePanel>
{/if}

<!-- Searching a graph you cannot see is not a thing anybody wants; hidden with the rest of the
     graph chrome whenever the landing is up (see showingLanding). -->
{#if !showingLanding}
<SearchBar
  statements={perspective === 'sources' ? [...visible, ...statements()] : statements()}
  onselectnode={selectGraphNode}
  onselectstatement={(_, subjectKey) => selectGraphNode(subjectKey)}
  onshellyquery={!aiOn('chat') ? null : (q) => requestShellyChat(q)}
  onshellyopen={() => setShellyChatOpen(true)}
/>
{/if}

<!-- Multi-select action panel — shown when 2+ nodes selected via Ctrl+click -->
{#if perspective === 'statements' && multiSelected.size >= 2}
  {@const [nodeA, nodeB] = multiSelectedList}
  <div class="multisel-panel">
    <span class="multisel-count mono">{multiSelected.size} selected</span>
    <div class="multisel-nodes">
      {#each multiSelectedList as n (n.key)}
        <span class="multisel-tag mono">{n.label}</span>
      {/each}
    </div>
    <div class="multisel-actions">
      <button class="np-act-btn" disabled={!iriFromNodeKey(nodeA.key) || !iriFromNodeKey(nodeB.key)}
        title={iriFromNodeKey(nodeA.key) && iriFromNodeKey(nodeB.key) ? '' : 'only entities can be merged, not literal values'}
        data-view-param="sels" onclick={() => {
        selected = nodeA.key;
        mergeTarget = nodeB.iri;
        multiSelected = new Set();
        showMergeUI = true;
      }}>⟷ merge</button>
      <button class="np-act-btn np-act-primary" disabled={!iriFromNodeKey(nodeA.key)}
        title={iriFromNodeKey(nodeA.key) ? '' : 'a literal value cannot be the subject of a relation'}
        data-view-param="sels" onclick={() => {
        selected = nodeA.key;
        multiSelected = new Set();
        showRelationUI = true;
      }}>+ relate</button>
      <button class="np-act-btn np-act-primary" onclick={() => reckonWithIris(multiSelectedList.map((n) => n.iri))}
        title="open the Reckoning page with the statements about these chosen">⚖ Reckon with these</button>
      <button class="np-act-btn np-act-set" onclick={createSetFromSelection} title="group these nodes into a reusable collection">⬡ group as collection</button>
      <button class="np-act-btn" data-view-param="sels" onclick={() => (multiSelected = new Set())}>✕ clear</button>
    </div>
  </div>
{/if}

<!-- Always-visible node labels — outer wrapper positions (GPU), inner handles hover scale -->
<!-- transition:fade handles distance-culling enter/exit; dim-hidden handles dimMode + selected -->
<!-- Always-visible node labels — shared GraphLabels overlay (F92). The asset thumbnail and leap
     badge are page-specific, passed as snippets so this page keeps them and their styling. -->
{#snippet assetFace(a: NodeAsset)}
  {#if a.kind === 'image'}
    <img src={a.url} alt="" loading="lazy" />
  {:else if a.kind === 'camera'}
    <CameraStill base={go2rtcBase} name={a.url} />
  {:else if a.kind === 'video'}
    <video src={a.url} muted loop autoplay playsinline></video>
  {:else if a.kind === 'audio'}
    ♪ Sound
  {:else if a.kind === 'three'}
    ◈ Three.js
  {:else if a.kind === 'splat'}
    ✦ Splat
  {:else}
    ◈ 3D
  {/if}
{/snippet}
{#if physicsItems && canvasMode}
  <PhysicsField items={physicsItems} gutters={assetGutters} action={(n) => interactionLabel(n.key, n.label)} onopen={(k) => void runInteraction(k)} onbehavior={(k, b) => void setBehavior(k, b)}>
    {#snippet face(n)}
      {@const a = nodeAssetFor(iriFromNodeKey(n.key))}
      {#if a}<span class="physics-face" class:words={a.kind === 'glb' || a.kind === 'splat' || a.kind === 'three' || a.kind === 'audio'} style="--side: {nodePreviewSize}px">{@render assetFace(a)}</span>{/if}
    {/snippet}
  </PhysicsField>
{/if}
{#if canvasMode && !physicsItems}
<GraphLabels labels={nodeLabels} {selected} {hoverTarget} dimMode={perspective === 'statements' && dimMode} {highlightedSet} {labelFontSize}>
  {#snippet preview(n)}
    {@const sourceNode = perspective === 'sources' ? sourceScene?.nodes.get(n.key) : undefined}
    {#if sourceNode?.kind === 'group'}
      <button class="source-set-preview" aria-label={`Inspect set ${sourceNode.group.label}`} onclick={() => selected = n.key}>
        <span class="set-card-icon" aria-hidden="true">▦</span><span><strong>{sourceNode.group.label}</strong><small>{sourceNode.group.members.length} members</small></span>
      </button>
    {/if}
    <!-- Show the node image when previews are forced on, OR for the focused/selected/highlighted
         nodes. Click it to expand large (→ fullscreen). Hidden while it is the expanded one. -->
    <!-- Under an active filter, "preview all" means all the nodes the filter kept — not all nodes
         in the graph. Filters here DIM rather than remove, so without the dimMode clause every
         preview stayed at full brightness and the filter looked broken. -->
    {#if (previewsShownFor(n.key) || interactableKeys?.has(n.key) || n.key === selected || highlightedSet.has(n.key)) && n.key !== expandedAssetKey}
      {@const a = nodeAssetFor(iriFromNodeKey(n.key))}
      {#if a}
        {@const thumbPx = nodePreviewSize * (n.key === selected ? SELECTED_NODE_SCALE : 1)}
        {@const dims = `width: ${thumbPx}px; height: ${thumbPx}px;`}
        <button
          type="button"
          class="node-preview-thumb"
          class:glb-badge={a.kind === 'glb' || a.kind === 'splat' || a.kind === 'three'}
          style={dims}
          aria-label={interactiveOn ? interactionLabel(n.key, n.label) : `Open asset for ${n.label}`}
          title={interactiveOn ? interactionLabel(n.key, n.label) : undefined}
          data-testid={`asset-open-${(iriFromNodeKey(n.key) ?? n.key).split(/[/#:]/).pop()}`}
          onclick={(e) => { e.stopPropagation(); if (interactiveOn) void runInteraction(n.key); else openNodeFromThumb(n.key); }}
        >
          {@render assetFace(a)}
        </button>
      {/if}
    {/if}
  {/snippet}
  {#snippet after(n)}
    {#if n.key === selected && entityLeap}
      <button
        class="leap-badge mono"
        onclick={jumpToLeap}
        disabled={leapImporting || flyToGhost}
        title={entityLeap.kind === 'url' ? 'Open in new tab' : entityLeap.kind === 'app' ? 'Navigate' : `Jump to ${entityLeap.label ?? 'target graph'}`}
        transition:fade={{ duration: 150 }}
      >
        <span class="leap-badge-arrow">{entityLeap.kind === 'url' ? '↗' : '⟶'}</span>
        <span class="leap-badge-label">{entityLeap.label ?? (entityLeap.kind === 'kb' ? entityLeap.target.slice(0, 8).toUpperCase() : entityLeap.target)}</span>
      </button>
    {/if}
  {/snippet}
</GraphLabels>

<!-- Layout anchor labels (source/type/hub cluster markers) -->
{#each markerLabels as m (m.key)}
  <div
    class="marker-label mono"
    style="left: {m.x}px; top: {m.y}px; --mc: {m.color};"
  >
    {m.label}
  </div>
{/each}
{/if}

<!-- Hover content tooltip — full text for literal nodes; an entity's description when it has no preview image (F322) -->
{#if hoverContent && !gifActiveKey}
  <div
    class="hover-content-tooltip"
    style="left: {gifPointerX + 14}px; top: {gifPointerY + 18}px;"
    transition:fade={{ duration: 120 }}
  >
    {hoverContent}
  </div>
{/if}

<!-- Long-hover preview (GIF and/or metadata card) -->
{#if gifActiveKey}
  {@const activeIri = iriFromNodeKey(gifActiveKey)}
  {@const gifSrc = previewUrlFor(activeIri)}
  {@const activeMeta = hoverMeta?.iri === activeIri ? hoverMeta : null}
  {#if gifSrc || activeMeta}
    <div
      class="gif-preview"
      style="left: {gifPointerX + 16}px; top: {gifPointerY - 8}px;"
      in:gifReveal
      out:fade={{ duration: 120 }}
    >
      {#if gifSrc}
        <img src={gifSrc} alt="entity preview" />
      {/if}
      {#if activeMeta}
        <div class="hover-meta-card">
          {#if !gifSrc && hoverContent}
            <!-- F322: the type card replaces the tooltip after the hover delay, so the description rides inside it -->
            <p class="hover-meta-desc">{hoverContent}</p>
          {/if}
          <span class="hover-meta-type mono">{activeMeta.typeDef.icon2d ?? ''} {activeMeta.typeDef.label}</span>
          {#each activeMeta.fields as f}
            <div class="hover-meta-row">
              <span class="hover-meta-label mono">{f.label}</span>
              <span class="hover-meta-value">{f.value}</span>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
{/if}

<!-- Asset viewer — LARGE: covers most of the graph; clicking the surrounding
     graph (not the asset) collapses to normal; its labelled image/3D control opens fullscreen. -->
{#if expandedAsset && !assetFullscreen}
  <!-- Centred in the space BETWEEN the side panels, not on the whole viewport. `inset: 0` plus
       max-width:80vw put the image under the filter panel on the left and the node-details panel
       on the right, so the first thing you saw after clicking a thumbnail was your own UI covering
       the picture. Both panels are SnapPanels the user can drag and resize, so the gutters are
       measured each time rather than hardcoded to the 360/320 defaults. -->
  <div
    class="asset-large"
    data-testid="asset-large"
    class:placing-hidden={!!placementMode.iri}
    style="--gutter-left: {assetGutters.left}px; --gutter-right: {assetGutters.right}px;"
    transition:fade={{ duration: 140 }}
  >
    {#if expandedAsset.kind === 'image'}
      <button type="button" class="asset-expand-control" aria-label="View image fullscreen" onclick={() => (assetFullscreen = true)}>
        <img src={expandedAsset.url} alt="expanded asset" data-testid="asset-image" />
      </button>
    {:else if expandedAsset.kind === 'video'}
      <!-- Uploaded video assets do not include a separate caption file. Keep playback user-initiated;
           a fake empty captions track would be more misleading than documenting that limitation. -->
      <!-- svelte-ignore a11y_media_has_caption -->
      <video class="asset-media" data-testid="asset-video" src={expandedAsset.url} controls preload="metadata" playsinline></video>
    {:else if expandedAsset.kind === 'audio'}
      <audio class="asset-audio" data-testid="asset-audio" src={expandedAsset.url} controls preload="metadata"></audio>
    {:else if expandedAsset.kind === 'camera'}
      <!-- Live only while open: closing the asset unmounts the player and ends the WebRTC session. -->
      <div class="asset-camera" data-testid="asset-camera">
        {#key expandedAsset.url}<CameraPlayer base={go2rtcBase} name={expandedAsset.url} maxHeight="78vh" />{/key}
      </div>
    {:else if expandedAsset.kind === 'three'}
      <div class="asset-media asset-glb">
        {#key expandedAsset.url}<ThreeExampleViewer url={expandedAsset.url} />{/key}
      </div>
    {:else if expandedAsset.kind === 'splat'}
      <div class="asset-media asset-glb asset-splat" aria-label="Gaussian splat, generated">
        {#key expandedAsset.url}<AssetSplatViewer url={expandedAsset.url} orientation={splatOrientationFor(statements(), expandedAsset.url)} />{/key}
        <!-- Inside the splat's own box, top left: the viewer's top-right controls sit beside the
             search bar, and a wider button there slid underneath it (the e2e click was
             intercepted, 2026-10-14). -->
        <div class="asset-bg-action">
          {#if backgroundSplat === expandedAsset.url}
            <button class="asset-bg-toggle mono" data-testid="asset-bg-toggle" onclick={() => setBackgroundSplat(null)} title="Stop using this splat as the space background">Clear background</button>
          {:else}
            <button class="asset-bg-toggle mono" data-testid="asset-bg-toggle" onclick={() => setBackgroundSplat(expandedAsset!.url)} title="Show this splat behind the graph in this space">Set as background</button>
          {/if}
          {#if expandedAssetKey && iriFromNodeKey(expandedAssetKey)}<SplatPlacementControls iri={iriFromNodeKey(expandedAssetKey)!} />{/if}
        </div>
      </div>
    {:else}
      <div
        class="asset-media asset-glb"
        role="button"
        tabindex="0"
        aria-label="View 3D asset fullscreen"
        onclick={() => (assetFullscreen = true)}
        onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); assetFullscreen = true; } }}
      >
        {#key expandedAsset.url}<AssetGlbViewer url={expandedAsset.url} />{/key}
      </div>
    {/if}
    <div class="asset-controls">
      <button onclick={() => (assetFullscreen = true)} title="Fullscreen">⛶</button>
      <button onclick={collapseAsset} title="Close" data-testid="asset-large-close">✕</button>
    </div>
  </div>
{/if}

<!-- Asset viewer — FULLSCREEN: images, video, and 3D/GLB. Click the backdrop to
     step back to large; ✕ or Esc closes. -->
{#if expandedAsset && assetFullscreen}
  <div
    class="asset-fullscreen"
    role="dialog"
    aria-modal="true"
    aria-label="Fullscreen asset"
    tabindex="-1"
    onclick={(event) => { if (event.target === event.currentTarget) assetFullscreen = false; }}
    onkeydown={(event) => {
      if (event.key === 'Escape') {
        // The window handler owns the next Escape (large → closed). Keep this first Escape
        // inside the dialog so fullscreen steps back to large instead of collapsing both.
        event.stopPropagation();
        assetFullscreen = false;
      }
    }}
    transition:fade={{ duration: 140 }}
  >
    {#if expandedAsset.kind === 'image'}
      <img src={expandedAsset.url} alt="fullscreen asset" />
    {:else if expandedAsset.kind === 'video'}
      <!-- svelte-ignore a11y_media_has_caption -->
      <video class="asset-fs-media" src={expandedAsset.url} controls preload="metadata" playsinline></video>
    {:else if expandedAsset.kind === 'audio'}
      <audio class="asset-audio" src={expandedAsset.url} controls preload="metadata"></audio>
    {:else if expandedAsset.kind === 'camera'}
      <div class="asset-camera asset-camera-fs" data-testid="asset-camera">
        {#key expandedAsset.url}<CameraPlayer base={go2rtcBase} name={expandedAsset.url} maxHeight="94vh" />{/key}
      </div>
    {:else if expandedAsset.kind === 'three'}
      <div class="asset-fs-media asset-glb">
        {#key expandedAsset.url}<ThreeExampleViewer url={expandedAsset.url} />{/key}
      </div>
    {:else if expandedAsset.kind === 'splat'}
      <div class="asset-fs-media asset-glb">
        {#key expandedAsset.url}<AssetSplatViewer url={expandedAsset.url} orientation={splatOrientationFor(statements(), expandedAsset.url)} />{/key}
      </div>
    {:else}
      <div class="asset-fs-media asset-glb">
        {#key expandedAsset.url}<AssetGlbViewer url={expandedAsset.url} />{/key}
      </div>
    {/if}
    <button class="asset-fs-close" use:focusOnMount onclick={collapseAsset} title="Close (Esc)">✕</button>
  </div>
{/if}


<!-- Keyboard nav hint (shown briefly when a node is selected) -->
{#if selected && navHistory.length === 0}
  <div class="kb-hint mono">
    <span>tab/→ next</span>
    <span>⌫ back</span>
    <span>esc deselect</span>
  </div>
{/if}

<!-- Sources panel (independent overlay) -->
{#if showSourcesPanel}
  <section class="sources-overlay">
    <div class="sources-header">
      <h3 class="sources-title mono">sources</h3>
      <button class="ghost" onclick={() => (showSourcesPanel = false)}>✕</button>
    </div>
    <SourcesPanel />
  </section>
{/if}

<!-- Unified node panel — shown when a node is selected -->
{#if isCompact() && storySelection && activeStoryId() !== null && perspective === 'statements' && selected && nodeDetails}
  <button class="story-sel-chip mono" onclick={() => (storySelection = false)} aria-label="Show details: {nodeDetails.label}">
    <span class="story-sel-name">{nodeDetails.label}</span> · details ↑
  </button>
{/if}
{#if making}
  {@const iri = selected ? iriFromNodeKey(selected) : null}
  <OutputPanel id={making} about={iri ?? ''} aboutName={iri ? (nodeDetails?.label ?? '') : ''} onpick={(id) => (making = id)} onclose={() => (making = null)} />
{/if}
{#if perspective === 'statements' && !making && selected && nodeDetails && !(isCompact() && assetFullscreen && (expandedAsset?.kind === 'three' || expandedAsset?.kind === 'camera')) && !(isCompact() && storySelection && activeStoryId() !== null)}
  {@const info = nodeDetails}
  <AdaptivePanel corner="bottom-right" width={320} minWidth={240} maxWidth={800} zIndex={300} title={info.label} open={true} onOpenChange={(o) => { if (!o) { selected = null; editingLabel = false; showMergeUI = false; showRelationUI = false; showMergeReview = false; } }} extraStyle="max-height: calc(100vh - {132 + notificationStackHeight.get()}px)">
    {#snippet header()}
    <!-- Header: name + type + close -->
    <div class="np-header">
      <div class="np-title-row">
        {#if editingLabel && selectedIri}
          <input
            class="np-label-input mono"
            bind:value={labelDraft}
            onkeydown={onLabelKeydown}
            onblur={saveLabel}
            use:focusOnMount
          />
        {:else if selectedIri}
          <button class="np-label-btn" onclick={startEditLabel} title="click to edit label">
            <h3 class="np-label mono">{info.label}</h3>
            <span class="edit-hint mono">✎</span>
          </button>
        {:else}
          <!-- A literal / blank node is a value, not an entity: it has no label, type or names
               of its own to edit (a literal cannot be the subject of a triple). -->
          <h3 class="np-label mono" title="this node is a value, not an entity, so it has no label or type to edit">{info.label}</h3>
        {/if}
        {#if selectedIri}
        <Select
          value={info.typeDef?.iri ?? ''}
          class="np-type-select"
          options={[{value: '', label: 'no type'}, ...allTypes().map(t => ({value: t.iri, label: t.label}))]}
          onchange={async (newTypeIri) => {
            const entityIri = iriFromNodeKey(selected);
            if (!entityIri) return;
            const { v4: uuidv4 } = await import('uuid');
            const oldType = statements().find(s =>
              s.s.kind === 'iri' && s.s.value === entityIri && s.p.value === RDF_TYPE &&
              s.status !== 'rejected' && s.status !== 'superseded'
            );
            if (oldType) await setStatus(oldType.id, 'rejected');
            if (newTypeIri) {
              const now = Date.now();
              await addStatements([{
                id: uuidv4(),
                s: { kind: 'iri', value: entityIri },
                p: { kind: 'iri', value: RDF_TYPE },
                o: { kind: 'iri', value: newTypeIri },
                g: { kind: 'iri', value: 'urn:kbase:source/manual' },
                sourceId: 'manual',
                confidence: 1.0,
                status: 'confirmed',
                createdAt: now,
                updatedAt: now
              }]);
            }
          }}
        />
        {/if}
      </div>
      <button class="ghost np-close-btn" onclick={() => { selected = null; editingLabel = false; showMergeUI = false; showRelationUI = false; showMergeReview = false; }}>✕</button>
    </div>
    {/snippet}
    <div class="np-body">
      {#if selected && splatDemand.deferred.has(selected) && !splatDemand.requested.has(selected)}
        <!-- F58.9: a heavy entity splat is not loaded at startup (ENTITY_SPLAT_STARTUP_BUDGET). -->
        <button class="np-act-btn np-act-primary np-load-splat" onclick={() => splatDemand.request(selected!)}
          title="This splat has {(splatDemand.counts.get(selected) ?? 0).toLocaleString()} Gaussians, so it waits to be asked for">
          ✦ Load 3D splat
        </button>
      {/if}
      <!-- Also known as — every other name this node answers to (entities only) -->
      {#if selectedIri}
      <div class="np-aliases">
        <p class="np-conn-title mono">also known as</p>
        <div class="np-alias-list">
          {#each nodeAliases as alias (alias.id)}
            <span class="np-alias-chip mono" class:np-alias-pending={alias.status === 'pending'}>
              {alias.o.kind === 'literal' ? alias.o.value : ''}
              {#if alias.status === 'pending'}<span class="np-alias-flag" title="proposed by normalisation — confirm in review">?</span>{/if}
              <button class="np-alias-x" title="remove this name" onclick={() => removeAlias(alias.id)}>×</button>
            </span>
          {/each}
          {#if addingAlias}
            <input
              class="np-alias-input mono"
              bind:value={aliasDraft}
              onkeydown={onAliasKeydown}
              onblur={addAlias}
              placeholder="another name…"
              use:focusOnMount
            />
          {:else}
            <button class="np-alias-add mono" onclick={() => (addingAlias = true)} title="add another name for this node">+ name</button>
          {/if}
        </div>
      </div>
      {:else}
        <p class="hint mono">this node is a value, not an entity — names, types, merges and relations apply to the entity that holds it.</p>
      {/if}

    <!-- Pod arrival actions (F29.3) — shown when pod view is on and this node hasn't been accepted yet -->
    {#if podMode && selectedIsArrival && !selected?.startsWith('src:')}
      <div class="np-action-row np-pod-actions">
        <span class="np-pod-label mono">🐋 arrival</span>
        <button class="np-act-btn np-pod-accept" onclick={acceptArrival}>✓ accept</button>
        <button class="np-act-btn np-pod-dismiss" onclick={dismissArrival}>✕ dismiss</button>
      </div>
    {/if}

    <!-- Action row — always visible, at the top (not for source nodes) -->
    {#if !showMergeUI && !showRelationUI && !selected?.startsWith('src:')}
      {#if confirmingDelete}
        <div class="np-action-row np-action-confirm" class:np-action-protected={deleteProtection.protected}>
          {#if deleteProtection.protected}
            <span class="np-confirm-warn mono">⚠ are you sure? {deleteProtection.reason}</span>
          {/if}
          <span class="np-confirm-label mono">delete {deleteTargets.length} fact{deleteTargets.length !== 1 ? 's' : ''}?</span>
          <button class="np-act-btn np-act-danger" onclick={confirmDelete}>{deleteProtection.protected ? 'delete anyway' : 'confirm'}</button>
          <button class="np-act-btn" onclick={() => (confirmingDelete = false)}>cancel</button>
        </div>
      {:else}
        <div class="np-action-row">
          {#if selectedIsSet}
            <button class="np-act-btn np-act-set" onclick={selectSetMembers} title="multi-select this set's members to act on them">⬡ select {selectedSetMemberCount} members</button>
          {/if}
          {#if selectedIri}
            <button class="np-act-btn" onclick={() => (showMergeUI = true)}>⟷ merge</button>
            <button class="np-act-btn np-act-primary" onclick={() => (showRelationUI = true)}>+ relate</button>
            <button class="np-act-btn" onclick={() => reckonWithIris([selectedIri!])}
              title="open the Reckoning page with the statements about this chosen">⚖ Reckon with these</button>
          {/if}
          <button class="np-act-btn np-act-danger" onclick={deleteSelected}>✕ delete</button>
        </div>
      {/if}
    {/if}

    <!-- Preview: definition text + preview image (replaces hover tooltips on touch devices) -->
    {#if selectedContent || entityGifUrl}
      <div class="np-preview">
        {#if entityGifUrl}
          <img class="np-preview-img" src={entityGifUrl} alt="entity preview" />
        {/if}
        {#if selectedContent}
          <p class="np-preview-text">{selectedContent}</p>
        {/if}
      </div>
    {/if}

    {#if selected?.startsWith('i:') && audioMap.get(iriFromNodeKey(selected) ?? '')}
      <!-- F337: on a phone this sheet covers the node, so its sound plays from here. -->
      <audio class="sound-detail" data-testid="sound-detail" src={audioMap.get(iriFromNodeKey(selected)!)} controls preload="metadata"></audio>
    {/if}

    {#if nodeSources.length > 0}
      <section class="np-sources" aria-label="Node sources">
        <h4 class="np-conn-title mono">sources</h4>
        {#each nodeSources as source (source.id)}
          <div data-source-id={source.id}>
            <button class="np-conn-row np-source-link" onclick={() => showEntitySource(source)}
              aria-label={`Show ${source.title} in Sources`}>
              <span class="conn-source">{source.title}</span><span aria-hidden="true">↗</span>
            </button>
            <details class="np-atoms-details" open>
              <summary>{source.statements.length} Atom{source.statements.length === 1 ? '' : 's'}</summary>
              {#each source.statements as statement (statement.id)}
                <div data-atom-id={statement.id} class="np-atom-wrapper">
                  <StatementCard {statement} compact showGraph={false} />
                </div>
              {/each}
            </details>
          </div>
        {/each}
      </section>
    {/if}

    <!-- Quick connections -->
    {#if info.outgoing.length > 0 || info.incoming.length > 0}
      <div class="np-connections">
        {#if info.outgoing.length > 0}
          <p class="np-conn-title mono">outgoing</p>
          {#each info.outgoing.slice(0, 5) as rel}
            <button class="np-conn-row" onclick={() => (selected = rel.targetKey)}>
              <span class="conn-pred mono">·{rel.predicate}·</span>
              <span class="conn-target">{rel.target}</span>
            </button>
          {/each}
          {#if info.outgoing.length > 5}
            <span class="np-more mono">+{info.outgoing.length - 5} more</span>
          {/if}
        {/if}
        {#if info.incoming.length > 0}
          <p class="np-conn-title mono" style="margin-top: 0.5rem;">incoming</p>
          {#each info.incoming.slice(0, 5) as rel}
            <button class="np-conn-row" onclick={() => (selected = rel.sourceKey)}>
              <span class="conn-source">{rel.source}</span>
              <span class="conn-pred mono">·{rel.predicate}·</span>
            </button>
          {/each}
          {#if info.incoming.length > 5}
            <span class="np-more mono">+{info.incoming.length - 5} more</span>
          {/if}
        {/if}
      </div>
    {/if}

    <!-- Links: URL and local-path -->
    {#if selected?.startsWith('i:')}
      {@const isDocument = info.typeDef?.iri === 'urn:kbase:type/Document'}
      {@const hasLinks = entityLinks.urls.length > 0 || entityLinks.localPaths.length > 0}
      {#if hasLinks || addingLink || isDocument}
        <div class="np-links" class:prominent={isDocument}>
          <p class="np-conn-title mono" style={isDocument ? '' : 'margin-top: 0.5rem;'}>links</p>

          {#each entityLinks.urls as st (st.id)}
            <div class="link-row">
              <a href={st.o.value} target="_blank" rel="noopener noreferrer" class="link-url mono" title={st.o.value}>
                ↗ {st.o.value.length > 44 ? st.o.value.slice(0, 44) + '…' : st.o.value}
              </a>
              <button class="link-rm" onclick={() => removeLink(st.id)} title="remove">✕</button>
            </div>
          {/each}

          {#each entityLinks.localPaths as st (st.id)}
            <div class="link-row link-row--local">
              <span class="link-path mono" title={st.o.value}>📁 {st.o.value.length > 38 ? '…' + st.o.value.slice(-38) : st.o.value}</span>
              <button class="link-rm" onclick={() => removeLink(st.id)} title="remove">✕</button>
            </div>
            <p class="link-warn-inline mono">⚠ local path — only resolves on this machine</p>
          {/each}

          {#if addingLink}
            <div class="link-add-form">
              <div class="link-kind-row">
                <label class="link-kind-opt mono"><input type="radio" bind:group={newLinkKind} value="url"> url</label>
                <label class="link-kind-opt mono"><input type="radio" bind:group={newLinkKind} value="local-path"> local path</label>
              </div>
              {#if newLinkKind === 'local-path'}
                <p class="link-warn-banner mono">⚠ local paths export to .ttl as literal strings but only resolve on this machine.</p>
              {/if}
              <input
                class="link-input"
                type={newLinkKind === 'url' ? 'url' : 'text'}
                placeholder={newLinkKind === 'url' ? 'https://…' : '/path/to/file'}
                bind:value={newLinkValue}
                onkeydown={onLinkKeydown}
                use:focusOnMount
              />
              <div class="link-add-buttons">
                <button class="primary" onclick={saveLink} disabled={!newLinkValue.trim()}>save</button>
                <button onclick={() => { addingLink = false; newLinkValue = ''; }}>cancel</button>
              </div>
            </div>
          {:else}
            <button class="link-add-btn mono" onclick={() => { addingLink = true; newLinkKind = 'url'; }}>+ add link</button>
          {/if}
        </div>
      {:else}
        <button class="link-add-btn mono link-add-btn--inline" onclick={() => { addingLink = true; newLinkKind = 'url'; }}>+ add url / path</button>
      {/if}
    {/if}

    <!-- F34.5: pass / fail / note on a step of a release review space (shown only on nodes that carry a review verdict) -->
    {#if selected?.startsWith('i:')}
      <ReviewVerdict entityIri={iriFromNodeKey(selected) ?? ''} />
    {/if}

    <!-- Per-entity 3D model -->
    {#if selected?.startsWith('i:')}
      <div class="np-icon3d">
        <span class="np-conn-title mono" style="margin-top:0.4rem;">3D model</span>
        {#if editingIcon3d}
          <input
            class="link-input"
            type="url"
            placeholder="https://…/model.glb"
            bind:value={icon3dDraft}
            onkeydown={(e) => { if (e.key === 'Enter') saveEntityIcon3d(); if (e.key === 'Escape') { editingIcon3d = false; icon3dDraft = ''; } }}
            use:focusOnMount
          />
          <div class="link-add-buttons">
            <button class="primary" onclick={saveEntityIcon3d} disabled={!icon3dDraft.trim()}>save</button>
            <button onclick={() => { editingIcon3d = false; icon3dDraft = ''; }}>cancel</button>
          </div>
        {:else if entityIcon3dUrl}
          <div class="link-row">
            <span class="link-url mono" title={entityIcon3dUrl}>
              ◈ {entityIcon3dUrl.length > 40 ? '…' + entityIcon3dUrl.slice(-38) : entityIcon3dUrl}
            </span>
            <button class="link-rm" onclick={() => { icon3dDraft = entityIcon3dUrl; editingIcon3d = true; }} title="edit">✎</button>
            <button class="link-rm" onclick={clearEntityIcon3d} title="remove">✕</button>
          </div>
        {:else}
          <div class="icon3d-pick-row">
            <label class="icon3d-file-btn mono">
              📁 choose .glb
              <input type="file" accept=".glb,.gltf" style="display:none"
                onchange={async (e) => {
                  const input = e.currentTarget as HTMLInputElement;
                  const file = input.files?.[0];
                  if (!file) return;
                  const dataUrl = await new Promise<string>((res) => {
                    const r = new FileReader();
                    r.onload = () => res(r.result as string);
                    r.readAsDataURL(file);
                  });
                  icon3dDraft = dataUrl;
                  await saveEntityIcon3d();
                  input.value = '';
                }} />
            </label>
            <span class="icon3d-or mono">or</span>
            <button class="link-add-btn mono" onclick={() => { editingIcon3d = true; icon3dDraft = ''; }}>paste url</button>
          </div>
        {/if}
      </div>
    {/if}

    {#if selected?.startsWith('i:') && liveStreamMap.get(iriFromNodeKey(selected) ?? '')}
      <!-- F115 (kb:camera-wall): on a phone the details sheet covers the marker's still, so the live
           view needs its own way in here. -->
      <div class="camera-detail">
        <span class="camera-detail-label mono">Camera · go2rtc stream {liveStreamMap.get(iriFromNodeKey(selected)!)}</span>
        <button onclick={() => { expandedAssetKey = selected; assetFullscreen = isCompact(); }}>Watch live</button>
      </div>
    {/if}
    {#if selected?.startsWith('i:') && iriFromNodeKey(selected)}
      {@const exampleIri = iriFromNodeKey(selected)!}
      {#key exampleIri}
        <ThreeExampleEditor value={threeExampleMap.get(exampleIri) ?? ''} disabled={officialKbActive()}
          isBackground={!!backgroundExample && backgroundExample === threeExampleMap.get(exampleIri)}
          onbackground={(on) => setBackgroundExample(on ? threeExampleMap.get(exampleIri) ?? null : null)}
          onchange={(url) => setThreeExample(exampleIri, url)}
          onopen={() => { expandedAssetKey = selected; assetFullscreen = isCompact(); }} />
      {/key}
    {/if}

    <!-- Per-entity image preview (hover card) -->
    {#if selected?.startsWith('i:')}
      <div class="np-icon3d">
        <span class="np-conn-title mono" style="margin-top:0.4rem;">image preview</span>
        {#if entityGifUrl}
          <div class="gif-thumb-row">
            <img class="gif-thumb" src={entityGifUrl} alt="entity preview" />
            <button class="link-rm" onclick={clearEntityGif} title="remove image">✕</button>
          </div>
        {:else}
          <label class="icon3d-file-btn mono">
            📁 choose image
            <input type="file" accept="image/*,.svg" style="display:none"
              onchange={async (e) => {
                const file = (e.currentTarget as HTMLInputElement).files?.[0];
                if (!file) return;
                await assignEntityGif(file);
                (e.currentTarget as HTMLInputElement).value = '';
              }} />
          </label>
        {/if}
      </div>
    {/if}

    <!-- Per-entity 2D icon (replaces emoji on 2D graph nodes) -->
    {#if selected?.startsWith('i:')}
      <div class="np-icon3d">
        <span class="np-conn-title mono" style="margin-top:0.4rem;">2D icon</span>
        {#if editingIcon2d}
          <input
            class="link-input"
            type="url"
            placeholder="https://…/icon.svg or /path/to/icon.png"
            bind:value={icon2dDraft}
            onkeydown={(e) => { if (e.key === 'Enter') saveEntityIcon2d(); if (e.key === 'Escape') { editingIcon2d = false; icon2dDraft = ''; } }}
            use:focusOnMount
          />
          <div class="link-add-buttons">
            <button class="primary" onclick={saveEntityIcon2d} disabled={!icon2dDraft.trim()}>save</button>
            <button onclick={() => { editingIcon2d = false; icon2dDraft = ''; }}>cancel</button>
          </div>
        {:else if entityIcon2dUrl}
          <div class="link-row">
            <img class="icon2d-thumb" src={entityIcon2dUrl} alt="2D icon" />
            <span class="link-url mono" title={entityIcon2dUrl}>
              {entityIcon2dUrl.length > 30 ? '…' + entityIcon2dUrl.slice(-28) : entityIcon2dUrl}
            </span>
            <button class="link-rm" onclick={() => { icon2dDraft = entityIcon2dUrl; editingIcon2d = true; }} title="edit">✎</button>
            <button class="link-rm" onclick={clearEntityIcon2d} title="remove">✕</button>
          </div>
        {:else}
          <div class="icon3d-pick-row">
            <label class="icon3d-file-btn mono">
              📁 choose image
              <input type="file" accept="image/*,.svg" style="display:none"
                onchange={async (e) => {
                  const file = (e.currentTarget as HTMLInputElement).files?.[0];
                  if (!file) return;
                  const dataUrl = await new Promise<string>((res) => {
                    const r = new FileReader();
                    r.onload = () => res(r.result as string);
                    r.readAsDataURL(file);
                  });
                  icon2dDraft = dataUrl;
                  await saveEntityIcon2d();
                  (e.currentTarget as HTMLInputElement).value = '';
                }} />
            </label>
            <span class="icon3d-or mono">or</span>
            <button class="link-add-btn mono" onclick={() => { editingIcon2d = true; icon2dDraft = ''; }}>paste url</button>
          </div>
        {/if}
      </div>
    {/if}

    <!-- Schema metadata fields (from entity type definition) -->
    {#if selected?.startsWith('i:') && info.typeDef?.schemaPredicates?.length}
      {@const entityIri = iriFromNodeKey(selected)!}
      <div class="np-schema-fields">
        <button
          class="np-schema-toggle mono"
          onclick={() => (showSchemaFields = !showSchemaFields)}
        >
          {info.typeDef.iri.startsWith('urn:kbase:type/Game') ? 'Game attributes' : 'metadata'} {showSchemaFields ? '▲' : '▼'}
          {#if schemaFieldValues.size > 0}
            <span class="schema-filled-badge">{schemaFieldValues.size}</span>
          {/if}
        </button>
        {#if showSchemaFields}
          <div class="schema-fields-body">
            {#each info.typeDef.schemaPredicates as predIri (predIri)}
              {@const slug = predIri.split('/').pop() ?? predIri}
              {@const inputType = predicateInputType(predIri)}
              {@const currentVal = schemaFieldValues.get(predIri) ?? ''}
              {@const inputId = `schema-field-${encodeURIComponent(predIri)}`}
              <div class="schema-field-row">
                <label class="schema-field-label mono" for={inputId}>{slug}</label>
                <input
                  id={inputId}
                  class="schema-field-input mono"
                  type={inputType}
                  value={currentVal}
                  placeholder="—"
                  onblur={(e) => saveSchemaField(entityIri, predIri, (e.target as HTMLInputElement).value)}
                  onkeydown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                />
              </div>
            {/each}
            <p class="schema-save-status" role="status">{schemaSaves ? 'Saving…' : schemaSaveMessage}</p>
          </div>
        {/if}
      </div>
    {/if}

    <!-- Jump (KB Leap) -->
    {#if selected?.startsWith('i:')}
      <div class="np-leap">
        <p class="np-conn-title mono" style="margin-top: 0.5rem;">jump</p>
        {#if entityLeap}
          <div class="link-row">
            <button class="leap-jump mono" onclick={jumpToLeap} disabled={leapImporting || flyToGhost} title={entityLeap.kind === 'url' ? 'open in new tab' : entityLeap.kind === 'app' ? 'navigate' : 'jump to target graph'}>
              {leapImporting || flyToGhost ? '...' : entityLeap.kind === 'url' ? '↗' : '⟶'}
            </button>
            <button class="leap-id mono" title={`${entityLeap.target}\nClick to navigate`} onclick={jumpToLeap} disabled={leapImporting || flyToGhost}>
              {entityLeap.label ?? (entityLeap.kind === 'kb' ? entityLeap.target.slice(0, 8).toUpperCase() : entityLeap.target)}
            </button>
            <button class="link-rm" onclick={() => copyText(entityLeap!.target)} title="copy target">⎘</button>
            <button class="link-rm" onclick={removeLeap} title="remove jump">✕</button>
          </div>
          {#if entityLeap.label && entityLeap.kind === 'kb'}
            <span class="leap-target-id mono">{entityLeap.target.slice(0, 8).toUpperCase()}</span>
          {/if}
        {:else if addingLeap}
          <div class="link-add-form">
            <input
              class="link-input"
              type="text"
              placeholder="Graph ID, URL, or app path"
              bind:value={newLeapId}
              onkeydown={(e) => { if (e.key === 'Enter') saveLeap(); if (e.key === 'Escape') { addingLeap = false; newLeapId = ''; newLeapLabel = ''; } }}
              use:focusOnMount
            />
            <input
              class="link-input"
              type="text"
              placeholder="label (optional)"
              bind:value={newLeapLabel}
              onkeydown={(e) => { if (e.key === 'Enter') saveLeap(); if (e.key === 'Escape') { addingLeap = false; newLeapId = ''; newLeapLabel = ''; } }}
            />
            <div class="link-add-buttons">
              <button class="primary" onclick={saveLeap} disabled={!newLeapId.trim()}>save</button>
              <button onclick={() => { addingLeap = false; newLeapId = ''; newLeapLabel = ''; }}>cancel</button>
            </div>
          </div>
        {:else}
          <button class="link-add-btn mono" onclick={() => { addingLeap = true; }}>+ add jump</button>
        {/if}
      </div>
    {/if}

    <!-- Statement accordion — collapsed by default -->
    {#if selectedStatements.length > 0}
      <button class="np-stmts-toggle" onclick={() => (expandedTriples = !expandedTriples)}>
        <span class="mono">{selectedStatements.length} fact{selectedStatements.length !== 1 ? 's' : ''}</span>
        <span class="np-stmts-arrow mono">{expandedTriples ? '▲' : '▼'}</span>
      </button>
      {#if expandedTriples}
        <div class="stack" role="region" aria-label="Node facts">
          {#each selectedStatements as st (st.id)}
            <StatementCard
              statement={st}
              compact={true}
              onclicksubject={(k) => (selected = k)}
              onclickpredicate={(k) => (selected = k)}
              onclickobject={(k) => (selected = k)}
              onhoverterm={(k) => (hoverTarget = k)}
            />
          {/each}
        </div>
      {/if}
    {:else}
      <p class="np-empty">no statements for this node</p>
    {/if}

    <!-- Merge form -->
    {#if showMergeUI}
      {@const mergeExists = statements().some((s) => s.s.value === mergeTarget || s.o.value === mergeTarget)}
      <div class="np-divider"></div>
      <div class="action-form">
        <p class="hint mono">merge <strong style="color:var(--accent)">{info.label}</strong> into:</p>
        <input
          type="text"
          bind:value={mergeTarget}
          list="merge-candidates"
          placeholder="search by name or paste IRI…"
          autocomplete="off"
        />
        <datalist id="merge-candidates">
          {#each graphNodeList.filter(n => n.key.startsWith('i:') && n.key !== selected) as node (node.key)}
            <option value={node.iri}>{node.label}</option>
          {/each}
        </datalist>
        {#if mergeTarget.trim()}
          <p class="target-preview mono">{mergeTarget.split('/').pop() || mergeTarget}</p>
          <p class="hint" style="margin-top: 0.3rem;">
            {mergeExists ? '✓ entity exists — review differences before merging.' : '○ new entity will be created.'}
          </p>
        {/if}
        <div class="form-buttons">
          {#if mergeTarget.trim() && mergeExists}
            <button class="primary" onclick={() => { showMergeReview = true; }}>review differences</button>
          {:else}
            <button class="primary" onclick={() => mergeConcepts(selected!, [])} disabled={!mergeTarget.trim()}>confirm merge</button>
          {/if}
          <button onclick={() => { showMergeUI = false; mergeTarget = ''; showMergeReview = false; }}>cancel</button>
        </div>
      </div>
    {/if}

    <!-- Relation builder -->
    {#if showRelationUI}
      <div class="np-divider"></div>
      <RelationBuilder
        subjectLabel={info.label}
        nodeList={graphNodeList}
        predicateList={existingPredicates}
        typeList={allTypes()}
        oncreate={handleCreateRelation}
        oncancel={() => (showRelationUI = false)}
      />
    {/if}

    </div><!-- np-body -->
  </AdaptivePanel>
{/if}

<!-- Full-screen merge review overlay -->
{#if showMergeReview && mergeTarget && selected}
  <MergeReview
    entityKeyA={selected}
    entityKeyB={`i:${mergeTarget}`}
    onConfirm={(keepKey: string, conflicts: { keepId: string; rejectId: string }[]) => mergeConcepts(keepKey, conflicts)}
    onCancel={() => { showMergeReview = false; }}
  />
{/if}

<!-- Analysis status / error toast -->
{#if analysisRunning()}
  <div class="analyze-toast running">
    <span class="toast-glyph">◈</span>
    <span class="toast-msg mono">analyzing…</span>
  </div>
{:else if lastAnalysisError()}
  <div class="analyze-toast error">
    <span class="toast-glyph">⚠</span>
    <span class="toast-msg mono">{lastAnalysisError()}</span>
  </div>
{/if}

<style>
  .focused-view-controls { display: grid; gap: 0.5rem; border-bottom: 1px solid var(--line); padding-bottom: 0.65rem; margin-bottom: 0.65rem; font-size: 0.75rem; }
  .focused-view-controls label { display: flex; justify-content: space-between; gap: 0.5rem; }
  .focused-view-controls select { min-width: 0; max-width: 65%; background: var(--surface); color: var(--ink); }
  .focused-view-controls p { color: var(--muted); margin: 0; }

  .source-set-preview { pointer-events: auto; display: flex; gap: 0.55rem; align-items: center; transform: translate(-50%, -110%); padding: 0.55rem 0.75rem; min-width: 130px; max-width: 230px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--rad); text-align: left; box-shadow: 0 3px 12px #0004; }
  .source-set-preview strong { display: block; font-size: 0.8rem; white-space: normal; }
  .source-set-preview small { display: block; font-size: 0.7rem; color: var(--muted); margin-top: 0.15rem; }
  .set-card-icon { font-size: 1.3rem; color: var(--accent); }
  :global(.source-set-preview + .node-label) { display: none; }
  .perspective-switch {
    position: fixed; z-index: 350; top: 0.75rem; left: 0.75rem;
    display: flex; gap: 0.25rem; padding: 0.25rem; background: var(--surface);
    border: 1px solid var(--line); border-radius: var(--rad);
  }
  .perspective-switch.banner-offset { top: 2.7rem; }
  .vs-header { padding: 0.55rem 0.9rem 0.2rem; font-size: 0.85rem; color: var(--accent); text-transform: uppercase; letter-spacing: 0.08em; cursor: grab; }
  .sources-empty { margin: 8rem auto; text-align: center; }
  .perspective-switch button { font-size: 0.8rem; min-height: 36px; padding: 0.4rem 0.7rem; }
  .perspective-switch button[aria-pressed='true'] { color: var(--accent); border-color: var(--accent); }
  @media (max-width: 1000px) {
    .perspective-switch, .perspective-switch.banner-offset {
      top: auto; bottom: calc(5.75rem + env(safe-area-inset-bottom));
      left: 50%; transform: translateX(-50%);
    }
    .perspective-switch button { min-height: 44px; }
  }
  /* ── Analysis toast ── */
  .analyze-toast {
    position: fixed;
    z-index: 380;
    bottom: calc(max(1rem, env(safe-area-inset-bottom)) + 68px);
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.45rem 1rem;
    border-radius: 999px;
    font-size: 0.75rem;
    backdrop-filter: blur(14px);
    pointer-events: none;
    animation: toast-in 0.2s ease-out;
  }
  @keyframes toast-in {
    from { opacity: 0; transform: translateX(-50%) translateY(8px); }
    to   { opacity: 1; transform: translateX(-50%) translateY(0); }
  }
  .analyze-toast.running {
    background: rgba(20, 20, 26, 0.85);
    border: 1px solid var(--data);
    color: var(--data);
  }
  .analyze-toast.error {
    background: color-mix(in srgb, var(--danger) 12%, rgba(20,20,26,0.9));
    border: 1px solid var(--danger);
    color: var(--danger);
    max-width: min(480px, 90vw);
    pointer-events: auto;
  }
  .toast-glyph {
    font-size: 0.85rem;
    flex-shrink: 0;
  }
  .toast-msg {
    font-size: 0.72rem;
    line-height: 1.4;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .analyze-toast.running .toast-glyph {
    animation: pulse 1.2s ease-in-out infinite;
  }
  @keyframes pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.35; }
  }

  .viewport {
    position: fixed;
    inset: 0;
    z-index: 3;
  }

  .graph {
    width: 100%;
    height: 100%;
    border: none;
    border-radius: 0;
    background: rgba(10, 10, 11, 0.5);
    overflow: hidden;
    margin: 0;
    position: relative;
  }
  /* A Three.js example background sits at z-index -1 inside this stage; isolating it keeps it above
     the stage's own backdrop but behind the graph. While it runs the backdrop is clear. */
  .graph { isolation: isolate; }
  .graph.bg-example-live { background: transparent; }
  .bg-example-row { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; font-size: .72rem; }
  /* Interact with background: the graph layer lets input through; the example's bar stays clickable. */
  .graph.bg-example-interact > :global(:not(.three-bg-layer):not(.three-bg-bar)) { pointer-events: none; }
  .graph-landing {
    overflow: visible; /* landing page scrolls inside its own container */
  }

  .overlay-inner {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.6rem 0.7rem;
  }

  /* Compact-only trigger that opens the filter/layout sheet (F36 phase 2b). */
  .filter-fab {
    position: fixed;
    top: 66px;
    left: 12px;
    z-index: 300;
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0 0.85rem;
    font-size: 0.8rem;
    color: var(--ink);
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
    cursor: pointer;
  }
  .filter-fab:hover {
    border-color: var(--accent);
  }

  .overlay-group {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .background-disclosure summary {
    padding: 0.45rem 0.2rem;
    font-size: 0.65rem;
    color: var(--muted);
    cursor: pointer;
  }
  .background-disclosure summary:hover { color: var(--ink); }
  .background-disclosure summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: var(--rad-sm);
  }
  .background-controls { padding-top: 0.35rem; }

  /* Collapsible graph-package / sync section — keeps the panel short by default */
  .pkg-disclosure {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    border-top: 1px solid var(--line);
    padding-top: 0.5rem;
  }
  .group-label {
    font-size: 0.52rem;
    text-transform: uppercase;
    letter-spacing: 0.2em;
    color: var(--muted);
    padding: 0 0.2rem;
    opacity: 0.7;
  }

  .standing-legend { list-style: none; margin: 0.5rem 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.25rem 0.8rem; font-size: 0.65rem; color: var(--muted); }
  .standing-legend li { display: flex; align-items: center; gap: 0.35rem; }
  .standing-legend .sw { display: inline-block; width: 1.4rem; height: 0; border-top: 2px solid var(--ink-2); }
  .standing-legend .sw-proposed { border-top: 2px dashed var(--data); }
  .standing-legend .sw-question { border: 1.5px dashed var(--ink-2); border-radius: 50%; width: 0.9rem; height: 0.9rem; line-height: 0.75rem; text-align: center; font-size: 0.6rem; color: var(--ink-2); opacity: 0.8; }
  .compare-panel { max-width: 22rem; }
  .compare-pickers { display: flex; flex-direction: column; gap: 0.3rem; }
  .compare-pick { display: flex; align-items: center; gap: 0.4rem; font-size: 0.6rem; color: var(--muted); }
  .compare-swatch { display: inline-block; width: 0.7rem; height: 0.7rem; border-radius: 50%; flex: none; }
  .compare-legend { list-style: none; margin: 0.4rem 0 0; padding: 0; display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.65rem; color: var(--ink-2); }
  .compare-legend li { display: flex; align-items: center; gap: 0.4rem; }
  .compare-note { font-size: 0.6rem; color: var(--muted); margin: 0.35rem 0 0; }
  .chip-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  /* layout + detail use the shared .chip / .filter-popover styling, like previews. */

  .detail-select {
    background: var(--surface);
    color: var(--fg);
    border: 1px solid var(--line);
    border-radius: 0.25rem;
    font-size: 0.6rem;
    padding: 0.2rem 0.3rem;
    flex: 1;
    min-width: 0;
  }

  /* Deliberately quiet but never absent: the count is a disclosure, not a warning. */
  .depth-hidden {
    font-size: 0.55rem;
    color: var(--muted);
    padding: 0 0.2rem;
    letter-spacing: 0.04em;
  }

  :global(.filter-popover) {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    padding: 0.5rem 0.6rem;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--rad);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
    max-width: 260px;
    z-index: 500;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.3rem 0.7rem;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    cursor: pointer;
    transition: all 0.15s;
  }
  .chip:hover {
    border-color: var(--muted-2);
    color: var(--ink-2);
  }
  .chip.active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent);
  }
  .chip.small {
    font-size: 0.68rem;
    padding: 0.2rem 0.55rem;
  }
  .chip-clear {
    color: var(--danger);
    border-color: color-mix(in srgb, var(--danger) 30%, var(--line));
  }
  .chip-clear:hover {
    background: color-mix(in srgb, var(--danger) 12%, var(--surface));
    color: var(--danger);
  }
  .chip .num {
    font-size: 1.1rem;
    font-family: var(--font-display);
  }
  .chip .lbl {
    font-size: 0.62rem;
    text-transform: uppercase;
    letter-spacing: 0.14em;
  }
  .chip .arr {
    font-size: 0.5rem;
    opacity: 0.6;
  }
  .chip-disabled {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.3rem 0.7rem;
    border-radius: var(--rad-sm);
    border: 1px solid color-mix(in srgb, var(--line) 40%, transparent);
    background: var(--surface);
    cursor: not-allowed;
    font-size: 0.62rem;
    text-transform: uppercase;
    letter-spacing: 0.14em;
    color: color-mix(in srgb, currentColor 35%, transparent);
  }
  .timeline-controls {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .timeline-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .timeline-label {
    font-size: 0.6rem;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: var(--muted);
    min-width: 2.2rem;
  }
  .timeline-slider {
    flex: 1;
    min-width: 80px;
    max-width: 140px;
    accent-color: var(--accent);
    height: 4px;
  }
  .timeline-value {
    font-size: 0.65rem;
    color: var(--muted);
    min-width: 2rem;
    text-align: right;
  }
  .chip-sm {
    padding: 0.2rem 0.5rem;
  }
  .chip-sm .lbl {
    font-size: 0.56rem;
  }
  .type-chip.active {
    background: color-mix(in srgb, var(--type-color) 15%, var(--surface));
    border-color: var(--type-color);
    color: var(--type-color);
  }
  .type-dot {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    flex-shrink: 0;
  }
  .empty, .no-webgl {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    gap: 0.5rem;
  }
  .no-webgl-title {
    font-size: 1.1rem;
    color: var(--ink-2);
    margin: 0;
    font-weight: 600;
  }
  .no-webgl-sub {
    font-size: 0.8rem;
    color: var(--muted);
    margin: 0;
    text-align: center;
    max-width: 380px;
    line-height: 1.5;
  }
  .no-webgl-links {
    display: flex;
    gap: 1rem;
    margin-top: 0.5rem;
  }
  .tagline {
    font-size: 0.85rem;
    color: var(--muted);
    text-align: center;
    line-height: 1.5;
    margin: 0;
  }
  .cta {
    margin-top: 0.75rem;
    font-family: var(--font-mono);
    font-size: 0.82rem;
    color: var(--accent);
  }
  /* ── Sources overlay (independent panel, bottom-right) ── */
  .sources-overlay {
    position: fixed;
    right: 36px; /* clear the right edge zone */
    bottom: 1rem;
    width: 320px;
    max-width: calc(100vw - 80px); /* 36px right + 36px left + breathing room */
    max-height: calc(100vh - 5rem);
    background: rgba(20, 20, 26, 0.92);
    backdrop-filter: blur(12px);
    border: 1px solid var(--line);
    border-radius: var(--rad);
    padding: 1rem 1.1rem;
    overflow-y: auto;
    z-index: 310;
    box-shadow: 0 8px 32px rgba(0,0,0,0.3);
  }
  .sources-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.75rem;
  }
  .sources-title {
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.18em;
    color: var(--accent);
    margin: 0;
  }

  /* ── Node panel body (inside SnapPanel) ── */
  .np-body {
    padding: 0.75rem 1rem 1rem;
  }
  /* The node panel SnapPanel gets an accent-colored border */
  :global(.snap-panel:has(.np-header)) {
    border-color: var(--accent);
    box-shadow: 0 8px 36px rgba(0,0,0,0.45),
                0 0 24px color-mix(in srgb, var(--accent) 10%, transparent);
  }

  /* Panel header (drag handle area inside SnapPanel) */
  .story-sel-chip {
    position: fixed; z-index: 340; right: 0.75rem; top: calc(env(safe-area-inset-top, 0px) + 5.4rem);
    max-width: min(70vw, 22rem); display: flex; gap: 0.25rem; align-items: center;
    padding: 0.45rem 0.75rem; min-height: 44px; border-radius: 999px; cursor: pointer;
    background: var(--surface); color: var(--accent); border: 1px solid var(--accent); font-size: 0.75rem;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
  }
  .story-sel-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; color: var(--ink); }
  .np-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.75rem 1rem 0.5rem;
    border-bottom: 1px solid var(--line);
    background: rgba(26, 155, 142, 0.06);
  }
  .np-title-row {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 0.4rem;
    flex: 1;
  }
  .np-label-btn {
    display: flex; align-items: baseline; gap: 0.35rem;
    background: none; border: none; cursor: pointer; padding: 0;
    text-align: left;
  }
  .np-label-btn:hover .edit-hint { opacity: 1; }
  .edit-hint {
    font-size: 0.62rem; color: var(--muted); opacity: 0;
    transition: opacity 0.15s;
  }
  .np-label {
    font-size: 1.05rem;
    color: var(--accent);
    margin: 0;
    font-weight: 700;
    letter-spacing: -0.01em;
    word-break: break-all;
  }
  .np-label-input {
    font-size: 1rem;
    font-family: var(--font-mono);
    font-weight: 700;
    color: var(--accent);
    background: var(--surface-2);
    border: 1px solid var(--accent);
    border-radius: var(--rad-sm);
    padding: 0.15rem 0.45rem;
    width: 100%;
    min-width: 120px;
    outline: none;
  }
  /* np-type-select is passed as class to Select → applied to .ui-select-trigger */
  :global(.np-type-select.ui-select-trigger) {
    font-size: 0.65rem;
    border-radius: 999px;
    padding: 0.1rem 0.5rem;
    min-width: 0;
    max-width: 140px;
  }
  .np-type-badge {
    font-family: var(--font-mono);
    font-size: 0.6rem;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: var(--c);
    border: 1px solid var(--c);
    border-radius: 999px;
    padding: 0.1rem 0.45rem;
    opacity: 0.85;
    white-space: nowrap;
  }
  .np-close-btn {
    flex-shrink: 0;
    padding: 0.15rem 0.4rem;
    font-size: 0.85rem;
    align-self: flex-start;
  }
  /* Action row */
  .np-action-row {
    display: flex;
    gap: 0.35rem;
    margin: 0.5rem 0 0.6rem;
    flex-wrap: wrap;
  }
  .np-action-confirm {
    align-items: center;
    flex-wrap: nowrap;
  }
  /* Protected-entity delete: warn spans a first line, buttons wrap below. */
  .np-action-protected {
    flex-wrap: wrap;
  }
  .np-confirm-warn {
    flex-basis: 100%;
    font-size: 0.64rem;
    line-height: 1.3;
    color: #e0a13c;
    white-space: normal;
    margin-bottom: 0.3rem;
  }
  .np-confirm-label {
    font-size: 0.67rem;
    color: var(--danger);
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .np-act-btn {
    font-family: var(--font-mono);
    font-size: 0.67rem;
    text-transform: lowercase;
    letter-spacing: 0.04em;
    padding: 0.3rem 0.65rem;
    border-radius: var(--rad-sm);
    border: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--ink-2);
    cursor: pointer;
    transition: all 0.12s;
    white-space: nowrap;
  }
  .np-act-btn:hover { border-color: var(--muted); color: var(--ink); }
  .np-act-primary {
    border-color: color-mix(in srgb, var(--accent) 45%, transparent);
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 8%, var(--surface-2));
  }
  .np-act-primary:hover { background: var(--accent-soft); border-color: var(--accent); }
  .np-act-set {
    border-color: color-mix(in srgb, #a78bfa 50%, transparent);
    color: #a78bfa;
    background: color-mix(in srgb, #a78bfa 8%, var(--surface-2));
  }
  .np-act-set:hover { border-color: #a78bfa; background: color-mix(in srgb, #a78bfa 16%, var(--surface-2)); }
  .np-act-danger {
    border-color: color-mix(in srgb, var(--danger) 35%, transparent);
    color: var(--danger);
    background: color-mix(in srgb, var(--danger) 8%, var(--surface-2));
  }
  .np-act-danger:hover { background: var(--danger); color: #fff; border-color: var(--danger); }
  /* Pod arrival actions (F29.3) — whale/ocean accent, distinct from standard actions */
  .np-pod-actions {
    align-items: center;
    background: #38bdf814;
    border: 1px solid #38bdf840;
    border-radius: var(--rad-sm);
    padding: 0.35rem 0.5rem;
  }
  .np-pod-label {
    font-size: 0.67rem;
    color: #38bdf8;
    letter-spacing: 0.04em;
    flex: 1;
  }
  .np-pod-accept {
    border-color: #38bdf860;
    color: #38bdf8;
    background: #38bdf81a;
  }
  .np-pod-accept:hover { background: #38bdf8; color: #06222f; border-color: #38bdf8; }
  .np-pod-dismiss {
    border-color: color-mix(in srgb, var(--danger) 35%, transparent);
    color: var(--danger);
    background: color-mix(in srgb, var(--danger) 8%, var(--surface-2));
  }
  .np-pod-dismiss:hover { background: var(--danger); color: #fff; border-color: var(--danger); }
  /* Statement accordion */
  .np-preview {
    padding: 0 0.75rem 0.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .np-preview-img {
    max-width: 100%;
    max-height: 120px;
    object-fit: contain;
    border-radius: var(--rad-sm);
    border: 1px solid var(--line);
  }
  .np-preview-text {
    font-size: 0.75rem;
    color: var(--ink-2);
    line-height: 1.45;
    margin: 0;
  }
  .np-leap {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding-top: 0.25rem;
    padding: 0 0.75rem 0.5rem;
  }
  .leap-jump {
    font-size: 0.8rem;
    color: #f59e0b;
    background: none;
    border: 1px solid transparent;
    border-radius: var(--rad-sm);
    cursor: pointer;
    padding: 0.1rem 0.3rem;
    transition: background 0.15s, border-color 0.15s;
  }
  .leap-jump:hover {
    background: rgba(245, 158, 11, 0.15);
    border-color: #f59e0b;
  }
  .leap-id {
    flex: 1;
    font-size: 0.72rem;
    color: #f59e0b;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    background: none;
    border: none;
    cursor: pointer;
    text-align: left;
    padding: 0;
    transition: text-decoration 0.12s;
  }
  .leap-id:hover {
    text-decoration: underline;
  }
  .leap-target-id {
    font-size: 0.62rem;
    color: var(--muted);
    padding: 0 0.1rem;
  }

  .np-icon3d {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding-top: 0.25rem;
  }
  .icon3d-pick-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .icon3d-file-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.65rem;
    padding: 0.2rem 0.55rem;
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    background: var(--surface-2);
    cursor: pointer;
    transition: border-color 0.12s, color 0.12s;
  }
  .icon3d-file-btn:hover { border-color: var(--accent); color: var(--accent); }
  .icon3d-or {
    font-size: 0.6rem;
    color: var(--muted);
    opacity: 0.6;
  }

  .np-stmts-toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 0.4rem 0.5rem;
    margin-top: 0.5rem;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    font-size: 0.72rem;
    color: var(--muted);
    cursor: pointer;
    transition: border-color 0.12s, background 0.12s;
    text-align: left;
  }
  .np-stmts-toggle:hover { border-color: var(--muted); color: var(--ink-2); background: var(--surface-2); }
  .np-stmts-arrow { font-size: 0.55rem; opacity: 0.6; }
  .np-divider {
    height: 1px;
    background: var(--line);
    margin: 0.75rem 0;
  }

  /* Quick connections */
  .np-sources {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    margin-bottom: 0.75rem;
  }
  .np-source-link { justify-content: space-between; width: 100%; min-height: 44px; overflow-wrap: anywhere; }
  .np-atoms-details { margin: 0.2rem 0 0.6rem; border-left: 2px solid var(--line); padding-left: 0.5rem; }
  .np-atoms-details summary { cursor: pointer; min-height: 44px; align-content: center; font-size: 0.75rem; color: var(--muted); }
  .np-atom-wrapper { margin-top: 0.3rem; }
  .np-connections {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }
  /* ── Synonyms (kb:node-synonyms) ─────────────────────────────────────── */
  .np-aliases {
    margin-bottom: 0.6rem;
    padding-bottom: 0.6rem;
    border-bottom: 1px solid var(--border);
  }
  .np-alias-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    align-items: center;
  }
  .np-alias-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.62rem;
    padding: 0.12rem 0.3rem 0.12rem 0.4rem;
    border: 1px solid var(--border);
    border-radius: 0.7rem;
    color: var(--fg);
    background: var(--surface);
  }
  /* A pending alias was PROPOSED by normalisation, not agreed to by anyone. It has to look
     different from a name the user typed, or the panel would launder a guess into a fact. */
  .np-alias-pending {
    border-style: dashed;
    color: var(--muted);
  }
  .np-alias-flag {
    color: var(--accent);
    font-weight: 600;
  }
  .np-alias-x,
  .np-alias-add {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--muted);
    padding: 0;
    line-height: 1;
  }
  .np-alias-x:hover { color: var(--accent); }
  .np-alias-add {
    font-size: 0.62rem;
    padding: 0.12rem 0.4rem;
    border: 1px dashed var(--border);
    border-radius: 0.7rem;
  }
  .np-alias-add:hover { color: var(--accent); border-color: var(--accent); }
  .np-alias-input {
    font-size: 0.62rem;
    padding: 0.12rem 0.4rem;
    border: 1px solid var(--accent);
    border-radius: 0.7rem;
    background: var(--surface);
    color: var(--fg);
    min-width: 8rem;
  }

  .np-conn-title {
    font-size: 0.58rem;
    text-transform: uppercase;
    letter-spacing: 0.15em;
    color: var(--muted);
    margin: 0 0 0.25rem;
  }
  .np-conn-row {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.28rem 0.5rem;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    font-size: 0.75rem;
    cursor: pointer;
    text-align: left;
    transition: border-color 0.12s, background 0.12s;
    color: var(--ink-2);
    min-height: 36px; /* touch-friendly tap target */
  }
  .np-conn-row:hover {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .conn-pred { font-size: 0.63rem; color: var(--muted); flex-shrink: 0; }
  .conn-target { color: var(--data); }
  .conn-source { color: var(--accent); }
  .np-more { font-size: 0.63rem; color: var(--muted); padding: 0.1rem 0.4rem; }
  .np-empty { font-size: 0.8rem; color: var(--muted); margin: 0; }

  /* Links section */
  .np-links {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.5rem 0.6rem;
    margin-top: 0.6rem;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
  }
  .np-links.prominent {
    background: color-mix(in srgb, var(--data) 6%, var(--surface));
    border-color: color-mix(in srgb, var(--data) 35%, transparent);
    margin-top: 0.35rem;
  }
  .link-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 28px;
  }
  .link-url {
    flex: 1;
    font-size: 0.72rem;
    color: var(--data);
    text-decoration: none;
    word-break: break-all;
    transition: color 0.12s;
  }
  .link-url:hover { color: var(--accent); text-decoration: underline; }
  .link-row--local { flex-wrap: wrap; align-items: flex-start; }
  .link-path {
    flex: 1;
    font-size: 0.72rem;
    color: var(--ink-2);
    word-break: break-all;
  }
  .link-rm {
    font-size: 0.6rem;
    color: var(--muted);
    background: none;
    border: none;
    cursor: pointer;
    padding: 0.1rem 0.25rem;
    border-radius: var(--rad-sm);
    flex-shrink: 0;
    transition: color 0.1s, background 0.1s;
  }
  .link-rm:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 12%, transparent); }
  .link-warn-inline {
    font-size: 0.62rem;
    color: #e8a030;
    margin: 0 0 0.15rem;
    padding: 0.15rem 0.35rem;
    background: color-mix(in srgb, #e8a030 8%, transparent);
    border-radius: var(--rad-sm);
    line-height: 1.4;
  }
  .link-warn-banner {
    font-size: 0.62rem;
    color: #e8a030;
    margin: 0;
    padding: 0.3rem 0.4rem;
    background: color-mix(in srgb, #e8a030 10%, transparent);
    border: 1px solid color-mix(in srgb, #e8a030 30%, transparent);
    border-radius: var(--rad-sm);
    line-height: 1.4;
  }
  .link-add-btn {
    font-size: 0.62rem;
    color: var(--muted);
    background: none;
    border: 1px dashed var(--line);
    border-radius: var(--rad-sm);
    padding: 0.2rem 0.5rem;
    cursor: pointer;
    align-self: flex-start;
    transition: color 0.12s, border-color 0.12s;
    margin-top: 0.1rem;
  }
  .link-add-btn:hover { color: var(--data); border-color: var(--data); }
  .link-add-btn--inline {
    margin-top: 0.5rem;
    font-size: 0.6rem;
  }
  .link-add-form {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding-top: 0.2rem;
  }
  .link-kind-row {
    display: flex;
    gap: 0.75rem;
  }
  .link-kind-opt {
    font-size: 0.68rem;
    color: var(--ink-2);
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }
  .link-input {
    padding: 0.35rem 0.5rem;
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    background: var(--surface-2);
    font-size: 0.78rem;
    color: var(--ink);
    font-family: var(--font-mono);
    outline: none;
    transition: border-color 0.12s;
  }
  .link-input:focus { border-color: var(--data); }
  .link-add-buttons { display: flex; gap: 0.4rem; }
  .link-add-buttons button { font-size: 0.78rem; padding: 0.3rem 0.65rem; }

  /* Statement stack */
  .stack { display: flex; flex-direction: column; gap: 0.5rem; margin-top: 0.4rem; }

  /* Merge / relate forms */
  .action-form { display: flex; flex-direction: column; gap: 0.55rem; padding: 0.25rem 0; }
  .action-form input {
    padding: 0.45rem 0.5rem;
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    background: var(--surface-2);
    font-size: 0.82rem;
    color: var(--ink);
    outline: none;
    transition: border-color 0.12s;
  }
  .action-form input:focus { border-color: var(--accent); }
  .form-buttons { display: flex; gap: 0.45rem; flex-wrap: wrap; }
  .form-buttons button { font-size: 0.8rem; padding: 0.4rem 0.75rem; }
  .hint { font-size: 0.75rem; color: var(--muted); margin: 0; }
  .target-preview {
    font-size: 0.78rem; color: var(--data); margin: 0;
    padding: 0.2rem 0.45rem; background: var(--data-soft); border-radius: var(--rad-sm);
  }

  /* ── Multi-select panel ── */
  .multisel-panel {
    position: fixed;
    bottom: 1.5rem;
    left: 50%;
    transform: translateX(-50%);
    z-index: 320;
    background: rgba(20, 20, 26, 0.92);
    backdrop-filter: blur(12px);
    border: 1px solid var(--line);
    border-radius: var(--rad);
    padding: 0.75rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 260px;
    max-width: 420px;
  }
  .multisel-count {
    font-size: 0.65rem;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: var(--accent);
  }
  .multisel-nodes {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .multisel-tag {
    font-size: 0.68rem;
    padding: 0.15rem 0.5rem;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 999px;
    color: var(--muted);
  }
  .multisel-actions {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  /* ── Always-visible node labels ── */
  /* Outer wrapper: GPU-composited positioning, transitions to fill 3-frame update gaps */
  .node-label-wrap {
    position: fixed;
    left: 0;
    top: 0;
    pointer-events: none;
    z-index: 10;
    will-change: transform;
    transition: transform 35ms linear;
  }
  /* Always-on preview thumbnail: sits centered above its label. The label is drawn above the
     anchor point by 5px and grows by up to 1.8x on hover (1.4em above its top edge at most), so the
     thumbnail's bottom edge clears that by 9px + 1.4em (Matt, 2026-10-14: the label covered it). */
  .node-preview-thumb {
    position: absolute;
    left: 0;
    top: 0;
    transform: translate(-50%, calc(-100% - 9px - 1.4 * var(--lfs, 11px)));
    object-fit: cover;
    border-radius: 8px;
    border: 1px solid var(--line);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
    background: var(--surface);
    padding: 0;
    pointer-events: auto;
    cursor: zoom-in;
    transition: transform 0.12s ease, box-shadow 0.12s ease;
  }
  .physics-face { display: block; width: var(--side); height: var(--side); border-radius: 7px; overflow: hidden; pointer-events: none; }
  .physics-face.words { width: auto; height: auto; padding: 0.4rem 0.6rem; font-family: var(--font-mono); font-size: 0.75rem; color: var(--accent); }
  .physics-face > :global(img), .physics-face > :global(video) { display: block; width: 100%; height: 100%; object-fit: cover; }
  .node-preview-thumb > img,
  .node-preview-thumb > video {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: inherit;
  }
  .node-preview-thumb:focus-visible,
  .asset-expand-control:focus-visible,
  .asset-glb:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .node-preview-thumb:hover {
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.55);
    border-color: var(--accent);
  }
  /* On touch the label's hit wrapper is a centred 45px box (the shared label overlay), so the anchor point is
     its centre, not its top-left corner. */
  @media (pointer: coarse) {
    .node-preview-thumb {
      left: 50%;
      top: 50%;
    }
  }

  /* ── Asset viewer: large (covers most of graph) + fullscreen ── */
  /* Placement mode hides the large preview at once, without waiting for its fade (the fade needs frames, and a heavy room can starve them). */
  .asset-large.placing-hidden { display: none; }
  .asset-large {
    position: fixed;
    /* Inset by the measured side-panel gutters so the image centres in the free space between
       them. A small extra margin keeps it from touching a panel edge. */
    top: 0;
    bottom: 0;
    left: calc(var(--gutter-left, 0px) + 0.75rem);
    right: calc(var(--gutter-right, 0px) + 0.75rem);
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none; /* clicks around the image fall through to the graph → collapse */
    z-index: 380;
  }
  .asset-large img,
  .asset-large .asset-media {
    /* 100% of the gutter-constrained box, not 80vw of the whole window — 80vw is wider than the
       space between two open panels, which is exactly how the image ended up underneath them. */
    max-width: 100%;
    max-height: 78vh;
    object-fit: contain;
    border-radius: var(--rad);
    border: 1px solid var(--line);
    box-shadow: 0 12px 48px rgba(0, 0, 0, 0.6);
    background: var(--surface-2);
    pointer-events: auto;
    cursor: zoom-in;
  }
  .asset-expand-control {
    max-width: 100%;
    max-height: 78vh;
    padding: 0;
    border: 0;
    background: transparent;
    pointer-events: auto;
    cursor: zoom-in;
  }
  .asset-expand-control img { display: block; }
  .asset-media { display: block; }
  .asset-audio { width: min(30rem, 80vw); }
  .sound-detail { width: 100%; margin: 0.5rem 0; }
  /* GLB canvas needs explicit dimensions (threlte fills its container). */
  .asset-glb {
    /* Needs explicit dimensions (threlte fills its container), but bounded by the same
       gutter-constrained box as the image — 80vw would slide under the panels. */
    width: min(100%, 900px);
    height: 78vh;
  }
  .asset-fs-media {
    max-width: 96vw;
    max-height: 94vh;
    border-radius: var(--rad-sm);
    box-shadow: 0 0 60px rgba(0, 0, 0, 0.7);
    pointer-events: auto;
  }
  /* A live camera: the player keeps its own aspect ratio; the box only bounds its width. */
  .asset-camera { width: min(100%, 1100px); pointer-events: auto; }
  .camera-detail { display: grid; gap: .4rem; margin-top: .75rem; justify-items: start; }
  .camera-detail-label { font-size: .7rem; color: var(--muted); }
  .camera-detail button { padding: .35rem .5rem; border: 1px solid var(--line); border-radius: 4px; color: var(--ink); background: var(--surface); cursor: pointer; font-size: .75rem; }
  .asset-camera-fs { width: 96vw; }
  .asset-fullscreen .asset-glb {
    width: 96vw;
    height: 94vh;
    max-width: none;
    max-height: none;
  }
  /* GLB thumbnail badge (nodes already render their model in-graph; this is the
     click target to open the fullscreen 3D viewer). */
  .node-preview-thumb.glb-badge {
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-mono);
    font-size: 0.7rem;
    color: var(--accent);
    background: var(--surface);
    width: auto !important;
    height: auto !important;
    padding: 0.2rem 0.45rem;
  }
  .asset-controls {
    /* ANCHORED TO THE IMAGE'S BOX, NOT THE VIEWPORT (Matt, 2026-09-24: "the preview X and
       fullscreen buttons are way off to the upper right and difficult to find").
       They were placed with `top:50%; left:50%` plus a translate of 40vw / -39vh — viewport
       units, so the wider the display the further they flew from the picture they belong to,
       ending up in a corner with nothing around them. .asset-large is already inset to the
       free space between the side panels, so its own top-right corner is where a person
       looks. */
    position: absolute;
    top: 0.75rem;
    right: 0.75rem;
    display: flex;
    gap: 0.5rem;
    pointer-events: auto;
  }
  .asset-splat { position: relative; }
  .asset-bg-action {
    position: absolute;
    top: 0.75rem;
    left: 0.75rem;
    z-index: 1;
  }
  .asset-bg-toggle {
    min-height: 44px;
    padding: 0 0.9rem;
    border-radius: 8px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--accent);
    font-size: 0.75rem;
    cursor: pointer;
  }
  .asset-bg-toggle:hover { border-color: var(--accent); }
  .asset-controls button {
    /* 44px is the floor in kb:web-uiux-rubric (touch-targets); these were 34. */
    width: 44px;
    height: 44px;
    border-radius: 8px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink);
    cursor: pointer;
    font-size: 1rem;
    line-height: 1;
  }
  .asset-controls button:hover { border-color: var(--accent); }
  .asset-fullscreen {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(6, 6, 10, 0.92);
    backdrop-filter: blur(4px);
    /* A fullscreen asset is a task-modal surface. It must outrank transient notification
       controls (z-700/701), or the bell sits over the close button and traps pointer users. */
    z-index: 800;
    cursor: zoom-out;
  }
  .asset-fullscreen img {
    max-width: 96vw;
    max-height: 94vh;
    object-fit: contain;
    border-radius: var(--rad-sm);
    box-shadow: 0 0 60px rgba(0, 0, 0, 0.7);
    cursor: default;
  }
  .asset-fs-close {
    position: fixed;
    top: 16px;
    right: 16px;
    width: 40px;
    height: 40px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink);
    cursor: pointer;
    font-size: 1.1rem;
  }
  .asset-fs-close:hover { border-color: var(--accent); }
  /* Inner span: centering + hover scale — separate from position transition */
  .node-label {
    display: block;
    transform: translate(-50%, calc(-100% - 5px));
    font-size: var(--lfs, 11px);
    font-weight: 700;
    /* --lop is the per-label distance opacity (0.25–0.85); base color alpha multiplied by it */
    color: rgba(232, 234, 240, calc(var(--lop, 0.85) * 0.85));
    white-space: nowrap;
    /* Tighter shadow — less blur-radius for crisp text on Firefox */
    text-shadow: 0 1px 2px rgba(0,0,0,0.95), 0 0 6px rgba(0,0,0,0.6);
    transition: transform 0.12s ease-out, color 0.18s ease-out, opacity 0.25s ease-out;
    letter-spacing: 0.02em;
    max-width: 220px;
    overflow: hidden;
    text-overflow: ellipsis;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }
  .node-label.dim-hidden {
    opacity: 0;
    pointer-events: none;
  }
  .node-label.hovered {
    color: rgba(232, 234, 240, 1);
    transform: translate(-50%, calc(-100% - 5px)) scale(1.8);
  }
  .node-label.selected-node {
    color: var(--accent);
    transform: translate(-50%, calc(-100% - 5px)) scale(1.6);
  }
  .node-label.hovered.selected-node {
    transform: translate(-50%, calc(-100% - 5px)) scale(2.0);
  }

  /* ── Leap badge (floating on selected node) ── */
  .leap-badge {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    margin-top: 0.25rem;
    padding: 0.2rem 0.55rem;
    font-size: calc(var(--lfs, 10) * 0.9px);
    color: #f59e0b;
    background: rgba(245, 158, 11, 0.12);
    border: 1px solid rgba(245, 158, 11, 0.4);
    border-radius: var(--rad-sm);
    cursor: pointer;
    white-space: nowrap;
    pointer-events: auto;
    transform: translateX(-50%);
    transition: background 0.15s, border-color 0.15s, box-shadow 0.15s;
    animation: leap-pulse 2s ease-in-out infinite;
  }
  .leap-badge:hover {
    background: rgba(245, 158, 11, 0.25);
    border-color: #f59e0b;
    box-shadow: 0 0 8px rgba(245, 158, 11, 0.3);
    animation: none;
  }
  .leap-badge:disabled {
    opacity: 0.5;
    cursor: wait;
  }
  .leap-badge-arrow {
    font-size: 1.1em;
  }
  .leap-badge-label {
    max-width: 140px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  @keyframes leap-pulse {
    0%, 100% { box-shadow: 0 0 4px rgba(245, 158, 11, 0.15); }
    50% { box-shadow: 0 0 10px rgba(245, 158, 11, 0.35); }
  }

  /* The layout selector is a plain <select> now; the ToggleGroup chip styles it used are gone. */
  /* Pod view indicator (F29 Currents) — shown when pod view is on (toggled on the
     Graph tab). Sky-blue, matching arrival halos. Read-only status chip, not a button. */
  .pod-indicator {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.3rem 0.7rem;
    border-radius: 999px;
    border: 1px solid #38bdf8;
    background: #38bdf822;
    color: #38bdf8;
    font-size: 0.75rem;
    white-space: nowrap;
  }

  /* ── Layout anchor labels (source / type / hub cluster markers) ── */
  .marker-label {
    position: fixed;
    transform: translate(-50%, -50%);
    padding: 0.18rem 0.55rem;
    background: color-mix(in srgb, var(--mc, var(--accent)) 18%, rgba(14,14,20,0.82));
    border: 1px solid color-mix(in srgb, var(--mc, var(--accent)) 60%, transparent);
    border-radius: 999px;
    font-size: 0.65rem;
    color: var(--mc, var(--accent));
    pointer-events: none;
    white-space: nowrap;
    z-index: 10;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  /* ── Image thumb in node panel ── */
  .gif-thumb-row {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    margin-top: 0.25rem;
  }
  .gif-thumb {
    display: block;
    max-width: 120px;
    max-height: 120px;
    border-radius: var(--rad-sm);
    border: 1px solid var(--line);
  }
  .icon2d-thumb {
    width: 28px;
    height: 28px;
    object-fit: contain;
    border-radius: var(--rad-sm);
    border: 1px solid var(--line);
    background: var(--surface-2);
    flex-shrink: 0;
  }

  /* ── GIF long-hover preview + metadata overlay ── */
  .hover-content-tooltip {
    position: fixed;
    z-index: 450;
    pointer-events: none;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    padding: 0.45rem 0.65rem;
    font-size: 0.78rem;
    line-height: 1.45;
    color: var(--text, #e0e0e0);
    max-width: 320px;
    box-shadow: 0 3px 16px rgba(0,0,0,0.45);
    word-wrap: break-word;
    white-space: pre-wrap;
  }

  .gif-preview {
    position: fixed;
    z-index: 500;
    pointer-events: none;
    border-radius: var(--rad);
    overflow: hidden;
    box-shadow: 0 4px 24px rgba(0,0,0,0.55);
    border: 1px solid var(--line);
    background: var(--surface-2);
    transform-origin: top left;
    min-width: 200px;
    max-width: 420px;
  }
  .gif-preview img {
    display: block;
    max-width: 420px;
    max-height: 300px;
    width: 100%;
    height: auto;
  }
  .hover-meta-card {
    padding: 0.55rem 0.7rem;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .hover-meta-desc { margin: 0 0 6px; font-size: 0.8rem; line-height: 1.4; color: var(--text, inherit); max-width: 32ch; }
  .hover-meta-type {
    font-size: 0.62rem;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--accent);
    margin-bottom: 0.1rem;
  }
  .hover-meta-row {
    display: flex;
    align-items: baseline;
    gap: 0.4rem;
  }
  .hover-meta-label {
    font-size: 0.6rem;
    color: var(--muted);
    min-width: 70px;
    flex-shrink: 0;
  }
  .hover-meta-value {
    font-size: 0.72rem;
    color: var(--ink-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* ── Schema metadata fields in node detail ── */
  .np-schema-fields {
    border-top: 1px solid var(--line);
    padding-top: 0.45rem;
    margin-top: 0.2rem;
  }
  .np-schema-toggle {
    font-size: 0.62rem;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--muted);
    background: none;
    border: none;
    padding: 0.15rem 0;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 0.35rem;
    width: 100%;
    text-align: left;
  }
  .np-schema-toggle:hover { color: var(--ink-2); }
  .schema-filled-badge {
    background: var(--accent-soft);
    color: var(--accent);
    border-radius: 999px;
    font-size: 0.55rem;
    padding: 0.05rem 0.35rem;
    font-family: var(--font-mono);
  }
  .schema-fields-body {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding-top: 0.35rem;
  }
  .schema-field-row {
    display: grid;
    grid-template-columns: minmax(80px, 1fr) 2fr;
    gap: 0.4rem;
    align-items: center;
  }
  .schema-field-label {
    font-size: 0.62rem;
    color: var(--muted);
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
  }
  .schema-field-input {
    font-size: 0.72rem;
    padding: 0.18rem 0.4rem;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    color: var(--ink);
    outline: none;
    width: 100%;
  }
  .schema-field-input:focus { border-color: var(--accent); }

  /* ── Keyboard hint strip ── */
  .kb-hint {
    position: fixed;
    bottom: 0.6rem;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    gap: 1rem;
    padding: 0.28rem 0.9rem;
    background: rgba(14, 14, 20, 0.72);
    border: 1px solid var(--line);
    border-radius: 999px;
    font-size: 0.6rem;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: var(--muted);
    pointer-events: none;
    z-index: 350;
    backdrop-filter: blur(6px);
  }

  /* Performance suggestion banner */
  .perf-banner {
    position: fixed;
    top: 4rem;
    right: 1rem;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.5rem;
    padding: 0.65rem 0.9rem;
    background: color-mix(in srgb, var(--surface-2) 96%, transparent);
    border: 1px solid var(--line);
    border-radius: var(--rad);
    backdrop-filter: blur(8px);
    z-index: 600;
    font-size: 0.8rem;
    box-shadow: 0 4px 16px #0004;
    max-width: 280px;
  }
  .perf-banner-msg { color: var(--muted); line-height: 1.5; }
  .perf-fps { color: var(--accent); font-size: 0.85rem; }
  .perf-glb-hint { display: block; color: var(--muted); font-style: italic; margin-top: 0.2rem; }
  .perf-banner-actions { display: flex; gap: 0.4rem; align-items: center; }
  .perf-btn-models {
    padding: 0.25rem 0.65rem;
    border-radius: var(--rad-sm);
    background: transparent;
    border: 1px solid var(--accent);
    color: var(--accent);
    font-size: 0.78rem;
    cursor: pointer;
    font-family: var(--font-mono);
    text-decoration: none;
  }
  .perf-btn-models:hover { background: var(--accent-soft); }
  .perf-btn-switch {
    padding: 0.25rem 0.65rem;
    border-radius: var(--rad-sm);
    background: var(--accent);
    color: #fff;
    font-size: 0.78rem;
    cursor: pointer;
    border: none;
    font-family: var(--font-mono);
  }
  .perf-btn-switch:hover { opacity: 0.85; }
  .perf-btn-dismiss {
    padding: 0.25rem 0.55rem;
    border-radius: var(--rad-sm);
    background: transparent;
    border: 1px solid var(--line);
    color: var(--muted);
    font-size: 0.78rem;
    cursor: pointer;
    font-family: var(--font-mono);
  }
  .perf-btn-dismiss:hover { color: var(--accent); border-color: var(--accent); }

  /* ── Mobile responsive ── */
  @media (max-width: 600px) {
    .sources-overlay {
      right: 0.5rem;
      left: 0.5rem;
      bottom: 4.5rem;
      width: auto;
      max-width: none;
      max-height: 50vh;
    }
    .multisel-panel {
      left: 0.5rem;
      right: 0.5rem;
      transform: none;
      min-width: 0;
      max-width: none;
      bottom: 5rem;
    }
    /* Larger touch targets for filter chips */
    .chip { font-size: 0.72rem; padding: 0.4rem 0.6rem; min-height: 36px; }
    .chip .num { font-size: 0.95rem; }
    .chip .lbl { font-size: 0.58rem; }
    .chip-row { gap: 0.4rem; }
    .np-label { font-size: 0.95rem; }
    .np-body { padding: 0.5rem 0.75rem 0.75rem; }
    .np-header { padding: 0.5rem 0.75rem 0.4rem; }
    .np-act-btn { font-size: 0.65rem; padding: 0.35rem 0.6rem; min-height: 36px; }
    .analyze-toast { bottom: calc(max(0.5rem, env(safe-area-inset-bottom)) + 56px); }
    .perf-banner {
      top: 3rem;
      right: 0.5rem;
      left: 0.5rem;
      max-width: none;
      font-size: 0.75rem;
    }
    :global(.filter-popover) { max-width: calc(100vw - 2rem); }
    .overlay-inner { padding: 0.4rem 0.5rem; }
    .kb-hint { display: none; } /* keyboard nav hint not useful on touch devices */
    .gif-preview { display: none; } /* hover-triggered GIF preview not useful on touch */
    .hover-content-tooltip { display: none; } /* hover tooltip not useful on touch — use node panel preview instead */
    /* .node-label-wrap now lives in GraphLabels (pointer-events:none there); .leap-badge sets
       its own pointer-events:auto, so the mobile overrides here are redundant. */
    .np-preview-img { max-height: 160px; } /* slightly taller on mobile since it's the primary preview */
  }
</style>
