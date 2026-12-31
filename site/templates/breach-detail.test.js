const test = require('node:test');
const assert = require('node:assert');
const { render } = require('./breach-detail');

const dataClasses = require('../../packages/schema/seed/data-classes.json').classes;
const dataClassMap = Object.fromEntries(dataClasses.map((c) => [c.code, c]));

const baseCtx = {
  site: { name: 'BreachBook', tagline: 'A public record of disclosed U.S. data breaches', origin: 'https://breachbook.org', language: 'en-US' },
  assets: { 'styles.css': 'styles.abc.css' },
  buildPhase: 1,
  dataClassMap,
  sourceLabels: { hhs_ocr: 'HHS OCR breach portal' },
  litigation: [],
};

const breach = {
  id: 'b1',
  slug: 'contoso-health-2025-03',
  entity_name: 'Contoso Health Network',
  sector: 'healthcare',
  notification_date: '2025-03-14',
  discovery_date: '2025-01-02',
  records_affected: 250000,
  records_affected_is_est: 0,
  breach_vector: 'hacking',
  data_classes_parsed: ['ssn', 'medical'],
  states_notified_parsed: [],
  remediation_offered_parsed: null,
};

const sources = [
  { source_type: 'hhs_ocr', source_url: 'https://ocrportal.hhs.gov/ocr/breach/breach_report.jsf', retrieved_at: '2026-08-06' },
];

function renderOne(overrides = {}, srcs = sources, domainReputation) {
  return render({ ...baseCtx, breach: { ...breach, ...overrides }, sources: srcs, domainReputation });
}

test('a California filing preserves unknown fields and uses the recipient’s letter for timing', () => {
  const html = renderOne({ data_classes_parsed: [], records_affected: null, notification_date: '2026-12-07' }, [{
    source_type: 'ca_ag',
    source_url: 'https://oag.ca.gov/ecrime/databreach/reports/example',
    document_url: 'https://oag.ca.gov/system/files/example.pdf',
    retrieved_at: '2026-12-11',
    editorial_summary: 'The public sample omits the data fields.',
    reader_guidance: 'Check your letter and enroll within 90 days of its date.',
  }]);
  assert.match(html, /Filed with California<\/th><td>December 7, 2026/);
  assert.match(html, /filing does not say how many people were affected/);
  assert.match(html, /public sample omits the data fields/);
  assert.match(html, /enroll within 90 days of its date/);
  assert.doesNotMatch(html, /out of 100|Time from discovery to notice/);
});

test('a California filing merged onto an HHS record keeps the HHS date label', () => {
  const html = renderOne({ notification_date: '2026-11-13' }, [
    ...sources,
    {
      source_type: 'ca_ag',
      source_url: 'https://oag.ca.gov/ecrime/databreach/reports/example',
      document_url: 'https://oag.ca.gov/system/files/example.pdf',
      retrieved_at: '2026-12-16',
      editorial_summary: 'The California sample describes the same incident.',
      reader_guidance: 'Check your own letter.',
    },
  ]);
  assert.match(html, /Reported<\/th><td>November 13, 2026/);
  assert.doesNotMatch(html, /Filed with California/);
  assert.match(html, /Check your own letter\./);
});

test('answers the visit first, then the detail, then the sources', () => {
  const html = renderOne();
  const order = [
    '<h1>Contoso Health Network data breach</h1>',
    'reported a data breach affecting 250,000 people to the U.S. Department of Health and Human Services on March 14, 2025.',
    '<h2>Key facts</h2>',
    'class="button" href="/guides/after-a-data-breach/"',
    '<h2>What was exposed</h2>',
    '<h2>Severity score</h2>',
    '<h2>Sources</h2>',
  ];
  let last = -1;
  for (const piece of order) {
    const at = html.indexOf(piece);
    assert.ok(at > -1, `missing: ${piece}`);
    assert.ok(at > last, `out of order: ${piece}`);
    last = at;
  }
  assert.ok(html.indexOf('corrections-link') > html.indexOf('<h2>Sources</h2>'));
});

