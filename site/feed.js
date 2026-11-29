// Syndication feeds: Atom (/feed.xml) and JSON Feed 1.1 (/feed.json), generated
// at build time from the same publishable records the pages render. No feed
// text is authored here: titles and summaries are the exact strings the breach
// detail page publishes (breachTitle/breachDescription), and dates come from
// the record's own first_seen_at/updated_at columns. Ordering mirrors the front
// page and the D1 export: most recently reported first, capped at 50 entries.

const { breachTitle, breachDescription } = require('./templates/breach-detail');

const FEED_LIMIT = 50;

// Atom timestamps must be RFC 3339 date-times. The ingest writes full ISO
// timestamps ('2026-08-06T00:00:00.000Z'); date-only values are normalized to
// midnight UTC rather than guessed at a time of day.
function rfc3339(value) {
  const s = String(value || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))) return `${s}T00:00:00Z`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(s) && !Number.isNaN(Date.parse(s))) return s;
  return null;
}

// Newest first, exactly as scripts/export-data.js orders the export
// (notification_date DESC, id) and home.js renders "Recent breaches".
function feedEntries(site, breaches, now = new Date().toISOString()) {
  const fallback = rfc3339(now) || new Date().toISOString();
  return breaches
    .slice()
    .sort(
      (a, b) =>
        (b.notification_date || '').localeCompare(a.notification_date || '') ||
        String(a.id).localeCompare(String(b.id))
    )
    .slice(0, FEED_LIMIT)
    .map((b) => {
      const url = `${site.origin}/breach/${b.slug}/`;
      const published = rfc3339(b.first_seen_at) || rfc3339(b.notification_date) || fallback;
      const updated = rfc3339(b.updated_at) || published;
      return { id: url, url, title: breachTitle(b), summary: breachDescription(b), published, updated };
    });
}

const xmlEscape = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

function renderAtom(site, entries, now = new Date().toISOString()) {
  // Feed-level updated is the most recent entry update; with no entries it is
  // the build time, so the document stays valid on an empty-but-valid build.
  const latest = entries.length
    ? entries.reduce((acc, e) => (Date.parse(e.updated) > Date.parse(acc) ? e.updated : acc), entries[0].updated)
    : rfc3339(now) || new Date().toISOString();
  const author = site.publisher && site.publisher.name
    ? `\n  <author><name>${xmlEscape(site.publisher.name)}</name></author>`
    : '';
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<feed xmlns="http://www.w3.org/2005/Atom">\n' +
    `  <title>${xmlEscape(site.name)}</title>\n` +
    `  <subtitle>${xmlEscape(site.tagline)}</subtitle>\n` +
    `  <link href="${xmlEscape(`${site.origin}/feed.xml`)}" rel="self" type="application/atom+xml"/>\n` +
    `  <link href="${xmlEscape(`${site.origin}/`)}" rel="alternate" type="text/html"/>\n` +
    `  <id>${xmlEscape(`${site.origin}/`)}</id>\n` +
    `  <updated>${xmlEscape(latest)}</updated>${author}\n` +
    entries
      .map(
        (e) =>
          '  <entry>\n' +
          `    <title>${xmlEscape(e.title)}</title>\n` +
          `    <link href="${xmlEscape(e.url)}" rel="alternate" type="text/html"/>\n` +
          `    <id>${xmlEscape(e.id)}</id>\n` +
          `    <published>${xmlEscape(e.published)}</published>\n` +
          `    <updated>${xmlEscape(e.updated)}</updated>\n` +
          `    <summary>${xmlEscape(e.summary)}</summary>\n` +
          '  </entry>'
      )
      .join('\n') +
    '\n</feed>\n'
  );
}

function renderJsonFeed(site, entries) {
  return (
    JSON.stringify(
      {
        version: 'https://jsonfeed.org/version/1.1',
        title: site.name,
        home_page_url: `${site.origin}/`,
        feed_url: `${site.origin}/feed.json`,
        description: site.tagline,
        language: site.language,
        items: entries.map((e) => ({
          id: e.id,
          url: e.url,
          title: e.title,
          summary: e.summary,
          date_published: e.published,
          date_modified: e.updated,
        })),
      },
      null,
      2
    ) + '\n'
  );
}

module.exports = { FEED_LIMIT, rfc3339, feedEntries, renderAtom, renderJsonFeed };