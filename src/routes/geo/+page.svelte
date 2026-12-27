<script lang="ts">
  import '$lib/styles/global.css';
  import { onMount } from 'svelte';
  import * as THREE from 'three';
  import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
  import { searchPlaces, fetchSceneForPlace } from '$lib/geo/scene-client';
  import { parsePlaceParams, placeQuery, SPAN_OPTIONS, EXAG_OPTIONS } from '$lib/geo/params';
  import { patchToHeightField } from '$lib/geo/scene';
  import type { PlaceCandidate } from '$lib/geo/open-meteo';
  import type { GeoSceneDescriptor } from '$lib/geo/scene';
  import type { SkyMood } from '$lib/geo/sun';

  // --- search state ---
  let query = $state('');
  let candidates = $state<PlaceCandidate[]>([]);
  let searching = $state(false);
  let busy = $state(false);
  let notice = $state('');

  // --- scene options ---
  let coastal = $state(false);
  let crossCheck = $state(false);
  let span = $state(0.08); // degrees of latitude, ~9 km at the default
  let exaggeration = $state(2);
  const GRID = 10; // 10×10 = 100 points: exactly the open-elevation batch cap

  let descriptor = $state<GeoSceneDescriptor | null>(null);
  let failures = $state<{ source: string; message: string }[]>([]);

  // --- three.js handles (built in onMount's world; plain three per repo convention) ---
  let host: HTMLDivElement;
  let renderer: THREE.WebGLRenderer | null = null;
  let scene: THREE.Scene | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let controls: OrbitControls | null = null;
  let raf = 0;
  let resizeObserver: ResizeObserver | null = null;
  let terrainMesh: THREE.Mesh | null = null;
  let waterMesh: THREE.Mesh | null = null;
  let sunLight: THREE.DirectionalLight | null = null;
  let ambient: THREE.AmbientLight | null = null;

  // WMO weather interpretation codes (open-meteo default). Kept small on purpose:
  // an unmapped code falls back to "code N", never to a made-up description.
  const WMO: Record<number, string> = {
    0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast',
    45: 'fog', 48: 'rime fog',
    51: 'light drizzle', 53: 'drizzle', 55: 'dense drizzle',
    56: 'freezing drizzle', 57: 'dense freezing drizzle',
    61: 'light rain', 63: 'rain', 65: 'heavy rain',
    66: 'freezing rain', 67: 'heavy freezing rain',
    71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains',
    80: 'light showers', 81: 'showers', 82: 'violent showers',
    85: 'snow showers', 86: 'heavy snow showers',
    95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'thunderstorm with heavy hail'
  };

  const MOOD_SKY: Record<SkyMood, string> = {
    night: '#070b16',
    'astro-twilight': '#141c33',
    'nautical-twilight': '#2c3a5e',
    'civil-twilight': '#7a5a58',
    day: '#8fb8de'
  };

  const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  function compass(deg: number | null): string {
    if (deg === null || !Number.isFinite(deg)) return '—';
    return COMPASS[Math.round(((deg % 360) / 22.5)) % 16];
  }
  function fmt(v: number | null, unit: string, digits = 1): string {
    return v === null || !Number.isFinite(v) ? '—' : `${v.toFixed(digits)} ${unit}`;
  }
  function fmtTime(d: Date | null, tz?: string): string {
    if (!d) return '—';
    try {
      return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: tz });
    } catch {
      return d.toISOString().slice(11, 16) + ' UTC';
    }
  }

  function parseCoordQuery(q: string): PlaceCandidate | null {
    const m = q.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (!m) return null;
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return { name: `${lat.toFixed(4)}, ${lon.toFixed(4)}`, latitude: lat, longitude: lon };
  }

  async function doSearch() {
    notice = '';
    candidates = [];
    const direct = parseCoordQuery(query);
    if (direct) {
      await pick(direct);
      return;
    }
    if (!query.trim()) return;
    searching = true;
    try {
      candidates = await searchPlaces(query);
      if (candidates.length === 0) notice = 'No places found for that search.';
    } catch (e) {
      notice = `Place search failed: ${String(e instanceof Error ? e.message : e)}`;
    } finally {
      searching = false;
    }
  }

  async function pick(place: PlaceCandidate) {
    busy = true;
    notice = '';
    failures = [];
    try {
      const result = await fetchSceneForPlace(place, {
        gridRows: GRID,
        gridCols: GRID,
        spanDeg: span,
        coastal,
        crossCheck
      });
      descriptor = result.descriptor;
      failures = result.failures;
      candidates = [];
      buildScene(result.descriptor);
      // The address bar follows the place: every pick is a shareable deep link.
      history.replaceState(null, '', placeQuery({ latitude: place.latitude, longitude: place.longitude, label: place.name }));
    } catch (e) {
      notice = `Scene build failed: ${String(e instanceof Error ? e.message : e)}`;
    } finally {
      busy = false;
    }
  }

  // --- three.js scene ---

  function skyColor(d: GeoSceneDescriptor): THREE.Color {
    return new THREE.Color(MOOD_SKY[d.mood] ?? '#000000');
  }

  function heightColor(t: number): THREE.Color {
    // t is 0..1 across the patch's own relief. Sand near/below sea level, green low,
    // brown mid, white high — a ramp, not data: the readout panel carries the numbers.
    if (t <= 0.02) return new THREE.Color('#8a7a5a');
    if (t < 0.45) return new THREE.Color('#4a6b3a').lerp(new THREE.Color('#7a6a45'), (t - 0.02) / 0.43);
    return new THREE.Color('#7a6a45').lerp(new THREE.Color('#e8ecef'), (t - 0.45) / 0.55);
  }

  function buildScene(d: GeoSceneDescriptor) {
    if (!host || !renderer) return;
    // Tear down the previous scene, keep the renderer.
    if (scene) {
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (m.material) {
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mat) => mat.dispose());
        }
      });
    }
    scene = new THREE.Scene();
    const bg = skyColor(d);
    scene.background = bg;
    scene.fog = new THREE.Fog(bg, 1, 1);

    const spanMetres = Math.max(50, d.terrain ? d.terrain.spanDeg * 111320 : 5000);
    camera = new THREE.PerspectiveCamera(55, 1, 0.5, spanMetres * 8);
    camera.position.set(0, spanMetres * 0.45, spanMetres * 0.75);

    // Lights: a sun placed by real altitude/azimuth when it is up; at night, only a
    // faint ambient so the terrain is legible — no invented moon.
    const altRad = (d.sun.altitudeDeg * Math.PI) / 180;
    const azRad = (d.sun.azimuthDeg * Math.PI) / 180;
    const sunUp = d.sun.altitudeDeg > -0.833;
    sunLight = new THREE.DirectionalLight(0xfff2dd, sunUp ? Math.max(0.15, Math.sin(Math.max(0.02, altRad)) * 2.2) : 0);
    sunLight.position.set(
      Math.sin(azRad) * Math.cos(altRad),
      Math.sin(altRad),
      -Math.cos(azRad) * Math.cos(altRad)
    ).multiplyScalar(spanMetres * 2);
    scene.add(sunLight);
    ambient = new THREE.AmbientLight(
      d.mood === 'night' ? 0x223044 : d.mood === 'day' ? 0xbfd4e8 : 0x6a7a94,
      d.mood === 'night' ? 0.5 : 0.9
    );
    scene.add(ambient);

    // Terrain: true horizontal scale (world units = metres), vertical exaggeration
    // applied to Y and stated in the panel — the way survey sections do it.
    if (d.terrain) {
      const hf = patchToHeightField(d.terrain);
      const { rows, cols } = d.terrain;
      const cell = spanMetres / Math.max(1, cols - 1);
      const geo = new THREE.PlaneGeometry(spanMetres, spanMetres, cols - 1, rows - 1);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const colors = new Float32Array(pos.count * 3);
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const v = hf[i] ?? 0;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      const relief = Math.max(1, max - min);
      for (let i = 0; i < pos.count; i++) {
        const v = hf[i] ?? 0;
        pos.setY(i, (v - min) * exaggeration);
        const c = heightColor((v - min) / relief);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
      terrainMesh = new THREE.Mesh(geo, mat);
      scene.add(terrainMesh);

      // Ocean plane: sea level is 0 m, so the water sits at y = 0 only when the terrain
      // actually reaches below it; otherwise it would float above the ground.
      if (d.water && min < 0.5) {
        const wgeo = new THREE.PlaneGeometry(spanMetres * 4, spanMetres * 4);
        wgeo.rotateX(-Math.PI / 2);
        const wmat = new THREE.MeshStandardMaterial({
          color: 0x2a5a7a, transparent: true, opacity: 0.6, roughness: 0.3, metalness: 0.1
        });
        waterMesh = new THREE.Mesh(wgeo, wmat);
        waterMesh.position.y = 0;
        scene.add(waterMesh);
      }
    }

    scene.fog = new THREE.Fog(bg, spanMetres * 1.2, spanMetres * 5);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.target.set(0, 0, 0);

    const loop = () => {
      raf = requestAnimationFrame(loop);
      controls?.update();
      renderer?.render(scene!, camera!);
    };
    cancelAnimationFrame(raf);
    loop();
  }

  function syncSize() {
    if (!renderer || !camera || !host) return;
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (w === 0 || h === 0) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  onMount(() => {
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    host.appendChild(renderer.domElement);
    syncSize();
    resizeObserver = new ResizeObserver(syncSize);
    resizeObserver.observe(host);
    // Deep link: ?lat&lon&label loads the place without a search; garbage params
    // are ignored, never turned into a coordinate.
    const params = parsePlaceParams(new URL(window.location.href));
    if (params) {
      span = params.spanDeg;
      exaggeration = params.exaggeration;
      coastal = params.coastal;
      crossCheck = params.crossCheck;
      const coordText = `${params.latitude.toFixed(5)}, ${params.longitude.toFixed(5)}`;
      query = params.label || coordText;
      pick({ name: params.label || coordText, latitude: params.latitude, longitude: params.longitude });
    }
    return () => {
      cancelAnimationFrame(raf);
      resizeObserver?.disconnect();
      controls?.dispose();
      renderer?.dispose();
    };
  });

  const d = $derived(descriptor);
</script>

<svelte:head>
  <title>Geo 3D — Reckons.AI</title>
</svelte:head>

<div class="geo-page">
  <header>
    <h1>Geo 3D</h1>
    <p class="sub">
      Search any place on Earth, or type <code>lat, lon</code> — terrain, weather, ocean and sun come from
      free keyless sources; nothing here is invented where a source was silent. The address bar is a shareable
      deep link (<code>?lat=…&amp;lon=…&amp;label=…</code>): it follows what you pick, and loads it when present.
    </p>
  </header>

  <div class="searchbar">
    <input
      type="text"
      placeholder="Place name, or 44.9, -93.1"
      bind:value={query}
      onkeydown={(e) => e.key === 'Enter' && doSearch()}
      disabled={searching || busy}
    />
    <button onclick={doSearch} disabled={searching || busy}>
      {searching ? 'Searching…' : 'Search'}
    </button>
    <label class="toggle"><input type="checkbox" bind:checked={coastal} /> coastal (ocean data)</label>
    <label class="toggle"><input type="checkbox" bind:checked={crossCheck} /> elevation cross-check</label>
    <label class="toggle">
      patch
      <select bind:value={span} disabled={busy}>
        {#each SPAN_OPTIONS as v (v)}
          <option value={v} selected={span === v}>~{Math.round(v * 111.32)} km</option>
        {/each}
        {#if !SPAN_OPTIONS.includes(span)}
          <option value={span} selected>~{Math.round(span * 111.32)} km (link)</option>
        {/if}
      </select>
    </label>
    <label class="toggle">
      vertical
      <select
        onchange={(e) => {
          exaggeration = Number((e.currentTarget as HTMLSelectElement).value);
          if (d) buildScene(d);
        }}
        disabled={busy}
      >
        {#each EXAG_OPTIONS as v (v)}
          <option value={v} selected={exaggeration === v}>{v}×</option>
        {/each}
        {#if !EXAG_OPTIONS.includes(exaggeration)}
          <option value={exaggeration} selected>{exaggeration}× (link)</option>
        {/if}
      </select>
    </label>
  </div>

  {#if notice}<p class="notice">{notice}</p>{/if}

  {#if candidates.length > 0}
    <div class="candidates">
      {#each candidates as c (c.name + c.latitude + c.longitude)}
        <button class="candidate" onclick={() => pick(c)} disabled={busy}>
          <strong>{c.name}</strong>
          {#if c.country}<span class="muted">{c.country}</span>{/if}
          <span class="muted mono">{c.latitude.toFixed(4)}, {c.longitude.toFixed(4)}</span>
        </button>
      {/each}
      <p class="muted hint">All candidates shown — place search ranks by name popularity, not by your intent.</p>
    </div>
  {/if}

  <div class="stage" bind:this={host}></div>

  {#if d}
    <section class="readout">
      <h2>{d.place.name}</h2>
      <dl>
        <dt>Position</dt><dd class="mono">{d.place.latitude.toFixed(5)}, {d.place.longitude.toFixed(5)}</dd>
        {#if d.place.timezone}<dt>Timezone</dt><dd class="mono">{d.place.timezone}</dd>{/if}
        <dt>Sun</dt>
        <dd>
          altitude {fmt(d.sun.altitudeDeg, '°', 2)}, azimuth {fmt(d.sun.azimuthDeg, '°', 1)}
          ({compass(d.sun.azimuthDeg)}) — {d.mood}
        </dd>
        <dt>Daylight</dt>
        <dd>
          {#if d.daylight.polarDay}polar day{/if}
          {#if d.daylight.polarNight}polar night{/if}
          {#if !d.daylight.polarDay && !d.daylight.polarNight}
            sunrise {fmtTime(d.daylight.sunrise, d.place.timezone)} → sunset {fmtTime(d.daylight.sunset, d.place.timezone)}
          {/if}
          ({d.daylight.daylightHours.toFixed(1)} h)
        </dd>
        {#if d.terrain}
          <dt>Terrain patch</dt>
          <dd>
            {d.terrain.rows}×{d.terrain.cols} cells over ~{(d.terrain.spanDeg * 111.32).toFixed(1)} km,
            vertical exaggeration {exaggeration}×, ~{fmt(d.terrain.metresPerCell, 'm/cell', 0)}
          </dd>
        {:else}
          <dt>Terrain</dt><dd class="warn">no elevation grid arrived (see failures)</dd>
        {/if}
        {#if d.weather}
          <dt>Weather now</dt>
          <dd>
            {fmt(d.weather.temperatureC, '°C')}
            {d.weather.weatherCode !== null ? WMO[d.weather.weatherCode] ?? `code ${d.weather.weatherCode}` : ''}
            · wind {fmt(d.weather.windSpeedKmh, 'km/h', 0)} from {compass(d.weather.windDirectionDeg)}
            · today {fmt(d.weather.dailyMinC, '°C', 0)}…{fmt(d.weather.dailyMaxC, '°C', 0)}
          </dd>
        {/if}
        {#if d.water}
          <dt>Ocean (nearest model cell, not necessarily yours)</dt>
          <dd>
            waves {fmt(d.water.waveHeightM, 'm', 1)} from {compass(d.water.waveDirectionDeg)},
            period {fmt(d.water.wavePeriodS, 's', 0)}, sea {fmt(d.water.seaSurfaceTemperatureC, '°C', 1)}
            at {d.water.time}
          </dd>
        {/if}
        {#if d.elevationCrossCheck}
          <dt>Cross-check</dt>
          <dd>{d.elevationCrossCheck.metres} m per {d.elevationCrossCheck.source}</dd>
        {/if}
      </dl>
      {#if failures.length > 0}
        <p class="warn">
          {failures.length} source failure{failures.length === 1 ? '' : 's'}:
          {failures.map((f) => `${f.source}: ${f.message}`).join(' · ')}
        </p>
      {/if}
      <p class="muted hint">
        Sources: {d.sources.map((s) => s.name).join(', ')}. None of them states its grid resolution in the
        API response, so none is claimed here — elevations are the sources' own values, at their own accuracy.
      </p>
    </section>
  {/if}
</div>

<style>
  .geo-page {
    min-height: 100dvh;
    background: var(--bg);
    color: var(--ink);
    font-family: var(--font-body);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
    padding: 1rem;
  }
  header { text-align: center; }
  h1 { font-family: var(--font-display); font-size: 1.4rem; margin: 0; letter-spacing: 0.04em; }
  h2 { font-family: var(--font-display); font-size: 1.1rem; margin: 0 0 0.4rem; }
  .sub { color: var(--muted); font-size: 0.85rem; margin: 0.25rem 0 0; max-width: 640px; }
  .searchbar {
    display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center;
    width: min(92vw, 760px);
  }
  input[type='text'] {
    flex: 1 1 220px;
    background: var(--surface); color: var(--ink);
    border: 1px solid var(--line); border-radius: var(--rad-sm);
    padding: 0.45rem 0.6rem; font-family: var(--font-mono); font-size: 0.85rem;
  }
  button {
    background: var(--accent); color: var(--bg);
    border: none; border-radius: var(--rad-sm);
    padding: 0.45rem 0.9rem; font-family: var(--font-body); font-size: 0.85rem; cursor: pointer;
  }
  button:disabled { opacity: 0.5; cursor: default; }
  .toggle { display: inline-flex; align-items: center; gap: 0.3rem; color: var(--muted); font-size: 0.8rem; }
  select {
    background: var(--surface); color: var(--ink);
    border: 1px solid var(--line); border-radius: var(--rad-sm);
    font-size: 0.8rem; padding: 0.2rem 0.3rem;
  }
  .notice { color: var(--danger); font-size: 0.85rem; margin: 0; }
  .candidates { display: flex; flex-direction: column; gap: 0.3rem; width: min(92vw, 760px); }
  .candidate {
    display: flex; gap: 0.5rem; align-items: baseline; text-align: left;
    background: var(--surface); color: var(--ink);
    border: 1px solid var(--line); border-radius: var(--rad-sm);
    padding: 0.4rem 0.6rem;
  }
  .candidate:hover { border-color: var(--accent); }
  .stage {
    position: relative;
    width: min(92vw, 900px);
    height: min(56vh, 520px);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    overflow: hidden;
  }
  .stage :global(canvas) { display: block; width: 100%; height: 100%; }
  .readout { width: min(92vw, 900px); }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.2rem 0.8rem; margin: 0 0 0.5rem; font-size: 0.85rem; }
  dt { color: var(--muted); font-family: var(--font-mono); font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; align-self: baseline; }
  dd { margin: 0; }
  .mono { font-family: var(--font-mono); }
  .muted { color: var(--muted); }
  .warn { color: var(--danger); font-size: 0.8rem; }
  .hint { font-size: 0.75rem; margin: 0.3rem 0 0; }
</style>