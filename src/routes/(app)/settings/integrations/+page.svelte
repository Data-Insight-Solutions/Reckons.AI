<script lang="ts">
  /**
   * Connections (F334): the services a plugin on /settings/plugins needs a key, an address or a
   * sign-in for. Who does the AI jobs is on /settings/models, not here.
   */
  import SettingsHeader from '$lib/components/SettingsHeader.svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { movedSetting } from '$lib/plugins/moved-settings';
  import { settings, updateSettings } from '$lib/stores/settings.svelte';
  import type { SettingsRecord } from '$lib/storage/db';
  import QRSharePanel from '$lib/components/QRSharePanel.svelte';
  import { DEFAULT_GO2RTC_BASE, normalizeGo2rtcBase } from '$lib/cameras/go2rtc';
  import { signIn, signOut, isSignedIn } from '$lib/integrations/google/auth';
  import { PLUGINS } from '$lib/plugins/library';

  $effect(() => { const to = movedSetting(page.url.pathname, page.url.hash); if (to) void goto(to, { replace: true }); });

  /** Services which need one key and nothing else. What each does, sends and needs is in the library. */
  const KEYED: { anchor: string; plugin: string; label: string; field: keyof SettingsRecord; placeholder: string; getKey: string; hint?: string }[] = [
    { anchor: 's-firecrawl', plugin: 'web-pages', label: 'Firecrawl', field: 'firecrawlApiKey', placeholder: 'fc-…', getKey: 'https://firecrawl.dev' },
    { anchor: 's-github', plugin: 'github', label: 'GitHub', field: 'githubToken', placeholder: 'ghp_…', getKey: 'https://github.com/settings/tokens', hint: 'A fine-grained token that can only read is enough.' },
    { anchor: 's-mistral', plugin: 'mistral', label: 'Mistral', field: 'mistralApiKey', placeholder: '…', getKey: 'https://console.mistral.ai/', hint: 'A PDF that already holds its own text is read on this device, without it.' },
    { anchor: 's-tavily', plugin: 'tavily', label: 'Tavily', field: 'tavilyApiKey', placeholder: 'tvly-…', getKey: 'https://tavily.com' },
    { anchor: 's-meshy', plugin: 'meshy', label: 'Meshy', field: 'meshyApiKey', placeholder: 'msy_…', getKey: 'https://www.meshy.ai/' },
  ];

  let googleClientId = $state(settings().googleClientId ?? '');
  let googleConnected = $state(isSignedIn());
  let googleConnecting = $state(false);
  let googleError = $state<string | null>(null);

  async function connectGoogle() {
    const clientId = googleClientId.trim();
    if (!clientId) return;
    googleConnecting = true;
    googleError = null;
    try {
      await signIn(clientId);
      await updateSettings({ googleClientId: clientId });
      googleConnected = true;
    } catch (e) {
      googleError = e instanceof Error ? e.message : String(e);
    } finally {
      googleConnecting = false;
    }
  }

  function disconnectGoogle() {
    signOut();
    googleConnected = false;
  }

  // ── Indico server ──────────────────────────────────────────────────────────
  let indicoServerUrl = $state(settings().indicoServerUrl ?? '');
  let indicoApiToken = $state(settings().indicoApiToken ?? '');
  let indicoCategoryId = $state(settings().indicoCategoryId ?? '');
  let indicoSaving = $state(false);

  async function saveIndico() {
    indicoSaving = true;
    await updateSettings({
      indicoServerUrl: indicoServerUrl.trim() || undefined,
      indicoApiToken: indicoApiToken.trim() || undefined,
      indicoCategoryId: indicoCategoryId.trim() || undefined,
    });
    indicoSaving = false;
  }

  // ── n8n automation server (F20) ──────────────────────────────────────────────
  let n8nBaseUrl = $state(settings().n8nBaseUrl ?? '');
  let n8nCurrentsEnabled = $state(settings().n8nCurrentsEnabled ?? false);
  let n8nSaving = $state(false);

  async function saveN8n() {
    n8nSaving = true;
    await updateSettings({ n8nBaseUrl: n8nBaseUrl.trim() || undefined, n8nCurrentsEnabled });
    n8nSaving = false;
  }

  // ── Cameras: the go2rtc address (kb:camera-wall) ───────────────────────────
  // Read from settings() and save from the input's own value, as the SearXNG field does: a $state copy
  // seeded once could miss settings that load later, and a one-way value never sees what was typed.
  let go2rtcError = $state('');

  async function saveGo2rtc(typed: string) {
    const result = normalizeGo2rtcBase(typed);
    if (!result.ok) {
      go2rtcError = result.reason;
      return;
    }
    go2rtcError = '';
    await updateSettings({ go2rtcBaseUrl: result.value });
  }
