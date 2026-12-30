const { page } = require('./layout');
const { escapeHtml } = require('./markdown');
const { breachRows, paginate, pager, pageCount, pagePath } = require('./breach-table');
const { breadcrumbList, publisher } = require('./structured-data');

function render(ctx) {
  const { site, year, breaches, years = [], page: pageNum = 1 } = ctx;

  const sorted = breaches
    .slice()
    .sort((a, b) => (b.notification_date || '').localeCompare(a.notification_date || ''));

  const total = sorted.reduce((n, b) => n + (Number(b.records_affected) || 0), 0);
  const withCounts = sorted.filter((b) => Number.isFinite(Number(b.records_affected)) && b.records_affected != null).length;

  const otherYears = years
    .filter((y) => y !== year)
    .sort((a, b) => b.localeCompare(a))
    .map((y) => `<a href="/breaches/${escapeHtml(y)}/">${escapeHtml(y)}</a>`)
    .join(' &middot; ');

  const basePath = `/breaches/${year}/`;
  const totalPages = pageCount(sorted.length);
  const current = Math.min(Math.max(1, Number(pageNum) || 1), totalPages);
  const visible = paginate(sorted, current);

  const content = `
<article id="breaches-${escapeHtml(year)}">
<header class="aeo-header">
<nav class="breadcrumb"><a href="/">Record</a> &rsaquo; ${escapeHtml(year)}</nav>

<h1>Breaches reported in ${escapeHtml(year)}</h1>
<p class="aeo-updated">Last updated: ${escapeHtml(ctx.lastRecordUpdate || '2026-12-24')} &mdash; Annual archive compiled from verified government breach disclosures.</p>
<p class="aeo-bluf" data-aeo-answer="true">${sorted.length} breach${sorted.length === 1 ? '' : 'es'} entered the public record in ${escapeHtml(year)}.${
    withCounts
      ? ` The ${withCounts} record${withCounts === 1 ? '' : 's'} that disclose a count total ${total.toLocaleString('en-US')} people affected. One person can be counted in more than one report.`
      : ''
  } Dates reflect when the breach was reported to the government, which is not the same as when it occurred.</p>
</header>

<section id="year-records" data-aeo-interactive="true">
${breachRows(visible, {
    caption: `Data breaches reported in ${year}${totalPages > 1 ? `, page ${current} of ${totalPages}` : ''}`,
  })}
${pager(basePath, current, totalPages)}
</section>

${otherYears ? `<section id="other-years" data-aeo-interactive="true"><h2>Other years</h2><p class="related">${otherYears}</p></section>` : ''}
</article>`;

  const pageSuffix = current > 1 ? ` — page ${current}` : '';
  return page({
    site,
    assets: ctx.assets,
    structuredData: [
      breadcrumbList(site.origin, [
        { name: 'Record', path: '/' },
        current > 1 ? { name: year, path: basePath } : null,
        current > 1 ? { name: `Page ${current}` } : { name: year },
      ].filter(Boolean)),
      publisher(site),
    ],
    route: pagePath(basePath, current).replace(/\/$/, '') || '/',
    title: `Data breaches reported in ${year}${pageSuffix}`,
    description: `Government records of U.S. data breaches reported in ${year}: organizations, dates and people affected, each traced to its source.${
      current > 1 ? ` Page ${current} of ${totalPages}.` : ''
    }`,
    content,
  });
}

module.exports = { render };
