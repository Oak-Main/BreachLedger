// Home page template (/). Untested before round 3.
//
// Pinned here: the lookup works without a script, California notices cannot
// crowd out federal reports, coverage limits are stated in plain words, and
// nothing about the record is typed in by hand.

const test = require('node:test');
const assert = require('node:assert/strict');

const { render } = require('./home');
const { site } = require('../../ue.config');

const ctx = (over = {}) => ({ site, breaches: [], litigation: [], assets: {}, ...over });

const breach = (over = {}) => ({
  slug: 'acme-corp-2026-01',
  entity_name: 'Acme Corp',
  sector: 'healthcare',
  notification_date: '2026-01-15',
  records_affected: 1000,
  severity_score: 40,
  ...over,
});

const litigation = (over = {}) => ({
  case_name: 'In re Acme Data Litigation',
  claim_deadline: '2026-06-30',
  official_claim_url: 'https://example-claims.test/acme',
  administrator_name: 'Acme Settlement Admin',
  ...over,
});

test('the home page renders an empty state rather than an empty table', () => {
  const html = render(ctx());
  assert.match(html, /No breach records are published yet\./);
  assert.doesNotMatch(html, /<tbody>/);
});

test('the lookup is the first thing on the page and sends nothing typed anywhere', () => {
  const html = render(ctx({ breaches: [breach()] }));
  assert.ok(html.indexOf('type="search"') < html.indexOf('<table'), 'the lookup comes before any list');
  const input = /<input[^>]*type="search"[^>]*>/.exec(html)[0];
  assert.doesNotMatch(input, /\sname=/, 'a named field would put the typed words in the address');
});

test('federal reports and California notices are listed apart, newest first and capped', () => {
  const day = (i) => `2026-01-${String(28 - i).padStart(2, '0')}`;
  const federal = Array.from({ length: 12 }, (_, i) =>
    breach({ slug: `f-${i}`, entity_name: `Federal ${i}`, notification_date: day(i), records_affected: null, source_types: ['hhs_ocr'] }));
  const california = Array.from({ length: 12 }, (_, i) =>
    breach({ slug: `c-${i}`, entity_name: `Calif ${i}`, notification_date: `2026-12-${String(28 - i).padStart(2, '0')}`, records_affected: null, source_types: ['ca_ag'] }));
  const html = render(ctx({ breaches: [...california, ...federal] }));
  const slugs = [...html.matchAll(/href="\/breach\/([^"\/]+)\/"/g)].map((m) => m[1]);
  assert.deepEqual(slugs, [
    ...Array.from({ length: 8 }, (_, i) => `f-${i}`),
    ...Array.from({ length: 6 }, (_, i) => `c-${i}`),
  ]);
});

test('every year and sector on the record can be reached from the front page', () => {
  const html = render(ctx({ breaches: [breach(), breach({ slug: 'old', notification_date: '2011-05-05', sector: 'financial' })] }));
  for (const href of ['/breaches/2026/', '/breaches/2011/', '/sector/healthcare/', '/sector/financial/']) {
    assert.ok(html.includes(`href="${href}"`), `no link to ${href}`);
  }
});

test('the largest breaches are ranked by people affected', () => {
  const html = render(ctx({ breaches: [breach({ slug: 'small' }), breach({ slug: 'big', records_affected: 9000000 })] }));
  const section = html.slice(html.indexOf('id="largest-breaches"'));
  assert.ok(section.indexOf('/breach/big/') < section.indexOf('/breach/small/'));
});

test('the capped list is the newest 25, not the first 25 of the input', () => {
  const breaches = [
    breach({ slug: 'newest', entity_name: 'Newest Co', notification_date: '2026-09-09' }),
    ...Array.from({ length: 30 }, (_, i) =>
      breach({ slug: `old-${i}`, entity_name: `Old ${i}`, notification_date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}` })
    ),
  ];
  const html = render(ctx({ breaches }));
  assert.match(html, /Newest Co/);
  assert.doesNotMatch(html, /Old 29/);
});

test('a disclosed record count is formatted, and an estimated one is marked', () => {
  const html = render(
    ctx({
      breaches: [
        breach({ slug: 'exact', entity_name: 'Exact Co', records_affected: 1234567 }),
        breach({ slug: 'est', entity_name: 'Est Co', records_affected: 500, records_affected_is_est: true }),
      ],
    })
  );
  assert.match(html, /1,234,567/);
  assert.doesNotMatch(html, /1,234,567 \(est\.\)/, 'an exact count must not be marked estimated');
  assert.match(html, /500 \(est\.\)/);
});

test('an undisclosed record count says so, and an undisclosed score is left blank', () => {
  const html = render(ctx({ breaches: [breach({ records_affected: null, severity_score: null })] }));
  assert.match(html, /not disclosed/);
  assert.doesNotMatch(html, /null/, 'a null value must never be printed');
});

test('only settlements that are genuinely open are listed', () => {
  const html = render(
    ctx({
      litigation: [
        litigation({ case_name: 'Open Case' }),
        // Missing one of the two fields that make a claim actionable: neither
        // may be advertised as open.
        litigation({ case_name: 'No Deadline', claim_deadline: null }),
        litigation({ case_name: 'No URL', official_claim_url: null }),
      ],
    })
  );
  assert.match(html, /Open Case/);
  assert.doesNotMatch(html, /No Deadline/);
  assert.doesNotMatch(html, /No URL/);
});

test('a settlements section appears only when one is open', () => {
  const html = render(ctx({ litigation: [litigation({ claim_deadline: null })] }));
  assert.doesNotMatch(html, /id="open-settlements"/);
});

test('coverage limits are stated in words a visitor can act on', () => {
  const html = render(ctx({ breaches: [breach()] }));
  assert.match(html, /a missing company does not mean it had no breach/);
});

test('a hostile entity name is escaped, not injected', () => {
  const html = render(ctx({ breaches: [breach({ entity_name: '<script>alert(1)</script>' })] }));
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('the front page is the canonical root and describes the record once', () => {
  const html = render(ctx({ breaches: [breach()] }));
  assert.match(html, /<link rel="canonical" href="https:\/\/breachbook\.org\/">/);
  assert.match(html, /<title>BreachBook — A public record of disclosed U\.S\. data breaches<\/title>/);
  assert.equal((html.match(/<link rel="canonical"/g) || []).length, 1, 'exactly one canonical URL');
});

test('the freshness stamp follows the records, and no Part 2 count is typed in', () => {
  const html = render(ctx({ lastRecordUpdate: '2026-12-23' }));
  assert.match(html, /Last updated: 2026-12-23/);
  assert.doesNotMatch(html, /0 records posted/);
});

test('published application metadata describes the record and no retired scanner', () => {
  for (const breaches of [[], [breach()]]) {
    const html = render(ctx({ breaches }));
    const entries = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
      .flatMap(([, text]) => { const obj = JSON.parse(text); return obj['@graph'] || obj; });
    const app = entries.find(row => row['@type'] === 'WebApplication');
    assert.ok(app);
    assert.match(app.description, /breach record/i);
    assert.doesNotMatch(JSON.stringify(entries), /scanner|virustotal|file scanning|scan a link/i);
  }
});
