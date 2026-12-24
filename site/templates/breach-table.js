// Shared listing table for every index view (home, sector hubs, year archives).
// Tables over cards: density signals rigor on a records site.
//
// Index views are paginated. At production scale a single sector holds the
// entire corpus (every HHS-sourced record is sector=healthcare), so an
// unpaginated hub renders one table of every breach on the record and grows
// with each daily ingest. Pagination is static: page 2 is a real file at
// /sector/<s>/2/, not a client-side slice, because every row must be reachable
// by following links, with no JavaScript.

const { escapeHtml } = require('./markdown');
const { fmtDateShort, fmtNumber } = require('./format');
const { stateName } = require('../states');

// 200 rows keeps a hub page in the low hundreds of KB while keeping the number
// of shards per sector manageable for a crawler.
const PAGE_SIZE = 200;

function pageCount(total, size = PAGE_SIZE) {
  return Math.max(1, Math.ceil(total / size));
}

function paginate(items, page, size = PAGE_SIZE) {
  const p = Math.max(1, Number(page) || 1);
  return items.slice((p - 1) * size, p * size);
}

// `basePath` is the page-1 path and must end in '/' (e.g. '/sector/healthcare/').
// Page 1 keeps the bare path so the canonical URL of a hub never changes.
function pagePath(basePath, n) {
  return n <= 1 ? basePath : `${basePath}${n}/`;
}

function pager(basePath, page, totalPages) {
  if (totalPages <= 1) return '';
  const parts = [];
  if (page > 1) {
    parts.push(`<a href="${escapeHtml(pagePath(basePath, page - 1))}" rel="prev">Newer</a>`);
  }
  parts.push(`<span class="pager-position">Page ${page} of ${totalPages}</span>`);
  if (page < totalPages) {
    parts.push(`<a href="${escapeHtml(pagePath(basePath, page + 1))}" rel="next">Older</a>`);
  }
  // First/last links keep every shard within two hops of any other, so a
  // crawler never has to walk 40 pages in sequence to reach the end.
  const jumps = [];
  if (page > 2) jumps.push(`<a href="${escapeHtml(pagePath(basePath, 1))}">First</a>`);
  if (page < totalPages - 1) jumps.push(`<a href="${escapeHtml(pagePath(basePath, totalPages))}">Last</a>`);
  return `<nav class="pager" aria-label="Pagination">${parts.join(' ')}${
    jumps.length ? `<span class="pager-jump">${jumps.join(' ')}</span>` : ''
  }</nav>`;
}

const CAUSE_LABEL = {
  hacking: 'Hacking or IT incident',
  insider: 'Insider',
  loss: 'Loss or theft',
  improper_disposal: 'Improper disposal',
};

// The source's own words when it gives them. The federal list's "Unauthorized
// Access/Disclosure" has no equivalent in breach_vector, so relying on the
// vector alone called about one record in five "unknown" when the government
// had stated a cause.
function causeLabel(breach) {
  return breach.breach_type || CAUSE_LABEL[breach.breach_vector] || null;
}

// The shared list. No severity column: for records known only from the federal
// list a score can measure nothing but size, which the people column already
// shows (packages/severity/display.js).
//
// The explicit roles are not redundant. On a phone the stylesheet lays each row
// out as a two-line card, and changing a table's display drops its built-in
// table semantics for screen readers; the roles keep them.
//
// `caption` names the table for a screen reader. The visible heading above it
// already names it for everyone else, so the caption is rendered off-screen
// rather than duplicated on the page.
function breachRows(breaches, { showSector = false, caption = 'Breach reports' } = {}) {
  if (!breaches.length) {
    return `<div class="empty-state">No breaches are on the record here yet.</div>`;
  }
  // A column nothing in this list can fill is left out: California publishes
  // neither a location nor a cause, and two blank columns read as a fault.
  const showPlace = breaches.some((b) => stateName(b.org_state));
  const showCause = breaches.some((b) => causeLabel(b));
  const th = (label, cls = '') => `<th scope="col" role="columnheader"${cls ? ` class="${cls}"` : ''}>${label}</th>`;
  const head = `<tr role="row">${th('Organization')}${showSector ? th('Sector', 'wide-only') : ''}${showPlace ? th('Location', 'wide-only') : ''}${
    showCause ? th('Cause', 'wide-only') : ''}${th('Reported')}${th('People affected', 'num')}</tr>`;
  const body = breaches
    .map((b) => {
      const count = fmtNumber(b.records_affected);
      const people = count === null
        ? '<span class="not-disclosed"><span class="narrow-only">number </span>not disclosed</span>'
        : `${count}${b.records_affected_is_est ? ' (est.)' : ''}<span class="narrow-only"> people</span>`;
      const date = fmtDateShort(b.notification_date);
      return `<tr role="row">
<td role="cell" class="row-name"><a href="/breach/${escapeHtml(b.slug)}/">${escapeHtml(b.entity_name)}</a></td>
${showSector ? `<td role="cell" class="wide-only">${escapeHtml(b.sector || '')}</td>` : ''}${showPlace ? `<td role="cell" class="wide-only">${escapeHtml(stateName(b.org_state) || '')}</td>` : ''}${showCause ? `<td role="cell" class="wide-only">${escapeHtml(causeLabel(b) || '')}</td>` : ''}
<td role="cell" class="row-date">${date ? `<time datetime="${escapeHtml(b.notification_date.slice(0, 10))}">${date}</time>` : ''}</td>
<td role="cell" class="num">${people}</td>
</tr>`;
    })
    .join('\n');
  return `<div class="table-scroll"><table class="record-list" role="table"><caption class="sr-only">${escapeHtml(caption)}</caption><thead role="rowgroup">${head}</thead><tbody role="rowgroup">${body}</tbody></table></div>`;
}

module.exports = { breachRows, paginate, pager, pageCount, pagePath, PAGE_SIZE, causeLabel };
