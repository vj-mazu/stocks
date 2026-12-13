const {
  normalizeQualityEntryIntent,
  shouldCreateNewQualityAttempt
} = require('../utils/qualityEntryIntent');

describe('qualityEntryIntent', () => {
  test('normalizes supported intents', () => {
    expect(normalizeQualityEntryIntent('next')).toBe('next');
    expect(normalizeQualityEntryIntent('edit')).toBe('edit');
    expect(normalizeQualityEntryIntent('other')).toBe('auto');
  });

  test('edit intent never creates a new attempt', () => {
    expect(shouldCreateNewQualityAttempt({
      intent: 'edit',
      heuristicDecision: true,
      isResampleQualityPending: true
    })).toBe(false);
  });

  test('next intent creates a new attempt for pending resample flow', () => {
    expect(shouldCreateNewQualityAttempt({
      intent: 'next',
      heuristicDecision: false,
      isResampleQualityPending: true
    })).toBe(true);
  });

  test('auto intent falls back to heuristic decision', () => {
    expect(shouldCreateNewQualityAttempt({
      intent: 'auto',
      heuristicDecision: true,
      isResampleQualityPending: false
    })).toBe(true);
    expect(shouldCreateNewQualityAttempt({
      intent: 'auto',
      heuristicDecision: false,
      isResampleQualityPending: true
    })).toBe(false);
  });
});

const { applyPartialQualityEdit } = require('../utils/qualityEntryIntent');

describe('applyPartialQualityEdit (Ledger edit)', () => {
  const saved = {
    moisture: '14.00', moistureRaw: '14', cutting1: '1.00', cutting1Raw: '1', cutting2: '4.00', cutting2Raw: '4',
    bend1: '1.00', bend1Raw: '1', bend2: '4.00', bend2Raw: '4', mix: '4', mixRaw: '4', wbR: '0.00', wbRRaw: null,
    reportedBy: 'CEO One'
  };

  test('keeps every box that was not changed, as typed', () => {
    const body = applyPartialQualityEdit({ moisture: '19' }, saved);
    expect(body).toMatchObject({ moisture: '19', cutting1: '1', cutting2: '4', bend1: '1', bend2: '4', bend: '1', mix: '4', reportedBy: 'CEO One' });
  });

  test('a stored zero that nobody typed stays empty', () => {
    expect(applyPartialQualityEdit({}, saved).wbR).toBe('');
  });

  test('a box the user changed is not overwritten', () => {
    expect(applyPartialQualityEdit({ bend2: '8' }, saved).bend2).toBe('8');
  });
});
