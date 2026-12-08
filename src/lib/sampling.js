// Single sampling plans by attributes: operating characteristic (OC), producer's and consumer's
// risk, AOQ and AOQL, and the smallest plan that meets both risks.
// Binomial model and the (52, 3) worked example: NIST/SEMATECH e-Handbook 6.2.3.2
//   https://itl.nist.gov/div898/handbook/pmc/section2/pmc232.htm
// Definitions of AQL, LTPD, producer's and consumer's risk: NIST/SEMATECH e-Handbook 6.2.2
//   https://itl.nist.gov/div898/handbook/pmc/section2/pmc22.htm

// P(X <= c) for X ~ Binomial(n, p), summed in log space so large n stays accurate.
export function binomCdf(c, n, p) {
  if (p <= 0) return 1;
  if (p >= 1) return c >= n ? 1 : 0;
  if (c >= n) return 1;
  if (c < 0) return 0;
  const lp = Math.log(p), lq = Math.log1p(-p);
  let logTerm = n * lq; // d = 0
  let sum = Math.exp(logTerm);
  for (let d = 1; d <= c; d++) {
    logTerm += Math.log(n - d + 1) - Math.log(d) + lp - lq;
    sum += Math.exp(logTerm);
  }
  return Math.min(1, sum);
}

export const probAccept = (n, c, p) => binomCdf(c, n, p);

// Average outgoing quality with rectifying inspection (rejected lots 100% inspected).
export function aoq(n, c, p, lotSize) {
  const pa = probAccept(n, c, p);
  return lotSize ? (pa * p * (lotSize - n)) / lotSize : pa * p;
}

export function aoql(n, c, lotSize) {
  let best = { p: 0, aoq: 0 };
  for (let i = 1; i <= 2000; i++) {
    const p = i / 4000; // 0.025% steps up to 50%
    const v = aoq(n, c, p, lotSize);
    if (v > best.aoq) best = { p, aoq: v };
  }
  return best;
}

export function checkPlan({ n, c, aql, ltpd = null, lotSize = null }) {
  const errors = [];
  if (!Number.isInteger(n) || n < 1) errors.push('Sample size must be a whole number of 1 or more');
  if (!Number.isInteger(c) || c < 0) errors.push('Acceptance number must be a whole number of 0 or more');
  if (Number.isInteger(n) && Number.isInteger(c) && c >= n) errors.push('Acceptance number must be smaller than the sample size');
  if (lotSize !== null && (!Number.isInteger(lotSize) || lotSize < n)) errors.push('Lot size must be a whole number at least as large as the sample size');
  if (!(aql > 0 && aql < 1)) errors.push('AQL must be between 0% and 100%');
  if (ltpd !== null && !(ltpd > 0 && ltpd < 1)) errors.push('LTPD must be between 0% and 100%');
  if (ltpd !== null && aql > 0 && ltpd <= aql) errors.push('LTPD must be higher than the AQL');
  if (errors.length) return { ok: false, errors };
  const paAql = probAccept(n, c, aql);
  const paLtpd = ltpd === null ? null : probAccept(n, c, ltpd);
  const warnings = [];
  if (lotSize !== null && n / lotSize > 0.1) warnings.push('The sample is more than 10% of the lot, so the binomial model slightly overstates the risks.');
  return { ok: true, warnings, n, c, paAql, producerRisk: 1 - paAql, paLtpd, consumerRisk: paLtpd, aoql: aoql(n, c, lotSize) };
}

// Smallest single sampling plan (n, c) with Pa(AQL) >= 1 - alpha and Pa(LTPD) <= beta.
export function designPlan({ aql, ltpd, alpha = 0.05, beta = 0.10, maxN = 5000 }) {
  const errors = [];
  if (!(aql > 0 && aql < 1)) errors.push('AQL must be between 0% and 100%');
  if (!(ltpd > 0 && ltpd < 1)) errors.push('LTPD must be between 0% and 100%');
  if (aql > 0 && ltpd > 0 && ltpd <= aql) errors.push('LTPD must be higher than the AQL');
  if (!(alpha > 0 && alpha < 0.5)) errors.push("Producer's risk must be between 0% and 50%");
  if (!(beta > 0 && beta < 0.5)) errors.push("Consumer's risk must be between 0% and 50%");
  if (errors.length) return { ok: false, errors };
  for (let c = 0; c <= 200; c++) {
    // Smallest n that protects the consumer: Pa(LTPD) <= beta. Pa falls as n grows.
    let n = c + 1;
    while (n <= maxN && probAccept(n, c, ltpd) > beta) n++;
    if (n > maxN) break;
    if (probAccept(n, c, aql) >= 1 - alpha) {
      return { ok: true, n, c, paAql: probAccept(n, c, aql), paLtpd: probAccept(n, c, ltpd) };
    }
  }
  return { ok: false, errors: [`No plan with a sample of ${maxN} or fewer meets both risks. Move the AQL and LTPD further apart or accept more risk.`] };
}

export function ocCurve(n, c, maxP, steps = 60) {
  const pts = [];
  for (let i = 0; i <= steps; i++) { const p = (maxP * i) / steps; pts.push([p, probAccept(n, c, p)]); }
  return pts;
}
