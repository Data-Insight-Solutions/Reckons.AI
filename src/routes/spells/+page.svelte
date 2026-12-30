<script lang="ts">
  import '$lib/styles/global.css';
  import { onMount } from 'svelte';
  import SpellGlyph from '$lib/game/spells/SpellGlyph.svelte';
  import { SPELLS, matchSpoken, supportedSpells, isUnlockTarget, unlockLevelOf, type Spell } from '$lib/game/spells/registry';
  import { DEFAULT_SETTINGS, SETTING_RULES, exportSettings, importSettings, loadSettings, owlSettingsCommand, saveSettings, validateSettings, type SpellSettings, type SettingsKey } from '$lib/game/spells/settings';
  import { startOwl } from '$lib/game/spells/owl';
  import { SCENES, type SceneName, type SceneSpec } from '$lib/game/spells/scenes';
  import { CURRICULUM, canPlay, hasAchievement, loadProgress, PROGRESS_KEY, award, playerLevel, qualifies, spellUnlocked, type Progress, type Curriculum, type Lesson, type CastingMode } from '$lib/game/spells/progression';
  import { TREASURES, type Treasure } from '$lib/game/spells/treasures';
  import type { XRStatus } from '$lib/game/engine/spell-xr';
  import type { GameView, GameOptions, SpellGame, ShoutMeter } from '$lib/game/engine/spell-poc';
  import type { GameSpaces } from '$lib/game/spells/spaces';
  import type { ObjectiveKind } from '$lib/game/spells/objectives';

  let host: HTMLDivElement;
  let engine = $state<SpellGame>();
  let meter: ShoutMeter | undefined;
  let spaces = $state<GameSpaces>();
  let view = $state<GameView | null>(null), ready = $state(false), fatal = $state(''), notice = $state('');
  let settings = $state<SpellSettings>({ ...DEFAULT_SETTINGS }), draft = $state<SpellSettings>({ ...DEFAULT_SETTINGS });
  let spells = $state<readonly Spell[]>(SPELLS), highlighted = $state('wingardium-leviosa');
  let owl = $state(startOwl()), panel = $state<'quick' | 'settings' | 'scene' | 'book' | 'targets' | 'lessons' | null>(null);
  let treasures = $state<readonly Treasure[]>(TREASURES);
  let curriculum = $state<Curriculum>(CURRICULUM), progress = $state<Progress>({}), lessonId = $state('first-lift');
  let xr = $state<XRStatus>({ available: false, presenting: false, pending: false, message: 'Checking headset support…' });
  let earnedMessage = $state('');
  let exploring = $state(false);
  const pendingAwards = new Set<Promise<void>>();
  let mic = $state<'off' | 'requesting' | 'on'>('off'), energy = $state(0), command = $state('');
  let spaceReady = $state(false), paused = $state(false), started = $state(false), lastResult = '', micAttempt = 0;
  let saving = $state(false), definitionWarning = $state('');
  let directionalFocus = $state(false);
  let sceneName = $state<SceneName>('room');
  let scene = $state<SceneSpec>(SCENES.room);
  let fileInput = $state<HTMLInputElement>();
  const allSpells = $derived(supportedSpells(spells));
  const available = $derived(allSpells.filter(spell => spellUnlocked(spell, progress, curriculum)));
  const lesson = $derived(curriculum.lessons.find(l => l.id === lessonId) ?? curriculum.lessons.find(l => l.id === 'first-lift')!);
  const rank = $derived(playerLevel(progress, curriculum));
  const activeSpell = $derived(available.find(spell => spell.id === highlighted) ?? available[0]);
  const compatibleTarget = $derived(activeSpell?.effect !== 'unlock' || isUnlockTarget(view?.selectedKind));
  const ended = $derived(view && view.objective.status !== 'running');
  const labels: Record<SettingsKey, string> = { balloonCount: 'Balloons', boxInterval: 'Box interval (seconds)', micGain: 'Mic gain',
    buoyancyDecay: 'Buoyancy decay', fallHeight: 'Fall height', shoutThreshold: 'Shout threshold', spellHints: 'Spell hints', owl: 'Owl', spellLock: 'Spell lock', clickToCast: 'Tap to cast' };

  onMount(() => {
    let cancelled = false;
    let latestScenes: Partial<Record<SceneName, SceneSpec>> = {};
    let refresh: (() => Promise<void>) | undefined;
    settings = loadSettings(localStorage);
    progress = loadProgress(localStorage);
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
            settings = snapshot.settings; spells = snapshot.spells; curriculum = snapshot.curriculum;
            progress = snapshot.progress; treasures = snapshot.treasures;
            latestScenes = snapshot.scenes;
            if (engine?.configure(settings)) {
              lastResult = ''; earnedMessage = ''; exploring = false;
              notice = 'Balloon count updated. A fresh practice attempt is ready.';
            }
            void refresh?.().catch(error => { if (!cancelled) notice = `Could not apply the space edit: ${message(error)}`; });
            definitionWarning = snapshot.warnings.join(' ');
          }, message => { if (!cancelled) definitionWarning = message; });
          if (cancelled) { opened.dispose(); return; }
          spaces = opened; spaceReady = true;
          const kb = new URL(location.href).searchParams.get('kb') ?? opened.activeId;
          const requested = (Object.keys(SCENES) as SceneName[]).find(name => opened.ids[name] === kb);
          if (requested) sceneName = requested;
        } catch (error) { notice = `Storage unavailable; playing with local settings. ${message(error)}`; }
        const requestedLesson = new URL(location.href).searchParams.get('lesson');
        const candidate = curriculum.lessons.find(l => l.id === requestedLesson && l.scene === sceneName)
          ?? curriculum.lessons.find(l => l.scene === sceneName && l.difficulty !== 'very-easy');
        if (candidate && canPlay(candidate, progress)) lessonId = candidate.id;
        else { sceneName = 'room'; lessonId = 'first-lift'; if (candidate) notice = 'Complete the earlier lesson to unlock this room.'; }
        highlighted = lesson.spell;
        scene = SCENES[sceneName];
        try { if (spaces) scene = await spaces.scene(sceneName); } catch (error) { notice = `Invalid space details; using the bundled space. ${message(error)}`; }
        owl = { ...owl, phase: 'setup', message: lesson.story };
        if (cancelled) return;
        const gameOptions: GameOptions = {
          settings, scene,
          onChange(next) {
            if (cancelled) return;
            view = next;
            if (started && next.objective.status !== 'running' && lastResult !== next.objective.status) {
              lastResult = next.objective.status;
              if (qualifies(lesson, next)) {
                earn(lesson.achievement, next.mode);
                earnedMessage = `${lesson.title} complete · ${next.mode === 'tap' ? 'tap casting' : 'manual casting'}. Stay and explore.`;
              } else earnedMessage = next.objective.status === 'lost' ? next.objective.message : 'Practice complete. Use the lesson spells without dragging or changing physics to earn its achievement.';
              owl = { ...owl, message: earnedMessage };
            }
          },
          onCast(spell) { if (spell.effect === 'reset') { lastResult = ''; earnedMessage = ''; exploring = false; } notice = `${spell.incantation} · ${spell.description}`; },
          onTargetTap() { if (activeSpell) cast(activeSpell); },
          canCast: spell => spellUnlocked(spell, progress, curriculum),
          onDiscovery: id => earn(id, settings.clickToCast ? 'tap' : 'manual'),
          onXRState: state => { xr = state; },
          onXRStart() { if (!started) begin(); closePanel(); engine?.pause(false); },
          xrStatus: () => `${scene.title} · ${view?.reaction || (ended ? 'Explore' : `${view?.castsLeft ?? lesson.casts} casts`)} · ${activeSpell?.incantation ?? ''}`,
          xrActions: () => [
            { id: 'previous', label: 'Previous spell', run: () => cycleSpell(-1), disabled: settings.spellLock },
            { id: 'next', label: 'Next spell', run: () => cycleSpell(1), disabled: settings.spellLock },
            { id: 'cast', label: `Cast · ${view?.selectedKind ?? 'choose a target'}`, run: () => { if (activeSpell) cast(activeSpell); }, disabled: paused || !compatibleTarget },
            { id: 'pause', label: paused ? 'Resume' : 'Pause', run: () => { paused = !paused; engine?.pause(paused); } },
            { id: 'restart', label: 'Restart lesson', run: () => { begin(); engine?.pause(false); } },
            { id: 'lesson', label: 'Next unlocked lesson', run: nextLesson },
            { id: 'gift', label: view?.rewards[0] ? `Use ${treasures.find(t => t.id === view?.rewards[0])?.title}` : 'No gift collected', run: () => { if (view?.rewards[0]) engine?.useReward(view.rewards[0]); }, disabled: !view?.rewards.length || paused },
          ],
          onDoorEnter(destination) {
            const next = (Object.keys(SCENES) as SceneName[]).find(name => SCENES[name].stableId === destination);
            if (next) goScene(next); else notice = 'This door has no available destination. Edit its leap in the main editor.';
          },
          onAssetWarning(text) { notice = text; },
        };
        let applied = '', refreshing: Promise<void> | undefined;
        refresh = () => {
          if (refreshing) return refreshing;
          refreshing = (async () => {
            while (!cancelled) {
              const next = latestScenes[sceneName] ?? scene;
              // Selecting a lesson is play state. Only authored definitions invalidate
              // the engine; saving an earned achievement must not turn a win into practice.
              const signature = JSON.stringify([next, treasures, curriculum]);
              if (signature === applied) break;
              const edited = !!applied;
              ready = false;
              await engine?.exitVR();
              engine?.dispose(); engine = undefined;
              if (cancelled) return;
              scene = next; lastResult = ''; earnedMessage = ''; exploring = false;
              const game = await module.createSpellGame(host, { ...gameOptions, settings, scene, treasures, practice: edited });
              if (cancelled) { game.dispose(); return; }
              engine = game; applied = signature; game.configure(settings);
              if (started) game.reset(scene.custom ? scene.objective : lesson.objective, scene.custom ? undefined : lesson);
              game.pause(paused || panel !== null);
              owl = { ...owl, message: scene.intro || lesson.story };
              if (edited) notice = 'Space updated. A fresh practice attempt is ready; earned achievements are unchanged.';
              ready = true;
            }
          })().finally(() => { refreshing = undefined; });
          return refreshing;
        };
        await refresh();
        if (cancelled) return;
        meter = module.createShoutMeter(value => { energy = value; }, () => { if (activeSpell) cast(activeSpell); });
        ready = true;
      } catch (error) { if (!cancelled) fatal = `The space could not open. ${message(error)}`; }
    })();
    return () => { cancelled = true; micAttempt++; meter?.dispose(); engine?.dispose(); spaces?.dispose(); document.removeEventListener('visibilitychange', hide); };
  });

  $effect(() => {
    const shouldPause = paused || panel !== null;
    engine?.pause(shouldPause);
  });
  function message(error: unknown) { return error instanceof Error ? error.message : String(error); }
  function begin(kind: ObjectiveKind = scene.objective) {
    lastResult = ''; earnedMessage = ''; exploring = false; paused = false; notice = ''; panel = null; started = true;
    owl = { ...owl, phase: 'playing', message: lesson.story };
    engine?.pause(false); engine?.reset(kind, scene.custom ? undefined : lesson);
  }
  function nextLesson() {
    const next = curriculum.lessons.find(l => l.difficulty !== 'very-easy' && l.id !== lesson.id && canPlay(l, progress) && !hasAchievement(progress, l.achievement));
    if (next) chooseLesson(next); else if (!xr.presenting) openPanel('lessons');
  }
  function explore() {
    exploring = true; closePanel(); engine?.pause(false);
    owl = { ...owl, phase: 'playing', message: 'Take a look around. Try your unlocked spells on the room and its objects.' };
    notice = `Exploring ${scene.title}.`;
  }
  function chooseLesson(next: Lesson) {
    if (!canPlay(next, progress)) { notice = 'Complete the earlier lesson first.'; return; }
    if (next.scene === sceneName) { lessonId = next.id; highlighted = next.spell; begin(next.objective); }
    else void goScene(next.scene, next.id);
  }
  async function goScene(name: SceneName, nextLessonId?: string) {
    const next = curriculum.lessons.find(l => l.id === nextLessonId) ?? curriculum.lessons.find(l => l.scene === name && l.difficulty !== 'very-easy');
    if (!next || !canPlay(next, progress)) { notice = 'That room opens after its earlier lesson. Use Lessons to see the path.'; return; }
    if (name === sceneName) { chooseLesson(next); return; }
    try {
      await Promise.all([...pendingAwards]); await engine?.exitVR();
      if (!spaces) throw new Error('Storage is unavailable. Reload to reconnect the lessons.');
      spaces.play(name, next.id);
    } catch (error) { notice = message(error); }
  }
  function earn(id: string, mode: CastingMode) {
    if (scene.custom || progress[id]?.includes(mode)) return;
    const save = (async () => {
      try {
        if (spaces) await spaces.earn(id, mode);
        progress = award(progress, id, mode);
        try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress)); } catch { if (!spaces) throw new Error('Progress could not be saved on this device.'); }
        const achievement = curriculum.achievements.find(a => a.id === id);
        notice = `${achievement?.hidden ? 'Hidden achievement' : 'Achievement'}: ${achievement?.title}. Level ${playerLevel(progress, curriculum).level}.`;
      } catch (error) { notice = `Achievement not saved: ${message(error)}`; }
    })();
    pendingAwards.add(save); void save.finally(() => pendingAwards.delete(save));
  }
  function cycleSpell(direction: number) { if (!available.length) return; const index = available.findIndex(s => s.id === highlighted); highlighted = available[(index + direction + available.length) % available.length].id; }
  async function enterVR() { if (engine) await engine.enterVR(); }
  function cast(spell: Spell) {
    if (!spellUnlocked(spell, progress, curriculum)) { notice = `${spell.incantation} unlocks at level ${spell.unlockLevel}.`; return; }
    if (settings.spellLock && spell.id !== highlighted) { notice = 'Unlock the ready spell to choose another.'; return; }
    highlighted = spell.id;
    if (!engine?.cast(spell)) notice = panel ? 'Close the panel to cast.' : spell.effect === 'unlock'
      ? 'Alohomora opens a chest or a door. Choose one to unlock it.' : 'Tap an object to cast the ready spell. Start a round if the space is waiting.';
  }
  async function toggleMode(key: 'spellLock' | 'clickToCast') {
    try { await applySettings({ ...settings, [key]: !settings[key] }); }
    catch (error) { notice = message(error); }
  }
  function openPanel(next: typeof panel) {
    panel = next;
    if (next === 'settings') draft = { ...settings };
  }
  function closePanel() { panel = null; paused = false; }

  function toggleQuick() { if (panel) closePanel(); else { paused = true; panel = 'quick'; } }
  function chooseSpell(spell: Spell) {
    if (!spellUnlocked(spell, progress, curriculum)) return;
    if (settings.spellLock && highlighted !== spell.id) { notice = 'Unlock the ready spell to choose another.'; return; }
    highlighted = spell.id; closePanel();
    notice = `${spell.incantation} ready. ${settings.clickToCast ? 'Select a compatible object to cast.' : 'Select a compatible object, then press Cast.'}`;
  }
  function selectTarget(id: string) {
    engine?.select(id); closePanel(); engine?.pause(false);
    if (settings.clickToCast && view?.playing && activeSpell) cast(activeSpell);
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
        const spell = matchSpoken(summon ? 'accio' : command, spells);
        if (spell) { chooseSpell(spell); if (target) selectTarget(target.id); }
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
    // LG's conventional remote sends Enter for OK and 461 for Back.
    if (event.key === 'Escape' || event.keyCode === 461 || event.key === 'GoBack') { event.preventDefault(); engine?.charge(false); if (panel) closePanel(); else if (ready) toggleQuick(); return; }
    const target = event.target as HTMLElement;
    const editing = target.closest('input, textarea, select, [contenteditable="true"]');
    if (ready && !editing && event.key.startsWith('Arrow') && (panel || directionalFocus || ['ArrowUp', 'ArrowDown'].includes(event.key))) {
      event.preventDefault(); directionalFocus = true;
      const scope = document.querySelector<HTMLElement>('.sheet') ?? document.querySelector<HTMLElement>('main')!;
      const controls = [...scope.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input[type="checkbox"]:not(:disabled), summary')]
        .filter(control => control.getClientRects().length > 0);
      const current = controls.indexOf(document.activeElement as HTMLElement);
      const direction = ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1;
      const initial = scope.querySelector<HTMLElement>('.welcome .primary, .ready-spell');
      const next = current < 0 ? initial ?? controls[0] : controls[(current + direction + controls.length) % controls.length];
      next?.focus(); next?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return;
    }
    if (ready && !panel && !editing && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault(); engine?.look(event.key === 'ArrowLeft' ? -0.3 : 0.3); return;
    }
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
<svelte:window onkeydown={keydown} onpointerdown={() => { directionalFocus = false; }} onpointerup={() => engine?.charge(false)} onpointercancel={() => engine?.charge(false)} onblur={() => engine?.charge(false)} />

<main class="spell-canvas">
  <div class="space-view" bind:this={host}></div>
  {#if ready && !panel}<nav class="look-controls" aria-label="Look around"><button onclick={() => engine?.look(-0.35)} aria-label="Look left">‹</button><button onclick={() => engine?.look(0, true)} aria-label="Centre view">Centre</button><button onclick={() => engine?.look(0.35)} aria-label="Look right">›</button></nav>{/if}
  <header class="hud">
    <a class="brand" href="/" aria-label="Back to Reckons.AI">Reckons<span>.AI</span></a>
    <div class="round-info"><span class="eyebrow">Level {rank.level} · {scene.custom ? 'Custom practice' : lesson.difficulty} · {settings.clickToCast ? 'Tap' : 'Manual'}</span><strong>{scene.title}</strong></div>
    <div class="score" aria-label="Seconds aloft">{(view?.objective.elapsed ?? 0).toFixed(1)}<small>s</small></div>
    <button onclick={toggleQuick} disabled={!ready} aria-label={panel ? 'Resume game' : 'Pause game'}>{panel ? 'Resume' : 'Pause'}<kbd>Q</kbd></button>
  </header>

  {#if ready && owl.phase === 'playing' && settings.owl && !panel}
    <aside class="owl-whisper" aria-label="The Owl"><span aria-hidden="true">◉ ◉</span><p>{owl.message}</p></aside>
  {/if}
  {#if view?.objective.kind === 'box-drop' && started}<div class="losses">{view.objective.losses} / 5 boxes missed</div>{/if}
  {#if view?.reaction && !panel}<div class="reaction" role="status" aria-label="Space reaction">{view.reaction}</div>{/if}
  {#if ready && !panel && started && ended && !exploring && view?.objective.status !== 'lost'}
    <aside class="explore-card" aria-label="Lesson result"><p>{earnedMessage}</p><button onclick={() => openPanel('lessons')}>Choose Lesson</button><button onclick={() => begin()}>Try Again</button><button onclick={explore}>Explore</button></aside>
  {/if}

  {#if !panel}
    {#if fatal}
      <section class="welcome" aria-label="Space unavailable"><h1>This space could not open.</h1><p role="alert">{fatal}</p><a href="/">Back to Reckons.AI</a></section>
    {:else if !ready}
      <section class="welcome" aria-label="Loading"><p class="eyebrow">Spell Canvas</p><h1>A little magic.</h1><p>Opening your space…</p></section>
    {:else if owl.phase === 'setup' || !started}
      <section class="welcome" aria-label="Current lesson">
        <p class="eyebrow">{scene.title} · {scene.custom ? 'Custom practice' : lesson.difficulty}</p>
        <h1>{scene.custom ? 'Your own possibilities.' : lesson.title}</h1>
        <p class="intro-story">{scene.intro}</p>
        <p>{scene.custom ? 'Your chosen objects and treasures make this visit. Experiment freely; custom rounds do not award lesson achievements.' : lesson.story}</p><button class="primary" onclick={() => begin()}>Enter space</button>
        <button onclick={() => openPanel('lessons')}>Choose Lesson</button>
        {#if xr.available}<button onclick={enterVR} disabled={xr.pending}>Enter VR</button>{/if}
        <small>{settings.clickToCast ? 'Tap an object to cast. Drag to move it.' : 'Tap to select, then Cast. Drag to move it.'} Remote: Up/Down to move focus, OK to choose, Back for the menu.</small>
      </section>
    {:else if view?.objective.status === 'lost' && !exploring}
      <section class="welcome ending" aria-label="Round ending">
        <p class="eyebrow">Try again</p><h1>Magic takes practice.</h1>
        <p>{view.objective.message}</p>
        <button onclick={() => openPanel('lessons')}>Choose Lesson</button>
        <button onclick={() => begin(view?.objective.kind)}>Try Again</button>
        <button onclick={explore}>Explore</button>
      </section>
    {/if}
  {/if}

  <button class="target-button" onclick={() => openPanel('targets')} disabled={!ready}>{view?.selectedKind ? `${view.selectedKind} selected` : 'Select an object'}<span aria-hidden="true">◎</span></button>
  {#if view?.rewards.length && !panel}<div class="gifts" aria-label="Collected treasures">{#each view.rewards as id}<button onclick={() => engine?.useReward(id)}>Use {treasures.find(t => t.id === id)?.title}</button>{/each}</div>{/if}
  <footer class="spell-deck" aria-label="Spell controls">
    <button class="ready-spell" onclick={() => openPanel('quick')} disabled={!ready} aria-label="Choose ready spell">
      {#if activeSpell}<SpellGlyph glyph={activeSpell.glyph} /><span><small>{settings.spellLock ? 'Locked spell' : 'Ready spell'}</small>{activeSpell.incantation}</span>{/if}
    </button>
    <button class="charge desktop-power" onpointerdown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); engine?.charge(true); }} onkeydown={(event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); engine?.charge(true); } }} onkeyup={() => engine?.charge(false)} aria-label="Hold to charge power">Power <meter min="0" max="1" value={view?.power ?? 0.5}></meter></button>
    {#if activeSpell}<button class="primary cast-button" onclick={() => cast(activeSpell)} disabled={!view?.playing || !!panel || !compatibleTarget} title={!compatibleTarget ? 'Select a door or chest for Alohomora.' : undefined}>Cast</button>{/if}
    <button class="menu-button" onclick={toggleQuick} disabled={!ready} aria-label="Open spell menu">Spells <span aria-hidden="true">☷</span></button>
  </footer>
  <p class="notice" role="status">{definitionWarning || notice || (view?.castsLeft != null && started ? `${view.castsLeft} casts remaining · ${view.modified || view.dragged ? 'Practice round' : settings.clickToCast ? 'Tap casting' : 'Manual casting'}` : '')}</p>

  {#if panel}
    <div class="scrim"></div>
    <div class="sheet" class:book={panel === 'book'} role="dialog" aria-modal="true" aria-label={panel === 'lessons' ? 'Lessons and discoveries' : panel === 'quick' ? 'Spell menu' : panel === 'book' ? 'The Spellbook' : panel === 'scene' ? 'Edit space' : panel === 'settings' ? 'Space settings' : 'Choose an object'} tabindex="-1" use:focusPanel>
      <header><div><p class="eyebrow">{scene.title} · Paused</p><h2>{panel === 'lessons' ? 'Your path through the spaces.' : panel === 'quick' ? 'A spell for every possibility.' : panel === 'book' ? 'The Spellbook' : panel === 'scene' ? 'Shape this space.' : panel === 'settings' ? 'Make it yours.' : 'Choose an object'}</h2></div><button onclick={closePanel} aria-label="Close panel">{panel === 'quick' ? 'Resume' : 'Close'}</button></header>
      {#if panel === 'quick'}
        <nav class="menu-tools" aria-label="Space controls">
          <button onclick={() => openPanel('targets')}>{view?.selectedKind ? `${view.selectedKind} selected` : 'Choose an object'}</button>
          <button onclick={() => openPanel('book')}>Spellbook</button><button onclick={() => openPanel('settings')} aria-label="Space settings">Settings</button>
          <button onclick={() => openPanel('scene')} disabled={!spaceReady}>Edit space</button>
          <button onclick={() => openPanel('lessons')}>Lessons & discoveries</button>
          <button onclick={enterVR} disabled={!xr.available || xr.pending} title={xr.message}>Enter VR</button>
          <button class:enabled={mic === 'on'} onclick={toggleMic} aria-label={mic === 'off' ? 'Enable local sound trigger' : 'Stop microphone'}>{mic === 'off' ? 'Mic' : mic === 'requesting' ? 'Cancel mic' : 'Mic on'}</button>
        </nav>
        <div class="modes">
          <label class="spell-choice">Ready spell<select bind:value={highlighted} aria-label="Ready spell" disabled={settings.spellLock}>{#each available as spell (spell.id)}<option value={spell.id}>{spell.incantation}</option>{/each}</select></label>
          <button aria-pressed={settings.spellLock} disabled={saving} onclick={() => toggleMode('spellLock')}>{settings.spellLock ? 'Spell locked' : 'Lock spell'}</button>
          <button aria-pressed={settings.clickToCast} disabled={saving} onclick={() => toggleMode('clickToCast')}>Auto-cast {settings.clickToCast ? 'on · select an object' : 'off · select, then Cast'}</button>
          <button class="charge" onpointerdown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); engine?.charge(true); }} onkeydown={(event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); engine?.charge(true); } }} onkeyup={() => engine?.charge(false)} aria-label="Charge spell power">Power <meter min="0" max="1" value={view?.power ?? 0.5}></meter></button>
          {#if mic === 'on'}<meter aria-label="Local microphone energy" min="0" max="1" value={energy}></meter>{/if}
        </div>
        <p class="muted">Level {rank.level} · {rank.xp} experience. Choosing a spell only readies it. {settings.clickToCast ? 'Auto-cast fires when you select a compatible object.' : 'Select a compatible object, then press Cast.'} Scenery becomes solid on its first successful spell. Dragging makes the lesson a practice round.</p>
        <p class="muted">{xr.message}</p>
        <div class="chips" aria-label="Choose a spell">
          {#each allSpells as spell (spell.id)}<button class:chosen={highlighted === spell.id} style={`--spell-color:${spell.color}`} onclick={() => chooseSpell(spell)} disabled={!spellUnlocked(spell, progress, curriculum) || settings.spellLock && highlighted !== spell.id} title={settings.spellHints ? spell.description : undefined}><SpellGlyph glyph={spell.glyph} /><span>{spell.incantation}{#if !spellUnlocked(spell, progress, curriculum)}<small>Level {spell.unlockLevel}</small>{/if}</span></button>{/each}
        </div>
        {#if settings.spellHints && activeSpell}<p class="spell-hint">{activeSpell.description}</p>{/if}
        {#if settings.owl}<form class="owl-chat" onsubmit={sendCommand}><label for="owl-command">Owl</label><input id="owl-command" bind:value={command} placeholder="set balloons to 8, or type a spell" autocomplete="off" maxlength="100" disabled={saving} /><button type="submit" disabled={saving}>Send</button></form>{/if}
        <nav class="space-links" aria-label="Game spaces"><button onclick={() => goScene('room')}>Return to Study</button><button onclick={() => openPanel('lessons')}>Choose a destination</button></nav>
      {:else if panel === 'lessons'}
        <p>Level {rank.level} · {rank.xp} experience · {rank.next} to the next level. Alohomora unlocks at level {unlockLevelOf('alohomora')}. Each achievement grants experience once; manual mastery adds a one-time bonus.</p>
        <div class="lesson-list">{#each curriculum.lessons as item (item.id)}
          <article class:current={lessonId === item.id}><div><small>{item.difficulty} · {SCENES[item.scene].title}{item.difficulty === 'very-easy' ? ' · Optional, already unlocked' : ''}</small><h3>{item.title}</h3>
            <p>{item.story}</p><small>{progress[item.achievement]?.length ? `Earned: ${progress[item.achievement].join(' + ')}` : canPlay(item, progress) ? 'Ready to play' : `Complete ${curriculum.achievements.find(a => a.id === item.prerequisite)?.title} first`}</small></div>
            <button onclick={() => chooseLesson(item)} disabled={!canPlay(item, progress)}>{hasAchievement(progress, item.achievement) ? 'Replay' : 'Play'} {item.title}</button>
          </article>{/each}</div>
        <h3>Discoveries</h3><p>Something stirs beneath the Study’s willow. Aim Lumos through the moonlit window. From level {unlockLevelOf('alohomora')}, try Alohomora on the labelled doors and each room’s chest.</p>
        <ul>{#each curriculum.achievements.filter(a => a.hidden) as achievement}<li>{hasAchievement(progress, achievement.id) ? achievement.title : 'Undiscovered'}</li>{/each}</ul>
        <button onclick={() => goScene('room')}>Return to Moon Study</button>
      {:else if panel === 'book'}
        <p>Explore the incantations and their effects. Invented or unverified origins are marked; their game representations are playable.</p>
        <div class="book-pages">{#each allSpells as spell (spell.id)}<article style={`--spell-color:${spell.color}`}><SpellGlyph glyph={spell.glyph} size={28} /><div><h3>{spell.incantation}</h3><p>{spell.description}</p><small>{spellUnlocked(spell, progress, curriculum) ? 'Unlocked' : `Unlocks at level ${spell.unlockLevel}`} · {spell.canonical ? 'Traditional incantation' : 'Invented / origin unverified'}</small>{#if spell.demo}<a href={spell.demo}>Watch</a>{:else}<small class="demo-pending">Demonstration queued</small>{/if}</div></article>{/each}</div>
        <button onclick={() => visit('book')} disabled={!spaceReady}>Open the spellbook space</button>
      {:else if panel === 'settings'}
        <p>These values live in the spellbook. Edit its attributes here, in the main editor, or through the Owl.</p>
        <p>Tap casting is easier. Turn it off to select first and cast separately for manual mastery. Restart after changing the casting mode or physics to begin a new difficulty record.</p>
        <div class="settings-fields">
          {#each ['balloonCount', 'boxInterval', 'micGain', 'buoyancyDecay', 'fallHeight', 'shoutThreshold'] as key}{@const typedKey = key as Exclude<SettingsKey, 'owl' | 'spellHints' | 'spellLock' | 'clickToCast'>}<label>{labels[typedKey]}<input type="number" min={SETTING_RULES[typedKey].min} max={SETTING_RULES[typedKey].max} step={SETTING_RULES[typedKey].step} bind:value={draft[typedKey]} /></label>{/each}
          <label class="toggle"><input type="checkbox" bind:checked={draft.spellHints} />Spell hints</label><label class="toggle"><input type="checkbox" bind:checked={draft.owl} />The Owl</label>
          <label class="toggle"><input type="checkbox" bind:checked={draft.spellLock} />Lock ready spell</label><label class="toggle"><input type="checkbox" bind:checked={draft.clickToCast} />Auto-cast when selecting an object</label>
        </div>
        <p class="privacy-note">The mic measures sound on this device; it does not recognise words. On-device Whisper is a follow-up.</p>
        <div class="actions"><button class="primary" onclick={saveDraft} disabled={saving}>Save settings</button><button onclick={downloadSettings} disabled={saving}>Download JSON</button><button onclick={() => fileInput?.click()} disabled={saving}>Import JSON</button></div>
        <input class="file-input" type="file" accept=".json,application/json" bind:this={fileInput} onchange={importFile} aria-label="Import settings file" />
        <div class="actions"><button onclick={() => visit('book')} disabled={!spaceReady}>Edit spellbook attributes</button><button onclick={() => visit(sceneName)} disabled={!spaceReady}>Open full editor</button></div>
      {:else if panel === 'scene'}
        <p>Edit this level in its space graph. Select a room or object, then open <strong>Game attributes</strong> in its node panel. Change its name, position, size, appearance or other supported attributes there.</p>
        <p>Accepted edits update the open game. Room changes begin a fresh practice attempt; earned achievements stay saved.</p>
        <div class="actions"><button class="primary" onclick={() => visit(sceneName)}>Open space graph</button>{#if spaces}<a href={spaces.editorUrl(sceneName)} target="_blank" rel="noopener">Edit in another tab</a>{/if}</div>
        <p>The spellbook holds shared controls, spells, lessons and rewards.</p>
        <div class="actions"><button onclick={() => visit('book')}>Open spellbook graph</button>{#if spaces}<a href={spaces.editorUrl('book')} target="_blank" rel="noopener">Edit spellbook in another tab</a>{/if}</div>
      {:else}
        <p>Select an object with a tap, drag, or keyboard.</p>
        <div class="target-list">{#each view?.objects ?? [] as object, index (object.id)}<button data-object-id={object.id} data-materialized={object.materialized} data-opened={object.opened} data-position={`${object.position.x.toFixed(2)} ${object.position.y.toFixed(2)} ${object.position.z.toFixed(2)}`} onclick={() => selectTarget(object.id)} aria-label={`Select ${object.kind} ${index + 1}`}>{object.label ?? object.kind}{object.kind === 'window' ? object.opened ? ' · discovered' : ' · outside' : object.opened ? ' · open' : !object.materialized ? ' · in the background' : ` ${index + 1}`}</button>{/each}</div>
      {/if}
      <p class="panel-notice" role="status">{definitionWarning || notice}</p>
    </div>
  {/if}
</main>

<style>
  button:focus-visible, a:focus-visible, input:focus-visible, select:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
  .look-controls { position: absolute; z-index: 22; right: 1rem; bottom: calc(6.5rem + env(safe-area-inset-bottom)); display: flex; gap: .3rem; }.look-controls button { padding: .45rem .75rem; background: color-mix(in srgb, var(--surface) 88%, transparent); }.look-controls button:first-child, .look-controls button:last-child { font-size: 1.4rem; min-width: 44px; }
  .reaction { position: absolute; z-index: 24; top: 28%; left: 50%; transform: translateX(-50%); max-width: min(80%, 32rem); text-align: center; pointer-events: none; padding: .6rem 1rem; border-radius: 1rem; color: var(--accent); background: var(--surface); border: 1px solid var(--line); }
  .explore-card { position: absolute; top: 9rem; right: 1rem; z-index: 21; max-width: 19rem; padding: .8rem; background: color-mix(in srgb, var(--surface) 92%, transparent); border: 1px solid var(--line); border-radius: 14px; }.explore-card p { margin: 0 0 .5rem; font-size: .8rem; }.explore-card button { margin: .2rem; font-size: .75rem; }
  .gifts { position: absolute; bottom: 11rem; right: 1rem; z-index: 22; display: flex; flex-wrap: wrap; gap: .4rem; }
  .lesson-list article { padding: 1rem 0; border-bottom: 1px solid var(--line); }.lesson-list h3 { margin: .4rem 0; }.lesson-list p { font-size: .85rem; }.lesson-list small, .chips small { display: block; color: var(--ink-2); font-size: .7rem; }.lesson-list .current h3 { color: var(--accent); }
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
  .welcome h1 { font: 2.4rem/1.1 var(--font-display); margin: .8rem 0; }.welcome p { color: var(--ink-2); line-height: 1.55; }.welcome button { margin: .3rem; }.welcome small { display: block; font-size: .75rem; color: var(--ink-2); margin-top: 1rem; }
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
  @media (max-width: 600px) {
    .look-controls { right: .65rem; bottom: calc(8.4rem + env(safe-area-inset-bottom)); }.look-controls button { padding: .35rem .5rem; font-size: .75rem; }
    .hud { gap: .5rem; padding-inline: .65rem; }.brand { font-size: .8rem; }.round-info strong { font-size: .8rem; }.round-info .eyebrow { font-size: .6rem; }.hud button { padding: .5rem .65rem; }kbd { display: none; }.score { font-size: 1.1rem; min-width: 2rem; }
    .owl-whisper { top: calc(4.8rem + env(safe-area-inset-top)); left: .65rem; right: .65rem; max-width: none; padding: .6rem; }.owl-whisper p { font-size: .78rem; }.losses { top: auto; bottom: calc(12rem + env(safe-area-inset-bottom)); font-size: .75rem; }
    .welcome { padding: 1.3rem; }.welcome h1 { font-size: 2rem; }.welcome p { font-size: .9rem; }.welcome small { font-size: .7rem; }
    .spell-deck { gap: .4rem; padding-inline: .65rem; }.ready-spell { min-width: 0; flex: 1; padding: .5rem .6rem; font-size: .78rem; gap: .4rem; }.ready-spell span { min-width: 0; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }.ready-spell small { display: none; }.desktop-power { display: none; }.cast-button { min-width: 3.5rem; }.menu-button { padding: .6rem; }.menu-button span { display: none; }
    .target-button { left: .65rem; bottom: calc(8.4rem + env(safe-area-inset-bottom)); font-size: .75rem; }.notice { width: calc(100% - 1.3rem); max-width: none; font-size: .75rem; bottom: calc(5rem + env(safe-area-inset-bottom)); }
    .sheet { padding: 1rem; width: calc(100% - 1rem); }.sheet h2 { font-size: 1.45rem; }.chips { grid-template-columns: repeat(2, minmax(0, 1fr)); }.chips button { font-size: .75rem; padding: .5rem; gap: .4rem; }.chips :global(svg) { width: 20px; }.book-pages { grid-template-columns: 1fr; }.spell-choice { width: 100%; }.spell-choice select { min-width: 0; flex: 1; }.settings-fields { gap: .7rem; }
  }
  @media (max-height: 500px) { .owl-whisper { max-width: 18rem; }.owl-whisper p { font-size: .7rem; }.welcome { top: 47%; max-height: calc(100dvh - 10rem); padding: .8rem; }.welcome h1 { font-size: 1.5rem; }.welcome p { font-size: .8rem; margin: .5rem 0; }.welcome small { display: none; }.target-button { bottom: 6rem; }.notice { max-width: 50%; right: 1rem; left: auto; transform: none; }.losses { top: auto; bottom: 6rem; } }
</style>
