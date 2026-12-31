<script lang="ts">
  /** Finds a ready-made 3D object in the connected libraries and puts it on the selected thing (F307.1). */
  import { addPlugin, installed } from '$lib/stores/plugins.svelte';
  import { glbOverrides } from '$lib/stores/glb-overrides.svelte';
  import { PLUGINS } from '$lib/plugins/library';
  import { ON_CANVAS, asDataUrl, packGlb, resized, wrongWith } from './glb';
  import { keepObject, originOf, type Origin } from './keep';
  import { CC0, HEAVY, LIBRARIES, LIBRARY_IDS, fetchParts, filesOf, searchPolyHaven, searchSketchfab, type Found, type LibraryId } from './libraries';
  let { about }: { about: string } = $props();

  const LICENSES = [CC0, { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' }, { name: 'The license of the shop', url: '' }, { name: 'I made it myself', url: '' }];
  const OWN = 'Another place';
  const here = $derived(LIBRARY_IDS.filter(installed)), more = $derived(LIBRARY_IDS.filter((l) => !installed(l)));
  let chosen = $state<LibraryId>(), query = $state(''), found = $state.raw<Found[] | null>(null), shown = $state(24), busy = $state(''), problem = $state('');
  let pick = $state.raw<Found | null>(null), file = $state.raw<{ url: string; bytes: number; canvas: string } | null>(null), kept = $state.raw<{ undo: () => Promise<void>; isNew: boolean } | null>(null);
  let shop = $state(''), name = $state(''), maker = $state(''), license = $state(''), page = $state('');
  const at = $derived(chosen && here.includes(chosen) ? chosen : here[0]), lib = $derived(at && LIBRARIES[at]), card = (id: LibraryId) => PLUGINS.find((p) => p.id === id)!;
  const now = $derived(about && glbOverrides().has(about) ? originOf(about) : null);
  const origin = $derived<Origin | null>(pick ? pick : lib?.how === 'file' && name.trim() && license ? { name: name.trim(), maker: maker.trim(), page: page.trim(), license: lib.shops?.find((s) => s.name === shop)?.license ?? LICENSES.find((l) => l.name === license)! } : null);
  const size = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
  let turn = 0;
  function clear() { turn++; busy = ''; pick = null; file = null; kept = null; problem = ''; }
  function open(l: LibraryId) { clear(); chosen = l; found = null; shop = name = maker = license = page = ''; }
  async function run(what: string, f: (mine: () => boolean) => Promise<void>) {
    const t = ++turn; busy = what; problem = '';
    try { await f(() => t === turn); } catch (e) { if (t === turn) problem = e instanceof Error ? e.message : String(e); } finally { if (t === turn) busy = ''; }
  }
  const search = () => { clear(); return run('Looking…', async (mine) => { const r = await (at === 'poly-haven' ? searchPolyHaven : searchSketchfab)(query.trim()); if (mine()) { found = r; shown = 24; } }); };
  /** Reads it as the canvas will, so that a file which cannot be drawn is refused here. */
  async function ready(data: Uint8Array<ArrayBuffer>, mine: () => boolean) {
    const no = wrongWith(data); if (no) throw new Error(no);
    const url = await asDataUrl(data), { loadGltfTemplate } = await import('$lib/components/GraphNode.svelte');
    let canvas = url;
    try {
      const { Box3, Vector3 } = await import('three'), box = new Box3().setFromObject(await loadGltfTemplate(url)), size = box.getSize(new Vector3()), c = box.getCenter(new Vector3()), most = Math.max(size.x, size.y, size.z);
      if (!(most > 0) || !Number.isFinite(most)) throw new Error('empty');
      canvas = await asDataUrl(resized(data, [c.x, c.y, c.z], ON_CANVAS / most));
    } catch { throw new Error('This object cannot be drawn here. Try another version of it, with ordinary JPG or PNG textures.'); }
    if (mine()) file = { url, bytes: data.length, canvas };
  }
  function choose(f: Found) { clear(); pick = f; if (at === 'poly-haven') void run('Fetching it…', async (mine) => ready(packGlb(await fetchParts(await filesOf(f.id))), mine)); }
  function bring(e: Event & { currentTarget: HTMLInputElement }) { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (!f) return; file = null; kept = null; if (!pick && !name) name = f.name.replace(/\.glb$/i, '').replace(/[_-]+/g, ' '); void run('Reading it…', async (mine) => ready(new Uint8Array(await f.arrayBuffer()), mine)); }
  const keep = () => run('Saving it…', async () => { const isNew = !about, k = await keepObject(file!.canvas, origin!, about); kept = { undo: k.undo, isNew }; });
  const undo = () => run('Taking it off…', async () => { await kept!.undo(); kept = null; });
</script>

{#snippet connect(l: LibraryId)}{@const p = card(l)}<li><div><b>{p.name}</b> <small>{p.cost}</small><p>{p.summary}</p>{#if p.sends}<p>Sends: {p.sends}</p>{/if}</div><button type="button" onclick={() => { void addPlugin(l); open(l); }} aria-label="Connect {p.name}">Connect</button></li>{/snippet}
{#snippet upload()}<label class="file"><input type="file" accept=".glb,model/gltf-binary" onchange={bring} /><span>Add the GLB file</span></label>{/snippet}

<div class="finder">
  {#if now}<p class="note">On it now: {now.name ?? 'a 3D object'}{now.maker ? ` by ${now.maker}` : ''}{now.license ? `, ${now.license}` : ''}. A new one takes its place.</p>{/if}
  {#if here.length > 1}<div class="tabs" role="group" aria-label="Library">{#each here as l (l)}<button type="button" aria-pressed={l === at} onclick={() => open(l)}>{LIBRARIES[l].name}</button>{/each}</div>{/if}

  {#if lib && at}
    {#if lib.how !== 'file'}
      <form onsubmit={(e) => { e.preventDefault(); void search(); }}><label>What are you looking for?<input type="search" maxlength="80" placeholder="lantern" bind:value={query} /></label><button type="submit" disabled={!!busy || !query.trim()}>Search {lib.name}</button></form>
      <p class="note">{#if at === 'poly-haven'}Objects by <a href="https://polyhaven.com" target="_blank" rel="noopener">Poly Haven</a>. Free for any use. Your words stay on this device.{:else}Objects provided by <a href="https://sketchfab.com" target="_blank" rel="noopener">Sketchfab</a>. Only licenses that also allow business use are shown.{/if}</p>
      {#if found && !pick}
        <p class="note" role="status">{found.length ? `${found.length}${at === 'sketchfab' && found.length === 24 ? ' or more' : ''} found` : 'Nothing found. Try one simple word in English.'}</p>
        <ul class="grid">{#each found.slice(0, shown) as f (f.id)}<li><button type="button" onclick={() => choose(f)}>{#if f.picture}<img src={f.picture} alt="" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" />{/if}<b>{f.name}</b><small>{f.license.name}</small></button></li>{/each}</ul>
        {#if found.length > shown}<button type="button" onclick={() => (shown += 24)}>Show more</button>{/if}
      {/if}
    {:else}
      <p class="note">{at === '3d-shops' ? 'Buy or download it in the shop, then add the file here. Nothing is bought through Reckons.AI.' : 'Download it on their site, then add the file here.'}</p>
      <ul class="shops">{#each lib.shops ?? [] as s (s.name)}<li><a href={s.url} target="_blank" rel="noopener">{s.name} ↗</a></li>{/each}</ul>
      {@render upload()}
      {#if file && !kept}
        <label>What is it called?<input maxlength="120" bind:value={name} /></label>
        <label>Where is it from?<select bind:value={() => shop, (v) => { shop = v; const s = lib.shops?.find((x) => x.name === v); if (s) page = s.url; else if (lib.shops?.some((x) => x.url === page)) page = ''; license = s?.license?.name ?? ''; }}><option value="" disabled>Choose</option>{#each lib.shops ?? [] as s (s.name)}<option>{s.name}</option>{/each}<option>{OWN}</option></select></label>
        <label>Who made it?<input maxlength="120" bind:value={maker} /></label>
        <label>Its page<input type="url" maxlength="400" bind:value={page} /></label>
        <label>Its license<select bind:value={license}><option value="" disabled>Choose what the page says</option>{#if lib.shops?.find((s) => s.name === shop)?.license}<option>{lib.shops.find((s) => s.name === shop)?.license?.name}</option>{/if}{#each LICENSES as l (l.name)}<option>{l.name}</option>{/each}</select></label>
        {#if license === 'The license of the shop'}<p class="warn">Most shops do not let you pass the file itself on, and it travels with whatever you publish here. Read the license first.</p>{/if}
      {/if}
    {/if}

    {#if pick}
      <section aria-label="The chosen object">
        <button type="button" class="plain" onclick={clear}>← Back to the results</button><h3>{pick.name}</h3>
        {#if !file && pick.picture}<img class="big" src={pick.picture} alt={pick.name} />{/if}
        <p class="note">By {pick.maker}. License: <a href={pick.license.url} target="_blank" rel="noopener">{pick.license.name}</a>{pick.license.credit ? ', so name the maker wherever you show it' : ', no credit needed'}.{pick.triangles ? ` ${pick.triangles.toLocaleString('en-US')} triangles.` : ''} <a href={pick.page} target="_blank" rel="noopener">Its page ↗</a></p>
        {#if pick.triangles > HEAVY}<p class="warn">This is a detailed object. It can slow down a phone or an older computer.</p>{/if}
        {#if lib.how === 'there' && !kept}<ol><li><a href={pick.page} target="_blank" rel="noopener">Open it on Sketchfab ↗</a>, sign in with a free account and press Download 3D Model.</li><li>Pick <b>GLB</b>, with the smallest textures.</li><li>Add the file here. The maker and the license are filled in for you.</li></ol>{@render upload()}{/if}
      </section>
    {/if}
    {#if file}<div class="view">{#key file.url}{#await import('$lib/components/AssetGlbViewer.svelte') then v}<v.default url={file.url} />{/await}{/key}</div><p class="note">Turn it with your finger or the mouse. {size(file.bytes)}.</p>
      {#if kept}<p role="status">{kept.isNew ? 'It is a new thing here.' : 'It is on the selected thing.'} You see it in the 3D view. <button type="button" class="plain" disabled={!!busy} onclick={undo}>Take it off again</button></p>
      {:else}<div class="do"><button type="button" class="go" disabled={!!busy || !origin} onclick={keep}>{about ? 'Put it on the selected thing' : 'Add it as a new thing'}</button><a class="save" href={file.url} download="{(origin?.name ?? 'object').replace(/[^\w-]+/g, '-').toLowerCase()}.glb">Save the file</a></div>{/if}{/if}
    {#if busy}<p class="note" role="status">{busy}</p>{/if}{#if problem}<p class="warn" role="alert">{problem}</p>{/if}
  {/if}

  {#if more.length}<details open={!here.length}><summary>{here.length ? 'Connect another library' : 'Connect a library, free or paid'}</summary><ul class="more">{#each more as l (l)}{@render connect(l)}{/each}</ul></details>{/if}
</div>

<style>
  .finder, form, section { display: grid; gap: 0.8rem; min-width: 0; color: var(--ink); } p, h3 { margin: 0; overflow-wrap: anywhere; } h3 { font: 700 1.05rem var(--font-body); } .note { color: var(--ink-2); font-size: 0.92rem; line-height: 1.45; } .warn { padding-left: 0.7rem; border-left: 3px solid var(--warn, #e0a33a); font-size: 0.92rem; line-height: 1.45; } a { color: var(--accent); }
  label { display: grid; gap: 0.3rem; font-weight: 600; } input, select { width: 100%; min-width: 0; min-height: 44px; box-sizing: border-box; padding: 0.4rem 0.8rem; font: 1rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; }
  button, .save, .file span { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0 1rem; font: 600 0.95rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 22px; cursor: pointer; text-decoration: none; } button:disabled { opacity: 0.55; cursor: default; } .go { background: #12776d; color: #fff; border-color: transparent; } .plain { justify-self: start; padding: 0; color: var(--accent); background: none; border: 0; text-decoration: underline; }
  .file { position: relative; justify-self: start; } .file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; } .file:focus-within span { outline: 3px solid var(--accent); outline-offset: 2px; }
  .tabs, .do, .shops { display: flex; flex-wrap: wrap; gap: 0.5rem; } .tabs [aria-pressed='true'] { border-color: var(--accent); color: var(--accent); } ul { margin: 0; padding: 0; list-style: none; } ol { display: grid; gap: 0.4rem; margin: 0; padding-left: 1.3rem; line-height: 1.45; } .shops { gap: 0.2rem 1.2rem; } .shops a { display: inline-flex; align-items: center; min-height: 44px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr)); gap: 0.5rem; } .grid li { display: grid; min-width: 0; } .grid button { display: grid; align-content: start; justify-items: start; gap: 0.15rem; padding: 0.4rem; border-radius: 12px; text-align: left; font-size: 0.86rem; } .grid b { overflow-wrap: anywhere; } small { font-weight: 400; color: var(--ink-2); } .grid img { width: 100%; aspect-ratio: 1; object-fit: contain; }
  .big { width: 100%; max-height: 14rem; object-fit: contain; } .view { position: relative; height: 18rem; border-radius: 12px; overflow: hidden; background: var(--surface-2); touch-action: none; }
  summary { padding: 0.5rem 0; font-weight: 600; cursor: pointer; } .more { display: grid; gap: 0.6rem; } .more li { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; padding: 0.7rem 0.8rem; border: 1px solid var(--line); border-radius: 12px; } .more div { flex: 1 1 14rem; min-width: 0; } .more p { margin-top: 0.2rem; font-size: 0.9rem; line-height: 1.4; color: var(--ink-2); } :is(a, button, input, select, summary):focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>
