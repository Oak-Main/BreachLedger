import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { runAeoGeoLint } from '../scripts/aeo-geo-lint.mjs';
import {
  enrichStaticBuildWithSymbioticGeo,
} from '../scripts/build-symbiotic-geo.mjs';
// Portable rollout regressions. Exercise the public builder and linter, including vendored pairs.
function rolloutFixture(t, body = '', extra = {}) {
  const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'symbiotic-rollout-'));
  t.after(() => fs.rmSync(workspaceDir, { recursive: true, force: true }));
  const distDir = path.join(workspaceDir, 'dist');
  fs.mkdirSync(distDir);
  const file = path.join(distDir, 'index.html');
  const html = '<html><head><title>Audit</title></head><body><main>' + body + '</main></body></html>';
  fs.writeFileSync(file, html);
  const opts = {
    domainId: 'dom_audit', canonicalOrigin: 'https://www.audit.test',
    vertical: 'EDITORIAL_GUIDE', dateModifiedUtc: '2026-12-01T00:00:00Z',
  };
  const built = enrichStaticBuildWithSymbioticGeo({ ...opts, distDir, ...extra });
  const lint = (overrides = {}) => runAeoGeoLint({
    ...opts, workspaceDir, reportOut: null, nowMs: Date.parse('2026-12-31T00:00:00Z'), ...overrides,
  }).findings;
  const keyError = (overrides) => lint(overrides).some(
    (f) => f.rule_code === 'AGL-002' && f.observed_fact.includes('IndexNow'),
  );
  const provenanceError = () => lint().some(
    (f) => f.rule_code === 'AGL-005' && /provenance/i.test(f.observed_fact),
  );
  const facts = JSON.parse(fs.readFileSync(path.join(distDir, 'data/page-facts.json'), 'utf8')).pages[0];
  return { distDir, file, html, key: built.indexnow_key, keyError, provenanceError, facts };
}

test('AGL-002 requires exact, case-sensitive trimmed contents in discovery and explicit modes', (t) => {
  const { key, distDir, keyError } = rolloutFixture(t, '', { indexNowKey: 'AbCd0123456789ef' });
  const file = path.join(distDir, key + '.txt');
  for (const value of ['unrelated-long-content', key.toLowerCase(), key + '\nextra', ' ', key + '0']) {
    fs.writeFileSync(file, value);
    assert.equal(keyError(), true);
    assert.equal(keyError({ indexNowKeyFilename: key + '.txt' }), true);
  }
  fs.writeFileSync(file, ' \t' + key + '\r\n');
  assert.equal(keyError(), false);
  assert.equal(keyError({ indexNowKeyFilename: key + '.txt' }), false);
});

test('builder rejects invalid overrides before writing any verification file', (t) => {
  assert.throws(() => rolloutFixture(t, '', { indexNowKey: 'invalid-override' }), /Invalid IndexNow/);
});

test('AGL-002 skips wrong candidates but a different valid file cannot satisfy a pin', (t) => {
  const { key, distDir, keyError } = rolloutFixture(t);
  const wrong = '0000000000000000.txt';
  fs.writeFileSync(path.join(distDir, wrong), key);
  assert.equal(keyError(), false);
  assert.equal(keyError({ indexNowKeyFilename: wrong }), true);
  fs.unlinkSync(path.join(distDir, key + '.txt'));
  fs.writeFileSync(path.join(distDir, 'not-a-key.txt'), 'not-a-key');
  assert.equal(keyError(), true);
  assert.equal(keyError({ indexNowKeyFilename: 'not-a-key.txt' }), true);
});

test('AGL-002 retains manifest-only edge delivery and rejects conflicting local content', (t) => {
  const { key, distDir, keyError } = rolloutFixture(t);
  const name = key + '.txt';
  const edge = { deliveryMode: 'EDGE_INJECTED', edgeManifest: { indexnow_key_filename: name } };
  fs.writeFileSync(path.join(distDir, name), 'wrong-key-contents');
  assert.equal(keyError(edge), true);
  fs.unlinkSync(path.join(distDir, name));
  assert.equal(keyError(edge), false);
  assert.equal(keyError({ ...edge, edgeManifest: { indexnow_route: '/' + name } }), false);
  assert.equal(keyError(), true);
});

test('explicit sources only, identical deduplicated inputs to facts and generated graph', (t) => {
  const a = 'https://source.test/data';
  const b = 'https://agency.test/guide';
  const { facts, file, provenanceError } = rolloutFixture(t, `
    <a href="https://noise.test/social">Social</a>
    <aside data-geo-provenance><p><a href="${a}">Source A</a></p>
      <a href="${a}">Again</a><a href="https://audit.test/">Self</a>
      <a href="https://www.audit.test:443/">Self</a><a href="https://cdn.audit.test/">CDN</a>
      <a href="https://bad host/">Invalid</a><a href="http://noise.test">HTTP</a>
      <a href="//noise.test">Relative</a><a hidden href="https://noise.test/">Hidden</a>
      <a rel="external nofollow" href="https://noise.test/paid">Paid</a>
      <a rel="sponsored" href="https://noise.test/shop">Shop</a>
      <nav><a href="https://noise.test/nav">Menu</a></nav></aside>
    <header data-geo-provenance><a href="https://noise.test/top">Top</a></header>
    <footer data-geo-provenance><a href="https://noise.test/footer">Partner</a></footer>
    <a data-geo-provenance href="https://direct.test/">Direct</a>`,
    { defaultCitations: [b, b, 'https://audit.test/', 'https://bad host', 'https://user@noise.test/'] });
  const expected = [b, a, 'https://direct.test/'];
  assert.deepEqual(facts.citations, expected);
  const raw = fs.readFileSync(file, 'utf8');
  const graph = JSON.parse(raw.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1])['@graph'];
  const primary = graph.find((e) => e.citation);
  assert.deepEqual(primary.citation, expected);
  assert.deepEqual(primary.isBasedOn, expected);
  assert.equal(provenanceError(), false);
});

test('navigation alone supplies neither machine citations nor AGL-005 provenance', (t) => {
  const { facts, file, provenanceError } = rolloutFixture(t, `
    <nav><a href="https://noise.test/">Read more</a></nav>
    <div role="navigation" data-geo-provenance><a href="https://noise.test/">More</a></div>
    <template data-geo-provenance><a href="https://noise.test/">More</a></template>
    <aside aria-hidden="true" data-geo-provenance><a href="https://noise.test/">More</a></aside>`);
  assert.deepEqual(facts.citations, []);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /"(citation|isBasedOn)":/);
  assert.equal(provenanceError(), true);
});

test('AGL-005 rejects self references and preserves explicit external JSON-LD evidence', (t) => {
  const entity = (url) => '<script type="application/ld+json">' +
    JSON.stringify({ '@type': 'Article', isBasedOn: { url } }) + '</script>';
  assert.equal(rolloutFixture(t, entity('https://audit.test./')).provenanceError(), true);
  assert.equal(rolloutFixture(t, entity('https://external.test/')).provenanceError(), false);
  const { file } = rolloutFixture(t, entity('https://external.test/'), {
    defaultCitations: ['https://default.test/'],
  });
  assert.match(fs.readFileSync(file, 'utf8'), /"isBasedOn":\{"url":"https:\/\/external.test\/"\}/);
});

