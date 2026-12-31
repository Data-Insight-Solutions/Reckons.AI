<script lang="ts">
  /**
   * Music and voice (F337.1): the page /sound, and the makers for music and for spoken text beside the canvas (F58.14). The tunes are
   * made by rule, with no AI. The voice is a small model that runs in this browser. Music from a description
   * (F337.2) is a job for a program on the person's own computer. Nothing is sent.
   */
  import { onDestroy, onMount, tick } from 'svelte';
  import { LENGTHS, MOODS, RATE, compose, render, type Mood } from '$lib/sound/compose';
  import { MAX_SPOKEN, speak } from '$lib/sound/speak';
  import { wavBlob } from '$lib/sound/wav';
  import { audioMapFrom, soundEntity, soundRows, type NewSound } from '$lib/sound/sounds';
  import { DEFAULT_KOKORO_VOICE, KOKORO_VOICES } from '$lib/integrations/llm/voice-catalog';
  import { kokoroStatus, onKokoroStatus } from '$lib/integrations/llm/kokoro-tts';
  import { deleteSource, persistSourceBatch, prepareStatementsForWrite, statements } from '$lib/stores/kb.svelte';
  import { officialKbActive } from '$lib/stores/official-kb.svelte';
  import RunnerConnect from '$lib/components/RunnerConnect.svelte';
  import { cancelJob, generationJobs as gen, submitJobs, useGenerationJobs } from '$lib/stores/generation-jobs.svelte';
  import { DEFAULT_MUSIC_SECONDS, MUSIC_SECONDS, generationEntity, type GenerationRequest } from '$lib/generation/protocol';

  let { only }: { /** One of the two, without the headline of the page. */ only?: 'music' | 'voice' } = $props();

  type Made = { sound: Omit<NewSound, 'id' | 'url'>; blob: Blob; play: string; kept: boolean };
  let mood = $state<Mood>('playful'), seconds = $state<number>(30);
  let text = $state(''), voice = $state(DEFAULT_KOKORO_VOICE);
  let tune = $state<Made | null>(null), speech = $state<Made | null>(null);
  let busy = $state<'' | 'tune' | 'speech' | 'keep'>(''), error = $state(''), sentences = $state(0);
  let voiceLoad = $state({ status: kokoroStatus(), pct: 0, phase: 'download' });
  onKokoroStatus((status, pct, phase) => { voiceLoad = { status, pct, phase }; });
  let left = false;
  onDestroy(() => { left = true; onKokoroStatus(() => {}); for (const m of [tune, speech]) if (m) URL.revokeObjectURL(m.play); });

  // Music from a description: the jobs go on when this page is left, so it only shows them.
  onMount(useGenerationJobs);
  let words = $state(''), length = $state<number>(DEFAULT_MUSIC_SECONDS);
  const pieces = $derived(gen.requests.filter((r) => r.stage === 'music').reverse());
  async function makeMusic() {
    if (!words.trim() || gen.busy) return;
    error = '';
    try { await submitJobs([{ stage: 'music', prompt: words.trim(), seconds: length }], 'sound'); } catch (e) { error = e instanceof Error ? e.message : String(e); }
  }
  function stateOf(r: GenerationRequest): string {
    const job = gen.jobOf(r.id);
    if (gen.attached.includes(r.id)) return 'Ready. It is saved, and waits in Review for you to keep it.';
    if (job?.state === 'failed') return `It did not work: ${job.error || 'no checked result'}`;
    return { cancelled: 'Stopped.', completed: 'Checking it…', running: 'Making it…', queued: 'Waiting for its turn…', failed: '' }[job?.state ?? 'queued'];
  }

  const RULE = 'a rule in Reckons.AI, no AI model';
  /** The document a sound of ours was saved with; none for a sound that came with something else. */
  const sourceOf = (iri: string) => iri.startsWith(soundEntity('')) ? `sound-${iri.slice(soundEntity('').length)}` : iri.startsWith(generationEntity('')) ? `generation-${iri.slice(generationEntity('').length)}` : '';
  const labels = $derived(new Map(statements().filter((s) => s.p.value === 'http://www.w3.org/2000/01/rdf-schema#label').map((s) => [s.s.value, s.o.value])));
  const kept = $derived([...audioMapFrom(statements())].map(([iri, url]) => ({ iri, url, name: labels.get(iri) ?? 'Sound', mine: !!sourceOf(iri) })));

  function swap(old: Made | null, sound: Made['sound'], samples: Float32Array, rate: number): Made {
    if (old) URL.revokeObjectURL(old.play);
    const blob = wavBlob(samples, rate);
    return { sound, blob, play: URL.createObjectURL(blob), kept: false };
  }
  async function makeTune() {
    if (busy) return;
    busy = 'tune'; error = '';
    try {
      await tick(); await new Promise((r) => setTimeout(r, 30)); // show that it is working first
      const seed = Math.floor(Math.random() * 100_000), name = MOODS[mood].name;
      const samples = render(compose(mood, seed, seconds));
      tune = swap(tune, { kind: 'Music', name: `${name} tune ${seed}`, seconds, seed, madeWith: RULE, about: `A ${name.toLowerCase()} tune of ${seconds} seconds that goes round. Made by rule from the number ${seed}.` }, samples, RATE);
    } catch (e) { error = e instanceof Error ? e.message : String(e); } finally { busy = ''; }
  }
  async function makeSpeech() {
    const said = text.trim();
    if (busy || !said || said.length > MAX_SPOKEN) return;
    busy = 'speech'; error = ''; sentences = 0;
    try {
      const who = KOKORO_VOICES.find((v) => v.id === voice)?.label ?? voice;
      const { samples, rate } = await speak(said, voice, (n) => (sentences = n), () => left);
      if (left) return;
      speech = swap(speech, { kind: 'Speech', name: `Spoken: ${said.slice(0, 50)}${said.length > 50 ? '…' : ''}`, seconds: samples.length / rate, madeWith: `Kokoro 82M, voice ${who}`, about: said }, samples, rate);
    } catch (e) { if (!left) error = `The voice could not read this: ${e instanceof Error ? e.message : String(e)}`; } finally { busy = ''; }
  }
  async function keep(m: Made) {
    if (busy || m.kept) return;
    busy = 'keep'; error = '';
    try {
      const url = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error('The sound could not be read.')); r.readAsDataURL(m.blob); });
      const id = crypto.randomUUID(), at = Date.now(), rows = soundRows({ ...m.sound, id, url }, at), sourceId = `sound-${id}`;
      await persistSourceBatch({ id: sourceId, title: m.sound.name, uri: `note://sound/${id}`, kind: 'note', ingestedAt: at }, await prepareStatementsForWrite(rows, sourceId, { origin: 'manual' }));
      m.kept = true;
    } catch (e) { error = `It was not saved: ${e instanceof Error ? e.message : String(e)}`; } finally { busy = ''; }
  }
  let removing = $state('');
  async function remove(iri: string) {
    if (removing !== iri) { removing = iri; return; }
    await deleteSource(sourceOf(iri));
    removing = '';
  }
