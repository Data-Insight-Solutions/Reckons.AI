import { describe, expect, it } from 'vitest';
import { gpuVerdict, missingTelemetryVerdict } from '../session-gpu';

/** F58.9.17 — a Mac has no nvidia-smi by design; F318.3 — nor does a Windows PC without an NVIDIA driver. Linux without it still holds GPU jobs. */
describe('missing GPU telemetry by platform', () => {
  it('lets a job start on macOS, where nvidia-smi never exists', () => {
    expect(missingTelemetryVerdict('darwin')).toEqual({ ok: true });
  });
  it('lets a job start on Windows without an NVIDIA driver (AMD, Intel), one at a time behind the RAM guard', () => {
    expect(missingTelemetryVerdict('win32')).toEqual({ ok: true });
  });
  it('still fails closed on Linux and everywhere else', () => {
    for (const p of ['linux', 'freebsd'] as const) {
      const v = missingTelemetryVerdict(p);
      expect(v.ok).toBe(false);
      expect(v).toEqual(gpuVerdict(null, null));
    }
  });
});
