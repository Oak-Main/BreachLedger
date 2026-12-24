// The static name index behind the company lookup: one small JSON file per
// first letter, written to /search-index/. The word-splitting rules live in
// site/assets/search.js, which the browser runs, and are reused here.
//
// Rows carry only what a list row on the site already shows. The federal
// listing a record came from is deliberately absent (docs/EDITORIAL.md).

const { shardKeys, words } = require('./assets/search');
const { stateName } = require('./states');

const SHARDS = [...'abcdefghijklmnopqrstuvwxyz', '0'];

function searchRow(breach) {
  const aliases = (breach.entity_aliases_parsed || []).filter((a) => typeof a === 'string' && a.trim());
  const row = [
    breach.entity_name,
    breach.slug,
    breach.notification_date,
    breach.records_affected == null ? null : Number(breach.records_affected),
    stateName(breach.org_state) || '',
  ];
  return aliases.length ? [...row, aliases.join(' ')] : row;
}

function buildSearchShards(breaches) {
  const shards = new Map(SHARDS.map((key) => [key, []]));
  for (const breach of breaches) {
    const row = searchRow(breach);
    if (!words(row[0]).length) continue;
    for (const key of new Set([...shardKeys(row[0]), ...(row[5] ? shardKeys(row[5]) : [])])) shards.get(key).push(row);
  }
  return shards;
}

module.exports = { buildSearchShards, SHARDS };
