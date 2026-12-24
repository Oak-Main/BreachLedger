// /search/: the company lookup on its own page. Also where the home page form
// lands when scripts are off, so it carries the full browse list.

const { page } = require('./layout');
const { searchBox } = require('./search-box');
const { browseLinks } = require('./browse');

function render(ctx) {
  const { site, assets, breaches } = ctx;
  return page({
    site,
    assets,
    route: '/search',
    noindex: true,
    title: 'Look up a data breach',
    description: 'Find a government data breach report by company or organization name.',
    script: assets['search.js'] ? `/assets/${assets['search.js']}` : null,
    content: `
<article id="search">
<h1>Look up a data breach</h1>
<noscript><p>The lookup needs JavaScript. Every report is also listed by year and sector below.</p></noscript>
${searchBox()}
<section id="browse"><h2>Browse all reports</h2>
${browseLinks(breaches)}
</section>
</article>`,
  });
}

module.exports = { render };
