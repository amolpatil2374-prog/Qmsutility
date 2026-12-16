// QMS Tools template store: the product catalogue. Read by the store pages in the browser and by the
// Worker (worker/store.js), which takes the amount and currency from here only, never from the request.
//
// Prices: US dollar prices set by Amol (2026-12-16). Rupee prices: Amol, 2026-12-16, "use usd and convert
// those to rupee": US$ x INR_PER_USD, rounded to the nearest price ending in 99, GST at 18% included like the
// Pro passes (src/lib/pro.js GST_RATE). Change prices only with his OK.
//
// The paid files are NOT in this public repository. Each product is one ZIP in the private R2 bucket
// `qmstools-files` (Worker binding STORE_FILES), under the key `store/<file>`.

export const STORE_VERSION = '1.0';

// Mid-2026 market rate (about ₹96.5 per US$, July 2026); a test checks every rupee price against it.
// Rupee prices ₹899 / ₹699 / ₹699 / ₹1,799 approved by Amol on 2026-12-17.
export const INR_PER_USD = 96;

const toolkit = (id, f) => ({ id, file: `qms-tools-${id}-v${STORE_VERSION}.zip`, ...f });

export const PRODUCTS = [
  toolkit('iso-9001-internal-audit-toolkit', {
    name: 'ISO 9001 Internal Audit Toolkit',
    short: 'Internal audit toolkit',
    usd: 9, inr: 899,
    blurb: 'Plan a risk-based audit programme, audit every clause with a ready checklist, log findings and report them, in Excel and Word.',
    contents: [
      ['Audit programme planner (Excel)', 'Processes against months, a risk score that sets how often each process is audited, planned vs done and overdue flags.'],
      ['Clause 4 to 10 audit checklist (Excel)', 'Audit questions written in plain words for each clause of ISO 9001:2015, the evidence to ask for, a result per line and an automatic summary.'],
      ['Findings log (Excel)', 'Major, minor and opportunity for improvement, owner, due date, days open, overdue flags and a summary by clause and by process.'],
      ['Auditor competence matrix (Excel)', 'Training, audits done and independence per auditor, with who may audit which process.'],
      ['Audit plan, opening and closing meeting agenda, audit report (Word)', 'Editable templates with guidance text you replace with your own.'],
      ['How-to guide (PDF)', 'How to use each file, grading findings, and a worked example.'],
    ],
  }),
  toolkit('ncr-capa-toolkit', {
    name: 'NCR and CAPA Toolkit',
    short: 'NCR and CAPA toolkit',
    usd: 7, inr: 699,
    blurb: 'Record nonconformities, decide disposition, find the root cause and prove the corrective action worked, with a register that counts itself.',
    contents: [
      ['NCR and CAPA register (Excel)', 'One line per nonconformity: source, category, quantity, cost, disposition, CAPA link, days open, overdue flags and a Pareto summary by category.'],
      ['Nonconformance report form (Word)', 'Description, containment, disposition with approval, root cause, corrective action and closure.'],
      ['Root cause worksheet (Excel)', '5 Whys, is / is-not and a 6M cause list, with a column to record how each cause was verified.'],
      ['Corrective action plan and effectiveness check (Word)', 'Actions tied to root causes, owners, dates, and the evidence that the problem has not come back.'],
      ['Disposition and authority guide (PDF)', 'Use as is, rework, repair, regrade, scrap and return to supplier: when each applies and who may approve it.'],
    ],
  }),
  toolkit('supplier-quality-toolkit', {
    name: 'Supplier Quality Toolkit',
    short: 'Supplier quality toolkit',
    usd: 7, inr: 699,
    blurb: 'Approve suppliers on evidence, score them every month on quality and delivery, and chase problems with a SCAR, in Excel and Word.',
    contents: [
      ['Supplier evaluation questionnaire (Excel)', 'Weighted questions on quality system, process control, delivery and commercial terms, scored automatically to approve, approve with conditions or reject.'],
      ['Approved supplier list (Excel)', 'Status, scope, certificates with expiry dates, next re-evaluation date and flags for anything overdue.'],
      ['Monthly supplier scorecard (Excel)', 'Rejection PPM, on-time delivery and response to complaints, a weighted score and an A / B / C rating per supplier.'],
      ['Incoming inspection log (Excel)', 'Lots received, inspected, accepted and rejected, with PPM per supplier and month.'],
      ['Supplier corrective action request, SCAR (Word)', 'Problem, containment, root cause and corrective action for the supplier to complete.'],
      ['Supplier audit checklist (Excel)', 'Questions for an on-site or remote supplier audit, with scoring.'],
    ],
  }),
  // US$9 / ₹899 approved by Amol on 2026-12-17. Not part of the starter bundle.
  toolkit('iso-9001-2026-transition-toolkit', {
    name: 'ISO 9001:2015 to 2026 Transition Toolkit',
    short: 'ISO 9001:2026 transition toolkit',
    usd: 9, inr: 899,
    blurb: 'Check every clause of your QMS against the 2026 edition, close the gaps and plan your transition audit before the 2015 certificates expire.',
    contents: [
      ['Gap analysis (Excel)', 'Every clause from 4 to 10, the reported 2026 changes marked by how many published summaries confirm them, your current state, gaps, actions, owners, and readiness per clause.'],
      ['Transition plan (Excel)', 'Milestones from gap analysis to transition audit, with owners, dates, days left and late flags, against the reported 2029 deadline.'],
      ['Transition guide (PDF)', 'Key dates, what changed, how to use the files, a worked example and the sources. Our own summaries: the standard itself is not included.'],
    ],
  }),
  toolkit('qms-starter-bundle', {
    name: 'Complete QMS Starter Bundle',
    short: 'QMS starter bundle',
    usd: 19, inr: 1799,
    bundle: ['iso-9001-internal-audit-toolkit', 'ncr-capa-toolkit', 'supplier-quality-toolkit'],
    blurb: 'All three toolkits, plus a quality objectives and KPI tracker and a management review pack. One download.',
    contents: [
      ['ISO 9001 Internal Audit Toolkit', 'Every file listed for that toolkit.'],
      ['NCR and CAPA Toolkit', 'Every file listed for that toolkit.'],
      ['Supplier Quality Toolkit', 'Every file listed for that toolkit.'],
      ['Quality objectives and KPI tracker (Excel)', 'Objectives with target, owner and monthly results, status against target and a year-to-date summary.'],
      ['Management review pack (Word and Excel)', 'Agenda covering the required inputs, a minutes template with actions and decisions, and an input data sheet.'],
    ],
  }),
];

export const productById = (id) => PRODUCTS.find((p) => p.id === id) || null;

/** Sum of the separate prices of a bundle's parts, in US dollars (for "save US$x"). */
export function bundleValue(p) {
  return (p.bundle || []).reduce((s, id) => s + (productById(id)?.usd || 0), 0);
}

/** Amount in the smallest unit for a product and currency, from this catalogue only. null if not on sale in that currency. */
export function storePrice(productId, currency) {
  const p = productById(productId);
  if (!p) return null;
  if (currency === 'USD' && Number.isInteger(p.usd) && p.usd > 0) return { amount: p.usd * 100, currency };
  if (currency === 'INR' && Number.isInteger(p.inr) && p.inr > 0) return { amount: p.inr * 100, currency };
  return null;
}

/** Currencies the store can take for every product right now. */
export const storeCurrencies = () => ['USD', 'INR'].filter((c) => PRODUCTS.every((p) => storePrice(p.id, c)));

/** Download links are valid for this long after they are issued (rules: expire within 24 hours). */
export const DOWNLOAD_HOURS = 24;