</script>

<svelte:head><title>Connections — Reckons.AI</title></svelte:head>
<SettingsHeader title="Connections">
  {#snippet toc()}
    <nav class="section-toc" aria-label="Connections">
      {#each KEYED as k (k.anchor)}<a href="#{k.anchor}">{k.label}</a>{/each}
      <a href="#s-google">Google</a>
      <a href="#s-indico">Indico</a>
      <a href="#s-n8n">n8n</a>
      <a href="#s-go2rtc">cameras</a>
      <a href="#s-mobile">phone</a>
    </nav>
  {/snippet}
</SettingsHeader>
<p class="sub">Each of these is optional and belongs to a <a href="/settings/plugins">plugin</a>. A key you enter is kept in this browser and sent only to that service.</p>

{#each KEYED as k (k.anchor)}
  {@const plugin = PLUGINS.find((p) => p.id === k.plugin)}
  <section id={k.anchor} class="card">
    <h3>{k.label}{#if settings()[k.field]}<span class="badge-ok mono">key saved</span>{/if}</h3>
    <p class="sub">{plugin?.summary}{' '}{k.hint ?? ''}</p>
    <p class="sub"><strong>Sends:</strong> {plugin?.sends}</p>
    {#each plugin?.needs ?? [] as need (need.text)}<p class="sub">⚠ {need.text}</p>{/each}
    <label class="field">
      <span class="lbl mono">key</span>
      <span class="field-row">
        <input type="password" autocomplete="off" value={String(settings()[k.field] ?? '')} placeholder={k.placeholder}
          onchange={(e) => updateSettings({ [k.field]: e.currentTarget.value.trim() || undefined })} />
        <a href={k.getKey} target="_blank" rel="noopener" class="get-key-link mono">get a key ↗</a>
      </span>
    </label>
  </section>
{/each}

<section id="s-google" class="card">
  <h3>Google Drive and Calendar</h3>
  <p class="sub">Adds files and events from your own Google account, and can keep a copy of a space in Drive.</p>

  <label class="field">
    <span class="lbl mono">oauth client id</span>
    <input
      type="text"
      bind:value={googleClientId}
      placeholder="xxxx.apps.googleusercontent.com"
    />
  </label>
  <p class="hint">
    create a project at console.cloud.google.com → APIs & Services → Credentials → OAuth 2.0 Client ID (Web application). add your app's origin as an authorised JavaScript origin.
  </p>

  <div class="row" style="margin-top: 0.85rem;">
    {#if googleConnected}
      <span class="google-badge">● connected</span>
      <button onclick={disconnectGoogle}>disconnect</button>
    {:else}
      <button
        class="primary"
        onclick={connectGoogle}
        disabled={googleConnecting || !googleClientId.trim()}
      >
        {googleConnecting ? 'connecting…' : 'connect google account'}
      </button>
    {/if}
  </div>
  {#if googleError}
    <p class="hint" style="color: var(--danger); margin-top: 0.5rem;">{googleError}</p>
  {/if}
</section>

<section id="s-indico" class="card">
  <h3>Indico Server <span class="badge-local mono">calendar</span></h3>
  <p class="sub">Connect an Indico server to import community events. Events appear in the ingest calendar tab.</p>

  <div class="indico-fields">
    <label class="field-row">
      <span class="field-label mono">server url</span>
      <input
        type="url"
        class="field-input"
        placeholder="https://indico.example.com"
        bind:value={indicoServerUrl}
      />
    </label>
    <label class="field-row">
      <span class="field-label mono">api token</span>
      <input
        type="password"
        class="field-input"
        placeholder="optional — for protected events"
        bind:value={indicoApiToken}
      />
    </label>
    <label class="field-row">
      <span class="field-label mono">category id</span>
      <input
        type="text"
        class="field-input"
        placeholder="optional — filter by category"
        bind:value={indicoCategoryId}
      />
    </label>
    <button class="save-indico-btn" onclick={saveIndico} disabled={indicoSaving}>
      {indicoSaving ? 'saving...' : 'save'}
    </button>
  </div>
</section>

<section id="s-n8n" class="card">
  <h3>n8n automation <span class="badge-local mono">self-host</span></h3>
  <p class="sub">Connect your own n8n instance for optional automation. Each integration needs its corresponding workflow installed and active.</p>
  <p class="sub">Your instance must allow this app's origin through CORS and be allowed by this build's connection policy. For a custom server, self-host Reckons.AI with <code>VITE_N8N_BASE_URL</code> configured; entering a new URL here cannot change a hosted build's policy.</p>

  <div class="indico-fields">
    <label class="field-row">
      <span class="field-label mono">base url</span>
      <input
        type="url"
        class="field-input"
        placeholder="https://n8n.example.com"
        bind:value={n8nBaseUrl}
      />
    </label>
    <p class="sub" style="margin: 0.2rem 0 0; font-size: 0.72rem;">
      Currents sends this space's ID and saved current definitions to your instance, then checks for arrivals every five minutes while the app is open. New facts wait for your review.
    </p>
    <label class="field-row">
      <input type="checkbox" bind:checked={n8nCurrentsEnabled} />
      <span>Connect currents for this space on this browser</span>
    </label>
    <p class="sub" style="margin: 0.2rem 0 0; font-size: 0.72rem;">
      Configure streams in <a href="/kb#currents">Currents</a>. Turning this connection off stops this browser; to stop n8n schedules too, disable or remove those currents and let them sync before disconnecting. Changing instances leaves the old instance's schedules in place.
    </p>
    <button class="save-indico-btn" onclick={saveN8n} disabled={n8nSaving}>
      {n8nSaving ? 'saving...' : 'save'}
    </button>
  </div>
</section>

<section id="s-go2rtc" class="card">
  <h3>Cameras (go2rtc) <span class="badge-local mono">local restreamer</span></h3>
  <p class="sub">The address of your own go2rtc restreamer on this computer. Camera addresses and passwords stay in go2rtc's config, never here; this app can reach localhost addresses, and a different address needs this build's connect-src policy to allow it.</p>

  <div class="indico-fields">
    <label class="field-row">
      <span class="field-label mono">base url</span>
      <input
        type="text"
        class="field-input"
        placeholder={DEFAULT_GO2RTC_BASE}
        value={settings().go2rtcBaseUrl ?? ''}
        data-testid="go2rtc-base-input"
        onchange={(e) => saveGo2rtc(e.currentTarget.value)}
      />
    </label>
    {#if go2rtcError}
      <p class="sideload-error" role="alert">{go2rtcError}</p>
    {/if}
  </div>
</section>

<section id="s-mobile" class="card">
  <h3>mobile access <span class="badge-local mono">local network</span></h3>
  <p class="sub">Generate a QR code to link a phone or tablet to this graph. The device must be on the same network. The token grants read-write access — treat it like a password.</p>

  <div class="firewall-notice">
    <span class="firewall-icon">⚠</span>
    <div class="firewall-body">
      <strong>Firewall ports must be open</strong>
      <p>Your OS firewall likely blocks inbound LAN connections by default. You need to allow port <code>5173</code> (Vite) and <code>11434</code> (Ollama) from your local network.</p>
      <p class="firewall-warn">Only do this on a <strong>trusted home or personal network</strong>. Do not open these ports on public Wi-Fi, hotel networks, or shared office networks — it exposes your graph to others on the same network.</p>
      <p class="firewall-cmds mono">Ubuntu/Debian: <code>sudo ufw allow 5173/tcp &amp;&amp; sudo ufw allow 11434/tcp</code></p>
      <span class="firewall-link">Full setup guide: <code>docs/MOBILE_LOCAL_SERVER.md</code></span>
    </div>
  </div>

  <QRSharePanel />
</section>

<style>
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
  .firewall-notice {
    display: flex;
    gap: 0.7rem;
    background: color-mix(in srgb, var(--warn, #f59e0b) 8%, var(--surface));
    border: 1px solid color-mix(in srgb, var(--warn, #f59e0b) 40%, var(--line));
    border-radius: var(--rad);
    padding: 0.85rem 1rem;
    margin-bottom: 1rem;
  }
  .firewall-icon {
    font-size: 1.1rem;
    flex-shrink: 0;
    color: #f59e0b;
    line-height: 1.3;
  }
  .firewall-body {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .firewall-body strong { font-size: 0.85rem; color: var(--ink); }
  .firewall-body p { font-size: 0.78rem; color: var(--ink-2); margin: 0; line-height: 1.5; }
  .firewall-warn { color: var(--ink) !important; }
  .firewall-cmds { font-size: 0.72rem !important; color: var(--muted) !important; }
  .firewall-cmds code {
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 4px;
    padding: 0.1rem 0.35rem;
    font-family: var(--font-mono);
    font-size: 0.7rem;
    color: var(--data);
  }
  .firewall-link {
    font-size: 0.75rem;
    color: var(--accent);
    text-decoration: none;
  }
  .firewall-link:hover { text-decoration: underline; }
  .hint { font-size: 0.78rem; color: var(--muted); margin: 0.4rem 0 0; line-height: 1.4; }
  .badge-local, .badge-ok {
    font-size: 0.65rem;
    padding: 0.15rem 0.45rem;
    border-radius: 999px;
  }
  .badge-local { background: var(--accent-soft); color: var(--accent); border: 1px solid var(--accent); }
  .badge-ok    { background: #6ab68a22; color: var(--ok); border: 1px solid var(--ok); }
  .field { display: flex; flex-direction: column; gap: 0.3rem; }
  .field-row { display: flex; gap: 0.5rem; align-items: center; }
  .lbl { font-size: 0.72rem; color: var(--muted); letter-spacing: 0.06em; }
  input[type="password"],
  input[type="text"] {
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    color: var(--ink);
    padding: 0.45rem 0.7rem;
    font-family: var(--font-mono);
    font-size: 0.82rem;
    flex: 1;
    min-width: 0;
  }
  input:focus { outline: none; border-color: var(--accent); }
  .get-key-link {
    font-size: 0.72rem;
    color: var(--accent);
    text-decoration: none;
    white-space: nowrap;
  }
  .get-key-link:hover { text-decoration: underline; }
  .indico-fields { display: flex; flex-direction: column; gap: 0.6rem; margin-top: 0.75rem; }
  .indico-fields .field-row { display: flex; flex-direction: column; gap: 0.3rem; }
  .field-label { font-size: 0.7rem; color: var(--muted); letter-spacing: 0.08em; }
  .field-input {
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    color: var(--ink);
    padding: 0.45rem 0.7rem;
    font-family: var(--font-mono);
    font-size: 0.82rem;
    width: 100%;
    box-sizing: border-box;
  }
  .field-input:focus { outline: none; border-color: var(--accent); }
  .save-indico-btn {
    align-self: flex-start;
    padding: 0.4rem 1rem;
    font-family: var(--font-mono);
    font-size: 0.78rem;
    background: var(--accent-soft);
    border: 1px solid var(--accent);
    border-radius: var(--rad-sm);
    color: var(--accent);
    cursor: pointer;
    margin-top: 0.25rem;
  }
  .save-indico-btn:hover:not(:disabled) { background: var(--accent); color: #fff; }
  .save-indico-btn:disabled { opacity: 0.5; cursor: wait; }
  .sideload-error { font-size: 0.78rem; color: var(--danger, #ef4444); margin-top: 0.5rem; }
  .row { display: flex; align-items: center; gap: 0.75rem; }
  .row button { padding: 0.45rem 0.9rem; background: var(--accent-soft); color: var(--accent); border: 1px solid var(--accent); border-radius: var(--rad-sm); cursor: pointer; }
  .row button:disabled { opacity: 0.5; cursor: default; }
  .google-badge { color: var(--ok); font-size: 0.8rem; }
  .sub a { color: var(--accent); }
</style>
