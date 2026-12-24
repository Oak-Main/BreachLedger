const test = require('node:test');
const assert = require('node:assert/strict');

const { combineSameDay } = require('./same-day');
const { sourceFacts } = require('./source-facts');

const filing = (people, over = {}, name = 'Alvaria, Inc.') => {
  const row = {
    State: 'MA', 'Individuals Affected': String(people), 'Type of Breach': 'Hacking/IT Incident',
    'Location of Breached Information': 'Network Server', 'Web Description': '', ...over,
  };
  return { row, record: { id: 'x', entity_name: name, records_affected: people }, source: { source_type: 'hhs_ocr', raw_payload: JSON.stringify(row) } };
};
const facts = (rec) => sourceFacts('hhs_ocr', rec.sources[0].raw_payload);

test('separate filings on one day keep the largest as the record and list the rest', () => {
  const rec = combineSameDay([filing(1389, {}, 'ALVARIA, Inc.'), filing(4456), filing(507, { State: 'GA' })]);
  assert.equal(rec.records_affected, 4456);
  assert.equal(rec.entity_name, 'ALVARIA, Inc.', 'the first name seen, so the URL cannot move');
  assert.deepEqual(facts(rec).other_filings, [{ people: 1389, state: 'MA' }, { people: 507, state: 'GA' }]);
});

test('one filing seen in both portal views is one filing, with its summary', () => {
  const rec = combineSameDay([filing(900), filing(900, { 'Web Description': 'Closed.' })]);
  assert.equal(facts(rec).other_filings.length, 0);
  assert.equal(facts(rec).summary, 'Closed.');
  assert.doesNotMatch(rec.sources[0].raw_payload, /_same_day_filings/);
});

test('a single filing is stored exactly as the government published it', () => {
  const only = filing(900);
  assert.equal(combineSameDay([only]).sources[0], only.source);
});
