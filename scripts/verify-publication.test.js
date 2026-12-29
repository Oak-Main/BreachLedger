'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {complete, verifyCopies} = require('./verify-publication');
test('D1 pagination rejects missing, duplicate or private rows before build', () => {
  const rows = {breaches:[{id:1},{id:2}],sources:[{id:3}],litigation:[]};
  const counts = {breaches:2,sources:1,litigation:0};
  complete(rows,counts);
  for (const name of Object.keys(counts))
    assert.throws(() => complete(rows,{...counts,[name]:counts[name]+1}), /partial export/);
  assert.throws(() => complete({...rows,breaches:[{id:1},{id:1}]},counts),/duplicate/);
  assert.throws(() => complete({...rows,sources:[{id:3,raw_payload:{}}]},counts),/private/);
  assert.throws(() => complete({...rows,sources:[]},{...counts,sources:0}),/empty/);
});
test('incomplete or cross-site bundles fail before upload', () => {
  assert.throws(()=>verifyCopies([{key:'other.example/index.md',value:'test'}],()=>''), /assert/i);
  assert.throws(()=>verifyCopies([],()=> 'home'), /index.md/);
});

test('an indexed sitemap must use the configured origin and local, distinct shards', () => {
  const {detailSlugs} = require('./verify-publication');
  const origin = 'https://example.test';
  const loc = p => '<loc>' + origin + '/' + p + '</loc>';
  const index = names => '<sitemapindex>' + names.map(loc).join('') + '</sitemapindex>';
  const files = {
    'sitemap.xml': index(['sitemap-1.xml','sitemap-2.xml']),
    'sitemap-1.xml': '<urlset>' + loc('breach/first/') + loc('breach/first/what-to-do/') + '</urlset>',
    'sitemap-2.xml': '<urlset>' + loc('breach/second') + '</urlset>',
  };
  const read = name => files[name];
  assert.deepEqual(detailSlugs(read, origin), ['first','second']);
  assert.throws(() => detailSlugs(read, 'https://other.example'), /unexpected sitemap origin/);
  for (const names of [['../unrelated.xml'], ['sitemap-1.xml','sitemap-1.xml'], []]) {
    files['sitemap.xml'] = index(names);
    assert.throws(() => detailSlugs(read, origin));
  }
});
