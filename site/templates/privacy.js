const { page } = require('./layout');
const { renderMarkdownSections } = require('./markdown');
const { publisher, breadcrumbList } = require('./structured-data');

function render(ctx) {
  const { site, docs } = ctx;
  const sections = renderMarkdownSections(
    docs.privacy || '## What this site collects\n\nGoogle Analytics 4 uses cookies to measure visits. Cloudflare Web Analytics measures aggregate traffic without cookies. Cloudflare may retain operational request logs. External scanning is disabled. Earlier versions could send URLs, file fingerprints or files to VirusTotal for standard sharing. Query values may appear in operational logs. Historical retention is unverified.',
    { tableCaptions: true, skipH1: true }
  );
  const content = `
<article id="privacy-policy" class="doc">
<header class="aeo-header">
<h1>Privacy</h1>
<p class="aeo-updated">Last updated: 2026-12-29 &mdash; External checks disabled and earlier processing disclosed.</p>
<p class="aeo-bluf">BreachBook measures aggregate traffic with Google Analytics 4 and Cloudflare Web Analytics. External scanning is disabled. Earlier versions could send links, file fingerprints or files to VirusTotal. The site has no accounts, advertising or personal email lookup.</p>
<aside class="aeo-key-facts" aria-label="Key facts">
<h2>Key facts</h2>
<ul>
<li>Aggregate analytics uses Google Analytics 4 (see <a href="https://policies.google.com/privacy">Google&rsquo;s privacy policy</a> and <a href="https://tools.google.com/dlpage/gaoptout">opt-out add-on</a>) plus cookieless Cloudflare Web Analytics.</li>
<li>Static files are served on Cloudflare Pages subject to <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare&rsquo;s privacy policy</a>.</li>
<li>Every published breach entry names a reporting organization from government filings and never identifies affected individuals; see <a href="/sources/">Sources and methodology</a>.</li>
<li>CCPA/CPRA inquiries and data requests go to <a href="mailto:corrections@breachbook.org">corrections@breachbook.org</a> (see <a href="/about/">About</a>).</li>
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
      breadcrumbList(site.origin, [{ name: 'Record', path: '/' }, { name: 'Privacy' }]),
    ],
    route: '/privacy',
    title: 'Privacy',
    description:
      'BreachBook uses aggregate analytics. External scanning is disabled. Learn about earlier VirusTotal checks and operational logs.',
    content,
  });
}

module.exports = { render };
