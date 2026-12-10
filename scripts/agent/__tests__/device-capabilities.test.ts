import { describe, expect, it } from 'vitest';
import { Parser } from 'n3';
import { iriTerm, matchCapabilities, measurementsToValues, NO_RUN_REASON, readMeasuredSpace, routePipeline, termIri, type Measured } from '../device-capabilities';
import { buildMeasuredSpaceText } from '../device-space-build';
import { parseChipsetVendors, parseGpuMemory, parseMemAvailable, parseModelNames, parseVideoControllerVendors } from '../measure-device';
import { PIPELINES, PROFILES } from '../fixtures/multi-device-pipelines';

// SYNTHETIC records only: no value here describes a real machine.
const RAW = {
  measuredAt: '2030-01-02T03:04:05.000Z',
  ramTotalBytes: 32 * 1024 ** 3,
  ramAvailableBytes: 20 * 1024 ** 3,
  gpuMemoryMiB: [8192, 24576],
  diskFreeBytes: 500 * 1024 ** 3,
  models: ['Alpha-Model:7b', 'beta'],
  tools: { widget: true, gizmo: false },
};
const ID = '11111111-2222-4333-8444-555555555555';

describe('measurementsToValues', () => {
  it('turns raw probes into capability terms', () => {
    const m = measurementsToValues(RAW);
    expect(m.values['ram-gib']).toBe(32);
    expect(m.values['ram-available-gib']).toBe(20);
    expect(m.values['gpu-count']).toBe(2);
    expect(m.values['gpu-memory-gib']).toBe(24);
    expect(m.values['gpu-memory-total-gib']).toBe(32);
    expect(m.values['disk-free-gib']).toBe(500);
    expect(m.values['model:alpha-model:7b']).toBe(true);
    expect(m.values['tool:widget']).toBe(true);
    expect(m.values['tool:gizmo']).toBe(false);
  });
  it('leaves a probe that could not run unmeasured, not zero', () => {
    const m = measurementsToValues({ measuredAt: RAW.measuredAt, ramTotalBytes: 1024 ** 3 });
    expect(Object.keys(m.values)).toEqual(['ram-gib']);
  });
  it('a device with no GPU measures a count of zero', () => {
    const m = measurementsToValues({ measuredAt: RAW.measuredAt, gpuMemoryMiB: [] });
    expect(m.values['gpu-count']).toBe(0);
    expect(m.values['gpu-memory-gib']).toBe(0);
  });
});

describe('term IRIs', () => {
  it('round-trip, including a model tag with a colon', () => {
    for (const t of ['ram-gib', 'tool:widget', 'model:alpha-model:7b']) expect(iriTerm(termIri(t))).toBe(t);
  });
  it('rejects an IRI outside the capability namespace', () => expect(iriTerm('urn:other/x')).toBeUndefined());
});

describe('the device space text', () => {
  const m = measurementsToValues(RAW);
  const text = buildMeasuredSpaceText(m, ID, 0);
  it('parses and is marked device-only with the given stable id', () => {
    expect(() => new Parser().parse(text)).not.toThrow();
    expect(text).toContain(`"${ID}"`);
    expect(text).toContain('urn:reckons:meta/deviceOnly');
  });
  it('carries no host name or user name field', () => {
    expect(text).not.toMatch(/hostname|username/i);
  });
  it('reads back to the same values and date', () => {
    expect(readMeasuredSpace(text)).toEqual(m);
  });
  it('is deterministic apart from the generated line', () => {
    const strip = (t: string) => t.split('\n').filter((l) => !l.startsWith('# generated')).join('\n');
    expect(strip(buildMeasuredSpaceText(m, ID, 1))).toBe(strip(buildMeasuredSpaceText(m, ID, 99999)));
  });
  it('the reader rejects text that does not parse', () => {
    expect(() => readMeasuredSpace('this is not turtle')).toThrow();
  });
});

describe('matchCapabilities', () => {
  const m: Measured = measurementsToValues(RAW);
  it('can-run when every need is met', () => {
    expect(matchCapabilities([{ term: 'gpu-memory-gib', atLeast: 12 }, { term: 'tool:widget' }, { term: 'model:beta' }], m)).toEqual({ verdict: 'can-run' });
  });
  it('can-run with no needs', () => expect(matchCapabilities([], m).verdict).toBe('can-run'));
  it('says how far short a numeric need falls', () => {
    const r = matchCapabilities([{ term: 'ram-gib', atLeast: 64 }], m);
    expect(r).toEqual({ verdict: 'cannot-run', reasons: ['ram-gib: needs at least 64, measured 32'] });
  });
  it('separates measured absent from never measured', () => {
    const r = matchCapabilities([{ term: 'tool:gizmo' }, { term: 'tool:unknown' }], m);
    expect(r).toEqual({ verdict: 'cannot-run', reasons: ['tool:gizmo: measured absent', 'tool:unknown: not measured on this device'] });
  });
  it('claims nothing without a measurement at all', () => {
    expect(matchCapabilities([{ term: 'ram-gib', atLeast: 1 }], undefined).verdict).toBe('cannot-run');
  });
  it('a presence need on a zero count is not met', () => {
    const none = measurementsToValues({ measuredAt: RAW.measuredAt, gpuMemoryMiB: [] });
    expect(matchCapabilities([{ term: 'gpu-count' }], none).verdict).toBe('cannot-run');
  });
  it('reports every unmet need, not only the first', () => {
    const r = matchCapabilities([{ term: 'ram-gib', atLeast: 999 }, { term: 'tool:gizmo' }], m);
    expect(r.verdict === 'cannot-run' && r.reasons.length).toBe(2);
  });
});

