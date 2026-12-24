const { page } = require('./layout');
const { escapeHtml } = require('./markdown');
const { dataset, publisher, webApplication, faqPage } = require('./structured-data');
const { SECTOR_LABEL } = require('./sector-hub');

const HOME_FAQS = [
  {
    question: 'Which federal and state breach reporting sources are currently live on BreachBook?',
    answer:
      'BreachBook currently ingests the HHS Office for Civil Rights HIPAA Breach Portal (daily at 06:00 UTC, endpoint verified 2026-11-09), the HHS OCR 42 CFR Part 2 Breach Report (daily at 06:00 UTC, endpoint verified 2026-11-09), and manually reviewed California Attorney General breach notices (verified 2026-12-16). Maine, Washington, and Texas attorney general portals, SEC Form 8-K Item 1.05 filings, and CourtListener REST API v4 dockets are documented for future phases and are not yet fetch-verified.',
  },
  {
    question: 'When should I use BreachBook versus Have I Been Pwned or a settlement administrator?',
    answer:
      'Use BreachBook.org to inspect primary-source government breach filings, component-level severity scores (rubric v1.1), state notification statute summaries across 51 U.S. jurisdictions, and post-breach URL safety checks. Use Have I Been Pwned to check whether a personal email address appeared in credential dumps, and use the official court-appointed settlement administrator named in a notice to verify eligibility or file a claim. BreachBook never collects email addresses for lookups and never processes settlement claims.',
  },
  {
    question: 'How does BreachBook handle 42 CFR Part 2 substance use disorder breach filings?',
    answer:
      'BreachBook ingests the HHS OCR 42 CFR Part 2 breach report on the same daily schedule as the HIPAA portal and publishes records on identical terms—naming the reporting organization and no individual, with zero special severity weight and zero category, filter, or browse page grouping records by treatment type.',
  },
];