</script>

{#snippet result(m: Made, loop: boolean, id: string)}
  <div class="made" data-testid={id}>
    <audio src={m.play} controls {loop} aria-label={m.sound.name}></audio>
    <div class="row">
      <button type="button" class="primary" disabled={!!busy || m.kept || officialKbActive()} onclick={() => keep(m)}>{m.kept ? 'Saved in this space' : 'Save to this space'}</button>
      <a href={m.play} download="{m.sound.name.replace(/[^\w -]+/g, '').trim().slice(0, 40) || 'sound'}.wav">Download</a>
      <span class="quiet">{(m.blob.size / 1e6).toFixed(1)} MB</span>
    </div>
  </div>
{/snippet}

<div class="sound" class:page={!only}>
  {#if !only}<header>
    <h1>Music and voice</h1>
    <p>Make a tune, or have a text read aloud, and keep it in this space. Everything is made on your own device, and nothing is sent. <a href="/settings/plugins">All plugins</a></p>
  </header>{/if}
  {#if error}<p class="bad" role="alert">{error}</p>{/if}

  <div class="cols">
    {#if only !== 'voice'}<section>
      <h2>A simple tune</h2>
      <p>Made by rule, with no AI and nothing to download. It goes round without a gap, so it can play behind a story.</p>
      <div class="choices" role="group" aria-label="Mood">
        {#each Object.entries(MOODS) as [id, m] (id)}<button type="button" aria-pressed={mood === id} onclick={() => (mood = id as Mood)}>{m.name}</button>{/each}
      </div>
      <div class="choices" role="group" aria-label="Length">
        {#each LENGTHS as n (n)}<button type="button" aria-pressed={seconds === n} onclick={() => (seconds = n)}>{n} seconds</button>{/each}
      </div>
      <button type="button" class="primary" disabled={!!busy} onclick={makeTune}>{busy === 'tune' ? 'Making it…' : tune ? 'Make another' : 'Make a tune'}</button>
      {#if tune}{@render result(tune, true, 'tune')}{/if}
    </section>{/if}

    {#if only !== 'music'}<section>
      <h2>Read a text aloud</h2>
      <p>A computer voice, the one Shelly uses. It reads English. The first time, it downloads about 88 MB and keeps it in this browser.</p>
      <label>Text <textarea bind:value={text} rows="5" maxlength={MAX_SPOKEN} placeholder="Once there was a young fox…"></textarea></label>
      <span class="quiet">{text.trim().length} of {MAX_SPOKEN} characters</span>
      <label>Voice
        <select bind:value={voice}>{#each KOKORO_VOICES as v (v.id)}<option value={v.id}>{v.label}, {v.accent === 'US' ? 'American' : 'British'}</option>{/each}</select>
      </label>
      <button type="button" class="primary" disabled={!!busy || !text.trim()} onclick={makeSpeech}>{busy === 'speech' ? 'Reading…' : 'Read it aloud'}</button>
      {#if busy === 'speech'}
        <p class="quiet" role="status">{voiceLoad.status === 'loading' ? (voiceLoad.phase === 'download' ? `Downloading the voice: ${voiceLoad.pct}%` : 'Starting the voice…') : `${sentences} ${sentences === 1 ? 'sentence' : 'sentences'} read`}</p>
      {/if}
      {#if speech}{@render result(speech, false, 'speech')}{/if}
    </section>{/if}
  </div>

  {#if only !== 'voice'}<section class="box" data-testid="music">
    <h2>Music from a description</h2>
    <p>Say what it should sound like. A music model makes it, on a computer with its own graphics card: no browser or phone can run it. <a href="/settings/plugins#make-music">What it needs</a></p>
    {#if !gen.capabilities}<RunnerConnect />
    {:else if !gen.available('music')}<p class="quiet">{gen.reason('music')}</p>
    {:else}
      <label>What it should sound like <textarea bind:value={words} rows="3" maxlength="500" placeholder="Playful strings and flute, bouncy, a small fox exploring an island"></textarea></label>
      <div class="choices" role="group" aria-label="Length of the music">
        {#each MUSIC_SECONDS as n (n)}<button type="button" aria-pressed={length === n} onclick={() => (length = n)}>{n < 60 ? `${n} seconds` : n === 60 ? '1 minute' : `${n / 60} minutes`}</button>{/each}
      </div>
      <button type="button" class="primary" disabled={gen.busy || !words.trim() || officialKbActive()} onclick={makeMusic}>Make music</button>
    {/if}
    {#each pieces as r (r.id)}
      <div class="made" data-testid="piece">
        <p><strong>{r.prompt}</strong><br /><span class="quiet" role="status">{stateOf(r)}</span></p>
        {#if gen.previews[r.id]}
          <audio src={gen.previews[r.id]} controls aria-label={r.prompt}></audio>
          <a href={gen.previews[r.id]} download="music.mp3">Download</a>
        {:else if !gen.isFinished(r.id)}<button type="button" disabled={gen.busy} onclick={() => cancelJob(r)}>Stop</button>{/if}
      </div>
    {/each}
    {#if gen.error}<p class="bad" role="alert">{gen.error}</p>{/if}
  </section>{/if}

  <section>
    <h2>Sounds in this space</h2>
    {#if kept.length === 0}<p class="quiet">None yet.</p>{/if}
    <ul>
      {#each kept as k (k.iri)}
        <li data-testid="kept-sound">
          <span>{k.name}</span>
          <audio src={k.url} controls preload="metadata" aria-label={k.name}></audio>
          {#if k.mine && !officialKbActive()}<button type="button" onclick={() => remove(k.iri)}>{removing === k.iri ? 'Yes, delete it' : 'Delete'}</button>{/if}
        </li>
      {/each}
    </ul>
  </section>
</div>

<style>
  .sound { display: grid; gap: 1.1rem; color: var(--ink); } .page { max-width: 980px; margin: 0 auto; padding: 1.2rem 1rem 8rem; }
  h1 { font-size: 1.4rem; margin: 0; } h2 { font-size: 1rem; margin: 0; }
  p { margin: 0; font-size: 0.9rem; line-height: 1.5; overflow-wrap: anywhere; }
  .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr)); gap: 1rem; align-items: start; }
  .cols section, .box { padding: 1rem; border: 1px solid var(--line); border-radius: var(--rad); background: var(--surface); }
  section { display: grid; gap: 0.75rem; min-width: 0; justify-items: start; }
  .choices, .row { display: flex; flex-wrap: wrap; gap: 0.45rem; align-items: center; }
  .made { display: grid; gap: 0.6rem; width: 100%; }
  audio { width: 100%; max-width: 26rem; }
  button { min-height: 44px; padding: 0.4rem 0.9rem; font: inherit; font-size: 0.86rem; color: var(--ink-2); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-sm); cursor: pointer; }
  button[aria-pressed='true'] { color: var(--accent); background: var(--accent-soft); border-color: var(--accent); }
  button.primary { color: var(--bg); background: var(--accent); border-color: var(--accent); font-weight: 600; }
  button:disabled { opacity: 0.6; cursor: default; }
  label { display: grid; gap: 0.3rem; width: 100%; font-size: 0.82rem; }
  textarea, select { width: 100%; min-height: 44px; box-sizing: border-box; padding: 0.55rem; font: inherit; font-size: 0.9rem; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-sm); }
  textarea { resize: vertical; }
  ul { list-style: none; margin: 0; padding: 0; width: 100%; }
  li { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: center; padding: 0.7rem 0; border-top: 1px solid var(--line); font-size: 0.9rem; }
  li span { flex: 1 1 12rem; overflow-wrap: anywhere; } li audio { flex: 1 1 16rem; }
  .quiet { color: var(--muted); font-size: 0.8rem; }
  .bad { color: var(--danger); }
</style>
