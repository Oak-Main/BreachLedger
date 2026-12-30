// About / publisher identity: /about
//
// Exists for accountability rather than marketing. This site publishes breach
// records, exposure of Social Security and medical data, and statutory
// deadlines — content Google's own guidelines class as YMYL — where a named,
// contactable publisher is part of what makes the record credible. The page
// also carries the Organization structured data that identifies the publisher
// to a crawler.

const { page } = require('./layout');
const { renderMarkdownSections } = require('./markdown');
const { publisher, breadcrumbList } = require('./structured-data');

function render(ctx) {
  const { site, docs } = ctx;
  const sections = renderMarkdownSections(docs.about || '## Who publishes this\n\nPublisher information is not available.', {
    tableCaptions: true,
    skipH1: true,
  });
  const content = `
<article id="about-breachbook" class="doc">
<header class="aeo-header">
<h1>About BreachBook</h1>
<p class="aeo-updated">Last updated: 2026-12-24 &mdash; Publisher of record: Oak and Main Developers LLC (California).</p>
<p class="aeo-bluf" data-aeo-answer="true">BreachBook is a structured public record of disclosed U.S. data breaches compiled and published by Oak and Main Developers LLC, a California limited liability company. Every published breach record traces directly to an official government or court filing, carries a reproducible severity score, and enforces build-blocking editorial and privacy guards.</p>
<aside class="aeo-key-facts" aria-label="Key facts">
<h2>Key facts</h2>
<ul>
<li>Publisher of record: Oak and Main Developers LLC; corrections go to <a href="mailto:corrections@breachbook.org">corrections@breachbook.org</a>.</li>
<li>Coverage boundaries and live versus planned feeds are published in <a href="/sources/">Sources and methodology</a>.</li>
<li>Scoring math is versioned and reproducible at <a href="/severity/">Severity rubric v1.1</a>.</li>
<li>BreachBook is not a law firm, never processes settlement claims, and refers personal email checks to <a href="https://haveibeenpwned.com/">Have I Been Pwned</a>.</li>
</ul>
</aside>
</header>
${sections}
</article>`;
  return page({
    site,
    assets: ctx.assets,
    structuredData: [
      publisher(site),
      breadcrumbList(site.origin, [{ name: 'Record', path: '/' }, { name: 'About' }]),
    ],
    route: '/about',
    title: 'About',
    description:
      'BreachBook is published by Oak and Main Developers LLC, a California limited liability company: who compiles this record, what it is and is not, the editorial standards it is built to, and how to reach us.',
    content,
  });
}

module.exports = { render };
