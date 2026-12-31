<script lang="ts">
  /**
   * F217.1 — Settings → signing key. Shows the key this device signs shared packages with, and
   * Matt's 2026-12-01 choices for keeping it: a passphrase-protected backup file, restoring from one,
   * and handing over to a new key (the old key signs that the new one replaces it).
   */
  import { onMount } from 'svelte';
  import { ed25519Supported, shortFingerprint } from '$lib/publish/package-manifest';
  import {
    type SigningKeyRow, MIN_PASSPHRASE, backupText, currentRow, ensureSigningKey, handOverToNewKey, restoreFromBackup,
  } from '$lib/publish/signing-key';

  let supported = $state<boolean | null>(null);
  let rows = $state<SigningKeyRow[]>([]);
  let busy = $state(false);
  let note = $state('');
  let error = $state('');

  let pass1 = $state('');
  let pass2 = $state('');
  let restorePass = $state('');
  let restoreFile = $state<File | null>(null);
  let confirmHandover = $state(false);

  const current = $derived(currentRow(rows));
  const earlier = $derived(rows.filter((r) => r.state === 'earlier'));

  async function load() {
    const { appDb } = await import('$lib/storage/app-db');
    rows = await appDb.signingKeys.toArray();
  }

  onMount(async () => {
    supported = await ed25519Supported();
    try { await load(); } catch (e) { error = `the key store could not be opened: ${(e as Error).message}`; }
  });

  async function run(task: () => Promise<string>) {
    busy = true; note = ''; error = '';
    try { note = await task(); await load(); } catch (e) { error = e instanceof Error ? e.message : String(e); } finally { busy = false; }
  }

  const makeKey = () => run(async () => {
    const { row } = await ensureSigningKey();
    return `made key ${shortFingerprint(row.id)}. save a backup of it below.`;
  });

  const saveBackup = () => run(async () => {
    if (pass1 !== pass2) throw new Error('the two passphrases differ');
    const { text, row } = await backupText(pass1);
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reckons-signing-key-${row.id.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pass1 = ''; pass2 = '';
    return 'backup saved. keep the file and the passphrase apart; without the passphrase the file cannot be opened, by you or anyone.';
  });

  const restore = () => run(async () => {
    if (!restoreFile) throw new Error('choose the backup file first');
    const row = await restoreFromBackup(await restoreFile.text(), restorePass);
    restorePass = ''; restoreFile = null;
    return `restored key ${shortFingerprint(row.id)}; it now signs your packages.`;
  });

  const handOver = () => run(async () => {
    confirmHandover = false;
    const row = await handOverToNewKey();
    return `now signing with key ${shortFingerprint(row.id)}. the old key signed the handover, so your earlier packages still verify. back up the new key.`;
  });
</script>

<section id="s-signing" class="card signing-key-card" data-testid="signing-key-card">
  <h3>signing key</h3>
  <p class="sub">
    a signed package tells whoever opens it which key made it and whether any file changed since.
    the key is made and kept in this browser, and never sent anywhere. said plainly: anyone who can use
    this browser profile can sign as this key, and a signature shows a key, not who holds it.
  </p>

  {#if supported === false}
    <p class="hint">this browser cannot make Ed25519 signatures, so packages from it are unsigned.</p>
  {:else if current}
    <p class="sk-current">
      <span class="mono" data-testid="signing-key-fingerprint">key {shortFingerprint(current.id)}</span>
      <span class="sk-meta">{current.origin === 'restored' ? 'restored' : 'made'} {new Date(current.createdAt).toISOString().slice(0, 10)}</span>
    </p>
    {#if earlier.length}
      <p class="sk-meta">earlier: {earlier.map((r) => shortFingerprint(r.id)).join(', ')}</p>
    {/if}

    <div class="sk-block">
      <strong>save a backup</strong>
      <p class="sk-meta">a file protected by a passphrase of at least {MIN_PASSPHRASE} characters. lost with no backup, a key cannot be recovered: you would make a new one, and your old packages would show as signed by an earlier key.</p>
      <div class="sk-row">
        <input type="password" placeholder="passphrase" autocomplete="new-password" bind:value={pass1} aria-label="backup passphrase" />
        <input type="password" placeholder="again" autocomplete="new-password" bind:value={pass2} aria-label="backup passphrase again" />
        <button onclick={saveBackup} disabled={busy || pass1.length < MIN_PASSPHRASE}>save backup file</button>
      </div>
    </div>

    <div class="sk-block">
      <strong>move to a new key</strong>
      <p class="sk-meta">the current key signs that the new one replaces it; packages you sign afterwards carry that handover.</p>
      {#if confirmHandover}
        <div class="sk-row">
          <button onclick={handOver} disabled={busy}>yes, make a new key</button>
          <button class="ghost" onclick={() => (confirmHandover = false)}>cancel</button>
        </div>
      {:else}
        <button onclick={() => (confirmHandover = true)} disabled={busy}>move to a new key…</button>
      {/if}
    </div>
  {:else if supported}
    <p class="hint">no key on this device yet. one is made the first time you export a signed package, or now:</p>
    <button onclick={makeKey} disabled={busy}>make a key</button>
  {/if}

  {#if supported}
    <div class="sk-block">
      <strong>restore from a backup</strong>
      <div class="sk-row">
        <input type="file" accept=".json,application/json" aria-label="backup file"
          onchange={(e) => (restoreFile = (e.currentTarget as HTMLInputElement).files?.[0] ?? null)} />
        <input type="password" placeholder="passphrase" autocomplete="current-password" bind:value={restorePass} aria-label="restore passphrase" />
        <button onclick={restore} disabled={busy || !restoreFile || !restorePass}>restore</button>
      </div>
    </div>
  {/if}

  {#if note}<p class="sk-note" role="status">{note}</p>{/if}
  {#if error}<p class="sk-error" role="alert">{error}</p>{/if}
</section>

<style>
  /* The settings page's card rules are scoped to that page, so this card states its own (same values). */
  h3 {
    font-family: var(--font-mono); font-size: 0.85rem; color: var(--accent); text-transform: uppercase;
    letter-spacing: 0.05em; font-weight: 500; margin-bottom: 0.75rem;
  }
  .sub { color: var(--muted); margin: 0 0 0.9rem; }
  .hint { color: var(--muted); font-size: 0.78rem; margin: 0.3rem 0 0.7rem; }
  .signing-key-card { margin-top: 1rem; }
  .sk-current { display: flex; gap: 0.75rem; align-items: baseline; margin: 0 0 0.4rem; }
  .sk-current .mono { font-family: var(--font-mono); color: var(--fg); }
  .sk-meta { color: var(--muted); font-size: 0.78rem; margin: 0.2rem 0 0.4rem; }
  .sk-block { border: 1px solid var(--line); border-radius: var(--rad-sm); padding: 0.6rem 0.75rem; margin-top: 0.6rem; }
  .sk-block strong { font-size: 0.82rem; }
  .sk-row { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; }
  .sk-row input[type='password'] { flex: 1 1 9rem; min-width: 0; }
  .sk-note { color: var(--fg); font-size: 0.8rem; margin-top: 0.6rem; }
  .sk-error { color: var(--danger); font-size: 0.8rem; margin-top: 0.6rem; }
</style>
