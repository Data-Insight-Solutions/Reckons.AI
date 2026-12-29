/**
 * WHAT A PLUGIN NEEDS FROM A DEVICE, AND WHETHER THIS ONE HAS IT (F334.5).
 *
 * MATT, 2026-12-29: "many things will become OS and hardware dependent like NVIDIA CUDA isn't
 * available in browser. Alternative services should be presented and warnings about device
 * compatibility clear and accurate after allowing device scan."
 *
 * ACCURATE MEANS SAYING WHEN IT CANNOT BE KNOWN. A browser rounds the memory, hides the memory of the
 * graphics card, and shows one card where a laptop may have two. So a scan can prove that something
 * is there, but often not that it is missing: those answers are 'unknown', with what to look at.
 * Pure: device/device-scan.ts does the looking.
 */
export type Os = 'linux' | 'mac' | 'windows' | 'mobile';
export type GpuMake = 'nvidia' | 'amd' | 'intel' | 'apple';

export type DeviceFacts = {
  /** When it was looked at, in ms. */
  at: number;
  os: Os;
  /** Rounded by the browser unless `exact`. */
  memoryGb?: number;
  gpuMake?: GpuMake;
  /** The person said which card it is, so there is no second one to wonder about. */
  gpuTold?: boolean;
  gpuName?: string;
  /** Never told by a browser: from the local server, or from the person. */
  gpuMemoryGb?: number;
  /** The local server looked, so these are the computer's own numbers and all of its NVIDIA cards. */
  exact: boolean;
  webgpu: boolean;
  /** Can talk to a USB radio. */
  usbSerial: boolean;
  /** Can keep files in a folder you choose. */
  folder: boolean;
  chromeAi: 'available' | 'downloadable' | 'downloading' | 'unavailable';
  /** Space this browser may use, in GB. */
  freeGb?: number;
  ollama: boolean;
  /** The page itself is served from this computer or the network it is on. */
  ownServer: boolean;
};

export type Requirement = { text: string } & (
  | { check: 'computer' }
  | { check: 'usb-serial' | 'folder' | 'own-server' | 'chrome-ai' | 'ollama' }
  | { check: 'space'; gb: number }
  /** Systems it was made for. `untried` ones may work, but nobody has run it there. */
  | { check: 'os'; works: Os[]; untried?: Os[] }
  | { check: 'cuda' }
  /** `uses`: the most it was seen to use. `tried`: the smallest card it was run on. */
  | { check: 'gpu-memory'; uses: number; tried: number }
);

/** 'missing' = the device can do it, once a program is there. */
export type Answer = 'yes' | 'no' | 'unknown' | 'missing';
export type Checked = { text: string; answer: Answer; why?: string };

const OS_NAME: Record<Os, string> = { linux: 'Linux', mac: 'a Mac', windows: 'Windows', mobile: 'a phone or tablet' };
const gb = (n: number) => `${Math.round(n)} GB`;

