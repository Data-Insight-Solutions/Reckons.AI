import { describe, expect, it } from 'vitest';
import { frigateMessageToObservation, foldObservations, type Observation } from '$lib/cameras/frigate-events';
import { decide, noticesFor, rulesFrom, RULE_ACTION, RULE_OBJECT, RDFS_LABEL } from '$lib/cameras/trigger-rules';
import { iri, lit, type Statement } from '$lib/rdf/types';

/**
 * Synthetic only. Camera names here (yard, coop, gate, driveway) are invented for the test; the
 * sub-label "Alex" is a made-up name; nothing in this file names a real camera, address or person.
 * Times are fixed epoch seconds so the fold tests do not depend on the clock.
 */

const T0 = 1_700_000_000; // epoch seconds, an arbitrary fixed instant

/** A minimal well-formed `frigate/events` message; override what a case needs. */
function message(over: {
  type?: 'new' | 'update' | 'end';
  id?: string;
  camera?: string;
  label?: string | null;
  sub_label?: null | string | [string, number];
  current_zones?: string[];
  entered_zones?: string[];
  start_time?: number | null;
  end_time?: number | null;
  false_positive?: boolean;
}): Record<string, unknown> {
  const after: Record<string, unknown> = {
    id: over.id ?? '1700000000.0-abc123',
    camera: over.camera ?? 'yard',
    label: over.label === undefined ? 'person' : over.label,
    sub_label: over.sub_label === undefined ? null : over.sub_label,
    current_zones: over.current_zones ?? [],
    entered_zones: over.entered_zones ?? [],
    start_time: over.start_time === undefined ? T0 : over.start_time,
    end_time: over.end_time === undefined ? null : over.end_time,
    false_positive: over.false_positive === undefined ? false : over.false_positive
  };
  if (over.label === null) delete after['label'];
  if (over.start_time === null) delete after['start_time'];
  if (over.end_time === null) delete after['end_time'];
  if (over.camera === '') delete after['camera'];
  return { type: over.type ?? 'new', before: {}, after };
}

function observation(over: Partial<Observation>): Observation {
  return {
    frigateId: '1700000000.0-abc123',
    type: 'new',
    camera: 'yard',
    object: 'dog',
    label: null,
    zones: [],
    start: T0 * 1000,
    end: null,
    ...over
  };
}

describe('frigateMessageToObservation', () => {
  it('maps a new person message, unioning current_zones and entered_zones', () => {
    const obs = frigateMessageToObservation(
      message({ type: 'new', camera: 'yard', label: 'person', current_zones: ['driveway'], entered_zones: ['gate'] })
    );
    expect(obs).toEqual({
      frigateId: '1700000000.0-abc123',
      type: 'new',
      camera: 'yard',
      object: 'person',
      label: null,
      zones: ['driveway', 'gate'],
      start: T0 * 1000,
      end: null
    });
  });

  it('reads sub_label as null, as "Alex", and as ["Alex", 0.93] — all give the same label', () => {
    const fromNull = frigateMessageToObservation(message({ sub_label: null }));
    const fromString = frigateMessageToObservation(message({ sub_label: 'Alex' }));
    const fromPair = frigateMessageToObservation(message({ sub_label: ['Alex', 0.93] }));
    expect(fromNull?.label).toBeNull();
    expect(fromString?.label).toBe('Alex');
    expect(fromPair?.label).toBe('Alex');
  });

  it('drops a false positive and every malformed payload, without throwing', () => {
    expect(frigateMessageToObservation(message({ false_positive: true }))).toBeNull();

    // Not a message at all.
    for (const junk of ['{"type":"new"}', null, undefined, 42, [], { type: 'start' }, { type: 'new' }]) {
      expect(frigateMessageToObservation(junk)).toBeNull();
    }
    // A missing camera, a non-numeric start_time, a missing label.
    expect(frigateMessageToObservation(message({ camera: '' }))).toBeNull();
    expect(frigateMessageToObservation(message({ start_time: null }))).toBeNull();
    expect(frigateMessageToObservation(message({ start_time: 'yesterday' as unknown as number }))).toBeNull();
    expect(frigateMessageToObservation(message({ label: null }))).toBeNull();
  });

  it('keeps an end message with its end_time in milliseconds', () => {
    const obs = frigateMessageToObservation(message({ type: 'end', end_time: T0 + 5 }));
    expect(obs?.type).toBe('end');
    expect(obs?.end).toBe((T0 + 5) * 1000);
  });
});

