/** Runs generated object code in a headless browser with no network, and photographs it (F305.1). */
import { build } from 'esbuild';
import { chromium, type Browser, type Page } from '@playwright/test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

export type Built = { parts: number; materials: number; triangles: number; size: number[]; problems: string[]; floating: string[] };
export type Rendered = { ok: boolean; backend: string; errors: string[]; built?: Built; png?: Buffer };

/** The page: builds the object, draws four sides into a render target, and returns the pixels. */
const PAGE = `
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { buildObject, setStage } from './kit.js';

window.run = async (source, size, style) => {
  const errors = [];
  const keep = (...a) => errors.push(a.map(String).join(' ').slice(0, 400));
  const oldError = console.error, oldWarn = console.warn;
  console.error = keep;
  console.warn = (...a) => { if (/TSL|Node|WGSL|shader/i.test(a.join(' '))) keep(...a); };
  let backend = 'none', built, url;
  try {
    const r = buildObject(source, TSL, style);
    built = { parts: r.parts, materials: r.materials, triangles: Math.round(r.triangles), size: r.size, problems: r.problems, floating: r.floating };
    if (!r.parts) throw new Error('build() made no parts');
    const renderer = new THREE.WebGPURenderer({ antialias: false });
    await renderer.init();
    backend = renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2';
    renderer.backend.device?.addEventListener('uncapturederror', (e) => keep(e.error.message));
    const scene = new THREE.Scene();
    setStage(scene, renderer, style);
    scene.add(r.object);
    const target = new THREE.RenderTarget(size, size, { type: THREE.HalfFloatType, samples: 4 });
    const h = r.size[1], reach = Math.hypot(...r.size) / 2;
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    const sheet = Object.assign(document.createElement('canvas'), { width: size * 2, height: size * 2 });
    const ctx = sheet.getContext('2d');
    const angles = [35, 90, 0, 215];
    for (let i = 0; i < 4; i++) {
      const a = (angles[i] * Math.PI) / 180, d = (reach * 1.12) / Math.sin((15 * Math.PI) / 180);
      cam.position.set(Math.sin(a) * d * 0.97, h / 2 + d * 0.22, Math.cos(a) * d * 0.97);
      cam.lookAt(0, h / 2, 0);
      renderer.setRenderTarget(target);
      await renderer.renderAsync(scene, cam);
      const px = await renderer.readRenderTargetPixelsAsync(target, 0, 0, size, size);
      const img = ctx.createImageData(size, size);
      const tone = (x) => { const y = Math.max(0, x) * 0.9; const t = (y * (2.51 * y + 0.03)) / (y * (2.43 * y + 0.59) + 0.14); const c = Math.min(1, t); return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055); };
      const flip = backend === 'webgl2';
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const s = ((flip ? size - 1 - y : y) * size + x) * 4, o = (y * size + x) * 4;
        for (let c = 0; c < 3; c++) img.data[o + c] = tone(THREE.DataUtils.fromHalfFloat(px[s + c]));
        img.data[o + 3] = 255;
      }
      ctx.putImageData(img, (i % 2) * size, Math.floor(i / 2) * size);
    }
    url = sheet.toDataURL('image/png');
    renderer.dispose();
  } catch (e) {
    const at = /<anonymous>:(\\d+):/.exec(e.stack ?? '');
    keep((e.message ?? String(e)) + (at ? ' (line ' + Math.max(1, Number(at[1]) - 3) + ')' : ''));
  }
  console.error = oldError; console.warn = oldWarn;
  return { backend, errors: [...new Set(errors)].slice(0, 6), built, url };
};
window.ready = true;
`;

export class ObjectRenderer {
  private constructor(private browser: Browser, private script: string) {}

  /** `webgl` drops the WebGPU adapter, to check the fallback most viewers without WebGPU will get. */
  static async open({ webgl = false } = {}): Promise<ObjectRenderer> {
    const out = await build({ stdin: { contents: PAGE, resolveDir: HERE, loader: 'js' }, bundle: true, format: 'esm', write: false, target: 'esnext', logLevel: 'error' });
    // SwiftShader: a software GPU, slow but a real WebGPU implementation, so shaders are compiled as
    // WGSL. Headless Chromium offers no adapter for this machine's NVIDIA cards (measured 2026-12-28).
    const browser = await chromium.launch({ channel: 'chromium', args: webgl ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-features=WebGPU'] : ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader'] });
    return new ObjectRenderer(browser, out.outputFiles[0].text);
  }

  private async page(): Promise<Page> {
    const page = await this.browser.newPage();
    await page.route('**/*', (r) => {
      const url = r.request().url();
      if (url === 'http://localhost/') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><script type="module" src="/run.js"></script>' });
      if (url === 'http://localhost/run.js') return r.fulfill({ contentType: 'text/javascript', body: this.script });
      return r.abort();
    });
    await page.goto('http://localhost/');
    await page.waitForFunction('window.ready');
    return page;
  }

  async render(source: string, size = 384, style = 'standard', timeoutMs = 120_000): Promise<Rendered> {
    const page = await this.page();
    let timer: NodeJS.Timeout | undefined;
    try {
      const work = page.evaluate(([s, n, y]) => (window as unknown as { run: (s: string, n: number, y: string) => Promise<{ backend: string; errors: string[]; built?: Built; url?: string }> }).run(s as string, n as number, y as string), [source, size, style] as const);
      work.catch(() => {});
      const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`still running after ${timeoutMs / 1000} s: too many parts or an endless loop`)), timeoutMs); });
      const r = await Promise.race([work, late]);
      return { ok: !r.errors.length && !!r.url && !r.built?.problems.length, backend: r.backend, errors: [...r.errors, ...(r.built?.problems ?? [])], built: r.built, png: r.url ? Buffer.from(r.url.split(',')[1], 'base64') : undefined };
    } catch (e) {
      return { ok: false, backend: 'none', errors: [(e as Error).message.slice(0, 400)] };
    } finally {
      clearTimeout(timer);
      await page.close({ runBeforeUnload: false }).catch(() => {});
    }
  }

  close(): Promise<void> { return this.browser.close(); }
}
