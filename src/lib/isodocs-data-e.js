// ISO 9001 drafts, part E: forms and registers. Original layouts; they do not reproduce the ISO standard.
const row = (cells) => `| ${cells.join(' | ')} |`;
// A register: an intro section, then the layout table (example rows + blank rows); also exported to Excel.
function reg({ intro, heading, columns, rows, blank = 4, ...doc }) {
  const head = columns.map((c) => c.header);
  return { ...doc, kind: 'register',
    sections: [...intro, { h: heading, body: [row(head), ...rows.map(row), ...Array.from({ length: blank }, () => row(head.map(() => ' ')))] }],
    register: { columns, rows, heading, sheet: heading.slice(0, 31) } };
}
// A form: labelled fields in two-column tables, grouped in sections.
const fields = (labels) => ['| Field | Entry |', ...labels.map((l) => `| ${l} | |`)];

export const DOCS_E = [
reg({
  id: 'QF-01', slug: 'master-list-of-documents', group: 'Forms and registers', title: 'Master List of Documented Information',
  clauses: ['7.5'], summary: 'Register of every controlled document with revision, owner, approval date, review date, location and copy holders, plus external documents.',
  intro: [{ h: 'How to use this register', body: ['List every controlled document, internal and external. Update the line the same day a new revision is issued. Review dates come from QSP-04 (at least every [2 years]).'] }],
  heading: 'Documents',
  columns: [{ header: 'Doc no.', width: 12 }, { header: 'Title', width: 34 }, { header: 'Type', width: 14 }, { header: 'Rev', width: 6 }, { header: 'Effective date', width: 14 }, { header: 'Owner', width: 18 }, { header: 'Next review', width: 13 }, { header: 'Location / system', width: 20 }, { header: 'Controlled copies', width: 18 }],
  rows: [
    ['QM-01', 'Quality Manual', 'Manual', '00', '[date]', 'Quality Manager', '[date]', 'QMS folder', 'Reception copy 1'],
    ['QSP-04', 'Control of Documented Information', 'Procedure', '00', '[date]', 'Quality Manager', '[date]', 'QMS folder', '-'],
    ['EXT-003', '[Customer drawing 4471, rev C]', 'External', 'C', '[date]', 'Engineering', 'On customer notice', 'Drawing cabinet', 'Line 2 copy 4'],
  ],
}),
reg({
  id: 'QF-02', slug: 'risk-and-opportunity-register', group: 'Forms and registers', title: 'Risk and Opportunity Register',
  clauses: ['6.1', '4.1', '4.2'], summary: 'Risks scored by likelihood and impact before and after action, and opportunities rated by benefit and ease, each with owner, action and review date.',
  intro: [{ h: 'How to use this register', body: ['Score risks with the 5 x 5 guide in QSP-02: score = likelihood × impact; 15 or more is high, 8 to 14 medium, 7 or less low. Rate opportunities by benefit and ease instead. Re-score after actions to show the residual level.'] }],
  heading: 'Risks and opportunities',
  columns: [{ header: 'Ref', width: 7 }, { header: 'Process', width: 16 }, { header: 'Risk or opportunity', width: 32 }, { header: 'Source', width: 14 }, { header: 'L', width: 5 }, { header: 'I', width: 5 }, { header: 'Score', width: 7 }, { header: 'Action', width: 32 }, { header: 'Owner', width: 15 }, { header: 'Due', width: 11 }, { header: 'Residual score', width: 9 }, { header: 'Review date', width: 11 }],
  rows: [
    ['R-07', 'Coating', 'Only one person knows the coating line settings', 'Context review', '4', '4', '16', 'Write setup sheet; train second operator', 'Production Mgr', '[date]', '6', '[date]'],
    ['R-09', 'Delivery', 'Access road floods in monsoon, delaying dispatch', 'Context review', '3', '4', '12', 'Agree alternative route; build 3 days of stock for key customers in June', 'Logistics', '[date]', '6', '[date]'],
    ['O-04', 'Sales', 'Customer moving to local sourcing (benefit 5, ease 3)', 'Customer visit', '-', '-', '-', 'Prepare capability pack and quote for 6 parts', 'Sales Mgr', '[date]', '-', '[date]'],
  ],
}),
reg({
  id: 'QF-03', slug: 'interested-parties-register', group: 'Forms and registers', title: 'Interested Parties Register',
  clauses: ['4.2', '4.1'], summary: 'Interested parties, their needs and expectations, which become QMS requirements, and how each is monitored.',
  intro: [{ h: 'How to use this register', body: ['Review with the context review in QSP-01. Only needs that are relevant to the QMS need to be adopted as requirements; record the decision either way.'] }],
  heading: 'Interested parties',
  columns: [{ header: 'Interested party', width: 20 }, { header: 'Needs and expectations', width: 36 }, { header: 'Adopted as requirement?', width: 14 }, { header: 'How we meet it', width: 30 }, { header: 'How we monitor it', width: 24 }, { header: 'Owner', width: 16 }],
  rows: [
    ['Customers', 'Conforming product, on-time delivery, fast complaint response, carbon data on request', 'Yes', 'Order review, control plans, QSP-14', 'Scorecards, PPM, OTD', 'Quality Manager'],
    ['Employees', 'Safe workplace, training, fair treatment, able to raise concerns', 'Yes', 'Induction, training plan, open-door policy', 'Feedback, attrition', 'HR Manager'],
    ['Regulators', 'Product and legal compliance (for example RoHS, factory licence)', 'Yes', 'Compliance register', 'Yearly compliance check', 'Managing Director'],
    ['Suppliers', 'Clear orders, timely payment, forecasts', 'Partly', 'Purchase orders, payment terms', 'Supplier feedback', 'Purchase Manager'],
  ],
}),
reg({
  id: 'QF-04', slug: 'training-matrix', group: 'Forms and registers', title: 'Training Matrix and Competence Register',
  clauses: ['7.2', '7.3', '9.2'], summary: 'Skill levels per person and task (0 to 4), planned training, effectiveness checks and authorisations such as internal auditor.',
  intro: [{ h: 'How to use this register', body: ['One row per person. Skill levels: 0 not trained, 1 under training, 2 trained, 3 experienced, 4 can train others (QSP-05). Add a column for each critical task or authorisation. Highlight gaps against the minimum level for the role.'] }],
  heading: 'Training matrix',
  columns: [{ header: 'Name', width: 18 }, { header: 'Role', width: 16 }, { header: 'Joined', width: 11 }, { header: 'Induction done', width: 11 }, { header: '[Task 1: CNC setting]', width: 12 }, { header: '[Task 2: Final inspection]', width: 12 }, { header: '[Task 3: Gauge use]', width: 12 }, { header: 'Internal auditor', width: 11 }, { header: 'Training planned', width: 24 }, { header: 'Effectiveness checked', width: 16 }],
  rows: [
    ['[Name A]', 'Setter', '[date]', 'Yes', '4', '2', '3', 'No', '-', '-'],
    ['[Name B]', 'Inspector', '[date]', 'Yes', '1', '3', '3', 'Yes', 'CNC basics, [month]', 'Practical test [date]'],
  ],
}),
reg({
  id: 'QF-05', slug: 'approved-supplier-list', group: 'Forms and registers', title: 'Approved Supplier List and Evaluation',
  clauses: ['8.4', '9.1.3'], summary: 'Approved external providers with scope, approval basis, certification, quarterly quality and delivery scores and rating.',
  intro: [{ h: 'How to use this register', body: ['Only suppliers on this list may receive orders for products and services that affect quality (QSP-11). Rating: A 85 to 100, B 70 to 84, C below 70. Score example: quality 50 points (100% minus rejected lots), delivery 40 points (on-time %), responsiveness 10 points.'] }],
  heading: 'Approved suppliers',
  columns: [{ header: 'Supplier', width: 22 }, { header: 'Products / services approved', width: 26 }, { header: 'Approval basis', width: 18 }, { header: 'Certification and expiry', width: 18 }, { header: 'Approved on', width: 11 }, { header: 'Quality score', width: 9 }, { header: 'Delivery score', width: 9 }, { header: 'Response score', width: 9 }, { header: 'Total', width: 8 }, { header: 'Rating', width: 7 }, { header: 'Status / notes', width: 20 }],
  rows: [
    ['[Supplier A]', 'Steel bar EN8', 'ISO 9001 certificate + trial lot', 'ISO 9001, [date]', '[date]', '48', '36', '9', '93', 'A', 'Approved'],
    ['[Supplier B]', 'Zinc plating (outsourced process)', 'On-site process audit', 'None', '[date]', '41', '30', '6', '77', 'B', 'Improvement plan requested'],
  ],
}),
{
  id: 'QF-06', slug: 'nonconformance-report', kind: 'form', group: 'Forms and registers', title: 'Nonconformance Report (NCR)',
  clauses: ['8.7', '10.2'], summary: 'One-page NCR: description and evidence, containment, Material Review Board disposition with authorities, verification and closure.',
  sections: [
    { h: 'Identification', body: fields(['NCR no.', 'Date raised', 'Raised by', 'Source: incoming / in-process / final / customer / supplier / audit', 'Part no. and revision', 'Description', 'Batch / lot no.', 'Quantity checked', 'Quantity nonconforming', 'Supplier or customer (if any)']) },
    { h: 'Description of nonconformity', body: ['| Requirement (drawing, spec, clause) | What was found | Evidence (photo, measurement, record) |', '| | | |'] },
    { h: 'Containment', body: ['| Location | Quantity checked | Quantity found nonconforming | Action | By | Date |', '| Work in progress | | | | | |', '| Stores | | | | | |', '| In transit / at customer | | | | | |'] },
    { h: 'Disposition (Material Review Board)', body: [
      '| Decision | Quantity | Approved by | Date | Reference |',
      '| Rework to drawing | | | | Rework instruction no. |',
      '| Repair (customer approval needed) | | | | Customer approval ref. |',
      '| Use as is / concession | | | | Concession no. |',
      '| Return to supplier | | | | Supplier NCR / debit note |',
      '| Scrap | | | | Scrap note no. |',
    ] },
    { h: 'Verification and closure', body: fields(['Re-inspection result after rework or repair', 'Corrective action required? (yes / no, CAR no.)', 'Cost of nonconformity', 'Closed by (Quality)', 'Date closed']) },
  ],
},
{
  id: 'QF-07', slug: 'corrective-action-report', kind: 'form', group: 'Forms and registers', title: 'Corrective Action Report (CAR)',
  clauses: ['10.2', '10.3'], summary: 'Problem statement, containment, root cause (occurrence and escape), corrective actions, similar-case check, effectiveness verification and sign-off.',
  sections: [
    { h: 'Problem', body: fields(['CAR no.', 'Date opened', 'Source (complaint, NCR, audit finding, other) and reference', 'Customer / supplier / area', 'Team leader', 'Team members', 'Problem description: what, where, when, how many, how detected']) },
    { h: 'Immediate correction and containment', body: ['| Action | Owner | Date | Result |', '| | | | |', '| | | | |'] },
    { h: 'Root cause', body: [
      'Method used: [5 Why / fishbone / data analysis / test]. Attach the analysis.',
      '| Question | Root cause | How was it verified? |',
      '| Why did it occur? | | |',
      '| Why was it not detected? | | |',
    ] },
    { h: 'Corrective actions', body: ['| No. | Action that removes the cause | Owner | Due date | Done date | Documents updated (FMEA, control plan, WI) |', '| 1 | | | | | |', '| 2 | | | | | |', '| 3 | | | | | |'] },
    { h: 'Similar cases', body: fields(['Could the same problem exist or occur elsewhere? (other parts, lines, sites, suppliers)', 'Actions taken there']) },
    { h: 'Effectiveness and closure', body: fields(['Effectiveness check method and period', 'Result (data)', 'Risk register QF-02 updated? (yes / no)', 'Closed by (Quality)', 'Date closed']) },
  ],
},
reg({
  id: 'QF-08', slug: 'internal-audit-programme', group: 'Forms and registers', title: 'Internal Audit Programme',
  clauses: ['9.2'], summary: 'Yearly audit plan by process with months, auditors, clauses covered, risk-based frequency and status.',
  intro: [{ h: 'How to use this programme', body: ['Plan each process at least once a year; audit high-risk processes, or those with recent problems or changes, more often (QSP-15). Mark P (planned) and A (audited) in the month columns. Auditors must not audit their own work.'] }],
  heading: 'Audit programme [year]',
  columns: [{ header: 'Process / area', width: 24 }, { header: 'Clauses', width: 14 }, { header: 'Risk / priority', width: 10 }, { header: 'Auditor', width: 14 }, ...['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m) => ({ header: m, width: 5 })), { header: 'Report no. / status', width: 16 }],
  rows: [
    ['Sales and order review', '8.2', 'Medium', '[Auditor A]', '', '', 'P', '', '', '', '', '', 'P', '', '', '', ''],
    ['Production and release', '8.5, 8.6, 7.1.5', 'High', '[Auditor B]', 'P', '', '', 'P', '', '', 'P', '', '', 'P', '', '', ''],
    ['Leadership and management review', '5, 6, 9.3', 'Medium', '[External auditor]', '', '', '', '', '', 'P', '', '', '', '', '', '', ''],
  ],
}),
{
  id: 'QF-09', slug: 'internal-audit-report', kind: 'form', group: 'Forms and registers', title: 'Internal Audit Report',
  clauses: ['9.2'], summary: 'Audit details, scope and criteria, summary, graded findings with evidence and clause, corrective action due dates and sign-off.',
  sections: [
    { h: 'Audit details', body: fields(['Audit no.', 'Date(s)', 'Process / area audited', 'Auditee(s)', 'Lead auditor and team', 'Audit criteria (ISO 9001 clauses, procedures, customer requirements)', 'Documents and records sampled']) },
    { h: 'Summary', body: ['[Overall conclusion on whether the process meets requirements and is effective. Strengths observed.]', '| Major NC | Minor NC | Opportunities for improvement | Good practices |', '| | | | |'] },
    { h: 'Findings', body: ['| No. | Grade | Clause / requirement | Finding and objective evidence | Auditee response due | CAR no. | Verified closed (date, auditor) |', '| 1 | | | | | | |', '| 2 | | | | | | |', '| 3 | | | | | | |'] },
    { h: 'Sign-off', body: ['| Role | Name | Signature | Date |', '| Lead auditor | | | |', '| Auditee | | | |'] },
  ],
},
{
  id: 'QF-10', slug: 'management-review-minutes', kind: 'form', group: 'Forms and registers', title: 'Management Review Minutes',
  clauses: ['9.3', '5.1', '6.2'], summary: 'Minutes template following every required review input, with decisions on improvement, QMS changes and resources and an action list.',
  sections: [
    { h: 'Meeting details', body: fields(['Date', 'Chair', 'Attendees', 'Period reviewed']) },
    { h: 'Review of inputs', body: [
      '| No. | Input | Summary of data and discussion | Conclusion |',
      '| 1 | Actions from previous reviews | | |',
      '| 2 | Changes in internal and external issues, including climate change, and interested-party needs | | |',
      '| 3 | Customer satisfaction and feedback | | |',
      '| 4 | Quality objectives | | |',
      '| 5 | Process performance and product conformity | | |',
      '| 6 | Nonconformities and corrective actions | | |',
      '| 7 | Monitoring and measurement results | | |',
      '| 8 | Audit results (internal, customer, certification) | | |',
      '| 9 | External provider performance | | |',
      '| 10 | Adequacy of resources | | |',
      '| 11 | Effectiveness of actions on risks and opportunities | | |',
      '| 12 | Quality culture and ethical concerns raised | | |',
      '| 13 | Opportunities for improvement | | |',
    ] },
    { h: 'Decisions and actions', body: ['| No. | Decision or action (improvement, QMS change, resources) | Owner | Due date | Status |', '| 1 | | | | |', '| 2 | | | | |', '| 3 | | | | |'] },
    { h: 'Conclusion', body: ['The QMS is [suitable, adequate and effective / needs the changes listed above] and remains aligned with the strategic direction of {company}.', '| Approved by | Signature | Date |', '| [Managing Director] | | |'] },
  ],
},
reg({
  id: 'QF-11', slug: 'customer-complaint-register', group: 'Forms and registers', title: 'Customer Complaint Register',
  clauses: ['9.1.2', '10.2', '8.7'], summary: 'Log of complaints with dates, containment, root cause, CAR link, response time and closure, ready for monthly trend analysis.',
  intro: [{ h: 'How to use this register', body: ['Log every complaint on the day it arrives (QSP-14). Response-time targets: acknowledgement [24 hours], root cause and actions [10 working days]. Use the register for monthly Pareto and trend charts.'] }],
  heading: 'Complaints',
  columns: [{ header: 'Ref', width: 8 }, { header: 'Date received', width: 11 }, { header: 'Customer', width: 16 }, { header: 'Part / service', width: 16 }, { header: 'Complaint', width: 30 }, { header: 'Qty affected', width: 9 }, { header: 'Containment', width: 22 }, { header: 'Root cause', width: 24 }, { header: 'CAR / 8D no.', width: 10 }, { header: 'Reply sent', width: 11 }, { header: 'Closed', width: 11 }, { header: 'Cost', width: 9 }],
  rows: [
    ['CC-001', '[date]', '[Customer A]', '4471 shaft', 'Thread not gauging on 12 parts', '12', 'Sorted 800 at customer, 0 more found', 'Worn thread roll, no tool-life limit', 'CAR-014', '[date]', '[date]', '[amount]'],
  ],
}),
{
  id: 'QF-12', slug: 'change-request-form', kind: 'form', group: 'Forms and registers', title: 'Change Request Form',
  clauses: ['6.3', '8.5.6', '8.3.6'], summary: 'Request, impact review checklist, risk and customer approval check, decision, implementation actions and closure for any planned change.',
  sections: [
    { h: 'Request', body: fields(['Change request no.', 'Date', 'Requested by', 'Type: QMS / process / product / supplier / organisation / software', 'Description of the change', 'Reason and expected benefit', 'Proposed date']) },
    { h: 'Impact review', body: [
      '| Area | Affected? | Comment |',
      '| Product conformity and special characteristics | [Yes / No] | |',
      '| Customer notification or approval needed | [Yes / No] | |',
      '| Documents (drawings, FMEA, control plan, WI, forms) | [Yes / No] | |',
      '| Training and responsibilities | [Yes / No] | |',
      '| Equipment, tooling, gauges | [Yes / No] | |',
      '| Suppliers and purchased material | [Yes / No] | |',
      '| Stock and work in progress to segregate | [Yes / No] | |',
      '| Risk score (QSP-02) before and after | | |',
    ] },
    { h: 'Decision', body: ['| Decision | Approved by | Signature | Date |', '| [Approved / Rejected / More information] | | | |'] },
    { h: 'Implementation and verification', body: ['| No. | Action | Owner | Due | Done | Evidence |', '| 1 | | | | | |', '| 2 | | | | | |', '| 3 | | | | | |', ...fields(['Verification result (first-off, trial, capability)', 'Effectiveness review date', 'Closed by and date'])] },
  ],
},
{
  id: 'QF-13', slug: 'order-review-checklist', kind: 'form', group: 'Forms and registers', title: 'Order Review Checklist',
  clauses: ['8.2'], summary: 'Checklist to confirm every customer, legal and implied requirement and our capability before an order is accepted.',
  sections: [
    { h: 'Order details', body: fields(['Customer', 'Order / enquiry no. and date', 'Part no., revision and description', 'Quantity and delivery dates']) },
    { h: 'Review', body: [
      '| No. | Check | Yes / No / NA | Comment |',
      '| 1 | Drawing and specification revision match the quotation | | |',
      '| 2 | All requirements are clear, including unstated ones needed for use | | |',
      '| 3 | Legal and regulatory requirements identified (for example RoHS, REACH, BIS) | | |',
      '| 4 | Material and sub-supplier availability confirmed | | |',
      '| 5 | Process capability and capacity confirmed for the quantity and date | | |',
      '| 6 | Measuring equipment available for all characteristics | | |',
      '| 7 | Special characteristics, approvals (FAI, PPAP) and certificates identified | | |',
      '| 8 | Packaging, labelling and delivery terms understood | | |',
      '| 9 | Differences from the quotation resolved with the customer | | |',
      '| 10 | Verbal requirements confirmed in writing | | |',
      '| 11 | Risks recorded (QF-02) if new product, customer or process | | |',
    ] },
    { h: 'Decision', body: ['| Decision | Reviewed by | Date |', '| [Accept / Accept with conditions / Decline] | | |'] },
  ],
},
reg({
  id: 'QF-14', slug: 'records-retention-schedule', group: 'Forms and registers', title: 'Records Retention Schedule',
  clauses: ['7.5.3'], summary: 'Which records are kept, by whom, where, in what form, for how long and how they are disposed of.',
  intro: [{ h: 'How to use this schedule', body: ['Set retention to the longest of: customer requirements, legal requirements, product life plus [1 year], and certification needs (at least one full certification cycle). Confirm periods with your customers and legal adviser.'] }],
  heading: 'Retention schedule',
  columns: [{ header: 'Record', width: 30 }, { header: 'Form / source', width: 14 }, { header: 'Owner', width: 16 }, { header: 'Storage (paper / system, location)', width: 24 }, { header: 'Retention period', width: 16 }, { header: 'Disposal method', width: 16 }],
  rows: [
    ['Inspection and test records', 'Check sheets, ERP', 'Quality', 'ERP + archive room', '[Product life + 1 year]', 'Shred / delete'],
    ['Calibration certificates', 'QSP-07', 'Quality', 'QMS folder', '[2 calibration cycles]', 'Delete'],
    ['Training records', 'QF-04', 'HR', 'HR system', '[Employment + 3 years]', 'Delete'],
    ['Management review minutes', 'QF-10', 'Quality', 'QMS folder', '[6 years]', 'Delete'],
  ],
}),
];
