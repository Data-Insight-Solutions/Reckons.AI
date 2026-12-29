<script lang="ts">
  /**
   * The model files this browser keeps, and how to bring them in from a disk or take them out (moved
   * here from the integrations page by F334). Everything it does is on this device.
   */
  import { onMount } from 'svelte';
  import {
    inspectModelCache, sideloadModel, purgeModelCache, formatBytes,
    MODEL_MANIFESTS, type CachedModelStatus, type SideloadProgress,
    saveModelToWorkspace, restoreModelFromWorkspace, inspectWorkspaceModels,
    type WorkspaceModelStatus
  } from '$lib/integrations/llm/model-cache';
  import { workspaceState } from '$lib/stores/workspace.svelte';

  // ── Model cache ──────────────────────────────────────────────────────────
  let modelStatuses = $state<CachedModelStatus[]>([]);
  let sideloadingId = $state<string | null>(null);
  let sideloadProgress = $state<SideloadProgress | null>(null);
  let sideloadError = $state<string | null>(null);
  let purging = $state<string | null>(null);
  let wsModelStatuses = $state<WorkspaceModelStatus[]>([]);
  let wsModelSaving = $state<string | null>(null);
  let wsModelRestoring = $state<string | null>(null);
  let wsModelProgress = $state<SideloadProgress | null>(null);
  let wsModelMsg = $state('');

  onMount(() => { refreshModelCache(); refreshWorkspaceModels(); });

  async function refreshModelCache() {
    try { modelStatuses = await inspectModelCache(); } catch { /* Cache API unavailable */ }
  }

  async function handleSideload(manifestId: string, files: FileList | null) {
    if (!files || files.length === 0) return;
    sideloadingId = manifestId;
    sideloadError = null;
    sideloadProgress = null;
    try {
      const count = await sideloadModel(manifestId, files, (p) => { sideloadProgress = p; });
      const manifest = MODEL_MANIFESTS.find(m => m.id === manifestId);
      if (count < (manifest?.files.length ?? 0)) {
        sideloadError = `Loaded ${count} of ${manifest?.files.length} files. Some files were not found in the selected folder.`;
      }
      await refreshModelCache();
    } catch (e) {
      sideloadError = e instanceof Error ? e.message : String(e);
    } finally {
      sideloadingId = null;
      sideloadProgress = null;
    }
  }

  async function handlePurge(manifestId: string) {
    purging = manifestId;
    await purgeModelCache(manifestId);
    await refreshModelCache();
    purging = null;
  }

  async function refreshWorkspaceModels() {
    if (workspaceState() !== 'connected') return;
    try { wsModelStatuses = await inspectWorkspaceModels(); } catch { /* no workspace */ }
  }

  async function handleSaveToWorkspace(manifestId: string) {
    wsModelSaving = manifestId;
    wsModelProgress = null;
    wsModelMsg = '';
    try {
      const count = await saveModelToWorkspace(manifestId, (p) => { wsModelProgress = p; });
      const manifest = MODEL_MANIFESTS.find(m => m.id === manifestId);
      wsModelMsg = `Saved ${count}/${manifest?.files.length ?? '?'} files to workspace.`;
      await refreshWorkspaceModels();
    } catch (e) {
      wsModelMsg = `Save failed: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      wsModelSaving = null;
      wsModelProgress = null;
      setTimeout(() => { wsModelMsg = ''; }, 5000);
    }
  }

  async function handleRestoreFromWorkspace(manifestId: string) {
    wsModelRestoring = manifestId;
    wsModelProgress = null;
    wsModelMsg = '';
    try {
      const count = await restoreModelFromWorkspace(manifestId, (p) => { wsModelProgress = p; });
      const manifest = MODEL_MANIFESTS.find(m => m.id === manifestId);
      wsModelMsg = `Restored ${count}/${manifest?.files.length ?? '?'} files from workspace.`;
      await refreshModelCache();
    } catch (e) {
      wsModelMsg = `Restore failed: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      wsModelRestoring = null;
      wsModelProgress = null;
      setTimeout(() => { wsModelMsg = ''; }, 5000);
    }
  }
