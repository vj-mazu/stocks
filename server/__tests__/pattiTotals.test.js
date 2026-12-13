const { checkPattiTotals, expectedGrandTotal } = require('../utils/pattiTotals');

const patti = {
  totalAmount: 250000, hamaliAmount: 450.5, brokerageAmount: 300, lfAmount: 100,
  marketFeesAmount: 500, checkPostAmount: 50, egbAmount: 200,
  customAdditions: [{ name: 'x', amount: '25' }],
  cdAmount: 1000, lessDf: 30, lessWb: 120, lfAdvanceBrk: 10,
  customDeductions: [{ name: 'y', amount: 5 }]
};
// 250000 + 1625.5 - 1165 = 250460.5 -> 250461

describe('patti totals', () => {
  test('uses every addition and deduction', () => {
    expect(expectedGrandTotal(patti)).toBe(250461);
    expect(checkPattiTotals({ ...patti, grandTotal: 250461 })).toBeNull();
  });
  test('allows a 1 rupee rounding difference', () => {
    expect(checkPattiTotals({ ...patti, grandTotal: 250460 })).toBeNull();
  });
  test('rejects a wrong total', () => {
    expect(checkPattiTotals({ ...patti, grandTotal: 999999 })).toMatch(/does not add up/);
  });
  test('rejects a value that is not a number', () => {
    expect(checkPattiTotals({ ...patti, lessWb: 'abc', grandTotal: 250461 })).toMatch(/not a number/);
  });
});
