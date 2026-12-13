// Tests that need NO database. Used by CI and `npm run test:unit`.
module.exports = {
  testEnvironment: 'node',
  testMatch: [
    '**/__tests__/qualityFallbackSource.test.js',
    '**/__tests__/pattiTotals.test.js',
    '**/__tests__/storageAndErrors.test.js'
  ]
};
