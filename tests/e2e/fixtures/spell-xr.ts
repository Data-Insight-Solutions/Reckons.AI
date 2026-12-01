import type { Page } from '@playwright/test';

/** Synthetic device poses exercise the real Three WebXR renderer/input path in Chromium.
 * This does not measure headset comfort, tracking accuracy or device frame rate. */
export async function installSpellXR(page: Page) {
  await page.addInitScript(() => {
    type Point = [number, number, number];
    const input = { handedness: 'right', targetRayMode: 'tracked-pointer', targetRaySpace: {}, profiles: [] };
    let controllerAim: Point = [0, 3, -5.3], gazeAim: Point = [0, 1.6, -10], rejected = false;
    function transform(target: Point, eye = 0) {
      const origin: Point = [0, 1.6, 0], z = origin.map((v, i) => v - target[i]);
      let length = Math.hypot(...z); z.forEach((_, i) => z[i] /= length);
      const x = [z[2], 0, -z[0]]; length = Math.hypot(...x); x.forEach((_, i) => x[i] /= length);
      const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
      return { matrix: new Float32Array([...x, 0, ...y, 0, ...z, 0, eye * x[0], 1.6 + eye * x[1], eye * x[2], 1]) };
    }
    const f = 1 / Math.tan(Math.PI / 6), near = 0.1, far = 90;
    const projectionMatrix = new Float32Array([f / (512 / 768), 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);
    class Session extends EventTarget {
      visibilityState = 'visible'; environmentBlendMode = 'opaque'; inputSources: typeof input[] = [];
      renderState: Record<string, unknown> = {}; ended = false;
      frame = { session: this, getViewerPose: () => ({ views: ['left', 'right'].map((eye, i) => ({ eye, projectionMatrix, transform: transform(gazeAim, i ? 0.032 : -0.032) })) }), getPose: () => ({ transform: transform(controllerAim) }) };
      requestReferenceSpace() { return Promise.resolve({}); }
      updateRenderState(next: object) { Object.assign(this.renderState, next); }
      requestAnimationFrame(callback: (time: number, frame: unknown) => void): number {
        return requestAnimationFrame(time => { if (!this.ended) callback(time, this.frame); });
      }
      cancelAnimationFrame(id: number) { cancelAnimationFrame(id); }
      async end() { if (!this.ended) { this.ended = true; this.dispatchEvent(new Event('end')); } }
      controllers(enabled: boolean) {
        const old = this.inputSources; this.inputSources = enabled ? [input] : [];
        this.dispatchEvent(Object.assign(new Event('inputsourceschange'), { added: enabled ? [input] : [], removed: enabled ? [] : old }));
      }
    }
    const xr = new EventTarget() as EventTarget & { isSessionSupported(): Promise<boolean>; requestSession(): Promise<Session> };
    let session: Session | undefined;
    xr.isSessionSupported = async () => true;
    xr.requestSession = async () => {
      if (rejected) throw new DOMException('Headset permission denied', 'SecurityError');
      session = new Session(); setTimeout(() => session?.controllers(true), 250); return session;
    };
    Object.defineProperty(navigator, 'xr', { value: xr, configurable: true });
    Object.defineProperty(window, 'XRWebGLBinding', { value: undefined, configurable: true });
    Object.defineProperty(window, 'XRWebGLLayer', { value: class {
      // Same stereo aspect and poses, with a modest framebuffer for software CI.
      framebuffer = null; framebufferWidth = 512; framebufferHeight = 384; ignoreDepthValues = true;
      getViewport(view: { eye: string }) { return { x: view.eye === 'left' ? 0 : 256, y: 0, width: 256, height: 384 }; }
    }, configurable: true });
    (WebGL2RenderingContext.prototype as unknown as { makeXRCompatible(): Promise<void> }).makeXRCompatible = async () => {};
    Object.assign(window, { __spellXR: {
      aim(target: Point) { controllerAim = target; },
      select() { session?.dispatchEvent(Object.assign(new Event('select'), { inputSource: input, frame: session.frame })); },
      gaze(target: Point) { session?.controllers(false); gazeAim = target; },
      deny(value: boolean) { rejected = value; },
      visibility(value: string) { if (session) session.visibilityState = value; },
      async end() { await session?.end(); },
    } });
  });
}
