<script lang="ts">
  import '$lib/styles/global.css';
  import { onMount } from 'svelte';
  import { SPELLS, matchSpoken, supportedSpells, type Spell } from '$lib/game/spells/registry';
  import { DEFAULT_SETTINGS, SETTING_RULES, exportSettings, importSettings, loadSettings, owlSettingsCommand, saveSettings, validateSettings, type SpellSettings, type SettingsKey } from '$lib/game/spells/settings';
  import { startOwl, stepOwl, restoreTutorial, saveTutorial, TUTORIAL_KEY } from '$lib/game/spells/owl';
  import { SCENES, sceneForLesson, type SceneName } from '$lib/game/spells/scenes';
  import type { GameView, SpellGame, ShoutMeter } from '$lib/game/engine/spell-poc';
  import type { GameSpaces } from '$lib/game/spells/spaces';
  import type { ObjectiveKind } from '$lib/game/spells/objectives';

  let host: HTMLDivElement;
  let engine: SpellGame | undefined, meter: ShoutMeter | undefined, spaces: GameSpaces | undefined;
  let view = $state<GameView | null>(null), ready = $state(false), fatal = $state(''), notice = $state('');
  let settings = $state<SpellSettings>({ ...DEFAULT_SETTINGS }), draft = $state<SpellSettings>({ ...DEFAULT_SETTINGS });
  let spells = $state<readonly Spell[]>(SPELLS), highlighted = $state('wingardium-leviosa');
  let owl = $state(startOwl()), panel = $state<'settings' | 'book' | 'targets' | null>(null);
  let mic = $state<'off' | 'requesting' | 'on'>('off'), energy = $state(0), command = $state('');
  let spaceReady = $state(false), paused = $state(false), started = $state(false), lastResult = '', micAttempt = 0;
  let saving = $state(false);
  let sceneName = $state<SceneName>('room');
  const scene = $derived(SCENES[sceneName]);
  let fileInput = $state<HTMLInputElement>();
  const available = $derived(supportedSpells(spells));
  const activeSpell = $derived(available.find(spell => spell.id === highlighted) ?? available[0]);
  const ended = $derived(view && view.objective.status !== 'running');
  const lessonReady = $derived(owl.phase === 'setup' || owl.phase === 'complete');
  const labels: Record<SettingsKey, string> = { balloonCount: 'Balloons', boxInterval: 'Box interval (seconds)', micGain: 'Mic gain',
    buoyancyDecay: 'Buoyancy decay', fallHeight: 'Fall height', shoutThreshold: 'Shout threshold', spellHints: 'Spell hints', owl: 'Owl', spellLock: 'Spell lock', clickToCast: 'Tap to cast' };

  onMount(() => {
    let cancelled = false;
    settings = loadSettings(localStorage);
    try { owl = restoreTutorial(sessionStorage.getItem(TUTORIAL_KEY)); } catch { /* Tutorial still works without session storage. */ }
    sceneName = sceneForLesson(owl.level);
    const hide = () => { if (document.hidden) { micAttempt++; meter?.stop(); mic = 'off'; } };
    document.addEventListener('visibilitychange', hide);
    (async () => {
      try {
        const module = await import('$lib/game/engine/spell-poc');
        if (cancelled) return;
        try {
          const { openGameSpaces } = await import('$lib/game/spells/spaces');
          if (cancelled) return;
          const opened = await openGameSpaces(snapshot => {
            if (cancelled) return;
            settings = snapshot.settings; spells = snapshot.spells; engine?.configure(settings);
            if (snapshot.warnings.length) notice = snapshot.warnings.join(' ');
          }, message => { if (!cancelled) notice = message; });
          if (cancelled) { opened.dispose(); return; }
          spaces = opened; spaceReady = true;
          const kb = new URL(location.href).searchParams.get('kb');
          const requested = (Object.keys(SCENES) as SceneName[]).find(name => opened.ids[name] === kb);
          if (requested) {
            sceneName = requested;
            if (owl.phase !== 'sandbox') owl = restoreTutorial(JSON.stringify({ version: 1, level: requested === 'room' ? 1 : requested === 'workshop' ? 2 : 3, unlocked: false }));
          }
        } catch (error) { notice = `Space storage unavailable; playing with local settings. ${message(error)}`; }
        if (cancelled) return;
        const game = await module.createSpellGame(host, {
          settings, scene: SCENES[sceneName],
          onChange(next) {
            if (cancelled) return;
            view = next;
            if (next.objective.status !== 'running' && lastResult !== next.objective.status) {
              lastResult = next.objective.status;
              owl = stepOwl(owl, { type: 'result', status: next.objective.status });
            }
          },
          onCast(spell) { owl = stepOwl(owl, { type: 'cast', effect: spell.effect }); notice = `${spell.incantation} · ${spell.description}`; },
          onTargetTap() { if (activeSpell) cast(activeSpell); },
        });
        if (cancelled) { game.dispose(); return; }
        engine = game;
        meter = module.createShoutMeter(value => { energy = value; }, () => { if (activeSpell) cast(activeSpell); });
        ready = true;
      } catch (error) { if (!cancelled) fatal = `The room could not open. ${message(error)}`; }
    })();
    return () => { cancelled = true; micAttempt++; meter?.dispose(); engine?.dispose(); spaces?.dispose(); document.removeEventListener('visibilitychange', hide); };
  });

  $effect(() => { engine?.pause(paused || panel !== null || owl.phase === 'complete'); });
  function message(error: unknown) { return error instanceof Error ? error.message : String(error); }
  function begin(kind: ObjectiveKind = scene.objective) {
    lastResult = ''; paused = false; notice = ''; panel = null; started = true;
    if (owl.phase !== 'sandbox') owl = stepOwl(owl, { type: 'start' });
    engine?.reset(kind);
  }
  function nextLesson() {
    owl = stepOwl(owl, { type: 'next' });
    try { sessionStorage.setItem(TUTORIAL_KEY, saveTutorial(owl)); } catch { /* The graph leap remains available. */ }
    if (owl.phase === 'sandbox') { begin(); notice = owl.message; }
    else goScene(sceneForLesson(owl.level));
  }
  function goScene(name: SceneName) {
    if (name === sceneName) { begin(); return; }
    try {
      if (!spaces) throw new Error('Space storage is unavailable. Reload to reconnect the lesson spaces.');
      spaces.play(name);
    } catch (error) { notice = message(error); }
  }
  function cast(spell: Spell) {
    if (settings.spellLock && spell.id !== highlighted) { notice = 'Unlock the ready spell to choose another.'; return; }
    highlighted = spell.id;
    if (!engine?.cast(spell)) notice = panel ? 'Close the panel to cast.' : 'Tap an object first, then cast. Start a round if the room is waiting.';
  }
  async function toggleMode(key: 'spellLock' | 'clickToCast') {
    try { await applySettings({ ...settings, [key]: !settings[key] }); }
    catch (error) { notice = message(error); }
  }
  function openPanel(next: typeof panel) { panel = next; if (next === 'settings') draft = { ...settings }; }
  async function applySettings(next: SpellSettings) {
    if (!ready || saving) throw new Error('Wait for the spellbook to finish saving.');
    saving = true;
    try {
      const checked = validateSettings(next);
      if (spaces) await spaces.writeSettings(checked);
      else saveSettings(localStorage, checked);
      settings = checked; engine?.configure(settings);
      notice = spaceReady ? 'Saved in the spellbook.' : 'Saved on this device. Space storage is unavailable.';
    } finally { saving = false; }
  }
  async function saveDraft() {
    try { await applySettings(draft); panel = null; } catch (error) { notice = message(error); }
  }
  async function importFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > 16_384) throw new Error('Settings files must be smaller than 16 KB.');
      const imported = importSettings(await file.text()); await applySettings(imported); draft = { ...imported }; notice = 'Settings imported into the spellbook.';
    } catch (error) { notice = message(error); } finally { input.value = ''; }
  }
  function downloadSettings() {
    const url = URL.createObjectURL(new Blob([exportSettings(settings)], { type: 'application/json' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'reckons-spells.json'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function sendCommand(event: SubmitEvent) {
    event.preventDefault();
    try {
      const updated = owlSettingsCommand(command, settings);
      if (updated) await applySettings(updated);
      else {
        const summon = command.trim().toLowerCase().match(/^accio (potion|book|lantern)$/);
        const target = summon && view?.objects.find(object => object.kind === summon[1] && object.iri);
        if (target) engine?.select(target.id);
        const spell = matchSpoken(summon ? 'accio' : command, spells);
        if (spell) cast(spell);
        else notice = 'Try “set balloons to 8”, “Accio lantern”, or an incantation from the spellbook.';
      }
      command = '';
    } catch (error) { notice = message(error); }
  }
  async function toggleMic() {
    const attempt = ++micAttempt;
    if (mic !== 'off') { meter?.stop(); mic = 'off'; return; }
    mic = 'requesting';
    try {
      // Called directly by the tap. start() creates/resumes AudioContext and requests permission before its first await.
      await meter?.start(() => settings);
      if (attempt === micAttempt && mic === 'requesting') { mic = 'on'; notice = 'Local sound trigger on. Select an object, choose a spell, then make a sound. This does not recognise words.'; }
    } catch (error) { if (attempt === micAttempt) { mic = 'off'; notice = `Microphone unavailable: ${message(error)} Spell chips still work.`; } }
  }
  function visit(name: SceneName | 'book') { try { spaces?.visit(name); } catch (error) { notice = message(error); } }
  function keydown(event: KeyboardEvent) { if (event.key === 'Escape') { panel = null; engine?.charge(false); } }
  function focusPanel(element: HTMLElement) {
    const previous = document.activeElement as HTMLElement | null;
    element.querySelector<HTMLButtonElement>('button')?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const controls = [...element.querySelectorAll<HTMLElement>('button:not(:disabled), input:not([type="file"]), select, a[href]')];
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    element.addEventListener('keydown', trap);
    return { destroy() { element.removeEventListener('keydown', trap); previous?.focus(); } };
  }
</script>

<svelte:head>
  <title>Spell Canvas · Reckons.AI</title>
  <meta name="description" content="A little room for curious magic. A local spell game with balloons, a helpful Owl, and surprising endings." />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
</svelte:head>
<svelte:window onkeydown={keydown} onpointerup={() => engine?.charge(false)} onpointercancel={() => engine?.charge(false)} onblur={() => engine?.charge(false)} />

<main class="spell-canvas" class:forest={view?.objective.status === 'alternate'}>
  <div class="room" bind:this={host}></div>
  <header class="hud">
    <a class="brand" href="/" aria-label="Back to Reckons.AI">Reckons<span>.AI</span></a>
    <div class="round-info">
      <span class="eyebrow">{owl.phase === 'sandbox' ? 'Free play' : `Lesson ${owl.level} / 3`}</span>
      <strong>{scene.title}</strong>
    </div>
    <div class="score" aria-label="Seconds aloft">{(view?.objective.elapsed ?? 0).toFixed(1)}<span> sec</span></div>
    <button class="icon-button" onclick={() => { paused = !paused; }} disabled={!ready || !!ended || lessonReady} aria-label={paused ? 'Resume game' : 'Pause game'}>{paused ? 'Play' : 'Pause'}</button>
    <button class="icon-button" onclick={() => openPanel('settings')} disabled={!ready} aria-label="Room settings">Tune</button>
  </header>

  {#if ready && owl.phase === 'playing' && settings.owl && !panel}
    <aside class="owl-whisper" aria-label="The Owl">
      <span class="owl-mark" aria-hidden="true">◉ ◉</span>
      <p>{owl.message}</p>
    </aside>
  {/if}
  {#if view?.objective.kind === 'box-drop' && owl.phase !== 'setup'}
    <div class="losses">{view.objective.losses} / 5 boxes missed{view.shieldSeconds > 0 ? ` · Shield ${view.shieldSeconds.toFixed(1)}s` : ''}</div>
  {/if}

  {#if fatal}
    <section class="welcome" aria-label="Room unavailable"><h1>The room needs a moment.</h1><p role="alert">{fatal}</p><a href="/">Back to Reckons.AI</a></section>
  {:else if !ready}
    <section class="welcome" aria-label="Loading"><p class="eyebrow">Spell Canvas · first draft</p><h1>A little room<br />for curious magic.</h1><p>Opening the room…</p></section>
  {:else if owl.phase === 'setup' || !started}
    <section class="welcome" aria-label={`Lesson ${owl.level}`}>
      <div class="seal" aria-hidden="true">✧</div>
      <p class="eyebrow">{scene.title} · {owl.phase === 'sandbox' ? 'Free play' : `Lesson ${owl.level}`}</p>
      <h1>{owl.phase === 'sandbox' ? 'A little more magic.' : owl.level === 1 ? 'A little lift.' : owl.level === 2 ? 'Something is falling.' : 'What else could it be?'}</h1>
      <p>{owl.message}</p>
      <button class="primary" onclick={() => begin()}>Enter space</button>
      <small>Everything happens on this device. No microphone needed.</small>
    </section>
  {:else if owl.phase === 'complete' || ended}
    <section class="welcome ending" class:escape={view?.objective.status === 'alternate'} aria-label="Round ending">
      <div class="seal" aria-hidden="true">{view?.objective.status === 'alternate' ? '❧' : view?.objective.status === 'lost' ? '◌' : '✧'}</div>
      <p class="eyebrow">{view?.objective.status === 'alternate' ? 'A path into the forest' : 'The room remembers'}</p>
      <h1>{owl.level === 3 && owl.phase === 'complete' ? 'A new possibility.' : view?.objective.status === 'alternate' ? 'The Great Escape' : view?.objective.status === 'lost' ? 'Magic takes practice.' : 'Beautifully done.'}</h1>
      <p>{owl.phase === 'complete' ? owl.message : view?.objective.message}</p>
      {#if owl.phase === 'complete' && ended}<p>{view?.objective.message}</p>{/if}
      {#if view?.objective.status === 'alternate'}<p>{view.objective.transformed ? 'No balloons remain. Your new creatures have a forest to explore.' : 'Every balloon popped. A different ending was here all along.'}</p>{/if}
      {#if owl.phase === 'complete'}<button class="primary" onclick={nextLesson}>{owl.level === 3 ? 'Open free play' : 'Next lesson'}</button>{/if}
      <button onclick={() => begin(view?.objective.kind)}>Again</button>
    </section>
  {:else if paused}
    <section class="welcome compact" aria-label="Paused"><h1>A quiet moment.</h1><p>The room is paused.</p><button class="primary" onclick={() => { paused = false; }}>Resume</button></section>
  {/if}

  <section class="spell-deck" aria-label="Spell controls">
    <div class="deck-top">
      <button class="target-button" onclick={() => openPanel('targets')} disabled={!ready}>{view?.selectedKind ? `${view.selectedKind} selected` : 'Tap an object'}<span class="selection-dot" aria-hidden="true"></span></button>
      <button onclick={() => openPanel('book')}>Spellbook</button>
      {#if owl.phase === 'sandbox'}
        <button onclick={() => goScene('room')}>Study</button><button onclick={() => goScene('workshop')}>Workshop</button><button onclick={() => goScene('grove')}>Grove</button>
      {/if}
      <button class:enabled={mic === 'on'} onclick={toggleMic} disabled={!ready} aria-label={mic === 'off' ? 'Enable local sound trigger' : 'Stop microphone'}>{mic === 'off' ? 'Mic' : mic === 'requesting' ? 'Cancel mic' : 'Mic on'}</button>
    </div>
    <div class="casting-row">
      <label class="spell-choice">Ready spell
        <select bind:value={highlighted} aria-label="Ready spell" disabled={settings.spellLock}>
          {#each available as spell (spell.id)}<option value={spell.id}>{spell.incantation}</option>{/each}
        </select>
      </label>
      <button class="charge" onpointerdown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); engine?.charge(true); }} onkeydown={(event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); engine?.charge(true); } }} onkeyup={() => engine?.charge(false)} aria-label="Hold to charge power">Power <meter min="0" max="1" value={view?.power ?? 0.5}></meter></button>
      {#if activeSpell}<button class="cast-button" onclick={() => cast(activeSpell)} disabled={!view?.playing || !!panel}>Cast</button>{/if}
      {#if mic === 'on'}<meter aria-label="Local microphone energy" min="0" max="1" value={energy}></meter>{/if}
    </div>
    <div class="modes" aria-label="Casting mode">
      <button aria-pressed={settings.spellLock} disabled={!ready || saving} onclick={() => toggleMode('spellLock')}>{settings.spellLock ? 'Spell locked' : 'Lock spell'}</button>
      <button aria-pressed={settings.clickToCast} disabled={!ready || saving} onclick={() => toggleMode('clickToCast')}>Tap to cast {settings.clickToCast ? 'on' : 'off'}</button>
      <span>Drag objects to move them</span>
    </div>
    <div class="chips" aria-label="Cast a spell">
      {#each available as spell (spell.id)}
        <button class:chosen={highlighted === spell.id} style={`--spell-color:${spell.color}`} onclick={() => cast(spell)} disabled={!view?.playing || !!panel || settings.spellLock && highlighted !== spell.id} title={settings.spellHints ? spell.description : undefined}>{spell.incantation}</button>
      {/each}
    </div>
    {#if settings.spellHints && activeSpell}<p class="spell-hint">{activeSpell.description}</p>{/if}
    {#if settings.owl}
      <form class="owl-chat" onsubmit={sendCommand}>
        <label for="owl-command">Owl</label><input id="owl-command" bind:value={command} placeholder="set balloons to 8, or type a spell" autocomplete="off" maxlength="100" disabled={!ready || saving} /><button type="submit" disabled={!ready || saving}>Send</button>
      </form>
    {/if}
    <p class="notice" role="status">{notice || (owl.phase === 'sandbox' ? owl.message : 'Select an object. Choose a little magic.')}</p>
  </section>

  {#if panel}
    <div class="scrim"></div>
    <div class="sheet" class:book={panel === 'book'} role="dialog" aria-modal="true" aria-label={panel === 'book' ? 'The Spellbook' : panel === 'settings' ? 'Room settings' : 'Choose an object'} tabindex="-1" use:focusPanel>
      <header><div><p class="eyebrow">{panel === 'book' ? 'A few helpful secrets' : scene.title}</p><h2>{panel === 'book' ? 'The Spellbook' : panel === 'settings' ? 'Make it yours.' : 'Choose an object'}</h2></div><button onclick={() => { panel = null; }} aria-label="Close panel">Close</button></header>
      {#if panel === 'book'}
        <p>Incantations with playful effects for these spaces. Room variants are marked below. You can always discover them by casting.</p>
        <div class="book-pages">
          {#each available as spell (spell.id)}
            <article style={`--spell-color:${spell.color}`}>
              <span class="spell-glyph" aria-hidden="true">✧</span><div><h3>{spell.incantation}</h3><p>{spell.description}</p><small>{spell.canonical ? 'Traditional incantation' : 'Room variant'} · {spell.status}</small>
              {#if spell.demo}<a href={spell.demo}>Watch</a>{:else}<small class="demo-pending">Demonstration queued</small>{/if}</div>
            </article>
          {/each}
        </div>
        <button onclick={() => visit('book')} disabled={!spaceReady}>Open the spellbook space</button>
      {:else if panel === 'settings'}
        <p>These values live in the spellbook. You can also edit its attributes or ask the Owl.</p>
        <div class="settings-fields">
          {#each ['balloonCount', 'boxInterval', 'micGain', 'buoyancyDecay', 'fallHeight', 'shoutThreshold'] as key}
            {@const typedKey = key as Exclude<SettingsKey, 'owl' | 'spellHints' | 'spellLock' | 'clickToCast'>}
            <label>{labels[typedKey]}<input type="number" min={SETTING_RULES[typedKey].min} max={SETTING_RULES[typedKey].max} step={SETTING_RULES[typedKey].step} bind:value={draft[typedKey]} /></label>
          {/each}
          <label class="toggle"><input type="checkbox" bind:checked={draft.spellHints} />Spell hints</label>
          <label class="toggle"><input type="checkbox" bind:checked={draft.owl} />The Owl</label>
          <label class="toggle"><input type="checkbox" bind:checked={draft.spellLock} />Lock ready spell</label>
          <label class="toggle"><input type="checkbox" bind:checked={draft.clickToCast} />Tap an object to cast</label>
        </div>
        <p class="privacy-note">Mic measures sound on this device; it does not recognise speech. On-device Whisper is a follow-up. Browser speech recognition is off-device and is not enabled here.</p>
        <div class="actions"><button class="primary" onclick={saveDraft} disabled={saving}>Save settings</button><button onclick={downloadSettings} disabled={saving}>Export JSON</button><button onclick={() => fileInput?.click()} disabled={saving}>Import JSON</button></div>
        <input class="file-input" type="file" accept=".json,application/json" bind:this={fileInput} onchange={importFile} aria-label="Import settings file" />
        <div class="actions"><button onclick={() => visit('book')} disabled={!spaceReady}>Edit attributes in the space</button><button onclick={() => visit(sceneName)} disabled={!spaceReady}>Open this space as a graph</button></div>
        <p role="status">{notice}</p>
      {:else}
        <p>Tap in the room, or choose here with a keyboard.</p>
        <div class="target-list">{#each view?.objects ?? [] as object, index (object.id)}<button data-object-id={object.id} onclick={() => { engine?.select(object.id); panel = null; }} aria-label={`Select ${object.kind} ${index + 1}`}>{object.kind}{object.environmental ? ' · in the room' : ` ${index + 1}`}</button>{/each}</div>
      {/if}
    </div>
  {/if}
</main>

<style>
  .spell-canvas { position: relative; width: 100%; height: 100dvh; overflow: hidden; background: var(--bg); color: var(--ink); touch-action: manipulation; isolation: isolate; }
  .room { position: absolute; inset: 0 0 17rem; }
  .room :global(canvas) { display: block; width: 100%; height: 100%; }
  .hud { position: absolute; z-index: 20; top: 0; left: 0; right: 0; display: flex; align-items: center; gap: 1rem; padding: calc(0.8rem + env(safe-area-inset-top)) max(1.1rem, env(safe-area-inset-right)) 0.8rem max(1.1rem, env(safe-area-inset-left)); background: linear-gradient(var(--bg), transparent); }
  .brand { color: var(--ink); text-decoration: none; font-family: var(--font-display); font-weight: 700; min-height: 44px; display: flex; align-items: center; border: 0; }
  .brand span { color: var(--accent); }
  .round-info { margin-left: auto; display: grid; gap: 0.1rem; }
  .eyebrow { font: 0.75rem var(--font-mono); letter-spacing: 0.16em; text-transform: uppercase; color: var(--ink-2); margin: 0 0 0.4rem; }
  .score { font: 1.6rem var(--font-display); font-variant-numeric: tabular-nums; min-width: 5rem; }
  .score span { font-size: 0.875rem; color: var(--ink-2); }
  button, select, input, a { touch-action: manipulation; }
  button { min-height: 44px; min-width: 44px; border: 1px solid var(--line); border-radius: 12px; padding: 0.55rem 0.9rem; color: var(--ink); background: var(--surface); font: 0.875rem var(--font-body); cursor: pointer; }
  button:hover { background: var(--surface-3); border-color: var(--accent); }
  button:disabled { opacity: 0.5; cursor: default; }
  button:focus-visible, input:focus-visible, select:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
  .primary, .cast-button, button.enabled { background: var(--accent); color: var(--bg); font-weight: 700; border-color: var(--accent); }
  .owl-whisper { position: absolute; z-index: 12; top: calc(5.5rem + env(safe-area-inset-top)); left: max(1rem, env(safe-area-inset-left)); max-width: 20rem; display: flex; gap: 0.75rem; padding: 0.8rem; border: 1px solid var(--line); border-radius: 16px; background: color-mix(in srgb, var(--surface) 92%, transparent); pointer-events: none; }
  .owl-whisper p { margin: 0; font-size: 0.875rem; line-height: 1.5; }
  .owl-mark { color: var(--accent); white-space: nowrap; font-size: 1rem; padding-top: 0.15rem; }
  .losses { position: absolute; z-index: 14; right: 1rem; top: calc(5.5rem + env(safe-area-inset-top)); background: var(--surface); border: 1px solid var(--line); border-radius: 1rem; padding: 0.6rem 0.9rem; font-size: 0.875rem; }
  .welcome { position: absolute; z-index: 30; top: calc(48% - 5rem); left: 50%; transform: translate(-50%, -50%); width: min(28rem, calc(100% - 2rem)); padding: 1.5rem 2rem; border: 1px solid color-mix(in srgb, var(--accent) 35%, var(--line)); background: color-mix(in srgb, var(--surface) 96%, transparent); border-radius: 24px; text-align: center; box-shadow: 0 24px 80px #0008; max-height: calc(100dvh - 19rem); overflow-y: auto; }
  .welcome h1 { margin: 0.5rem 0; font: 2.4rem/1.1 var(--font-display); }
  .welcome p:not(.eyebrow) { line-height: 1.55; color: var(--ink-2); margin: 0.9rem 0 1.2rem; }
  .welcome small { display: block; margin-top: 1rem; font-size: 0.75rem; color: var(--ink-2); }
  .welcome button { margin: 0.2rem; }
  .seal { font-size: 2.3rem; line-height: 1.1; color: var(--accent); margin-bottom: 0.6rem; }
  .escape { background: radial-gradient(ellipse at top, #284b3a, var(--surface)); border-color: var(--ok); }
  .escape .seal { color: var(--ok); }
  .forest .room { filter: hue-rotate(295deg); }
  .spell-deck { position: absolute; z-index: 25; bottom: 0; left: 0; right: 0; padding: 0.6rem max(1rem, env(safe-area-inset-right)) calc(0.5rem + env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left)); background: linear-gradient(transparent, var(--bg) 15%); }
  .deck-top, .casting-row, .actions { display: flex; align-items: center; gap: 0.5rem; }
  .deck-top { margin-bottom: 0.4rem; }
  .target-button { margin-right: auto; display: flex; align-items: center; gap: 0.8rem; }
  .selection-dot { width: 0.65rem; height: 0.65rem; border: 1px solid var(--ink-2); border-radius: 50%; }
  .casting-row { margin-bottom: 0.45rem; }
  .modes { display: flex; gap: 0.4rem; align-items: center; margin-bottom: 0.3rem; }
  .modes button { font-size: 0.8rem; }
  .modes button[aria-pressed="true"] { color: var(--accent); border-color: var(--accent); }
  .modes span { color: var(--ink-2); font-size: 0.8rem; }
  .spell-choice { display: flex; align-items: center; gap: 0.8rem; font-size: 0.875rem; color: var(--ink-2); }
  select, input { background: var(--surface); color: var(--ink); border: 1px solid var(--line); border-radius: 10px; min-height: 44px; padding: 0.5rem 0.75rem; font: 1rem var(--font-body); }
  select { appearance: none; padding-right: 1.7rem; background-image: linear-gradient(45deg, transparent 50%, var(--ink-2) 50%), linear-gradient(135deg, var(--ink-2) 50%, transparent 50%); background-position: calc(100% - 16px) 50%, calc(100% - 12px) 50%; background-size: 4px 4px; background-repeat: no-repeat; }
  .charge { display: flex; align-items: center; gap: 0.5rem; user-select: none; touch-action: none; }
  meter { width: 4rem; height: 0.8rem; accent-color: var(--accent); }
  .chips { display: flex; gap: 0.45rem; overflow-x: auto; padding: 0.15rem 0 0.4rem; scrollbar-width: thin; scrollbar-color: var(--accent) transparent; }
  .chips button { flex: 0 0 auto; border-radius: 999px; }
  .chips button.chosen { color: var(--spell-color); border-color: var(--spell-color); background: var(--surface-2); }
  .spell-hint { color: var(--ink-2); margin: 0.15rem 0 0.45rem; font-size: 0.875rem; }
  .owl-chat { display: flex; align-items: center; gap: 0.6rem; max-width: 38rem; }
  .owl-chat label { color: var(--accent); font-size: 0.875rem; }
  .owl-chat input { flex: 1; min-width: 0; }
  .notice { margin: 0.35rem 0 0; color: var(--ink-2); font-size: 0.875rem; line-height: 1.35; min-height: 1.2em; max-height: 2.8em; overflow-y: auto; }
  .scrim { position: absolute; z-index: 100; inset: 0; background: #0008; }
  .sheet { position: absolute; z-index: 110; top: calc(1rem + env(safe-area-inset-top)); bottom: calc(1rem + env(safe-area-inset-bottom)); left: 50%; transform: translateX(-50%); width: min(42rem, calc(100% - 2rem)); background: var(--surface); border: 1px solid var(--line); border-radius: 22px; padding: 1.4rem; overflow-y: auto; overscroll-behavior: contain; box-shadow: 0 24px 80px #0008; }
  .sheet header { display: flex; justify-content: space-between; align-items: center; gap: 1rem; margin-bottom: 0.8rem; }
  .sheet h2 { font: 2rem var(--font-display); margin: 0; }
  .sheet p { color: var(--ink-2); line-height: 1.6; }
  .book { border-left: 8px solid var(--accent); background: linear-gradient(90deg, var(--surface-2), var(--surface) 5%, var(--surface)); }
  .book-pages { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin: 1.5rem 0; }
  .book article { display: flex; gap: 0.6rem; padding-bottom: 1rem; border-bottom: 1px solid var(--line); }
  .spell-glyph { color: var(--spell-color); font-size: 1.4rem; }
  .book h3 { color: var(--spell-color); font: 1.15rem var(--font-display); margin: 0 0 0.4rem; }
  .book article p { font-size: 0.875rem; margin: 0 0 0.4rem; }
  .book small { font-size: 0.75rem; color: var(--ink-2); }
  .demo-pending { display: block; }
  .settings-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin: 1.5rem 0; }
  .settings-fields label { display: grid; gap: 0.4rem; font-size: 0.875rem; }
  .settings-fields input { width: 100%; box-sizing: border-box; }
  .settings-fields label.toggle { display: flex; align-items: center; min-height: 44px; }
  .toggle input { width: 24px; min-height: 24px; height: 24px; accent-color: var(--accent); }
  .privacy-note { font-size: 0.875rem; border-top: 1px solid var(--line); padding-top: 1rem; }
  .actions { flex-wrap: wrap; margin: 0.7rem 0; }
  .file-input { display: none; }
  .target-list { display: flex; flex-wrap: wrap; gap: 0.6rem; }
  @media (max-width: 600px) {
    .hud { gap: 0.45rem; padding-left: 0.65rem; padding-right: 0.65rem; }
    .brand { font-size: 0.9rem; }
    .round-info strong { font-size: 0.875rem; }.eyebrow { font-size: 0.7rem; }
    .score { font-size: 1.3rem; min-width: 3rem; }.score span { display: none; }
    .icon-button { padding: 0.4rem 0.6rem; }
    .owl-whisper { max-width: calc(100% - 2rem); font-size: 0.875rem; padding: 0.55rem; top: calc(4.5rem + env(safe-area-inset-top)); }
    .owl-whisper p { font-size: 0.8rem; }
    .room { bottom: 21rem; top: 4rem; }.modes span { display: none; }
    .welcome { top: calc(46% - 6rem); padding: 1.1rem; max-height: calc(100dvh - 26rem); }
    .welcome h1 { font-size: 1.9rem; }.welcome p:not(.eyebrow) { font-size: 0.9rem; margin: 0.7rem 0; }.welcome .seal { display: none; }
    .spell-deck { padding-left: 0.65rem; padding-right: 0.65rem; }
    .deck-top { gap: 0.3rem; flex-wrap: wrap; }.deck-top button { padding: 0.4rem 0.65rem; }
    .spell-choice { font-size: 0; flex: 1; min-width: 0; }.spell-choice select { width: 100%; min-width: 0; font-size: 0.875rem; }
    .charge { font-size: 0.75rem; padding: 0.4rem; gap: 0.3rem; }.charge meter { width: 2rem; }
    .book-pages { grid-template-columns: 1fr; }.sheet { padding: 1rem; }.sheet h2 { font-size: 1.6rem; }
    .losses { top: calc(10rem + env(safe-area-inset-top)); font-size: 0.75rem; }
  }
  @media (max-height: 560px) and (min-width: 601px) {
    .spell-deck { left: auto; width: 21rem; top: calc(4.5rem + env(safe-area-inset-top)); overflow-y: auto; background: var(--bg); }
    .room { inset: 0 22rem 0 0; }.owl-whisper { max-width: calc(100% - 24rem); padding: 0.5rem; }
    .owl-whisper p { font-size: 0.75rem; }.welcome { left: calc((100% - 22rem) / 2); top: 55%; width: min(24rem, calc(100% - 24rem)); max-height: calc(100dvh - 7rem); padding: 0.8rem; }
    .welcome h1 { font-size: 1.5rem; }.welcome .seal { display: none; }.welcome p { font-size: 0.875rem; }.welcome small { display: none; }
    .spell-choice { font-size: 0; }.spell-choice select { max-width: 10rem; font-size: 0.875rem; }.charge { padding: 0.4rem; font-size: 0.75rem; }.charge meter { width: 1.5rem; }
    .deck-top { flex-wrap: wrap; }.losses { right: 23rem; top: auto; bottom: 1rem; }
  }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { scroll-behavior: auto; transition: none; } }
</style>
