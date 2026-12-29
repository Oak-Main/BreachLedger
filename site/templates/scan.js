const { page } = require('./layout');

function render({ site, assets }) {
  return page({
    site, assets, route: '/scan',
    title: 'Link and file scanning unavailable',
    description: 'External scanning is disabled. Find a breach report or review steps to take after a notice.',
    content: `
<article id="scan-link-or-file" class="doc scan-tool">
  <header class="aeo-header">
    <h1>Link and file scanning unavailable</h1>
    <p class="aeo-updated">Last updated: 2026-12-29 &mdash; External checks disabled.</p>
    <p class="aeo-bluf lead">BreachBook has disabled external checks for links and files. This page accepts no submissions and provides no safety verdict. If you received a breach notice, you can still search the public record and read the steps to take after a disclosure.</p>
    <aside class="aeo-key-facts" aria-label="Key facts"><h2>What you can do</h2><ul>
      <li><a href="/">Find a government filing</a> by organization.</li>
      <li><a href="/guides/after-a-data-breach/">Review steps after a notice</a>.</li>
      <li><a href="/rights/">Check state notice rules</a>.</li>
      <li><a href="/privacy/">Read about earlier VirusTotal checks</a>.</li>
    </ul></aside>
  </header>
</article>`,
  });
}

module.exports = { render };
