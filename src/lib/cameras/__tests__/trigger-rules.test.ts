import { describe, expect, it } from 'vitest';
import { iri, isMetaPredicate, lit, type Statement } from '$lib/rdf/types';
import {
  decide,
  noticesFor,
  parseHours,
  rulesFrom,
  RDFS_LABEL,
  RDF_TYPE,
  RULE_ACTION,
  RULE_CAMERA,
  RULE_CHANNEL,
  RULE_HOME,
  RULE_HOURS,
  RULE_LABEL,
  RULE_OBJECT,
  RULE_PRIORITY,
  RULE_ZONE,
  TRIGGER_RULE_TYPE,
  type CameraEvent,
  type TriggerRule
} from '$lib/cameras/trigger-rules';

/**
 * Synthetic only. Camera and zone names here (yard, coop, gate, driveway) are invented for the test;
 * nothing in this file names a real camera, a real address or a real person.
 */

type Triple = [predicate: string, object: string, status?: Statement['status']];

function ruleStatements(subject: string, triples: Triple[]): Statement[] {
  const statements: Statement[] = [
    {
      id: `${subject}-type`,
      s: iri(subject),
      p: iri('rdf:type'),
      o: iri(TRIGGER_RULE_TYPE),
      g: iri('urn:test:cameras'),
      sourceId: 'test',
      confidence: 1,
      status: 'confirmed',
      createdAt: 0,
      updatedAt: 0
    }
  ];
  triples.forEach(([predicate, object, status = 'confirmed'], i) => {
    statements.push({
      id: `${subject}-${i}-${status}`,
      s: iri(subject),
      p: iri(predicate),
      o: lit(object),
      g: iri('urn:test:cameras'),
      sourceId: 'test',
      confidence: 1,
      status,
      createdAt: 0,
      updatedAt: 0
    });
  });
  return statements;
}

function event(over: Partial<CameraEvent> = {}): CameraEvent {
  return {
    id: 'evt-1',
    object: 'person',
    label: null,
    cameras: ['gate'],
    zones: ['driveway'],
    at: '2026-12-10T23:30:00-06:00',
    householdHome: undefined,
    ...over
  };
}

const chickens = [
  [RDFS_LABEL, 'Chickens at the coop'],
  [RULE_OBJECT, 'chicken'],
  [RULE_CAMERA, 'coop'],
  [RULE_ACTION, 'silent']
] satisfies Triple[];

