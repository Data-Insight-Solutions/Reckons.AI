<script lang="ts">
  import '$lib/styles/global.css';
  // Tailwind v4 utilities for shadcn-svelte components only — imported WITHOUT
  // preflight so global.css base styles are untouched (see tailwind.css header).
  import '$lib/styles/tailwind.css';
  import { settings as tripleCheckSettings } from '$lib/stores/settings.svelte';
  import { startTripleCheck } from '$lib/stores/triple-check.svelte';
  import { onMount } from 'svelte';
  import { page } from '$app/state';

  import NavBar from '$lib/components/NavBar.svelte';
  import ManualLLMModal from '$lib/components/ManualLLMModal.svelte';
  import { loadAll, loaded, startKbLiveSync, statements } from '$lib/stores/kb.svelte';
  import { loadSettings, settingsLoaded } from '$lib/stores/settings.svelte';
  import { loadTurtleSettings } from '$lib/stores/turtle-settings.svelte';
  import { startScheduler } from '$lib/stores/auto-analyze.svelte';
  import { initExtensionBridge } from '$lib/extension-bridge';
  import { shellyChatOpen, setShellyChatOpen, shellyOpenMessage, shellyOpenTab, clearShellyOpen, exploreOpen, stopExplore, activeStoryId, stopStory } from '$lib/stores/shelly-bridge.svelte';
  import { officialKbActive, deactivateOfficialKb } from '$lib/stores/official-kb.svelte';
  import { warmWasm } from '$lib/stores/wasm-status.svelte';
  import { settings } from '$lib/stores/settings.svelte';
  import { loadGlbOverrides } from '$lib/stores/glb-overrides.svelte';
  import { loadGifOverrides } from '$lib/stores/gif-overrides.svelte';
  import { loadIcon2dOverrides } from '$lib/stores/icon2d-overrides.svelte';
  import { loadWorkspace, drainAndImportPending, workspaceState, supportsWorkspace } from '$lib/stores/workspace.svelte';
  import { pushNotification } from '$lib/stores/notifications.svelte';
  import { confirmedStatements } from '$lib/stores/kb.svelte';
  import { updateSettings } from '$lib/stores/settings.svelte';
  import { getCurrentKbId, registerStableId, ensureKbRegistered, isUnresolvedKbParam } from '$lib/storage/kb-registry';
  import { getOrCreateStableId } from '$lib/storage/kb-fingerprint';
  import { Tooltip } from 'bits-ui';
  import NotificationStack from '$lib/components/NotificationStack.svelte';
  import DownloadConsentDialog from '$lib/components/DownloadConsentDialog.svelte';
  import ArchiveReferenceDialog from '$lib/components/ArchiveReferenceDialog.svelte';
  import FeedbackDialog from '$lib/components/FeedbackDialog.svelte';
  import RunnerConnectDialog from '$lib/components/RunnerConnectDialog.svelte';
  import { runnerPopup } from '$lib/stores/runner-popup.svelte';
  import { initDownloadConsent } from '$lib/stores/download-consent.svelte';
  import { initOllamaModelNotice } from '$lib/stores/ollama-model-notice';
  import { initViewport } from '$lib/stores/viewport.svelte';
  import { readCurrentsSettings } from '$lib/rdf/currents';
  import { startCurrentsPolling } from '$lib/integrations/n8n/currents-poll';

  let { children } = $props();
  let error = $state<string | null>(null);
  let forceShow = $state(false);
  // Client-only readiness prevents an SSR process's module-level store state from exposing route
  // controls before this browser has loaded its own IndexedDB state.
  let clientReady = $state(false);
  $effect(() => {
    if (!clientReady || !settingsLoaded() || officialKbActive() || !tripleCheckSettings().tripleCheckEnabled || tripleCheckSettings().byHandMode) return;
    return startTripleCheck();
  });

  // Document/form routes scroll inside a viewport that ends above the fixed
  // mobile nav. Full-bleed graph/workspace routes keep owning the viewport.
  const reservedNavRoutes = ['/notes', '/ingest', '/kb', '/settings', '/reckoning', '/analyze', '/compare', '/about', '/interact', '/book', '/meme', '/studio'];
  const usesReservedNavShell = $derived(
    reservedNavRoutes.some((route) => page.url.pathname === route || page.url.pathname.startsWith(`${route}/`))
  );

  // Track viewport (breakpoint + coarse pointer) app-wide for responsive
  // behaviour (F36). Client-only; the returned teardown removes matchMedia
  // listeners on destroy.
  $effect(() => initViewport());

  // IndexedDB is shared by same-origin tabs; mirror committed source/fact changes into this
  // tab's reactive store for as long as the app layout is mounted.
  $effect(() => startKbLiveSync());

  // A primitive signature avoids restarting the poll when an unrelated fact arrives. Saved
  // definition edits do restart it immediately; teardown cancels the previous network requests.
  const currentsDefinitions = $derived(JSON.stringify(readCurrentsSettings(statements()).currents));
  $effect(() => {
    if (!clientReady || !loaded() || !settingsLoaded() || officialKbActive()) return;
    const s = settings();
    return startCurrentsPolling({
      enabled: s.n8nCurrentsEnabled === true,
      baseUrl: s.n8nBaseUrl,
      graphStableId: s.kbStableId,
      currents: JSON.parse(currentsDefinitions),
    }, {
      report: (error) => pushNotification({
        id: 'currents-delivery-error', type: 'warn', title: 'Currents could not sync',
        body: `${error instanceof Error ? error.message : String(error)} Check the n8n workflow, server access and this build's connection policy in Integrations. Retrying in a few minutes.`,
        action: { label: 'Set up n8n', href: '/settings#s-n8n' },
      }),
    });
  });

  // Apply UI scale as root font-size whenever it changes
  const UI_SCALE_PX: Record<string, string> = { sm: '14px', md: '16px', lg: '18px' };
  $effect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.style.fontSize = UI_SCALE_PX[settings().uiScale ?? 'md'];
    }
  });

  onMount(async () => {
    // Register download consent handlers before any model loading can occur
    initDownloadConsent();
    // Before any Ollama call: a chosen model that is not installed must never be swapped silently
    initOllamaModelNotice();

    // Load in background; show UI immediately for testing
    Promise.all([loadAll(), loadSettings(), loadTurtleSettings(), loadGlbOverrides(), loadGifOverrides(), loadIcon2dOverrides()]).then(async () => {
      clientReady = true;
      startScheduler();
      initExtensionBridge();

      /*
       * A GRAPH SOMEONE HANDED YOU MAY CONTAIN A GUIDED WALK, and nothing said so. Story steps live
       * in the graph as story:Step triples and surface only inside one tab of the Shelly panel, so
       * a reader with no reason to open that panel gets a node cloud and their own guesswork
       * instead of the author's ordered route through their own subject.
       *
       * Fires at most once per graph (the id carries the KB id, oneTime persists the dismissal),
       * and stays silent for a graph with fewer than two steps.
       */
      const { promptStoryIfPresent } = await import('$lib/stores/story-prompt.svelte');
      const { getCurrentKbId } = await import('$lib/storage/kb-registry');
      // ?story starts the story outright (F261); otherwise the one-time notice offers it.
      // F304: &autoplay=1 (or true) also starts it advancing on its pace — the muted showcase walk.
      const { startStoryFromLink } = await import('$lib/stores/story-prompt.svelte');
      const linkParams = new URL(window.location.href).searchParams;
      if (!startStoryFromLink(statements(), linkParams.get('story'), linkParams.get('step'), linkParams.get('autoplay'))) {
        promptStoryIfPresent(statements(), getCurrentKbId());
      }
      // Apply embedding model from settings
      const { setEmbeddingModel } = await import('$lib/embed');
      const s = settings();
      if (s.embeddingModel) setEmbeddingModel(s.embeddingModel);
      if (s.byHandMode) { /* nothing to warm: no model runs in this space (F333.1) */ }
      else if (s.chatBackend === 'wasm' || (!s.chatBackend && s.preferredBackend === 'wasm')) {
        // Only warm eagerly when the model is ALREADY cached (instant, no prompt).
        // On a fresh origin the model isn't cached, so warming here would pop a
        // large-model download modal on the landing page. Defer that download to
        // first chat use (ensureWasmReady in the generate path), where the prompt
        // has proper context.
        const wasmRepo = s.wasmModel || 'onnx-community/Qwen2.5-0.5B-Instruct';
        const { inspectModelCache } = await import('$lib/integrations/llm/model-cache');
        const isCached = (await inspectModelCache()).some(
          (m) => m.complete && m.manifest.repo === wasmRepo
        );
        if (isCached) warmWasm(s.wasmModel || undefined);
      }
      // Prefer-local routing: warm the Ollama reachability cache so the first
      // sync provider resolution (chat) already knows whether to redirect.
      if (s.preferLocal && !s.byHandMode) {
        const { ollamaReachable } = await import('$lib/integrations/llm/prefer-local');
        void ollamaReachable(s.ollamaBaseUrl);
      }
      // Kokoro TTS: only warm up eagerly if model is already cached (instant).
      // First-time download (~87MB) is deferred until TTS is actually needed.
      // Register current KB in the registry with its stable ID (for KB Leap navigation)
      {
        const dbName = getCurrentKbId();
        const s = settings();
        const stableId = await getOrCreateStableId(
          s.kbStableId,
          (newId) => updateSettings({ kbStableId: newId })
        );
        // A `?kb=` naming a graph this browser does not have now lands on the default graph rather
        // than minting an empty one. Say so — silently showing a different graph than the link
        // asked for is how the wrong graph gets reviewed, and edited.
        const requested = new URL(window.location.href).searchParams.get('kb');
        if (requested && isUnresolvedKbParam(requested)) {
          console.warn(
            `[graph] no graph named "${requested}" in this browser — showing the default graph. ` +
            `Link the workspace folder and sync first, then reopen the link.`,
          );
          // THE CONSOLE WARNING WAS NOT ENOUGH (Matt, 2026-12-27: "These spaces aren't opening on
          // localhost...?"). A link that lands on a different graph than it names is the one failure
          // a person cannot diagnose from the page in front of them: nothing looks broken. Say it on
          // the page, with the action that fixes it. One notification per requested name, so a
          // bookmark shared between two unresolved graphs does not overwrite its own message.
          pushNotification({
            id: `unresolved-kb-${requested}`,
            type: 'warn',
            title: `No space named "${requested}" in this browser`,
            body: 'Your default space is showing instead. To open the one this link names, link the workspace folder that '
              + 'holds it, let it sync, then open the link again. Each browser, and each web address, keeps its own list.',
            action: { label: 'Link a folder', href: '/kb#local-folder-sync' },
            oneTime: true,
          });
        }
        // Ensure THIS graph is in the registry. The previous call was createKb(), which mints a
        // fresh `kbase_<timestamp>` id instead of registering dbName — so opening `?kb=roadmap`
        // added a phantom entry for a graph nobody was looking at, on every load, and the
        // registerStableId below then found no entry for dbName and silently did nothing.
        ensureKbRegistered(dbName, s.kbTitle || dbName);
        registerStableId(dbName, stableId, confirmedStatements().length);
      }

      // Reconnect workspace and drain any pending triples written by the MCP server
      await loadWorkspace();
      // Restore a previously-linked Google Drive sync folder (F56).
      import('$lib/stores/drive-sync.svelte').then((m) => m.loadDriveFolder());
      await drainAndImportPending();
      // Nudge: suggest linking a local folder once the user has some data
      if (supportsWorkspace() && workspaceState() === 'none' && confirmedStatements().length >= 10) {
        pushNotification({
          id: 'setup-local-folder',
          type: 'info',
          title: 'Protect your graph',
          body: 'Link a local folder so your graphs are backed up to disk and survive browser cache clears.',
          action: { label: 'Set up folder', href: '/kb#local-folder-sync' },
          oneTime: true,
        });
      }

      // Handle ?indico= query param — save to settings on any page
      const indicoParam = new URL(window.location.href).searchParams.get('indico');
      if (indicoParam?.trim()) {
        await updateSettings({ indicoServerUrl: indicoParam.trim() });
      }

      // Auto-refresh sources on KB open (if enabled)
      {
        const { refreshOnOpen, startAutoRefreshScheduler } = await import('$lib/stores/source-refresh');
        refreshOnOpen().then(results => {
          const refreshed = results.filter(r => r.status === 'refreshed');
          if (refreshed.length > 0) {
            pushNotification({
              id: 'auto-refresh',
              type: 'info',
              title: `Refreshed ${refreshed.length} source${refreshed.length > 1 ? 's' : ''}`,
              body: refreshed.map(r => r.title).join(', '),
              action: { label: 'Review', href: '/review' },
            });
          }
        }).catch(e => console.warn('[auto-refresh] Failed:', e));
        startAutoRefreshScheduler();
      }
    }).catch(e => {
      error = e instanceof Error ? e.message : String(e);
      console.error('Store initialization error:', e);
      // Initialization failed, so reveal the route together with the actionable error instead of
      // leaving the user on a permanent loading screen.
      clientReady = true;
      forceShow = true;
    });
    // Fail open only after a genuine startup timeout. Showing route controls after 100 ms used to
    // make them interactive before IndexedDB/settings had loaded; on slower browsers the loaded
    // state then replaced those controls and discarded text a person had already entered.
    setTimeout(() => { forceShow = true; }, 8_000);
  });
