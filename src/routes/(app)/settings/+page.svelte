<script lang="ts">
  import { DEFAULT_GEMINI_MODEL } from '$lib/integrations/llm/cloud-models';
  import SettingsHeader from '$lib/components/SettingsHeader.svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { movedSetting } from '$lib/plugins/moved-settings';
  import SigningKeyCard from '$lib/components/SigningKeyCard.svelte';
  import { aiOn, settings, updateSettings } from '$lib/stores/settings.svelte';
  import { resolveCompareColors, DEFAULT_COMPARE_COLORS } from '$lib/rdf/compare-venn';
  import { startAutoRefreshScheduler } from '$lib/stores/source-refresh';
  import { copyText } from '$lib/utils/clipboard';
  import {
    exportKBClean, exportKBFull,
    exportPendingPreview, exportChangelog,
    exportSettingsProfile, parseSettingsProfile, buildSettingsProfileJson,
    isAutoSaveSupported, hasAutoSaveFile, getAutoSaveFileName,
    pickAutoSaveFile, clearAutoSaveFile
  } from '$lib/storage/backup';
  import { writeToWorkspace, readFromWorkspace } from '$lib/stores/workspace.svelte';
  import { DEFAULT_HIGHLIGHT_SETTINGS } from '../../../extension/types';
  import { statements } from '$lib/stores/kb.svelte';
  import {
    getOrCreateStableId, formatStableId,
    computeContentHash, formatContentHash
  } from '$lib/storage/kb-fingerprint';
  import { onMount } from 'svelte';
  import Select from '$lib/components/ui/Select.svelte';
  import { Dialog } from 'bits-ui';
  import { DEFAULT_SETTINGS, getSettings, getUserDefaults, saveUserDefaults, clearUserDefaults, type SettingsRecord } from '$lib/storage/db';
  import { previewModeFrom, legacyFlagsFor, PREVIEW_MODES, PREVIEW_MODE_LABELS, PREVIEW_MODE_HINTS } from '$lib/storage/preview-mode';
  import {
    workspaceName, workspaceState, supportsWorkspace,
    pickWorkspace, reconnectWorkspace, clearWorkspace, loadWorkspace,
    syncAllKbs, listKbFolders, lastSyncTime, syncedKbCount,
    importKbsFromWorkspace
  } from '$lib/stores/workspace.svelte';

  $effect(() => { const to = movedSetting(page.url.pathname, page.url.hash); if (to) void goto(to, { replace: true }); });

  /** Effective preview mode, migrated from the legacy booleans when unset. */
  const previewMode = $derived(previewModeFrom(settings()));

  let uiScale = $state<'sm' | 'md' | 'lg'>(settings().uiScale ?? 'md');
  let nodeLabelFontSize = $state(settings().nodeLabelFontSize ?? 14);
  let prefer2D = $state(settings().prefer2D ?? false);

  async function saveDisplaySettings() {
    await updateSettings({ uiScale, nodeLabelFontSize, prefer2D });
  }

  // F306.2: the three compare-layout colours. Reverting writes nothing back, so the defaults in
  // rdf/compare-venn.ts stay the one place the default values come from.
  let compareColors = $state(resolveCompareColors(settings().compareColors));
  const COMPARE_COLOR_ROWS = [
    { key: 'a', label: 'only in the first' },
    { key: 'b', label: 'only in the second' },
    { key: 'shared', label: 'in both' },
  ] as const;
  async function saveCompareColors() { await updateSettings({ compareColors: { ...compareColors } }); }
  async function revertCompareColors() {
    compareColors = { ...DEFAULT_COMPARE_COLORS };
    await updateSettings({ compareColors: undefined });
  }

  async function save() {
    await updateSettings({
      extensionHighlight: {
        conflictColor:   hlConflictColor,
        reinforceColor:  hlReinforceColor,
        newColor:        hlNewColor,
        saturation:      hlSaturation,
        labelFontFamily: hlFontFamily,
        labelFontSize:   hlFontSize,
        labelHoverScale: hlHoverScale / 100,
      },
    });
  }

  onMount(async () => {
    const id = await getOrCreateStableId(
      settings().kbStableId,
      (newId) => updateSettings({ kbStableId: newId })
    );
    stableId = id;

    await loadWorkspace();
  });

  // KB Identity
  let stableId = $state(settings().kbStableId ?? '');
  let contentHash = $state('');
  let hashLoading = $state(false);
  let copied = $state<'id' | 'hash' | null>(null);

  async function refreshHash() {
    hashLoading = true;
    contentHash = await computeContentHash(statements());
    hashLoading = false;
  }

  async function copyToClipboard(text: string, which: 'id' | 'hash') {
    // copyText never throws (falls back on insecure contexts / blocked clipboard) — the button-crawl
    // caught this awaiting navigator.clipboard.writeText unguarded and crashing on permission denied.
    if (await copyText(text)) {
      copied = which;
      setTimeout(() => { copied = null; }, 1800);
    }
  }

  // Extension highlight settings
  const _hl = { ...DEFAULT_HIGHLIGHT_SETTINGS, ...(settings().extensionHighlight ?? {}) };
  let hlConflictColor  = $state(_hl.conflictColor);
  let hlReinforceColor = $state(_hl.reinforceColor);
  let hlNewColor       = $state(_hl.newColor);
  let hlSaturation     = $state(_hl.saturation);
  let hlFontFamily     = $state(_hl.labelFontFamily);
  let hlFontSize       = $state(_hl.labelFontSize);
  let hlHoverScale     = $state(Math.round(_hl.labelHoverScale * 100));

  let backupLoading = $state(false);
  let exportingFull = $state(false);
  let exportingPending = $state(false);
  let exportingChangelog = $state(false);
  let autoSaveLinked = $state(hasAutoSaveFile());
  let autoSaveFileName = $state(getAutoSaveFileName());

  async function handleBackup() {
    backupLoading = true;
    try { await exportKBClean(); } catch (e) { console.error('Backup failed:', e); } finally { backupLoading = false; }
  }

  async function handleExportFull() {
    exportingFull = true;
    try { await exportKBFull(); } catch (e) { console.error(e); } finally { exportingFull = false; }
  }

  async function handleExportPending() {
    exportingPending = true;
    try { await exportPendingPreview(); } catch (e) { console.error(e); } finally { exportingPending = false; }
  }

  async function handleExportChangelog() {
    exportingChangelog = true;
    try { await exportChangelog(); } catch (e) { console.error(e); } finally { exportingChangelog = false; }
  }


  async function handlePickAutoSave() {
    const ok = await pickAutoSaveFile();
    if (ok) {
      autoSaveLinked = true;
      autoSaveFileName = getAutoSaveFileName();
      await updateSettings({ autoSaveEnabled: true });
    }
  }

  function handleClearAutoSave() {
    clearAutoSaveFile();
    autoSaveLinked = false;
    autoSaveFileName = null;
    updateSettings({ autoSaveEnabled: false });
  }

  // ── Auto-save ──────────────────────────────────────────────────────────────
  let _autoSaveInit = false;
  let _autoSaveTimer: ReturnType<typeof setTimeout> | undefined;
  let savedPulse = $state(false);

  $effect(() => {
    // Every other control on this page saves itself; only the extension colors are saved together.
    void [hlConflictColor, hlReinforceColor, hlNewColor, hlSaturation, hlFontFamily, hlFontSize, hlHoverScale];
    if (!_autoSaveInit) { _autoSaveInit = true; return; }
    clearTimeout(_autoSaveTimer);
    _autoSaveTimer = setTimeout(async () => {
      await save();
      savedPulse = true;
      setTimeout(() => { savedPulse = false; }, 1400);
    }, 700);
  });

  // ── Reset to defaults ──────────────────────────────────────────────────────
  let confirmResetOpen = $state(false);

  /** What "reset" and "revert to my defaults" put back. Shown to the person before either happens. */
  const RESTORED = [
    'claudeApiKey', 'openaiApiKey', 'geminiApiKey', 'reckonsApiKey', 'preferredBackend',
    'ingestBackend', 'analyzeBackend', 'chatBackend', 'diffSummaryBackend', 'mergeAnalysisBackend',
    'claudeModel', 'openaiModel', 'geminiModel', 'reckonsModel', 'ollamaModel',
    'ollamaIngestModel', 'ollamaAnalyzeModel', 'ollamaChatModel', 'ollamaBaseUrl', 'preferLocal',
    'wasmModel', 'wasmIngestModel', 'wasmAnalyzeModel', 'wasmChatModel', 'openrouterApiKey',
    'openrouterModel', 'mistralApiKey', 'meshyApiKey', 'byHandMode', 'aiFeaturesOff',
    'autoAnalyzeOnImport', 'autoAnalyzeIntervalMinutes', 'autoRefreshOnOpen', 'autoRefreshIntervalMinutes', 'extensionHighlight',
  ] as const satisfies readonly (keyof SettingsRecord)[];

  /** Write them all, then reload: every page reads settings again, so no copy on screen can be stale. */
  async function putBack(from: SettingsRecord, fields: readonly (keyof SettingsRecord)[]) {
    await updateSettings(Object.fromEntries(fields.map((f) => [f, from[f]])) as Partial<SettingsRecord>);
    window.location.reload();
  }
  const handleReset = () => putBack(DEFAULT_SETTINGS, RESTORED);

  // ── User defaults ──────────────────────────────────────────────────────────

  const UD_TS_KEY = 'reckons:user-defaults-saved-at';
  let userDefaultsSavedAt = $state<string | null>(localStorage.getItem(UD_TS_KEY));
  let confirmClearDefaultsOpen = $state(false);
  let exportProfileLoading = $state(false);
  let importProfileError = $state<string | null>(null);

  async function handleSaveDefaults() {
    const current = await getSettings();
    await saveUserDefaults(current);
    userDefaultsSavedAt = new Date().toLocaleString();
    localStorage.setItem(UD_TS_KEY, userDefaultsSavedAt);
  }

  async function handleRevertToDefaults() {
    const ud = await getUserDefaults();
    if (ud) await putBack(ud, [...RESTORED, 'uiScale', 'nodeLabelFontSize', 'prefer2D']);
  }

  async function handleClearDefaults() {
    await clearUserDefaults();
    userDefaultsSavedAt = null;
    localStorage.removeItem(UD_TS_KEY);
    confirmClearDefaultsOpen = false;
  }

  async function handleExportProfile() {
    exportProfileLoading = true;
    try { await exportSettingsProfile(); }
    catch (e) { console.error('Profile export failed:', e); }
    finally { exportProfileLoading = false; }
  }

  async function handleImportProfile(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    importProfileError = null;
    try {
      const text = await file.text();
      const patch = parseSettingsProfile(text, settings());
      if (!patch) { importProfileError = 'Not a valid Reckons.AI settings profile.'; return; }
      await updateSettings(patch);
      window.location.reload(); // sync all form fields from fresh DB state
    } catch (err) {
      importProfileError = err instanceof Error ? err.message : String(err);
    }
    // reset file input so the same file can be re-imported
    (e.target as HTMLInputElement).value = '';
  }

  // ── Workspace profile sync ─────────────────────────────────────────────────

  const WORKSPACE_PROFILE_FILE = 'settings_profile.json';
  let wsSaveLoading = $state(false);
  let wsLoadLoading = $state(false);
  let wsProfileError = $state<string | null>(null);
  let wsProfileSuccess = $state<string | null>(null);

  async function handleSaveProfileToWorkspace() {
    wsSaveLoading = true;
    wsProfileError = null;
    wsProfileSuccess = null;
    try {
      const json = await buildSettingsProfileJson();
      await writeToWorkspace(WORKSPACE_PROFILE_FILE, json);
      wsProfileSuccess = `Saved ${WORKSPACE_PROFILE_FILE} to workspace.`;
    } catch (e) {
      wsProfileError = e instanceof Error ? e.message : String(e);
    } finally {
      wsSaveLoading = false;
    }
  }

  async function handleLoadProfileFromWorkspace() {
    wsLoadLoading = true;
    wsProfileError = null;
    wsProfileSuccess = null;
    try {
      const text = await readFromWorkspace(WORKSPACE_PROFILE_FILE);
      if (!text) { wsProfileError = `No ${WORKSPACE_PROFILE_FILE} found in workspace.`; return; }
      const patch = parseSettingsProfile(text, settings());
      if (!patch) { wsProfileError = 'File found but is not a valid Reckons.AI settings profile.'; return; }
      await updateSettings(patch);
      window.location.reload();
    } catch (e) {
      wsProfileError = e instanceof Error ? e.message : String(e);
    } finally {
      wsLoadLoading = false;
    }
  }

  // ── Workspace ──────────────────────────────────────────────────────────────
  let workspaceConnecting = $state(false);
  let wsSyncing = $state(false);
  let wsSyncMsg = $state('');
  let wsFolderCount = $state(0);

  async function handlePickWorkspace() {
    workspaceConnecting = true;
    const ok = await pickWorkspace();
    workspaceConnecting = false;
    if (ok) {
      // Check if folder already has KBs — import them instead of overwriting
      const folders = await listKbFolders();
      wsFolderCount = folders.length;
      if (folders.length > 0) {
        wsImporting = true;
        const { imported, skipped } = await importKbsFromWorkspace();
        wsImporting = false;
        if (imported.length > 0) {
          wsImportMsg = `Imported ${imported.length} graph(s): ${imported.join(', ')}`;
          setTimeout(() => { wsImportMsg = ''; }, 10000);
        } else {
          wsSyncMsg = `${folders.length} graph(s) found in folder (already imported or empty).`;
          setTimeout(() => { wsSyncMsg = ''; }, 5000);
        }
      } else {
        // Empty folder — export current KBs to it
        wsSyncing = true;
        const count = await syncAllKbs();
        wsSyncMsg = `Synced ${count} graph${count !== 1 ? 's' : ''} to folder.`;
        wsSyncing = false;
        setTimeout(() => { wsSyncMsg = ''; }, 5000);
      }
    }
  }

  async function handleReconnectWorkspace() {
    workspaceConnecting = true;
    const ok = await reconnectWorkspace();
    workspaceConnecting = false;
    if (ok) {
      const folders = await listKbFolders();
      wsFolderCount = folders.length;
      // Auto-import any new KBs found in the folder
      if (folders.length > 0) {
        const { imported } = await importKbsFromWorkspace();
        if (imported.length > 0) {
          wsImportMsg = `Imported ${imported.length} graph(s): ${imported.join(', ')}`;
          setTimeout(() => { wsImportMsg = ''; }, 10000);
        }
      }
    }
  }

  async function handleSyncAllKbs() {
    wsSyncing = true;
    wsSyncMsg = '';
    const count = await syncAllKbs();
    wsSyncMsg = `Synced ${count} graph${count !== 1 ? 's' : ''} to folder.`;
    wsSyncing = false;
    setTimeout(() => { wsSyncMsg = ''; }, 5000);
  }

  let wsImporting = $state(false);
  let wsImportMsg = $state('');

  async function handleImportFromWorkspace() {
    wsImporting = true;
    wsImportMsg = '';
    const { imported, skipped } = await importKbsFromWorkspace();
    const parts: string[] = [];
    if (imported.length > 0) parts.push(`Imported: ${imported.join(', ')}`);
    if (skipped.length > 0) parts.push(`Skipped: ${skipped.join(', ')}`);
    wsImportMsg = parts.join('. ') || 'No new graphs found.';
    wsImporting = false;
    // Refresh folder count
    const folders = await listKbFolders();
    wsFolderCount = folders.length;
    setTimeout(() => { wsImportMsg = ''; }, 10000);
  }