describe('foldObservations', () => {
  it('folds a dog seen on yard then gate 5 s later into ONE event with both cameras', () => {
    const events = foldObservations([
      observation({ frigateId: '1700000000.0-yard', camera: 'yard', start: T0 * 1000, end: (T0 + 4) * 1000 }),
      observation({ frigateId: '1700000000.0-gate', camera: 'gate', start: (T0 + 5) * 1000, end: (T0 + 9) * 1000 })
    ]);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      id: '1700000000.0-yard',
      object: 'dog',
      cameras: ['gate', 'yard'],
      at: new Date(T0 * 1000).toISOString()
    });
  });

  it('makes the same dog 2 minutes later on coop a SECOND event', () => {
    const events = foldObservations([
      observation({ frigateId: '1700000000.0-yard', camera: 'yard', start: T0 * 1000, end: (T0 + 4) * 1000 }),
      observation({ frigateId: '1700000000.1-coop', camera: 'coop', start: (T0 + 120) * 1000, end: (T0 + 130) * 1000 })
    ]);
    expect(events).toHaveLength(2);
    expect(events.map((e) => e.id)).toEqual(['1700000000.0-yard', '1700000000.1-coop']);
  });

  it('keeps a dog and a person at the same moment as two events', () => {
    const events = foldObservations([
      observation({ frigateId: '1700000000.0-dog', object: 'dog', camera: 'yard', start: T0 * 1000, end: (T0 + 4) * 1000 }),
      observation({ frigateId: '1700000000.0-person', object: 'person', camera: 'gate', start: (T0 + 1) * 1000, end: (T0 + 3) * 1000 })
    ]);
    expect(events).toHaveLength(2);
    expect(events.map((e) => e.object).sort()).toEqual(['dog', 'person']);
  });

  it('folds the new, update and end messages of one frigateId into one event ending at the end time', () => {
    const id = '1700000000.0-abc123';
    const events = foldObservations([
      observation({ frigateId: id, type: 'new', camera: 'yard', start: T0 * 1000, end: null }),
      observation({ frigateId: id, type: 'update', camera: 'yard', start: T0 * 1000, end: (T0 + 6) * 1000 }),
      observation({ frigateId: id, type: 'end', camera: 'yard', start: T0 * 1000, end: (T0 + 8) * 1000 })
    ]);
    expect(events).toHaveLength(1);
    // The span ends at the 'end' message's end_time, not at the open-ended null.
    expect(events[0].at).toBe(new Date(T0 * 1000).toISOString());
    expect(events[0].id).toBe(id);
  });

  it('sorts output by at and carries householdHome through', () => {
    const events = foldObservations(
      [
        observation({ frigateId: 'b', object: 'car', camera: 'gate', start: (T0 + 60) * 1000 }),
        observation({ frigateId: 'a', object: 'dog', camera: 'yard', start: T0 * 1000 })
      ],
      { householdHome: true }
    );
    expect(events.map((e) => e.at)).toEqual([
      new Date(T0 * 1000).toISOString(),
      new Date((T0 + 60) * 1000).toISOString()
    ]);
    expect(events.every((e) => e.householdHome === true)).toBe(true);
  });
});

describe('folded events decide()', () => {
  type Triple = [predicate: string, object: string];

  function ruleStatements(subject: string, triples: Triple[]): Statement[] {
    return triples.map(([predicate, object], i) => ({
      id: `${subject}-${i}`,
      s: iri(subject),
      p: iri(predicate),
      o: lit(object),
      g: iri('urn:test:cameras'),
      sourceId: 'test',
      confidence: 1,
      status: 'confirmed' as const,
      createdAt: 0,
      updatedAt: 0
    }));
  }

  it('stays silent for a dog in the yard, with the reason naming the rule', () => {
    const { rules, problems } = rulesFrom(
      ruleStatements('urn:kbase:concept/dogs-in-yard', [
        [RDFS_LABEL, 'Dogs in the yard, stay silent'],
        [RULE_OBJECT, 'dog'],
        [RULE_ACTION, 'silent']
      ])
    );
    expect(problems).toEqual([]);

    // A folded event straight out of foldObservations, no adapter in between.
    const folded = foldObservations([
      observation({ frigateId: '1700000000.0-yard', camera: 'yard', zones: ['yard'], start: T0 * 1000, end: (T0 + 4) * 1000 }),
      observation({ frigateId: '1700000000.0-yard', camera: 'yard', zones: ['yard'], start: T0 * 1000, end: (T0 + 4) * 1000 })
    ]);
    expect(folded).toHaveLength(1);

    const decision = decide(folded[0]!, rules);
    expect(decision.action).toBe('silent');
    expect(decision.rule).toBe('urn:kbase:concept/dogs-in-yard');
    expect(decision.reason).toContain('Dogs in the yard, stay silent');
    // One event, at most one notice — silence produces none.
    expect(noticesFor([decision])).toEqual([]);
  });
});
describe('foldObservations with classes interleaved', () => {
  it('a person between two sightings of the same dog does not split the dog into two events', () => {
    const events = foldObservations([
      observation({ frigateId: '1700000000.0-dog1', camera: 'yard', object: 'dog', start: T0 * 1000, end: T0 * 1000 + 2000 }),
      observation({ frigateId: '1700000000.0-per1', camera: 'gate', object: 'person', start: T0 * 1000 + 3000, end: T0 * 1000 + 4000 }),
      observation({ frigateId: '1700000000.0-dog2', camera: 'gate', object: 'dog', start: T0 * 1000 + 5000, end: T0 * 1000 + 7000 })
    ]);
    expect(events.map((e) => `${e.object}:${e.cameras.join('+')}`)).toEqual(['dog:gate+yard', 'person:gate']);
  });

  it('a span that bridges two earlier groups merges them into one event', () => {
    const events = foldObservations([
      observation({ frigateId: 'a', camera: 'yard', object: 'dog', start: 0, end: 1000 }),
      observation({ frigateId: 'b', camera: 'coop', object: 'dog', start: 50_000, end: 51_000 }),
      observation({ frigateId: 'c', camera: 'gate', object: 'dog', start: 25_000, end: 26_000 })
    ], { windowMs: 30_000 });
    expect(events).toHaveLength(1);
    expect(events[0]!.cameras).toEqual(['coop', 'gate', 'yard']);
    expect(events[0]!.id).toBe('a');
  });
});
