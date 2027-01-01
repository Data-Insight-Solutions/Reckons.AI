<script lang="ts">
  /**
   * Mesh radio (F335): text over a Meshtastic radio on a USB cable. A plugin's page, reached from
   * its card; no navigation tab. No AI, no account, no network.
   */
  import { onMount, tick, untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import { mesh, type RadioPort } from '$lib/mesh/session.svelte';
  import { EVERYONE, MAX_TEXT_BYTES, textBytes } from '$lib/mesh/meshtastic';
  import { keepSource } from '$lib/ingest/keep-source';
  import { chooseBluetoothRadio, type BluetoothChooser } from '$lib/mesh/bluetooth';
  import { keepPlaces, PLACE_FROM } from '$lib/mesh/places';
  import { officialKbActive } from '$lib/stores/official-kb.svelte';

  type Serial = { requestPort(): Promise<RadioPort> };
  let serial = $state<Serial | null | undefined>(undefined);
  let air = $state<BluetoothChooser | null>(null);
  onMount(() => { const has = navigator as Navigator & { serial?: Serial; bluetooth?: BluetoothChooser }; air = has.bluetooth ?? null; serial = has.serial ?? null; });

  let text = $state('');
  let target = $state('c0');
  let error = $state('');
  let hint = $state('');
  let kept = $state('');
  let list = $state<HTMLElement>();

  /** Answers go where the last message came from, until a person picks: a private message must not be answered in public by accident. */
  let picked = false;
  $effect(() => {
    const last = mesh.texts.filter((t) => !t.mine).at(-1);
    if (last && !picked && !untrack(() => text.trim())) target = last.to === EVERYONE ? `c${last.channel}` : `n${last.from}`;
  });
  const open = $derived(target[0] === 'c' && mesh.channels.find((c) => `c${c.index}` === target)?.open);
  const size = $derived(textBytes(text.trim()));
  const people = $derived([...mesh.nodes.values()].filter((n) => n.num !== mesh.me).sort((a, b) => b.lastHeard - a.lastHeard));
  const unkept = $derived(mesh.texts.filter((t) => !t.kept));
  const on = $derived(mesh.status === 'on');

  $effect(() => { void mesh.texts.length; void tick().then(() => list?.scrollTo({ top: list.scrollHeight })); });

  async function connect(by: 'cable' | 'bluetooth') {
    error = ''; hint = '';
    let port: RadioPort;
    try { port = by === 'cable' ? await serial!.requestPort() : await chooseBluetoothRadio(air!); } catch (e) {
      // The browser says the same thing for "closed the list" and "the list was empty", so say what to do about both.
      const why = e instanceof Error && e.name !== 'NotFoundError' ? ` The browser said: ${e.message}` : '';
      hint = by === 'cable'
        ? `No radio was chosen. If your radio was not in the list: try another USB cable, since many only charge. On Linux, Chromium installed as a Snap cannot see USB radios; use Chrome, Edge or Chromium from another package.${why}`
        : `No radio was chosen. If yours was not in the list: move closer, and disconnect the phone app from it first, since a radio talks to one device at a time.${why}`;
      return;
    }
    await mesh.connect(port);
  }
  async function send() {
    if (!size || size > MAX_TEXT_BYTES) return;
    error = '';
    try {
      const num = Number(target.slice(1));
      await (target[0] === 'n' ? mesh.send(text.trim(), num) : mesh.send(text.trim(), EVERYONE, num));
      text = '';
    } catch (e) { error = e instanceof Error ? e.message : String(e); }
  }
  async function keep() {
    error = ''; kept = '';
    const saving = [...unkept];
    try {
      const { source, text: stored } = await keepSource({
        title: `Mesh messages, ${new Date().toLocaleString()}`, text: mesh.transcript(saving), kind: 'note', folder: 'Mesh radio',
      });
      if (stored !== 'kept') throw new Error('This browser could not store the messages. Copy them before you leave this page.');
      for (const t of saving) t.kept = true;
      kept = source.title;
    } catch (e) { error = e instanceof Error ? e.message : String(e); }
  }
  const located = $derived([...mesh.nodes.values()].filter((n) => n.place));
  let placed = $state(0);
  async function toMap() {
    error = ''; placed = 0;
    try { placed = await keepPlaces(located); } catch (e) { error = e instanceof Error ? e.message : String(e); }
  }
  const STATE = { sending: 'sending…', sent: 'sent', relayed: 'passed on by another radio', delivered: 'delivered', unconfirmed: 'sent, not confirmed', failed: 'not sent' };
  const heard = (at: number) => !at ? 'not heard yet' : Date.now() - at < 3_600_000 ? `heard ${Math.max(1, Math.round((Date.now() - at) / 60_000))} min ago` : `heard ${new Date(at).toLocaleDateString()}`;
</script>

<svelte:head><title>Mesh radio · Reckons.AI</title></svelte:head>

<main class="mesh">
  <header>
    <h1>Mesh radio</h1>
    <p>Send and receive short texts with a Meshtastic radio and see where the radios are, with no internet and no phone network. <a href="/settings/plugins">All plugins</a></p>
  </header>

  {#if serial === null && !air}
    <p class="box" role="status">This browser cannot reach a radio. Use Chrome or Edge on a computer, or Chrome on an Android phone. iPhones, Firefox and Safari cannot do it.</p>
  {:else if on}
    <div class="row"><p><span class="dot" aria-hidden="true"></span> Connected as <strong>{mesh.me === null ? '' : mesh.nameOf(mesh.me)}</strong></p>
      <button onclick={() => mesh.disconnect()}>Disconnect</button></div>
    {#if mesh.region === 0}<p class="box warn">⚠ This radio does not know which country it is in, so it will not transmit. Set its region in the Meshtastic app first.</p>{/if}
  {:else}
    <div class="box">
      <p>By cable: use one that carries data; some only charge. By Bluetooth: the radio asks for its PIN, shown on its screen or in the Meshtastic app. A radio talks to one device at a time, so disconnect it from your phone first.</p>
      <div class="row">
        {#if serial !== null}<button class="primary" onclick={() => connect('cable')} disabled={!serial || mesh.status === 'connecting'}>{mesh.status === 'connecting' ? 'Connecting…' : 'Connect by cable'}</button>{/if}
        {#if air}<button onclick={() => connect('bluetooth')} disabled={mesh.status === 'connecting'}>Connect by Bluetooth</button>{/if}
        {#if mesh.status === 'connecting'}<button onclick={() => mesh.cancel()}>Cancel</button>{/if}
      </div>
    </div>
  {/if}
  {#if mesh.error}<p role="alert">{mesh.error}</p>{:else if hint && !on}<p role="status">{hint}</p>{/if}

  {#if on || mesh.texts.length}
    <div class="cols">
      <section aria-label="Messages">
        <h2>Messages</h2>
        <ol class="texts" bind:this={list} aria-live="polite">
          {#each mesh.texts as t (`${t.from}-${t.id}`)}
            <li class:mine={t.mine}>
              <small>{mesh.nameOf(t.from)} {t.to === EVERYONE ? `· ${mesh.channels.find((c) => c.index === t.channel)?.name ?? `Channel ${t.channel}`}` : `→ ${mesh.nameOf(t.to)}`} · {new Date(t.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
              <p>{t.text}</p>
              {#if t.state}<small class:bad={t.state === 'failed'}>{STATE[t.state]}{t.why ? `: ${t.why}` : ''}</small>{/if}
            </li>
          {:else}<li class="none">No messages yet.</li>{/each}
        </ol>
        {#if on}
          <form onsubmit={(e) => { e.preventDefault(); void send(); }} aria-label="Send a message">
            <label>To<select bind:value={target} onchange={() => (picked = true)}>
              {#each mesh.channels as c (c.index)}<option value={`c${c.index}`}>Everyone on {c.name}{c.open ? ' (public)' : ''}</option>{/each}
              {#each people as n (n.num)}<option value={`n${n.num}`}>{n.name}</option>{/each}
            </select></label>
            <label class="grow">Message<input type="text" bind:value={text} autocomplete="off" /></label>
            <button type="submit" class="primary" disabled={!size || size > MAX_TEXT_BYTES}>Send</button>
          </form>
          <p class="quiet" class:bad={size > MAX_TEXT_BYTES}>{size} of {MAX_TEXT_BYTES} bytes. {open ? 'Public: any Meshtastic radio in range can read it, and others pass it on.' : target[0] === 'c' ? 'Only radios that have this channel can read it. Others may pass it on.' : 'Meant for one radio. Others may pass it on.'}</p>
        {/if}
        {#if error}<p role="alert">{error}</p>{/if}
        {#if mesh.texts.length}
          <div class="row">
            <p class="quiet">{unkept.length ? `${unkept.length} not saved. Messages are gone when you close this page unless you save them.` : 'All saved.'}</p>
            <button onclick={keep} disabled={!unkept.length || officialKbActive()}>Save to Sources</button>
          </div>
          {#if kept}<p role="status">Saved as “{kept}”, in the folder Mesh radio. <button class="link" onclick={() => goto('/?perspective=sources')}>Open Sources</button></p>{/if}
        {/if}
      </section>
      <section aria-label="Radios">
        <h2>Radios ({people.length})</h2>
        <ul class="people">{#each people as n (n.num)}
          <li><strong>{n.name}</strong> <small>{heard(n.lastHeard)}{n.hops !== null ? n.hops === 0 ? ' · direct' : ` · ${n.hops} hop${n.hops === 1 ? '' : 's'} away` : ''}{n.rssi ? ` · ${n.rssi} dBm` : ''}</small>
            <small class="where">{n.place ? `${n.place.lat.toFixed(5)}, ${n.place.lon.toFixed(5)}${n.place.within ? `, within ${n.place.within >= 1000 ? `${(n.place.within / 1000).toFixed(1)} km` : `${Math.max(1, Math.round(n.place.within))} m`}` : ''} · ${PLACE_FROM[n.place.from]}` : 'has not said where it is'}</small></li>
        {:else}<li class="none">No other radio heard yet. New ones can take a few minutes to say who they are.</li>{/each}</ul>
        <h2>On the map</h2>
        <p class="quiet">{located.length ? `${located.length} of ${mesh.nodes.size} radios say where they are, yours included if it does.` : 'No radio has said where it is. One needs its own satellite receiver, or a phone connected to it that shares its location.'}</p>
        {#if located.length}<button onclick={toMap} disabled={officialKbActive()}>Put them on the map</button>{/if}
        {#if placed}<p role="status">{placed} saved. <button class="link" onclick={() => goto('/?layout=map')}>Open the map</button></p>{/if}
      </section>
    </div>
  {/if}
</main>

<style>
  .mesh { max-width: 980px; margin: 0 auto; padding: 1.2rem 1rem 8rem; display: grid; gap: 0.9rem; }
  h1 { font-size: 1.4rem; margin: 0; } h2 { font-size: 0.95rem; margin: 0 0 0.5rem; }
  p { margin: 0; font-size: 0.9rem; line-height: 1.5; overflow-wrap: anywhere; }
  .box { display: grid; gap: 0.7rem; justify-items: start; padding: 0.9rem; border: 1px solid var(--line); border-radius: var(--rad); background: var(--surface); }
  .warn { border-color: var(--warn, #d9a441); }
  .row { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: center; justify-content: space-between; }
  .dot { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 50%; background: var(--accent); }
  .cols { display: grid; grid-template-columns: minmax(0, 2.2fr) minmax(0, 1fr); gap: 1.2rem; }
  section { display: grid; gap: 0.6rem; align-content: start; min-width: 0; }
  .texts, .people { list-style: none; margin: 0; padding: 0; }
  .texts { display: flex; flex-direction: column; gap: 0.5rem; height: clamp(160px, calc(100dvh - 520px), 60dvh); overflow: auto; padding: 0.7rem; border: 1px solid var(--line); border-radius: var(--rad); }
  .texts li:not(.none) { max-width: 85%; padding: 0.5rem 0.7rem; border: 1px solid var(--line); border-radius: var(--rad-sm); background: var(--surface); }
  .texts .mine { align-self: flex-end; border-color: var(--accent); }
  .people li { padding: 0.5rem 0; border-bottom: 1px solid var(--line); font-size: 0.88rem; }
  .none, .quiet, small { color: var(--muted); } .none, .quiet { font-size: 0.8rem; } small { font-size: 0.74rem; }
  .where { display: block; }
  .bad { color: var(--danger, #e5484d); }
  form { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: end; }
  label { display: grid; gap: 0.25rem; font-size: 0.78rem; } .grow { flex: 1 1 200px; }
  input, select, button { min-height: 44px; box-sizing: border-box; } input { width: 100%; min-width: 0; } select { max-width: 100%; }
  .link { background: transparent; border: none; color: var(--accent); padding: 0; min-height: 0; text-decoration: underline; }
  @media (max-width: 760px) { .cols { grid-template-columns: minmax(0, 1fr); } }
</style>
