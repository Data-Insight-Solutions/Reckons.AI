<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { page } from '$app/state';
  import {
    statements,
    sources,
    confirmedStatements,
    deleteSource,
    statementsForSource,
    addStatements,
    hotSwapData,
    loaded,
    userStatements
  } from '$lib/stores/kb.svelte';
  import SpacesMap from '$lib/components/SpacesMap.svelte';
  import { leapTargetCounts, type SetInput, type SpaceInput } from '$lib/rdf/space-graph';
  import { countLeapsInSpaces, spacesNeedingCount } from '$lib/storage/space-leaps';
  import { toTurtle, toNQuads, toTriG, parseNQuads } from '$lib/rdf/serialize';
  import { merge, splitByConcept, closure } from '$lib/rdf/reasoning';
  import PredicateManager from '$lib/components/PredicateManager.svelte';
  import GraphPackagePanel from '$lib/components/GraphPackagePanel.svelte';
  import SpaceBackgroundPanel from '$lib/components/SpaceBackgroundPanel.svelte';
  import { v4 as uuid } from 'uuid';
  import type { Statement } from '$lib/rdf/types';
  import { recommendDuplicateChoice, describeProbe, type KbProbe } from '$lib/storage/kb-duplicate-choice';
  import type { KbStoryStep } from '$lib/storage/db';
  import { settings, updateSettings } from '$lib/stores/settings.svelte';
  import {
    workspaceName, workspaceState, supportsWorkspace,
    pickWorkspace, reconnectWorkspace, clearWorkspace,
    syncAllKbs, lastSyncTime, syncedKbCount, syncFolderPaths
  } from '$lib/stores/workspace.svelte';
  import {
    isAutoSaveSupported, hasAutoSaveFile, getAutoSaveFileName,
    pickAutoSaveFile, clearAutoSaveFile, canShareFiles, sendSpaceToFiles
  } from '$lib/storage/backup';
  import { ensureAuth, isSignedIn } from '$lib/integrations/google/auth';
  import { uploadTurtle, listTurtleFiles, type DriveFile } from '$lib/integrations/google/drive';
  import { KB_CALENDAR_NAME } from '$lib/integrations/google/calendar';
  import {
    getRegistry,
    recordLeapTargets,
    getCurrentKbId,
    switchToKb,
    removeKbFromRegistry,
    updateKbName,
    toggleBookmark,
    subscribeRegistry,
    kbUrl,
    kbFileSlug,
    type KbEntry
  } from '$lib/storage/kb-registry';
  import { createNamedKb, renameKb } from '$lib/storage/kb-naming';
  import { isGameSpace } from '$lib/game/spells/navigation';
  import { groupGraphsWithArchives, groupRows } from '$lib/storage/archive-gallery';
  import { bucketIntoSets, findDuplicateGraphs } from '$lib/storage/graph-sets';
  import { sweepArchiveByAge } from '$lib/storage/archive-store';
  import { planAgeSweep, describeAgeSweep } from '$lib/rdf/archive-sweep';
  import { buildPackageFiles, zipPackage } from '$lib/storage/gif-package';
  import { CONTENT_POLICY, attestation, isFullName, ed25519Supported, shortFingerprint } from '$lib/publish/package-manifest';
  import { gifOverrides } from '$lib/stores/gif-overrides.svelte';
  import { db } from '$lib/storage/db';
  import { readCurrentsSettings, type CurrentsSettings, type CurrentDef } from '$lib/rdf/currents';
  import { replaceCurrentsSettings } from '$lib/rdf/currents-persist';
  import { podViewEnabled, setPodViewEnabled } from '$lib/stores/pod-view.svelte';
  import { allTypes } from '$lib/stores/entity-types.svelte';
  import GraphPreview from '$lib/components/GraphPreview.svelte';
  import { focusOnMount } from '$lib/actions/focus-on-mount';
  import { countLabel } from '$lib/utils/count-label';

  // ── KB identity ────────────────────────────────────────────────────────────
  const currentKbId = getCurrentKbId();

  let kbTitleLocal = $state(settings().kbTitle ?? '');
  let kbDescLocal = $state(settings().kbDescription ?? '');
  let titleSaving = $state(false);
  let descSaving = $state(false);

  // Sync if settings change (e.g. on load)
  $effect(() => {
    const s = settings();
    if (kbTitleLocal === '' && s.kbTitle) kbTitleLocal = s.kbTitle;
    if (kbDescLocal === '' && s.kbDescription) kbDescLocal = s.kbDescription;
  });

  async function saveTitle() {
    titleSaving = true;
    const name = kbTitleLocal.trim();
    if (name) {
      // One writer for both stores: the title box used to leave the registry — and therefore
      // /kb's list and every ?kb=<name> link — pointing at the old name.
      await renameKb(currentKbId, name, updateSettings);
      localKbs = getRegistry();
    } else {
      await updateSettings({ kbTitle: undefined });
    }
    titleSaving = false;
  }

  async function saveDesc() {
    descSaving = true;
    await updateSettings({ kbDescription: kbDescLocal.trim() || undefined });
    descSaving = false;
  }

  // ── Analyze guidance ───────────────────────────────────────────────────────
  let guidanceLocal = $state(settings().analyzeGuidance ?? '');
  let guidanceSaving = $state(false);
  let showPromptEditor = $state(false);

  $effect(() => {
    const s = settings();
    if (guidanceLocal === '' && s.analyzeGuidance) guidanceLocal = s.analyzeGuidance;
  });

  async function saveGuidance() {
    guidanceSaving = true;
    await updateSettings({ analyzeGuidance: guidanceLocal.trim() || undefined });
    guidanceSaving = false;
  }

  // ── Stats ─────────────────────────────────────────────────────────────────
  const nonAnalysisSources = $derived(sources().filter((s) => s.kind !== 'analysis'));

  const entityCount = $derived(
    new Set(confirmedStatements().filter((s) => s.s.kind === 'iri').map((s) => s.s.value)).size
  );

  // Every pending fact, whatever kind of source carried it in.
  //
  // This used to require the source to be non-analysis, and `drainAndImportPending` files its
  // import under `kind: 'analysis'`. So a graph holding 377 drained proposals reported
  // "0 entities · 0 facts · 0 sources" and did not even show the pending-review link — every
  // stat on this page filters analysis sources out, and all three zeros were true of confirmed
  // facts while the graph was in fact full. A graph that reads as empty when it is not is the
  // one thing this page must never do.
  //
  // The review queue is the review queue regardless of provenance: excluding a source kind from
  // a COUNT OF WORK OUTSTANDING hides work rather than tidying it.
  const pendingTotal = $derived(statements().filter((s) => s.status === 'pending').length);

  // ── Per-source counts ─────────────────────────────────────────────────────
  function sourcePending(id: string): number {
    return statementsForSource(id).filter((s) => s.status === 'pending').length;
  }
  function sourceConfirmed(id: string): number {
    return statementsForSource(id).filter((s) => s.status === 'confirmed' || s.status === 'refined').length;
  }

  // ── KB registry ───────────────────────────────────────────────────────────
  let localKbs = $state<KbEntry[]>(getRegistry());
  // Install during component initialisation, before the first gallery rows render. Waiting for
  // onMount leaves a small window where another tab can write after the snapshot above but before
  // the listener exists, permanently losing that event.
  const unsubscribeRegistry = subscribeRegistry((registry) => { localKbs = registry; });
  onDestroy(unsubscribeRegistry);
  let newKbName = $state('');
  let showNewKbForm = $state(false);

  // Opened from the nav's add quick menu: /kb?new=space arrives with the new-space form open.
  $effect(() => {
    if (page.url.searchParams.get('new') === 'space') untrack(() => { showNewKbForm = true; });
  });  let editingKbId = $state<string | null>(null);
  let editingName = $state('');
  let compareSelection = $state<Set<string>>(new Set());
  let kbFilter = $state<'all' | 'bookmarked'>('all');
  /** Free-text filter across name, description and id. */
  let kbQuery = $state('');
  /** How to order the gallery. Recency is the default because it is the question you
   *  actually have when you open this page: "where was I?" — not "what is alphabetically
   *  first". A graph you touched an hour ago matters more than one named 'aardvark'. */
  let kbSort = $state<'recent' | 'name' | 'size'>('recent');

  const matchesQuery = (kb: KbEntry, q: string) => {
    if (!q.trim()) return true;
    const needle = q.trim().toLowerCase();
    return (
      kb.name.toLowerCase().includes(needle) ||
      (kb.description ?? '').toLowerCase().includes(needle) ||
      kb.id.toLowerCase().includes(needle)
    );
  };

  const passesFilters = (kb: KbEntry) =>
    (kbFilter === 'all' || kb.bookmarked) && matchesQuery(kb, kbQuery);

  /**
   * An archive graph (F97) is a real, separate graph in the registry, so it would otherwise
   * appear here as an unexplained sibling sorted between unrelated graphs. Grouping pairs each
   * archive with the graph whose history it holds; the pure logic and its edge cases (legacy
   * name links, orphans, archive-of-archive) live in `archive-gallery.ts`.
   */
  const kbGroups = $derived(
    groupGraphsWithArchives(localKbs)
      // A group is shown when the parent OR any of its archives passes the filters — searching a
      // graph's name should not hide the history that belongs to it, and searching "archives"
      // should find the parent it hangs from. Once a group is shown, ALL its archives render:
      // showing some would misrepresent how much history a graph has.
      .filter(group => groupRows(group).some(kb => passesFilters(kb)))
      .sort((ga, gb) => {
        const a = ga.parent, b = gb.parent;
        // The graph you are IN always comes first — it is the one you are looking at. If you are
        // in an ARCHIVE, its group leads, so the card you are viewing is still at the top.
        if (groupRows(ga).some(k => k.id === currentKbId)) return -1;
        if (groupRows(gb).some(k => k.id === currentKbId)) return 1;
        if (a.bookmarked && !b.bookmarked) return -1;
        if (!a.bookmarked && b.bookmarked) return 1;
        if (kbSort === 'name') return a.name.localeCompare(b.name);
        if (kbSort === 'size') return (b.statementCount ?? 0) - (a.statementCount ?? 0);
        // recent: a graph with no lastModified has never been written to — it sorts last,
        // rather than pretending to be from 1970 and jumping to the top.
        return (b.lastModified ?? 0) - (a.lastModified ?? 0);
      })
  );

  /**
   * The same groups, bucketed by PURPOSE (F113). Thirty graphs in one flat column is unreadable —
   * nothing on screen said which graphs belong together, so the reader had to already know.
   * Bucketing happens AFTER filtering and sorting, so every ordering rule above still applies
   * within each set.
   */
  const kbSets = $derived(bucketIntoSets(kbGroups, { ungroupedTitle: 'Ungrouped' }, localKbs));

  /*
   * THE SPACES MAP (F218 phase 1) reads the WHOLE registry, not the filtered list below, so the
   * picture does not reshuffle as someone types into the filter box. One node per working graph: an
   * archive belongs to its parent and is not a space of its own.
   */
  const mapSets = $derived(bucketIntoSets(groupGraphsWithArchives(localKbs), { ungroupedTitle: 'Ungrouped' }, localKbs));
  const mapSetInputs = $derived<SetInput[]>(mapSets.map((set) => ({
    id: set.id, title: set.title, basis: set.basis, memberIds: set.groups.map((g) => g.parent.id),
  })));
  const mapSpaces = $derived<SpaceInput[]>(mapSets.flatMap((set) => set.groups.map((g) => ({
    id: g.parent.id, name: g.parent.name, stableId: g.parent.stableId,
    statementCount: g.parent.id === currentKbId && loaded() ? userStatements().length : g.parent.statementCount,
    leapTargets: g.parent.leapTargets,
  }))));

  // The space you are in is counted from memory, and only once it has loaded — recording before
  // then would store "no leaps" for a space whose statements simply had not arrived yet.
  $effect(() => {
    if (!loaded()) return;
    if (recordLeapTargets(currentKbId, leapTargetCounts(userStatements()))) localKbs = getRegistry();
  });

  /*
   * Other spaces are counted in the BACKGROUND when the tab opens: only those never counted or written
   * to since, one at a time, stopping if the page is left. There is no button to press — the map
   * should simply be right (Matt, 2026-09-29, on a button that made the map look empty until pressed).
   */
  let leapCounting = $state<{ done: number; total: number } | null>(null);
  let leapReadFailures = $state<import('$lib/storage/space-leaps').SpaceReadFailure[]>([]);
  let leaveSpacesTab = false;
  // Each space is tried ONCE per visit. A space that cannot be read stays "needs counting", and
  // without this the effect would retry it every time the previous pass finished, indefinitely.
  const leapReadTried = new Set<string>();
  onDestroy(() => { leaveSpacesTab = true; });
  $effect(() => {
    if (!loaded() || leapCounting) return;
    const stale = spacesNeedingCount(getRegistry(), currentKbId).filter((space) => !leapReadTried.has(space.id));
    for (const space of stale) leapReadTried.add(space.id);
    if (!stale.length) return;
    leapCounting = { done: 0, total: stale.length };
    countLeapsInSpaces(stale, (done, total) => { leapCounting = { done, total }; }, () => leaveSpacesTab)
      .then((result) => { leapReadFailures = [...leapReadFailures, ...result.failed]; })
      .finally(() => { leapCounting = null; if (!leaveSpacesTab) localKbs = getRegistry(); });
  });

  /*
   * Group by the folders the user actually made (kb:graph-sets, F113 `folder` basis).
   *
   * The workspace already knows where every synced graph lives — listKbFolders() has always
   * returned the full path — but nothing recorded it, so the list could only ever group by how the
   * names happened to be spelled. This refreshes the cached folder of each registry row whenever
   * this page is open and a workspace is connected.
   *
   * It runs on the CONNECTED state rather than once on mount, so linking a folder regroups the
   * list without a reload.
   */
  $effect(() => {
    if (workspaceState() !== 'connected') return;
    let cancelled = false;
    void syncFolderPaths()
      .then((updated) => { if (updated && !cancelled) localKbs = getRegistry(); })
      .catch((e) => console.warn('[graphs] folder-path sync failed:', e));
    return () => { cancelled = true; };
  });

  /**
   * Graphs sharing a name but not an id. Re-importing a source mints a NEW database, so the list
   * grows a second, independent copy that will disagree the moment either is edited — and the
   * name alone cannot tell you which one you are looking at. Reported, never auto-removed:
   * which copy is real is a judgement about content.
   */
  const duplicateGraphs = $derived(findDuplicateGraphs(localKbs));

  // ── Comparing duplicates (2026-08-13) ──────────────────────────────────────
  // Reporting a duplicate without letting you tell the copies apart leaves the user
  // stranded: a copy that has never been opened has no statementCount, so the notice
  // shows "not opened" for exactly the graph you most need to judge. Probing reads each
  // copy's IndexedDB directly (read-only, and never creates a database for a dangling
  // registry row), then recommends one with its reason and confidence stated separately.
  // Nothing is removed automatically — a low-confidence recommendation means the signals
  // disagree, which is what a truncated import looks like.
  let dupeProbes = $state<Record<string, KbProbe[]>>({});
  let dupeBusy = $state<string | null>(null);

  async function compareDuplicates(group: { name: string; entries: KbEntry[] }) {
    dupeBusy = group.name;
    try {
      const { probeKbs } = await import('$lib/storage/kb-probe');
      dupeProbes = { ...dupeProbes, [group.name]: await probeKbs(group.entries) };
    } catch (e) {
      console.warn('[graphs] duplicate probe failed:', e);
    } finally {
      dupeBusy = null;
    }
  }

  function unlinkDuplicates(groupName: string, ids: string[], keepName: string) {
    if (!confirm(
      `Unlink ${ids.length} copy(ies) of "${groupName}", keeping the one with ${keepName}?\n\n` +
      `The registry entries are removed so they stop appearing here. Their IndexedDB data is ` +
      `LEFT ON DISK, so this is reversible by re-adding the space — nothing is destroyed.`
    )) return;
    for (const id of ids) removeKbFromRegistry(id);
    localKbs = getRegistry();
    const next = { ...dupeProbes };
    delete next[groupName];
    dupeProbes = next;
  }

  const bookmarkedCount = $derived(localKbs.filter(k => k.bookmarked).length);
  /** Counts ROWS, not groups — a hidden archive is a hidden graph. */
  const hiddenByQuery = $derived(
    localKbs.filter(kb => (kbFilter === 'all' || kb.bookmarked) && !matchesQuery(kb, kbQuery)).length
  );

  async function handleCreateKb() {
    const name = newKbName.trim();
    if (!name) return;
    // Seeds the new graph's own kbTitle as well as the registry entry, so the graph opens
    // already knowing its name instead of presenting an empty title box.
    const entry = await createNamedKb(name);
    switchToKb(entry.id); // triggers reload
  }

  function handleSwitch(id: string) {
    if (id === currentKbId) return;
    switchToKb(id);
  }

  function handleDeleteKb(id: string) {
    if (!confirm('Remove this space from the list? Its data stays in this browser; only the entry is removed.')) return;
    removeKbFromRegistry(id);
    localKbs = getRegistry();
  }

  function handleBookmark(id: string) {
    toggleBookmark(id);
    localKbs = getRegistry();
  }

  // ── F97 age sweep — the entry point into the archive ───────────────────────
  // Offered on the CURRENT graph only, because a sweep needs that graph's statements in memory
  // and updating an unloaded graph's store afterwards is a different (and riskier) operation.
  // The flow is preview-then-consent: the plan is computed live from what is loaded, the sentence
  // names what will NOT be touched, and nothing moves until the button is pressed.
  let sweepOpen = $state(false);
  let sweepDays = $state(settings().archiveOlderThanDays ?? 365);
  let sweepBusy = $state(false);
  let sweepError = $state('');
  let sweepDone = $state('');

  const sweepPlan = $derived.by(() => {
    if (!sweepOpen || !Number.isFinite(sweepDays) || sweepDays <= 0) return null;
    try {
      return planAgeSweep(statements(), { olderThanDays: sweepDays });
    } catch {
      return null;
    }
  });

  async function runSweep(kb: KbEntry) {
    const plan = sweepPlan;
    if (!plan || plan.entities.length === 0 || sweepBusy) return;
    if (!kb.stableId) {
      sweepError = 'This space has no stable id yet — open it once so it can be registered.';
      return;
    }
    if (!confirm(
      `Move ${plan.statementCount} fact(s) across ${plan.entities.length} entit(y/ies) into "${kb.name} (archives)"?\n\n`
      + 'Archived is not deleted — the facts move to a separate archive space and can be restored.',
    )) return;

    sweepBusy = true;
    sweepError = '';
    sweepDone = '';
    try {
      const { run } = await sweepArchiveByAge({
        statements: statements(),
        olderThanDays: sweepDays,
        workingKbId: kb.id,
        parentName: kb.name,
        parentStableId: kb.stableId,
        actor: 'human',
      });
      if (run) {
        // The store still holds the pre-sweep statements; without this the UI would keep showing
        // facts that are no longer in the working database until a reload.
        hotSwapData(run.kept, sources());
        sweepDone = `Archived ${run.archivedCount} fact(s) into ${run.event.entities.length} entit(y/ies) of history.`;
        await updateSettings({ archiveOlderThanDays: sweepDays });
        localKbs = getRegistry();
      }
    } catch (e) {
      sweepError = e instanceof Error ? e.message : String(e);
    } finally {
      sweepBusy = false;
    }
  }

  function startRename(kb: KbEntry) {
    editingKbId = kb.id;
    editingName = kb.name;
  }

  async function commitRename() {
    if (editingKbId && editingName.trim()) {
      const name = editingName.trim();
      const renamed = editingKbId;
      await renameKb(renamed, name, updateSettings);
      localKbs = getRegistry();
      // Renaming the graph you are looking at must move the header too, not just the list row.
      if (renamed === currentKbId) kbTitleLocal = name;
    }
    editingKbId = null;
  }

  function toggleCompareSelect(id: string) {
    const next = new Set(compareSelection);
    if (next.has(id)) next.delete(id);
    else if (next.size < 2) next.add(id);
    compareSelection = next;
  }

  // ── GDrive files ───────────────────────────────────────────────────────────
  let driveFiles = $state<DriveFile[]>([]);
  let driveLoading = $state(false);
  let driveError = $state('');

  /*
   * OPENING A GRAPH IS NOT MERGING ONE (Matt, 2026-09-04: "We do still need add graph, but that is
   * for merging a graph into an existing, not reading a story from an existing graph.")
   *
   * Two different operations were sharing one screen, and only one of them was named.
   *
   *   MERGE — /ingest "add to graph". Facts land PENDING and you judge them one by one. That is
   *           correct and deliberately not fast: reviewing what you are absorbing is the point,
   *           and it runs entity normalisation (embeddings, a 33 MB model) to find near-duplicates
   *           against what you already hold. Unchanged.
   *   OPEN  — this. Someone hands you a whole graph to READ. There is nothing to reconcile it
   *           against, so normalisation buys nothing and a 420-row review queue is pure obstacle.
   *           One bulk write, confirmed, into its own graph.
   *
   * It reuses ingestNewKb, which is the same path workspace sync and Drive sync already take —
   * proven, and not a fourth copy of "make a KB from a TTL".
   */
  let openFile = $state<File | null>(null);
  let openBusy = $state(false);
  let openError = $state('');

  async function openGraphFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // let the same file be picked again after an error
    if (!file) return;

    openFile = file;
    openBusy = true;
    openError = '';
    try {
      const ttl = await file.text();
      const name = file.name.replace(/\.(ttl|turtle|n3|nq)$/i, '');
      const { ingestNewKb } = await import('$lib/stores/kb-import');
      const result = await ingestNewKb({ ttl, assets: new Map() }, { name }, `file://${file.name}`);
      if (!result || result.count === 0) {
        // A file that parses to nothing is a wrong file, not an empty graph. Saying so beats
        // switching the user into a blank graph and letting them wonder what happened.
        openError = 'No facts found in that file — is it a Turtle (.ttl) file?';
        return;
      }
      /*
       * The prompt is cleared for THIS graph before switching, so the layout's post-load check
       * announces it. Without this, a graph opened here would be silent: `oneTime` dismissals are
       * keyed by graph id, and a re-import of a graph the user once dismissed would never announce
       * its story again even though they have just deliberately opened it to read.
       */
      const { undismissNotification } = await import('$lib/stores/notifications.svelte');
      undismissNotification(`story:available:${result.kbId}`);
      switchToKb(result.kbId); // triggers reload into the newly opened graph
    } catch (e) {
      openError = e instanceof Error ? e.message : String(e);
    } finally {
      openBusy = false;
      openFile = null;
    }
  }
  let driveLoaded = $state(false);

  async function loadDriveFiles() {
    driveLoading = true;
    driveError = '';
    try {
      await ensureAuth(settings().googleClientId ?? '');
      driveFiles = await listTurtleFiles();
      driveLoaded = true;
    } catch (e) {
      driveError = e instanceof Error ? e.message : String(e);
    } finally {
      driveLoading = false;
    }
  }

  // ── Drive export ──────────────────────────────────────────────────────────
  let driveUploading = $state(false);
  let driveUploadMsg = $state('');

  async function saveToDrive() {
    driveUploading = true;
    driveUploadMsg = '';
    try {
      await ensureAuth(settings().googleClientId ?? '');
      const content = toTurtle(confirmedStatements(), { header: 'full space export' });
      const filename = `${kbFileSlug()}_${new Date().toISOString().split('T')[0]}.ttl`;
      await uploadTurtle(filename, content);
      driveUploadMsg = `saved to Drive: ${filename}`;
    } catch (e) {
      driveUploadMsg = e instanceof Error ? e.message : String(e);
    } finally {
      driveUploading = false;
    }
  }

  // ── Export ────────────────────────────────────────────────────────────────
  function download(name: string, content: string, mime = 'text/plain') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Device sync without an account (2026-09-30): the share sheet on a phone, a download elsewhere.
  let shareMsg = $state('');
  const shareSheet = typeof window !== 'undefined' && canShareFiles();
  async function sendToFiles() {
    const outcome = await sendSpaceToFiles(`${kbFileSlug()}.ttl`);
    shareMsg = outcome === 'cancelled' ? '' : outcome === 'shared'
      ? 'sent. on the other device: + add → space file, and pick it. it updates the space rather than copying it.'
      : 'saved. on the other device: + add → space file, and pick it. it updates the space rather than copying it.';
  }

  function exportTurtle() {
    download(`${kbFileSlug()}.ttl`, toTurtle(confirmedStatements(), { header: 'full space export' }), 'text/turtle');
  }
  /**
   * TriG export (F75). Turtle CANNOT carry the graph term, so `turtle (.ttl)` silently drops
   * provenance: export a graph built from five PDFs and "where did this fact come from?"
   * becomes unanswerable. toTriG has existed and been tested since F75 was written and
   * nothing called it — the lossless format was built and unreachable.
   *
   * .trig, not .ttl, because the EXTENSION IS A CONTRACT: a .ttl containing a graph block is
   * a lie that breaks any format:'Turtle' consumer.
   */
  function exportTriG() {
    download(
      `${kbFileSlug()}.trig`,
      toTriG(confirmedStatements(), { header: 'full space export — lossless, one named graph per source' }),
      'application/trig',
    );
  }
  function exportNQuads() {
    download(`${kbFileSlug()}.nq`, toNQuads(confirmedStatements()), 'application/n-quads');
  }
  function exportClosure() {
    download(`${kbFileSlug()}-closure.ttl`, toTurtle(closure(confirmedStatements()), { header: 'space + RDFS/OWL closure' }), 'text/turtle');
  }

  // F217.1: the package a person sends on — the confirmed facts shown here, their images and models, and
  // (where the browser can sign) a manifest.ttl that says which key made it and exactly which bytes.
  let exportingPackage = $state(false);
  let packageNote = $state('');
  /** For a public registry only (Matt, 2026-12-30): the sharer says who they are and attests to the content policy. */
  let sharerName = $state(''), attests = $state(false);
  async function exportSignedPackage() {
    exportingPackage = true;
    packageNote = '';
    try {
      const gifRows = await db.entityGifs.toArray();
      const glbRows = await db.glbOverrides.toArray();
      let files = await buildPackageFiles(confirmedStatements(), gifRows, glbRows);
      if (await ed25519Supported()) {
        const { signWithMyKey } = await import('$lib/publish/signing-key');
        const signed = await signWithMyKey(files, undefined, attests ? { name: sharerName, policy: CONTENT_POLICY } : undefined);
        files = signed.files;
        packageNote = `signed with key ${shortFingerprint(signed.row.id)}${attests ? ` by ${sharerName.trim()}, ready for a registry to review` : ''}` +
          (signed.created ? ' — a new key, made on this device just now. back it up in settings → signing key.' : '.');
      } else {
        packageNote = 'this browser cannot make Ed25519 signatures, so the package is unsigned.';
      }
      const blob = new Blob([zipPackage(files) as BlobPart], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${kbFileSlug()}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      packageNote = `the package was not made: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      exportingPackage = false;
    }
  }

  // ── Merge / split ────────────────────────────────────────────────────────
  let mergePreview = $state('');
  let mergeReport = $state('');
  let splitSeed = $state('');
  let showPredicates = $state(false);

  // ── KB Story editor ─────────────────────────────────────────────────────
  let showStoryEditor = $state(false);
  let storySteps = $state<KbStoryStep[]>(settings().kbStory ?? []);
  let storySaving = $state(false);

  $effect(() => {
    const s = settings();
    if (!showStoryEditor && s.kbStory) storySteps = s.kbStory;
  });

  function addStoryStep() {
    storySteps = [...storySteps, { title: '', content: '' }];
  }

  function removeStoryStep(idx: number) {
    storySteps = storySteps.filter((_, i) => i !== idx);
  }

  function moveStoryStep(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= storySteps.length) return;
    const next = [...storySteps];
    [next[idx], next[target]] = [next[target], next[idx]];
    storySteps = next;
  }

  async function saveStory() {
    storySaving = true;
    const clean = storySteps.filter(s => s.title.trim() || s.content.trim());
    await updateSettings({ kbStory: clean.length > 0 ? clean : undefined });
    storySaving = false;
  }

  // ── Currents (F29.3) — graph-level streams + type gate ───────────────────
  let showCurrents = $state(false);
  let podView = $state(podViewEnabled());
  let currentsDraft = $state<CurrentsSettings>(readCurrentsSettings(statements()));
  let currentsSaving = $state(false);

  // Re-hydrate from the graph whenever it changes, but only while the editor is
  // closed (mirrors the guided-story pattern) so live edits aren't clobbered.
  $effect(() => {
    const stmts = statements();
    if (!showCurrents) currentsDraft = readCurrentsSettings(stmts);
  });

  function currentsSlugify(label: string): string {
    return label.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'current';
  }

  function currentsUniqueSlug(base: string, exceptIndex: number): string {
    const taken = new Set(currentsDraft.currents.filter((_, i) => i !== exceptIndex).map((c) => c.slug));
    let slug = base;
    let n = 2;
    while (taken.has(slug)) { slug = `${base}-${n}`; n++; }
    return slug;
  }

  function toggleAllowedType(iri: string) {
    const set = new Set(currentsDraft.allowedTypes);
    if (set.has(iri)) set.delete(iri); else set.add(iri);
    currentsDraft = { ...currentsDraft, allowedTypes: [...set] };
  }

  function addCurrent() {
    const label = 'new current';
    const next: CurrentDef = {
      slug: currentsUniqueSlug(currentsSlugify(label), -1),
      sourceUrl: '',
      kind: 'rss',
      label,
      cadenceMinutes: 360,
      enabled: true
    };
    currentsDraft = { ...currentsDraft, currents: [...currentsDraft.currents, next] };
  }

  function removeCurrent(idx: number) {
    currentsDraft = { ...currentsDraft, currents: currentsDraft.currents.filter((_, i) => i !== idx) };
  }

  function updateCurrent(idx: number, patch: Partial<CurrentDef>) {
    const next = [...currentsDraft.currents];
    const merged = { ...next[idx], ...patch };
    // Slug auto-follows the label unless the user is mid-editing an empty label.
    if (patch.label !== undefined) merged.slug = currentsUniqueSlug(currentsSlugify(patch.label), idx);
    next[idx] = merged;
    currentsDraft = { ...currentsDraft, currents: next };
  }

  async function saveCurrents() {
    currentsSaving = true;
    try {
      const next: CurrentsSettings = {
        allowedTypes: currentsDraft.allowedTypes,
        location: currentsDraft.location?.trim() || undefined,
        currents: currentsDraft.currents.filter((c) => c.sourceUrl.trim() && c.slug.trim())
      };
      await replaceCurrentsSettings(next);
      currentsDraft = readCurrentsSettings(statements());
    } finally {
      currentsSaving = false;
    }
  }

  async function importMerge() {
    if (!mergePreview.trim()) return;
    const parsed = parseNQuads(mergePreview);
    const now = Date.now();
    const incoming: Statement[] = parsed.map((q) => ({
      id: uuid(), s: q.s, p: q.p, o: q.o, g: q.g,
      sourceId: 'import', confidence: 0.9, status: 'pending',
      createdAt: now, updatedAt: now
    }));
    const report = merge(statements(), incoming);
    mergeReport = `merged: +${report.added} facts, ${report.collapsedDuplicates} duplicates collapsed, ${report.conflicts.length} conflicts surfaced.`;
    await addStatements(incoming);
  }

  function exportSplit() {
    const seeds = splitSeed.split(',').map((s) => s.trim()).filter(Boolean)
      .map((s) => (s.includes(':') ? s : `urn:kbase:concept/${s}`));
    if (seeds.length === 0) return;
    const subset = splitByConcept(confirmedStatements(), seeds);
    download(`${kbFileSlug()}-subset.ttl`, toTurtle(subset, { header: `subset around ${seeds.join(', ')}` }), 'text/turtle');
  }

  // ── Workspace folder sync ─────────────────────────────────────────────────
  let wsSyncing = $state(false);
  let wsSyncMsg = $state('');

  async function handlePickWorkspace() {
    const ok = await pickWorkspace();
    if (ok) {
      wsSyncing = true;
      const count = await syncAllKbs();
      wsSyncMsg = `Synced ${count} space${count !== 1 ? 's' : ''} to folder.`;
      wsSyncing = false;
      setTimeout(() => { wsSyncMsg = ''; }, 5000);
    }
  }

  async function handleSyncAllKbs() {
    wsSyncing = true;
    wsSyncMsg = '';
    const count = await syncAllKbs();
    wsSyncMsg = `Synced ${count} space${count !== 1 ? 's' : ''} to folder.`;
    wsSyncing = false;
    setTimeout(() => { wsSyncMsg = ''; }, 5000);
  }

  const googleReady = $derived(!!settings().googleClientId);

  // ── Source filters ────────────────────────────────────────────────────────
  let filterKind = $state<string | null>(null);
  let filterSearch = $state('');
  let tripleSearchMap = $state<Record<string, string>>({});
  let expandedSources = $state<Set<string>>(new Set());

  const availableKinds = $derived([...new Set(nonAnalysisSources.map((s) => s.kind))]);

  const filteredSources = $derived(
    nonAnalysisSources
      .filter((src) => {
        if (filterKind && src.kind !== filterKind) return false;
        if (filterSearch && !src.title.toLowerCase().includes(filterSearch.toLowerCase())) return false;
        return true;
      })
      .sort((a, b) => sourceConfirmed(b.id) - sourceConfirmed(a.id))
  );

  function toggleExpanded(id: string) {
    const next = new Set(expandedSources);
    if (next.has(id)) next.delete(id); else next.add(id);
    expandedSources = next;
  }

  function getTripleSearch(id: string) { return tripleSearchMap[id] ?? ''; }
  function setTripleSearch(id: string, val: string) { tripleSearchMap = { ...tripleSearchMap, [id]: val }; }

  // ── Source refresh ──────────────────────────────────────────────────────
  let refreshing = $state(false);
  let refreshProgress = $state('');

  async function refreshAllSources() {
    refreshing = true;
    refreshProgress = 'checking sources…';
    try {
      const { refreshAllSources: doRefresh, refreshableSources } = await import('$lib/stores/source-refresh');
      const count = refreshableSources().length;
      if (count === 0) { refreshProgress = 'no refreshable sources'; return; }
      const results = await doRefresh((p) => {
        refreshProgress = `refreshing ${p.current + 1}/${p.total}: ${p.currentTitle}`;
      });
      const refreshed = results.filter(r => r.status === 'refreshed').length;
      const errors = results.filter(r => r.status === 'error').length;
      refreshProgress = refreshed > 0
        ? `${refreshed} refreshed${errors > 0 ? `, ${errors} errors` : ''}`
        : errors > 0 ? `${errors} error(s)` : 'all sources up to date';
    } catch (e) {
      refreshProgress = e instanceof Error ? e.message : String(e);
    } finally {
      refreshing = false;
    }
  }

  function filteredTriples(sourceId: string) {
    const stmts = statementsForSource(sourceId).filter(
      (s) => s.status === 'confirmed' || s.status === 'refined'
    );
    const q = getTripleSearch(sourceId).toLowerCase().trim();
    if (!q) return stmts;
    return stmts.filter(
      (s) =>
        s.s.value.toLowerCase().includes(q) ||
        s.p.value.toLowerCase().includes(q) ||
        s.o.value.toLowerCase().includes(q)
    );
  }

  function shortUri(uri: string): string {
    const hash = uri.lastIndexOf('#');
    const slash = uri.lastIndexOf('/');
    const cut = Math.max(hash, slash);
    return cut >= 0 ? uri.slice(cut + 1) : uri;
  }

  function isLongLiteral(st: { o: { kind: string; value: string } }): boolean {
    return st.o.kind === 'literal' && st.o.value.length > 100;
  }

  function kindIcon(kind: string) {
    return kind === 'text' ? '📄' : kind === 'analysis' ? '🔬' : kind === 'url' ? '🔗' : kind === 'repository' ? '📂' : kind === 'turtle' ? '' : '📦';
  }

  function kindLabel(kind: string) {
    if (kind === 'turtle') return 'Turtle';
    if (kind === 'text') return 'Text';
    if (kind === 'url') return 'URL';
    if (kind === 'analysis') return 'Analysis';
    if (kind === 'repository') return 'Repo';
    return kind;
  }

  function relativeTime(ts: number): string {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60000);
    if (mins < 2) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days}d ago`;
    return new Date(ts).toLocaleDateString();
  }
</script>

<!-- ── Spaces map (F218) ───────────────────────────────────────────────────── -->
<!-- Drawn from the first space. Matt asked twice on staging (2026-10-07, 2026-10-08) why the map was
     missing: a fresh copy has one space, and a hint saying the map would appear later still read as
     missing. One space is a map with one starfish, which is the truth about where you are. -->
{#if mapSpaces.length > 0}
  <section class="section spaces-map-section">
    <details open>
      <summary class="section-head"><h3>spaces map</h3></summary>
      <p class="section-hint">each starfish is one of your spaces, bigger for more statements. A trail of bubbles means one space jumps to another, thicker for more jumps. Spaces in the same set share a tide pool. Select a starfish to see its connections.</p>
      <SpacesMap
        spaces={mapSpaces}
        sets={mapSetInputs}
        currentId={currentKbId}
        onOpen={handleSwitch}
        counting={leapCounting}
        failures={leapReadFailures}
      />
    </details>
  </section>
{/if}

<!-- ── KB Identity ─────────────────────────────────────────────────────────── -->
<div class="kb-identity">
  <!-- The default entry's id is the engineering word "kbase", meaningless to a person; only an
       entry with its own identifier shows one. -->
  {#if currentKbId !== 'kbase'}
    <div class="kb-id-row">
      <span class="kb-badge mono">{currentKbId}</span>
    </div>
  {/if}
  <div class="kb-title-row">
    <input
      class="kb-title-input"
      bind:value={kbTitleLocal}
      onblur={saveTitle}
      onkeydown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      placeholder="space title…"
      spellcheck="false"
    />
    {#if titleSaving}<span class="saving mono">saving…</span>{/if}
  </div>
  <textarea
    class="kb-desc-input"
    bind:value={kbDescLocal}
    onblur={saveDesc}
    placeholder="what is this space about? (guides re-analysis prompts)"
    rows="2"
  ></textarea>

  <div class="kb-stats mono">
    <span class="stat">{countLabel(entityCount, 'entity', 'entities')}</span>
    <span class="sep">·</span>
    <span class="stat">{countLabel(confirmedStatements().length, 'fact')}</span>
    <span class="sep">·</span>
    <span class="stat">{countLabel(nonAnalysisSources.length, 'source')}</span>
    {#if pendingTotal > 0}
      <span class="sep">·</span>
      <a href="/review" class="stat stat-pending">{pendingTotal} pending review →</a>
    {/if}
  </div>
  <textarea
    class="kb-guidance-input"
    bind:value={guidanceLocal}
    onblur={saveGuidance}
    placeholder="analyze guidance — shared context for enrich, types, prune, and align operations"
    rows="2"
  ></textarea>
  {#if guidanceSaving}<span class="saving mono" style="font-size:0.7rem">saving…</span>{/if}
</div>

<section class="section">
  <div class="section-head">
    <h3>other spaces</h3>
    <div class="section-head-actions">
      <button class="ghost sm mono" onclick={() => (showNewKbForm = !showNewKbForm)}>+ new</button>
    </div>
  </div>
  <p class="section-hint">switch to another space, compare two, or start a new one. The section above edits the one you are in now.</p>

  <!-- Filter tabs -->
  <div class="kb-filter-tabs" role="tablist" aria-label="Space filter">
    <button
      role="tab"
      aria-selected={kbFilter === 'all'}
      class="kb-tab"
      class:active={kbFilter === 'all'}
      onclick={() => (kbFilter = 'all')}
    >all ({localKbs.length})</button>
    <button
      role="tab"
      aria-selected={kbFilter === 'bookmarked'}
      class="kb-tab"
      class:active={kbFilter === 'bookmarked'}
      onclick={() => (kbFilter = 'bookmarked')}
      disabled={bookmarkedCount === 0}
    >bookmarked ({bookmarkedCount})</button>
  </div>

  <!-- Search + sort. The question you have when you open this page is "where was I?", so the
       default order is RECENCY, not the alphabet. -->
  <div class="kb-gallery-controls">
    <input
      type="search"
      class="kb-search mono"
      bind:value={kbQuery}
      placeholder="filter spaces…"
      aria-label="Filter spaces by name, description or id"
    />
    <div class="kb-sort" role="group" aria-label="Sort spaces">
      <button class="kb-sort-btn mono" class:active={kbSort === 'recent'} onclick={() => (kbSort = 'recent')}
        title="Most recently edited first">recent</button>
      <button class="kb-sort-btn mono" class:active={kbSort === 'size'} onclick={() => (kbSort = 'size')}
        title="Largest space first">size</button>
      <button class="kb-sort-btn mono" class:active={kbSort === 'name'} onclick={() => (kbSort = 'name')}
        title="Alphabetical">name</button>
    </div>
  </div>
  {#if kbQuery.trim() && hiddenByQuery > 0}
    <p class="kb-hidden-note mono">{hiddenByQuery} hidden by filter</p>
  {/if}

  {#if showNewKbForm}
    <div class="new-kb-form">
      <input
        type="text"
        bind:value={newKbName}
        placeholder="new space name…"
        aria-label="New space name"
        onkeydown={(e) => { if (e.key === 'Enter') handleCreateKb(); if (e.key === 'Escape') showNewKbForm = false; }}
        use:focusOnMount
      />
      <button class="primary sm" onclick={handleCreateKb} disabled={!newKbName.trim()}>create &amp; switch</button>
      <button class="sm" onclick={() => (showNewKbForm = false)}>cancel</button>
    </div>
  {/if}

  <!-- Compare toolbar (shows when 2 KBs selected) -->
  {#if compareSelection.size > 0}
    <div class="compare-toolbar">
      <span class="mono compare-label">
        {compareSelection.size}/2 selected for comparison
      </span>
      {#if compareSelection.size === 2}
        <a
          href="/review?align={[...compareSelection].join(',')}"
          class="sm compare-link"
        >
          align these spaces
        </a>
      {/if}
      <button class="sm" onclick={() => (compareSelection = new Set())}>clear</button>
    </div>
  {/if}

  {#if duplicateGraphs.length > 0}
    <!-- Reported, never auto-removed: which copy is the real one is a judgement about content,
         and a heuristic that guessed wrong would delete the only edited version. -->
    <div class="dupe-notice" data-testid="duplicate-graphs">
      <strong class="mono">{duplicateGraphs.length} duplicated name(s)</strong>
      <p>
        Re-importing a source makes a NEW space rather than updating the old one, so these names
        each cover more than one independent copy. They will disagree as soon as either is edited,
        and the name alone cannot tell you which you are in.
      </p>
      <ul>
        {#each duplicateGraphs as d (d.name)}
          {@const probes = dupeProbes[d.name]}
          {@const choice = probes ? recommendDuplicateChoice(probes) : null}
          <li>
            <span class="mono">{d.name}</span>
            {#if !probes}
              {#each d.entries as e (e.id)}
                <span class="dupe-copy mono">{e.statementCount != null ? `${e.statementCount} facts` : 'not opened'}</span>
              {/each}
              <button
                class="sm"
                disabled={dupeBusy === d.name}
                onclick={() => compareDuplicates(d)}
                data-testid="compare-duplicates"
              >{dupeBusy === d.name ? 'reading…' : 'compare copies'}</button>
            {:else}
              <ul class="dupe-detail">
                {#each probes as p (p.id)}
                  <li class:dupe-keep={choice?.keep.id === p.id}>
                    <span class="mono">{describeProbe(p)}</span>
                    {#if choice?.keep.id === p.id}<span class="dupe-tag mono">keep</span>{/if}
                  </li>
                {/each}
              </ul>
              {#if choice}
                <p class="dupe-reason" class:dupe-unsure={choice.confidence === 'low'}>
                  {#if choice.confidence === 'low'}<strong>Check this one yourself.</strong> {/if}{choice.reason}
                </p>
                <button
                  class="sm"
                  onclick={() => unlinkDuplicates(d.name, choice.discard.map(x => x.id), describeProbe(choice.keep))}
                  data-testid="unlink-duplicates"
                >unlink the other {choice.discard.length}</button>
              {:else}
                <p class="dupe-reason">No copy could be read, so there is nothing to compare. Leaving all entries in place.</p>
              {/if}
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  <div class="kb-list">
    {#each kbSets as set (set.id)}
      <div class="kb-set">
        <div class="kb-set-head">
          <h4 class="mono">{set.title}</h4>
          <span class="kb-set-count mono">{set.rowCount}</span>
          {#if set.basis === 'derived'}
            <!-- Say that the grouping is a GUESS. A user cannot correct a rule they cannot see,
                 and F113's declared membership does not exist yet. -->
            <span class="kb-set-basis mono" title="Grouped by a shared name prefix found in your space names. Renaming a space moves it. Define your own sets to make this explicit.">by name</span>
          {:else if set.basis === 'folder'}
            <!-- A folder the user made is a statement of intent, not a guess — so it is labelled
                 differently from the name-prefix cluster above, and says what would move it. -->
            <span class="kb-set-basis mono folder" title="Grouped by the sub-directory these spaces are synced from in your workspace folder. Moving a space to another folder moves it here.">by folder</span>
          {/if}
        </div>
        <!-- Only ever the user's words. A derived set has no purpose, and inventing one would be
             the tool telling the user what their own graphs are for. -->
        {#if set.purpose}<p class="kb-set-purpose">{set.purpose}</p>{/if}
    {#each set.groups as group (group.parent.id)}
      {@const kb = group.parent}
      {@const isCurrent = kb.id === currentKbId}
      {@const isCompareSelected = compareSelection.has(kb.id)}
      <div class="kb-group" class:has-archives={group.archives.length > 0}>
      <div
        class="kb-entry"
        class:current={isCurrent}
        class:compare-selected={isCompareSelected}
        class:orphan-archive={group.orphanArchive}
      >
        <div class="kb-entry-left">
          <!-- Lazy fingerprint: loads only when the card is on screen AND the browser is idle,
               so the gallery paints first and previews trickle in behind it. -->
          <GraphPreview kbId={kb.id} width={72} height={48} />
          <button
            class="bookmark-btn"
            class:bookmarked={kb.bookmarked}
            onclick={() => handleBookmark(kb.id)}
            aria-label={kb.bookmarked ? `Remove ${kb.name} from bookmarks` : `Bookmark ${kb.name}`}
            title={kb.bookmarked ? 'Remove bookmark' : 'Bookmark'}
          >
            {kb.bookmarked ? '★' : '☆'}
          </button>
          <div class="kb-entry-meta">
            {#if editingKbId === kb.id}
              <input
                class="kb-rename-input"
                bind:value={editingName}
                onblur={commitRename}
                onkeydown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') { editingKbId = null; } }}
                use:focusOnMount
                aria-label="Rename space"
              />
            {:else}
              <span
                class="kb-entry-name"
                role="button"
                tabindex="0"
                ondblclick={() => startRename(kb)}
                onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); startRename(kb); } }}
                aria-label={`Rename ${kb.name}`}
                title="Double-click, Enter, or Space to rename"
              >{kb.name}</span>
            {/if}
            {#if group.orphanArchive}
              <!-- An archive whose graph has left the registry. It is still listed, because
                   history you cannot reach is only technically preserved — but it must not be
                   mistaken for a working graph, so it says what it is and what is missing. -->
              <span class="archive-badge orphan mono" title="This is an archive. The space it holds history for is no longer in this list, so it cannot be restored into its parent from here.">
                archive · parent missing
              </span>
            {/if}
            <div class="kb-entry-sub">
              {#if kb.id !== 'kbase'}<span class="kb-entry-id mono">{kb.id}</span>{/if}
              {#if kb.lastModified}
                <span class="kb-entry-date mono">{relativeTime(kb.lastModified)}</span>
              {/if}
              <!-- Size, and the honest absence of it. A graph with no count has never been
                   written to; saying "empty" is a claim we cannot support, so it says
                   "not opened yet" instead. -->
              {#if kb.statementCount != null}
                <span class="kb-entry-size mono" title="{kb.statementCount} confirmed statements">
                  {countLabel(kb.statementCount, 'fact')}
                </span>
              {:else}
                <span class="kb-entry-size mono muted-size" title="No statement count recorded — this space has not been opened or saved yet">
                  not opened yet
                </span>
              {/if}
            </div>
            {#if kb.description}
              <span class="kb-entry-desc">{kb.description}</span>
            {/if}
          </div>
        </div>
        <div class="kb-entry-actions">
          {#if isGameSpace(kb.stableId)}
            <a class="sm-link" href={kbUrl(kb.id, '/interact')} aria-label={`Enter interactive view · ${kb.name}`}>Enter interactive view</a>
          {/if}
          {#if isCurrent}
            <span class="current-badge mono">current</span>
          {:else}
            <button class="sm primary kb-switch-action" onclick={() => handleSwitch(kb.id)}>switch</button>
            <a
              href={kbUrl(kb.id)}
              target="_blank"
              rel="noopener"
              class="sm-link"
              title="Open in new tab"
              aria-label="Open {kb.name} in a new browser tab"
            >
              <span class="desktop-action-label">tab</span>
              <span class="mobile-action-label">open tab</span>
            </a>
          {/if}
          <button
            class="sm compare-toggle"
            class:active={isCompareSelected}
            onclick={() => toggleCompareSelect(kb.id)}
            disabled={!isCompareSelected && compareSelection.size >= 2}
            aria-label={isCompareSelected ? 'Deselect for comparison' : 'Select for comparison'}
            title="Select for comparison"
          >
            <span aria-hidden="true">{isCompareSelected ? '☑' : '☐'}</span>
            <span class="mobile-action-label">{isCompareSelected ? 'selected' : 'compare'}</span>
          </button>
          {#if !isCurrent && kb.id !== 'kbase'}
            <button class="sm danger" onclick={() => handleDeleteKb(kb.id)}>remove</button>
          {/if}
        </div>
      </div>

      <!-- F97 entry point. On the current graph only: a sweep works on loaded statements, and
           the honest alternative — opening another graph's database to sweep it unseen — is a
           destructive move against something the user is not looking at. -->
      {#if isCurrent && !group.orphanArchive}
        <div class="kb-sweep">
          <button
            class="kb-sweep-toggle mono"
            aria-expanded={sweepOpen}
            onclick={() => { sweepOpen = !sweepOpen; sweepDone = ''; sweepError = ''; }}
          >
            {sweepOpen ? '▾' : '▸'} archive old events
          </button>

          {#if sweepOpen}
            <div class="kb-sweep-body">
              <label class="kb-sweep-field mono">
                older than
                <input
                  type="number"
                  min="1"
                  step="1"
                  bind:value={sweepDays}
                  aria-label="Archive events older than this many days"
                />
                days
              </label>

              <!-- The plan, before anything moves. It names what it will NOT touch as loudly as
                   what it will: a count that silently omits undated or unreviewed entities is
                   true and still leaves the user with a false picture. -->
              {#if sweepPlan}
                <p class="kb-sweep-plan" data-testid="sweep-plan">{describeAgeSweep(sweepPlan)}</p>
                {#if sweepPlan.entities.length > 0}
                  <button
                    class="sm danger kb-sweep-run"
                    disabled={sweepBusy}
                    onclick={() => runSweep(kb)}
                  >
                    {sweepBusy ? 'archiving…' : `archive ${sweepPlan.statementCount} facts`}
                  </button>
                {/if}
              {:else}
                <!-- Same slot, same testid: an invalid threshold must SAY so where the plan
                     would have been, not leave the panel silent with a live button beneath it. -->
                <p class="kb-sweep-plan muted-size" data-testid="sweep-plan">
                  Enter a positive number of days.
                </p>
              {/if}

              {#if sweepDone}
                <p class="kb-sweep-done mono" data-testid="sweep-done">{sweepDone}</p>
              {/if}
              {#if sweepError}
                <p class="err mono" data-testid="sweep-error">{sweepError}</p>
              {/if}
              <p class="kb-sweep-note">
                Archived is not deleted — facts move to a separate archive space, listed below,
                and stay restorable. Nothing sweeps on its own; this runs only when you press it.
              </p>
            </div>
          {/if}
        </div>
      {/if}

      <!-- Archive graphs (F97), nested under the graph whose history they hold. Rendered as a
           compact sub-row rather than a second full card: an archive is not a graph you work in,
           so it gets no preview thumbnail and no bookmark star — only the things you actually
           need, which are how much history it holds and a way to go and look at it. -->
      {#each group.archives as archive (archive.id)}
        {@const archiveIsCurrent = archive.id === currentKbId}
        <div class="kb-archive-row" class:current={archiveIsCurrent}>
          <div class="kb-archive-left">
            <span class="archive-badge mono" title="Archived history for {kb.name}">archive</span>
            <span class="kb-archive-name">{archive.name}</span>
            {#if archive.statementCount != null}
              <span class="kb-entry-size mono" title="{archive.statementCount} archived statements">
                {countLabel(archive.statementCount, 'fact')}
              </span>
            {:else}
              <span class="kb-entry-size mono muted-size" title="No statement count recorded — this archive has not been opened or saved yet">
                not opened yet
              </span>
            {/if}
            {#if archive.lastModified}
              <span class="kb-entry-date mono">{relativeTime(archive.lastModified)}</span>
            {/if}
          </div>
          <div class="kb-archive-actions">
            {#if archiveIsCurrent}
              <span class="current-badge mono">current</span>
            {:else}
              <!-- Deliberately NOT .kb-switch-action: that class is given `grid-column: 1 / -1`
                   in the mobile block, which on this two-button row made "open" span the full
                   width and stranded "open tab" alone in one column. -->
              <button class="sm kb-archive-open" onclick={() => handleSwitch(archive.id)}>open</button>
              <a
                href={kbUrl(archive.id)}
                target="_blank"
                rel="noopener"
                class="sm-link"
                title="Open in new tab"
                aria-label="Open the archive of {kb.name} in a new browser tab"
              >
                <span class="desktop-action-label">tab</span>
                <span class="mobile-action-label">open tab</span>
              </a>
            {/if}
          </div>
        </div>
      {/each}
      </div>
    {/each}
      </div>
    {/each}
    {#if kbGroups.length === 0}
      <p class="filter-empty mono">no bookmarked spaces yet. star a space to bookmark it.</p>
    {/if}
  </div>

  <!-- Open a graph file — READ a graph someone handed you, as opposed to MERGING one (/ingest) -->
  <div class="drive-section">
    <div class="drive-head">
      <span class="mono" style="font-size:0.75rem; color:var(--muted);">open a space file</span>
      <label class="open-graph-label mono">
        <span>{openBusy ? 'opening…' : 'choose .ttl'}</span>
        <input
          type="file"
          accept=".ttl,.turtle,.n3,.nq,text/turtle,application/n-quads"
          onchange={openGraphFile}
          disabled={openBusy}
        />
      </label>
    </div>
    <p class="hint">
      Opens it as its own space, ready to read — nothing to review first.
      To <em>merge</em> a space into this one fact by fact, use <a href="/ingest">Add</a> instead.
    </p>
    {#if openError}
      <p class="err mono">{openError}</p>
    {/if}
  </div>

  <!-- GDrive files -->
  <div class="drive-section">
    <div class="drive-head">
      <span class="mono" style="font-size:0.75rem; color:var(--muted);">google drive .ttl files</span>
      {#if googleReady}
        <button class="ghost sm mono" onclick={loadDriveFiles} disabled={driveLoading}>
          {driveLoading ? 'loading…' : driveLoaded ? 'refresh' : 'browse drive'}
        </button>
      {:else}
        <a href="/settings#s-google" class="hint-link mono">connect Google →</a>
      {/if}
    </div>

    {#if driveError}
      <p class="err mono">{driveError}</p>
    {/if}

    {#if driveLoaded}
      {#if driveFiles.length === 0}
        <p class="hint">no .ttl files found in Drive.</p>
      {:else}
        <div class="drive-list">
          {#each driveFiles as f (f.id)}
            <div class="drive-file">
              <div class="drive-file-meta">
                <span class="drive-file-name">{f.name}</span>
                <span class="drive-file-date mono">{new Date(f.modifiedTime).toLocaleDateString()}</span>
              </div>
              <!-- Was a bare <a href="/ingest">, i.e. the MERGE route: a Drive graph offered
                   here landed as a review queue instead of opening. It also carried no file
                   reference, so /ingest opened with nothing selected and the user had to find
                   the file again by hand. -->
              <a href="/ingest" title="Opens the Add page — merges this space into the current one, fact by fact">
                <button class="sm">merge →</button>
              </a>
            </div>
          {/each}
        </div>
      {/if}
    {/if}
  </div>
</section>

<!-- ── Sources ────────────────────────────────────────────────────────────── -->
<section class="section">
  <div class="section-head">
    <h3>sources</h3>
    <div class="section-actions">
      <button class="refresh-btn mono" onclick={refreshAllSources} disabled={refreshing}>
        {refreshing ? refreshProgress : '↻ refresh'}
      </button>
      <a href="/ingest" class="ingest-cta mono">+ ingest new →</a>
    </div>
  </div>
  {#if refreshProgress && !refreshing}
    <p class="refresh-status mono">{refreshProgress}</p>
  {/if}

  {#if nonAnalysisSources.length === 0}
    <div class="empty-card">
      no sources yet. <a href="/ingest">ingest a file or URL →</a>
    </div>
  {:else}
    <!-- Filter bar -->
    <div class="filter-bar">
      <div class="filter-chips">
        <button class="chip" class:active={filterKind === null} onclick={() => (filterKind = null)}>all</button>
        {#each availableKinds as k (k)}
          <button class="chip" class:active={filterKind === k} onclick={() => (filterKind = k)}>
            {#if k === 'turtle'}<img src="/svg/head1.svg" alt="" class="kind-head" />{:else}{kindIcon(k)}{/if} {kindLabel(k)}
          </button>
        {/each}
      </div>
      <input
        class="filter-search mono"
        type="search"
        placeholder="search sources…"
        bind:value={filterSearch}
      />
    </div>

    {#if filteredSources.length === 0}
      <p class="filter-empty mono">no sources match filter.</p>
    {:else}
      <div class="src-list">
        {#each filteredSources as src (src.id)}
          {@const pending = sourcePending(src.id)}
          {@const confirmed = sourceConfirmed(src.id)}
          {@const isExpanded = expandedSources.has(src.id)}
          {@const maxConfirmed = Math.max(...filteredSources.map((s) => sourceConfirmed(s.id)), 1)}
          <div class="src-card" class:has-pending={pending > 0} class:expanded={isExpanded}>
            <div class="src-top">
              <div class="src-meta">
                <div class="src-meta-top">
                  <span class="src-kind mono">{#if src.kind === 'turtle'}<img src="/svg/head1.svg" alt="" class="kind-head" />{:else}{kindIcon(src.kind)}{/if} {kindLabel(src.kind)}</span>
                  {#if src.trustLevel}
                    <span class="trust trust-{src.trustLevel}">{src.trustLevel}</span>
                  {/if}
                  <span class="src-age mono">{relativeTime(src.ingestedAt)}</span>
                </div>
                <h4 class="src-title">{src.title}</h4>
              </div>

              <div class="src-count-block">
                <span class="count-big mono">{confirmed}</span>
                <span class="count-label mono">facts</span>
                {#if pending > 0}
                  <span class="count-pending-badge">{pending} pending</span>
                {/if}
              </div>
            </div>

            <!-- Triple count bar -->
            <div class="count-bar-track">
              <div class="count-bar-fill" style="width: {Math.round((confirmed / maxConfirmed) * 100)}%"></div>
            </div>

            <div class="src-actions">
              {#if pending > 0}
                <a href={`/review?source=${src.id}`}>
                  <button class="primary sm">review {pending}</button>
                </a>
                <a href={`/review?view=compare&source=${src.id}`}>
                  <button class="sm">compare</button>
                </a>
              {/if}
              <button class="sm" onclick={() => toggleExpanded(src.id)}>
                {isExpanded ? 'hide facts ▲' : 'view facts ▼'}
              </button>
              <button class="sm danger" onclick={() => deleteSource(src.id)}>delete</button>
            </div>

            {#if isExpanded}
              {@const stmts = filteredTriples(src.id)}
              {@const allStmts = statementsForSource(src.id).filter((s) => s.status === 'confirmed' || s.status === 'refined')}
              <div class="triple-panel">
                <div class="triple-toolbar">
                  <input
                    class="triple-search-input mono"
                    type="search"
                    placeholder="filter facts…"
                    value={getTripleSearch(src.id)}
                    oninput={(e) => setTripleSearch(src.id, (e.target as HTMLInputElement).value)}
                  />
                  <span class="triple-count-label mono">
                    {stmts.length}{stmts.length < allStmts.length ? ` / ${allStmts.length}` : ''} facts
                  </span>
                </div>

                {#if stmts.length === 0}
                  <p class="triple-empty">
                    {allStmts.length === 0 ? 'no confirmed facts yet.' : 'no facts match search.'}
                  </p>
                {:else}
                  <div class="triple-list">
                    {#each stmts.slice(0, 200) as st (st.id)}
                      {#if isLongLiteral(st)}
                        <div class="triple-block">
                          <div class="triple-block-head mono">
                            <span class="triple-s">{shortUri(st.s.value)}</span>
                            <span class="triple-p">{shortUri(st.p.value)}</span>
                          </div>
                          <p class="triple-block-text">{st.o.value}</p>
                        </div>
                      {:else}
                        <div class="triple-row mono">
                          <span class="triple-s">{shortUri(st.s.value)}</span>
                          <span class="triple-p">{shortUri(st.p.value)}</span>
                          <span class="triple-o">{st.o.value}</span>
                        </div>
                      {/if}
                    {/each}
                    {#if stmts.length > 200}
                      <p class="triple-more">{stmts.length - 200} more — refine search to narrow results</p>
                    {/if}
                  </div>
                {/if}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  {/if}
</section>

<!-- ── Predicate Manager ──────────────────────────────────────────────────── -->
<section class="section">
  <div class="section-head">
    <h3>predicates</h3>
    <button class="ghost sm mono" onclick={() => (showPredicates = !showPredicates)}>
      {showPredicates ? 'hide ▲' : 'show ▼'}
    </button>
  </div>
  {#if showPredicates}
    <PredicateManager />
  {:else}
    <p class="section-hint">view, rename, and merge predicates used in your space.</p>
  {/if}
</section>

<!-- ── KB Story ──────────────────────────────────────────────────────────── -->
<section class="section">
  <div class="section-head">
    <h3>guided story</h3>
    <button class="ghost sm mono" onclick={() => (showStoryEditor = !showStoryEditor)}>
      {showStoryEditor ? 'hide ▲' : storySteps.length > 0 ? `edit (${storySteps.length} steps)` : '+ create'}
    </button>
  </div>
  {#if showStoryEditor}
    <div class="story-editor">
      <p class="section-hint">define a guided tour for this space. Shelly will walk visitors through these steps in the explore tab.</p>
      {#each storySteps as step, i}
        <div class="story-step-card">
          <div class="story-step-head">
            <span class="story-step-num mono">{i + 1}</span>
            <input
              class="story-step-title"
              type="text"
              bind:value={step.title}
              placeholder="step title…"
              spellcheck="false"
            />
            <div class="story-step-actions">
              <button class="ghost sm" onclick={() => moveStoryStep(i, -1)} disabled={i === 0} title="Move up">↑</button>
              <button class="ghost sm" onclick={() => moveStoryStep(i, 1)} disabled={i === storySteps.length - 1} title="Move down">↓</button>
              <button class="ghost sm danger" onclick={() => removeStoryStep(i)} title="Remove step">×</button>
            </div>
          </div>
          <textarea
            class="story-step-content"
            bind:value={step.content}
            placeholder="what Shelly says at this step… (supports **markdown**)"
            rows="3"
          ></textarea>
          <input
            class="story-step-highlights mono"
            type="text"
            value={step.highlights?.join(', ') ?? ''}
            oninput={(e) => { step.highlights = (e.currentTarget as HTMLInputElement).value.split(',').map(s => s.trim()).filter(Boolean); }}
            placeholder="entity IRIs to highlight (comma-separated, optional)"
            spellcheck="false"
          />
        </div>
      {/each}
      <div class="story-actions">
        <button class="ghost sm mono" onclick={addStoryStep}>+ add step</button>
        <button class="primary sm" onclick={saveStory} disabled={storySaving}>
          {storySaving ? 'saving…' : 'save story'}
        </button>
      </div>
    </div>
  {:else if storySteps.length === 0}
    <p class="section-hint">no story defined yet. create one to guide visitors through your space.</p>
  {:else}
    <div class="story-preview">
      {#each storySteps as step, i}
        <span class="story-chip mono">{i + 1}. {step.title || '(untitled)'}</span>
      {/each}
    </div>
  {/if}
</section>

<!-- ── Currents ───────────────────────────────────────────────────────────── -->
<section id="currents" class="section">
  <div class="section-head">
    <h3>currents</h3>
    <button class="ghost sm mono" onclick={() => (showCurrents = !showCurrents)}>
      {showCurrents ? 'hide ▲' : currentsDraft.currents.length > 0 ? `edit (${currentsDraft.currents.length})` : '+ configure'}
    </button>
  </div>
  {#if showCurrents}
    <div class="currents-editor">
      <p class="section-hint">recurring streams bring new arrivals into this space through your n8n Currents Monitor. <a href="/settings#s-n8n">connect currents in Settings</a> to receive them while this app is open. arrivals land as pending facts — review them in the pod view or review queue. automatic ranking and full-text extraction are not connected yet.</p>

      <div class="currents-field">
        <label class="pod-toggle-row" for="pod-view-toggle">
          <input
            id="pod-view-toggle"
            type="checkbox"
            checked={podView}
            onchange={(e) => { podView = (e.currentTarget as HTMLInputElement).checked; setPodViewEnabled(podView); }}
          />
          <span class="currents-label mono">🐋 pod view on the graph</span>
        </label>
        <p class="section-hint" style="margin: 0.2rem 0 0;">when on, pending arrivals drift in translucent in your space, with accept / dismiss on each node.</p>
      </div>

      <div class="currents-field">
        <label class="currents-label mono" for="currents-location">location</label>
        <input
          id="currents-location"
          type="text"
          value={currentsDraft.location ?? ''}
          oninput={(e) => (currentsDraft = { ...currentsDraft, location: (e.currentTarget as HTMLInputElement).value })}
          placeholder="e.g. Colorado, US — optional, used for context blocks"
        />
      </div>

      <div class="currents-field">
        <span class="currents-label mono">entity types a current may create</span>
        <p class="section-hint" style="margin: 0 0 0.4rem;">empty = every type allowed. gate applies only to brand-new entities; facts on entities already in the space always flow through.</p>
        <div class="chip-row">
          {#each allTypes() as t (t.iri)}
            <button
              type="button"
              class="chip"
              class:active={currentsDraft.allowedTypes.includes(t.iri)}
              onclick={() => toggleAllowedType(t.iri)}
            >{t.label}</button>
          {/each}
        </div>
      </div>

      <div class="currents-list">
        {#each currentsDraft.currents as cur, i (i)}
          <div class="current-card">
            <div class="current-card-row">
              <input
                class="current-label"
                type="text"
                value={cur.label}
                oninput={(e) => updateCurrent(i, { label: (e.currentTarget as HTMLInputElement).value })}
                placeholder="label"
              />
              <select
                class="current-kind mono"
                value={cur.kind}
                onchange={(e) => updateCurrent(i, { kind: (e.currentTarget as HTMLSelectElement).value as CurrentDef['kind'] })}
              >
                <option value="rss">rss</option>
                <option value="url">url</option>
                <option value="topic">topic</option>
                <option value="tasks">tasks</option>
              </select>
              <button
                type="button"
                class="chip enabled-chip"
                class:active={cur.enabled}
                onclick={() => updateCurrent(i, { enabled: !cur.enabled })}
              >{cur.enabled ? 'enabled' : 'disabled'}</button>
              <button type="button" class="ghost sm danger" onclick={() => removeCurrent(i)}>remove</button>
            </div>
            <input
              class="current-source mono"
              type="text"
              value={cur.sourceUrl}
              oninput={(e) => updateCurrent(i, { sourceUrl: (e.currentTarget as HTMLInputElement).value })}
              placeholder={cur.kind === 'topic' ? 'topic query' : 'source url'}
              spellcheck="false"
            />
            <div class="current-card-row">
              <label class="currents-label mono" for={`current-cadence-${i}`}>cadence</label>
              <input
                id={`current-cadence-${i}`}
                class="current-cadence"
                type="number"
                min="5"
                value={cur.cadenceMinutes}
                oninput={(e) => updateCurrent(i, { cadenceMinutes: parseInt((e.currentTarget as HTMLInputElement).value, 10) || 0 })}
              />
              <span class="currents-label mono">min</span>
              <span class="currents-slug mono">urn:reckons:currents/{cur.slug}</span>
            </div>
          </div>
        {/each}
        {#if currentsDraft.currents.length === 0}
          <p class="filter-empty mono">no currents configured yet.</p>
        {/if}
      </div>

      <div class="story-actions">
        <button class="ghost sm mono" onclick={addCurrent}>+ add current</button>
        <button class="primary sm" onclick={saveCurrents} disabled={currentsSaving}>
          {currentsSaving ? 'saving…' : 'save currents'}
        </button>
      </div>
    </div>
  {:else}
    <!-- Found in Matt's 0.2.6 dev review: this said "feeding arrivals" with no n8n connected, so an
         RSS current silently delivered nothing. Arrivals need the connection the layout polls with. -->
    {@const n = currentsDraft.currents.length}
    {@const connected = settings().n8nCurrentsEnabled === true && !!settings().n8nBaseUrl?.trim()}
    <p class="section-hint">
      {#if n === 0}
        define recurring streams (rss / url / topic) that bring new arrivals into this space.
      {:else if connected}
        {n} current{n !== 1 ? 's' : ''} configured, delivered through your n8n server while this app is open.
      {:else}
        {n} current{n !== 1 ? 's' : ''} configured, but nothing will arrive yet: currents run on your own n8n server. <a href="/settings#s-n8n">connect it in Settings</a>.
      {/if}
    </p>
  {/if}
</section>

<!-- ── Graphs ────────────────────────────────────────────────────── -->
<!-- GRAPH PACKAGE & SYNC — this graph's .ttl, sidecars, story, currents & folder sync.
     Belongs HERE, in the Graphs tab, not buried in the canvas's filter panel: this tab
     exists as its own top-level tab precisely because graph management matters. -->
<section class="section">
  <div class="section-head">
    <h3>share package &amp; sync</h3>
  </div>
  <GraphPackagePanel statementCount={statements().length} />
</section>

<!-- Space background (F58.9.7): a scanned room from this device, drawn behind the 3D graph. -->
<section class="section">
  <div class="section-head">
    <h3>space background</h3>
  </div>
  <SpaceBackgroundPanel />
</section>


<!-- ── Publishing (F27) ───────────────────────────────────────────────────
     The entry point to the publishing pipeline. It lives here rather than in the primary nav
     because that bar already carries nine controls at phone width and crowding it works against
     F36 — but it must live SOMEWHERE reachable: the whole publish module sat with no caller in
     the app at all until this landed, which is how a built feature stays unusable. -->
<section class="section">
  <div class="section-head">
    <h3>publishing</h3>
    <a href="/publish" class="ghost sm mono nav-cta" data-testid="kb-write-post">write a post →</a>
  </div>
  <p class="section-hint">
    author a post as a node in this space, preview the markdown it produces, and export it into
    the site's content folder. building and deploying the site stay separate steps.
  </p>
</section>

<!-- ── Entity Types ────────────────────────────────────────────────────── -->
<section class="section">
  <div class="section-head">
    <h3>entity types</h3>
    <a href="/settings/entity-types" class="ghost sm mono nav-cta">manage types →</a>
  </div>
  <p class="section-hint">customize type icons, colors, geometries, and 3D models for graph nodes.</p>
</section>

<!-- ── Export ─────────────────────────────────────────────────────────────── -->
<section class="section">
  <div class="section-head">
    <h3>export</h3>
  </div>
  <p class="section-hint">
    turtle files transfer cleanly between any rdf-aware tool. turtle cannot carry provenance —
    <strong>trig</strong> keeps which source each fact came from.
  </p>
  <div class="row" style="margin-top: 0.5rem;">
    <button onclick={exportTurtle}>turtle (.ttl)</button>
    <button onclick={exportTriG} title="Lossless: keeps which source each fact came from">trig (.trig)</button>
    <button onclick={exportNQuads}>n-quads (.nq)</button>
    <button onclick={exportClosure}>turtle + inferred</button>
    <button onclick={exportSignedPackage} disabled={exportingPackage} data-testid="make-signed-package"
      title="confirmed facts plus images and models, with a manifest signed by your key: whoever opens it can see it is the package you made">
      {exportingPackage ? 'packing…' : `signed package (.zip)${gifOverrides().size > 0 ? ` · ${gifOverrides().size} image${gifOverrides().size !== 1 ? 's' : ''}` : ''}`}
    </button>
  </div>
  <details class="attest">
    <summary>For a public registry: say who you are</summary>
    <p class="section-hint">A registry lists a package only after at least one other person has reviewed it. Your first and last name are shown with it, and so are theirs, so that people can trace who shared it. Leave a middle name out. If you send the file straight to somebody, you can skip this.</p>
    <label>Your first and last name <input type="text" maxlength="120" autocomplete="name" bind:value={sharerName} oninput={() => { if (!isFullName(sharerName)) attests = false; }} /></label>
    <label class="tick"><input type="checkbox" bind:checked={attests} disabled={!isFullName(sharerName)} /> {attestation('sharer', CONTENT_POLICY)}</label>
  </details>
  {#if packageNote}<p class="section-hint" role="status" data-testid="signed-package-note">{packageNote}</p>{/if}
  <div class="row" style="margin-top: 0.5rem;">
    <button onclick={sendToFiles} title="the complete space — every status and source — so it can be opened on another device">
      {shareSheet ? '↗ send to Files or phone…' : '↓ full copy for another device (.ttl)'}
    </button>
  </div>
  <p class="section-hint">
    {shareSheet
      ? 'opens the share sheet: choose save to files for iCloud Drive, OneDrive or Google Drive.'
      : 'put the file in a folder your phone also sees — iCloud Drive, OneDrive or Google Drive.'}
    to bring it back: <strong>+ add → space file</strong>. it updates the space instead of duplicating it.
  </p>
  {#if shareMsg}<p class="hint">{shareMsg}</p>{/if}
  {#if googleReady}
    <div class="row" style="margin-top: 0.5rem;">
      <button onclick={saveToDrive} disabled={driveUploading}>
        {driveUploading ? 'uploading…' : '↑ save to google drive'}
      </button>
    </div>
    {#if driveUploadMsg}<p class="hint">{driveUploadMsg}</p>{/if}
  {/if}
</section>

<!-- ── Split by Concept ──────────────────────────────────────────────────── -->
<section class="section">
  <div class="section-head">
    <h3>split by concept</h3>
  </div>
  <p class="section-hint">extract a topical subset around one or more seed concepts.</p>
  <div class="split-row">
    <input type="text" bind:value={splitSeed} placeholder="coffee-bean, morning-routine" />
    <button onclick={exportSplit}>export subset</button>
  </div>
</section>

<!-- ── Merge ──────────────────────────────────────────────────────────────── -->
<section class="section">
  <div class="section-head">
    <h3>merge from n-quads</h3>
  </div>
  <p class="section-hint">paste another space's export; conflicts surface in review.</p>
  <textarea bind:value={mergePreview} rows="4" placeholder="<urn:...> <urn:...> ... ."></textarea>
  <div class="row" style="margin-top: 0.4rem;">
    <button onclick={importMerge}>merge</button>
  </div>
  {#if mergeReport}<pre class="report mono">{mergeReport}</pre>{/if}
</section>

<!-- ── Local Folder Sync ──────────────────────────────────────────────────── -->
<section class="section" id="local-folder-sync">
  <div class="section-head">
    <h3>local folder sync</h3>
  </div>
  <p class="section-hint">link a local folder to automatically back up all spaces. your data survives browser cache clears.</p>

  <div class="files-card">
    <div class="files-row">
      <span class="files-label mono">browser storage</span>
      <span class="files-value mono">{currentKbId}</span>
    </div>

    <!-- Workspace folder -->
    <div class="files-row">
      <span class="files-label mono">sync folder</span>
      {#if workspaceState() === 'connected'}
        <span class="files-value mono files-connected">{workspaceName()}/</span>
        <button class="ghost sm" onclick={clearWorkspace}>unlink</button>
      {:else if workspaceState() === 'disconnected'}
        <span class="files-value mono files-disconnected">{workspaceName()}/ (disconnected)</span>
        <button class="sm" onclick={reconnectWorkspace}>reconnect</button>
      {:else if supportsWorkspace()}
        <button class="sm" onclick={handlePickWorkspace}>link folder</button>
      {:else}
        <span class="files-value mono files-na">not supported (Chrome/Edge only)</span>
      {/if}
    </div>

    {#if workspaceState() === 'connected'}
      <div class="files-sub">
        <div class="files-row files-indent">
          <span class="files-label mono">spaces synced</span>
          <span class="files-value mono">{syncedKbCount() > 0 ? `${syncedKbCount()} graph${syncedKbCount() !== 1 ? 's' : ''}` : 'none yet'}</span>
        </div>
        {#if lastSyncTime()}
          <div class="files-row files-indent">
            <span class="files-label mono">last sync</span>
            <span class="files-value mono">{new Date(lastSyncTime()!).toLocaleTimeString()}</span>
          </div>
        {/if}
        <div class="files-row files-indent">
          <span class="files-label mono">folder structure</span>
          <span class="files-value mono">{workspaceName()}/kbs/*/kb.ttl</span>
        </div>
        <div class="files-row" style="margin-top:0.4rem">
          <button class="sm" onclick={handleSyncAllKbs} disabled={wsSyncing}>
            {wsSyncing ? 'syncing...' : 'sync all graphs now'}
          </button>
        </div>
        {#if wsSyncMsg}
          <p class="files-msg">{wsSyncMsg}</p>
        {/if}
      </div>
    {/if}

    <!-- Auto-save file -->
    <div class="files-row">
      <span class="files-label mono">auto-save file</span>
      {#if hasAutoSaveFile()}
        <span class="files-value mono files-connected">{getAutoSaveFileName()}</span>
        <button class="ghost sm" onclick={clearAutoSaveFile}>unlink</button>
      {:else if isAutoSaveSupported()}
        <button class="sm" onclick={pickAutoSaveFile}>pick file</button>
      {:else}
        <span class="files-value mono files-na">not supported</span>
      {/if}
    </div>
  </div>
</section>

<style>
  /* ── KB Identity ── */
  .kb-identity {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--rad);
    padding: 1.25rem 1.4rem;
    margin-bottom: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }

  .kb-id-row { display: flex; align-items: center; gap: 0.6rem; }
  .kb-badge {
    font-size: 0.6rem; text-transform: uppercase; letter-spacing: 0.12em;
    color: var(--muted); background: var(--surface-2); border: 1px solid var(--line);
    border-radius: 4px; padding: 0.1rem 0.4rem;
  }

  .kb-title-row { display: flex; align-items: center; gap: 0.5rem; }
  .kb-title-input {
    flex: 1; font-size: 1.25rem; font-weight: 700; font-family: var(--font-display);
    background: none; border: none; outline: none; color: var(--ink);
    padding: 0; border-bottom: 1px solid transparent;
  }
  .kb-title-input:focus { border-bottom-color: var(--accent); }
  .kb-title-input::placeholder { color: var(--muted); font-weight: 400; }

  .saving { font-size: 0.65rem; color: var(--muted); }

  .kb-desc-input {
    width: 100%; resize: vertical; font-size: 0.82rem;
    background: none; border: none; outline: none; border-bottom: 1px solid transparent;
    color: var(--ink-2); font-family: inherit; line-height: 1.5;
    padding: 0; min-height: 2.5rem;
  }
  .kb-desc-input:focus { border-bottom-color: var(--line); }
  .kb-desc-input::placeholder { color: var(--muted); }

  .kb-guidance-input {
    width: 100%; resize: vertical; font-size: 0.78rem;
    background: var(--surface-2); border: 1px solid var(--line); outline: none;
    border-radius: var(--rad-sm); color: var(--ink-2); font-family: var(--font-mono);
    line-height: 1.5; padding: 0.5rem; min-height: 2rem; margin-top: 0.5rem;
  }
  .kb-guidance-input:focus { border-color: var(--accent); }
  .kb-guidance-input::placeholder { color: var(--muted); font-family: inherit; }

  .kb-stats {
    display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem;
    font-size: 0.72rem; color: var(--muted);
  }
  .stat { color: var(--ink-2); }
  .stat-pending { color: var(--accent); text-decoration: none; font-weight: 600; }
  .stat-pending:hover { text-decoration: underline; }
  .sep { color: var(--muted); }

  /* ── Sections ── */
  .section { margin-bottom: 1.5rem; }

  .section-head {
    display: flex; align-items: center; justify-content: space-between;
    margin-bottom: 0.7rem;
  }
  .section-head h3 {
    font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.15em;
    color: var(--accent); margin: 0;
  }

  .section-actions { display: flex; align-items: center; gap: 0.75rem; }
  .ingest-cta {
    font-size: 0.7rem; color: var(--accent); text-decoration: none;
  }
  .ingest-cta:hover { text-decoration: underline; }
  .refresh-btn {
    font-size: 0.68rem; color: var(--muted); background: none; border: 1px solid var(--line);
    padding: 0.25rem 0.6rem; border-radius: var(--rad-sm); cursor: pointer;
  }
  .refresh-btn:hover:not(:disabled) { color: var(--accent); border-color: var(--accent); }
  .refresh-btn:disabled { opacity: 0.6; cursor: default; }
  .refresh-status { font-size: 0.68rem; color: var(--muted); margin: -0.4rem 0 0.5rem; }

  .section-hint { color: var(--muted); font-size: 0.8rem; margin: 0; }

  /* ── Filter bar ── */
  .filter-bar {
    display: flex; align-items: center; gap: 0.75rem;
    margin-bottom: 0.85rem; flex-wrap: wrap;
  }
  .filter-chips { display: flex; gap: 0.35rem; flex-wrap: wrap; }
  .chip {
    font-size: 0.72rem; padding: 0.22rem 0.65rem; border-radius: 999px;
    border: 1px solid var(--line); background: var(--surface-2);
    color: var(--muted); cursor: pointer; transition: background 0.15s, color 0.15s;
    font-family: var(--font-mono);
  }
  .chip:hover { color: var(--ink-2); border-color: var(--ink-2); }
  .chip.active { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
  .filter-search {
    flex: 1; min-width: 140px; max-width: 260px;
    font-size: 0.75rem; padding: 0.28rem 0.6rem;
    background: var(--surface-2); border: 1px solid var(--line);
    border-radius: var(--rad-sm); color: var(--ink);
    outline: none;
  }
  .filter-search:focus { border-color: var(--accent); }
  .filter-empty { color: var(--muted); font-size: 0.78rem; margin: 0.4rem 0; }

  /* ── Source cards ── */
  .src-list { display: flex; flex-direction: column; gap: 0.7rem; }

  .src-card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--rad);
    padding: 0.9rem 1rem;
    display: flex; flex-direction: column; gap: 0.55rem;
    transition: border-color 0.15s;
  }
  .src-card.has-pending { border-color: color-mix(in srgb, var(--accent) 40%, var(--line)); }
  .src-card.expanded { border-color: var(--accent); }

  .src-top {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 0.75rem;
  }
  .src-meta { display: flex; flex-direction: column; gap: 0.3rem; flex: 1; min-width: 0; }
  .src-meta-top {
    display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;
  }
  .src-kind {
    font-size: 0.62rem; text-transform: uppercase; letter-spacing: 0.08em;
    color: var(--accent);
    display: inline-flex; align-items: center; gap: 0.25rem;
  }
  .kind-head {
    height: 0.85em; width: auto; vertical-align: middle;
  }
  .src-title {
    font-size: 0.95rem; margin: 0; font-weight: 600;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .src-age { font-size: 0.65rem; color: var(--muted); white-space: nowrap; margin-left: auto; }

  .src-count-block {
    display: flex; flex-direction: column; align-items: flex-end;
    gap: 0.1rem; flex-shrink: 0;
  }
  .count-big {
    font-size: 1.4rem; font-weight: 700; line-height: 1;
    color: var(--ink);
  }
  .count-label { font-size: 0.58rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.1em; }
  .count-pending-badge {
    font-size: 0.58rem; font-family: var(--font-mono);
    background: color-mix(in srgb, var(--accent) 15%, transparent);
    color: var(--accent); border-radius: 999px; padding: 0.05rem 0.4rem;
  }

  .count-bar-track {
    height: 3px; background: var(--surface-3); border-radius: 2px; overflow: hidden;
  }
  .count-bar-fill {
    height: 100%; background: var(--accent); border-radius: 2px;
    transition: width 0.3s ease;
  }

  .trust { font-size: 0.58rem; text-transform: uppercase; letter-spacing: 0.1em; font-family: var(--font-mono); }
  .trust-trusted { color: var(--data); }
  .trust-review { color: var(--muted); }

  .src-actions { display: flex; gap: 0.35rem; flex-wrap: wrap; align-items: center; }
  .src-actions a { text-decoration: none; }

  /* ── Triple panel ── */
  .triple-panel {
    border-top: 1px solid var(--line);
    padding-top: 0.6rem;
    display: flex; flex-direction: column; gap: 0.4rem;
  }
  .triple-toolbar {
    display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap;
  }
  .triple-search-input {
    flex: 1; min-width: 120px; max-width: 260px;
    font-size: 0.72rem; padding: 0.22rem 0.5rem;
    background: var(--surface-2); border: 1px solid var(--line);
    border-radius: var(--rad-sm); color: var(--ink); outline: none;
  }
  .triple-search-input:focus { border-color: var(--accent); }
  .triple-count-label { font-size: 0.65rem; color: var(--muted); margin-left: auto; white-space: nowrap; }

  .triple-list {
    display: flex; flex-direction: column; gap: 0.15rem;
    max-height: 380px; overflow-y: auto;
  }
  .triple-row {
    display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1fr) minmax(0,2fr); gap: 0.5rem;
    font-size: 0.68rem; padding: 0.18rem 0.1rem;
    border-radius: 3px;
  }
  .triple-row:hover { background: var(--surface-2); }
  .triple-s { color: var(--accent); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .triple-p { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .triple-o { color: var(--data); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* Long literal block (descriptions, paragraphs) */
  .triple-block {
    background: var(--surface-2); border: 1px solid var(--line);
    border-radius: var(--rad-sm); padding: 0.5rem 0.65rem;
    display: flex; flex-direction: column; gap: 0.25rem;
  }
  .triple-block-head {
    display: flex; align-items: center; gap: 0.5rem; font-size: 0.65rem;
  }
  .triple-block-text {
    font-size: 0.8rem; color: var(--ink-2); line-height: 1.55;
    margin: 0; white-space: pre-wrap; word-break: break-word;
  }

  .triple-empty { color: var(--muted); font-size: 0.75rem; margin: 0; padding: 0.3rem 0; }
  .triple-more {
    color: var(--muted); font-size: 0.68rem; margin: 0;
    text-align: center; padding: 0.4rem; font-style: italic;
  }

  /* ── KB filter tabs ── */
  .kb-filter-tabs {
    display: flex; gap: 0.25rem; margin-bottom: 0.65rem;
  }
  .kb-tab {
    font-family: var(--font-mono); font-size: 0.68rem;
    padding: 0.25rem 0.65rem; border-radius: 999px;
    border: 1px solid var(--line); background: var(--surface-2);
    color: var(--muted); cursor: pointer;
    transition: background 0.15s, color 0.15s;
  }
  .kb-tab:hover:not(:disabled) { color: var(--ink-2); border-color: var(--ink-2); }
  .kb-tab.active { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
  .kb-tab:disabled { opacity: 0.4; cursor: not-allowed; }

  /* ── Compare toolbar ── */
  .compare-toolbar {
    display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;
    background: var(--surface-2); border: 1px solid var(--line);
    border-radius: var(--rad-sm); padding: 0.45rem 0.7rem;
    margin-bottom: 0.5rem;
  }
  .compare-label { font-size: 0.7rem; color: var(--accent); }
  .compare-link {
    font-family: var(--font-mono);
    font-size: 0.65rem;
    padding: 0.2rem 0.5rem;
    border-radius: 999px;
    border: 1px solid var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
    text-decoration: none;
    transition: background 0.12s;
  }
  .compare-link:hover { background: var(--accent); color: #fff; }

  /* ── KB list ── */
  .kb-list { display: flex; flex-direction: column; gap: 0.4rem; margin-bottom: 0.75rem; }

  .kb-entry {
    display: flex; align-items: center; justify-content: space-between;
    background: var(--surface); border: 1px solid var(--line);
    border-radius: var(--rad-sm); padding: 0.6rem 0.85rem;
    gap: 0.5rem; transition: border-color 0.15s;
  }
  .kb-entry.current { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 5%, var(--surface)); }
  .kb-entry.compare-selected { border-color: var(--data); background: color-mix(in srgb, var(--data) 5%, var(--surface)); }

  .kb-entry-left { display: flex; align-items: center; gap: 0.55rem; flex: 1; min-width: 0; }

  .bookmark-btn {
    background: none; border: none; cursor: pointer;
    font-size: 1rem; line-height: 1; padding: 0.1rem;
    color: var(--muted); transition: color 0.15s;
    flex-shrink: 0;
  }
  .bookmark-btn:hover { color: var(--accent); }
  .bookmark-btn.bookmarked { color: var(--accent); }

  /* ── Archive graphs, nested under their parent (F97) ── */
  /* The group is the visual unit: parent card plus its archives, tighter inside than the 0.4rem
     gap between groups, so the nesting reads without indentation guides. */
  .kb-group { display: flex; flex-direction: column; gap: 0.2rem; }
  .kb-group.has-archives .kb-entry { border-bottom-left-radius: 0; border-bottom-right-radius: 0; }

  .kb-archive-row {
    display: flex; align-items: center; justify-content: space-between;
    gap: 0.5rem; min-width: 0;
    margin-left: 1.5rem;
    padding: 0.4rem 0.85rem;
    background: color-mix(in srgb, var(--surface) 60%, transparent);
    border: 1px solid var(--line);
    border-left: 2px solid var(--muted-2);
    border-radius: var(--rad-sm);
  }
  .kb-archive-row.current {
    border-color: var(--accent);
    border-left-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 5%, var(--surface));
  }
  .kb-archive-left { display: flex; align-items: center; gap: 0.4rem; min-width: 0; flex: 1; }
  .kb-archive-name {
    font-size: 0.72rem; color: var(--muted);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0;
  }
  .kb-archive-actions { display: flex; gap: 0.3rem; align-items: center; flex-shrink: 0; }

  .kb-set { display: flex; flex-direction: column; gap: 0.4rem; }
  .kb-set + .kb-set { margin-top: 1.6rem; }
  .kb-set-head { display: flex; align-items: baseline; gap: 0.5rem; flex-wrap: wrap; }
  .kb-set-head h4 {
    margin: 0; font-size: 0.72rem; text-transform: uppercase;
    letter-spacing: 0.06em; color: var(--accent);
  }
  .kb-set-count {
    font-size: 0.62rem; color: var(--muted);
    border: 1px solid var(--line); border-radius: 3px; padding: 0.05rem 0.3rem;
  }
  /* The grouping is currently a GUESS from the name; it must look like one. */
  .kb-set-basis.folder { color: var(--accent); opacity: 0.85; }
  .kb-set-basis { font-size: 0.55rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
  .kb-set-purpose { margin: 0 0 0.5rem; font-size: 0.7rem; color: var(--muted); max-width: 62ch; }

  .dupe-notice {
    margin: 0 0 1.2rem; padding: 0.7rem 0.9rem;
    border: 1px solid color-mix(in srgb, var(--danger) 35%, transparent);
    border-left: 2px solid var(--danger);
    border-radius: var(--rad-sm);
    background: color-mix(in srgb, var(--surface) 60%, transparent);
  }
  .dupe-notice strong { font-size: 0.68rem; color: var(--danger); text-transform: uppercase; letter-spacing: 0.04em; }
  .dupe-notice p { margin: 0.3rem 0 0.5rem; font-size: 0.7rem; color: var(--muted); max-width: 68ch; }
  .dupe-notice ul { margin: 0; padding-left: 1rem; font-size: 0.72rem; }
  .dupe-notice li { margin-bottom: 0.15rem; }
  .dupe-copy {
    font-size: 0.6rem; color: var(--muted); margin-left: 0.4rem;
    border: 1px solid var(--line); border-radius: 3px; padding: 0.02rem 0.28rem;
  }

  /* Duplicate comparison. The recommended copy is marked, and a LOW-confidence
     recommendation is styled as a warning rather than a result — the signals disagreeing
     is the case where acting on the suggestion could destroy the only complete graph. */
  .dupe-detail { list-style: none; margin: 0.3rem 0 0 0.8rem; padding: 0; }
  .dupe-detail li { font-size: 0.62rem; color: var(--muted); padding: 0.08rem 0; }
  .dupe-detail li.dupe-keep { color: var(--fg); }
  .dupe-tag {
    font-size: 0.55rem; margin-left: 0.4rem; padding: 0.02rem 0.3rem;
    border-radius: 3px; background: var(--accent); color: var(--bg);
  }
  .dupe-reason { font-size: 0.62rem; margin: 0.35rem 0 0.3rem 0.8rem; color: var(--muted); }
  .dupe-reason.dupe-unsure { color: var(--warn, #d98b2b); }

  /* F97 sweep control. Indented to the same 1.5rem as .kb-archive-row so the action and the
     archive it fills read as one column belonging to the graph above them. */
  .kb-sweep { margin-left: 1.5rem; }
  .kb-sweep-toggle {
    background: none; border: none; padding: 0.2rem 0; cursor: pointer;
    font-size: 0.62rem; text-transform: uppercase; letter-spacing: 0.04em;
    color: var(--muted); min-height: 44px; /* touch minimum — see the F36 crawler finding */
  }
  .kb-sweep-toggle:hover { color: var(--accent); }
  .kb-sweep-body {
    display: flex; flex-direction: column; gap: 0.45rem;
    padding: 0.55rem 0.85rem 0.7rem;
    background: color-mix(in srgb, var(--surface) 60%, transparent);
    border: 1px solid var(--line);
    border-left: 2px solid var(--muted-2);
    border-radius: var(--rad-sm);
  }
  .kb-sweep-field {
    display: flex; align-items: center; gap: 0.4rem;
    font-size: 0.62rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted);
  }
  .kb-sweep-field input {
    width: 5.5rem; min-height: 44px;
    font-family: var(--font-mono); font-size: 0.75rem;
    color: var(--fg); background: var(--surface);
    border: 1px solid var(--line); border-radius: var(--rad-sm);
    padding: 0.2rem 0.4rem;
  }
  .kb-sweep-plan { font-size: 0.72rem; color: var(--fg); margin: 0; }
  /* `button.danger` is borderless by design — it suits the "remove" link in a dense row. Here it
     is the panel's one destructive action at the end of a deliberate flow, and borderless coral
     text read as a hyperlink in the phone screenshot. Keep the danger colour (the semantics are
     right) and give it back the button affordance. Caught by looking, not by an assertion. */
  .kb-sweep-run {
    align-self: flex-start;
    min-height: 44px;
    border-color: color-mix(in srgb, var(--danger) 55%, transparent);
  }
  /* Success takes the accent; there is no --success in the palette and inventing a fallback is
     how the orphan badge came to render a caution in brand teal. */
  .kb-sweep-done { font-size: 0.68rem; color: var(--accent); margin: 0; }
  .kb-sweep-note { font-size: 0.65rem; color: var(--muted); margin: 0; line-height: 1.45; }

  .archive-badge {
    font-size: 0.55rem; text-transform: uppercase; letter-spacing: 0.04em;
    color: var(--muted); border: 1px solid var(--line);
    border-radius: 3px; padding: 0.1rem 0.3rem; flex-shrink: 0;
  }
  /* An orphaned archive is not an error to alarm about, but it IS a claim the user must read, so
     it takes the muted-coral --danger rather than the accent. (There is no --warn in the palette;
     an earlier `var(--warn, var(--accent))` fell through to the brand teal and rendered this
     caution as a positive chip — visually indistinguishable from "current".) */
  .archive-badge.orphan {
    color: var(--danger);
    border-color: color-mix(in srgb, var(--danger) 40%, transparent);
    align-self: flex-start;
    white-space: nowrap;
  }
  .kb-entry.orphan-archive { border-left: 2px solid color-mix(in srgb, var(--danger) 50%, transparent); }

  .kb-entry-meta { display: flex; flex-direction: column; gap: 0.1rem; min-width: 0; }
  .kb-entry-name {
    font-size: 0.85rem; font-weight: 600; cursor: pointer;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .kb-entry-name:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .kb-entry-sub { display: flex; align-items: center; gap: 0.4rem; }
  .kb-entry-id { font-size: 0.6rem; color: var(--muted); }

  /* ── Gallery controls (search + sort) ── */
  .kb-gallery-controls {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    margin: 0.5rem 0 0.35rem;
  }
  .kb-search {
    flex: 1;
    min-width: 0;
    font-size: 0.7rem;
    padding: 0.35rem 0.6rem;
    border-radius: 6px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--fg);
  }
  .kb-search:focus { outline: none; border-color: var(--accent); }
  .kb-sort { display: flex; gap: 0.2rem; flex-shrink: 0; }
  .kb-sort-btn {
    font-size: 0.6rem;
    padding: 0.3rem 0.5rem;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }
  .kb-sort-btn:hover { border-color: var(--accent); color: var(--fg); }
  .kb-sort-btn.active {
    border-color: var(--accent);
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 10%, transparent);
  }
  .kb-hidden-note {
    font-size: 0.6rem;
    color: var(--muted);
    margin: 0 0 0.35rem;
  }
  .kb-entry-size { font-size: 0.6rem; color: var(--muted); }
  /* A graph with no recorded size has never been opened. Say that, rather than "0 facts" —
     which would be a claim about its contents that we have not actually checked. */
  .kb-entry-size.muted-size { opacity: 0.6; font-style: italic; }
  .kb-entry-date { font-size: 0.58rem; color: var(--muted-2); }
  .kb-entry-desc {
    font-size: 0.7rem; color: var(--muted); margin-top: 0.15rem;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }

  .kb-rename-input {
    font-size: 0.85rem; font-weight: 600; padding: 0.1rem 0.3rem;
    background: var(--surface-2); border: 1px solid var(--accent);
    border-radius: 4px; color: var(--ink); outline: none;
    width: 100%;
  }

  .kb-entry-actions { display: flex; gap: 0.3rem; align-items: center; flex-shrink: 0; }
  .mobile-action-label { display: none; }
  .current-badge {
    font-size: 0.6rem; text-transform: uppercase; letter-spacing: 0.1em;
    color: var(--accent); border: 1px solid var(--accent); border-radius: 4px;
    padding: 0.1rem 0.4rem;
  }

  .sm-link {
    font-family: var(--font-mono); font-size: 0.72rem;
    padding: 0.25rem 0.5rem; border-radius: var(--rad-sm);
    background: var(--surface-2); border: 1px solid var(--line);
    color: var(--muted); text-decoration: none;
    transition: color 0.15s, border-color 0.15s;
  }
  .sm-link:hover { color: var(--accent); border-color: var(--accent); }

  .compare-toggle {
    font-size: 0.85rem; padding: 0.2rem 0.4rem;
    background: var(--surface-2); border: 1px solid var(--line);
    color: var(--muted); cursor: pointer;
    transition: color 0.15s, border-color 0.15s;
    border-radius: var(--rad-sm);
  }
  .compare-toggle:hover:not(:disabled) { color: var(--data); border-color: var(--data); }
  .compare-toggle.active { color: var(--data); border-color: var(--data); background: var(--data-soft); }
  .compare-toggle:disabled { opacity: 0.3; cursor: not-allowed; }

  .section-head-actions { display: flex; gap: 0.35rem; align-items: center; }

  .new-kb-form {
    display: flex; gap: 0.4rem; margin-bottom: 0.6rem; flex-wrap: wrap;
  }
  .new-kb-form input { flex: 1; min-width: 160px; }

  /* ── Drive section ── */
  .drive-section {
    border-top: 1px solid var(--line);
    padding-top: 0.75rem;
    margin-top: 0.5rem;
  }
  .open-graph-label {
    font-size: 0.75rem;
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    padding: 0.3rem 0.6rem;
    cursor: pointer;
    color: var(--muted);
  }
  .open-graph-label:hover { color: var(--accent); border-color: var(--accent); }
  .open-graph-label input { display: none; }

  .drive-head {
    display: flex; align-items: center; justify-content: space-between;
    margin-bottom: 0.5rem;
  }
  .hint-link { font-size: 0.72rem; color: var(--accent); text-decoration: none; }
  .hint-link:hover { text-decoration: underline; }

  .drive-list { display: flex; flex-direction: column; gap: 0.35rem; }
  .drive-file {
    display: flex; align-items: center; justify-content: space-between;
    background: var(--surface); border: 1px solid var(--line);
    border-radius: var(--rad-sm); padding: 0.5rem 0.75rem;
  }
  .drive-file a { text-decoration: none; }
  .drive-file-meta { display: flex; flex-direction: column; gap: 0.1rem; }
  .drive-file-name { font-size: 0.82rem; }
  .drive-file-date { font-size: 0.62rem; color: var(--muted); }

  .err { color: var(--danger); font-size: 0.78rem; margin: 0; }
  .hint { color: var(--muted); font-size: 0.78rem; margin: 0.3rem 0 0; }

  .row { display: flex; flex-wrap: wrap; gap: 0.5rem; }

  .split-row { display: flex; gap: 0.5rem; margin-top: 0.5rem; align-items: center; }
  .split-row input { flex: 1; }

  .nav-cta {
    font-size: 0.72rem; color: var(--accent); text-decoration: none;
    padding: 0.2rem 0.5rem; border: 1px solid var(--line); border-radius: var(--rad-sm);
  }
  .nav-cta:hover { border-color: var(--accent); background: var(--accent-soft); }

  /* ── Story editor ── */
  .story-editor {
    display: flex; flex-direction: column; gap: 0.7rem;
    background: var(--surface); border: 1px solid var(--line);
    border-radius: var(--rad); padding: 1rem;
  }
  .story-step-card {
    display: flex; flex-direction: column; gap: 0.4rem;
    background: var(--surface-2); border: 1px solid var(--line);
    border-radius: var(--rad-sm); padding: 0.7rem 0.85rem;
  }
  .story-step-head {
    display: flex; align-items: center; gap: 0.5rem;
  }
  .story-step-num {
    font-size: 0.65rem; color: var(--accent); font-weight: 700;
    min-width: 1.2rem; text-align: center;
  }
  .story-step-title {
    flex: 1; font-size: 0.88rem; font-weight: 600;
    background: none; border: none; outline: none; color: var(--ink);
    padding: 0; border-bottom: 1px solid transparent;
  }
  .story-step-title:focus { border-bottom-color: var(--accent); }
  .story-step-title::placeholder { color: var(--muted); font-weight: 400; }
  .story-step-actions { display: flex; gap: 0.2rem; flex-shrink: 0; }
  .story-step-content {
    width: 100%; resize: vertical; font-size: 0.8rem;
    background: none; border: none; outline: none;
    border-bottom: 1px solid transparent;
    color: var(--ink-2); font-family: inherit; line-height: 1.5;
    padding: 0; min-height: 2.5rem;
  }
  .story-step-content:focus { border-bottom-color: var(--line); }
  .story-step-content::placeholder { color: var(--muted); }
  .story-step-highlights {
    font-size: 0.68rem; color: var(--muted);
    background: none; border: none; outline: none;
    border-bottom: 1px solid transparent; padding: 0;
  }
  .story-step-highlights:focus { border-bottom-color: var(--line); color: var(--data); }
  .story-step-highlights::placeholder { color: var(--muted); }
  .story-actions {
    display: flex; gap: 0.5rem; justify-content: space-between; align-items: center;
  }
  .story-preview {
    display: flex; flex-wrap: wrap; gap: 0.35rem;
  }
  .story-chip {
    font-size: 0.68rem; padding: 0.18rem 0.55rem; border-radius: 999px;
    background: var(--surface-2); border: 1px solid var(--line); color: var(--muted);
  }

  /* ── Currents editor (F29.3) — ocean/whale accent for pod chrome ── */
  .currents-editor {
    display: flex; flex-direction: column; gap: 0.7rem;
    background: var(--surface); border: 1px solid var(--line);
    border-radius: var(--rad); padding: 1rem;
  }
  .currents-field { display: flex; flex-direction: column; gap: 0.35rem; }
  .currents-field input[type="text"] { width: 100%; }
  .currents-label {
    font-size: 0.68rem; color: var(--muted); text-transform: lowercase; letter-spacing: 0.03em;
  }
  .chip-row { display: flex; flex-wrap: wrap; gap: 0.35rem; }
  .currents-list { display: flex; flex-direction: column; gap: 0.6rem; }
  .current-card {
    display: flex; flex-direction: column; gap: 0.4rem;
    background: var(--surface-2); border: 1px solid var(--line);
    border-radius: var(--rad-sm); padding: 0.7rem 0.85rem;
  }
  .current-card-row { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
  .current-label {
    flex: 1; min-width: 100px; font-size: 0.85rem; font-weight: 600;
    background: none; border: none; outline: none; color: var(--ink);
    padding: 0; border-bottom: 1px solid transparent;
  }
  .current-label:focus { border-bottom-color: #38bdf8; }
  .current-label::placeholder { color: var(--muted); font-weight: 400; }
  .current-kind {
    font-size: 0.68rem; padding: 0.2rem 0.4rem; border-radius: var(--rad-sm);
    background: var(--surface); border: 1px solid var(--line); color: var(--ink-2);
  }
  .current-source {
    width: 100%; font-size: 0.75rem; color: var(--ink-2);
    background: none; border: none; outline: none;
    border-bottom: 1px solid transparent; padding: 0;
  }
  .current-source:focus { border-bottom-color: var(--line); }
  .current-source::placeholder { color: var(--muted); }
  .current-cadence { width: 4.5rem; font-size: 0.75rem; }
  .currents-slug { font-size: 0.62rem; color: var(--muted); margin-left: auto; }
  .enabled-chip.active { background: #38bdf822; border-color: #38bdf8; color: #38bdf8; }

  /* ── Local files card ── */
  .files-card {
    background: var(--surface); border: 1px solid var(--line);
    border-radius: var(--rad); padding: 0.85rem 1rem;
    display: flex; flex-direction: column; gap: 0.5rem;
    margin-top: 0.5rem;
  }
  .files-row {
    display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap;
  }
  .files-indent { padding-left: 1.2rem; }
  .files-sub {
    display: flex; flex-direction: column; gap: 0.35rem;
    border-left: 2px solid var(--line); margin-left: 0.5rem; padding-left: 0.5rem;
  }
  .files-label {
    font-size: 0.65rem; text-transform: uppercase; letter-spacing: 0.1em;
    color: var(--muted); min-width: 8rem; flex-shrink: 0;
  }
  .files-value { font-size: 0.72rem; color: var(--ink-2); }
  .files-connected { color: var(--data); }
  .files-disconnected { color: var(--accent); }
  .files-na { color: var(--muted); font-style: italic; }
  .files-msg { font-size: 0.72rem; color: var(--accent); margin: 0; padding-left: 1.2rem; }

  .empty-card {
    background: var(--surface); border: 1px solid var(--line); border-radius: var(--rad);
    padding: 2rem 1rem; text-align: center; color: var(--muted); font-size: 0.85rem;
  }
  .empty-card a { color: var(--accent); }

  .report {
    padding: 0.6rem; background: var(--surface); border: 1px solid var(--line);
    border-radius: var(--rad-sm); color: var(--data); font-size: 0.75rem;
    white-space: pre-wrap; margin: 0;
  }

  button.sm { padding: 0.25rem 0.6rem; font-size: 0.75rem; }
  button.ghost.sm { padding: 0.2rem 0.5rem; font-size: 0.72rem; }

  /* ── Mobile / narrow tablet ── */
  @media (max-width: 640px) {
    .kb-entry {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      align-items: stretch;
      gap: 0.7rem;
      padding: 0.75rem;
    }
    .kb-entry-left {
      display: grid;
      grid-template-columns: 72px 44px minmax(0, 1fr);
      align-items: start;
      gap: 0.45rem;
      width: 100%;
    }
    .bookmark-btn {
      display: inline-grid;
      place-items: center;
      width: 44px;
      height: 44px;
      padding: 0;
    }
    .kb-entry-meta { width: 100%; overflow: hidden; }
    .kb-entry-name { line-height: 1.35; }
    .kb-entry-sub {
      flex-wrap: wrap;
      gap: 0.2rem 0.4rem;
      min-width: 0;
    }
    .kb-entry-id {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .kb-entry-desc {
      white-space: normal;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }
    .kb-entry-actions {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.4rem;
      width: 100%;
      padding-top: 0.65rem;
      border-top: 1px solid var(--line);
    }
    .kb-entry-actions > button,
    .kb-entry-actions > .sm-link {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 0;
      min-height: 44px;
      padding: 0.55rem 0.4rem;
      white-space: nowrap;
    }
    .kb-switch-action,
    .current-badge {
      grid-column: 1 / -1;
    }
    .current-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 32px;
    }
    .kb-entry.current .compare-toggle { grid-column: 1 / -1; }
    .compare-toggle { gap: 0.3rem; }
    .desktop-action-label { display: none; }
    .mobile-action-label { display: inline; }

    .new-kb-form { flex-direction: column; }
    .new-kb-form input { min-width: 0; }
    .section-head-actions { flex-wrap: wrap; }
    /* F36: kb view tabs (all / bookmarked) are primary controls — 44px tap target
       on touch (were ~26px). Matches the NavBar/Sheet min-height:44px convention. */
    .kb-tab { min-height: 44px; }

    /* Archive rows stack like the parent card on narrow screens, and their controls carry the
       same 44px touch minimum — a nested row is not an excuse for a smaller target. */
    .kb-archive-row {
      flex-direction: column;
      align-items: stretch;
      gap: 0.5rem;
      margin-left: 0.75rem;
      padding: 0.6rem 0.75rem;
    }
    .kb-archive-left { flex-wrap: wrap; gap: 0.2rem 0.4rem; }
    .kb-archive-name { white-space: normal; }
    .kb-archive-actions {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.4rem;
      width: 100%;
    }
    .kb-archive-actions > button,
    .kb-archive-actions > .sm-link {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 0;
      min-height: 44px;
      padding: 0.55rem 0.4rem;
      white-space: nowrap;
    }
    .kb-archive-actions > .current-badge { grid-column: 1 / -1; }
  }
  .attest { margin-top: 0.5rem; } .attest summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; } .attest label { display: grid; gap: 0.3rem; max-width: 40rem; margin: 0.6rem 0; line-height: 1.5; } .attest input[type='text'] { min-height: 44px; } .attest .tick { grid-template-columns: 24px 1fr; align-items: start; gap: 0.7rem; } .attest .tick input { width: 22px; height: 22px; margin: 0; }
</style>
