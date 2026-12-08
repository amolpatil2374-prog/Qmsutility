// Single sampling plans by attributes from MIL-STD-105E (10 May 1989), "Sampling procedures and
// tables for inspection by attributes", US Department of Defense. MIL-STD-105E is a US Government
// work in the public domain (cancelled 1995). ANSI/ASQ Z1.4 and ISO 2859-1 were derived from it
// and keep the same basic tables for code letters, normal and tightened inspection. ISO 2859-1:1999
// changed the reduced inspection table, so reduced plans here are the MIL-STD-105E ones.
//
// Table I gives the sample size code letter. Tables II-A (normal), II-B (tightened) and II-C
// (reduced) are "master tables": each row is a code letter with one sample size, each column an
// AQL, and each cell either an accept/reject pair or an arrow telling you to use the first plan
// above or below in the same column. The master tables are diagonal: moving one row down has the
// same effect as moving one AQL column right, so a cell is a function of row + column. The
// functions below encode that structure; tests check every cell against independent copies.

export const LEVELS = ['S-1', 'S-2', 'S-3', 'S-4', 'I', 'II', 'III'];
export const AQLS = [0.010, 0.015, 0.025, 0.040, 0.065, 0.10, 0.15, 0.25, 0.40, 0.65, 1.0, 1.5, 2.5, 4.0, 6.5, 10, 15, 25, 40, 65, 100, 150, 250, 400, 650, 1000];
export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'P', 'Q', 'R', 'S'];

// Table I: lot size range -> code letter for S-1, S-2, S-3, S-4, I, II, III.
export const TABLE_I = [
  [2, 8, 'AAAAAAB'], [9, 15, 'AAAAABC'], [16, 25, 'AABBBCD'], [26, 50, 'ABBCCDE'],
  [51, 90, 'BBCCCEF'], [91, 150, 'BBCDDFG'], [151, 280, 'BCDEEGH'], [281, 500, 'BCDEFHJ'],
  [501, 1200, 'CCEFGJK'], [1201, 3200, 'CDEGHKL'], [3201, 10000, 'CDFGJLM'], [10001, 35000, 'CDFHKMN'],
  [35001, 150000, 'DEGJLNP'], [150001, 500000, 'DEGJMPQ'], [500001, Infinity, 'DEHKNQR'],
];

const SIZES = {
  normal: [2, 3, 5, 8, 13, 20, 32, 50, 80, 125, 200, 315, 500, 800, 1250, 2000],
  tightened: [2, 3, 5, 8, 13, 20, 32, 50, 80, 125, 200, 315, 500, 800, 1250, 2000, 3150],
  reduced: [2, 2, 2, 3, 5, 8, 13, 20, 32, 50, 80, 125, 200, 315, 500, 800],
};

// Accept/reject pairs along the diagonal, keyed by d = row index + AQL column index.
const LADDER = {
  normal: { 14: [0, 1], 17: [1, 2], 18: [2, 3], 19: [3, 4], 20: [5, 6], 21: [7, 8], 22: [10, 11], 23: [14, 15], 24: [21, 22], 25: [30, 31], 26: [44, 45] },
  tightened: { 15: [0, 1], 18: [1, 2], 19: [2, 3], 20: [3, 4], 21: [5, 6], 22: [8, 9], 23: [12, 13], 24: [18, 19], 25: [27, 28], 26: [41, 42] },
  reduced: { 14: [0, 1], 17: [0, 2], 18: [1, 3], 19: [1, 4], 20: [2, 5], 21: [3, 6], 22: [5, 8], 23: [7, 10], 24: [10, 13], 25: [14, 17], 26: [21, 24] },
};

export const sampleSize = (inspection, row) => SIZES[inspection][row];
export const rowCount = (inspection) => SIZES[inspection].length;

// One master-table cell: [ac, re], 'up' or 'down'.
export function cell(inspection, row, col) {
  // Reduced inspection: code letters A, B and C all have n = 2. Row A is the normal row A, and
  // row B switches from its own pairs to row A's pairs above AQL 65.
  if (inspection === 'reduced' && row === 0) return cell('normal', 0, col);
  if (inspection === 'reduced' && row === 1 && col >= 18) return col === 18 ? [2, 4] : col === 19 ? [3, 5] : LADDER.normal[col];
  const d = row + col, last = rowCount(inspection) - 1;
  const zero = inspection === 'tightened' ? 15 : 14; // diagonal holding 0/1
  // Plans with more than 21 (normal) defects run only to code letter E; larger letters point up.
  const maxD = row <= 4 ? 26 : 24;
  if (d < zero) return 'down';
  if (inspection === 'tightened') {
    // Tightened: 0/1, then two down arrows, then 1/2. Row A has no 0/1 plan; the last rows
    // (R, S) point up where there is nothing below.
    if (d === 15) return row === 0 ? 'down' : LADDER.tightened[15];
    if (d === 16) return row >= last - 1 ? 'up' : 'down';
    if (d === 17) return row === last ? 'up' : 'down';
    if (row === last && d > 18) return 'up';
  } else {
    if (d === zero) return LADDER[inspection][d];
    if (d === zero + 1) return row === 0 && inspection !== 'reduced' ? 'down' : 'up';
    if (d === zero + 2) return row === last ? 'up' : 'down';
  }
  if (d > maxD) return 'up';
  return LADDER[inspection][d] || 'up';
}

export function codeLetter(lotSize, level) {
  const li = LEVELS.indexOf(level);
  if (li < 0) throw new Error(`Unknown inspection level ${level}`);
  if (!(lotSize >= 2)) throw new Error('Lot size must be 2 or more');
  const r = TABLE_I.find(([lo, hi]) => lotSize >= lo && lotSize <= hi);
  return r[2][li];
}

// Follows arrows in the AQL column until a plan is found.
export function resolve(inspection, letter, aql) {
  const col = AQLS.findIndex((a) => Math.abs(a - aql) < 1e-9);
  if (col < 0) throw new Error(`AQL ${aql} is not one of the standard values`);
  let row = LETTERS.indexOf(letter);
  if (row < 0 || row >= rowCount(inspection)) throw new Error(`Code letter ${letter} not in the ${inspection} table`);
  const startRow = row;
  let c = cell(inspection, row, col), arrow = null, guard = 0;
  while (!Array.isArray(c)) {
    arrow = arrow || c;
    row += c === 'down' ? 1 : -1;
    if (row < 0 || row >= rowCount(inspection) || ++guard > 20) throw new Error('Arrow leads outside the table');
    c = cell(inspection, row, col);
  }
  return { letter: LETTERS[startRow], planLetter: LETTERS[row], arrow, n: sampleSize(inspection, row), ac: c[0], re: c[1] };
}

// Full lookup from lot size, level, AQL and inspection severity.
export function lookupPlan({ lotSize, level = 'II', aql, inspection = 'normal' }) {
  const letter = codeLetter(lotSize, level);
  const p = resolve(inspection, letter, aql);
  return { ...p, lotSize, level, aql, inspection, hundredPercent: p.n >= lotSize, perHundredUnits: aql > 10 };
}
