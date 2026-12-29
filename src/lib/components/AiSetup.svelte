<script lang="ts">
  /**
   * Set up AI on this computer (F333): connect, get a model, try it, use it.
   *
   * It looks before it instructs. Each check says what it saw and shows only the fix for that, and it
   * keeps looking while the person works, so a step ticks itself when it is done. Nothing is switched
   * on until the model has read a sample in front of them.
   */
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { byHand, settings, updateSettings } from '$lib/stores/settings.svelte';
  import AiOffNote from './AiOffNote.svelte';
  import { extractorFor } from '$lib/integrations/llm/extractors';
  import { pickDefaultOllamaModel } from '$lib/integrations/llm/model-for-task';
  import { chromeAIAvailability, prepareChromeAI } from '$lib/integrations/llm/providers';
  import { resetOllamaProbeCache } from '$lib/integrations/llm/prefer-local';
  import { sourceNodeKey } from '$lib/rdf/provenance-view';
  import type { Source } from '$lib/rdf/types';
  import {
    allowSteps, checkOllama, detectPlatform, installSteps, localAccess, pullModel, recommendModel, startSteps,
    startingMemory, testReading, MODEL_CHOICES, SAMPLE_TEXT,
    type OllamaCheck, type Platform, type PullProgress, type ReadingTest, type Step,
  } from '$lib/ai-setup/ollama-setup';

  let { waiting } = $props<{ /** The source that led here, to go back to. */ waiting?: Source }>();

  let platform = $state<Platform>('linux');
  let origin = $state('');
  let base = $state('http://localhost:11434');
  let check = $state<OllamaCheck | null>(null);
  let checking = $state(false);
  let willAsk = $state(false);

  let model = $state('');
  let wanted = $state(MODEL_CHOICES[0].name);
  let pulling = $state<AbortController | null>(null);
  let progress = $state<PullProgress | null>(null);
  let pullError = $state('');

  let testing = $state(false);
  let test = $state<(ReadingTest & { model: string }) | null>(null);
  let testError = $state('');
  let using = $state(false);

  const installed = $derived(check?.state === 'ready' ? check.models : []);
  const connected = $derived(check?.state === 'ready' || check?.state === 'no-model');
  const choice = $derived(MODEL_CHOICES.find((m) => m.name === wanted)!);
  const elsewhere = $derived.by(() => {
    try { return !['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname); } catch { return true; }
  });
  const backHref = $derived(waiting ? `/?perspective=sources&layout=force&sel=${encodeURIComponent(sourceNodeKey(waiting.id))}` : '/?perspective=sources&layout=force');

  async function look() {
    if (checking) return;
    checking = true;
    try {
      const found = await checkOllama(base);
      check = found;
      if (found.state === 'ready' && !found.models.some((m) => m.name === model)) {
        model = pickDefaultOllamaModel(found.models.map((m) => m.name)) ?? found.models[0].name;
      }
      willAsk = (await localAccess()) === 'prompt';
    } finally {
      checking = false;
    }
  }

  onMount(() => {
    platform = detectPlatform();
    origin = location.origin;
    base = settings().ollamaBaseUrl || base;
    wanted = recommendModel(startingMemory()).name;
    void chromeAIAvailability().then((state) => (chromeAI = state));
    void (async () => {
      const access = await localAccess();
      willAsk = access === 'prompt';
      // Looking may raise a browser permission question, so it waits for a press that explains it.
      if (platform !== 'mobile' && access !== 'prompt') await look();
    })();
    const timer = setInterval(() => {
      if (check && check.state !== 'ready' && !document.hidden && !pulling) void look();
    }, 4000);
    return () => { clearInterval(timer); pulling?.abort(); };
  });

  async function download() {
    const mine = new AbortController();
    pulling = mine; pullError = ''; progress = { status: 'starting', percent: null };
    try {
      await pullModel(base, wanted, (p) => (progress = p), { signal: mine.signal });
      model = wanted;
      test = null;
    } catch (e) {
      if (!mine.signal.aborted) pullError = e instanceof Error ? e.message : String(e);
    } finally {
      pulling = null; progress = null;
    }
    await look();
  }

  async function tryIt() {
    testing = true; testError = ''; test = null; using = false;
    const asked = model;
    try { test = { ...(await testReading(base, asked)), model: asked }; }
    catch (e) { testError = e instanceof Error ? e.message : String(e); }
    finally { testing = false; }
  }

  async function use() {
    if (!test) return;
    const s = settings();
    const preferred = extractorFor(s.preferredBackend);
    // Take over the other jobs only when nothing better is set up for them: someone with a cloud key
    // came here to change who reads their sources, not who they chat with.
    const nothingElse = !preferred || preferred.id === 'wasm' || !preferred.ready(s);
    await updateSettings({
      byHandMode: undefined, // choosing a reader is choosing to have one
      ollamaBaseUrl: base.trim(), ingestBackend: 'ollama', ollamaIngestModel: test.model,
      ...(nothingElse ? { preferredBackend: 'ollama' as const } : {}),
    });
    resetOllamaProbeCache();
    using = true;
  }

  let chromeAI = $state<Awaited<ReturnType<typeof chromeAIAvailability>>>('unavailable');
  let chromeNote = $state('');
  async function useChrome() {
    chromeNote = 'Chrome is getting its AI ready…';
    try {
      await prepareChromeAI((loaded) => (chromeNote = `Chrome is downloading its AI: ${Math.round(loaded * 100)}%`));
      await updateSettings({ byHandMode: undefined, ingestBackend: 'chrome-ai' });
      await goto(backHref);
    } catch (e) {
      chromeNote = `Chrome could not start its AI: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  let copied = $state('');
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); copied = text; setTimeout(() => (copied = ''), 2000); } catch { copied = ''; }
  }
  const gb = (bytes?: number) => (bytes ? ` · ${(bytes / 1e9).toFixed(1)} GB` : '');
</script>

{#snippet steps(list: Step[])}
  <ol class="fix">
    {#each list as step (step.text)}
      <li>{step.text}
        {#if step.command}
          <div class="command"><code>{step.command}</code><button type="button" onclick={() => copy(step.command!)}>{copied === step.command ? 'Copied' : 'Copy'}</button></div>
        {/if}
      </li>
    {/each}
  </ol>
{/snippet}

{#snippet systemPicker()}
  <label class="system">This computer runs
    <select bind:value={platform}><option value="mac">macOS</option><option value="windows">Windows</option><option value="linux">Linux</option></select>
  </label>
{/snippet}

{#snippet sizes()}
  <fieldset class="sizes" disabled={!!pulling}>
    <legend>How much memory does this computer have?</legend>
    {#each MODEL_CHOICES as m (m.name)}
      <label class:on={wanted === m.name}>
        <input type="radio" name="ai-model-size" value={m.name} bind:group={wanted} />
        <span><strong>{m.memoryGb === 32 ? '32 GB or more' : `${m.memoryGb} GB`}</strong> · {m.label}, {m.gb} GB download<small>{m.note}</small></span>
      </label>
    {/each}
  </fieldset>
  {#if pulling}
    <div class="pull" role="status">
      <progress max="100" value={progress?.percent ?? undefined}></progress>
      <span>{progress?.percent != null ? `${progress.percent}% of this part` : 'Working…'}</span>
      <button type="button" onclick={() => pulling?.abort()}>Stop</button>
    </div>
    <p class="note">Keep this page open. If it stops, it carries on from where it was.</p>
  {:else}
    <button type="button" class="main" onclick={download}>Download {choice.label.toLowerCase()} ({choice.gb} GB)</button>
  {/if}
  {#if pullError}<p class="problem" role="alert">{pullError}</p>{/if}
{/snippet}

<section class="ai-setup" aria-labelledby="ai-setup-title">
  <h2 id="ai-setup-title">Set up AI on your own computer</h2>
  <p>AI reads a source and drafts statements for you to review. It is optional: you can write them yourself instead. This guide uses <a href="https://ollama.com" target="_blank" rel="noopener">Ollama</a>, a free app that runs AI on your computer, so your text stays there.</p>
  {#if byHand()}
    <AiOffNote what="You are working by hand. Finishing this guide turns it on." />
    <p><a href={backHref}>{waiting ? `Back to “${waiting.title}”` : 'Back to your sources'}</a></p>
  {:else}
    <p><a href={backHref} onclick={() => updateSettings({ byHandMode: true })}>I’ll do it by hand</a>. That turns AI off in this space: nothing is read, suggested or analyzed for you.</p>
  {/if}

  {#if platform === 'mobile'}
    <div class="step"><h3>This needs a computer</h3>
      <p>Phones and tablets do not have the memory for it. Here you can work by hand, or <a href="/settings/models#s-claude">use a cloud AI with your own key</a>, which sends the text to that company.</p></div>
  {:else}
    <div class="step" class:done={connected}>
      <h3>1. Connect {#if connected}<span class="ok">✓ Ollama is running</span>{/if}</h3>
      {#if !check}
        {#if willAsk}<p>Your browser will ask if this site may reach apps on this device. Choose <strong>Allow</strong>. It is used only to talk to Ollama.</p>{/if}
        <button type="button" class="main" onclick={look} disabled={checking}>{checking ? 'Looking…' : 'Look for Ollama'}</button>
      {:else if check.state === 'off'}
        <p role="status">Ollama did not answer on this computer.</p>
        {@render systemPicker()}
        {@render steps([...installSteps(platform), ...startSteps(platform)])}
        {#if platform !== 'linux'}<p><a class="main" href="https://ollama.com/download" target="_blank" rel="noopener">Open the download page ↗</a></p>{/if}
        {#if elsewhere}<p class="note">You entered another computer’s address. The app at reckons.ai can reach only the computer it is open on, at http://localhost:11434.</p>{/if}
      {:else if check.state === 'blocked'}
        <p role="status">Ollama is running, but it does not accept this site yet.</p>
        {@render systemPicker()}
        {@render steps(allowSteps(platform, origin))}
      {:else if check.state === 'denied'}
        <p role="status">Your browser is not letting this site reach apps on this device.</p>
        <p>Press the icon at the left of the address bar, open the site settings, and allow access to apps on this device (or “local network”). Then reload this page.</p>
      {/if}
      {#if check && !connected}<p class="note">Looking again every few seconds. This step ticks itself.</p>{/if}
      <details>
        <summary>Ollama uses another address</summary>
        <label>Address <input type="url" bind:value={base} placeholder="http://localhost:11434" /></label>
        <button type="button" onclick={look} disabled={checking}>Check it</button>
      </details>
    </div>

    <div class="step" class:done={installed.length > 0} class:off={!connected}>
      <h3>2. Choose a model {#if installed.length}<span class="ok">✓ {installed.length} installed</span>{/if}</h3>
      {#if connected}
        {#if installed.length}
          <label>Use <select bind:value={model} disabled={testing}>{#each installed as m (m.name)}<option value={m.name}>{m.name}{gb(m.bytes)}</option>{/each}</select></label>
          <details><summary>Download a different one</summary>{@render sizes()}</details>
        {:else}
          <p>A model is the part that reads. Bigger ones find more and need more memory.</p>
          {@render sizes()}
        {/if}
      {/if}
    </div>

    <div class="step" class:done={using} class:off={!installed.length}>
      <h3>3. Try it, then use it {#if using}<span class="ok">✓ On</span>{/if}</h3>
      {#if installed.length}
        <blockquote>{SAMPLE_TEXT}</blockquote>
        <button type="button" class:main={!test || test.model !== model} onclick={tryIt} disabled={testing}>{testing ? 'Reading… the first time takes longest' : 'Read this sample'}</button>
        {#if testError}<p class="problem" role="alert">{testError}</p>{/if}
        {#if test && test.model === model}
          <p role="status">It found this in {test.seconds} second{test.seconds === 1 ? '' : 's'}:</p>
          <ul class="found">{#each test.lines as line, i (i)}<li>{line}</li>{/each}</ul>
          {#if using}
            <p>“Simplify with AI” now uses {test.model} on this computer.</p>
            <a class="main" href={backHref}>{waiting ? `Go to “${waiting.title}”` : 'Go to your sources'}</a>
          {:else}
            <p>If that looks right, turn it on.</p>
            <button type="button" class="main" onclick={use}>Use it to read my sources</button>
          {/if}
        {/if}
      {/if}
    </div>
  {/if}

  <details class="others">
    <summary>Other ways to use AI</summary>
    <ul>
      <li><a href="/settings/models#s-claude">A cloud AI with your own key</a>. The strongest reading, usually paid, and your text is sent to that company.</li>
      {#if chromeAI !== 'unavailable'}<li><button type="button" class="link" onclick={useChrome}>The AI built into this Chrome</button>. Nothing to install{chromeAI === 'available' ? '' : '; Chrome downloads it the first time'}, and your text stays on this device. We have not measured how well it reads.{#if chromeNote}<span role="status"> {chromeNote}</span>{/if}</li>{/if}
      <li><a href="/settings/models#s-wasm">A small AI inside this browser</a>. Nothing to install, about 500 MB, and it misses a lot.</li>
    </ul>
  </details>
</section>

<style>
  .ai-setup { display: grid; gap: 0.9rem; line-height: 1.55; font-size: 0.92rem; }
  .ai-setup h2, .ai-setup h3, .ai-setup p { margin: 0; }
  .ai-setup h2 { font-size: 1.3rem; }
  .ai-setup h3 { font-size: 1rem; display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: baseline; }
  .ai-setup a:not(.main) { color: var(--accent); }
  .ai-setup .others button.link { background: none; border: none; padding: 0; min-height: 0; font: inherit; letter-spacing: inherit; color: var(--accent); cursor: pointer; }
  .step { display: grid; gap: 0.7rem; justify-items: start; padding: 1rem; border: 1px solid var(--accent); border-radius: var(--rad); background: var(--surface); }
  .step.done { border-color: var(--line); }
  .step.off { border-color: var(--line); opacity: 0.6; }
  .ok { font-size: 0.8rem; font-weight: 400; color: var(--accent); }
  .note { font-size: 0.8rem; color: var(--muted); }
  .problem { color: var(--danger, var(--ink)); overflow-wrap: anywhere; }
  .fix { margin: 0; padding-left: 1.3rem; display: grid; gap: 0.6rem; width: 100%; box-sizing: border-box; }
  .command { display: flex; gap: 0.5rem; align-items: start; margin-top: 0.3rem; }
  .command code { flex: 1; min-width: 0; padding: 0.55rem; font-size: 0.78rem; background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-sm); overflow-wrap: anywhere; }
  .sizes { display: grid; gap: 0.5rem; margin: 0; padding: 0; border: none; width: 100%; }
  .sizes legend { margin-bottom: 0.4rem; }
  .sizes label { display: flex; gap: 0.6rem; align-items: start; padding: 0.6rem; border: 1px solid var(--line); border-radius: var(--rad-sm); cursor: pointer; }
  .sizes label.on { border-color: var(--accent); }
  .sizes small { display: block; color: var(--muted); }
  .pull { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: center; width: 100%; }
  .pull progress { flex: 1; min-width: 8rem; accent-color: var(--accent); }
  .ai-setup blockquote { margin: 0; padding-left: 0.7rem; border-left: 2px solid var(--accent); color: var(--ink-2); }
  .found { margin: 0; padding-left: 1.2rem; }
  .ai-setup button, a.main { min-height: 44px; padding: 0.5rem 0.9rem; font: inherit; font-size: 0.85rem; background: var(--surface-2); color: var(--ink); border: 1px solid var(--line); border-radius: var(--rad-sm); cursor: pointer; }
  a.main { display: inline-flex; align-items: center; text-decoration: none; }
  .ai-setup button.main, a.main { border-color: var(--accent); color: var(--accent); background: var(--accent-soft, var(--surface-2)); }
  .ai-setup button:disabled { opacity: 0.6; cursor: default; }
  .ai-setup select, .ai-setup input[type='url'] { min-height: 40px; max-width: 100%; padding: 0.3rem 0.5rem; background: var(--surface); color: var(--ink); border: 1px solid var(--line); border-radius: var(--rad-sm); }
  details { width: 100%; } summary { cursor: pointer; font-size: 0.85rem; color: var(--ink-2); padding: 0.4rem 0; }
  details > :global(*:not(summary)) { margin-top: 0.5rem; }
</style>
