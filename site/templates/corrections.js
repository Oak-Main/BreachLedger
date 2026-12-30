const { page } = require('./layout');
const { renderMarkdownSections } = require('./markdown');
const { breadcrumbList, publisher, faqPage } = require('./structured-data');

const CORRECTIONS_FAQS = [
  {
    question: 'How does BreachBook handle factual errors or retractions in published breach records?',
    answer:
      'BreachBook corrects errors openly and never silently edits or deletes a published record. When a factual error is confirmed against a government or court filing, the record is updated, marked corrected, and logged publicly with the date, exact field change, and documentary reason. Unfounded entries are marked retracted and logged permanently.',
  },
  {
    question: 'How can an organization or reader report an error on BreachBook?',
    answer:
      'Send the page URL and a citation to the supporting government or court document to corrections@breachbook.org, or open a public issue in the project repository on GitHub. Reports carrying a primary government or court citation are actioned fastest because every correction must meet the same sourcing standard as the original record.',
  },
];

function render(ctx) {
  const { site, docs } = ctx;
  const sections = renderMarkdownSections(docs.corrections || '## Policy\n\nNo corrections have been issued.', {
    tableCaptions: true,
    skipH1: true,
  });
  const content = `
<article id="corrections-policy" class="doc">
<header class="aeo-header">
<h1>Corrections</h1>
<p class="aeo-updated">Last updated: 2026-12-24 &mdash; Public correction log maintained with zero silent edits and zero record deletions.</p>
<p class="aeo-bluf" data-aeo-answer="true">BreachBook corrects factual errors openly and logs every post-publication change with its date, affected record, and documentary justification. Published records are never silently altered or deleted; amended entries are labeled corrected and unfounded entries are labeled retracted so every change remains auditable against primary government or court filings.</p>
<aside class="aeo-key-facts" aria-label="Key facts">
<h2>Key facts</h2>
<ul>
<li>Error reports and source disputes can be emailed directly to <a href="mailto:corrections@breachbook.org">corrections@breachbook.org</a> with the affected BreachBook URL and primary citation.</li>
<li>Public correction requests can also be opened as an issue at <a href="https://github.com/kevynsgrin-a11y/BreachLedger/issues/new">github.com/kevynsgrin-a11y/BreachLedger</a>.</li>
<li>Every correction must trace to an official agency or court record under the standards documented in <a href="/sources/">Sources and methodology</a>.</li>
<li>BreachBook is published by Oak and Main Developers LLC; publisher contact details appear on the <a href="/about/">About page</a>.</li>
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
      breadcrumbList(site.origin, [{ name: 'Record', path: '/' }, { name: 'Corrections' }]),
      faqPage(CORRECTIONS_FAQS),
    ],
    route: '/corrections',
    title: 'Corrections',
    description: 'Corrections policy and the log of every correction issued, with the date and what changed.',
    content,
  });
}

module.exports = { render };