const withFacts = (facts) => [{ ...sources[0], facts }];

test('the federal row is shown as filed: state, type, cause, location, associate and summary', () => {
  const html = renderOne({ breach_vector: null, breach_type: 'Unauthorized Access/Disclosure' }, withFacts({
    state: 'GA',
    entity_type: 'Business Associate',
    breach_type: 'Unauthorized Access/Disclosure',
    location: 'Paper/Films',
    associate_label: 'Business associate involved',
    associate_present: 'Yes',
    summary: 'A mailing error exposed <names> & addresses.\nOCR obtained assurances.',
  }));
  assert.match(html, /Organization located in<\/th><td>Georgia/);
  assert.match(html, /Business associate \(a company that handles health information/);
  assert.match(html, /Cause<\/th><td>Unauthorized access\/disclosure/i);
  assert.match(html, /Paper\/Films/);
  assert.match(html, /Business associate involved<\/th><td>Yes/);
  assert.match(html, /<blockquote[^>]*><p>A mailing error exposed &lt;names&gt; &amp; addresses\.<\/p><p>OCR obtained assurances\.<\/p><\/blockquote>/);
  // The state is the organization's own, and must never be offered as the
  // states whose residents were notified.
  assert.doesNotMatch(html, /<h2>States notified<\/h2>/);
});

test('no government summary section appears when the government has not written one', () => {
  assert.doesNotMatch(renderOne({}, withFacts({ state: 'MN', summary: null })), /government-summary/);
});

test('other filings by the same organization are listed as separate filings', () => {
  const html = render({
    ...baseCtx, breach, sources,
    otherReports: [{ slug: 'contoso-health-2022-07', notification_date: '2022-07-07', records_affected: 1262 }],
  });
  assert.match(html, /href="\/breach\/contoso-health-2022-07\/">July 7, 2022<\/a>, 1,262 people/);
  assert.match(html, /Each is a separate filing/);
});

test('severity is shown with its component breakdown and rubric version, never bare', () => {
  const html = renderOne();
  // ssn 30 + medical 22 = 52; 250k -> 9; 71-day lag -> 3.
  // Remediation contributes 0, not 10: HHS does not report it, and rubric v1.1
  // does not penalize an entity for a gap in the government record.
  assert.match(html, /64 out of 100/);
  assert.match(html, /rubric v1\.1/);
  assert.match(html, /sev-64/);
  assert.match(html, /not reported by this source/);
  assert.match(html, /Data classes exposed/);
  assert.match(html, /Notification lag/);
  assert.match(html, /Time from discovery to notice<\/th><td>71 days/);
});

test('no score is shown when two of its parts are unknown, only a size label', () => {
  // What every record known only from HHS looks like: no discovery date and no
  // word on help offered. The number would measure size and nothing else.
  const html = renderOne({ discovery_date: null, records_affected: 192700000 });
  assert.doesNotMatch(html, /out of 100/);
  assert.match(html, /Size: /);
  assert.match(html, /\/severity\/#when-a-score-is-shown/);
});

test('people affected is formatted, and estimates are marked', () => {
  assert.match(renderOne(), /People affected<\/th><td>250,000<\/td>/);
  assert.match(renderOne({ records_affected_is_est: 1 }), /250,000 \(estimated\)/);
  assert.match(renderOne({ records_affected: null }), /does not say how many people were affected/);
});

test('undisclosed fields say so rather than rendering blank or fabricating', () => {
  const html = renderOne({ discovery_date: null, breach_start_date: null });
  assert.match(html, /The government record does not state [^.]*when the breach was discovered/);
  assert.ok(!html.includes('undefined'));
  assert.ok(!html.includes('NaN'));
  assert.ok(!html.includes('null<'));
});

test('missing remediation is reported as absent from the record, not as none offered', () => {
  const html = renderOne();
  assert.match(html, /does not state [^.]*whether credit monitoring or other help was offered/);
  assert.match(html, /a gap in the record, not a finding that there was none/);
});

test('a record with a government summary does not claim the record is silent', () => {
  const html = renderOne({ discovery_date: null }, [
    { ...sources[0], facts: { summary: 'The CE provided complimentary credit monitoring services.' } },
  ]);
  assert.doesNotMatch(html, /The government record does not state/);
  assert.match(html, /no separate entry here for [^.]*whether credit monitoring or other help was offered/);
});

test('source block renders with a single source and shows retrieval date', () => {
  const html = renderOne();
  assert.match(html, /class="citations"/);
  assert.match(html, /HHS OCR breach portal/);
  assert.match(html, /retrieved August 6, 2026/);
});

test('data classes show permanence labels', () => {
  const html = renderOne();
  assert.match(html, /Social Security number/);
  assert.match(html, /permanent/);
});

test('links to sector hub and year archive use trailing slashes', () => {
  const html = renderOne();
  assert.match(html, /href="\/sector\/healthcare\/"/);
  assert.match(html, /href="\/breaches\/2025\/"/);
});

// The per-record advice pages repeated one guide about 8,000 times. Records now
// link to the guide itself.
test('a record links to the general guide, not to its own advice page', () => {
  const html = renderOne();
  assert.match(html, /href="\/guides\/after-a-data-breach\/"/);
  assert.doesNotMatch(html, /\/what-to-do\//);
});

test('entity names with HTML metacharacters are escaped', () => {
  const html = renderOne({ entity_name: 'Evil <script>alert(1)</script> & Co' });
  assert.ok(!html.includes('<script>alert'));
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&amp; Co/);
});

test('historical domain reputation is never rendered', () => {
  const rep = {
    fetchedAt: '2026-09-13T00:00:00Z',
    domains: { 'changehealthcare.com': { reputation: 0, malicious: 0, suspicious: 0, harmless: 58, undetected: 31, fetchedAt: '2026-09-13T00:00:00Z' } },
    entities: { 'change healthcare': 'changehealthcare.com' },
  };
  // The artifact keys entities by normalized (trimmed, lowercased) entity_name,
  // so the covered case must render a record whose entity is in that map.
  const coveredEntity = { entity_name: 'Change Healthcare' };
  const covered = renderOne(coveredEntity, sources, rep);
  assert.match(covered, /domain reputation checks are unavailable/);
  assert.doesNotMatch(covered, /Entity domain reputation/i);
  assert.doesNotMatch(covered, /virustotal\.com|harmless|undetected|engines currently flag/i);
  const flagged = { ...rep, domains: { ...rep.domains, 'changehealthcare.com': { ...rep.domains['changehealthcare.com'], malicious: 3 } } };
  assert.equal(renderOne(coveredEntity, sources, flagged), covered);
  // An entity outside the artifact renders no block and no invented data.
  const uncovered = renderOne({ entity_name: 'Unmapped Regional Clinic' }, sources, rep);
  assert.doesNotMatch(uncovered, /Entity domain reputation/);
});

test('several reports filed on one day are all listed, and the headline says which one it is', () => {
  const html = renderOne({ entity_name: 'Alvaria, Inc.', records_affected: 4456 }, withFacts({
    state: 'MA', other_filings: [{ people: 1389, state: 'MA' }, { people: 507, state: null }],
  }));
  assert.match(html, /Alvaria, Inc\. filed 3 data breach reports with the U\.S\. Department[^<]*The largest covers 4,456 people\./);
  assert.match(html, /4,456 in the largest of 3 reports filed that day/);
  assert.match(html, /All 3 reports filed that day/);
  assert.match(html, /<li>507 people<\/li>/);
  assert.match(html, /Together the reports list 6,352 people/);
});

test('short answer leads distinguish filed figures from calculated severity', () => {
  const html = renderOne({ entity_name: 'Acme' }, [{
    source_type: 'ca_ag',
    source_url: 'https://example.test/synthetic-filing',
    retrieved_at: '2026-12-11',
  }]);
  assert.match(html, /64 out of 100/);
  assert.doesNotMatch(html, /Every figure on this page comes directly from the cited government filing/);
  assert.match(html, /Reported figures are attributed to the cited source; calculated values are labeled separately/);
});
