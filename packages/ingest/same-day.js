// Several rows of one federal listing under one name and one submission date.
//
// A record's identity is name plus date, so these share a page. Two different
// things produce them:
//   - the same filing seen in both portal views, around the time a case closes;
//   - separate filings, most often a vendor reporting once per client. Alvaria
//     filed 13 on 2023-05-26.
// The first is one filing. The second used to be reduced to the largest number
// with no sign that anything had been left out. The largest filing still gives
// the record its facts, because the listing does not say whether the filings
// overlap, and every other row is kept beside it in the archived payload so
// the page can list them.

const COLUMNS = ['State', 'Individuals Affected', 'Type of Breach', 'Location of Breached Information'];

function sameFiling(a, b) {
  return COLUMNS.every((c) => String(a[c] ?? '').trim() === String(b[c] ?? '').trim());
}

const people = (f) => f.record.records_affected || 0;
const hasSummary = (row) => Boolean(String(row['Web Description'] ?? '').trim());

/**
 * @param {Array<{record: object, source: object, row: object}>} filings  one name and date, in portal order
 * @returns {object} the record, with one source whose payload carries every other filing
 */
function combineSameDay(filings) {
  const distinct = [];
  for (const f of filings) {
    const i = distinct.findIndex((d) => sameFiling(d.row, f.row));
    if (i === -1) distinct.push(f);
    // Same filing in both views: keep whichever copy has the written summary.
    else if (!hasSummary(distinct[i].row) && hasSummary(f.row)) distinct[i] = f;
  }
  const main = distinct.reduce((a, b) => (people(b) > people(a) ? b : a));
  const others = distinct.filter((f) => f !== main).sort((a, b) => people(b) - people(a));
  const source = others.length
    ? { ...main.source, raw_payload: JSON.stringify({ ...main.row, _same_day_filings: others.map((f) => f.row) }) }
    : main.source;
  // The name as first seen, so which filing is largest can never move the URL.
  return { ...main.record, entity_name: filings[0].record.entity_name, sources: [source] };
}

module.exports = { combineSameDay };
