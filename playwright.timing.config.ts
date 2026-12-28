import { defineConfig, devices } from '@playwright/test';
import { portFor, gitPlace } from './scripts/lib/e2e-port';

/**
 * The F306.1 timing run — ONE config, ONE test, its OWN port.
 *
 * Why a separate config and port:
 *  - testMatch `.timing.ts` keeps vitest and the e2e config from ever picking
 *    this up (it is a measurement, not a pass/fail suite).
 *  - reuseExistingServer is NEVER true: a `dev:test` server already listening
 *    on the e2e port would make a "real" run silently use the mock reader.
 *  - the port is TIMING_PORT if given, else the e2e port for this worktree
 *    plus 1000, so it can never land on the port another test already owns.
 *
 * Backends:
 *  - TIMING_BACKEND=mock → the mock reader (wiring only, never a measurement).
 *  - otherwise → ollama for every task the app routes to a model, and
 *    VITE_OLLAMA_INGEST_MODEL=TIMING_MODEL when that is set (unset = the
 *    app's own Automatic choice).
 * No API key ever goes into the webServer env: the Mistral key is handed to
 * the app at run time by the test itself, from the process env.
 */
const PORT = process.env.TIMING_PORT
  ? Number(process.env.TIMING_PORT)
  : portFor(undefined, gitPlace()) + 1000;
const BASE = `http://localhost:${PORT}`;
const MOCK = process.env.TIMING_BACKEND === 'mock';

const env: Record<string, string> = MOCK
  ? {
      VITE_PREFERRED_BACKEND: 'mock',
      VITE_INGEST_BACKEND: 'mock',
      VITE_CHAT_BACKEND: 'mock',
    }
  : {
      VITE_PREFERRED_BACKEND: 'ollama',
      VITE_INGEST_BACKEND: 'ollama',
      VITE_ANALYZE_BACKEND: 'ollama',
      VITE_CHAT_BACKEND: 'ollama',
    };
if (!MOCK && process.env.TIMING_MODEL) {
  env.VITE_OLLAMA_INGEST_MODEL = process.env.TIMING_MODEL;
}

export default defineConfig({
  testDir: './tests/timing',
  testMatch: /.*\.timing\.ts$/,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  // A real reader is slow by design; give the whole test room, not minutes.
  timeout: 40 * 60_000,
  reporter: [['list']],
  use: {
    baseURL: BASE,
    // NO TRACE. A trace records every page.evaluate argument, so a harness that ever hands the
    // page a credential would leave it on disk after a failed run. None is handed today (the PDF
    // pair is read on the device, F221.1); the printed receipt line is the record of a run.
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop-chrome',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: { args: ['--no-sandbox', '--disable-dev-shm-usage'] },
      },
    },
  ],
  webServer: {
    command: `npx vite dev --port ${PORT} --strictPort --bypass-lock`,
    url: BASE,
    reuseExistingServer: false,
    timeout: 120_000,
    env,
  },
});