</script>

<Tooltip.Provider delayDuration={300}>

<a href="#main-content" class="skip-link">Skip to content</a>

<div class="bg"></div>

<main id="main-content" class:reserved-nav-shell={usesReservedNavShell}>
  {#if clientReady && loaded() && settingsLoaded() || forceShow}
    {@render children()}
    {#if error}
      <div style="position: fixed; bottom: 1rem; left: 1rem; right: 1rem; background: var(--surface); border: 1px solid var(--danger); padding: 1rem; border-radius: var(--rad); font-size: 0.75rem; color: var(--danger);">
        Store error: {error}
      </div>
    {/if}
  {:else}
    <div class="boot">
      <img src="/svg/logo-text.svg" alt="Reckons.AI" class="boot-logo" />
      <span class="boot-loading">loading…</span>
      {#if error}
        <p class="mono" style="color: var(--danger); margin-top: 1rem; font-size: 0.75rem;">{error}</p>
      {/if}
    </div>
  {/if}
</main>

{#if officialKbActive()}
  <div class="official-kb-banner">
    <span class="official-kb-label">Viewing: <strong>Official Docs Graph</strong> (read-only)</span>
    <button class="official-kb-back" onclick={() => deactivateOfficialKb()}>back to my graph</button>
  </div>
{/if}

<NavBar />

<ManualLLMModal />
<NotificationStack />
<DownloadConsentDialog />
<ArchiveReferenceDialog />
<FeedbackDialog />
<RunnerConnectDialog bind:open={runnerPopup.open} />

{#if shellyChatOpen()}
  {#await import('$lib/components/TurtleChatPanel.svelte') then chatModule}
    {@const TurtleChatPanel = chatModule.default}
    <TurtleChatPanel
      initialMessage={shellyOpenMessage()}
      exploreMode={exploreOpen()}
      storyId={activeStoryId()}
      openTab={shellyOpenTab()}
      onclose={() => { setShellyChatOpen(false); stopExplore(); stopStory(); clearShellyOpen(); }}
    />
  {/await}
{/if}

</Tooltip.Provider>

<style>
  .bg {
    position: fixed;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    background: var(--bg);
    overflow: hidden;
  }

  /* ── Soft rolling wave layers ──────────────────────────────────── */
  .bg::before,
  .bg::after {
    content: '';
    position: absolute;
    inset: -50%;
    width: 200%;
    height: 200%;
    pointer-events: none;
  }

  .bg::before {
    background:
      radial-gradient(ellipse 60% 40% at 20% 50%, rgba(26, 155, 142, 0.07) 0%, transparent 70%),
      radial-gradient(ellipse 50% 60% at 80% 30%, rgba(107, 67, 153, 0.05) 0%, transparent 70%),
      radial-gradient(ellipse 70% 35% at 50% 80%, rgba(26, 155, 142, 0.04) 0%, transparent 60%);
    animation: wave-drift 28s ease-in-out infinite alternate;
  }

  .bg::after {
    background:
      radial-gradient(ellipse 55% 45% at 70% 60%, rgba(26, 155, 142, 0.06) 0%, transparent 65%),
      radial-gradient(ellipse 45% 55% at 30% 40%, rgba(107, 67, 153, 0.04) 0%, transparent 65%),
      radial-gradient(ellipse 65% 30% at 60% 20%, rgba(26, 155, 142, 0.03) 0%, transparent 55%);
    animation: wave-drift-alt 34s ease-in-out infinite alternate;
  }

  @keyframes wave-drift {
    0%   { transform: translate(0%, 0%)     rotate(0deg)   scale(1); }
    25%  { transform: translate(3%, -2%)    rotate(0.5deg) scale(1.02); }
    50%  { transform: translate(-2%, 3%)    rotate(-0.3deg) scale(0.98); }
    75%  { transform: translate(1%, -1%)    rotate(0.2deg) scale(1.01); }
    100% { transform: translate(-3%, 2%)    rotate(-0.5deg) scale(1); }
  }

  @keyframes wave-drift-alt {
    0%   { transform: translate(0%, 0%)     rotate(0deg)    scale(1); }
    33%  { transform: translate(-4%, 2%)    rotate(-0.4deg) scale(1.03); }
    66%  { transform: translate(2%, -3%)    rotate(0.3deg)  scale(0.97); }
    100% { transform: translate(-1%, 1%)    rotate(-0.2deg) scale(1.01); }
  }

  /* Reduce motion for accessibility + save battery on mobile */
  @media (prefers-reduced-motion: reduce) {
    .bg::before, .bg::after { animation: none; }
  }
  main {
    position: relative;
    max-width: 720px;
    margin: 0 auto;
    padding: 2rem 1.1rem var(--app-nav-clearance);
    min-height: 100dvh;
    scroll-padding-bottom: var(--app-nav-clearance);
  }
  @media (max-width: 500px) {
    main {
      padding: 1rem 0.6rem var(--app-nav-clearance);
    }
  }
  @media (max-width: 640px) {
    main.reserved-nav-shell {
      height: calc(100dvh - var(--app-nav-clearance));
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior-y: contain;
      -webkit-overflow-scrolling: touch;
      padding-bottom: 1rem;
      scroll-padding-bottom: 1rem;
    }
  }
  .boot {
    padding-top: 30vh;
    text-align: center;
    color: var(--muted);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
  }
  .boot-logo {
    width: clamp(180px, 50vw, 320px);
    height: auto;
  }
  .boot-loading {
    font-family: var(--font-display);
    font-size: 1.05rem;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .official-kb-banner {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    z-index: 450;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    padding: 0.4rem 1rem;
    background: rgba(26, 155, 142, 0.12);
    backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--accent);
    font-size: 0.75rem;
    color: var(--accent);
  }
  .official-kb-label {
    font-family: var(--font-mono);
  }
  .official-kb-back {
    padding: 0.2rem 0.6rem;
    border-radius: 999px;
    border: 1px solid var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
    font-family: var(--font-mono);
    font-size: 0.68rem;
    cursor: pointer;
    transition: background 0.12s;
  }
  .official-kb-back:hover {
    background: var(--accent);
    color: #fff;
  }
</style>
