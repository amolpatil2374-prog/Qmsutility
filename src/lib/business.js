// Seller and grievance details shown on /contact/, /privacy/, /terms/ and /refund-policy/ (build-time
// <!--BUSINESS--> block). Fill in ONLY with details Amol provides; never guess. Live (real-money)
// payments stay closed until every REQUIRED field is filled (worker/payments.js paymentsReady()).
// Required by: Consumer Protection (E-Commerce) Rules 2020, rules 4 and 6 (seller legal name,
// geographic address, customer care contact, grievance officer name and designation); IT (SPDI) Rules
// 2011, rule 5(9) (grievance officer); DPDP Act 2023 s.5 / DPDP Rules 2025 rule 3 (contact person).
export const BUSINESS = {
  tradeName: 'Flow360',
  legalName: 'Amol Arjun Patil', // proprietor; legal name as on GST registration (GSTR-3B Amol sent 2026-12-11)
  businessName: 'Dhruv Enterprises', // registered trade name (GST REG-06)
  entityType: 'sole proprietorship',
  // Amol, 2026-12-15: "remove my name, only keep trade names". showName decides where his name appears:
  //  'full'      legal name row + grievance officer (closest to E-Commerce Rules 2020 r.4(1)(a));
  //  'grievance' trade names in the business row; the name appears once, as grievance officer, which
  //              r.4(5) and the SPDI Rules r.5(9) ask for by name. Live payments keep working;
  //  'none'      trade names and a role title only. Not enough for selling, so live payments are refused.
  address: '845, Barad Pada, Kasa, Palghar, Maharashtra 401607', // principal place of business, GST REG-06
  email: 'connect@flow360.tech',
  phone: '',              // optional customer care number
  grievanceOfficer: { name: 'Swapnil Mahajan', designation: 'Sales and Marketing Head' }, // Amol, 2026-12-15
  showName: 'grievance',
  gstin: '27BGCPP5500K1ZD', // Maharashtra; registered trade name Dhruv Enterprises
  courtsCity: 'Mumbai',   // Amol, 2026-12-09; also written in src/pages/terms/index.html
};

export const REQUIRED = ['legalName', 'address', 'grievanceOfficer.name', 'grievanceOfficer.designation', 'courtsCity'];
const get = (o, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), o);
export const businessMissing = (b = BUSINESS) => [
  ...REQUIRED.filter((k) => !String(get(b, k) || '').trim()),
  ...(b.showName === 'none' ? ['showName'] : []),
];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** The seller-details block (HTML), built from BUSINESS. Shows only filled-in fields. */
export function businessBlock(b = BUSINESS) {
  const mode = b.showName || 'full';
  const named = mode === 'full';
  const kind = [b.entityType, b.businessName].filter(Boolean).join(', ');
  const go = b.grievanceOfficer || {};
  const grievance = mode !== 'none'
    ? go.name && `${go.name}${go.designation ? `, ${go.designation}` : ''}, ${b.email}`
    : b.email && `Grievance Officer, ${b.businessName || b.tradeName}, ${b.email}`;
  const rows = [
    ['Trading name', b.tradeName],
    named
      ? ['Legal name', b.legalName && `${b.legalName}${kind ? ` (${kind})` : ''}`]
      : ['Business', b.businessName && `${b.businessName}${b.entityType ? ` (${b.entityType})` : ''}`],
    ['Address', b.address], ['Email', b.email && `<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>`], ['Phone', b.phone], ['GSTIN', b.gstin],
    ['Grievance officer', grievance],
  ].filter(([, v]) => v);
  const dl = rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${k === 'Email' ? v : esc(v)}</td></tr>`).join('');
  const NAMES = { legalName: 'registered business name', address: 'business address', 'grievanceOfficer.name': 'grievance officer', 'grievanceOfficer.designation': 'grievance officer', courtsCity: null, showName: null };
  const todo = [...new Set(businessMissing(b).map((k) => NAMES[k]).filter(Boolean))];
  const list = todo.length > 1 ? `${todo.slice(0, -1).join(', ')} and ${todo.at(-1)}` : todo[0];
  const pending = todo.length ? `<p class="muted">The ${list} will be listed here before paid plans open.</p>` : '';
  return `<div class="table-scroll"><table class="data compact seller">${dl}</table></div>${pending}`;
}
