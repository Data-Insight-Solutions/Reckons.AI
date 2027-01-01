<script lang="ts">
  /** The games, near the top of the welcome page and About. MATT, 2026-12-31: "Interactive page should be a highlight on the landing and about pages." */
  import { GAMES } from '$lib/game/shelf';
</script>

<section class="play" id="play" aria-labelledby="play-title">
  <div class="words">
    <h2 id="play-title">Play a game.<br /><em>Then make your own.</em></h2>
    <p>Answer a few questions and play your own game a minute later. It works on this device, without an account, and you can send it to anyone as one file.</p>
    <p class="do"><a class="make" href="/interact?make=new" data-testid="landing-games">Make a game</a> <a href="/interact">All games</a> <a href="/book">Make a picture book</a> <a href="/meme">Make a meme</a></p>
  </div>
  <ul>
    {#each GAMES as g (g.href)}
      <li><a href={g.href} data-testid="landing-example-{g.href === '/spells' ? 'spell-canvas' : g.href.slice(1)}"><img src={g.picture} alt="" width="640" height="400" loading="lazy" /><b>{g.name}</b><span>{g.say}</span></a></li>
    {/each}
  </ul>
</section>

<style>
  .play { position: relative; z-index: 1; max-width: 1100px; margin: 0 auto; padding: 4rem 2rem 4.5rem; }
  .words { max-width: 40rem; }
  h2 { margin: 0; font: 800 clamp(1.9rem, 5vw, 3rem)/1.08 var(--font-display); color: var(--ink); } em { font-style: normal; color: var(--accent); }
  p { margin: 0.9rem 0 0; font-size: 1.05rem; line-height: 1.55; color: var(--ink-2); }
  .do { display: flex; flex-wrap: wrap; align-items: center; gap: 0.2rem 1.4rem; } .do a { display: inline-flex; align-items: center; min-height: 44px; color: var(--ink-2); text-underline-offset: 3px; } .do a:hover { color: var(--ink); }
  .do .make { min-height: 52px; padding: 0 1.8rem; border-radius: 26px; background: #12776d; color: #fff; font-weight: 700; font-size: 1.1rem; text-decoration: none; } .do .make:hover { color: #fff; background: #0f655d; }
  ul { list-style: none; margin: 2rem 0 0; padding: 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: 1.4rem 1.1rem; }
  li a { display: grid; gap: 0.2rem; color: var(--ink); text-decoration: none; } li img { width: 100%; height: auto; aspect-ratio: 16/10; object-fit: cover; border-radius: 16px; margin-bottom: 0.4rem; transition: filter 0.2s; } li a:hover img { filter: brightness(1.12); }
  li b { font-size: 1.1rem; } li span { color: var(--ink-2); line-height: 1.45; font-size: 0.95rem; }
  a:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; border-radius: 16px; }
  @media (max-width: 900px) { ul { grid-template-columns: repeat(2, 1fr); } }
  @media (max-width: 640px) { .play { padding: 2.5rem 1rem 3rem; } li span { font-size: 0.88rem; } }
</style>
