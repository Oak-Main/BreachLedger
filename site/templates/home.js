const { page } = require('./layout');
const { escapeHtml } = require('./markdown');
const { dataset, publisher, webApplication, faqPage } = require('./structured-data');
const { fmtDate } = require('./format');
const { breachRows } = require('./breach-table');
const { browseLinks } = require('./browse');
const { searchBox } = require('./search-box');

// Kept in step with the visible "When to use BreachBook" and key facts text.
const HOME_FAQS = [
  {
    question: 'Which data breaches does BreachBook cover?',
    answer:
      'BreachBook covers health sector breaches affecting 500 or more people nationwide, from the HHS Office for Civil Rights breach portal and its separate 42 CFR Part 2 listing, both checked daily, and selected notices filed with the California Attorney General, reviewed by hand. A missing company does not mean it had no breach.',
  },
  {
    question: 'Can BreachBook tell me whether I was affected by a breach?',
    answer:
      'No. BreachBook shows what an organization reported to the government. Only the letter or the organization itself can say whether a particular person was affected. To check whether an email address appeared in leaked data, use Have I Been Pwned. To file a settlement claim, use the official settlement administrator.',
  },
];

function newestFirst(a, b) {
  return (b.notification_date || '').localeCompare(a.notification_date || '');
}

const isFederal = (b) => (b.source_types || []).some((t) => t.startsWith('hhs_'));
const isCaliforniaOnly = (b) => (b.source_types || []).includes('ca_ag') && !isFederal(b);

