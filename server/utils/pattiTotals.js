/**
 * Server-side check of a patti (money settlement) total.
 *
 * Same formula as client/src/pages/CompletedLots.tsx:
 *   grandTotal = round(totalAmount + additions - deductions)
 * The client already sends 0 for any line that is switched off.
 *
 * NOT checked here: the individual lines (hamali, brokerage ...) against bags
 * and weight, because those are calculated from the trips in the browser.
 */

const ADDITIONS = ['hamaliAmount', 'brokerageAmount', 'lfAmount', 'marketFeesAmount', 'checkPostAmount', 'egbAmount'];
const DEDUCTIONS = ['cdAmount', 'lessDf', 'lessWb', 'lfAdvanceBrk'];
const TOLERANCE = 1; // rupee, for rounding

const num = (v) => Number(v) || 0;
const sumList = (list) => (Array.isArray(list) ? list.reduce((s, item) => s + num(item && item.amount), 0) : 0);

function expectedGrandTotal(p) {
  const additions = ADDITIONS.reduce((s, k) => s + num(p[k]), 0) + sumList(p.customAdditions);
  const deductions = DEDUCTIONS.reduce((s, k) => s + num(p[k]), 0) + sumList(p.customDeductions);
  return Math.round(num(p.totalAmount) + additions - deductions);
}

/** Returns an error message, or null when the totals add up. */
function checkPattiTotals(p) {
  const values = [...ADDITIONS, ...DEDUCTIONS, 'totalAmount', 'grandTotal'].map((k) => p[k]);
  if (values.some((v) => v !== undefined && v !== null && v !== '' && !Number.isFinite(Number(v)))) {
    return 'Patti has an amount that is not a number.';
  }
  const expected = expectedGrandTotal(p);
  if (Math.abs(expected - num(p.grandTotal)) > TOLERANCE) {
    return `Patti total does not add up: the lines give Rs ${expected}, but Rs ${num(p.grandTotal)} was sent. Refresh the page and try again.`;
  }
  return null;
}

module.exports = { checkPattiTotals, expectedGrandTotal };
