const test = require('node:test');
const assert = require('node:assert/strict');
const { sourceFacts } = require('./source-facts');

const row = (over = {}) => JSON.stringify({
  'Name of Covered Entity': 'Acme Health',
  State: 'TX',
  'Covered Entity Type': 'Healthcare Provider',
  'Individuals Affected': '1200',
  'Breach Submission Date': '01/02/2026',
  'Type of Breach': 'Hacking/IT Incident',
  'Location of Breached Information': 'Email, Network Server',
  'Business Associate Present': 'No',
  'Web Description': '',
  ...over,
});

test('the publishable columns are read exactly as filed', () => {
  assert.deepEqual(sourceFacts('hhs_ocr', row()), {
    state: 'TX',
    entity_type: 'Healthcare Provider',
    breach_type: 'Hacking/IT Incident',
    location: 'Email, Network Server',
    associate_label: 'Business associate involved',
    associate_present: 'No',
    summary: null,
    other_filings: [],
  });
});

test('blank cells and the export\'s literal \\N stay missing', () => {
  const f = sourceFacts('hhs_ocr', row({ State: '', 'Covered Entity Type': '', 'Web Description': '\\N' }));
  assert.equal(f.state, null);
  assert.equal(f.entity_type, null);
  assert.equal(f.summary, null);
});

test('the written summary keeps its words and paragraphs, with stray whitespace removed', () => {
  const f = sourceFacts('hhs_ocr', row({ 'Web Description': '  First\tpart.\r\n\r\nThe entity\uFFFDs second  part. ' }));
  assert.equal(f.summary, 'First part.\nThe entity\u2019s second part.');
});

test('a Part 2 row is never labelled with a HIPAA business associate', () => {
  const f = sourceFacts('hhs_part2', JSON.stringify({
    'Name of Part 2 Program': 'Example Program',
    State: 'OH',
    'Location of Breached Information': 'Email',
    'Qualified Service Organization Present': 'Yes',
  }));
  assert.equal(f.associate_label, 'Qualified service organization involved');
  assert.equal(f.entity_type, null);
});

test('other sources, missing payloads and broken JSON yield nothing', () => {
  assert.equal(sourceFacts('ca_ag', row()), null);
  assert.equal(sourceFacts('hhs_ocr', null), null);
  assert.equal(sourceFacts('hhs_ocr', '{not json'), null);
});