</script>

<section id="s-models" class="card">
  <h3>model files on this device</h3>
  <p class="sub">A model is downloaded once and kept in this browser. You can also load one from a disk, for a computer that is never online.</p>

  {#if modelStatuses.length === 0}
    <p class="hint">Checking cache...</p>
  {:else}
    <div class="model-grid">
      {#each modelStatuses as ms (ms.manifest.id)}
        {@const m = ms.manifest}
        {@const wsMs = wsModelStatuses.find(w => w.manifestId === m.id)}
        <div class="model-row" class:model-complete={ms.complete}>
          <div class="model-info">
            <div class="model-head">
              <strong>{m.label}</strong>
              {#if ms.complete}
                <span class="badge-ok mono">cached</span>
              {:else if ms.cachedCount > 0}
                <span class="badge-partial mono">{ms.cachedCount}/{ms.totalCount} files</span>
              {:else}
                <span class="badge-missing mono">not cached</span>
              {/if}
              {#if wsMs?.complete}
                <span class="badge-ws mono">in folder</span>
              {:else if wsMs && wsMs.folderCount > 0}
                <span class="badge-ws-partial mono">folder: {wsMs.folderCount}/{wsMs.totalCount}</span>
              {/if}
            </div>
            <p class="model-desc">{m.description}</p>
            {#if ms.cachedBytes > 0}
              <span class="model-size mono">{formatBytes(ms.cachedBytes)} cached</span>
            {/if}
          </div>
          <div class="model-actions">
            {#if sideloadingId === m.id || wsModelSaving === m.id || wsModelRestoring === m.id}
              <span class="sideload-progress mono">
                {#if wsModelProgress}
                  {wsModelSaving === m.id ? 'saving' : wsModelRestoring === m.id ? 'restoring' : 'loading'} {wsModelProgress.index + 1}/{wsModelProgress.total}...
                {:else if sideloadProgress}
                  loading {sideloadProgress.index + 1}/{sideloadProgress.total}...
                {:else}
                  reading files...
                {/if}
              </span>
            {:else}
              {#if workspaceState() === 'connected'}
                {#if ms.complete && !wsMs?.complete}
                  <button class="btn-sideload" onclick={() => handleSaveToWorkspace(m.id)}>
                    save to folder
                  </button>
                {/if}
                {#if !ms.complete && wsMs?.complete}
                  <button class="btn-sideload" onclick={() => handleRestoreFromWorkspace(m.id)}>
                    restore from folder
                  </button>
                {/if}
              {/if}
              <label class="btn-sideload">
                <input
                  type="file"
                  multiple
                  accept=".onnx,.json,.bin,.txt"
                  style="display:none"
                  onchange={(e) => handleSideload(m.id, (e.target as HTMLInputElement).files)}
                />
                sideload files
              </label>
              <label class="btn-sideload">
                <input
                  type="file"
                  webkitdirectory
                  style="display:none"
                  onchange={(e) => handleSideload(m.id, (e.target as HTMLInputElement).files)}
                />
                sideload folder
              </label>
            {/if}
            {#if ms.cachedCount > 0}
              <button class="btn-purge" onclick={() => handlePurge(m.id)} disabled={purging === m.id}>
                {purging === m.id ? 'purging...' : 'purge'}
              </button>
            {/if}
          </div>
        </div>
      {/each}
    </div>

    {#if sideloadError}
      <p class="sideload-error">{sideloadError}</p>
    {/if}
    {#if wsModelMsg}
      <p class="hint" style="color:var(--accent);margin-top:0.5rem">{wsModelMsg}</p>
    {/if}

    <div class="model-help">
      <p class="hint">
        To sideload: download model files from
        <a href="https://huggingface.co" target="_blank" rel="noopener">huggingface.co</a>
        on a connected device, transfer to this device, then use "sideload folder" to load the entire repo directory.
        Individual ONNX + JSON files also work via "sideload files".
        {#if workspaceState() === 'connected'}
          Models saved to your workspace folder persist across browser cache clears.
        {/if}
      </p>
      <button class="btn-refresh" onclick={() => { refreshModelCache(); refreshWorkspaceModels(); }}>refresh cache status</button>
    </div>
  {/if}
</section>

<style>
  .card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--rad);
    padding: 1.4rem;
    margin-bottom: 1rem;
  }
  h3 {
    font-family: var(--font-mono);
    font-size: 0.85rem;
    color: var(--accent);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    font-weight: 500;
    margin: 0 0 0.6rem;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .sub { font-size: 0.82rem; color: var(--muted); margin: 0 0 1rem; line-height: 1.5; }
  .hint { font-size: 0.78rem; color: var(--muted); margin: 0.4rem 0 0; line-height: 1.4; }
  .badge-ok {
    font-size: 0.65rem;
    padding: 0.15rem 0.45rem;
    border-radius: 999px;
  }
  .badge-ok    { background: #6ab68a22; color: var(--ok); border: 1px solid var(--ok); }
  .model-grid { display: flex; flex-direction: column; gap: 0.5rem; }
  .model-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
    padding: 0.85rem 1rem;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
  }
  .model-row.model-complete { border-color: color-mix(in srgb, var(--data) 40%, var(--line)); }
  .model-info { flex: 1; min-width: 0; }
  .model-head { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
  .model-head strong { font-size: 0.88rem; }
  .model-desc { font-size: 0.78rem; color: var(--muted); margin: 0.2rem 0 0; }
  .model-size { font-size: 0.68rem; color: var(--data); }
  .model-actions {
    display: flex;
    gap: 0.35rem;
    flex-shrink: 0;
    flex-wrap: wrap;
    align-items: center;
  }
  .btn-sideload {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    padding: 0.3rem 0.6rem;
    border-radius: var(--rad-sm);
    background: var(--surface-3);
    border: 1px solid var(--line);
    color: var(--ink-2);
    cursor: pointer;
    transition: background 0.12s, color 0.12s;
  }
  .btn-sideload:hover { background: var(--accent-soft); color: var(--accent); }
  .btn-purge {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    padding: 0.3rem 0.6rem;
    border-radius: var(--rad-sm);
    background: transparent;
    border: 1px solid var(--line);
    color: var(--muted);
    cursor: pointer;
  }
  .btn-purge:hover { color: var(--danger, #ef4444); border-color: var(--danger, #ef4444); }
  .badge-partial { font-size: 0.62rem; color: var(--warn, #f59e0b); background: color-mix(in srgb, var(--warn, #f59e0b) 12%, transparent); border: 1px solid color-mix(in srgb, var(--warn, #f59e0b) 30%, var(--line)); padding: 0.1rem 0.4rem; border-radius: 999px; }
  .badge-missing { font-size: 0.62rem; color: var(--muted); background: var(--surface-3); border: 1px solid var(--line); padding: 0.1rem 0.4rem; border-radius: 999px; }
  .badge-ws { font-size: 0.62rem; color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--line)); padding: 0.1rem 0.4rem; border-radius: 999px; }
  .badge-ws-partial { font-size: 0.62rem; color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, transparent); border: 1px solid var(--line); padding: 0.1rem 0.4rem; border-radius: 999px; }
  .sideload-progress { font-size: 0.7rem; color: var(--accent); }
  .sideload-error { font-size: 0.78rem; color: var(--danger, #ef4444); margin-top: 0.5rem; }
  .model-help { margin-top: 0.75rem; display: flex; flex-wrap: wrap; align-items: flex-start; gap: 0.75rem; }
  .model-help .hint { flex: 1; min-width: 200px; }
  .model-help a { color: var(--accent); }
  .btn-refresh {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    padding: 0.25rem 0.55rem;
    border-radius: var(--rad-sm);
    background: var(--surface-3);
    border: 1px solid var(--line);
    color: var(--muted);
    cursor: pointer;
    white-space: nowrap;
  }
  .btn-refresh:hover { color: var(--accent); }
  @media (max-width: 640px) { .model-row { flex-direction: column; } }
</style>
