<script lang="ts">
  /** The jobs asked for here, what can be made here, and the line on the whole computer (F294.10). */
  import RunnerConnect from '$lib/components/RunnerConnect.svelte';
  import { cancelJob, generationJobs as gen, retryJob } from '$lib/stores/generation-jobs.svelte';
  import { GENERATION_STAGES, STAGE_LABELS } from '$lib/generation/protocol';
  import { ago, duration, type WebSnapshot } from '$lib/device/agent-watch-view';
  import { STATE_WORDS, jobRows, type JobRow } from './studio';
  let { live, watching, now }: { live: WebSnapshot | null; /** Reckons.AI runs from this computer, so it can be asked. */ watching: boolean; now: Date } = $props();
  let all = $state(false), problem = $state('');
  const rows = $derived(jobRows(gen.requests, gen.jobs, gen.attached)), shown = $derived(all ? rows : rows.slice(0, 8)), busy = $derived(rows.filter((r) => r.state === 'running' || r.state === 'queued' || r.state === 'saving').length);
  const queue = $derived(live?.queue), waiting = $derived(queue && 'queued' in queue ? queue.queued : 0), working = $derived(live?.jobs?.running ?? []), finished = $derived((live?.jobs?.finished ?? []).slice(0, 5));
  async function run(what: () => Promise<unknown>) { problem = ''; try { await what(); } catch (e) { problem = e instanceof Error ? e.message : String(e); } }
  const when = (r: JobRow) => { const t = gen.queuedAt(r.request.id); return t ? ago(new Date(t).toISOString(), now) : ''; };
</script>

<section aria-labelledby="jobs" data-testid="studio-jobs">
  <h2 id="jobs">Jobs {#if busy}<span class="many">{busy}</span>{/if}</h2>
  <RunnerConnect compact />
  {#if gen.capabilities}<ul class="can">{#each GENERATION_STAGES as s (s)}<li class:off={!gen.available(s)} title={gen.available(s) ? '' : gen.reason(s)}>{STAGE_LABELS[s]}{gen.available(s) ? '' : ': not here'}</li>{/each}</ul>{/if}
  {#if rows.length}
    <ol>{#each shown as r (r.request.id)}
      <li data-state={r.state}>
        <span class="state">{STATE_WORDS[r.state]}{r.line ? `, ${r.line}` : ''}</span>
        <span class="what"><b>{STAGE_LABELS[r.request.stage]}</b> {r.request.prompt}{#if r.error}<em>{r.error}</em>{/if}</span>
        <span class="soft">{r.seconds ? `took ${duration(r.seconds * 1000)}` : when(r)}</span>
        {#if r.state === 'queued' || r.state === 'running'}<button type="button" disabled={gen.busy} onclick={() => run(() => cancelJob(r.request))}>Stop</button>
        {:else if r.state === 'failed' || r.state === 'cancelled'}<button type="button" disabled={gen.busy || !gen.available(r.request.stage)} onclick={() => run(() => retryJob(r.request, gen.originOf(r.request.id)))}>Try again</button>{/if}
      </li>{/each}</ol>
    {#if rows.length > 8}<button type="button" onclick={() => (all = !all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>{/if}
  {:else}<p>Nothing has been asked for yet. New pictures, videos, scenes and music show here while they are made.</p>{/if}
  {#if problem || gen.error}<p class="bad" role="alert">{problem || gen.error}</p>{/if}

  <h3>The whole computer</h3>
  {#if live}
    <p>{working.length ? `Working on ${working.map((j) => j.name).join(', ')}` : 'No other job is running'}. {waiting} waiting{queue?.kind.startsWith('paused') ? ', and the line is paused' : ''}. {live.ollama.up ? (live.ollama.loaded.length ? `Language model in memory: ${live.ollama.loaded.map((m) => m.name).join(', ')}.` : 'No language model is in memory.') : 'Ollama does not answer.'}</p>
    {#if finished.length}<details><summary>Finished lately</summary><ul>{#each finished as f, i (i)}<li>{f.name ?? 'A job'}: {f.exitCode === 0 ? 'done' : 'failed'} <span class="soft">{ago(f.endedAt ?? f.startedAt, now)}</span></li>{/each}</ul></details>{/if}
  {:else if watching}<p class="soft">The watcher is not running. Start it in <a href="/settings/device">Settings, This device</a> to see every job here.</p>
  {:else}<p class="soft">Shows only when Reckons.AI runs from this computer.</p>{/if}
</section>