function render(ctx) {
  const { site, breaches, litigation, coverage = {} } = ctx;

  // Two lists, so a run of California notices cannot push every federal report
  // off the page (on 2026-12-24 all 25 of the newest rows were Californian).
  const sorted = breaches.slice().sort(newestFirst);
  const california = sorted.filter(isCaliforniaOnly).slice(0, 6);
  const federal = sorted.filter((b) => !isCaliforniaOnly(b)).slice(0, 8);
  const largest = breaches
    .filter((b) => Number(b.records_affected) > 0)
    .sort((a, b) => Number(b.records_affected) - Number(a.records_affected))
    .slice(0, 10);
  const newestYear = sorted.length ? (sorted[0].notification_date || '').slice(0, 4) : '';
  const yearLink = /^\d{4}$/.test(newestYear)
    ? `<p class="more"><a href="/breaches/${newestYear}/">All ${newestYear} reports</a></p>`
    : '';

  const recentBlock = !breaches.length
    ? `<section id="recent-breaches" data-aeo-interactive="true"><h2>Latest reports</h2>
<div class="empty-state">No breach records are published yet. Every record published here will cite its
government or court source. See <a href="/sources/">sources and methodology</a>.</div></section>`
    : `${federal.length ? `<section id="recent-breaches" data-aeo-interactive="true"><h2>Latest health sector reports</h2>
<p>Reported to the U.S. Department of Health and Human Services. Checked daily.</p>
${breachRows(federal, { caption: `The ${federal.length} most recent reports to the federal health department` })}
${yearLink}
</section>` : ''}
${california.length ? `<section id="recent-california-notices" data-aeo-interactive="true"><h2>Latest California notices</h2>
<p>Selected notices filed with the California Attorney General, reviewed by hand${
        coverage.california_reviewed_through ? ` through ${escapeHtml(fmtDate(coverage.california_reviewed_through))}` : ''
      }. California does not publish how many people were affected.</p>
${breachRows(california, { caption: `The ${california.length} most recent reviewed California notices` })}
</section>` : ''}
${largest.length ? `<section id="largest-breaches" data-aeo-interactive="true"><h2>Largest breaches on record</h2>
${breachRows(largest, { caption: `The ${largest.length} breaches affecting the most people` })}
</section>` : ''}
<section id="browse" data-aeo-interactive="true"><h2>Browse all reports</h2>
${browseLinks(breaches)}
</section>`;

  // Shown only when there is something to show: an empty settlements table on
  // the front page would advertise a feature that holds nothing.
  const openSettlements = litigation.filter((l) => l.claim_deadline && l.official_claim_url);
  const settlementBlock = openSettlements.length
    ? `<section id="open-settlements" data-aeo-interactive="true"><h2>Open settlements</h2>
<p>Claims go to the official settlement administrator, never to this site.</p>
<div class="table-scroll"><table>
<caption class="sr-only">Settlements with an open claim deadline</caption>
<thead><tr><th scope="col">Case</th><th scope="col">Claim deadline</th><th scope="col">Administrator</th></tr></thead>
<tbody>${openSettlements
        .slice(0, 10)
        .map(
          (l) => `<tr><td><a href="${escapeHtml(l.official_claim_url)}">${escapeHtml(l.case_name)}</a></td><td class="deadline">${escapeHtml(l.claim_deadline)}</td><td>${escapeHtml(l.administrator_name || '')}</td></tr>`
        )
        .join('\n')}</tbody></table></div></section>`
    : '';

  const countLine = breaches.length
    ? `${breaches.length.toLocaleString('en-US')} breach report${breaches.length === 1 ? '' : 's'} on record. `
    : '';

  const content = `
<article id="breachbook-public-record">
<header class="aeo-header">
<h1>Look up a data breach</h1>
<p class="lede">Type the name on the letter you received, or any company you want to check.</p>
${searchBox()}
<p class="aeo-updated">${countLine}Last updated: ${escapeHtml(ctx.lastRecordUpdate || '2026-12-24')}.</p>
<p class="aeo-bluf" data-aeo-answer="true">BreachBook is a free public record of U.S. data breaches, compiled from reports that organizations file with government agencies. Each entry shows who reported the breach, when, how many people were affected and what the government says happened, with a link to the source. It covers health sector breaches of 500 or more people nationwide and selected California notices, so a missing company does not mean it had no breach.</p>
</header>

${recentBlock}

${settlementBlock}

<aside class="aeo-key-facts" aria-label="Key facts">
<h2>Key facts</h2>
<ul>
<li>Health sector reports come from the <a href="https://ocrportal.hhs.gov/ocr/breach/breach_report_hip.jsf">HHS breach portal</a>, which lists breaches of health information affecting 500 or more people. It is checked every day.</li>
<li>Reports under the separate <a href="https://ocrportal.hhs.gov/ocr/breach/breach_report_part2.jsf">42 CFR Part 2 listing</a> are checked on the same schedule and published on the same terms.</li>
<li>California notices are reviewed one at a time against the <a href="https://oag.ca.gov/privacy/databreach/list">Attorney General&rsquo;s list</a>.</li>
<li>Each state sets its own notice deadline. See <a href="/rights/">rights by state</a> for all 50 states and the District of Columbia.</li>
</ul>
</aside>

<section id="when-to-use-breachbook">
<h2>When to use BreachBook</h2>
<p>BreachBook is built for people who received a breach letter, and for journalists and researchers who need the original government record. It shows what an organization reported, not whether a particular person was affected. Only the letter or the organization itself can answer that, and personal lookups and settlement claims belong with the services named below.</p>
<div class="aeo-decision">
<ul>
<li><strong>Use BreachBook if</strong> you want the government filing behind a breach, <a href="/guides/after-a-data-breach/">steps to take after a letter</a>, your <a href="/rights/">state&rsquo;s notice rules</a>, or the <a href="/scan/">scanner status</a>.</li>
<li><strong>Use <a href="https://haveibeenpwned.com/">Have I Been Pwned</a> if</strong> you want to know whether your email address appeared in leaked data. BreachBook never asks for an email address.</li>
<li><strong>Use the official settlement administrator if</strong> you want to file a claim. BreachBook does not process claims.</li>
</ul>
</div>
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
    description: 'Look up a company and read the government report behind its data breach: when it was reported, how many people were affected and what happened.',
    script: ctx.assets['search.js'] ? `/assets/${ctx.assets['search.js']}` : null,
    content,
  });
}

module.exports = { render };
