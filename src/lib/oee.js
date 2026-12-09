// OEE = Availability x Performance x Quality.
// Formulas: https://evocon.com/kb/how-to-calculate-oee-formulas-examples
// Times are in minutes, ideal cycle time in seconds per piece.

export function calculateOee({ plannedMinutes, downtimeMinutes, idealCycleSeconds, totalCount, goodCount }) {
  const errors = [];
  const nums = { plannedMinutes, downtimeMinutes, idealCycleSeconds, totalCount, goodCount };
  for (const [k, v] of Object.entries(nums)) {
    if (!Number.isFinite(v) || v < 0) errors.push(`${k} must be a number of 0 or more`);
  }
  if (errors.length) return { ok: false, errors };
  if (plannedMinutes <= 0) errors.push('Planned production time must be more than 0');
  if (downtimeMinutes > plannedMinutes) errors.push('Downtime cannot exceed planned production time');
  if (goodCount > totalCount) errors.push('Good count cannot exceed total count');
  if (idealCycleSeconds <= 0) errors.push('Ideal cycle time must be more than 0');
  if (totalCount <= 0) errors.push('Total count must be more than 0');
  if (errors.length) return { ok: false, errors };

  const runMinutes = plannedMinutes - downtimeMinutes;
  if (runMinutes <= 0) return { ok: false, errors: ['Run time is 0, so performance cannot be calculated'] };

  const availability = runMinutes / plannedMinutes;
  const idealMinutesForTotal = (idealCycleSeconds * totalCount) / 60;
  const performance = idealMinutesForTotal / runMinutes;
  const quality = goodCount / totalCount;
  const oee = availability * performance * quality;

  const warnings = [];
  if (performance > 1) warnings.push('Performance is above 100%: the ideal cycle time is probably set too slow.');

  // Loss breakdown in minutes (fully productive time = good count x ideal cycle time).
  // When performance is above 100% the machine "gained" time, which is not a loss: the
  // performance loss is shown as 0 and the gain is reported separately with the warning above.
  const fullyProductiveMinutes = (idealCycleSeconds * goodCount) / 60;
  const speedLoss = runMinutes - idealMinutesForTotal;
  return {
    ok: true,
    warnings,
    runMinutes,
    availability,
    performance,
    quality,
    oee,
    losses: {
      availabilityMinutes: downtimeMinutes,
      performanceMinutes: Math.max(0, speedLoss),
      speedGainMinutes: Math.max(0, -speedLoss),
      qualityMinutes: idealMinutesForTotal - fullyProductiveMinutes,
      fullyProductiveMinutes,
    },
  };
}
