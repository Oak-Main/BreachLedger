// D1 write stage (spec section 4, "Write").
//
// Three properties this module exists to guarantee:
//
// 1. updated_at is bumped ONLY when a field actually changed. The site
//    publishes dateModified from this column, and fake freshness is both
//    detectable and, on a YMYL-adjacent site, expensive. So the writer diffs
//    incoming records against what D1 already holds and emits nothing at all
//    for unchanged rows.
// 2. A stored source row is rewritten only when a fact the site publishes from
//    it differs. OCR writes its public summary when it closes a case, months
//    after the row was first stored, and sometimes revises the cause or
//    location at the same time.
// 3. Source rows are never deleted. A breach accumulates sources across runs
//    and across sources; the merge rule is union, never replace.

const { sqlLiteral } = require('../schema/sql');
const { sourceFacts } = require('./source-facts');

// Columns that constitute the published record. A change in any of these is a
// real change; first_seen_at/updated_at are excluded because they are
// bookkeeping, not content.
const CONTENT_COLUMNS = [
  'slug',
  'entity_name',
  'entity_name_normalized',
  'entity_aliases',
  'sector',
  'breach_start_date',
  'breach_end_date',
  'discovery_date',
  'notification_date',
  'records_affected',
  'records_affected_is_est',
  'data_classes',
  'states_notified',
  'remediation_offered',
  'breach_vector',
  'severity_score',
  'severity_rubric_version',
  'status',
];

const ALL_COLUMNS = ['id', ...CONTENT_COLUMNS, 'first_seen_at', 'updated_at'];

const SOURCE_COLUMNS = [
  'id',
  'breach_id',
  'source_type',
  'source_url',
  'document_url',
  'r2_archive_key',
  'retrieved_at',
  'checksum',
  'raw_payload',
];

function norm(v) {
  // Compare NULL and '' as distinct, but ignore numeric-vs-string drift that
  // comes back from the D1 JSON API.
  if (v === undefined) return null;
  if (typeof v === 'number') return String(v);
  return v;
}

function recordChanged(incoming, existing) {
  for (const col of CONTENT_COLUMNS) {
    if (norm(incoming[col]) !== norm(existing[col])) return col;
  }
  return null;
}

// How many filings an archived federal row stands for.
function filingCount(sourceType, rawPayload) {
  const facts = sourceFacts(sourceType, rawPayload);
  return facts ? 1 + facts.other_filings.length : 0;
}

/**
 * Build the statements needed to bring D1 in line with `records`.
 *
 * @param {Array} records  normalized breach rows, each with a `sources` array
 * @param {Map}   existingBreaches  id -> existing breach row from D1
 * @param {Map}   existingSources  "breachId|sourceType|sourceUrl" -> stored raw_payload
 * @param {string} now  ISO timestamp for this run
 * @param {{partial?: boolean}} options  partial: this run read only one portal view
 * @returns {{statements: string[], stats: object}}
 */
function buildStatements(records, existingBreaches, existingSources, now, { partial = false } = {}) {
  const statements = [];
  const stats = { inserted: 0, updated: 0, unchanged: 0, sourcesAdded: 0, sourcesRefreshed: 0, summariesAdded: 0 };

  for (const rec of records) {
    const existing = existingBreaches.get(rec.id);
    const keyOf = (src) => `${rec.id}|${src.source_type}|${src.source_url}`;

    // One view can hold some of an organization's filings for a day and miss
    // the rest. Such a run must not shrink what a full run stored.
    if (partial && existing && (rec.sources || []).some((src) =>
      filingCount(src.source_type, src.raw_payload) < filingCount(src.source_type, existingSources.get(keyOf(src))))) {
      stats.unchanged++;
      continue;
    }
    let touched = false;

    if (!existing) {
      const row = { ...rec, first_seen_at: now, updated_at: now };
      statements.push(
        `INSERT INTO breaches (${ALL_COLUMNS.join(', ')}) VALUES (${ALL_COLUMNS.map((c) => sqlLiteral(row[c])).join(', ')})` +
        ` ON CONFLICT(id) DO UPDATE SET ${CONTENT_COLUMNS.map((c) => `${c} = excluded.${c}`).join(', ')}, ` +
        // first_seen_at is the row's original observation and is NOT
        // overwritten: a re-applied stage must not rewrite it.
        `updated_at = excluded.updated_at` +
        // A stage that is OLDER than what the database holds must not roll
        // the row back. A plain INSERT used to fail loudly here; the upsert
        // would have overwritten silently, so the conflict branch carries
        // its own staleness guard.
        ` WHERE excluded.updated_at >= breaches.updated_at;`
      );
      stats.inserted++;
      touched = true;
    } else if (recordChanged(rec, existing)) {
      const sets = CONTENT_COLUMNS.map((c) => `${c} = ${sqlLiteral(rec[c])}`);
      sets.push(`updated_at = ${sqlLiteral(now)}`);
      statements.push(`UPDATE breaches SET ${sets.join(', ')} WHERE id = ${sqlLiteral(rec.id)};`);
      stats.updated++;
      touched = true;
    } else {
      // Identical content: emit nothing, so updated_at stays truthful.
      stats.unchanged++;
    }

    for (const src of rec.sources || []) {
      const key = keyOf(src);
      if (existingSources.has(key)) {
        const before = sourceFacts(src.source_type, existingSources.get(key));
        const after = sourceFacts(src.source_type, src.raw_payload);
        if (!after || JSON.stringify(before) === JSON.stringify(after)) continue;
        existingSources.set(key, src.raw_payload);
        statements.push(
          `UPDATE sources SET raw_payload = ${sqlLiteral(src.raw_payload)}, checksum = ${sqlLiteral(src.checksum)}, ` +
          `retrieved_at = ${sqlLiteral(src.retrieved_at)} WHERE id = ${sqlLiteral(src.id)};`
        );
        // The page shows these facts, so its date moves with them.
        if (!touched) {
          statements.push(`UPDATE breaches SET updated_at = ${sqlLiteral(now)} WHERE id = ${sqlLiteral(rec.id)};`);
          touched = true;
        }
        stats.sourcesRefreshed++;
        if (after.summary && !(before && before.summary)) stats.summariesAdded++;
        continue;
      }
      existingSources.set(key, src.raw_payload);
      const row = { ...src, breach_id: rec.id };
      statements.push(
        `INSERT INTO sources (${SOURCE_COLUMNS.join(', ')}) VALUES (${SOURCE_COLUMNS.map((c) => sqlLiteral(row[c])).join(', ')})` +
        ` ON CONFLICT(id) DO UPDATE SET ${SOURCE_COLUMNS.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}` +
        ` WHERE excluded.retrieved_at >= sources.retrieved_at;`
      );
      stats.sourcesAdded++;
    }
  }

  return { statements, stats };
}

/** Split statements into files small enough for one wrangler d1 execute call. */
function batch(statements, size = 400) {
  const out = [];
  for (let i = 0; i < statements.length; i += size) {
    out.push(statements.slice(i, i + size).join('\n'));
  }
  return out;
}

module.exports = { buildStatements, batch, recordChanged, CONTENT_COLUMNS, ALL_COLUMNS, SOURCE_COLUMNS };