describe('probe parsers', () => {
  it('reads MemAvailable', () => expect(parseMemAvailable('MemTotal: 10 kB\nMemAvailable:    2048 kB\n')).toBe(2048 * 1024));
  it('MemAvailable absent is undefined', () => expect(parseMemAvailable('MemTotal: 10 kB')).toBeUndefined());
  it('reads one number per GPU line and skips junk', () => expect(parseGpuMemory('8192\n24576\nN/A\n')).toEqual([8192, 24576]));
  it('reads model names, or undefined for a body that is not a model list', () => {
    expect(parseModelNames({ models: [{ name: 'a' }, { name: 'b:1' }, {}] })).toEqual(['a', 'b:1']);
    expect(parseModelNames({ error: 'x' })).toBeUndefined();
  });
  it('reads GPU makers from hand-written controller text, not from a real machine', () => {
    expect(parseChipsetVendors('Graphics/Displays:\n\n    Chipset Model: Apple M2\n    Total Number of Cores: 10\n    Chipset Model: AMD Radeon Pro 5500M\n')).toEqual(['apple', 'amd']);
    expect(parseChipsetVendors('Nothing here names a GPU.\n')).toEqual([]);
    expect(parseVideoControllerVendors('AMD Radeon RX 6600 XT\nNVIDIA GeForce RTX 3060\nAMD Radeon RX 6600 XT\n')).toEqual(['amd', 'nvidia']);
    expect(parseVideoControllerVendors('Basic Render Driver\n')).toEqual([]);
  });
});

describe('the open families (F303.7)', () => {
  it('measuring a member records the other members as measured absent', () => {
    const v = measurementsToValues({
      measuredAt: RAW.measuredAt, os: 'linux', arch: 'x86_64', gpuVendors: ['nvidia'], computeApis: ['cuda'], macosVersion: undefined,
    }).values;
    expect(v['os:linux']).toBe(true);
    expect(v['os:windows']).toBe(false);
    expect(v['os:macos']).toBe(false);
    expect(v['arch:x86_64']).toBe(true);
    expect(v['arch:arm64']).toBe(false);
    expect(v['gpu:nvidia']).toBe(true);
    expect(v['gpu:amd']).toBe(false);
    expect(v['gpu:apple']).toBe(false);
    expect(v['gpu:intel']).toBe(false);
    expect(v['api:cuda']).toBe(true);
    expect(v['api:rocm']).toBe(false);
    expect(v['api:metal']).toBe(false);
    expect(v['api:directml']).toBe(false);
  });
  it('an unmeasured family gets no terms at all, never false', () => {
    const v = measurementsToValues({ measuredAt: RAW.measuredAt, os: 'macos', arch: 'arm64', macosVersion: 26 }).values;
    expect(Object.keys(v).filter((t) => t.startsWith('gpu:'))).toEqual([]);
    expect(Object.keys(v).filter((t) => t.startsWith('api:'))).toEqual([]);
    expect(v['macos-version']).toBe(26);
  });
  it('macos-version appears only when a Mac measured it', () => {
    expect(measurementsToValues({ measuredAt: RAW.measuredAt, os: 'windows' }).values['macos-version']).toBeUndefined();
    expect(measurementsToValues({ measuredAt: RAW.measuredAt, os: 'macos', macosVersion: 10 }).values['macos-version']).toBe(10);
  });
});

describe('routePipeline over the synthetic multi-device example', () => {
  const routed = new Map(PIPELINES.flatMap((p) => routePipeline(p.steps, PROFILES).map((r) => [r.step.id, r] as const)));
  const verdict = (stepId: string, deviceId: string) => routed.get(stepId)!.verdicts.find((v) => v.device === deviceId)!.result;

  it('the splat step chooses the Linux desktop, the only CUDA machine', () => {
    expect(routed.get('triposplat')!.chosen).toBe('linux-nvidia');
  });
  it('the old iMac refuses the splat step with the matcher naming api:cuda', () => {
    const r = verdict('triposplat', 'old-imac');
    expect(r.verdict).toBe('cannot-run');
    expect(r.verdict === 'cannot-run' && r.reasons.join('; ')).toContain('api:cuda: measured absent');
  });
  it('the CAD step chooses the Windows PC, pinned by the CAD program, not the GPU', () => {
    expect(routed.get('cad-model-export')!.chosen).toBe('windows-amd');
    expect(routed.get('export-step')!.chosen).toBe('windows-amd');
  });
  it('Object Capture chooses the Apple Silicon Mac and refuses the old iMac on its macOS version', () => {
    expect(routed.get('object-capture')!.chosen).toBe('apple-silicon');
    const r = verdict('object-capture', 'old-imac');
    expect(r.verdict).toBe('cannot-run');
    expect(r.verdict === 'cannot-run' && r.reasons.join('; ')).toContain('macos-version: needs at least 12, measured 10');
  });
  it('the phone refuses every step with the one reason that applies to all of them', () => {
    const all = PIPELINES.flatMap((p) => routePipeline(p.steps, PROFILES));
    expect(all.length).toBe(PIPELINES.reduce((n, p) => n + p.steps.length, 0));
    for (const r of all) {
      const phone = r.verdicts.find((v) => v.device === 'phone')!;
      expect(phone.result).toEqual({ verdict: 'cannot-run', reasons: [NO_RUN_REASON] });
    }
  });
  it('a step with no needs beyond running a job goes to the first device that runs jobs', () => {
    expect(routed.get('view-result')!.chosen).toBe('linux-nvidia');
    expect(routed.get('correlate-decide')!.chosen).toBe('linux-nvidia');
    expect(routed.get('speech-narration')!.chosen).toBe('apple-silicon');
  });
});
