// Feed tests: /feed.xml (Atom) and /feed.json (JSON Feed 1.1) must parse, carry
// the required per-entry fields, and agree with the pages the same build
// renders — same records, same order, same strings. Zero dependencies, like
// the rest of the suite: the XML check below is a strict well-formedness
// parser (tag nesting, quoted attributes, declared entities only) written for
// the subset of XML the feed emits.

const test = require('node:test');
const assert = require('node:assert');
const { FEED_LIMIT, rfc3339, feedEntries, renderAtom, renderJsonFeed } = require('./feed');
const { render: renderHome } = require('./templates/home');
const { render: renderDetail, breachTitle, breachDescription } = require('./templates/breach-detail');
const { render: render404 } = require('./templates/404');
const { escapeHtml } = require('./templates/markdown');

const dataClasses = require('../packages/schema/seed/data-classes.json').classes;
const dataClassMap = Object.fromEntries(dataClasses.map((c) => [c.code, c]));

const NOW = '2026-11-28T00:00:00.000Z';
const site = {
  name: 'BreachBook',
  tagline: 'A public record of disclosed U.S. data breaches',
  origin: 'https://breachbook.org',
  language: 'en-US',
  publisher: {
    name: 'Oak and Main Developers LLC',
    addressLocality: 'San Diego',
    addressRegion: 'CA',
    email: 'corrections@breachbook.org',
  },
};
const baseCtx = {
  site,
  assets: { 'styles.css': 'styles.abc.css' },
  buildPhase: 1,
  dataClassMap,
  sourceLabels: { hhs_ocr: 'HHS OCR breach portal' },
  litigation: [],
};

// n records with distinct, descending notification dates. Every seventh name
// carries XML/JSON-hostile characters; the newest record carries all five.
function makeBreaches(n) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const d = new Date(Date.UTC(2026, 0, 1) - k * 86400000).toISOString().slice(0, 10);
    const name =
      k === 0 ? `O'Brien <Testing> "Quoted" & Sons` : k % 7 === 0 ? `Entity ${k} & Co` : `Entity ${k}`;
    out.push({
      id: `b${String(k).padStart(3, '0')}`,
      slug: `entity-${k}`,
      entity_name: name,
      sector: 'healthcare',
      notification_date: d,
      records_affected: 1000 + k,
      records_affected_is_est: 0,
      breach_vector: 'hacking',
      data_classes_parsed: ['ssn'],
      states_notified_parsed: [],
      remediation_offered_parsed: null,
      first_seen_at: `${d}T06:00:00.000Z`,
      // Date-only on every third record: the feed must normalize, not guess.
      updated_at: k % 3 === 0 ? '2026-02-01' : `${d}T07:30:00.000Z`,
    });
  }
  return out;
}

const sources = [
  { source_type: 'hhs_ocr', source_url: 'https://ocrportal.hhs.gov/ocr/breach/breach_report.jsf', retrieved_at: '2026-08-06' },
];

// --- strict XML well-formedness parser (test-only) -------------------------

function parseXml(xml) {
  const decode = (s) => {
    if (s.includes('<')) throw new Error('raw < in XML content');
    if (/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(s)) {
      throw new Error('raw or undeclared entity in XML content');
    }
    return s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (_, e) => {
      if (e === 'amp') return '&';
      if (e === 'lt') return '<';
      if (e === 'gt') return '>';
      if (e === 'quot') return '"';
      if (e === 'apos') return "'";
      return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    });
  };
  const doc = { name: '#document', attrs: {}, children: [], text: '' };
  const stack = [doc];
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) {
      const tail = xml.slice(i);
      if (stack.length === 1 && tail.trim()) throw new Error('text outside root element');
      stack[stack.length - 1].text += decode(tail);
      break;
    }
    if (lt > i) {
      const text = xml.slice(i, lt);
      if (stack.length === 1 && text.trim()) throw new Error('text outside root element');
      stack[stack.length - 1].text += decode(text);
    }
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt);
      if (end === -1) throw new Error('unterminated processing instruction');
      i = end + 2;
      continue;
    }
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt);
      if (end === -1) throw new Error('unterminated comment');
      i = end + 3;
      continue;
    }
    const gt = xml.indexOf('>', lt);
    if (gt === -1) throw new Error('unterminated tag');
    const inner = xml.slice(lt + 1, gt);
    if (inner.startsWith('/')) {
      const name = inner.slice(1).trim();
      const top = stack.pop();
      if (stack.length === 0 || top.name !== name) throw new Error(`mismatched closing tag </${name}>`);
    } else {
      const selfClosing = inner.endsWith('/');
      const body = selfClosing ? inner.slice(0, -1) : inner;
      const m = /^([^\s/]+)/.exec(body);
      if (!m) throw new Error('tag without a name');
      const el = { name: m[1], attrs: {}, children: [], text: '' };
      const rest = body.slice(m[0].length);
      const stripped = rest.replace(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_, name, dq, sq) => {
        el.attrs[name] = decode(dq !== undefined ? dq : sq);
        return '';
      });
      if (stripped.trim()) throw new Error(`malformed attributes in <${el.name}>`);
      stack[stack.length - 1].children.push(el);
      if (!selfClosing) stack.push(el);
    }
    i = gt + 1;
  }
  if (stack.length !== 1) throw new Error(`unclosed element <${stack[stack.length - 1].name}>`);
  if (doc.children.length !== 1) throw new Error('XML must have exactly one root element');
  return doc.children[0];
}

