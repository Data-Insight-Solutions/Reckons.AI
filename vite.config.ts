import { sveltekit } from '@sveltejs/kit/vite';
import { withPwa } from '@vite-pwa/sveltekit';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'path';
import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { mdsvex } from 'mdsvex';
import { deviceBridge } from './scripts/dev-server/device-bridge.ts';
import { standaloneGames } from './scripts/game/standalone.ts';

/**
 * THE VERSION HAS ONE SOURCE, AND IT IS package.json.
 *
 * The landing badge used to read `alpha · v0.2.0` as a hardcoded literal, independent of the
 * declared version — two numbers that could drift, and did: main carried 68 commits merged
 * after 0.2.0 was set while the badge went on claiming it. A version string that no longer
 * describes the build is a stale claim, and kb:honest-status does not exempt one because it is
 * short. Injected here so the interface cannot state a version the package does not.
 */
const pkgVersion = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

/**
 * Workbox normally precaches every generated JS/WASM asset. That defeats an
 * application-level opt-in: a fresh install would still download Kokoro,
 * Hume, Whisper/Transformers and ONNX before the user enabled voice.
 *
 * Generated chunks are content-hashed, so identify optional runtime chunks by
 * stable source strings instead of brittle filenames. They remain available
 * on demand and the runtime cache stores them after the explicit first use.
 */
