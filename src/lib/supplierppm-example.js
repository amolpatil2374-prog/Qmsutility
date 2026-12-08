// Illustrative receipts for the supplier PPM dashboard: 4 fictional suppliers, June to November 2026,
// 4 lots of 5,000 a month each. Fixed numbers so the page, the worked example and the tests agree.
const MONTHS = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
const SUPPLIERS = [
  // name, part, rejects per month, defect types (one per lot)
  ['Example Castings (fictional)', 'HSG-5520 Housing', [5, 4, 6, 5, 5, 4], ['Porosity', 'Porosity', 'Dimension', 'Surface damage']],
  ['Example Forgings (fictional)', 'SFT-4471 Shaft blank', [6, 8, 10, 18, 24, 30], ['Crack', 'Crack', 'Dimension', 'Scale pits']],
  ['Example Fasteners (fictional)', 'BLT-M10 Bolt', [6, 5, 7, 6, 5, 18], ['Thread damage', 'Thread damage', 'Wrong length', 'Plating']],
  ['Example Plastics (fictional)', 'CVR-210 Cover', [34, 30, 26, 10, 8, 7], ['Short shot', 'Flash', 'Short shot', 'Colour']],
];
export const EXAMPLE_TARGET = 500;

export function exampleReceipts() {
  const out = [['Supplier', 'Month', 'Received', 'Rejected', 'Defect', 'Part']];
  for (const [name, part, rejects, defects] of SUPPLIERS) {
    MONTHS.forEach((m, mi) => {
      const total = rejects[mi];
      // Spread the month's rejects over the 4 lots: lot 1 gets the most.
      const share = [Math.ceil(total * 0.4), Math.floor(total * 0.3), 0, 0];
      share[2] = Math.floor((total - share[0] - share[1]) / 2);
      share[3] = total - share[0] - share[1] - share[2];
      for (let lot = 0; lot < 4; lot++) out.push([name, m, 5000, share[lot], share[lot] ? defects[lot] : '', part]);
    });
  }
  return out.map((r) => r.join('\t')).join('\n');
}
