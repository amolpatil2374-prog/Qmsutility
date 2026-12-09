// Seller and grievance details shown on /contact/, /privacy/, /terms/ and /refund-policy/ (build-time
// <!--BUSINESS--> block). Fill in ONLY with details Amol provides; never guess. Live (real-money)
// payments stay closed until every REQUIRED field is filled (worker/payments.js paymentsReady()).
// Required by: Consumer Protection (E-Commerce) Rules 2020, rules 4 and 6 (seller legal name,
// geographic address, customer care contact, grievance officer name and designation); IT (SPDI) Rules
// 2011, rule 5(9) (grievance officer); DPDP Act 2023 s.5 / DPDP Rules 2025 rule 3 (contact person).
export const BUSINESS = {
  tradeName: 'Flow360',
  legalName: '',          // e.g. registered name of the proprietorship / LLP / company
  entityType: '',         // e.g. "sole proprietorship", "private limited company"
  address: '',            // geographic address of the business (not a P.O. box)
  email: 'connect@flow360.tech',
  phone: '',              // optional customer care number
  grievanceOfficer: { name: '', designation: '' },
  gstin: '',              // optional, if GST registered
  courtsCity: '',         // city whose courts have jurisdiction in the terms
};

export const REQUIRED = ['legalName', 'address', 'grievanceOfficer.name', 'grievanceOfficer.designation', 'courtsCity'];
const get = (o, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), o);
export const businessMissing = (b = BUSINESS) => REQUIRED.filter((k) => !String(get(b, k) || '').trim());

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** The seller-details block (HTML), built from BUSINESS. Shows only filled-in fields. */
export function businessBlock(b = BUSINESS) {
  const rows = [
    ['Trading name', b.tradeName], ['Legal name', b.legalName && `${b.legalName}${b.entityType ? ` (${b.entityType})` : ''}`],
    ['Address', b.address], ['Email', b.email && `<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>`], ['Phone', b.phone], ['GSTIN', b.gstin],
    ['Grievance officer', b.grievanceOfficer?.name && `${b.grievanceOfficer.name}${b.grievanceOfficer.designation ? `, ${b.grievanceOfficer.designation}` : ''}, ${b.email}`],
  ].filter(([, v]) => v);
  const dl = rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${k === 'Email' ? v : esc(v)}</td></tr>`).join('');
  const pending = businessMissing(b).length ? '<p class="muted">The registered business name, address and grievance officer will be listed here before paid plans open.</p>' : '';
  return `<div class="table-scroll"><table class="data compact seller">${dl}</table></div>${pending}`;
}