export function check(r: Requirement, d: DeviceFacts): Checked {
  const say = (answer: Answer, why?: string): Checked => ({ text: r.text, answer, why });
  switch (r.check) {
    case 'computer':
      return d.os === 'mobile' ? say('no', 'This is a phone or tablet.') : say('yes');
    case 'usb-serial':
      return d.usbSerial ? say('yes') : say('no', d.os === 'mobile' ? 'Phones and tablets cannot do this from a browser.' : 'This browser cannot use USB radios. Chrome and Edge can.');
    case 'folder':
      return d.folder ? say('yes') : say('no', d.os === 'mobile' ? 'This browser cannot keep a folder.' : 'This browser cannot keep a folder. Chrome and Edge on a computer can.');
    case 'own-server':
      return d.ownServer ? say('yes') : say('no', 'You are using the public website.');
    case 'ollama':
      return d.ollama ? say('yes', 'It answered.') : say('missing', 'It did not answer. It may not be installed, or not running, or it may be refusing this page.');
    case 'chrome-ai':
      return d.chromeAi === 'available' ? say('yes', 'It is ready.')
        : d.chromeAi === 'unavailable' ? say('no', 'This browser says it is not available. It may be another browser, or a computer that is too small for it.')
        : say('yes', 'Chrome still has to download the model.');
    case 'space':
      return d.freeGb === undefined ? say('unknown', 'The browser does not say how much space it may use.')
        : d.freeGb >= r.gb ? say('yes') : say('no', `This browser may use about ${d.freeGb.toFixed(1)} GB.`);
    case 'os':
      return r.works.includes(d.os) ? say('yes')
        : r.untried?.includes(d.os) ? say('unknown', `It was made to run on ${OS_NAME[d.os]}, but nobody has tried it there yet.`)
        : say('no', `This is ${OS_NAME[d.os]}.`);
    case 'cuda':
      if (d.os === 'mac') return say('no', 'CUDA does not run on a Mac.');
      if (d.os === 'mobile') return say('no', 'This is a phone or tablet.');
      if (d.gpuMake === 'nvidia') return say('yes', d.gpuName);
      if (d.exact) return say('no', 'No NVIDIA card was found, or its driver is not installed.');
      if (d.gpuTold) return say('no', 'You said your card is not from NVIDIA.');
      return say('unknown', d.gpuMake ? `The browser is drawing with ${d.gpuName ?? `a card made by ${d.gpuMake}`}. A second card would not show, so if you have an NVIDIA one, say so above.` : 'The browser does not say which card this is.');
    case 'gpu-memory': {
      if (d.os === 'mobile') return say('no', 'This is a phone or tablet.');
      const has = d.gpuMemoryGb;
      if (has === undefined) return say('unknown', 'A browser cannot see the memory of a graphics card. Fill it in above.');
      if (has >= r.tried) return say('yes', gb(has));
      // A card sold as 12 GB has a little less than that free, so its own size is never "enough" by itself.
      if (has > r.uses) return say('unknown', `You have ${gb(has)}. It used ${r.uses} GB where it was measured, and was never tried on less than ${gb(r.tried)}.`);
      return say('no', `You have ${gb(has)}. It used ${r.uses} GB where it was measured.`);
    }
  }
}

export type Verdict = { answer: Answer; lines: Checked[] };

/** The worst answer decides. Nothing needed is a plain yes. */
export function verdict(requires: readonly Requirement[] | undefined, d: DeviceFacts): Verdict {
  const lines = (requires ?? []).map((r) => check(r, d));
  const worst = (['no', 'missing', 'unknown'] as const).find((a) => lines.some((l) => l.answer === a));
  return { answer: worst ?? 'yes', lines };
}
export const VERDICT_LABELS: Record<Answer, string> = {
  yes: 'Works on this device', no: 'Does not work on this device', missing: 'Works once its program is here', unknown: 'May work: not everything could be checked',
};

/**
 * What else does the same job. Worked out from what each one produces, so a new plugin is offered
 * without anyone editing a list. Never one that this device rules out; what works comes first, and
 * what keeps your text here comes before what sends it away.
 */
export function alternatives<T extends { id: string; gives?: string[]; requires?: Requirement[]; locality?: string }>(item: T, all: readonly T[], d: DeviceFacts | null): T[] {
  if (!item.gives?.length) return [];
  const rank = { yes: 0, missing: 1, unknown: 2, no: 3 };
  return all
    .filter((o) => o.id !== item.id && o.gives?.some((g) => item.gives!.includes(g)))
    .map((o) => ({ o, a: d ? verdict(o.requires, d).answer : 'yes' as Answer }))
    .filter((x) => x.a !== 'no')
    .sort((x, y) => rank[x.a] - rank[y.a] || Number(x.o.locality === 'cloud') - Number(y.o.locality === 'cloud'))
    .map((x) => x.o);
}