describe('rulesFrom', () => {
  it('reads a rule out of its statements and keeps its name for the reason', () => {
    const { rules, problems } = rulesFrom(ruleStatements('urn:kbase:concept/chicken-rule', chickens));
    expect(problems).toEqual([]);
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({
      iri: 'urn:kbase:concept/chicken-rule',
      name: 'Chickens at the coop',
      objects: ['chicken'],
      cameras: ['coop'],
      action: 'silent',
      conditionCount: 2
    });
  });

  it('ignores ordinary labelled entities: a camera with a name is not a rule and not a problem', () => {
    const camera: Statement[] = [
      { id: 'cam-label', s: iri('urn:kbase:concept/yard-cam'), p: iri(RDFS_LABEL), o: lit('Yard camera'), g: iri('urn:test:cameras'), sourceId: 'test', confidence: 1, status: 'confirmed', createdAt: 0, updatedAt: 0 },
      { id: 'cam-stream', s: iri('urn:kbase:concept/yard-cam'), p: iri('urn:kbase:predicate/live-stream'), o: lit('yard'), g: iri('urn:test:cameras'), sourceId: 'test', confidence: 1, status: 'confirmed', createdAt: 0, updatedAt: 0 }
    ];
    const { rules, problems } = rulesFrom([...camera, ...ruleStatements('urn:kbase:concept/chicken-rule', chickens)]);
    expect(problems).toEqual([]);
    expect(rules.map((r) => r.iri)).toEqual(['urn:kbase:concept/chicken-rule']);
  });

  it('reports a rule typed TriggerRule that has no action', () => {
    const typed: Statement[] = [
      { id: 't-type', s: iri('urn:kbase:concept/empty-rule'), p: iri(RDF_TYPE), o: iri(TRIGGER_RULE_TYPE), g: iri('urn:test:cameras'), sourceId: 'test', confidence: 1, status: 'confirmed', createdAt: 0, updatedAt: 0 },
      { id: 't-label', s: iri('urn:kbase:concept/empty-rule'), p: iri(RDFS_LABEL), o: lit('Half a rule'), g: iri('urn:test:cameras'), sourceId: 'test', confidence: 1, status: 'confirmed', createdAt: 0, updatedAt: 0 }
    ];
    expect(rulesFrom(typed).problems).toEqual(['urn:kbase:concept/empty-rule: no rule-action']);
  });

  it('reports an unreadable hours range and an unknown action, and ignores both rules', () => {
    const { rules, problems } = rulesFrom([
      ...ruleStatements('urn:kbase:concept/bad-hours', [
        [RDFS_LABEL, 'Quiet hours'],
        [RULE_HOURS, '25:00-26:00'],
        [RULE_ACTION, 'silent']
      ]),
      ...ruleStatements('urn:kbase:concept/bad-action', [
        [RDFS_LABEL, 'Explode'],
        [RULE_ACTION, 'explode']
      ])
    ]);
    expect(rules).toEqual([]);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('urn:kbase:concept/bad-hours');
    expect(problems[0]).toContain('25:00-26:00');
    expect(problems[1]).toContain('urn:kbase:concept/bad-action');
    expect(problems[1]).toContain('explode');
  });

  it('reports an unknown rule-home value and an unknown channel', () => {
    const { rules, problems } = rulesFrom([
      ...ruleStatements('urn:kbase:concept/bad-home', [
        [RULE_HOME, 'at-work'],
        [RULE_ACTION, 'notify']
      ]),
      ...ruleStatements('urn:kbase:concept/bad-channel', [
        [RULE_ACTION, 'notify'],
        [RULE_CHANNEL, 'pigeon']
      ])
    ]);
    expect(rules).toEqual([]);
    expect(problems.join('\n')).toContain('at-work');
    expect(problems.join('\n')).toContain('pigeon');
  });

  it('skips rejected, superseded and pending-removal values', () => {
    const statements = [
      ...ruleStatements('urn:kbase:concept/revoked', [
        [RDFS_LABEL, 'Old name'],
        [RULE_OBJECT, 'person'],
        [RULE_ACTION, 'notify'],
        [RULE_OBJECT, 'person', 'rejected']
      ]),
      ...ruleStatements('urn:kbase:concept/gone', [
        [RULE_OBJECT, 'car'],
        [RULE_ACTION, 'notify', 'pending-removal']
      ])
    ];
    const { rules, problems } = rulesFrom(statements);
    // 'revoked' still has one valid action, so it survives as a rule; 'gone' is left with none.
    expect(rules.map((r) => r.iri)).toEqual(['urn:kbase:concept/revoked']);
    expect(problems.join('\n')).toContain('urn:kbase:concept/gone');
  });

  it('parses a wrap-midnight range and refuses the rest', () => {
    expect(parseHours('22:00-06:00')).toEqual({ text: '22:00-06:00', start: 1320, end: 360 });
    expect(parseHours('8:00-9:30')).toEqual({ text: '8:00-9:30', start: 480, end: 570 });
    for (const bad of ['25:00-26:00', '23:60-23:90', 'morning', '22:00', '22:00-22:00', ''])
      expect(parseHours(bad)).toBeNull();
  });
});

