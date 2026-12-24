// The publishable facts in one archived federal row.
//
// sources.raw_payload holds the whole HHS row for reprocessing. The site needs
// only the few columns the breaches table has no place for: where the
// organization is, what kind of organization it is, the government's own words
// for the cause, where the information was held, whether a third party was
// involved, and OCR's own written summary.
// scripts/export-data.js calls this so the build never carries the raw row.
//
// Nothing is inferred. A blank column yields null and the page omits it.

const HHS_TYPES = new Set(['hhs_ocr', 'hhs_part2']);

// The two listings name the third-party column differently because the rules
// differ; the label follows the source's own column.
const ASSOCIATE_COLUMNS = [
  ['Business Associate Present', 'Business associate involved'],
  ['Qualified Service Organization Present', 'Qualified service organization involved'],
];

function text(value) {
  const t = String(value == null ? '' : value).trim();
  // The export writes a literal \N for some empty cells.
  return t && t !== '\\N' ? t : null;
}

// Whitespace only: the words are the government's and are quoted as written.
// The one repair is the replacement character the export leaves where an
// apostrophe failed to decode inside a word.
function narrative(value) {
  const t = text(value);
  if (!t) return null;
  const cleaned = t
    .replace(/\r\n?/g, '\n')
    .replace(/([A-Za-z])\uFFFD([A-Za-z])/g, '$1\u2019$2')
    .split(/\n+/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
  return cleaned || null;
}

function sourceFacts(sourceType, rawPayload) {
  if (!HHS_TYPES.has(sourceType) || !rawPayload) return null;
  let row;
  try {
    row = JSON.parse(rawPayload);
  } catch {
    return null;
  }
  if (!row || typeof row !== 'object') return null;
  const associate = ASSOCIATE_COLUMNS.find(([column]) => text(row[column]));
  const facts = {
    state: text(row.State),
    entity_type: text(row['Covered Entity Type']),
    breach_type: text(row['Type of Breach']),
    location: text(row['Location of Breached Information']),
    associate_label: associate ? associate[1] : null,
    associate_present: associate ? text(row[associate[0]]) : null,
    summary: narrative(row['Web Description']),
  };
  if (!Object.values(facts).some(Boolean)) return null;
  // Separate filings under the same name and date (packages/ingest/same-day.js).
  facts.other_filings = (Array.isArray(row._same_day_filings) ? row._same_day_filings : []).map((other) => ({
    people: Number(String(other['Individuals Affected'] ?? '').replace(/,/g, '')) || null,
    state: text(other.State),
  }));
  return facts;
}

module.exports = { sourceFacts };
