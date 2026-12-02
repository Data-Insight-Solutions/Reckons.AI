/**
 * Enclosure alert policy evaluation
 *
 * This module evaluates alert policies against sensor observations.
 * It handles threshold breaches, stale data, and missing data conditions.
 */

export type Observation = {
  sensor: string;
  at: string; // ISO time
  value: number;
};

export type AlertPolicy = {
  id: string;
  sensor: string;
  min?: number;
  max?: number;
  maxAgeMinutes?: number;
  sustainedMinutes?: number;
};

export type AlertResult = {
  policyId: string;
  state: 'ok' | 'breach' | 'stale' | 'no-data';
  reason: string;
  at?: string;
};

/**
 * Evaluates alert policies against sensor observations
 *
 * @param policies - Array of alert policies to evaluate
 * @param observations - Array of sensor observations
 * @param now - Current time as ISO string
 * @returns Array of evaluation results, one per policy
 */
export function evaluatePolicies(
  policies: AlertPolicy[],
  observations: Observation[],
  now: string
): AlertResult[] {
  const results: AlertResult[] = [];

  // Group observations by sensor
  const observationsBySensor: Record<string, Observation[]> = {};
  for (const obs of observations) {
    if (!observationsBySensor[obs.sensor]) {
      observationsBySensor[obs.sensor] = [];
    }
    observationsBySensor[obs.sensor].push(obs);
  }

  // Process each policy
  for (const policy of policies) {
    const sensorObservations = observationsBySensor[policy.sensor] || [];

    // No data case
    if (sensorObservations.length === 0) {
      results.push({
        policyId: policy.id,
        state: 'no-data',
        reason: `No observations for sensor ${policy.sensor}`
      });
      continue;
    }

    // Sort observations by time (newest first)
    const sortedObservations = [...sensorObservations].sort((a, b) => {
      return new Date(b.at).getTime() - new Date(a.at).getTime();
    });

    const latestObservation = sortedObservations[0];

    // Check if the latest observation is stale
    if (policy.maxAgeMinutes !== undefined) {
      const nowDate = new Date(now);
      const latestDate = new Date(latestObservation.at);
      const ageInMinutes = (nowDate.getTime() - latestDate.getTime()) / (1000 * 60);

      if (ageInMinutes > policy.maxAgeMinutes) {
        results.push({
          policyId: policy.id,
          state: 'stale',
          reason: `Latest observation for sensor ${policy.sensor} is ${Math.round(ageInMinutes)} minutes old (older than max age of ${policy.maxAgeMinutes} minutes)`
        });
        continue;
      }
    }

    // Check if value is outside the threshold range
    const value = latestObservation.value;
    let isBreach = false;
    let reason = '';

    if (policy.min !== undefined && policy.max !== undefined) {
      // Both min and max are defined
      isBreach = value < policy.min || value > policy.max;
      if (isBreach) {
        if (value < policy.min) {
          reason = `Sensor ${policy.sensor} value ${value} below minimum limit ${policy.min}`;
        } else {
          reason = `Sensor ${policy.sensor} value ${value} above maximum limit ${policy.max}`;
        }
      }
    } else if (policy.min !== undefined) {
      // Only min is defined
      isBreach = value < policy.min;
      if (isBreach) {
        reason = `Sensor ${policy.sensor} value ${value} below minimum limit ${policy.min}`;
      }
    } else if (policy.max !== undefined) {
      // Only max is defined
      isBreach = value > policy.max;
      if (isBreach) {
        reason = `Sensor ${policy.sensor} value ${value} above maximum limit ${policy.max}`;
      }
    } else {
      // No thresholds defined, no breach possible
      isBreach = false;
    }

    // Check sustained breach condition if specified
    if (isBreach && policy.sustainedMinutes !== undefined) {
      // Get all observations within the sustained window
      const nowDate = new Date(now);
      const sustainedWindowEnd = new Date(nowDate.getTime() - (policy.sustainedMinutes * 60 * 1000));

      const observationsInWindow = sensorObservations.filter(obs => {
        const obsDate = new Date(obs.at);
        return obsDate >= sustainedWindowEnd && obsDate <= nowDate;
      });

      // Check if ALL observations in the window are outside the threshold
      let allOutsideThreshold = true;
      for (const obs of observationsInWindow) {
        if (policy.min !== undefined && policy.max !== undefined) {
          if (obs.value >= policy.min && obs.value <= policy.max) {
            allOutsideThreshold = false;
            break;
          }
        } else if (policy.min !== undefined) {
          if (obs.value >= policy.min) {
            allOutsideThreshold = false;
            break;
          }
        } else if (policy.max !== undefined) {
          if (obs.value <= policy.max) {
            allOutsideThreshold = false;
            break;
          }
        }
      }

      // If not all observations are outside threshold, it's not a sustained breach
      if (!allOutsideThreshold) {
        isBreach = false;
        reason = `Sensor ${policy.sensor} had a breach but it was not sustained for ${policy.sustainedMinutes} minutes`;
      }
    }

    // Determine final state
    let state: 'ok' | 'breach' | 'stale' | 'no-data' = 'ok';
    if (isBreach) {
      state = 'breach';
    }

    results.push({
      policyId: policy.id,
      state,
      reason,
      at: latestObservation.at
    });
  }

  return results;
}