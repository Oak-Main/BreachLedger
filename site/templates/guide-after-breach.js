// The one general advice guide: /guides/after-a-data-breach/.
//
// Every breach record links here. It replaces some 8,000 per-record advice
// pages that repeated the same two sections, and it starts from the reader's
// letter rather than from the record, because the federal breach list has no
// field for data types and a letter often names more than the record does.
//
// The steps are the seeded module library (packages/schema/seed/
// remediation-modules), so each keeps its own agency citation and check date.
// Editorial rules (docs/EDITORIAL.md): attribute steps to the agency, give no
// legal advice, never imply the reader is affected.

const { page } = require('./layout');
const { escapeHtml, renderMarkdown } = require('./markdown');
const { breadcrumbList, publisher, faqPage } = require('./structured-data');
const { fmtDate } = require('./format');

const ROUTE = '/guides/after-a-data-breach';
const UPDATED = '2026-12-24';

// What a letter may say was involved, and the steps that answer it, first
// step first. Slugs are module slugs; the build fails if one is missing.
const BY_LETTER = [
  ['Social Security number', ['credit-freeze', 'review-credit-reports', 'irs-identity-protection-pin', 'place-fraud-alert']],
  ['Medical or health insurance information', ['review-medical-records-eob']],
  ['Driver\u2019s license or passport number', ['replace-government-id', 'credit-freeze']],
  ['Bank account number', ['secure-bank-account-numbers', 'review-account-statements']],
  ['Credit or debit card number', ['replace-payment-card', 'review-account-statements']],
  ['Password or login', ['change-exposed-passwords', 'enable-multi-factor-authentication']],
  ['Name, address, phone, email or date of birth', ['recognize-breach-phishing', 'review-credit-reports']],
];

const SHORT_TITLE = {
  'credit-freeze': 'Freeze your credit',
  'review-credit-reports': 'Check your credit reports',
  'irs-identity-protection-pin': 'Get an IRS PIN',
  'place-fraud-alert': 'Place a fraud alert',
  'review-medical-records-eob': 'Check medical and insurance records',
  'replace-government-id': 'Report the exposed ID',
  'secure-bank-account-numbers': 'Call your bank',
  'review-account-statements': 'Watch your statements',
  'replace-payment-card': 'Replace the card',
  'change-exposed-passwords': 'Change the password',
  'enable-multi-factor-authentication': 'Turn on two-step login',
  'recognize-breach-phishing': 'Watch for scams',
  'report-identity-theft': 'Report misuse',
};

const FAQS = [
  {
    question: 'What is the first thing to do after a data breach letter?',
    answer:
      'Read the letter for two things: which types of information it says were involved, and whether it offers free credit monitoring with an enrollment deadline. If it lists a Social Security number, the FTC recommends a credit freeze, which is free and must be placed separately with Equifax, Experian and TransUnion.',
  },
  {
    question: 'Does a credit freeze cost anything or hurt a credit score?',
    answer:
      'No. The FTC says there is no cost to place or lift a credit freeze and that it does not affect a credit score. A freeze lasts until it is lifted.',
  },
];

function hostOf(url) {
  return new URL(url).host.replace(/^www\./, '');
}

