const test = require('node:test');
const assert = require('node:assert/strict');
const { score } = require('./score');
const rubric = require('./rubric.json');
const { scoreIsShown, sizeLabel, SIZE_BANDS } = require('./display');

const hhs = { data_classes: ['medical'], records_affected: 192700000, remediation_offered: null, discovery_date: null, notification_date: '2024-07-19' };

test('a record known only from the federal list shows no score, however large', () => {
  assert.equal(scoreIsShown(score(hhs)), false);
});

test('a score is shown once at most one part is unknown', () => {
  assert.equal(scoreIsShown(score({ ...hhs, discovery_date: '2024-06-01' })), true);
  assert.equal(scoreIsShown(score({ ...hhs, discovery_date: '2024-06-01', remediation_offered: { type: 'monitoring', months: 24 } })), true);
});

test('two unknown parts hide the score whichever two they are', () => {
  assert.equal(scoreIsShown(score({ ...hhs, records_affected: null, discovery_date: '2024-06-01' })), false);
});

test('size labels use the rubric\'s own thresholds', () => {
  assert.deepEqual(SIZE_BANDS.map(([min]) => min).reverse(), rubric.scale_modifier.bands.map((b) => b.min));
  assert.equal(sizeLabel(192700000), '10 million people or more');
  assert.equal(sizeLabel(10000000), '10 million people or more');
  assert.equal(sizeLabel(9999999), '1 million to 10 million people');
  assert.equal(sizeLabel(500), 'under 1,000 people');
  assert.equal(sizeLabel(null), null);
});
