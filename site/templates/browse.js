// Plain links to every year and sector list. These work without JavaScript and
// give a reader, or a crawler, a two-step path to every record.

const { escapeHtml } = require('./markdown');
const { SECTOR_LABEL } = require('./sector-hub');

function countBy(breaches, key) {
  const counts = new Map();
  for (const b of breaches) {
    const k = key(b);
    if (k) counts.set(k, (counts.get(k) || 0) + 1);
  }
  return counts;
}

function linkList(items, label) {
  return `<ul class="browse-links" aria-label="${escapeHtml(label)}">${items
    .map(([href, text, n]) => `<li><a href="${escapeHtml(href)}">${escapeHtml(text)} <span class="count">${n.toLocaleString('en-US')}</span></a></li>`)
    .join('')}</ul>`;
}

function browseLinks(breaches) {
  const years = [...countBy(breaches, (b) => (/^\d{4}-/.exec(b.notification_date || '') || [''])[0].slice(0, 4))]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([y, n]) => [`/breaches/${y}/`, y, n]);
  const sectors = [...countBy(breaches, (b) => b.sector)]
    .sort((a, b) => b[1] - a[1])
    .map(([s, n]) => [`/sector/${s}/`, SECTOR_LABEL[s] || s, n]);
  if (!years.length) return '';
  return `<h3>By year reported</h3>
${linkList(years, 'Breach reports by year')}
${sectors.length ? `<h3>By sector</h3>\n${linkList(sectors, 'Breach reports by sector')}` : ''}`;
}

module.exports = { browseLinks };
