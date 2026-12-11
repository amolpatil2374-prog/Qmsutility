// Shared settings for the Flow360 QMS blog (served at https://www.flow360.tech/blog/).
export const ORIGIN = 'https://www.flow360.tech';
export const BASE = '/blog/';
export const SITE_NAME = 'Flow360 Quality Blog';
export const AUTHOR = 'Flow360 Quality Team'; // Replace with Amol's name and real credentials once he gives them.

// Outbound destinations. Every outbound link carries UTM tags so analytics can show which articles send visitors.
export const TOOLS = 'https://qmstools.flow360.tech';
export const ZED = 'https://www.zedisoqms.com';
export const APP = 'https://app.zedisoqms.com';

export const PILLARS = {
  'iso-9001': { name: 'ISO 9001 in practice', blurb: 'Implementing and running an ISO 9001 quality management system in a small or growing company.' },
  'core-tools': { name: 'Automotive core tools', blurb: 'APQP, PPAP, FMEA, SPC and MSA for IATF 16949 suppliers.' },
  labs: { name: 'Calibration and testing labs', blurb: 'ISO/IEC 17025 and NABL accreditation for calibration and testing laboratories.' },
  'problem-solving': { name: 'Problem solving and CAPA', blurb: 'From defect to verified corrective action: 8D, root cause analysis and effectiveness checks.' },
  'digital-qms': { name: 'Digitising quality systems', blurb: 'Moving registers, records and approvals from paper and spreadsheets to software.' },
};

// Product descriptions are taken from www.zedisoqms.com (checked 2026-12-11). No customer counts or ratings.
export const PRODUCTS = {
  docflow: { name: 'DocFlow IMS', text: 'Document control, defects, CAPA and layered process audits for ISO 9001, ISO 14001 and ISO 45001.' },
  calqms: { name: 'CalQMS', text: 'For ISO/IEC 17025 calibration labs: corrections, scope and CMC checks, uncertainty and PDF certificates.' },
  testqms: { name: 'TestQMS', text: 'For ISO/IEC 17025 testing labs: from sample receipt through to a controlled test report.' },
};

// Articles that the current www.flow360.tech/blog/ already serves. The blog Worker must serve every one of
// these slugs before its route goes live, or old links would break.
export const LEGACY_SLUGS = [
  'why-paper-qms-fails', 'document-control-one-live-revision', 'what-is-a-digital-workflow', 'low-cost-digitization',
  'digitization-and-audits', 'digitizing-a-nabl-lab', 'defect-to-capa', 'what-to-digitize-first',
];

export function utm(url, campaign) {
  const u = new URL(url);
  u.searchParams.set('utm_source', 'flow360');
  u.searchParams.set('utm_medium', 'blog');
  u.searchParams.set('utm_campaign', campaign);
  return u.toString();
}
