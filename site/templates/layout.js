// Shared page shell. Institutional register: a records portal, not a product
// site. No emoji (build-enforced), tables over cards, citations as first-class
// page furniture.

const { escapeHtml } = require('./markdown');

// JSON-LD is the one script element this site emits, and it carries no
// executable code. '<' is serialized as \u003c so no string value — an entity
// name, a description — can close the element early and inject markup. The
// build guard (site/build.js) independently rejects any ld+json block whose
// payload still contains a raw '<', so an escaping regression fails the build
// rather than shipping.
function jsonLd(objects) {
  return (objects || [])
    .filter(Boolean)
    .map((obj) => `\n<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`)
    .join('');
}

// Google Analytics 4. The CSP (site/build.js) allows no inline script, so the
// gtag bootstrap ships as a same-origin, content-hashed file that the build
// writes from ga4Bootstrap(), and each page carries exactly two external
// script tags. The build guard admits those two exact shapes and nothing else.
const GA4_ID = /^G-[A-Z0-9]{4,16}$/;

function assertGa4Id(measurementId) {
  if (!GA4_ID.test(measurementId || '')) throw new Error(`invalid GA4 measurement ID '${measurementId}'`);
}

function ga4Bootstrap(measurementId) {
  assertGa4Id(measurementId);
  return [
    'window.dataLayer = window.dataLayer || [];',
    'function gtag() { window.dataLayer.push(arguments); }',
    'gtag("js", new Date());',
    `gtag("config", "${measurementId}");`,
    '',
  ].join('\n');
}

// Emitted at the top of <head> so the tag is present early on every page.
function ga4Tags(site, assets) {
  const id = site.ga4MeasurementId;
  if (!id || !assets['ga4.js']) return '';
  assertGa4Id(id);
  return (
    `\n<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>` +
    `\n<script async src="/assets/${assets['ga4.js']}"></script>`
  );
}

// Primary navigation. Everything else is in the footer, so this fits one line
// on a desktop and a short panel on a phone.
const NAV = [
  ['/', 'Look up a breach'],
  ['/guides/after-a-data-breach/', 'What to do'],
  ['/rights/', 'Rights by state'],
  ['/scan/', 'Scanner status'],
  ['/sources/', 'Sources'],
  ['/about/', 'About'],
];

function navLinks(route) {
  const here = route === '/' ? '/' : `${route.replace(/\/+$/, '')}/`;
  return NAV.map(([href, label]) => `<a href="${href}"${href === here ? ' aria-current="page"' : ''}>${label}</a>`).join('\n      ');
}

// Routes with a compiled Markdown copy (scripts/compile_md_mirrors.py). Only
// these may advertise one: a link to a copy nobody makes is a broken promise.
const MIRRORED_ROUTES = new Set(
  require('../../aeo.config.json').pages.map((p) => p.path.replace(/(.)\/+$/, '$1'))
);

function page({ site, title, description, content, route, assets = {}, structuredData = [], script = null, noindex = false }) {
  const stylesheet = assets['styles.css'] || 'styles.css';
  const fullTitle = route === '/' ? `${site.name} — ${site.tagline}` : `${title} — ${site.name}`;
  const url = `${site.origin}${route === '/' ? '/' : route + '/'}`;
  // noindex: the 404, the /scan tool, and any page that asks for it (the
  // per-record advice pages repeat one guide, so only the guide is indexed).
  const indexable = !noindex && route !== '/404' && route !== '/scan';
  const canonical = indexable ? `\n<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="${url}">` : '\n<meta name="robots" content="noindex">';
  // Link-preview metadata. One static site-wide image rather than a per-page
  // one: a shared card is a strict improvement over the bare text a link
  // previewed as before, and it cannot go stale against a record it does not
  // describe. Deliberately carries no breach-specific text, so a Part 2 record
  // shared as a link reveals nothing its metadata is required to withhold.
  const ogImage = `${site.origin}/assets/og-default.png`;
  const social = indexable
    ? `
<meta property="og:type" content="website">
<meta property="og:site_name" content="${escapeHtml(site.name)}">
<meta property="og:title" content="${escapeHtml(fullTitle)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${url}">
<meta property="og:locale" content="${site.language.replace('-', '_')}">
<meta property="og:image" content="${ogImage}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${escapeHtml(site.name)} — ${escapeHtml(site.tagline)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(fullTitle)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${ogImage}">`
    : '';
  // Structured data is suppressed on noindex pages: describing a page to a
  // crawler that has just been told not to index it is contradictory.
  const structured = indexable ? jsonLd(structuredData) : '';
  const mdPath = route === '/' ? '/index.md' : `${route.replace(/\/+$/, '')}.md`;
  const mdAlternate = indexable && MIRRORED_ROUTES.has(route)
    ? `\n<link rel="alternate" type="text/markdown" href="${site.origin}${mdPath}">`
    : '';
  return `<!doctype html>
<html lang="${site.language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">${ga4Tags(site, assets)}
<title>${escapeHtml(fullTitle)}</title>
<meta name="description" content="${escapeHtml(description)}">${canonical}${social}${structured}
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/assets/icon-192.png">
<link rel="manifest" href="/assets/manifest.json">
<link rel="alternate" type="application/atom+xml" title="${escapeHtml(site.name)}" href="${site.origin}/feed.xml">
<link rel="alternate" type="application/feed+json" title="${escapeHtml(site.name)}" href="${site.origin}/feed.json">${mdAlternate}
<meta name="theme-color" content="#fbfbfa" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#1a1b1d" media="(prefers-color-scheme: dark)">
<link rel="stylesheet" href="/assets/${stylesheet}">
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap">
    <p class="masthead"><a href="/">${escapeHtml(site.name)}</a></p>
    <p class="site-tagline">${escapeHtml(site.tagline)}. Every entry cites a government or court source.</p>
    <nav class="site-nav" aria-label="Main">
      ${navLinks(route)}
    </nav>
    <details class="site-menu">
      <summary>Menu</summary>
      <nav aria-label="Main">
      ${navLinks(route)}
      </nav>
    </details>
  </div>
</header>
<main class="wrap" id="main">
${content}
</main>
<footer class="site-footer">
  <div class="wrap">
    <p>${escapeHtml(site.name)} is a public record compiled from government and court disclosures. It is not a law firm,
    not a settlement administrator, and does not process or advise on claims. Nothing on this site is legal advice.</p>
    <nav class="footer-nav" aria-label="Footer"><a href="/about/">About</a> <a href="/sources/">How this record is compiled</a>
    <a href="/severity/">Severity method</a> <a href="/corrections/">Corrections</a> <a href="/privacy/">Privacy</a> <a href="/feed.xml">Feed</a></nav>
    <p>${
      site.ga4MeasurementId
        ? 'This site uses Google Analytics to measure aggregate traffic; see <a href="/privacy/">Privacy</a>.'
        : 'This site sets no cookies, runs no analytics, and collects no data about its readers.'
    }</p>${
      site.publisher && site.publisher.name
        ? `
    <p class="publisher-line">Published by ${escapeHtml(site.publisher.name)}, ${escapeHtml(
            site.publisher.addressLocality
          )}, ${escapeHtml(site.publisher.addressRegion)}. Corrections: ${escapeHtml(site.publisher.email)}</p>`
        : ''
    }
  </div>
</footer>
${script ? `<script src="${script}" defer></script>` : ''}
</body>
</html>`;
}

module.exports = { page, jsonLd, ga4Bootstrap };
