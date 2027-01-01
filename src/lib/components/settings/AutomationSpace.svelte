<script lang="ts">
  /**
   * Listeners and actions (F343): pick the space that defines them, and see what it says. It shows;
   * it does not run or edit. The listener runs on a computer that stays on, and the work is n8n's.
   */
  import { readAutomations, type Automations } from '$lib/automation/listeners';
  import { KBaseDB } from '$lib/storage/db';
  import { getRegistry } from '$lib/storage/kb-registry';
  import { settings, updateSettings } from '$lib/stores/settings.svelte';

  const spaces = getRegistry();
  const chosen = $derived(settings().automationSpaceId ?? '');
  let found = $state<Automations | null>(null);
  let error = $state('');

  $effect(() => {
    const id = chosen;
    found = null; error = '';
    if (!id) return;
    if (!spaces.some((s) => s.id === id)) { error = 'That space is no longer on this browser. Pick another.'; return; }
    void (async () => {
      const db = new KBaseDB(id);
      try {
        const rows = await db.statements.where('status').anyOf('confirmed', 'refined').toArray();
        if (id === chosen) found = readAutomations(rows.map((r) => ({ s: r.s.value, p: r.p.value, o: r.o.value })));
      } catch (e) { if (id === chosen) error = e instanceof Error ? e.message : String(e); } finally { db.close(); }
    })();
  });
  const HEARS = { message: 'messages', place: 'positions', silent: 'a device gone quiet', back: 'a device back' };
</script>

<section aria-label="Listeners and actions" data-testid="automation-space">
  <h3>Listeners and actions</h3>
  <p>A listener hears something, such as a text on your mesh radio, and hands it to a workflow in your n8n. Both are defined in a space. This shows what that space says; the listener itself runs on a computer that stays on.</p>
  <label>Space that defines them
    <select value={chosen} onchange={(e) => void updateSettings({ automationSpaceId: e.currentTarget.value || undefined })}>
      <option value="">None</option>
      {#each spaces as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
    </select>
  </label>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if found}
    {#if !found.listeners.length && !found.actions.length && !found.problems.length}
      <p role="status">This space defines no listeners or actions yet.</p>
    {:else}
      <ul>
        {#each found.listeners as l (l.iri)}
          <li><strong>{l.name}</strong> <em>{l.on ? 'on' : 'off'}</em>
            <small>Hears {l.hears.map((h) => HEARS[h]).join(', ') || 'nothing'}{l.channels.length ? ` on ${l.channels.join(', ')}` : ''}. {l.actions.length ? `Hands to ${l.actions.map((i) => found!.actions.find((a) => a.iri === i)?.name).join(', ')}.` : 'Only writes it down.'}</small></li>
        {/each}
        {#each found.actions as a (a.iri)}
          <li><strong>{a.name}</strong> <em>{a.on ? 'on' : 'off'}</em>
            <small>Workflow at {a.path} in your n8n. {a.mayAnswer ? 'Its reply is sent back.' : 'Its reply is not sent back.'}</small></li>
        {/each}
        {#each found.devices as d (d.iri)}
          <li><strong>{d.name}</strong> <small>Should be heard every {d.everyMs / 60_000} minutes.</small></li>
        {/each}
      </ul>
      {#each found.problems as p (p)}<p class="warn">⚠ {p}</p>{/each}
      <p>On and off here is what the space says. Whether a listener is running is known only on its own computer.</p>
    {/if}
  {/if}
</section>

<style>
  section { display: grid; gap: 0.6rem; margin-top: 1.2rem; padding-top: 1rem; border-top: 1px solid var(--line); }
  h3 { margin: 0; font-size: 0.95rem; }
  p, small { margin: 0; color: var(--muted); font-size: 0.8rem; line-height: 1.5; overflow-wrap: anywhere; }
  label { display: grid; gap: 0.3rem; font-size: 0.8rem; }
  select { min-height: 44px; max-width: 100%; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { padding: 0.5rem 0; border-bottom: 1px solid var(--line); font-size: 0.88rem; }
  li small { display: block; }
  em { font-style: normal; font-size: 0.76rem; color: var(--muted); }
  .warn { color: var(--text); }
</style>
