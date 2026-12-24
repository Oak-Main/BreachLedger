// Shared display formatting. Dates and counts appear in lists, on record pages
// and in the search index; formatting them in one place keeps them identical.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function dateParts(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m && MONTHS[Number(m[2]) - 1] ? m : null;
}

// '2026-12-22' -> 'December 22, 2026'
function fmtDate(iso) {
  const m = dateParts(iso);
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : null;
}

// '2026-12-22' -> 'Dec 22, 2026', for list rows
function fmtDateShort(iso) {
  const m = dateParts(iso);
  return m ? `${MONTHS[Number(m[2]) - 1].slice(0, 3)} ${Number(m[3])}, ${m[1]}` : null;
}

function fmtNumber(n) {
  return n != null && Number.isFinite(Number(n)) ? Number(n).toLocaleString('en-US') : null;
}

module.exports = { fmtDate, fmtDateShort, fmtNumber };
