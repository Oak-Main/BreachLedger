const { page } = require('./layout');
const { escapeHtml, renderMarkdownSections } = require('./markdown');
const { fmtDate } = require('./format');
const { breadcrumbList, publisher, faqPage } = require('./structured-data');

const SOURCES_FAQS = [
  {
    question: 'Which breach reporting feeds are currently verified and live on BreachBook?',
    answer:
      'Live sources are the HHS Office for Civil Rights HIPAA Breach Portal (checked daily at 06:00 UTC), the HHS OCR 42 CFR Part 2 Breach Report (checked daily at 06:00 UTC), and selected manually reviewed California Attorney General breach notices. Maine, Washington, and Texas AG feeds, SEC EDGAR Form 8-K Item 1.05 filings, and CourtListener REST API v4 dockets are pending and not yet fetch-verified.',
  },
  {
    question: 'Why does BreachBook omit discovery dates or remediation offered on HHS-sourced records?',
    answer:
      'The HHS Office for Civil Rights breach portal does not publish a discovery date, breach start or end date, remediation offered, or the set of states notified. BreachBook leaves those fields blank on HHS-only records rather than assuming values, and rubric v1.1 scores unreported components as 0 and flags them as not assessable.',
  },
];

function render(ctx) {
  const { site, docs, coverage = {} } = ctx;
  const through = fmtDate(coverage.california_reviewed_through) || 'the date shown on the home page';
  const sections = renderMarkdownSections(docs.sources || '## Source registry\n\nSource documentation pending.', {
    tableCaptions: true,
    skipH1: true,
  });
  const content = `
<article id="sources-and-methodology" class="doc">
<header class="aeo-header">
<h1>Sources and methodology</h1>
<p class="aeo-updated">Last updated: 2026-12-24 &mdash; Source registry verified for HHS OCR HIPAA, HHS OCR 42 CFR Part 2, and reviewed California AG notices; planned feeds marked pending.</p>
<p class="aeo-bluf" data-aeo-answer="true">Every fact published on BreachBook traces directly to a citable federal or state government filing or court record, and any breach record with zero verifiable sources is blocked at build time. This methodology documents every live and planned data source, retrieval cadence, endpoint verification date, and editorial boundary so readers can audit coverage gaps independently.</p>
<aside class="aeo-key-facts" aria-label="Key facts">
<h2>Key facts</h2>
<ul>
<li><a href="https://ocrportal.hhs.gov/ocr/breach/breach_report_hip.jsf">HHS OCR HIPAA Breach Portal</a> (500+ individuals) is ingested daily at 06:00 UTC from its under-investigation view; the archive of closed cases is read every Sunday.</li>
<li><a href="https://ocrportal.hhs.gov/ocr/breach/breach_report_part2.jsf">HHS OCR 42 CFR Part 2 Breach Report</a> is checked daily on the same schedule and published without treatment-type grouping.</li>
<li><a href="https://oag.ca.gov/privacy/databreach/list">California Attorney General breach list</a> supplies sample notices reviewed by hand through ${escapeHtml(through)}; ME, WA, and TX AGs, SEC 8-K Item 1.05, and CourtListener remain pending.</li>
<li>Personal email exposure lookups are never built or proxied here; readers seeking email checks are referred directly to <a href="https://haveibeenpwned.com/">Have I Been Pwned</a>.</li>
</ul>
</aside>
</header>

<section id="federal-vs-state-breach-reporting-sources">
<h2>Federal vs. state breach reporting sources</h2>
<p>BreachBook separates live, fetch-verified government disclosure feeds from planned future sources so readers can inspect exact coverage before citing the record. Federal HHS Office for Civil Rights portals publish HIPAA and 42 CFR Part 2 breaches affecting 500 or more individuals nationwide, whereas state attorney general registries publish cross-sector filings under state law. Live coverage includes HHS OCR HIPAA, HHS OCR 42 CFR Part 2, and reviewed California AG notices; Maine, Washington, and Texas AG portals, SEC Form 8-K Item 1.05, and CourtListener remain planned.</p>
<div class="table-scroll"><table>
<caption>Comparison of federal and state breach reporting sources tracked by BreachBook</caption>
<thead><tr><th scope="col">Source</th><th scope="col">Statutory Authority</th><th scope="col">Covered Entities</th><th scope="col">Public Disclosure Scope</th><th scope="col">Ingest Verification Cadence</th></tr></thead>
<tbody><tr><td>HHS OCR HIPAA Breach Portal</td><td>HIPAA Breach Notification Rule (45 CFR Part 164, Subpart D)</td><td>HIPAA covered entities and business associates</td><td>Unsecured PHI breaches affecting 500+ individuals (open and archive); omits discovery date and remediation offered</td><td>Live &mdash; checked daily</td></tr>
<tr><td>HHS OCR 42 CFR Part 2 Notices</td><td>42 CFR Part 2 breach notification rule</td><td>Federally assisted substance use disorder treatment programs</td><td>Breaches affecting 500+ individuals; names organization only; no treatment-type grouping</td><td>Live &mdash; checked daily</td></tr>
<tr><td>State Attorney General Disclosures (CA AG)</td><td>Cal. Civ. Code &sect; 1798.82</td><td>Businesses and agencies notifying more than 500 California residents</td><td>Filing date and public sample notice letter; undisclosed counts and data fields remain blank</td><td>Live &mdash; selected notices reviewed by hand</td></tr>
<tr><td>Planned Feeds (ME/WA/TX AG, SEC 8-K Item 1.05, CourtListener v4)</td><td>State breach statutes, SEC Reg S-K Item 1.05, federal court dockets</td><td>Notifying entities, public issuers, civil litigation parties</td><td>Documented in source registry only; zero records currently ingested or published</td><td>Pending &mdash; not yet fetch-verified (Phases 2&ndash;4)</td></tr></tbody>
</table></div>
</section>

${sections}
</article>`;
  return page({
    site,
    assets: ctx.assets,
    structuredData: [
      publisher(site),
      breadcrumbList(site.origin, [{ name: 'Record', path: '/' }, { name: 'Sources and methodology' }]),
      faqPage(SOURCES_FAQS),
    ],
    route: '/sources',
    title: 'Sources and methodology',
    description: 'Every source this record is compiled from, its retrieval method, and when it was last verified.',
    content,
  });
}

module.exports = { render };
