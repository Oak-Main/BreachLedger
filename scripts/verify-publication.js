'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { publishableBreaches } = require('../site/build');

function complete(rows, counts) {
  for (const name of ['breaches', 'sources', 'litigation']) {
    const ids = rows[name].map(r => r.id);
    assert.equal(ids.length, counts[name], 'partial export: ' + name);
    assert.ok(ids.every(id => id != null && id !== ''), 'missing id: ' + name);
    assert.equal(new Set(ids).size, ids.length, 'duplicate id: ' + name);
  }
  assert.ok(rows.breaches.length && rows.sources.length, 'empty D1 export');
  assert.ok(rows.sources.every(s => !Object.hasOwn(s, 'raw_payload')), 'private payload');
}

function verifyCopies(rows, read) {
  const prefix = 'breachbook.org/';
  const copies = new Map();
  for (const {key, value} of rows) {
    assert.ok(key.startsWith(prefix) && typeof value === 'string' && value.trim());
    const p = key.slice(prefix.length);
    assert.match(p, /^(?:[a-z0-9-]+\/)*[a-z0-9-]+\.md$|^llms\.txt$/);
    assert.ok(!copies.has(p), 'duplicate mirror');
    copies.set(p, value);
  }
  const expected = new Set(['llms.txt']);
  // Preserve all existing canonical pages and their aliases.
  for (const key of ['index','guides/after-a-data-breach','sources','severity','corrections',
    'rights','about','privacy','rights/ca','rights/ny','rights/tx','rights/ct','rights/ak','rights/me']) {
    const p = key + '.md', alias = 'aeo/' + key.replaceAll('/', '-') + '.md';
    expected.add(p);
    expected.add(alias);
    assert.equal(copies.get(p), read(p), p);
    assert.equal(copies.get(alias), copies.get(p), alias);
  }
  assert.deepEqual(new Set(copies.keys()), expected);
  assert.equal(copies.get('llms.txt'), read('llms.txt'));
  for (const p of ['privacy.md','privacy/index.html']) {
    assert.match(read(p), /Earlier versions/);
    assert.match(read(p), /VirusTotal/);
  }
  const scan = read('scan/index.html');
  assert.match(scan,/Link and file scanning unavailable/);
  assert.match(scan,/noindex/);
  assert.doesNotMatch(scan,/<input\b|<form\b/i);
  for (const v of copies.values()) assert.doesNotMatch(v, forbidden);
}

const forbidden = /virustotal\.com\/api|ingest\.oakandmain|\/scan\/(?:file|url|analysis)|domain-reputation|\d+ of \d+ engines/i;
function detailSlugs(read, origin) {
  const root = read('sitemap.xml');
  const locations = xml => [...xml.matchAll(/<loc>([^<>]+)<\/loc>/g)].map(m => {
    assert.ok(m[1].startsWith(origin + '/'), 'unexpected sitemap origin');
    return m[1].slice(origin.length + 1);
  });
  let sets = [root];
  if (root.includes('<sitemapindex')) {
    const names = locations(root);
    assert.ok(names.length && names.length === new Set(names).size, 'invalid sitemap index');
    sets = names.map(name => {
      assert.match(name, /^sitemap-[1-9][0-9]*\.xml$/);
      const shard = read(name);
      assert.ok(shard.includes('<urlset'), 'missing sitemap shard');
      return shard;
    });
  }
  return sets.flatMap(locations).map(p => /^breach\/([^/]+)\/?$/.exec(p)?.[1]).filter(Boolean);
}

function release(input, dist, bundle) {
  const read = file => fs.readFileSync(path.join(dist, file),'utf8');
  const data = key => JSON.parse(fs.readFileSync(path.join(input,key+'.json'),'utf8'));
  const byId = new Map();
  for (const s of data('sources')) {
    if (!byId.has(s.breach_id)) byId.set(s.breach_id, []);
    byId.get(s.breach_id).push(s);
  }
  const published = publishableBreaches(data('breaches'), byId);
  const slugs = new Set(published.map(b => b.slug));
  // Validate against the complete export, including legitimate corrections.
  assert.ok(slugs.size > 0 && slugs.size === published.length, 'unexpected record loss');
  const routes = detailSlugs(read, require('../ue.config').site.origin);
  assert.equal(routes.length, slugs.size);
  assert.deepEqual(new Set(routes), slugs);
  const rendered = new Set();
  for (const rel of fs.readdirSync(dist,{recursive:true})) {
    if (!/\.(?:html|json|js|xml|md|txt)$/i.test(rel)) continue;
    const p = rel.split(path.sep).join('/');
    const match = /^breach\/([^/]+)\/index\.html$/.exec(p);
    if (match) rendered.add(match[1]);
    if (forbidden.test(read(p))) throw new Error('Held scanner content in ' + p);
  }
  assert.deepEqual(rendered, slugs);
  verifyCopies(JSON.parse(fs.readFileSync(bundle,'utf8')), read);
  console.log('Verified', slugs.size, 'published records, sitemap, scanner hold and site-specific copies');
}

module.exports = { detailSlugs, complete, verifyCopies, release };
if (require.main === module) release('site/data','dist',process.argv[2]);
