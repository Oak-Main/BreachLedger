const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSearchShards, SHARDS } = require('./search-index');
const { find, queryShard, words } = require('./assets/search');

const rec = (entity_name, over = {}) => ({
  entity_name,
  slug: words(entity_name).join('-'),
  notification_date: '2024-07-19',
  records_affected: 1000,
  org_state: 'MN',
  ...over,
});

const records = [
  rec('Change Healthcare, Inc.', { records_affected: 192700000 }),
  rec('Change Healthcare', { slug: 'change-healthcare-2022-07', records_affected: 1262 }),
  rec('The Scripps Research Institute'),
  rec('Children\u2019s Hospital of Wisconsin'),
  rec('Cl\u00ednica Sierra Vista'),
  rec('Medical Center Hospital'),
  rec('21st Century Oncology', { records_affected: null }),
  rec('Quest Diagnostics', { entity_aliases_parsed: ['Optum360'] }),
];
const shards = buildSearchShards(records);

// What the browser does: pick one file for the query, then search it.
const search = (query) => find(shards.get(queryShard(words(query))), query);
const names = (query) => search(query).rows.map((r) => r[0]);

test('every letter has a file, even with no records, so a lookup never hits a missing one', () => {
  assert.deepEqual([...buildSearchShards([]).keys()], SHARDS);
  assert.equal(SHARDS.length, 27);
});

test('a company is found by any distinctive word, whole or partial', () => {
  assert.deepEqual(names('Change Healthcare'), ['Change Healthcare', 'Change Healthcare, Inc.']);
  assert.deepEqual(names('scripps'), ['The Scripps Research Institute']);
  assert.deepEqual(names('quest diag'), ['Quest Diagnostics']);
  assert.deepEqual(names('21st century'), ['21st Century Oncology']);
});

test('punctuation, case and accents do not matter', () => {
  assert.deepEqual(names("CHILDREN'S HOSPITAL"), ['Children\u2019s Hospital of Wisconsin']);
  assert.deepEqual(names('clinica sierra'), ['Cl\u00ednica Sierra Vista']);
});

test('a name made only of common words is still reachable', () => {
  assert.deepEqual(names('medical center'), ['Medical Center Hospital']);
});

test('another name on the record finds it too', () => {
  assert.deepEqual(names('optum360'), ['Quest Diagnostics']);
});

test('a near miss offers the closest names and says it is not exact', () => {
  const r = search('Chnage Healthcare');
  assert.equal(r.exact, false);
  assert.ok(r.rows.some((row) => row[0].startsWith('Change Healthcare')));
  assert.equal(search('zzzzqqq').rows.length, 0);
});

test('larger reports come first among equal matches', () => {
  const rows = [['Acme North', 'a', '2024-01-01', 10, ''], ['Acme South', 'b', '2023-01-01', 5000, '']];
  assert.deepEqual(find(rows, 'acme').rows.map((r) => r[1]), ['b', 'a']);
});

test('a row carries no hint of which federal listing published the record', () => {
  const [row] = buildSearchShards([rec('Example Program', { source_types: ['hhs_part2'] })]).get('e');
  assert.doesNotMatch(JSON.stringify(row), /part\s*2|hhs/i);
});