function isOptInRuntimeAsset(url: string): boolean {
  if (url.endsWith('.wasm')) return true;
  if (!url.endsWith('.js')) return false;

  const relative = decodeURIComponent(url).replace(/^\/+/, '');
  const clientRelative = relative.replace(/^client\//, '');
  const candidates = [
    path.resolve(process.cwd(), 'build', clientRelative),
    path.resolve(process.cwd(), '.svelte-kit/output', relative),
    path.resolve(process.cwd(), '.svelte-kit/output/client', clientRelative),
  ];
  const file = candidates.find((candidate) => fs.existsSync(candidate));
  if (!file) return false;

  const source = fs.readFileSync(file, 'utf8');
  return [
    'Kokoro-82M-v1.0-ONNX',
    'KokoroTTS',
    'automatic-speech-recognition',
    'Whisper download declined',
    'empathicVoice',
    'HumeClient',
    'EVIWebAudioPlayer',
    'onnxruntime-web',
    'spell-canvas-runtime', // Rapier game loads/caches only after entering /interact.
    'spell-canvas-assets', // Its embedded models and sky follow the same opt-in boundary.
  ].some((marker) => source.includes(marker));
}

/** Preserve @vite-pwa/sveltekit's public-URL mapping when adding our custom
 * manifest transform (the integration only injects its own transform when no
 * custom transform is supplied). */
function toPublicPrecacheUrl(url: string): string | null {
  if (url === 'prerendered/fallback.html') return null;
  if (/^(client\/)?play\//.test(url)) return null; // Megabytes that only somebody who sends a game needs.
  if (url.startsWith('client/')) url = url.slice(7);
  else if (url.startsWith('prerendered/dependencies/')) url = url.slice(25);
  else if (url.startsWith('prerendered/pages/')) url = url.slice(18);

  if (url.endsWith('.html')) {
    if (url === 'index.html') return '/';
    if (url.endsWith('/index.html')) return url.slice(0, -11);
    return url.slice(0, -5);
  }
  return url === 'manifest.webmanifest' ? null : url;
}

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkgVersion) },
  plugins: [
    // Tailwind v4 powers the shadcn-svelte design-system foundation only.
    // src/lib/styles/tailwind.css imports theme + utilities layers WITHOUT
    // preflight, so the hand-rolled Liquid theme in global.css is untouched.
    tailwindcss(),
    // Settings → This Device: agent watch, host specs, installed models. Dev server only.
    deviceBridge(),
    // Each game as one file that plays by itself, at /play/.
    standaloneGames(),
    ...withPwa(
    // F27 Phase 2 (Graph Publishing): mdsvex compiles content/**/*.md (frontmatter + markdown
    // body written by src/lib/publish/site-export.ts) into Svelte components so the /docs route
    // group can import them directly via import.meta.glob. SvelteKit 3 no longer reads
    // svelte.config.js, so the configuration lives here. Adapter stays adapter-static.
    {
      extensions: ['.svelte', '.md'],
      preprocess: [vitePreprocess(), mdsvex({ extension: '.md' })],
      adapter: adapter({
        pages: 'build',
        assets: 'build',
        fallback: 'index.html',
        precompress: false,
        strict: true
      }),
      alias: { $lib: './src/lib' }
    },
    {
      strategies: 'generateSW',
      registerType: 'autoUpdate',
      maximumFileSizeToCacheInBytes: 50_000_000,
      manifest: {
        name: 'Reckons.AI',
        short_name: 'Reckons',
        description: 'The semantic understanding knowledge graph that you review and automatically edit, compare, and share.',
        theme_color: '#0a0a0b',
        background_color: '#0a0a0b',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      generateSW: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,wasm}'],
        manifestTransforms: [async (entries) => ({
          manifest: entries.flatMap((entry) => {
            if (isOptInRuntimeAsset(entry.url)) return [];
            const url = toPublicPrecacheUrl(entry.url);
            return url ? [{ ...entry, url }] : [];
          }),
          warnings: [],
        })],
        runtimeCaching: [
          {
            // Lazy app runtimes (voice/ML and optional 3D decoders) are cached
            // only after a feature requests them, never during PWA install.
            urlPattern: /\/(?:_app\/immutable|draco\/).+\.(?:js|wasm)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'opt-in-app-runtimes',
              expiration: { maxEntries: 40, maxAgeSeconds: 30 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            }
          },
          {
            // Cache HuggingFace model files (ONNX weights, tokenizers, configs)
            // after first download so WASM LLM + embeddings work offline.
            urlPattern: /^https:\/\/huggingface\.co\/.+\/(resolve|raw)\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'hf-models',
              expiration: { maxEntries: 50, maxAgeSeconds: 30 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
              rangeRequests: true,
            }
          },
          {
            // Cache CDN assets (ONNX WASM runtime fallback from jsdelivr)
            urlPattern: /^https:\/\/cdn\.jsdelivr\.net\/.+\.(wasm|mjs|js)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'cdn-assets',
              expiration: { maxEntries: 20, maxAgeSeconds: 30 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            }
          }
        ]
      }
    }
    )
  ],
  resolve: {
    alias: {
      // onnxruntime-node is a Node.js-only native addon. @huggingface/transformers imports
      // it statically alongside onnxruntime-web and selects at runtime via process.release.
      // In a browser/worker context Vite bundles the real addon whose module-level init
      // calls registerBackend() on undefined browser APIs — crashing the worker.
      // Aliasing to an empty stub lets the import succeed; the node branch is never taken.
      'onnxruntime-node': path.resolve('./src/lib/integrations/llm/onnx-node-stub.js')
    }
  },
  worker: { format: 'es' },
  // Agent worktrees, private workspaces and test output are never imported by the app, but
  // watching them exhausts the inotify limit (ENOSPC) and stops dev reloads altogether.
  server: {
    watch: {
      ignored: ['**/.claude/**', '**/reckons-workspace/**', '**/mcp-workspace/**',
        '**/tests/visual/screenshots/**', '**/test-results/**', '**/playwright-report/**'],
    },
  },
  // kokoro-js is imported only once someone turns voice on, so Vite met it mid-session, re-bundled, and RELOADED
  // the page on the very click that enabled voice (seen 2026-11-25, dev only). Pre-bundled at start instead.
  optimizeDeps: { exclude: ['@huggingface/transformers', 'onnxruntime-web'], include: ['kokoro-js'] },
  ssr: { noExternal: ['bits-ui', 'svelte-toolbelt', 'runed'] }
});
