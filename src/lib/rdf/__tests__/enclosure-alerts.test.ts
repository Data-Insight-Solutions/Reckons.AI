import { describe, it, expect } from 'vitest';
import { evaluatePolicies, type AlertPolicy, type Observation } from '../enclosure-alerts';

describe('evaluatePolicies', () => {
  // Synthetic brooder example with sensor names like brooder-temp and thresholds 30 and 36
  const brooderTempSensor = 'brooder-temp';

  it('should return ok when value is in range', () => {
    const policies: AlertPolicy[] = [
      {
        id: 'temp-policy-1',
        sensor: brooderTempSensor,
        min: 30,
        max: 36
      }
    ];

    const observations: Observation[] = [
      {
        sensor: brooderTempSensor,
        at: '2026-11-13T10:00:00Z',
        value: 33
      }
    ];

    const result = evaluatePolicies(policies, observations, '2026-11-13T10:05:00Z');
    expect(result).toHaveLength(1);
    expect(result[0].state).toBe('ok');
    expect(result[0].policyId).toBe('temp-policy-1');
  });

  it('should return breach when value is above max', () => {
    const policies: AlertPolicy[] = [
      {
        id: 'temp-policy-1',
        sensor: brooderTempSensor,
        min: 30,
        max: 36
      }
    ];

    const observations: Observation[] = [
      {
        sensor: brooderTempSensor,
        at: '2026-11-13T10:00:00Z',
        value: 40
      }
    ];

    const result = evaluatePolicies(policies, observations, '2026-11-13T10:05:00Z');
    expect(result).toHaveLength(1);
    expect(result[0].state).toBe('breach');
    expect(result[0].reason).toBe('Sensor brooder-temp value 40 above maximum limit 36');
  });

  it('should return ok when a short spike is below sustained threshold', () => {
    const policies: AlertPolicy[] = [
      {
        id: 'temp-policy-1',
        sensor: brooderTempSensor,
        min: 30,
        max: 36,
        sustainedMinutes: 5
      }
    ];

    // One observation above threshold (but within 5 minute window)
    const observations: Observation[] = [
      {
        sensor: brooderTempSensor,
        at: '2026-11-13T10:00:00Z',
        value: 40
      },
      {
        sensor: brooderTempSensor,
        at: '2026-11-13T10:02:00Z',
        value: 35
      }
    ];

    const result = evaluatePolicies(policies, observations, '2026-11-13T10:08:00Z');
    expect(result).toHaveLength(1);
    expect(result[0].state).toBe('ok');
    // The reason should be about the breach not being sustained
    expect(result[0].reason).toContain('not sustained for 5 minutes');
  });

  it('should return breach when value is sustained outside threshold', () => {
    const policies: AlertPolicy[] = [
      {
        id: 'temp-policy-1',
        sensor: brooderTempSensor,
        min: 30,
        max: 36,
        sustainedMinutes: 5
      }
    ];

    // Multiple observations above threshold within the sustained window
    const observations: Observation[] = [
      {
        sensor: brooderTempSensor,
        at: '2026-11-13T10:00:00Z',
        value: 40
      },
      {
        sensor: brooderTempSensor,
        at: '2026-11-13T10:02:00Z',
        value: 42
      },
      {
        sensor: brooderTempSensor,
        at: '2026-11-13T10:04:00Z',
        value: 38
      }
    ];

    const result = evaluatePolicies(policies, observations, '2026-11-13T10:08:00Z');
    expect(result).toHaveLength(1);
    expect(result[0].state).toBe('breach');
    // The reason should reflect the first breach that occurred
    expect(result[0].reason).toContain('above maximum limit 36');
  });

  it('should return stale when observation is older than maxAgeMinutes', () => {
    const policies: AlertPolicy[] = [
      {
        id: 'temp-policy-1',
        sensor: brooderTempSensor,
        min: 30,
        max: 36,
        maxAgeMinutes: 10
      }
    ];

    const observations: Observation[] = [
      {
        sensor: brooderTempSensor,
        at: '2026-11-13T09:45:00Z',
        value: 35
      }
    ];

    const result = evaluatePolicies(policies, observations, '2026-11-13T10:05:00Z');
    expect(result).toHaveLength(1);
    expect(result[0].state).toBe('stale');
    expect(result[0].reason).toContain('older than max age of 10 minutes');
  });

  it('should return no-data when no observations for sensor', () => {
    const policies: AlertPolicy[] = [
      {
        id: 'temp-policy-1',
        sensor: brooderTempSensor,
        min: 30,
        max: 36
      }
    ];

    const observations: Observation[] = [
      {
        sensor: 'other-sensor',
        at: '2026-11-13T10:00:00Z',
        value: 25
      }
    ];

    const result = evaluatePolicies(policies, observations, '2026-11-13T10:05:00Z');
    expect(result).toHaveLength(1);
    expect(result[0].state).toBe('no-data');
    expect(result[0].reason).toBe('No observations for sensor brooder-temp');
  });

  it('should handle multiple policies on one sensor', () => {
    const policies: AlertPolicy[] = [
      {
        id: 'temp-policy-1',
        sensor: brooderTempSensor,
        min: 30,
        max: 36
      },
      {
        id: 'temp-policy-2',
        sensor: brooderTempSensor,
        min: 32,
        max: 34
      }
    ];

    const observations: Observation[] = [
      {
        sensor: brooderTempSensor,
        at: '2026-11-13T10:00:00Z',
        value: 35
      }
    ];

    const result = evaluatePolicies(policies, observations, '2026-11-13T10:05:00Z');
    expect(result).toHaveLength(2);

    // First policy (30-36): value 35 is in range -> ok
    expect(result[0].policyId).toBe('temp-policy-1');
    expect(result[0].state).toBe('ok');

    // Second policy (32-34): value 35 is above max -> breach
    expect(result[1].policyId).toBe('temp-policy-2');
    expect(result[1].state).toBe('breach');
  });
});