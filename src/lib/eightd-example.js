// Fictional example used by the "Load example" button. Names and numbers are made up.
export const EXAMPLE_8D = {
  meta: { reportNo: '8D-2026-014', title: 'Burr on bore edge of bracket', customer: 'Example customer (fictional)', complaintRef: 'CC-0412',
    partNo: 'BRK-220', partName: 'Mounting bracket', dateOpened: '2026-03-02', champion: 'Plant quality head', status: 'Closed' },
  d0: { emergency: 'Customer stock of 1,200 pcs quarantined on 2026-03-02. Replacement lot sent after 100% visual check.', need: 'Repeat customer complaint; safety-related fitment on assembly line.' },
  team: [
    { name: 'R. Kulkarni', role: 'Champion', dept: 'Quality', contact: 'ext 210' },
    { name: 'S. Deshmukh', role: 'Team leader', dept: 'Quality', contact: 'ext 214' },
    { name: 'A. Shaikh', role: 'Member', dept: 'Machining', contact: 'ext 305' },
    { name: 'P. Jadhav', role: 'Member', dept: 'Tool room', contact: 'ext 330' },
  ],
  d2: { what: 'Sharp burr on the inside edge of the 12 mm bore', where: 'Customer incoming inspection, assembly line 2', when: 'Lot dated 2026-02-26, reported 2026-03-01',
    who: 'Customer incoming inspector', why: 'Burr cuts the rubber bush during assembly', how: 'Visual and finger check at assembly', howMany: '38 of 1,200 pcs in lot (3.2%)',
    statement: 'Bracket BRK-220 from lot 26-02-26 has a burr on the 12 mm bore edge; 38 of 1,200 pcs found at customer incoming inspection. Drawing requires the edge free of burrs (0.2 x 45° chamfer).' },
  containment: [
    { action: '100% visual and go/no-go check of stock in plant and in transit', owner: 'S. Deshmukh', due: '2026-03-03', result: '4,600 checked, 41 rejected', status: 'Done' },
    { action: 'Deburring step added after drilling, every part', owner: 'A. Shaikh', due: '2026-03-03', result: 'In place from shift B', status: 'Done' },
  ],
  d3: { verification: 'Next three lots shipped with zero burr rejections at customer.' },
  d4: { occurrence: 'Chamfer tool worn beyond limit: no tool-life count on the VMC, tool changed only on breakage.',
    escape: 'Final inspection checked bore diameter only; edge condition was not on the inspection plan.',
    whys: ['Burr on bore edge', 'Chamfer not cut to size', 'Chamfer tool worn', 'Tool not changed on time', 'No tool-life limit set for this tool'],
    verification: 'Worn tool reproduced the burr on 10 of 10 trial parts; new tool produced 0 of 30.' },
  actions: [
    { action: 'Set tool-life counter at 800 parts for chamfer tool', cause: 'Occurrence', owner: 'P. Jadhav', due: '2026-03-10', done: '2026-03-09', verification: '3 tool changes logged, no burrs in 2,400 pcs' },
    { action: 'Add edge-condition check (1 in 50) to final inspection plan', cause: 'Escape', owner: 'S. Deshmukh', due: '2026-03-10', done: '2026-03-08', verification: 'Inspection records show check done on all lots' },
  ],
  d5: { verification: 'Trial run of 300 pcs with counter active: 0 burrs.' },
  d6: { validation: 'Six weeks of production (9,800 pcs) with no burr rejections in-house or at customer.', containmentRemoved: '2026-04-20' },
  d7: { actions: 'Tool-life limits added for all chamfer and deburr tools on the three VMCs.', docs: ['PFMEA', 'Control plan', 'Work instruction', 'Similar parts and processes'] },
  d8: { recognition: 'Team thanked at the monthly quality review.', closedDate: '2026-04-22', approvedBy: 'R. Kulkarni' },
};
