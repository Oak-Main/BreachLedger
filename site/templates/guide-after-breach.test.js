const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { render, BY_LETTER } = require('./guide-after-breach');
const { site } = require('../../ue.config');

const DIR = path.join(__dirname, '..', '..', 'packages', 'schema', 'seed', 'remediation-modules');
const remediationModules = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')));
const html = render({ site, assets: {}, remediationModules });

test('every module the guide names exists and is shown with its agency source', () => {
  for (const slug of new Set(BY_LETTER.flatMap(([, slugs]) => slugs))) {
    const module = remediationModules.find((m) => m.slug === slug);
    assert.ok(module, `the guide names a missing module: ${slug}`);
    assert.ok(html.includes(module.source_url), `${slug} is shown without its source`);
  }
});

test('a missing module fails the build rather than leaving a hole in the guide', () => {
  assert.throws(() => render({ site, assets: {}, remediationModules: [] }));
});

test('gives no legal advice and does not say the reader was affected', () => {
  const lower = html.toLowerCase();
  for (const banned of ['you should ', 'you are entitled to', 'we can file for you', 'you were affected']) {
    assert.ok(!lower.includes(banned), `banned wording: ${banned}`);
  }
});

test('carries the freeze numbers confirmed on each bureau\'s own page, and not the retired ones', () => {
  for (const n of ['888-298-0045', '888-397-3742', '800-916-8800']) assert.ok(html.includes(n), n);
  for (const n of ['800-685-1111', '888-909-8872']) assert.ok(!html.includes(n), n);
});