const kids = (el, name) => el.children.filter((c) => c.name === name);
const kid = (el, name) => kids(el, name)[0] || null;
const RFC3339_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

// --- tests ------------------------------------------------------------------

test('Atom output parses as XML and every entry has id, title, link and updated', () => {
  const entries = feedEntries(site, makeBreaches(60), NOW);
  const root = parseXml(renderAtom(site, entries, NOW));
  assert.equal(root.name, 'feed');
  assert.equal(root.attrs.xmlns, 'http://www.w3.org/2005/Atom');
  assert.ok(kid(root, 'title').text.length > 0);
  assert.ok(RFC3339_RE.test(kid(root, 'updated').text));
  const atomEntries = kids(root, 'entry');
  assert.equal(atomEntries.length, FEED_LIMIT);
  for (const e of atomEntries) {
    assert.ok(kid(e, 'id').text.length > 0, 'entry id');
    assert.ok(kid(e, 'title').text.length > 0, 'entry title');
    const link = kid(e, 'link');
    assert.ok(link && /^https:\/\/breachbook\.org\/breach\/.+\/$/.test(link.attrs.href), 'entry link href');
    assert.ok(RFC3339_RE.test(kid(e, 'updated').text), 'entry updated is RFC 3339');
    assert.ok(RFC3339_RE.test(kid(e, 'published').text), 'entry published is RFC 3339');
    assert.ok(kid(e, 'summary').text.length > 0, 'entry summary');
  }
});

test('JSON Feed parses and every item has id, url and title', () => {
  const entries = feedEntries(site, makeBreaches(60), NOW);
  const feed = JSON.parse(renderJsonFeed(site, entries));
  assert.equal(feed.version, 'https://jsonfeed.org/version/1.1');
  assert.equal(feed.feed_url, 'https://breachbook.org/feed.json');
  assert.equal(feed.items.length, FEED_LIMIT);
  for (const item of feed.items) {
    assert.ok(typeof item.id === 'string' && item.id.length > 0, 'item id');
    assert.ok(/^https:\/\/breachbook\.org\/breach\/.+\/$/.test(item.url), 'item url');
    assert.ok(typeof item.title === 'string' && item.title.length > 0, 'item title');
    assert.ok(!Number.isNaN(Date.parse(item.date_published)), 'date_published parses');
    assert.ok(!Number.isNaN(Date.parse(item.date_modified)), 'date_modified parses');
  }
});

test('entry count and newest dates match the front page', () => {
  const breaches = makeBreaches(60);
  const entries = feedEntries(site, breaches, NOW);
  const html = renderHome({ ...baseCtx, breaches });

  // The front page's "Recent breaches" table, row by row.
  const rows = [...html.matchAll(/<tr>\n<td><a href="\/breach\/([^"]+)">[^<]*<\/a><\/td>\n<td>[^<]*<\/td>\n<td>([^<]*)<\/td>/g)];
  assert.equal(rows.length, 25);
  const feedSlugs = entries.map((e) => e.url.replace('https://breachbook.org/breach/', '').replace(/\/$/, ''));
  assert.deepEqual(feedSlugs.slice(0, rows.length), rows.map((r) => r[1]), 'feed order matches the front page');
  assert.equal(entries[0].published, rfc3339(breaches[0].first_seen_at));
  assert.ok(html.includes(`<td>${breaches[0].notification_date}</td>`), 'newest notification date on the front page');
  assert.equal(feedSlugs[0], breaches[0].slug, 'newest entry is the newest record');

  // Under the cap, every published record is in the feed.
  const few = makeBreaches(10);
  assert.equal(feedEntries(site, few, NOW).length, 10);
  assert.equal(JSON.parse(renderJsonFeed(site, feedEntries(site, few, NOW))).items.length, 10);
});

