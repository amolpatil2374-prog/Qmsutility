// Rejection PPM, DPU, DPMO, yield and sigma level.
// DPMO and process sigma: iSixSigma, "Process Sigma Calculator Assumptions"
//   https://www.isixsigma.com/process-sigma-calculator/process-sigma-calculator-assumptions/
//   DPMO = defects / (units x opportunities) x 1,000,000
//   Sigma = NORMSINV(1 - defects / opportunities) + 1.5
// Sigma level to DPMO table (1.5 sigma shift): https://en.wikipedia.org/wiki/Six_Sigma

// Complementary error function, fractional error < 1.2e-7 (Numerical Recipes, erfcc).
export function erfc(x) {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
    t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 +
    t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}

// Upper-tail probability of the standard normal distribution, P(Z > z).
export const upperTail = (z) => 0.5 * erfc(z / Math.SQRT2);

// Inverse of the standard normal CDF (Acklam's algorithm, one Halley refinement step).
export function normInv(p) {
  if (!(p > 0 && p < 1)) return p === 0 ? -Infinity : p === 1 ? Infinity : NaN;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425, hi = 1 - lo;
  let x;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= hi) {
    const q = p - 0.5, r = q * q;
    x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const e = 0.5 * erfc(-x / Math.SQRT2) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}

// Sigma level for a defect rate (0 < dpo < 1). With the default 1.5 shift this matches the usual tables.
export function sigmaFromDpo(dpo, shift = 1.5) {
  if (!(dpo > 0 && dpo < 1)) return null;
  return -normInv(dpo) + shift;
}

export function dpmoFromSigma(sigma, shift = 1.5) {
  return upperTail(sigma - shift) * 1e6;
}

export function calculateSigma({ units, defectiveUnits, defects = null, opportunities = 1, shift = 1.5 }) {
  const errors = [];
  if (!Number.isFinite(units) || units <= 0) errors.push('Units inspected must be more than 0');
  if (!Number.isFinite(defectiveUnits) || defectiveUnits < 0) errors.push('Rejected units must be 0 or more');
  if (defects !== null && (!Number.isFinite(defects) || defects < 0)) errors.push('Total defects must be 0 or more');
  if (!Number.isFinite(opportunities) || opportunities < 1) errors.push('Opportunities per unit must be 1 or more');
  if (!Number.isFinite(shift) || shift < 0) errors.push('Sigma shift must be 0 or more');
  if (errors.length) return { ok: false, errors };
  if (defectiveUnits > units) errors.push('Rejected units cannot be more than units inspected');
  const d = defects === null ? defectiveUnits : defects;
  if (d < defectiveUnits) errors.push('Total defects cannot be fewer than rejected units: each rejected unit has at least one defect');
  const totalOpportunities = units * opportunities;
  if (d > totalOpportunities) errors.push('Total defects cannot be more than units x opportunities');
  if (errors.length) return { ok: false, errors };

  const dpo = d / totalOpportunities;
  const warnings = [];
  if (d === 0) warnings.push('No defects found, so the sigma level cannot be estimated. Inspect more units before claiming a sigma level.');
  else if (d < 5) warnings.push(`Only ${d} defect(s): the sigma level from so few defects is a rough estimate.`);
  if (opportunities > 1) warnings.push('DPMO and sigma depend on how you count opportunities. Use the same definition every time you compare.');
  return {
    ok: true,
    warnings,
    defects: d,
    totalOpportunities,
    ppm: (defectiveUnits / units) * 1e6,
    firstPassYield: 1 - defectiveUnits / units,
    dpu: d / units,
    dpo,
    dpmo: dpo * 1e6,
    sigma: sigmaFromDpo(dpo, shift),
  };
}