describe('decide', () => {
  it('stays silent for chickens at the coop, and says which rule did it', () => {
    const { rules } = rulesFrom(ruleStatements('urn:kbase:concept/chicken-rule', chickens));
    const decision = decide(event({ id: 'evt-coop', object: 'chicken', cameras: ['coop'], zones: ['coop'] }), rules);
    expect(decision.action).toBe('silent');
    expect(decision.rule).toBe('urn:kbase:concept/chicken-rule');
    expect(decision.reason).toBe('silent: "Chickens at the coop" (object chicken, camera coop)');
  });

  it('notifies for an unknown person while the house is empty, and only for that rule', () => {
    const { rules } = rulesFrom(
      ruleStatements('urn:kbase:concept/stranger', [
        [RDFS_LABEL, 'Unknown person, house empty'],
        [RULE_OBJECT, 'person'],
        [RULE_LABEL, 'unknown'],
        [RULE_HOME, 'away'],
        [RULE_CHANNEL, 'n8n'],
        [RULE_ACTION, 'notify']
      ])
    );

    const empty = decide(event({ label: null, householdHome: false }), rules);
    expect(empty.action).toBe('notify');
    expect(empty.channels).toEqual(['n8n']);
    expect(empty.reason).toBe('notify: "Unknown person, house empty" (object person, label unknown, home away)');

    // The same event with someone home does not match the away rule, and no other rule exists.
    const atHome = decide(event({ label: null, householdHome: true }), rules);
    expect(atHome.action).toBe('ask');
    expect(atHome.reason).toBe('no rule places this event; ask the household');

    // Unknown presence is not "away": it matches neither home nor away.
    const unknownHome = decide(event({ label: null, householdHome: undefined }), rules);
    expect(unknownHome.action).toBe('ask');
  });

  it('defaults a notify rule with no channel to n8n', () => {
    const { rules } = rulesFrom(ruleStatements('urn:kbase:concept/no-channel', [[RULE_ACTION, 'notify']]));
    expect(decide(event(), rules).channels).toEqual(['n8n']);
  });

  it('honours a wrap-midnight hours range in the named zone', () => {
    const { rules } = rulesFrom(
      ruleStatements('urn:kbase:concept/quiet', [
        [RDFS_LABEL, 'Quiet hours'],
        [RULE_HOURS, '22:00-06:00'],
        [RULE_ACTION, 'keep-clip']
      ])
    );
    const night = decide(event({ at: '2026-12-10T23:30:00-06:00' }), rules, 'America/Chicago');
    expect(night.action).toBe('keep-clip');
    expect(night.reason).toContain('hours 22:00-06:00');

    const noon = decide(event({ at: '2026-12-10T12:00:00-06:00' }), rules, 'America/Chicago');
    expect(noon.action).toBe('ask');
  });

  it('reads the same instant in another zone when told to', () => {
    const { rules } = rulesFrom(
      ruleStatements('urn:kbase:concept/quiet', [
        [RULE_HOURS, '08:00-12:00'],
        [RULE_ACTION, 'keep-clip']
      ])
    );
    // 2026-12-11T01:00Z is 2026-12-10T19:00 in Chicago: outside the window.
    expect(decide(event({ at: '2026-12-11T01:00:00Z' }), rules, 'America/Chicago').action).toBe('ask');
    // ...and inside a window that only Tokyo would call morning.
    expect(decide(event({ at: '2026-12-10T23:30:00Z' }), rules, 'Asia/Tokyo').action).toBe('keep-clip');
  });

  it('ranks priority above specificity', () => {
    const { rules } = rulesFrom([
      ...ruleStatements('urn:kbase:concept/b-broad', [
        [RDFS_LABEL, 'Everything, loudly'],
        [RULE_ACTION, 'notify'],
        [RULE_PRIORITY, '10']
      ]),
      ...ruleStatements('urn:kbase:concept/a-narrow', [
        [RDFS_LABEL, 'Chickens'],
        [RULE_OBJECT, 'chicken'],
        [RULE_ACTION, 'silent']
      ])
    ]);
    const chicken = event({ object: 'chicken', cameras: ['coop'] });
    // The broad rule states fewer conditions, but its priority is higher, and priority ranks first.
    expect(decide(chicken, rules).rule).toBe('urn:kbase:concept/b-broad');
    expect(decide(chicken, rules).action).toBe('notify');
  });

  it('ranks specificity above action loudness', () => {
    const { rules } = rulesFrom([
      ...ruleStatements('urn:kbase:concept/b-broad', [[RULE_ACTION, 'notify']]),
      ...ruleStatements('urn:kbase:concept/a-narrow', [
        [RULE_OBJECT, 'chicken'],
        [RULE_ACTION, 'silent']
      ])
    ]);
    // Equal priority: the rule that says more about the event wins, even when it is the quieter one.
    expect(decide(event({ object: 'chicken', cameras: ['coop'] }), rules).action).toBe('silent');
    // The broad rule still fires for anything the narrow one does not cover.
    expect(decide(event({ object: 'car', cameras: ['driveway'] }), rules).action).toBe('notify');
  });

  it('ranks loudness above the IRI on a full tie', () => {
    const { rules } = rulesFrom([
      ...ruleStatements('urn:kbase:concept/aaa-silent', [[RULE_ACTION, 'silent']]),
      ...ruleStatements('urn:kbase:concept/zzz-notify', [[RULE_ACTION, 'notify']])
    ]);
    // Identical priority and identical condition count; the louder action wins, not the earlier IRI.
    expect(decide(event(), rules).action).toBe('notify');
  });

  it('breaks a tie that loudness cannot break on the IRI that sorts first', () => {
    const { rules } = rulesFrom([
      ...ruleStatements('urn:kbase:concept/zzz', [[RULE_ACTION, 'silent']]),
      ...ruleStatements('urn:kbase:concept/aaa', [[RULE_ACTION, 'silent']])
    ]);
    expect(rules.map((r) => r.iri)).toEqual(['urn:kbase:concept/aaa', 'urn:kbase:concept/zzz']);
    expect(decide(event(), rules).rule).toBe('urn:kbase:concept/aaa');
  });

  it('asks the household when no rule places the event', () => {
    const { rules } = rulesFrom(ruleStatements('urn:kbase:concept/chicken-rule', chickens));
    const decision = decide(event({ object: 'car', cameras: ['driveway'] }), rules);
    expect(decision.action).toBe('ask');
    expect(decision.rule).toBeUndefined();
    expect(decision.channels).toEqual([]);
    expect(decision.reason).toBe('no rule places this event; ask the household');
  });
});

