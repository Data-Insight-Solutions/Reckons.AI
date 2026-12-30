<script lang="ts">
  /** Asked when somebody comes back to a game that comes with the app: go on, or start again. */
  let { title, say, go, ready, oncontinue, onagain }: { title: string; say: string; go: string; ready: boolean; oncontinue: () => void; onagain: () => void } = $props();
</script>

<div class="back" role="dialog" aria-labelledby="back-name">
  <h2 id="back-name">{title}</h2>
  <p>Welcome back. {say}.</p>
  <button type="button" class="on" onclick={oncontinue} disabled={!ready}>{ready ? go : 'Getting it ready…'}</button>
  <button type="button" onclick={onagain} disabled={!ready}>Start again</button>
</div>

<style>
  .back { position: absolute; z-index: 5; inset: 0; display: grid; justify-items: center; align-content: center; gap: 0.7rem; padding: 1.2rem; text-align: center; color: #fff; background: radial-gradient(ellipse at center, rgba(10, 14, 28, 0.88), rgba(10, 14, 28, 0.55)); }
  h2 { margin: 0; font: 800 clamp(1.9rem, 8vw, 3.4rem)/1.1 var(--font-display); } p { margin: 0; max-width: 32rem; font-size: 1.1rem; line-height: 1.5; }
  button { min-width: 200px; min-height: 52px; padding: 0 1.4rem; font: 700 1.1rem var(--font-body); color: #fff; background: rgba(255, 255, 255, 0.16); border: 0; border-radius: 28px; cursor: pointer; } .on { margin-top: 0.6rem; background: #158a3e; font-size: 1.3rem; } button:disabled { opacity: 0.6; }
  button:focus-visible { outline: 3px solid #ffd76a; outline-offset: 2px; }
</style>
