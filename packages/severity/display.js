// When a severity score may be shown, and the plain size label shown instead.
//
// Four parts make up the score. The federal breach list never reports two of
// them (help offered to people, and how long notice took), so a score built
// from it can only measure size. A bare number would then read as a verdict it
// cannot support, so a score is shown only when at most one part is unknown.

const MAX_UNKNOWN_PARTS = 1;

function unknownParts(breakdown) {
  return [
    breakdown.scale_modifier,
    breakdown.remediation_gap_modifier,
    breakdown.notification_lag_modifier,
  ].filter((part) => part.unknown).length;
}

function scoreIsShown(result) {
  return unknownParts(result.breakdown) <= MAX_UNKNOWN_PARTS;
}

// Same thresholds as the rubric's scale bands, in words.
const SIZE_BANDS = [
  [10000000, '10 million people or more'],
  [1000000, '1 million to 10 million people'],
  [100000, '100,000 to 1 million people'],
  [10000, '10,000 to 100,000 people'],
  [1000, '1,000 to 10,000 people'],
  [0, 'under 1,000 people'],
];

function sizeLabel(recordsAffected) {
  if (recordsAffected == null || recordsAffected === '') return null;
  const n = Number(recordsAffected);
  if (!Number.isFinite(n) || n < 0) return null;
  return SIZE_BANDS.find(([min]) => n >= min)[1];
}

module.exports = { MAX_UNKNOWN_PARTS, SIZE_BANDS, unknownParts, scoreIsShown, sizeLabel };