describe('noticesFor', () => {
  it('keeps one notice per event and drops every non-notify decision', () => {
    const { rules } = rulesFrom(
      ruleStatements('urn:kbase:concept/stranger', [
        [RULE_OBJECT, 'person'],
        [RULE_CHANNEL, 'n8n'],
        [RULE_ACTION, 'notify']
      ])
    );
    const decisions = [
      // One person the rule knows nothing about, seen on two cameras: ONE event, ONE notice.
      decide(event({ id: 'evt-person', cameras: ['gate'], zones: ['driveway'] }), rules),
      decide(event({ id: 'evt-person', cameras: ['yard'], zones: ['driveway'] }), rules),
      // A different event that no rule places is a question, not a notice.
      decide(event({ id: 'evt-dog', object: 'dog' }), rules)
    ];
    expect(noticesFor(decisions).map((d) => d.eventId)).toEqual(['evt-person']);
  });

  it('returns nothing when nothing was decided to notify', () => {
    expect(noticesFor([])).toEqual([]);
    const silent: TriggerRule = {
      iri: 'urn:kbase:concept/x',
      name: null,
      objects: [],
      cameras: [],
      zones: [],
      hours: [],
      home: [],
      labels: [],
      action: 'silent',
      channels: [],
      priority: 0,
      conditionCount: 0
    };
    expect(noticesFor([decide(event(), [silent])])).toEqual([]);
  });
});

describe('rule predicates on the canvas', () => {
  it('are attributes of the rule entity, never edges to value markers', () => {
    for (const p of [RULE_OBJECT, RULE_CAMERA, RULE_ZONE, RULE_HOURS, RULE_HOME, RULE_LABEL, RULE_ACTION, RULE_CHANNEL, RULE_PRIORITY]) expect(isMetaPredicate(p)).toBe(true);
  });
});