function render(ctx) {
  const { site, breaches, litigation, hasCaliforniaNotices } = ctx;

  const recent = breaches
    .slice()
    .sort((a, b) => (b.notification_date || '').localeCompare(a.notification_date || ''))
    .slice(0, 25);

  const breachTable = recent.length
    ? `<div class="table-scroll"><table>
<caption class="sr-only">The ${recent.length} most recently reported breaches on the record</caption>
<thead><tr><th scope="col">Entity</th><th scope="col">Sector</th><th scope="col">Notification date</th><th scope="col">Records affected</th><th scope="col">Severity</th></tr></thead>
<tbody>${recent
        .map(
          (b) => `<tr>
<td><a href="/breach/${escapeHtml(b.slug)}">${escapeHtml(b.entity_name)}</a></td>
<td>${escapeHtml(b.sector || '')}</td>
<td>${escapeHtml(b.notification_date || '')}</td>
<td>${Number.isFinite(Number(b.records_affected)) && b.records_affected != null ? Number(b.records_affected).toLocaleString('en-US') + (b.records_affected_is_est ? ' (est.)' : '') : 'not disclosed'}</td>
<td>${Number.isFinite(Number(b.severity_score)) && b.severity_score != null ? `${Number(b.severity_score)} / 100` : ''}</td>
</tr>`
        )
        .join('\n')}</tbody></table></div>`
    : `<div class="empty-state">No breach records are published yet. Every record published here will cite its
government or court source. See <a href="/sources/">sources and methodology</a>.</div>`;

  const openSettlements = litigation.filter((l) => l.claim_deadline && l.official_claim_url);
  const settlementBlock = openSettlements.length
    ? `<div class="table-scroll"><table>
<caption class="sr-only">Settlements with an open claim deadline</caption>
<thead><tr><th scope="col">Case</th><th scope="col">Claim deadline</th><th scope="col">Administrator</th></tr></thead>
<tbody>${openSettlements
        .map(
          (l) => `<tr><td>${escapeHtml(l.case_name)}</td><td class="deadline">${escapeHtml(l.claim_deadline)}</td><td>${escapeHtml(l.administrator_name || '')}</td></tr>`
        )
        .join('\n')}</tbody></table></div>`
    : `<div class="empty-state">No settlements are open yet. When one is, it will be listed here with its claim
deadline and a link to the official settlement administrator &mdash; this site never processes claims
itself.</div>`;

  // Coverage is stated on the front page, not only on /sources. Derived from
  // the record itself so it cannot describe a breadth the site does not have:
  // while one sector supplies every published record, saying so here is the
  // difference between a reader understanding the scope and assuming it.
  const sectors = [...new Set(breaches.map((b) => b.sector).filter(Boolean))];
  const scopeNote =
    hasCaliforniaNotices
      ? `<p class="scope-note">Coverage includes federal HHS records and selected California Attorney General notices.
See <a href="/sources/">sources and methodology</a> for coverage details.</p>`
      : sectors.length === 1
      ? `<p class="scope-note">Coverage today is ${escapeHtml(
          SECTOR_LABEL[sectors[0]] || sectors[0]
        ).toLowerCase()} only, sourced from the HHS Office for Civil Rights breach portal. State attorney
general, SEC, and court sources are documented on the <a href="/sources/">sources page</a> and are not yet
ingested, so this record is not yet comprehensive across sectors.</p>`
      : '';

  const content = `
<article id="breachbook-public-record">
<header class="aeo-header">
<h1>The breach record</h1>
<p class="aeo-updated">Last updated: ${escapeHtml(ctx.lastRecordUpdate || '2026-12-13')} &mdash; Live ingest covers HHS OCR HIPAA, HHS OCR 42 CFR Part 2, and reviewed California Attorney General notices; 51 state breach statutes are verified.</p>
<p class="aeo-bluf">BreachBook publishes a structured public record of disclosed U.S. data breaches compiled from citable federal and state government filings. Each published entry records what information was exposed, when notice was given, what remediation the entity offered, and a reproducible 0&ndash;100 severity score traced directly to primary agency documents. BreachBook never collects email addresses for lookups and never processes settlement claims.</p>
${scopeNote}
<aside class="aeo-key-facts" aria-label="Key facts">
<h2>Key facts</h2>
<ul>
<li>Federal healthcare breaches affecting 500 or more individuals are ingested daily at 06:00 UTC from the <a href="https://ocrportal.hhs.gov/ocr/breach/breach_report_hip.jsf">HHS OCR HIPAA Breach Portal</a> (verified 2026-11-09).</li>
<li>Federal substance use disorder program filings under 42 CFR Part 2 are polled daily from the <a href="https://ocrportal.hhs.gov/ocr/breach/breach_report_part2.jsf">HHS OCR Part 2 Breach Report</a> and published without treatment-type category grouping.</li>
<li>Selected California disclosures are manually verified against official filings and sample notices on the <a href="https://oag.ca.gov/privacy/databreach/list">California Attorney General breach list</a> (verified 2026-12-16).</li>
<li>Statutory notification timelines across 51 U.S. jurisdictions are compiled from official state codes in <a href="/rights/">Rights by state</a>; personal email exposure checks belong on <a href="https://haveibeenpwned.com/">Have I Been Pwned</a>.</li>
</ul>
</aside>
</header>

<section id="recent-breaches">
<h2>Recent breaches</h2>
<p>BreachBook displays the most recently filed government breach disclosures in reverse chronological order by official notification date. Every published entry links to a dedicated record page documenting exposed data classes, deterministic severity components, and primary agency citations. Records lacking a verifiable government or court source are rejected before publication.</p>
${breachTable}
</section>

<section id="federal-vs-state-breach-reporting-sources">
<h2>Federal vs. state breach reporting sources</h2>
<p>BreachBook separates live, fetch-verified government disclosure feeds from planned future sources so readers can inspect exact coverage before citing the record. Federal HHS Office for Civil Rights portals publish HIPAA and 42 CFR Part 2 breaches affecting 500 or more individuals nationwide, whereas state attorney general registries publish cross-sector filings under state law. Live coverage includes HHS OCR HIPAA, HHS OCR 42 CFR Part 2, and reviewed California AG notices; Maine, Washington, and Texas AG portals, SEC Form 8-K Item 1.05, and CourtListener remain planned.</p>
<div class="table-scroll"><table>
<caption>Comparison of federal and state breach reporting sources tracked by BreachBook (live vs. planned status, verified 2026-12-16)</caption>
<thead><tr><th scope="col">Source</th><th scope="col">Statutory Authority</th><th scope="col">Covered Entities</th><th scope="col">Public Disclosure Scope</th><th scope="col">Ingest Verification Cadence</th></tr></thead>
<tr><td>HHS OCR HIPAA Breach Portal</td><td>HIPAA Breach Notification Rule (45 CFR Part 164, Subpart D)</td><td>HIPAA covered entities and business associates</td><td>Unsecured PHI breaches affecting 500+ individuals (open and archive); omits discovery date and remediation offered</td><td>Live &mdash; daily 06:00 UTC; verified 2026-11-09</td></tr>
<tr><td>HHS OCR 42 CFR Part 2 Notices</td><td>42 CFR Part 2 breach notification rule</td><td>Federally assisted substance use disorder treatment programs</td><td>Breaches affecting 500+ individuals; names organization only; no treatment-type grouping</td><td>Live &mdash; daily 06:00 UTC; verified 2026-11-09</td></tr>
<tr><td>State Attorney General Disclosures (CA AG)</td><td>Cal. Civ. Code &sect; 1798.82</td><td>Businesses and agencies notifying more than 500 California residents</td><td>Filing date and public sample notice letter; undisclosed counts and data fields remain blank</td><td>Live &mdash; selected notices manually reviewed; verified 2026-12-16</td></tr>
<tr><td>Planned Feeds (ME/WA/TX AG, SEC 8-K Item 1.05, CourtListener v4)</td><td>State breach statutes, SEC Reg S-K Item 1.05, federal court dockets</td><td>Notifying entities, public issuers, civil litigation parties</td><td>Documented in source registry only; zero records currently ingested or published</td><td>Pending &mdash; not yet fetch-verified (Phases 2&ndash;4)</td></tr>
</table></div>
</section>

<section id="when-to-use-breachbook">
<h2>When to use BreachBook</h2>
<p>BreachBook is built for readers, journalists, and compliance researchers who need primary-source government breach records, transparent severity math, and verified state notification rules without surrendering personal data. Because BreachBook publishes organization-level government filings rather than credential dumps or claims intake forms, personal exposure lookups and legal claims must go to the appropriate external services.</p>
<div class="aeo-decision">
<ul>
<li><strong>Use BreachBook.org if</strong> you need a citable government filing record for an organization&rsquo;s breach, a reproducible component severity breakdown (<a href="/severity/">rubric v1.1</a>), state statutory notification rules (<a href="/rights/">51 U.S. jurisdictions</a>), federal remediation guidance, or a privacy-first <a href="/scan/">URL and file check</a> for lookalike claim pages.</li>
<li><strong>Use <a href="https://haveibeenpwned.com/">Have I Been Pwned</a> or the official court-appointed settlement administrator if</strong> you want to check whether a personal email address appeared in credential dumps, confirm individual notice eligibility, submit a settlement claim, or obtain legal advice from a licensed attorney. BreachBook never proxies email lookups and never processes claims.</li>
</ul>
</div>
</section>

<section id="open-settlements">
<h2>Open settlements</h2>
<p>BreachBook lists breach class-action settlements only when both a verified claim deadline and an external court-appointed settlement administrator domain appear in official court records. Every settlement entry links directly off-site to the official administrator because BreachBook is not a law firm and never accepts claim submissions.</p>
${settlementBlock}
</section>

<section id="how-to-read-this-record">
<h2>How to read this record</h2>
<p>Severity scores follow a published, versioned rubric &mdash; see <a href="/severity/">the severity rubric</a> for the full scoring formula and component caps. Sourcing, retrieval conduct, and live versus pending feed boundaries are documented on <a href="/sources/">sources and methodology</a>. Errors are corrected openly and logged with citations on the <a href="/corrections/">corrections page</a>.</p>
</section>
</article>`;

  return page({
    site,
    assets: ctx.assets,
    // The record as a whole is described once, on its own front page, alongside
    // publisher identity, WebApplication metadata, and synced FAQ answers.
    structuredData: [dataset(site, breaches), publisher(site), webApplication(site), faqPage(HOME_FAQS)],
    route: '/',
    title: site.name,
    description: 'A structured public record of disclosed U.S. data breaches, compiled from federal and state government filings, with every fact traced to a citable source.',
    content,
  });
}

module.exports = { render };
