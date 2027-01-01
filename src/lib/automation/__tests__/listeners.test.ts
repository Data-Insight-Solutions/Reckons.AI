import { describe, expect, it } from 'vitest';
import { actionsFor, answerText, Limit, readAutomations, rhythm, SilenceWatch, webhookUrl, type Fact } from '../listeners';

const P = 'urn:kbase:predicate/', C = 'urn:kbase:concept/';
const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const thing = (id: string, type: string, label: string, rest: Record<string, string | string[]>): Fact[] => [
  { s: C + id, p: TYPE, o: `urn:kbase:type/${type}` }, { s: C + id, p: LABEL, o: label },
  ...Object.entries(rest).flatMap(([p, v]) => [v].flat().map((o) => ({ s: C + id, p: P + p, o }))),
];
const action = (over = {}) => thing('ask', 'Action', 'Ask', { 'runs-in': 'n8n', 'webhook-path': '/webhook/mesh', 'is-on': 'yes', ...over });
const listener = (over = {}) => thing('ears', 'Listener', 'Ears', { 'listens-to': 'mesh-radio', 'at-address': '/dev/ttyUSB2', hears: ['message', 'silent'], 'on-channel': 'Family', 'hands-to': `${C}ask`, 'is-on': 'yes', ...over });

describe('reading listeners and actions from statements', () => {
  it('reads what is defined', () => {
    const a = readAutomations([...action(), ...listener(), ...thing('mesh-radio-000000ab', 'Radio', 'Coop', { 'heard-every-minutes': '15' })]);
    expect(a.problems).toEqual([]);
    expect(a.listeners[0]).toMatchObject({ on: true, hears: ['message', 'silent'], channels: ['Family'], actions: [`${C}ask`] });
    expect(a.actions[0]).toMatchObject({ on: true, path: '/webhook/mesh', mayAnswer: false });
    expect(a.devices[0]).toMatchObject({ num: 0xab, everyMs: 900_000 });
  });
  it.each([[[]], ['true'], [['yes', 'no']], ['']])('is off unless it says one plain yes: %j', (v) => {
    const a = readAutomations([...action({ 'is-on': v }), ...listener({ 'is-on': v })]);
    expect([a.listeners[0].on, a.actions[0].on]).toEqual([false, false]);
  });
  it.each(['https://evil.example/webhook/x', '//evil.example/webhook/x', '/webhook/../rest/x', '/rest/workflows', '/webhook/x?to=y'])('refuses a webhook path like %s', (path) => {
    const a = readAutomations([...action({ 'webhook-path': path }), ...listener()]);
    expect(a.actions).toEqual([]);
    expect(a.listeners[0].actions).toEqual([]);
    expect(a.problems).toHaveLength(2);
  });
  it.each(['/dev/../etc/passwd', 'ttyUSB2', '/dev/tty USB', 'https://x'])('refuses an address like %s', (at) => {
    expect(readAutomations([...action(), ...listener({ 'at-address': at })]).listeners).toEqual([]);
  });
  it('leaves other kinds of listener alone', () => {
    expect(readAutomations(thing('gpu', 'Listener', 'GPU heat', {}))).toMatchObject({ listeners: [], problems: [] });
  });
  it('hands over only what is heard, and only when both are on', () => {
    const on = readAutomations([...action(), ...listener()]), off = readAutomations([...action({ 'is-on': 'no' }), ...listener()]);
    expect(actionsFor(on.listeners[0], 'message', on.actions)).toHaveLength(1);
    expect(actionsFor(on.listeners[0], 'place', on.actions)).toEqual([]);
    expect(actionsFor(off.listeners[0], 'message', off.actions)).toEqual([]);
  });
});

describe('where an event may go', () => {
  it('joins this computer’s server with the defined path', () => {
    expect(webhookUrl('https://n8n.example.com/', '/webhook/mesh')).toBe('https://n8n.example.com/webhook/mesh');
    expect(webhookUrl('http://192.168.1.5:5678', '/webhook/mesh')).toBe('http://192.168.1.5:5678/webhook/mesh');
  });
  it('wants https for anything beyond the home', () => {
    for (const base of ['http://n8n.example.com', 'http://10.evil.example', 'http://localhost.evil.example', 'file:///x']) expect(() => webhookUrl(base, '/webhook/mesh')).toThrow();
  });
});

describe('answers', () => {
  it('fits one radio message without cutting a character in half', () => {
    expect(answerText('é'.repeat(150), 200)).toBe('é'.repeat(100));
    expect(answerText('a\u0007\nb', 200)).toBe('a b');
    for (const none of [undefined, 5, '', ' \n ']) expect(answerText(none, 200)).toBeNull();
  });
  it('stops after the limit, and starts again later', () => {
    const l = new Limit(2, 1000);
    expect([l.take(0), l.take(1), l.take(2), l.take(1001)]).toEqual([true, true, false, true]);
  });
});

describe('a device that goes quiet', () => {
  const d = { iri: 'x', name: 'Coop', num: 1, everyMs: 1000 };
  it('is late, then silent', () => {
    expect([1000, 2000, 2001].map((now) => rhythm(d, 0, now))).toEqual(['heard', 'late', 'silent']);
  });
  it('is reported once, and once more when it is back', () => {
    const w = new SilenceWatch([d], 0);
    expect(w.check(2001)).toHaveLength(1);
    expect(w.check(9000)).toEqual([]);
    expect(w.heard(1, 9500)).toMatchObject({ kind: 'back', quietMs: 9500 });
    expect(w.heard(1, 9600)).toBeNull();
  });
  it('is not brought back by an old message', () => {
    const w = new SilenceWatch([d], 0);
    w.heard(1, 5000); w.check(8000);
    expect(w.heard(1, 4000)).toBeNull();
    expect(w.heard(1, 8100)).not.toBeNull();
  });
});
