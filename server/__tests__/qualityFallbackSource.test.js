/**
 * Tests the REAL rule used by POST/PUT /sample-entries/:id/quality-parameters
 * to decide which stored values may fill fields left empty on a partial save.
 *
 * Bug that this guards against: the first 100g save of a resample (2nd sample)
 * used to fall back to sample 1, so sample 2 showed sample 1's cutting/bend/mix.
 */
const { selectQualityFallbackSource } = require('../utils/qualityEntryIntent');

const sample1 = { cutting1: 18, bend1: 2.5, mix: '1.2', kandu: '1', oil: '1', sk: '1', moisture: 13.5 };
const sample2 = { attemptNo: 2, moisture: 11, grainsCount: 111, cutting1: null };

describe('selectQualityFallbackSource', () => {
  test('normal (non-resample) save may reuse the current record', () => {
    expect(selectQualityFallbackSource({ isResampleAction: false, existingQuality: sample1 })).toBe(sample1);
  });

  test('starting the 2nd sample NEVER inherits sample 1', () => {
    const src = selectQualityFallbackSource({
      isResampleAction: true,
      intent: 'next',
      candidateSecondAttempt: null,
      existingSecondAttempt: null,
      existingQuality: sample1
    });
    expect(src).toEqual({});
    expect(src.cutting1).toBeUndefined();
    expect(src.mix).toBeUndefined();
  });

  test('intent "auto" while starting the 2nd sample also gets nothing from sample 1', () => {
    expect(selectQualityFallbackSource({
      isResampleAction: true, intent: 'auto', existingQuality: sample1
    })).toEqual({});
  });

  test('continuing the 2nd sample builds on the 2nd sample', () => {
    expect(selectQualityFallbackSource({
      isResampleAction: true, intent: 'auto', candidateSecondAttempt: sample2, existingQuality: sample1
    })).toBe(sample2);
  });

  test('explicit edit before a 2nd sample exists edits sample 1', () => {
    expect(selectQualityFallbackSource({
      isResampleAction: true, intent: 'edit', existingQuality: sample1
    })).toBe(sample1);
  });
});

describe('dropLonePairHalves (a stuck first digit must not turn a 100g save into a detailed one)', () => {
  const { dropLonePairHalves } = require('../utils/qualityEntryIntent');

  test('drops a lone cutting digit and a lone bend digit', () => {
    const body = dropLonePairHalves({ moisture: '10', cutting1: '1', cutting2: '', bend1: '2', bend2: '  ' }, 'LOCATION_SAMPLE');
    expect(body.cutting1).toBe('');
    expect(body.bend1).toBe('');
  });
  test('keeps real pairs', () => {
    const body = dropLonePairHalves({ cutting1: '1', cutting2: '4', bend1: '1', bend2: '5' }, 'LOCATION_SAMPLE');
    expect([body.cutting1, body.cutting2, body.bend1, body.bend2]).toEqual(['1', '4', '1', '5']);
  });
  test('rice samples keep their single value', () => {
    expect(dropLonePairHalves({ cutting1: '55' }, 'RICE_SAMPLE').cutting1).toBe('55');
  });
});