test('equal notification dates break ties by id, as the D1 export does', () => {
  const a = { ...makeBreaches(1)[0], id: 'z-id', slug: 'z-slug' };
  const b = { ...makeBreaches(1)[0], id: 'a-id', slug: 'a-slug' };
  const entries = feedEntries(site, [a, b], NOW);
  assert.deepEqual(entries.map((e) => e.id), [
    'https://breachbook.org/breach/a-slug/',
    'https://breachbook.org/breach/z-slug/',
  ]);
});

test('feed entry text is exactly what the breach page publishes', () => {
  const breaches = makeBreaches(60);
  const entries = feedEntries(site, breaches, NOW);
  for (const k of [0, 7, 3]) {
    const breach = breaches[k];
    const entry = entries[k];
    const html = renderDetail({ ...baseCtx, breach, sources });
    assert.ok(html.includes(`<title>${escapeHtml(entry.title)} — ${site.name}</title>`), 'title matches the page <title>');
    assert.ok(html.includes(`<link rel="canonical" href="${entry.url}">`), 'link matches the page canonical');
    assert.ok(
      html.includes(`<meta name="description" content="${escapeHtml(entry.summary)}">`),
      'summary matches the page meta description'
    );
    assert.equal(entry.title, breachTitle(breach));
    assert.equal(entry.summary, breachDescription(breach));
    assert.equal(entry.published, rfc3339(breach.first_seen_at));
    assert.equal(entry.updated, rfc3339(breach.updated_at));
  }
});

test('XML escaping round-trips special characters exactly', () => {
  const breach = makeBreaches(1)[0]; // O'Brien <Testing> "Quoted" & Sons
  const entries = feedEntries(site, [breach], NOW);
  const root = parseXml(renderAtom(site, entries, NOW));
  const e = kid(root, 'entry');
  assert.equal(kid(e, 'title').text, breachTitle(breach));
  assert.equal(kid(e, 'summary').text, breachDescription(breach));
  const item = JSON.parse(renderJsonFeed(site, entries)).items[0];
  assert.equal(item.title, breachTitle(breach));
  assert.equal(item.summary, breachDescription(breach));
});

test('every page head carries exactly one alternate link per feed', () => {
  const breaches = makeBreaches(3);
  const pages = [
    renderHome({ ...baseCtx, breaches }),
    renderDetail({ ...baseCtx, breach: breaches[0], sources }),
    render404(baseCtx),
  ];
  for (const html of pages) {
    const atom = html.match(/<link rel="alternate" type="application\/atom\+xml" title="BreachBook" href="https:\/\/breachbook\.org\/feed\.xml">/g) || [];
    const json = html.match(/<link rel="alternate" type="application\/feed\+json" title="BreachBook" href="https:\/\/breachbook\.org\/feed\.json">/g) || [];
    assert.equal(atom.length, 1, 'one Atom alternate link');
    assert.equal(json.length, 1, 'one JSON Feed alternate link');
    assert.ok(html.indexOf('rel="alternate"') < html.indexOf('</head>'), 'links are inside <head>');
  }
});

test('an empty record set still produces valid feeds', () => {
  const root = parseXml(renderAtom(site, [], NOW));
  assert.equal(kids(root, 'entry').length, 0);
  assert.equal(kid(root, 'updated').text, rfc3339(NOW));
  const feed = JSON.parse(renderJsonFeed(site, []));
  assert.deepEqual(feed.items, []);
});

test('rfc3339 normalizes date-only values and rejects junk', () => {
  assert.equal(rfc3339('2025-01-01'), '2025-01-01T00:00:00Z');
  assert.equal(rfc3339('2026-08-06T00:00:00.000Z'), '2026-08-06T00:00:00.000Z');
  assert.equal(rfc3339('2026-08-06T00:00:00+02:00'), '2026-08-06T00:00:00+02:00');
  assert.equal(rfc3339('not a date'), null);
  assert.equal(rfc3339(null), null);
  assert.equal(rfc3339('2025-13-40'), null);
});