</script>

<svelte:head><title>This space — Reckons.AI settings</title></svelte:head>
<SettingsHeader title="This space">
  {#snippet aside()}
    <div class="autosave-indicator" class:autosave-pulse={savedPulse} role="status">
      {savedPulse ? 'saved ✓' : 'auto-save on'}
    </div>
  {/snippet}
  {#snippet toc()}
    <nav class="section-toc" aria-label="On this page">
      <a href="#s-display">display</a>
      <a href="#s-refresh">refresh</a>
      <a href="#s-defaults">defaults</a>
      <a href="#s-identity">identity</a>
      <a href="#s-extension">extension</a>
      <a href="#s-backup">backup</a>
      <a href="#s-signing">signing key</a>
      <a href="#s-workspace">workspace</a>
    </nav>
  {/snippet}
</SettingsHeader>

<section id="s-display" class="card">
  <h3>display</h3>
  <p class="hint">Adjust text size and graph label size. Changes take effect immediately.</p>

  <div class="field-row" style="margin-bottom: 1rem;">
    <span class="lbl mono">ui text size</span>
    <div class="btn-group">
      {#each (['sm', 'md', 'lg'] as const) as s}
        <button
          class="scale-btn"
          class:active={uiScale === s}
          onclick={() => { uiScale = s; saveDisplaySettings(); }}
        >{s === 'sm' ? 'small' : s === 'md' ? 'medium' : 'large'}</button>
      {/each}
    </div>
  </div>

  <label class="field">
    <span class="lbl mono">node label size <span class="muted">({nodeLabelFontSize}px)</span></span>
    <input
      type="range"
      min="7" max="20" step="1"
      bind:value={nodeLabelFontSize}
      onchange={saveDisplaySettings}
      style="flex: 1;"
    />
  </label>

  <div class="field" data-testid="compare-colors">
    <span class="lbl mono">compare layout colors</span>
    <p class="hint" style="margin: 0.1rem 0 0.4rem;">The compare layout draws what only one holds in its own color, and what both hold in the third. These are the defaults; change them to suit your eyes.</p>
    <div class="compare-color-row">
      {#each COMPARE_COLOR_ROWS as row (row.key)}
        <label class="compare-color">
          <input type="color" aria-label={row.label} data-testid={`compare-color-${row.key}`}
            bind:value={compareColors[row.key]} onchange={saveCompareColors} />
          <span class="muted">{row.label}</span>
        </label>
      {/each}
      <button class="scale-btn" data-testid="compare-colors-revert" onclick={revertCompareColors}>revert</button>
    </div>
  </div>

  <div class="field row-field">
    <div>
      <span class="lbl mono">graph renderer</span>
      <p class="hint" style="margin: 0.1rem 0 0;">3D uses WebGL with interactive camera. 2D is lighter and works everywhere.</p>
    </div>
    <div class="btn-group">
      <button class="scale-btn" class:active={!prefer2D} onclick={() => { prefer2D = false; saveDisplaySettings(); }}>3D</button>
      <button class="scale-btn" class:active={prefer2D} onclick={() => { prefer2D = true; saveDisplaySettings(); }}>2D</button>
    </div>
  </div>

  <!-- Writes previewMode, not the raw boolean. Two places writing alwaysShowPreviews independently
       would be two sources of truth for one behaviour, and they would disagree the moment the
       graph's Previews dropdown set a different mode. -->
  <div class="field row-field">
    <div>
      <span class="lbl mono">previews</span>
      <p class="hint" style="margin: 0.1rem 0 0;">
        {PREVIEW_MODE_HINTS[previewMode]} Also on the graph, under "previews". The graph paints slower with many images.
      </p>
    </div>
    <div class="chip-row">
      {#each PREVIEW_MODES as mode (mode)}
        <button
          class="toggle-btn"
          class:on={previewMode === mode}
          title={PREVIEW_MODE_HINTS[mode]}
          onclick={() => updateSettings({ previewMode: mode, ...legacyFlagsFor(mode) })}
        >
          {PREVIEW_MODE_LABELS[mode]}
        </button>
      {/each}
    </div>
  </div>

  <label class="field">
    <span class="lbl mono">node image size <span class="muted">({settings().nodePreviewSize ?? 96}px)</span></span>
    <input
      type="range"
      min="48" max="320" step="8"
      value={settings().nodePreviewSize ?? 96}
      onchange={(e) => updateSettings({ nodePreviewSize: +(e.currentTarget as HTMLInputElement).value })}
      style="flex: 1;"
    />
  </label>

  <div class="field row-field">
    <div>
      <span class="lbl mono">tutorial hints</span>
      <p class="hint" style="margin: 0.1rem 0 0;">Show contextual nudges as you use the app for the first time. Dismiss any hint to permanently hide it.</p>
    </div>
    <button
      class="toggle-btn"
      class:on={settings().showTutorialHints !== false}
      onclick={async () => {
        const next = settings().showTutorialHints === false;
        await updateSettings({ showTutorialHints: next });
        if (next) {
          // Clear dismissed tips so they can appear again
          try { localStorage.removeItem('reckons:dismissed-tips'); } catch { /* ignore */ }
        }
      }}
    >
      {settings().showTutorialHints !== false ? 'on' : 'off'}
    </button>
  </div>
</section>

<section id="s-refresh" class="card">
  <h3>source refresh</h3>
  <p class="sub">Look again at web pages, repositories and calendars to see whether they changed. {aiOn('read') ? 'A changed page is read again by AI, and what it says waits in Review.' : 'With AI off, a changed page is not read again.'}</p>

  <label class="check-row">
    <input type="checkbox" checked={settings().autoRefreshOnOpen ?? false} onchange={(e) => updateSettings({ autoRefreshOnOpen: e.currentTarget.checked })} />
    <div>
      <strong>when this space opens</strong>
      <p class="check-hint">looks at every web page and repository once.</p>
    </div>
  </label>

  <div class="interval-row">
    <label class="lbl mono" for="refresh-every">every</label>
    <input id="refresh-every" class="interval-input" type="number" min="0" step="1"
      value={settings().autoRefreshIntervalMinutes ?? 0}
      onchange={async (e) => { await updateSettings({ autoRefreshIntervalMinutes: Math.max(0, e.currentTarget.valueAsNumber || 0) }); startAutoRefreshScheduler(); }} />
    <span class="lbl mono">minutes&nbsp;<span class="muted">(0 = off)</span></span>
  </div>
</section>

<section id="s-defaults" class="card">
  <h3>my defaults</h3>
  <p class="sub">Save a snapshot of your current settings to restore later, or share as a portable profile. API keys are never included in shared profiles.</p>

  <div class="defaults-block">
    <div class="defaults-info">
      <strong>saved snapshot</strong>
      <p class="check-hint">
        {#if userDefaultsSavedAt}
          saved {userDefaultsSavedAt}
        {:else}
          no snapshot saved yet — save to enable one-click revert
        {/if}
      </p>
    </div>
    <div class="btn-group">
      <button class="primary" onclick={handleSaveDefaults}>save current</button>
      {#if userDefaultsSavedAt}
        <button onclick={handleRevertToDefaults}>revert</button>
        <button class="ghost danger-text" onclick={() => confirmClearDefaultsOpen = true}>clear</button>
      {/if}
    </div>
  </div>

  <div class="defaults-block" style="margin-top:0.75rem">
    <div class="defaults-info">
      <strong>settings profile</strong>
      <p class="check-hint">Portable JSON with model preferences and UI settings — no API keys. Import on another device to recreate your setup instantly.</p>
    </div>
    <div class="btn-group">
      <button onclick={handleExportProfile} disabled={exportProfileLoading}>
        {exportProfileLoading ? '…' : '↓ .json'}
      </button>
      <label class="btn ghost" style="cursor:pointer">
        import…
        <input type="file" accept=".json" style="display:none" onchange={handleImportProfile} />
      </label>
    </div>
  </div>
  {#if importProfileError}
    <p class="hint" style="color:var(--danger);margin-top:0.5rem">{importProfileError}</p>
  {/if}

  {#if confirmClearDefaultsOpen}
    <div class="confirm-inline">
      <span>Clear saved defaults?</span>
      <button class="ghost danger-text" onclick={handleClearDefaults}>yes, clear</button>
      <button class="ghost" onclick={() => confirmClearDefaultsOpen = false}>cancel</button>
    </div>
  {/if}
</section>

<section id="s-identity" class="card">
  <h3>graph identity</h3>
  <p class="sub">Unique identifiers for this graph — no account required.</p>

  <div class="id-row">
    <div class="id-block">
      <span class="lbl mono">stable ID</span>
      <p class="id-hint">Permanent — never changes as content evolves. Use for MCP routing and cloud sync.</p>
      <div class="id-value-row">
        <code class="id-value mono">{stableId ? formatStableId(stableId) : '…'}</code>
        {#if stableId}
          <button class="id-copy ghost mono" onclick={() => copyToClipboard(stableId, 'id')}>
            {copied === 'id' ? 'copied ✓' : 'copy full'}
          </button>
        {/if}
      </div>
      {#if stableId}
        <span class="id-full mono">{stableId}</span>
      {/if}
    </div>

    <div class="id-block">
      <span class="lbl mono">content fingerprint</span>
      <p class="id-hint">SHA-256 of confirmed facts — changes with every edit. Use for sync verification.</p>
      <div class="id-value-row">
        {#if contentHash}
          <code class="id-value mono">{formatContentHash(contentHash)}</code>
          <button class="id-copy ghost mono" onclick={() => copyToClipboard(contentHash, 'hash')}>
            {copied === 'hash' ? 'copied ✓' : 'copy full'}
          </button>
        {:else}
          <span class="id-value mono muted">—</span>
        {/if}
        <button class="id-refresh mono" onclick={refreshHash} disabled={hashLoading}>
          {hashLoading ? 'hashing…' : contentHash ? '↻' : 'compute'}
        </button>
      </div>
      {#if contentHash}
        <span class="id-full mono">{contentHash}</span>
      {/if}
    </div>
  </div>
</section>

<section id="s-extension" class="card">
  <h3>browser extension highlights</h3>
  <p class="sub">colors and label style for the Compare page overlay. click "sync graph" in the extension after saving to apply.</p>

  <div class="field">
    <span class="lbl mono">highlight colors</span>
    <div class="color-row">
      <div class="color-field">
        <span class="lbl mono" style="font-size:0.62rem">conflict</span>
        <input type="color" bind:value={hlConflictColor} />
      </div>
      <div class="color-field">
        <span class="lbl mono" style="font-size:0.62rem">reinforce</span>
        <input type="color" bind:value={hlReinforceColor} />
      </div>
      <div class="color-field">
        <span class="lbl mono" style="font-size:0.62rem">new</span>
        <input type="color" bind:value={hlNewColor} />
      </div>
    </div>
  </div>

  <div class="field">
    <span class="lbl mono">saturation</span>
    <div class="slider-row">
      <input type="range" min="0" max="100" bind:value={hlSaturation} />
      <span class="slider-val mono">{hlSaturation}%</span>
    </div>
  </div>

  <div class="field">
    <span class="lbl mono">label font</span>
    <Select bind:value={hlFontFamily} options={[
      { value: 'monospace', label: 'Monospace' },
      { value: 'sans-serif', label: 'Sans-serif' },
      { value: 'serif', label: 'Serif' },
      { value: "'Courier New', monospace", label: 'Courier New' },
      { value: "'Georgia', serif", label: 'Georgia' },
    ]} />
  </div>

  <div class="field">
    <span class="lbl mono">label size (base)</span>
    <div class="slider-row">
      <input type="range" min="7" max="18" bind:value={hlFontSize} />
      <span class="slider-val mono">{hlFontSize}px</span>
    </div>
  </div>

  <div class="field">
    <span class="lbl mono">on-hover enlarge</span>
    <div class="slider-row">
      <input type="range" min="100" max="300" bind:value={hlHoverScale} />
      <span class="slider-val mono">{hlHoverScale}%</span>
    </div>
  </div>
</section>

<section id="s-backup" class="card">
  <h3>backup & export</h3>
  <p class="sub">export your graph as RDF Turtle (.ttl). no data is sent anywhere.</p>

  {#if isAutoSaveSupported()}
    <div class="autosave-row">
      <div class="autosave-info">
        <strong>auto-save to file</strong>
        <p class="check-hint">
          {#if autoSaveLinked}
            writing to <code class="mono">{autoSaveFileName}</code> after each change
          {:else}
            pick a .ttl file — the graph will be written there after every mutation
          {/if}
        </p>
      </div>
      {#if autoSaveLinked}
        <button class="ghost mono" onclick={handleClearAutoSave}>unlink</button>
      {:else}
        <button class="primary" onclick={handlePickAutoSave}>pick file…</button>
      {/if}
    </div>
  {:else}
    <p class="hint" style="color:var(--muted)">auto-save requires Chrome or Edge (File System Access API)</p>
  {/if}

  <div class="export-grid">
    <div class="export-item">
      <div>
        <strong>clean export</strong>
        <p class="check-hint">confirmed &amp; refined facts only — standard RDF, no annotations. best for interop with other tools.</p>
      </div>
      <button onclick={handleBackup} disabled={backupLoading} class="backup-btn">
        {backupLoading ? '…' : '↓ .ttl'}
      </button>
    </div>

    <div class="export-item">
      <div>
        <strong>full export</strong>
        <p class="check-hint">all facts (pending, rejected, superseded) with status, confidence, and source metadata as RDF annotations. round-trips on import.</p>
      </div>
      <button onclick={handleExportFull} disabled={exportingFull}>
        {exportingFull ? '…' : '↓ .ttl'}
      </button>
    </div>

    <div class="export-item">
      <div>
        <strong>pending preview</strong>
        <p class="check-hint">pending facts only — save as a temporary graph to inspect before confirming.</p>
      </div>
      <button onclick={handleExportPending} disabled={exportingPending}>
        {exportingPending ? '…' : '↓ .ttl'}
      </button>
    </div>

    <div class="export-item">
      <div>
        <strong>changelog</strong>
        <p class="check-hint">full mutation history — all confirms, rejects, merges, and trust changes with timestamps.</p>
      </div>
      <button onclick={handleExportChangelog} disabled={exportingChangelog}>
        {exportingChangelog ? '…' : '↓ .csv'}
      </button>
    </div>
  </div>
</section>

<SigningKeyCard />

<!-- ── Workspace ──────────────────────────────────────────────────────────── -->
<section id="s-workspace" class="card">
  <h3>local workspace</h3>
  <p class="sub">
    Link a local folder as your Reckons home. All graphs are auto-synced there as TTL files,
    so your data survives browser cache clears. Place the folder inside Dropbox, iCloud
    Drive, or OneDrive for cross-device sync — no account required.
  </p>

  {#if supportsWorkspace()}
    {#if workspaceState() === 'none'}
      <button class="primary" onclick={handlePickWorkspace} disabled={workspaceConnecting}>
        {workspaceConnecting ? 'picking…' : 'pick Reckons home folder…'}
      </button>
    {:else if workspaceState() === 'disconnected'}
      <div class="ws-row">
        <span class="ws-name mono">{workspaceName()}</span>
        <span class="ws-badge ws-badge-off">permission required</span>
        <button onclick={handleReconnectWorkspace} disabled={workspaceConnecting}>
          {workspaceConnecting ? 'requesting…' : 'reconnect'}
        </button>
        <button class="ghost" onclick={clearWorkspace}>unlink</button>
      </div>
      <p class="hint">Browser security requires re-granting folder access each session.</p>
    {:else}
      <div class="ws-row">
        <span class="ws-name mono">{workspaceName()}</span>
        <span class="ws-badge ws-badge-on">connected</span>
        <button class="ghost" onclick={clearWorkspace}>unlink</button>
      </div>
    {/if}

    {#if workspaceState() === 'connected'}
      <div class="ws-profile-row">
        <div class="defaults-info">
          <strong>graph folder sync</strong>
          <p class="check-hint">
            All graphs are auto-synced to <code>kbs/</code> in your workspace folder on every change.
            {#if lastSyncTime()}
              Last synced: {new Date(lastSyncTime()!).toLocaleTimeString()}.
            {/if}
            {#if syncedKbCount() > 0}
              {syncedKbCount()} graph{syncedKbCount() !== 1 ? 's' : ''} in folder.
            {/if}
          </p>
        </div>
        <div class="btn-group">
          <button onclick={handleSyncAllKbs} disabled={wsSyncing}>
            {wsSyncing ? 'syncing…' : 'sync all graphs now'}
          </button>
        </div>
      </div>
      {#if wsSyncMsg}
        <p class="hint" style="color:var(--accent);margin-top:0.4rem">{wsSyncMsg}</p>
      {/if}

      <div class="ws-profile-row">
        <div class="defaults-info">
          <strong>import from folder</strong>
          <p class="check-hint">
            Import graphs found in the workspace folder that aren't in the browser yet.
            <strong>Any <code>.ttl</code> anywhere in the folder</strong> becomes a graph (searched
            recursively; <code>node_modules</code>, <code>build</code>, and hidden folders like
            <code>.git</code> are skipped).
          </p>
        </div>
        <div class="btn-group">
          <button onclick={handleImportFromWorkspace} disabled={wsImporting}>
            {wsImporting ? 'importing…' : 'import graphs from folder'}
          </button>
        </div>
      </div>
      {#if wsImportMsg}
        <p class="hint" style="color:var(--accent);margin-top:0.4rem">{wsImportMsg}</p>
      {/if}

      <div class="ws-profile-row">
        <div class="defaults-info">
          <strong>settings profile sync</strong>
          <p class="check-hint">
            Save <code>settings_profile.json</code> to your workspace and load it on any
            browser or device. Credential fields are excluded and existing keys are preserved
            when loading. Profiles still contain your prompts, graph description and service URLs;
            review those before sharing.
          </p>
        </div>
        <div class="btn-group">
          <button onclick={handleSaveProfileToWorkspace} disabled={wsSaveLoading}>
            {wsSaveLoading ? '…' : '↓ save to folder'}
          </button>
          <button onclick={handleLoadProfileFromWorkspace} disabled={wsLoadLoading}>
            {wsLoadLoading ? '…' : '↑ load from folder'}
          </button>
        </div>
      </div>
      {#if wsProfileError}
        <p class="hint" style="color:var(--danger);margin-top:0.4rem">{wsProfileError}</p>
      {/if}
      {#if wsProfileSuccess}
        <p class="hint" style="color:var(--accent);margin-top:0.4rem">{wsProfileSuccess}</p>
      {/if}
    {/if}
  {:else}
    <p class="hint" style="color:var(--muted)">
      Local workspace requires Chrome or Edge (File System Access API). Firefox and Safari
      do not support this feature. Use the settings profile export/import in "My Defaults"
      above as a cross-browser alternative.
    </p>
  {/if}
</section>

<!-- ── .env reference ──────────────────────────────────────────────────────── -->
<section class="card">
  <details>
    <summary class="mono" style="cursor:pointer; color:var(--muted)">developer · .env configuration</summary>
    <div class="env-body">
      <p class="hint">
        When running a self-hosted instance, create a <code>.env</code> file in the project root
        (or in your workspace folder) with any of the variables below. They are baked in at
        <code>vite build</code> time — a deployed web app cannot read .env at runtime.
      </p>
      <table class="env-table">
        <thead><tr><th>Variable</th><th>Maps to</th><th>Default</th></tr></thead>
        <tbody>
          <tr><td><code>VITE_ANTHROPIC_API_KEY</code></td><td>Claude API key</td><td>—</td></tr>
          <tr><td><code>VITE_CLAUDE_MODEL</code></td><td>Claude model</td><td>claude-haiku-4-5-20251001</td></tr>
          <tr><td><code>VITE_OPENAI_API_KEY</code></td><td>OpenAI API key</td><td>—</td></tr>
          <tr><td><code>VITE_OPENAI_MODEL</code></td><td>OpenAI model</td><td>gpt-4o-mini</td></tr>
          <tr><td><code>VITE_GEMINI_API_KEY</code></td><td>Gemini API key</td><td>—</td></tr>
          <tr><td><code>VITE_GEMINI_MODEL</code></td><td>Gemini model</td><td>{DEFAULT_GEMINI_MODEL}</td></tr>
          <tr><td><code>VITE_PREFERRED_BACKEND</code></td><td>Default backend</td><td>claude</td></tr>
          <tr><td><code>VITE_OLLAMA_BASE_URL</code></td><td>Ollama URL</td><td>http://localhost:11434</td></tr>
          <tr><td><code>VITE_OLLAMA_MODEL</code></td><td>Ollama model</td><td>automatic</td></tr>
          <tr><td><code>VITE_OPENROUTER_MODEL</code></td><td>OpenRouter model</td><td>meta-llama/llama-3.2-3b-instruct:free</td></tr>
          <tr><td><code>VITE_WASM_MODEL</code></td><td>WASM/HuggingFace model ID</td><td>onnx-community/Qwen2.5-0.5B-Instruct</td></tr>
        </tbody>
      </table>
      <p class="hint" style="margin-top:0.6rem">
        Settings saved in-app (this page) always override .env values for the current session.
        For a new user on the deployed site, only in-app settings apply.
      </p>
    </div>
  </details>
</section>

<!-- ── Reset to defaults ──────────────────────────────────────────────────── -->
<section class="card">
  <div class="reset-row">
    <div>
      <h3>reset to defaults</h3>
      <p class="sub">Restore all backend, model, and analysis settings to factory defaults. API keys will also be cleared.</p>
    </div>
    <button class="danger-btn" onclick={() => { confirmResetOpen = true; }}>reset…</button>
  </div>
</section>

<!-- ── Support footer ───────────────────────────────────────────────────── -->
<footer class="settings-support-footer">
  <div class="support-links">
    <a href="https://github.com/Data-Insight-Solutions/Reckons.AI" target="_blank" rel="noopener noreferrer" class="support-link mono">★ GitHub</a>
    <span class="support-sep" aria-hidden="true">·</span>
    <a href="https://www.paypal.com/ncp/payment/KH5J484QMVFS2" target="_blank" rel="noopener noreferrer" class="support-link mono">☕ buy me a coffee</a>
  </div>
  <p class="mono support-sub">Reckons.AI is free, open source, and self-funded.</p>
</footer>

<!-- Reset confirmation dialog -->
<Dialog.Root bind:open={confirmResetOpen}>
  <Dialog.Portal>
    <Dialog.Overlay class="reset-overlay" />
    <Dialog.Content class="reset-modal" aria-describedby="reset-desc">
      <Dialog.Title class="reset-title">Reset all settings?</Dialog.Title>
      <Dialog.Description id="reset-desc" class="reset-desc">
        This will clear all API keys, model selections, and preferences, restoring
        factory defaults. Your graph data is not affected.
      </Dialog.Description>
      <div class="reset-actions">
        <Dialog.Close class="reset-cancel">Cancel</Dialog.Close>
        <button class="danger-btn" onclick={handleReset}>Yes, reset everything</button>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  /* ── Provider status dots ───────────────────────────────────────────────── */
  @keyframes dot-pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.3; }
  }

  .section-toc {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin-top: 0.75rem;
    padding: 0;
  }
  .section-toc a {
    font-family: var(--font-mono);
    font-size: 0.62rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    padding: 0.22rem 0.5rem;
    border-radius: 999px;
    background: var(--surface-2);
    color: var(--muted);
    border: 1px solid var(--line);
    text-decoration: none;
    transition: color 0.12s, background 0.12s, border-color 0.12s;
    white-space: nowrap;
  }
  .section-toc a:hover {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: var(--accent);
  }
  .card + .card { margin-top: 1rem; }
  .card h3 {
    font-family: var(--font-mono);
    font-size: 0.85rem;
    color: var(--accent);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    font-weight: 500;
    margin-bottom: 0.75rem;
  }
  .sub { color: var(--muted); margin: 0 0 0.9rem; }
  .field { display: flex; flex-direction: column; gap: 0.3rem; margin-top: 0.7rem; }
  .field-row { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
  .btn-group { display: flex; gap: 0.35rem; flex-wrap: wrap; }
  .compare-color-row { display: flex; gap: 1rem; flex-wrap: wrap; align-items: center; }
  .compare-color { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.8rem; }
  .compare-color input[type='color'] { width: 2rem; height: 1.6rem; padding: 0; border: 1px solid var(--border); border-radius: 4px; background: none; cursor: pointer; }
  .defaults-block { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
  .defaults-info { flex: 1; min-width: 0; }
  .defaults-info strong { font-size: 0.9rem; }
  .danger-text { color: var(--danger) !important; }
  .confirm-inline { display: flex; align-items: center; gap: 0.5rem; margin-top: 0.75rem; padding: 0.6rem 0.75rem; background: var(--surface-2); border-radius: var(--rad-sm); font-size: 0.82rem; flex-wrap: wrap; }
  label.btn { display: inline-flex; align-items: center; padding: 0.35rem 0.7rem; border: 1px solid var(--line); border-radius: var(--rad-sm); background: var(--surface-2); font-size: 0.8rem; color: var(--muted); transition: all 0.15s; }
  label.btn:hover { color: var(--ink-2); border-color: var(--muted); }
  .scale-btn {
    padding: 0.3rem 0.7rem;
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    background: var(--surface-2);
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    cursor: pointer;
    transition: all 0.15s;
  }
  .scale-btn:hover { color: var(--ink-2); border-color: var(--muted); }
  .scale-btn.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }
  .lbl { color: var(--muted); font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.12em; }
  @keyframes wasm-slide {
    0%   { transform: translateX(-100%); }
    100% { transform: translateX(350%); }
  }
  .hint { color: var(--muted); font-size: 0.78rem; margin: 0.3rem 0 0.7rem; }
  /* Device profile */
  /* WASM model recommendations */
  /* Task backends */
  /* Quick setup — one model for everything (the simple path over the per-task grid) */

  .backup-btn {
    padding: 0.6rem 1.2rem;
    background: var(--data-soft);
    border: 1px solid var(--data);
    border-radius: var(--rad-sm);
    color: var(--data);
    font-size: 0.85rem;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s;
  }
  .backup-btn:hover:not(:disabled) {
    background: var(--data);
    color: #fff;
  }
  .backup-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .autosave-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.75rem;
    background: var(--surface-2);
    border-radius: var(--rad-sm);
    margin-bottom: 1rem;
  }
  .autosave-info { flex: 1; }
  .autosave-info strong { font-size: 0.85rem; }
  .export-grid {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .export-item {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
  }
  .export-item > div { flex: 1; }
  .export-item strong { font-size: 0.82rem; }
  .export-item button {
    white-space: nowrap;
    padding: 0.35rem 0.8rem;
    font-size: 0.78rem;
  }
  .check-row {
    display: flex;
    gap: 0.85rem;
    padding: 0.75rem;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    cursor: pointer;
    align-items: flex-start;
    margin-bottom: 0.6rem;
  }
  .check-row:has(input:checked) {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .check-row strong { font-family: var(--font-display); font-size: 1rem; }
  .check-hint { margin: 0.2rem 0 0; color: var(--muted); font-size: 0.78rem; }
  .interval-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.25rem;
    flex-wrap: wrap;
  }
  .interval-input {
    width: 5rem;
    text-align: center;
    padding: 0.3rem 0.5rem;
  }
  .muted { color: var(--muted); }

  /* Extension highlight fields */
  .color-row { display: flex; gap: 0.6rem; }
  .color-field { flex: 1; display: flex; flex-direction: column; gap: 0.25rem; }
  .color-field input[type="color"] {
    width: 100%; height: 36px; padding: 2px 4px; cursor: pointer;
    background: var(--surface-2); border: 1px solid var(--line);
    border-radius: var(--rad-sm);
  }
  .slider-row { display: flex; align-items: center; gap: 0.6rem; }
  .slider-row input[type="range"] { flex: 1; accent-color: var(--accent); }
  .slider-val { font-size: 0.72rem; color: var(--muted); min-width: 38px; text-align: right; }

  /* KB Identity */
  .id-row {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .id-block {
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    padding: 0.75rem 0.9rem;
  }
  .id-hint {
    font-size: 0.72rem;
    color: var(--muted);
    margin: 0.2rem 0 0.6rem;
    line-height: 1.4;
  }
  .id-value-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .id-value {
    font-size: 1rem;
    font-weight: 600;
    color: var(--accent);
    letter-spacing: 0.08em;
    background: none;
    padding: 0;
  }
  .id-full {
    display: block;
    font-size: 0.6rem;
    color: var(--muted);
    margin-top: 0.35rem;
    word-break: break-all;
    line-height: 1.4;
    opacity: 0.7;
  }
  .id-copy, .id-refresh {
    font-size: 0.65rem;
    color: var(--muted);
    padding: 0.15rem 0.4rem;
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    cursor: pointer;
    background: var(--surface);
    transition: all 0.12s;
  }
  .id-copy:hover, .id-refresh:hover:not(:disabled) {
    color: var(--accent);
    border-color: var(--accent);
  }
  .id-refresh:disabled { opacity: 0.5; cursor: not-allowed; }

  /* ── Analyze card ── */

  /* ── Workspace ── */
  .ws-row { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
  .ws-profile-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; flex-wrap: wrap; margin-top: 1rem; padding-top: 0.75rem; border-top: 1px solid var(--line); }
  .ws-name { font-size: 0.82rem; color: var(--ink-2); }
  .ws-badge { font-size: 0.7rem; font-family: var(--font-mono); padding: 0.15rem 0.5rem; border-radius: var(--rad-sm); }
  .ws-badge-on  { background: color-mix(in srgb, var(--accent) 15%, transparent); color: var(--accent); border: 1px solid var(--accent); }
  .ws-badge-off { background: color-mix(in srgb, var(--muted) 12%, transparent);  color: var(--muted);  border: 1px solid var(--line); }

  /* ── .env table ── */
  .env-body { margin-top: 0.75rem; }
  .env-table { width: 100%; border-collapse: collapse; font-size: 0.78rem; margin-top: 0.5rem; }
  .env-table th { text-align: left; color: var(--muted); font-family: var(--font-mono); font-weight: 400; padding: 0.3rem 0.5rem; border-bottom: 1px solid var(--line); }
  .env-table td { padding: 0.3rem 0.5rem; border-bottom: 1px solid color-mix(in srgb, var(--line) 50%, transparent); vertical-align: top; }
  .env-table code { font-size: 0.75rem; }

  /* ── Reset section ── */
  .reset-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
  .reset-row h3 { margin: 0 0 0.25rem; }
  .danger-btn {
    padding: 0.4rem 0.9rem;
    background: color-mix(in srgb, #e53e3e 15%, transparent);
    color: #e53e3e;
    border: 1px solid #e53e3e;
    border-radius: var(--rad-sm);
    font-family: var(--font-mono);
    font-size: 0.78rem;
    cursor: pointer;
    white-space: nowrap;
  }
  .danger-btn:hover { background: color-mix(in srgb, #e53e3e 25%, transparent); }

  /* ── Reset dialog ── */
  :global(.reset-overlay) {
    position: fixed; inset: 0;
    background: #0007;
    backdrop-filter: blur(4px);
    z-index: 800;
  }
  :global(.reset-modal) {
    position: fixed; left: 50%; top: 50%; translate: -50% -50%;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad);
    padding: 1.5rem;
    z-index: 801;
    max-width: 420px;
    width: calc(100vw - 2rem);
    box-shadow: 0 8px 32px #0006;
  }
  :global(.reset-title) { font-size: 1.1rem; font-weight: 600; margin: 0 0 0.6rem; }
  :global(.reset-desc) { color: var(--muted); font-size: 0.85rem; margin: 0 0 1.2rem; line-height: 1.5; }
  :global(.reset-actions) { display: flex; gap: 0.6rem; justify-content: flex-end; }
  :global(.reset-cancel) {
    padding: 0.4rem 0.9rem;
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    background: transparent;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.78rem;
    cursor: pointer;
  }
  :global(.reset-cancel:hover) { color: var(--ink-2); border-color: var(--muted-2); }

  /* ── Auto-save indicator ── */
  .autosave-indicator {
    flex: 0 0 auto;
    font-family: var(--font-mono);
    font-size: 0.7rem;
    color: var(--muted);
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    padding: 0.25rem 0.6rem;
    opacity: 0.6;
    transition: color 0.3s, opacity 0.3s;
  }
  .autosave-indicator.autosave-pulse {
    color: var(--accent);
    opacity: 1;
  }

  /* ── Support footer ──────────────────────────────────────────── */
  .settings-support-footer {
    text-align: center;
    padding: 1.5rem 1rem;
    margin-top: 0.5rem;
    border-top: 1px solid var(--line);
  }
  .support-links {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    flex-wrap: wrap;
  }
  .support-sep { color: var(--muted); }
  .support-link {
    font-size: 0.8rem;
    color: var(--accent);
    text-decoration: none;
    transition: opacity 0.15s;
  }
  .support-link:hover { opacity: 0.7; }
  .support-sub {
    font-size: 0.65rem;
    color: var(--muted);
    margin: 0.3rem 0 0;
  }
</style>