function render(ctx) {
  const { site, remediationModules } = ctx;
  const bySlug = new Map(remediationModules.map((m) => [m.slug, m]));
  const step = (slug) => {
    if (!bySlug.has(slug)) throw new Error(`guide-after-breach: no remediation module named '${slug}'`);
    return `<a href="#${slug}">${escapeHtml(SHORT_TITLE[slug] || bySlug.get(slug).title)}</a>`;
  };

  const rows = BY_LETTER.map(
    ([what, slugs]) => `<tr><th scope="row">${escapeHtml(what)}</th><td>${slugs.map(step).join(', ')}</td></tr>`
  ).join('\n');

  const sections = remediationModules
    .map((m) => `
<section id="${escapeHtml(m.slug)}" class="remediation-module" data-aeo-interactive="true">
<h2>${escapeHtml(m.title)}</h2>
${renderMarkdown(m.body_md)}
<p class="retrieved">From <a href="${escapeHtml(m.source_url)}">${escapeHtml(hostOf(m.source_url))}</a>, checked ${escapeHtml(fmtDate(m.last_verified))}.</p>
</section>`)
    .join('\n');

  const content = `
<article id="guide-after-a-data-breach">
<header class="aeo-header">
<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Record</a> &rsaquo; What to do</nav>
<h1>What to do after a data breach letter</h1>
<p class="aeo-bluf lede">The letter lists the types of information involved. Match them to the steps below. The most common first step for an exposed Social Security number is a credit freeze: it is free, it does not affect a credit score, and it has to be placed with Equifax, Experian and TransUnion separately.</p>
<p class="aeo-updated">Last updated: ${UPDATED}. General information from federal agencies, not legal advice.</p>
<aside class="aeo-key-facts" aria-label="Key facts">
<h2>Key facts</h2>
<ul>
<li>A credit freeze is free to place and lift, and lasts until it is lifted, according to the <a href="https://consumer.ftc.gov/articles/credit-freezes-and-fraud-alerts">Federal Trade Commission</a>.</li>
<li>Free weekly credit reports come from <a href="https://www.annualcreditreport.com/">AnnualCreditReport.com</a>, the only federally authorized source.</li>
<li>If information has already been misused, <a href="https://www.identitytheft.gov/">IdentityTheft.gov</a> builds a personal recovery plan at no cost.</li>
<li>Notice deadlines and attorney general reporting differ by state. See <a href="/rights/">rights by state</a>.</li>
</ul>
</aside>
</header>

<section id="read-the-letter">
<h2>Start with the letter</h2>
<p>A breach letter names the types of information involved for the person it is addressed to. That list can be longer than the public record: the federal health breach list has no field for data types, so a letter may mention a Social Security number when the record on this site does not. The letter also says whether free credit monitoring is offered and the last day to enroll.</p>
<p>To check that a letter is real, look up the organization&rsquo;s phone number independently rather than using a link or number in an email or text. <a href="/">Search this record</a> for the organization&rsquo;s government filing, or <a href="/scan/">check a link</a> before opening it.</p>
</section>

<section id="steps-by-type">
<h2>Steps for each type of information</h2>
<p>Each row below pairs one type of information a letter may list with the steps federal agencies publish for it, in order. A letter that lists several types calls for more than one row. When a Social Security number is on the list, the credit freeze comes first, because it stops most new credit accounts from being opened in that name.</p>
<table class="fact-table guide-table"><caption class="sr-only">Published steps for each type of exposed information</caption>
<tbody>${rows}</tbody></table>
<p>If something has already been misused, go to ${step('report-identity-theft').replace('Report misuse', 'report misuse at IdentityTheft.gov')}.</p>
</section>
${sections}

<section id="limits-of-this-guide">
<h2>What this guide cannot tell you</h2>
<p>BreachBook cannot say whether any particular person was affected by a breach, because government filings name organizations and never individuals. It is not a law firm, gives no legal advice and does not process claims. Questions about a specific letter go to the organization that sent it, and questions about legal rights go to a licensed attorney or the state attorney general.</p>
</section>
<p class="corrections-link">Found an error on this page? See the <a href="/corrections/">corrections policy</a>.</p>
</article>`;

  return page({
    site,
    assets: ctx.assets,
    structuredData: [
      breadcrumbList(site.origin, [{ name: 'Record', path: '/' }, { name: 'What to do' }]),
      publisher(site),
      faqPage(FAQS),
    ],
    route: ROUTE,
    title: 'What to do after a data breach letter',
    description: 'Free steps published by federal agencies for each type of information a breach letter may list, from credit freezes to medical records.',
    content,
  });
}

module.exports = { render, BY_LETTER };
