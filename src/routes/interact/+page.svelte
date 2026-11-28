<script lang="ts">
  import '$lib/styles/global.css';
  import { onMount } from 'svelte';
  import SpellGlyph from '$lib/game/spells/SpellGlyph.svelte';
  import { SPELLS, matchSpoken, supportedSpells, type Spell } from '$lib/game/spells/registry';
  import { DEFAULT_SETTINGS, SETTING_RULES, exportSettings, importSettings, loadSettings, owlSettingsCommand, saveSettings, validateSettings, type SpellSettings, type SettingsKey } from '$lib/game/spells/settings';
  import { startOwl, stepOwl, restoreTutorial, saveTutorial, TUTORIAL_KEY } from '$lib/game/spells/owl';
  import { SCENES, sceneForLesson, type SceneName, type SceneSpec } from '$lib/game/spells/scenes';
  import type { GameView, SpellGame, ShoutMeter } from '$lib/game/engine/spell-poc';
  import type { GameSpaces } from '$lib/game/spells/spaces';
  import type { ObjectiveKind } from '$lib/game/spells/objectives';

  let host: HTMLDivElement;
  let engine = $state<SpellGame>();
  let meter: ShoutMeter | undefined, spaces: GameSpaces | undefined;
  let view = $state<GameView | null>(null), ready = $state(false), fatal = $state(''), notice = $state('');
  let settings = $state<SpellSettings>({ ...DEFAULT_SETTINGS }), draft = $state<SpellSettings>({ ...DEFAULT_SETTINGS });
  let spells = $state<readonly Spell[]>(SPELLS), highlighted = $state('wingardium-leviosa');
  let owl = $state(startOwl()), panel = $state<'quick' | 'settings' | 'scene' | 'book' | 'targets' | null>(null);
  let mic = $state<'off' | 'requesting' | 'on'>('off'), energy = $state(0), command = $state('');
  let spaceReady = $state(false), paused = $state(false), started = $state(false), lastResult = '', micAttempt = 0;
  let saving = $state(false);
  let sceneName = $state<SceneName>('room');
  let scene = $state<SceneSpec>(SCENES.room), sceneDraft = $state<SceneSpec | null>(null);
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
          const kb = new URL(location.href).searchParams.get('kb') ?? opened.activeId;
          const requested = (Object.keys(SCENES) as SceneName[]).find(name => opened.ids[name] === kb);
          if (requested) {
            sceneName = requested;
            if (owl.phase !== 'sandbox') owl = restoreTutorial(JSON.stringify({ version: 1, level: requested === 'room' ? 1 : requested === 'workshop' ? 2 : 3, unlocked: false }));
          }
        } catch (error) { notice = `Storage unavailable; playing with local settings. ${message(error)}`; }
        scene = SCENES[sceneName];
        try { if (spaces) scene = await spaces.scene(sceneName); } catch (error) { notice = `Invalid space details; using the bundled space. ${message(error)}`; }
        if (owl.phase === 'setup' && scene.intro) owl = { ...owl, message: scene.intro };
        if (cancelled) return;
        const game = await module.createSpellGame(host, {
          settings, scene,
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
          onDoorEnter(destination) {
            const next = (Object.keys(SCENES) as SceneName[]).find(name => SCENES[name].stableId === destination);
            if (next) goScene(next); else notice = 'This door has no available destination. Edit its leap in the main editor.';
          },
          onAssetWarning(text) { notice = text; },
        });
        if (cancelled) { game.dispose(); return; }
        engine = game;
        meter = module.createShoutMeter(value => { energy = value; }, () => { if (activeSpell) cast(activeSpell); });
        ready = true;
      } catch (error) { if (!cancelled) fatal = `The space could not open. ${message(error)}`; }
    })();
    return () => { cancelled = true; micAttempt++; meter?.dispose(); engine?.dispose(); spaces?.dispose(); document.removeEventListener('visibilitychange', hide); };
  });

  $effect(() => {
    const shouldPause = paused || panel !== null || owl.phase === 'complete';
    engine?.pause(shouldPause);
  });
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
      if (!spaces) throw new Error('Storage is unavailable. Reload to reconnect the lessons.');
      spaces.play(name);
    } catch (error) { notice = message(error); }
  }
  function cast(spell: Spell) {
    if (settings.spellLock && spell.id !== highlighted) { notice = 'Unlock the ready spell to choose another.'; return; }
    highlighted = spell.id;
    if (!engine?.cast(spell)) notice = panel ? 'Close the panel to cast.' : spell.effect === 'unlock' && view?.selectedKind
      ? 'Alohomora opens a chest or a door. Choose one to unlock it.' : 'Tap an object to cast the ready spell. Start a round if the space is waiting.';
  }
  async function toggleMode(key: 'spellLock' | 'clickToCast') {
    try { await applySettings({ ...settings, [key]: !settings[key] }); }
    catch (error) { notice = message(error); }
  }
  function openPanel(next: typeof panel) {
    panel = next;
    if (next === 'settings') draft = { ...settings };
    if (next === 'scene') sceneDraft = JSON.parse(JSON.stringify(scene));
  }
  async function saveScene() {
    if (!spaces || !sceneDraft || saving) return;
    saving = true;
    try { await spaces.writeScene(sceneDraft); location.reload(); }
    catch (error) { notice = message(error); saving = false; }
  }
  function closePanel() { panel = null; paused = false; }
  function toggleQuick() { if (panel) closePanel(); else { paused = true; panel = 'quick'; } }
  function quickCast(spell: Spell) {
    if (settings.spellLock && highlighted !== spell.id) { notice = 'Unlock the ready spell to choose another.'; return; }
    highlighted = spell.id; closePanel();
    if (view?.playing && owl.phase !== 'complete') { engine?.pause(false); cast(spell); }
  }
  async function applySettings(next: SpellSettings) {
    if (!ready || saving) throw new Error('Wait for the spellbook to finish saving.');
    saving = true;
    try {
      const checked = validateSettings(next);
      if (spaces) await spaces.writeSettings(checked);
      else saveSettings(localStorage, checked);
      settings = checked; engine?.configure(settings);
      notice = spaceReady ? 'Saved in the spellbook.' : 'Saved on this device. Storage is unavailable.';
    } finally { saving = false; }
  }
  async function saveDraft() {
    try { await applySettings(draft); closePanel(); } catch (error) { notice = message(error); }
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
        if (spell) { if (panel === 'quick') quickCast(spell); else cast(spell); }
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
  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); engine?.charge(false); if (panel) closePanel(); else if (ready) toggleQuick(); return; }
    const target = event.target as HTMLElement;
    if (ready && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'q'
      && !target.closest('input, textarea, select, [contenteditable="true"]')) { event.preventDefault(); toggleQuick(); }
  }
  function focusPanel(element: HTMLElement) {
    const previous = document.activeElement as HTMLElement | null;
    element.querySelector<HTMLButtonElement>('button')?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const controls = [...element.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([type="file"]), select:not(:disabled), textarea, summary, a[href]')].filter(control => control.getClientRects().length > 0);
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
  <meta name="description" content="Explore three magical spaces, cast spells and discover surprising endings. A local game inside Reckons.AI." />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
</svelte:head>
<svelte:window onkeydown={keydown} onpointerup={() => engine?.charge(false)} onpointercancel={() => engine?.charge(false)} onblur={() => engine?.charge(false)} />

<main class="spell-canvas">
  <div class="space-view" bind:this={host}></div>
  <header class="hud">
    <a class="brand" href="/" aria-label="Back to Reckons.AI">Reckons<span>.AI</span></a>
    <div class="round-info"><span class="eyebrow">{owl.phase === 'sandbox' ? 'Free play' : `Lesson ${owl.level} / 3`}</span><strong>{scene.title}</strong></div>
    <div class="score" aria-label="Seconds aloft">{(view?.objective.elapsed ?? 0).toFixed(1)}<small>s</small></div>
    <button onclick={toggleQuick} disabled={!ready} aria-label={panel ? 'Resume game' : 'Pause game'}>{panel ? 'Resume' : 'Pause'}<kbd>Q</kbd></button>
  </header>

  {#if ready && owl.phase === 'playing' && settings.owl && !panel}
    <aside class="owl-whisper" aria-label="The Owl"><span aria-hidden="true">◉ ◉</span><p>{owl.message}</p></aside>
  {/if}
  {#if view?.objective.kind === 'box-drop' && started}<div class="losses">{view.objective.losses} / 5 boxes missed</div>{/if}

  {#if !panel}
    {#if fatal}
      <section class="welcome" aria-label="Space unavailable"><h1>This space could not open.</h1><p role="alert">{fatal}</p><a href="/">Back to Reckons.AI</a></section>
    {:else if !ready}
      <section class="welcome" aria-label="Loading"><p class="eyebrow">Spell Canvas</p><h1>A little magic.</h1><p>Opening your space…</p></section>
    {:else if owl.phase === 'setup' || !started}
      <section class="welcome" aria-label={`Lesson ${owl.level}`}>
        <p class="eyebrow">{scene.title} · {owl.phase === 'sandbox' ? 'Free play' : `Lesson ${owl.level}`}</p>
        <h1>{owl.phase === 'sandbox' ? 'A little more magic.' : owl.level === 1 ? 'A little lift.' : owl.level === 2 ? 'Something is falling.' : 'What else could it be?'}</h1>
        <p>{owl.message}</p><button class="primary" onclick={() => begin()}>Enter space</button>
        <small>{settings.clickToCast ? 'Tap an object to cast. Drag to move it.' : 'Tap to select, then Cast. Drag to move it.'}</small>
      </section>
    {:else if owl.phase === 'complete' || ended}
      <section class="welcome ending" class:escape={view?.objective.status === 'alternate'} aria-label="Round ending">
        <p class="eyebrow">{view?.objective.status === 'lost' ? 'Try again' : view?.objective.status === 'alternate' ? 'An unexpected ending' : 'Lesson complete'}</p>
        <h1>{owl.level === 3 && owl.phase === 'complete' ? 'A new possibility.' : view?.objective.status === 'alternate' ? 'The Great Escape' : view?.objective.status === 'lost' ? 'Magic takes practice.' : 'Beautifully done.'}</h1>
        <p>{owl.phase === 'complete' ? owl.message : view?.objective.message}</p>
        {#if owl.phase === 'complete' && ended}<p>{view?.objective.message}</p>{/if}
        {#if owl.phase === 'complete'}<button class="primary" onclick={nextLesson}>{owl.level === 3 ? 'Open free play' : 'Next lesson'}</button>{/if}
        <button onclick={() => begin(view?.objective.kind)}>Again</button>
      </section>
    {/if}
  {/if}

  <button class="target-button" onclick={() => openPanel('targets')} disabled={!ready}>{view?.selectedKind ? `${view.selectedKind} selected` : 'Select an object'}<span aria-hidden="true">◎</span></button>
  <footer class="spell-deck" aria-label="Spell controls">
    <button class="ready-spell" onclick={() => openPanel('quick')} disabled={!ready} aria-label="Choose ready spell">
      {#if activeSpell}<SpellGlyph glyph={activeSpell.glyph} /><span><small>{settings.spellLock ? 'Locked spell' : 'Ready spell'}</small>{activeSpell.incantation}</span>{/if}
    </button>
    <button class="charge desktop-power" onpointerdown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); engine?.charge(true); }} onkeydown={(event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); engine?.charge(true); } }} onkeyup={() => engine?.charge(false)} aria-label="Hold to charge power">Power <meter min="0" max="1" value={view?.power ?? 0.5}></meter></button>
    {#if activeSpell}<button class="primary cast-button" onclick={() => cast(activeSpell)} disabled={!view?.playing || !!panel}>Cast</button>{/if}
    <button class="menu-button" onclick={toggleQuick} disabled={!ready} aria-label="Open spell menu">Spells <span aria-hidden="true">☷</span></button>
  </footer>
  <p class="notice" role="status">{notice || (owl.phase === 'sandbox' ? owl.message : '')}</p>

  {#if panel}
    <div class="scrim"></div>
    <div class="sheet" class:book={panel === 'book'} role="dialog" aria-modal="true" aria-label={panel === 'quick' ? 'Spell menu' : panel === 'book' ? 'The Spellbook' : panel === 'scene' ? 'Edit space' : panel === 'settings' ? 'Space settings' : 'Choose an object'} tabindex="-1" use:focusPanel>
      <header><div><p class="eyebrow">{scene.title} · Paused</p><h2>{panel === 'quick' ? 'A spell for every possibility.' : panel === 'book' ? 'The Spellbook' : panel === 'scene' ? 'Shape this space.' : panel === 'settings' ? 'Make it yours.' : 'Choose an object'}</h2></div><button onclick={closePanel} aria-label="Close panel">{panel === 'quick' ? 'Resume' : 'Close'}</button></header>
      {#if panel === 'quick'}
        <nav class="menu-tools" aria-label="Space controls">
          <button onclick={() => openPanel('targets')}>{view?.selectedKind ? `${view.selectedKind} selected` : 'Choose an object'}</button>
          <button onclick={() => openPanel('book')}>Spellbook</button><button onclick={() => openPanel('settings')} aria-label="Space settings">Settings</button>
          <button onclick={() => openPanel('scene')} disabled={!spaceReady}>Edit space</button>
          <button class:enabled={mic === 'on'} onclick={toggleMic} aria-label={mic === 'off' ? 'Enable local sound trigger' : 'Stop microphone'}>{mic === 'off' ? 'Mic' : mic === 'requesting' ? 'Cancel mic' : 'Mic on'}</button>
        </nav>
        <div class="modes">
          <label class="spell-choice">Ready spell<select bind:value={highlighted} aria-label="Ready spell" disabled={settings.spellLock}>{#each available as spell (spell.id)}<option value={spell.id}>{spell.incantation}</option>{/each}</select></label>
          <button aria-pressed={settings.spellLock} disabled={saving} onclick={() => toggleMode('spellLock')}>{settings.spellLock ? 'Spell locked' : 'Lock spell'}</button>
          <button aria-pressed={settings.clickToCast} disabled={saving} onclick={() => toggleMode('clickToCast')}>Tap to cast {settings.clickToCast ? 'on' : 'off'}</button>
          <button class="charge" onpointerdown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); engine?.charge(true); }} onkeydown={(event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); engine?.charge(true); } }} onkeyup={() => engine?.charge(false)} aria-label="Charge spell power">Power <meter min="0" max="1" value={view?.power ?? 0.5}></meter></button>
          {#if mic === 'on'}<meter aria-label="Local microphone energy" min="0" max="1" value={energy}></meter>{/if}
        </div>
        <p class="muted">Pick a spell to resume and cast at the selected object. Cast on scenery to bring it into play, then drag it to move it.</p>
        <div class="chips" aria-label="Cast a spell">
          {#each available as spell (spell.id)}<button class:chosen={highlighted === spell.id} style={`--spell-color:${spell.color}`} onclick={() => quickCast(spell)} disabled={settings.spellLock && highlighted !== spell.id} title={settings.spellHints ? spell.description : undefined}><SpellGlyph glyph={spell.glyph} /><span>{spell.incantation}</span></button>{/each}
        </div>
        {#if settings.spellHints && activeSpell}<p class="spell-hint">{activeSpell.description}</p>{/if}
        {#if settings.owl}<form class="owl-chat" onsubmit={sendCommand}><label for="owl-command">Owl</label><input id="owl-command" bind:value={command} placeholder="set balloons to 8, or type a spell" autocomplete="off" maxlength="100" disabled={saving} /><button type="submit" disabled={saving}>Send</button></form>{/if}
        {#if owl.phase === 'sandbox'}<nav class="space-links" aria-label="Game spaces"><button onclick={() => goScene('room')}>Study</button><button onclick={() => goScene('workshop')}>Workshop</button><button onclick={() => goScene('grove')}>Grove</button></nav>{/if}
      {:else if panel === 'book'}
        <p>Explore the incantations and their effects. Invented or unverified origins are marked; their game representations are playable.</p>
        <div class="book-pages">{#each available as spell (spell.id)}<article style={`--spell-color:${spell.color}`}><SpellGlyph glyph={spell.glyph} size={28} /><div><h3>{spell.incantation}</h3><p>{spell.description}</p><small>{spell.canonical ? 'Traditional incantation' : 'Invented / origin unverified'} · {spell.status}</small>{#if spell.demo}<a href={spell.demo}>Watch</a>{:else}<small class="demo-pending">Demonstration queued</small>{/if}</div></article>{/each}</div>
        <button onclick={() => visit('book')} disabled={!spaceReady}>Open the spellbook space</button>
      {:else if panel === 'settings'}
        <p>These values live in the spellbook. Edit its attributes here, in the main editor, or through the Owl.</p>
        <div class="settings-fields">
          {#each ['balloonCount', 'boxInterval', 'micGain', 'buoyancyDecay', 'fallHeight', 'shoutThreshold'] as key}{@const typedKey = key as Exclude<SettingsKey, 'owl' | 'spellHints' | 'spellLock' | 'clickToCast'>}<label>{labels[typedKey]}<input type="number" min={SETTING_RULES[typedKey].min} max={SETTING_RULES[typedKey].max} step={SETTING_RULES[typedKey].step} bind:value={draft[typedKey]} /></label>{/each}
          <label class="toggle"><input type="checkbox" bind:checked={draft.spellHints} />Spell hints</label><label class="toggle"><input type="checkbox" bind:checked={draft.owl} />The Owl</label>
          <label class="toggle"><input type="checkbox" bind:checked={draft.spellLock} />Lock ready spell</label><label class="toggle"><input type="checkbox" bind:checked={draft.clickToCast} />Tap an object to cast</label>
        </div>
        <p class="privacy-note">The mic measures sound on this device; it does not recognise words. On-device Whisper is a follow-up.</p>
        <div class="actions"><button class="primary" onclick={saveDraft} disabled={saving}>Save settings</button><button onclick={downloadSettings} disabled={saving}>Download JSON</button><button onclick={() => fileInput?.click()} disabled={saving}>Import JSON</button></div>
        <input class="file-input" type="file" accept=".json,application/json" bind:this={fileInput} onchange={importFile} aria-label="Import settings file" />
        <div class="actions"><button onclick={() => visit('book')} disabled={!spaceReady}>Edit spellbook attributes</button><button onclick={() => visit(sceneName)} disabled={!spaceReady}>Open full editor</button></div>
      {:else if panel === 'scene' && sceneDraft}
        <p>Each space has its own colours, dimensions, physics, objects and story. Saved details also appear in the main editor. Saving starts a fresh visit.</p>
        <div class="settings-fields">
          <label>Width<input type="number" min="10" max="20" step="1" bind:value={sceneDraft.width} /></label>
          <label>Depth<input type="number" min="10" max="24" step="1" bind:value={sceneDraft.depth} /></label>
          <label>Gravity<input type="number" min="1" max="12" step="0.5" bind:value={sceneDraft.gravity} /></label>
          <label>Light strength<input type="number" min="1" max="30" step="1" bind:value={sceneDraft.lightIntensity} /></label>
          <label>Wall colour<input type="color" bind:value={sceneDraft.wall} /></label><label>Floor colour<input type="color" bind:value={sceneDraft.floor} /></label>
          <label>Light colour<input type="color" bind:value={sceneDraft.light} /></label><label>Fallback sky colour<input type="color" bind:value={sceneDraft.sky} /></label>
        </div>
        <label class="story-editor">Welcome story<textarea rows="3" maxlength="1000" bind:value={sceneDraft.intro}></textarea></label>
        <div class="object-editor">{#each sceneDraft.environment as object (object.id)}<details><summary>{object.kind} · {object.id}</summary><div class="settings-fields">
          <label>Across (x)<input type="number" min="-10" max="10" step="0.1" bind:value={object.position[0]} /></label>
          <label>Height (y)<input type="number" min="0" max="10" step="0.1" bind:value={object.position[1]} /></label>
          <label>Depth (z)<input type="number" min="-10" max="10" step="0.1" bind:value={object.position[2]} /></label>
          <label>Object size<input type="number" min="0.3" max="2" step="0.1" bind:value={object.scale} /></label>
        </div></details>{/each}</div>
        <div class="actions"><button class="primary" onclick={saveScene} disabled={saving}>Save and restart space</button><button onclick={() => visit(sceneName)}>Open full editor</button></div>
      {:else}
        <p>Select an object with a tap, drag, or keyboard.</p>
        <div class="target-list">{#each view?.objects ?? [] as object, index (object.id)}<button data-object-id={object.id} data-materialized={object.materialized} data-opened={object.opened} onclick={() => { engine?.select(object.id); openPanel('quick'); }} aria-label={`Select ${object.kind} ${index + 1}`}>{object.kind}{object.opened ? ' · open' : !object.materialized ? ' · in the background' : ` ${index + 1}`}</button>{/each}</div>
      {/if}
      <p class="panel-notice" role="status">{notice}</p>
    </div>
  {/if}
</main>

<style>
  .spell-canvas { position: relative; display: grid; grid-template-rows: minmax(0, 1fr) auto; width: 100%; height: 100dvh; overflow: hidden; background: var(--bg); color: var(--ink); touch-action: manipulation; isolation: isolate; }
  .space-view { position: relative; grid-row: 1; min-height: 0; overflow: hidden; isolation: isolate; }
  button, input, select, a { touch-action: manipulation; }button { min-height: 44px; padding: .6rem .9rem; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); color: var(--ink); font: .875rem var(--font-body); cursor: pointer; }
  button:hover:not(:disabled) { border-color: var(--accent); background: var(--surface-2); }button:disabled { opacity: .4; cursor: default; }button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
  button.primary { background: var(--accent); color: var(--bg); border-color: var(--accent); font-weight: 700; }button[aria-pressed="true"] { border-color: var(--accent); color: var(--accent); }
  .hud { position: absolute; z-index: 20; top: 0; left: 0; right: 0; display: flex; align-items: center; gap: 1rem; padding: calc(.8rem + env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right)) .8rem max(1rem, env(safe-area-inset-left)); background: linear-gradient(var(--bg), transparent); }
  .brand { font: 700 1rem var(--font-display); color: var(--ink); text-decoration: none; min-height: 44px; display: flex; align-items: center; }.brand span { color: var(--accent); }
  .round-info { display: grid; gap: .2rem; margin-left: auto; }.eyebrow { font: .7rem var(--font-mono); letter-spacing: .13em; text-transform: uppercase; color: var(--ink-2); margin: 0 0 .4rem; }
  .score { font: 1.5rem var(--font-display); font-variant-numeric: tabular-nums; min-width: 3rem; }.score small { font-size: .8rem; }kbd { margin-left: .5rem; color: var(--ink-2); font-size: .7rem; }
  .owl-whisper { position: absolute; z-index: 14; top: calc(5.5rem + env(safe-area-inset-top)); left: max(1rem, env(safe-area-inset-left)); max-width: 23rem; display: flex; gap: .7rem; padding: .75rem; border: 1px solid var(--line); border-radius: 16px; background: color-mix(in srgb, var(--surface) 92%, transparent); pointer-events: none; }.owl-whisper span { color: var(--accent); white-space: nowrap; }.owl-whisper p { margin: 0; font-size: .85rem; line-height: 1.45; }
  .losses { position: absolute; z-index: 14; right: 1rem; top: calc(5.5rem + env(safe-area-inset-top)); background: var(--surface); border: 1px solid var(--line); border-radius: 1rem; padding: .6rem .9rem; font-size: .8rem; }
  .welcome { position: absolute; z-index: 30; top: 46%; left: 50%; transform: translate(-50%, -50%); width: min(29rem, calc(100% - 2rem)); box-sizing: border-box; padding: 2rem; border: 1px solid color-mix(in srgb, var(--accent) 40%, var(--line)); background: color-mix(in srgb, var(--surface) 96%, transparent); border-radius: 24px; text-align: center; box-shadow: 0 24px 80px #0008; max-height: calc(100dvh - 13rem); overflow-y: auto; }
  .welcome h1 { font: 2.4rem/1.1 var(--font-display); margin: .8rem 0; }.welcome p { color: var(--ink-2); line-height: 1.55; }.welcome button { margin: .3rem; }.welcome small { display: block; font-size: .75rem; color: var(--ink-2); margin-top: 1rem; }.escape { background: radial-gradient(ellipse at top, #284b3a, var(--surface)); }
  .target-button { position: absolute; z-index: 20; bottom: calc(6.5rem + env(safe-area-inset-bottom)); left: max(1rem, env(safe-area-inset-left)); display: flex; gap: .8rem; align-items: center; background: color-mix(in srgb, var(--surface) 85%, transparent); }
  .spell-deck { position: relative; grid-row: 2; z-index: 25; display: flex; align-items: center; justify-content: center; gap: .65rem; padding: .8rem max(1rem, env(safe-area-inset-right)) calc(.8rem + env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left)); background: var(--surface); border-top: 1px solid var(--line); }
  .ready-spell { display: flex; align-items: center; gap: .7rem; text-align: left; min-width: 13rem; }.ready-spell span { display: grid; }.ready-spell small { font-size: .65rem; color: var(--ink-2); }.ready-spell :global(svg) { color: var(--accent); flex: 0 0 auto; }.charge { display: flex; gap: .5rem; align-items: center; user-select: none; touch-action: none; }meter { width: 4rem; height: .8rem; accent-color: var(--accent); }.cast-button { min-width: 5rem; }.menu-button { display: flex; gap: .6rem; align-items: center; }
  .notice { position: absolute; z-index: 24; left: 50%; bottom: calc(6rem + env(safe-area-inset-bottom)); transform: translateX(-50%); margin: 0; color: var(--ink-2); background: color-mix(in srgb, var(--bg) 80%, transparent); border-radius: .5rem; font-size: .8rem; max-width: min(38rem, 60%); text-align: center; max-height: 3rem; overflow-y: auto; }.notice:empty { display: none; }
  .scrim { position: absolute; z-index: 100; inset: 0; background: #0009; backdrop-filter: blur(6px); }.sheet { position: absolute; z-index: 110; top: calc(1rem + env(safe-area-inset-top)); bottom: calc(1rem + env(safe-area-inset-bottom)); left: 50%; transform: translateX(-50%); width: min(52rem, calc(100% - 2rem)); box-sizing: border-box; background: var(--surface); border: 1px solid var(--line); border-radius: 22px; padding: 1.5rem; overflow-y: auto; overscroll-behavior: contain; box-shadow: 0 24px 80px #0008; }
  .sheet header { display: flex; justify-content: space-between; align-items: center; gap: 1rem; margin-bottom: 1rem; }.sheet h2 { font: 1.8rem var(--font-display); margin: 0; }.sheet p { color: var(--ink-2); line-height: 1.5; }.menu-tools, .modes, .actions, .space-links { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin: .8rem 0; }.modes { border-block: 1px solid var(--line); padding-block: 1rem; }.spell-choice { display: flex; align-items: center; gap: .6rem; font-size: .8rem; }.muted, .spell-hint { font-size: .85rem; }
  select, input { background: var(--surface-2); color: var(--ink); border: 1px solid var(--line); border-radius: 10px; min-height: 44px; padding: .5rem .7rem; font: 1rem var(--font-body); box-sizing: border-box; }
  .chips { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; }.chips button { display: flex; align-items: center; gap: .65rem; text-align: left; min-height: 52px; }.chips :global(svg) { flex: 0 0 auto; color: var(--spell-color); }.chips .chosen { background: var(--surface-2); border-color: var(--spell-color); }
  .owl-chat { display: flex; gap: .5rem; align-items: center; margin-top: 1rem; }.owl-chat label { color: var(--accent); }.owl-chat input { flex: 1; min-width: 0; }.panel-notice { font-size: .85rem; }
  .book { border-left: 6px solid var(--accent); }.book-pages { display: grid; grid-template-columns: 1fr 1fr; gap: 1.2rem; margin: 1.5rem 0; }.book article { display: flex; gap: .75rem; padding-bottom: 1rem; border-bottom: 1px solid var(--line); }.book article :global(svg) { flex: 0 0 auto; color: var(--spell-color); }.book h3 { color: var(--spell-color); font: 1.2rem var(--font-display); margin: 0 0 .4rem; }.book article p { font-size: .85rem; margin: 0 0 .4rem; }.book small { color: var(--ink-2); font-size: .7rem; }.demo-pending { display: block; }
  .settings-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin: 1.5rem 0; }.settings-fields label { display: grid; gap: .4rem; font-size: .85rem; }.settings-fields input { width: 100%; }.settings-fields label.toggle { display: flex; gap: .5rem; align-items: center; min-height: 44px; }.toggle input { width: 24px; height: 24px; min-height: 24px; accent-color: var(--accent); }.privacy-note { border-top: 1px solid var(--line); padding-top: 1rem; font-size: .85rem; }.file-input { display: none; }.target-list { display: flex; flex-wrap: wrap; gap: .6rem; }
  .story-editor { display: grid; gap: .5rem; }.story-editor textarea { width: 100%; box-sizing: border-box; border: 1px solid var(--line); border-radius: 10px; padding: .7rem; background: var(--surface-2); color: var(--ink); font: 1rem var(--font-body); }.object-editor { margin: 1rem 0; }.object-editor details { border-bottom: 1px solid var(--line); }.object-editor summary { min-height: 44px; display: list-item; align-content: center; cursor: pointer; }
  @media (max-width: 600px) {
    .hud { gap: .5rem; padding-inline: .65rem; }.brand { font-size: .8rem; }.round-info strong { font-size: .8rem; }.round-info .eyebrow { font-size: .6rem; }.hud button { padding: .5rem .65rem; }kbd { display: none; }.score { font-size: 1.1rem; min-width: 2rem; }
    .owl-whisper { top: calc(4.8rem + env(safe-area-inset-top)); left: .65rem; right: .65rem; max-width: none; padding: .6rem; }.owl-whisper p { font-size: .78rem; }.losses { top: auto; bottom: 10rem; font-size: .75rem; }
    .welcome { padding: 1.3rem; }.welcome h1 { font-size: 2rem; }.welcome p { font-size: .9rem; }.welcome small { font-size: .7rem; }
    .spell-deck { gap: .4rem; padding-inline: .65rem; }.ready-spell { min-width: 0; flex: 1; padding: .5rem .6rem; font-size: .78rem; gap: .4rem; }.ready-spell span { min-width: 0; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }.ready-spell small { display: none; }.desktop-power { display: none; }.cast-button { min-width: 3.5rem; }.menu-button { padding: .6rem; }.menu-button span { display: none; }
    .target-button { left: .65rem; bottom: calc(8.4rem + env(safe-area-inset-bottom)); font-size: .75rem; }.notice { width: calc(100% - 1.3rem); max-width: none; font-size: .75rem; bottom: calc(5rem + env(safe-area-inset-bottom)); }
    .sheet { padding: 1rem; width: calc(100% - 1rem); }.sheet h2 { font-size: 1.45rem; }.chips { grid-template-columns: repeat(2, minmax(0, 1fr)); }.chips button { font-size: .75rem; padding: .5rem; gap: .4rem; }.chips :global(svg) { width: 20px; }.book-pages { grid-template-columns: 1fr; }.spell-choice { width: 100%; }.spell-choice select { min-width: 0; flex: 1; }.settings-fields { gap: .7rem; }
  }
  @media (max-height: 500px) { .owl-whisper { max-width: 18rem; }.owl-whisper p { font-size: .7rem; }.welcome { top: 47%; max-height: calc(100dvh - 10rem); padding: .8rem; }.welcome h1 { font-size: 1.5rem; }.welcome p { font-size: .8rem; margin: .5rem 0; }.welcome small { display: none; }.target-button { bottom: 6rem; }.notice { max-width: 50%; right: 1rem; left: auto; transform: none; }.losses { top: auto; bottom: 6rem; } }
</style>
