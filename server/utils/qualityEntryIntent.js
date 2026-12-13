function normalizeQualityEntryIntent(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized === 'next' || normalized === 'edit') {
    return normalized;
  }
  return 'auto';
}

function shouldCreateNewQualityAttempt({ intent, heuristicDecision, isResampleQualityPending }) {
  const normalizedIntent = normalizeQualityEntryIntent(intent);
  if (normalizedIntent === 'edit') {
    return false;
  }
  if (normalizedIntent === 'next') {
    return Boolean(isResampleQualityPending || heuristicDecision);
  }
  return Boolean(heuristicDecision);
}

/**
 * Which stored values may fill fields the user left empty on a partial
 * (100g / cooking-prep) quality save.
 *
 * Business rule: the 2nd sample (resample) must NEVER inherit the 1st sample's
 * values. Before this rule was enforced, the first 100g save of a resample fell
 * back to sample 1, so sample 2 showed sample 1's cutting, bend, mix, kandu,
 * oil and SK.
 *
 * - not a resample save            -> current quality record (editing sample 1)
 * - resample, 2nd attempt exists   -> the 2nd attempt
 * - resample, intent 'edit', no 2nd attempt yet -> current record (editing sample 1)
 * - resample, starting 2nd attempt -> nothing (empty)
 */
function selectQualityFallbackSource({
  isResampleAction,
  intent,
  candidateSecondAttempt,
  existingSecondAttempt,
  existingQuality
}) {
  if (!isResampleAction) return existingQuality || {};
  const secondAttempt = candidateSecondAttempt || existingSecondAttempt;
  if (secondAttempt) return secondAttempt;
  if (normalizeQualityEntryIntent(intent) === 'edit') return existingQuality || {};
  return {};
}

/**
 * Paddy cutting and bend are PAIRS ("1x4"). The screen types the first digit and
 * adds the "x" by itself, so a lone first digit can get stuck in the box and is
 * sent with the 100g save. A lone half is not a measurement: drop it, so a 100g
 * sample stays a 100g sample. Rice samples keep a single value, so they are left alone.
 * Changes `body` in place.
 */
function dropLonePairHalves(body, entryType) {
  if (!body || entryType === 'RICE_SAMPLE') return body;
  const has = (v) => v !== undefined && v !== null && String(v).trim() !== '';
  for (const [first, second] of [['cutting1', 'cutting2'], ['bend1', 'bend2']]) {
    if (has(body[first]) && !has(body[second])) body[first] = '';
    if (!has(body[first]) && has(body[second])) body[second] = '';
  }
  if (!has(body.bend1)) body.bend = '';
  return body;
}

/**
 * A "partial edit" sends only the boxes the user changed (the Ledger screen).
 * Every other value is taken from the saved record, as it was typed, so an edit
 * of one box never rewrites or wipes the others. Changes `body` in place.
 */
const EDITABLE_QUALITY_FIELDS = [
  'moisture', 'dryMoisture', 'cutting1', 'cutting2', 'bend1', 'bend2', 'mixS', 'mixL',
  'mix', 'kandu', 'oil', 'sk', 'grainsCount', 'wbR', 'wbBk', 'wbT', 'paddyWb'
];

function applyPartialQualityEdit(body, existing) {
  if (!body || !existing) return body;
  const text = (v) => (v === null || v === undefined ? '' : String(v).trim());
  for (const field of EDITABLE_QUALITY_FIELDS) {
    if (body[field] !== undefined) continue;
    const raw = text(existing[`${field}Raw`]);
    const value = text(existing[field]);
    // a stored 0 with nothing typed means "not entered"
    body[field] = raw || (value && Number(value) !== 0 ? value : '');
  }
  body.bend = body.bend1;
  if (!text(body.reportedBy)) body.reportedBy = text(existing.reportedBy);
  return body;
}

module.exports = {
  applyPartialQualityEdit,
  dropLonePairHalves,
  normalizeQualityEntryIntent,
  shouldCreateNewQualityAttempt,
  selectQualityFallbackSource
};
