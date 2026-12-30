#!/usr/bin/env node
/**
 * Symbiotic GEO Static Build Enricher & Connected @graph / Alternate Facts Generator.
 *
 * Zero external npm dependencies (Node 22 stdlib). Given a built static directory:
 * 1. Normalizes or injects a connected `https://schema.org` JSON-LD `@graph` with
 *    canonical `https://` `@id` URIs, zero broken `#` fragments, vertical-aligned `@type`,
 *    primary-source `citation` URIs, methodology disclosures, and honest `dateModified`.
 * 2. Emits `/data/page-facts.json` and wires `<link rel="alternate" type="application/json" href="/data/page-facts.json">`.
 * 3. Emits deterministic `/<indexnow_key>.txt` + `<meta name="indexnow-key">` and verifies/creates
 *    RFC 9309 AI-bot-compliant `robots.txt` and `sitemap.xml` without touching visual CSS stylesheets.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  REQUIRED_AI_AND_SEARCH_BOTS,
  VERTICAL_SCHEMA_TYPES,
  isBotAllowedOnPath,
  parseHtmlDocument,
} from './aeo-geo-lint.mjs';

const DEFAULT_PRIMARY_TYPE_BY_VERTICAL = {
  CALCULATOR_UTILITY: 'WebApplication',
  LIVE_TRACKER: 'Dataset',
  CULINARY_RECIPE: 'Recipe',
  SPORTS_ANALYTICS: 'Dataset',
  EDITORIAL_GUIDE: 'Article',
  B2B_CORE: 'WebPage',
  OTHER: 'WebPage',
};

const EXCLUDED_HTML = new Set(['404.html', '500.html', 'offline.html', '_error.html', '200.html']);
const EXCLUDED_GOVERNANCE_ROUTES = new Set([
  '/privacy',
  '/privacy-policy',
  '/terms',
  '/terms-of-service',
  '/terms-of-use',
  '/affiliate-disclosure',
  '/disclosure',
  '/contact',
  '/cookie-policy',
  '/dmca',
  '/legal',
]);

export function deriveDeterministicIndexNowKey(domainId, canonicalDomain) {
  return crypto
    .createHash('sha256')
    .update(`oakmain-symbiotic-indexnow:v1:${domainId}:${canonicalDomain}`)
    .digest('hex')
    .slice(0, 32);
}

function walkElements(node, visitor, includeHidden = false) {
  for (const child of node.children || []) {
    if (child.type !== 'element') continue;
    const isHidden =
      'hidden' in child.attrs ||
      (child.attrs['aria-hidden'] || '').toLowerCase() === 'true';
    if (!includeHidden && isHidden) continue;
    visitor(child);
    walkElements(child, visitor, includeHidden);
  }
}

function queryAll(root, predicate, includeHidden = false) {
  const out = [];
  walkElements(root, (el) => { if (predicate(el)) out.push(el); }, includeHidden);
  return out;
}

function rawTextOf(node) {
  return (node.children || [])
    .filter((c) => c.type === 'text')
    .map((c) => c.text)
    .join('');
}

function textContentOf(node) {
  const skip = new Set(['script', 'style', 'noscript', 'template']);
  const parts = [];
  function collect(cur) {
    if (cur.type === 'text') {
      parts.push(cur.text);
      return;
    }
    if (cur.type === 'element') {
      if (skip.has(cur.tag)) return;
      if ('hidden' in cur.attrs || (cur.attrs['aria-hidden'] || '').toLowerCase() === 'true') return;
      for (const ch of cur.children) collect(ch);
    }
  }
  collect(node);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function canonicalizeForHash(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalizeForHash);
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (key === 'dateModified') continue;
    out[key] = canonicalizeForHash(value[key]);
  }
  return out;
}

export function computeSubstantiveHashes({ answerLead, structuredTexts, citations, jsonLdGraph }) {
  const bodyPayload = JSON.stringify({
    answer_lead: (answerLead || '').replace(/\s+/g, ' ').trim(),
    structured: (structuredTexts || []).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean),
    citations: Array.from(new Set(citations || [])).sort(),
  });
  const substantiveBodySha256 = crypto.createHash('sha256').update(bodyPayload).digest('hex');
  const graphPayload = JSON.stringify(canonicalizeForHash(jsonLdGraph || {}));
  const jsonldGraphSha256 = crypto.createHash('sha256').update(graphPayload).digest('hex');
  return { substantiveBodySha256, jsonldGraphSha256 };
}

export function buildConnectedSymbioticGraph({
  canonicalOrigin,
  pageUrl,
  brandName,
  pageTitle,
  description,
  vertical = 'CALCULATOR_UTILITY',
  dateModifiedUtc,
  citations = [],
  existingEntities = [],
}) {
  const origin = canonicalOrigin.replace(/\/+$/, '');
  const brand = brandName || pageTitle;
  const existingOrg = existingEntities.find((e) => e && e['@type'] === 'Organization') || {};
  const existingSite = existingEntities.find((e) => e && e['@type'] === 'WebSite') || {};

  const orgId =
    typeof existingOrg['@id'] === 'string' && existingOrg['@id'].startsWith('https://')
      ? existingOrg['@id']
      : `${origin}/#organization`;
  const siteId =
    typeof existingSite['@id'] === 'string' && existingSite['@id'].startsWith('https://')
      ? existingSite['@id']
      : `${origin}/#website`;
  const primaryId = `${pageUrl}#primary`;

  const orgRef = {
    '@type': 'Organization',
    '@id': orgId,
    name: brand,
    url: `${origin}/`,
  };
  const siteRef = {
    '@type': 'WebSite',
    '@id': siteId,
    name: brand,
    url: `${origin}/`,
  };

  const allowedTypes = VERTICAL_SCHEMA_TYPES[vertical] || VERTICAL_SCHEMA_TYPES.OTHER;
  const existingHasAllowedType = existingEntities.some((ent) => {
    const t = ent?.['@type'];
    if (typeof t === 'string') return allowedTypes.has(t);
    if (Array.isArray(t)) return t.some((x) => typeof x === 'string' && allowedTypes.has(x));
    return false;
  });

  const uniqueCitations = Array.from(
    new Set(citations.filter((u) => typeof u === 'string' && u.startsWith('https://'))),
  );

  const graph = [
    {
      ...existingOrg,
      '@type': 'Organization',
      '@id': orgId,
      name: existingOrg.name || brand,
      url: `${origin}/`,
    },
    {
      ...existingSite,
      '@type': 'WebSite',
      '@id': siteId,
      name: existingSite.name || brand,
      url: `${origin}/`,
      publisher: orgRef,
    },
  ];
  delete graph[0]['@context'];
  delete graph[1]['@context'];

  if (!existingHasAllowedType) {
    const primaryType = DEFAULT_PRIMARY_TYPE_BY_VERTICAL[vertical] || 'WebApplication';
    const primaryNode = {
      '@id': primaryId,
      '@type': primaryType,
      name: pageTitle,
      ...(description ? { description } : { description: pageTitle }),
      url: pageUrl,
      ...(primaryType === 'WebApplication' || primaryType === 'SoftwareApplication'
        ? { applicationCategory: 'FinanceApplication', operatingSystem: 'All' }
        : {}),
      ...(primaryType === 'Article' ? { headline: pageTitle, author: orgRef } : {}),
      dateModified: dateModifiedUtc,
      isPartOf: siteRef,
      publisher: orgRef,
      ...(uniqueCitations.length > 0
        ? { citation: uniqueCitations, isBasedOn: uniqueCitations }
        : {}),
    };
    graph.push(primaryNode);
  }

  // Preserve and connect existing rich nodes (WebApplication, Article, BreadcrumbList, ItemList)
  // Emit FAQPage as a sibling connected ld+json script so legacy top-level FAQPage parsers keep working.
  const seenIds = new Set(graph.map((g) => g['@id']));
  const faqBlocks = [];
  let extraIdx = 0;
  for (const ent of existingEntities) {
    if (!ent || typeof ent !== 'object') continue;
    const t = ent['@type'];
    if (t === 'Organization' || t === 'WebSite') continue;
    extraIdx += 1;
    const cleanEnt = { ...ent };
    delete cleanEnt['@context'];
    if (typeof cleanEnt['@id'] !== 'string' || !cleanEnt['@id'].startsWith('https://') || seenIds.has(cleanEnt['@id'])) {
      const slug = (typeof t === 'string' ? t : 'entity').toLowerCase().replace(/[^a-z0-9]+/g, '');
      cleanEnt['@id'] = `${pageUrl}#${slug}-${extraIdx}`;
    }
    seenIds.add(cleanEnt['@id']);

    // Normalize author/publisher/isPartOf so nested schema validators see full typed objects with @id
    if (cleanEnt.publisher && typeof cleanEnt.publisher === 'object') {
      cleanEnt.publisher = orgRef;
    }
    if (cleanEnt.author && typeof cleanEnt.author === 'object' && !Array.isArray(cleanEnt.author)) {
      if (cleanEnt.author['@type'] === 'Organization' || !cleanEnt.author['@type']) {
        cleanEnt.author = orgRef;
      } else if (cleanEnt.author['@id'] && !String(cleanEnt.author['@id']).startsWith('https://')) {
        cleanEnt.author = {
          ...cleanEnt.author,
          '@id': `${origin}/${String(cleanEnt.author['@id']).replace(/^\/+/, '')}`,
        };
      }
    }
    cleanEnt.isPartOf = siteRef;

    if (!cleanEnt.dateModified && (t === 'Article' || t === 'WebApplication' || t === 'FAQPage')) {
      cleanEnt.dateModified = dateModifiedUtc;
    }
    if (
      uniqueCitations.length > 0 &&
      !cleanEnt.citation &&
      (t === 'WebApplication' || t === 'Article' || t === 'Dataset' || t === 'Recipe')
    ) {
      cleanEnt.citation = uniqueCitations;
      cleanEnt.isBasedOn = uniqueCitations;
    }

    if (t === 'FAQPage') {
      faqBlocks.push({ '@context': 'https://schema.org', ...cleanEnt });
    } else {
      graph.push(cleanEnt);
    }
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
    _faqBlocks: faqBlocks,
  };
}

function stripExistingJsonLdScripts(html) {
  const source = String(html);
  const lower = source.toLowerCase();
  let out = '';
  let cursor = 0;

  while (cursor < source.length) {
    const start = lower.indexOf('<script', cursor);
    if (start === -1) {
      out += source.slice(cursor);
      break;
    }
    const tagEnd = lower.indexOf('>', start + 7);
    if (tagEnd === -1) {
      out += source.slice(cursor);
      break;
    }
    const openTag = lower.slice(start, tagEnd + 1);
    const isJsonLd =
      openTag.includes('application/ld+json') &&
      /\btype\s*=\s*["']?application\/ld\+json["']?/i.test(openTag);
    if (!isJsonLd) {
      out += source.slice(cursor, tagEnd + 1);
      cursor = tagEnd + 1;
      continue;
    }
    out += source.slice(cursor, start);
    const closeStart = lower.indexOf('</script', tagEnd + 1);
    if (closeStart === -1) {
      cursor = source.length;
      break;
    }
    const closeEnd = lower.indexOf('>', closeStart + 8);
    cursor = closeEnd === -1 ? source.length : closeEnd + 1;
    while (cursor < source.length && (source[cursor] === ' ' || source[cursor] === '\t' || source[cursor] === '\r' || source[cursor] === '\n')) {
      cursor += 1;
    }
  }

  return out;
}

function listHtmlFiles(distDir) {
  const results = [];
  const skip = new Set(['_aeo_kv', 'node_modules', '.git']);
  function walk(cur) {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory()) {
        if (!skip.has(entry.name)) walk(path.join(cur, entry.name));
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) {
        if (!EXCLUDED_HTML.has(entry.name.toLowerCase())) {
          results.push(path.join(cur, entry.name));
        }
      }
    }
  }
  walk(distDir);
  return results;
}

function routeForFile(distDir, filePath) {
  const rel = path.relative(distDir, filePath).replace(/\\/g, '/');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return `/${rel.slice(0, -'index.html'.length)}`;
  return `/${rel.replace(/\.html$/i, '')}`;
}

export function enrichStaticBuildWithSymbioticGeo({
  distDir,
  domainId,
  canonicalOrigin,
  brandName = '',
  vertical = 'CALCULATOR_UTILITY',
  dateModifiedUtc = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  indexNowKey = '',
  defaultCitations = [],
  factsRoute = '/data/page-facts.json',
}) {
  const resolvedDist = path.resolve(distDir);
  const origin = canonicalOrigin.replace(/\/+$/, '');
  const canonicalDomain = new URL(origin).hostname.replace(/^www\./, '');
  const keyToken = (indexNowKey || deriveDeterministicIndexNowKey(domainId, canonicalDomain)).trim();

  // 1. Write deterministic IndexNow verification key file
  fs.writeFileSync(path.join(resolvedDist, `${keyToken}.txt`), `${keyToken}\n`, 'utf8');

  // 2. Ensure RFC 9309 AI-bot-compliant robots.txt
  const robotsPath = path.join(resolvedDist, 'robots.txt');
  let robotsTxt = fs.existsSync(robotsPath) ? fs.readFileSync(robotsPath, 'utf8') : '';
  const missingBotAllows =
    !robotsTxt.trim() ||
    REQUIRED_AI_AND_SEARCH_BOTS.some((bot) => !isBotAllowedOnPath(robotsTxt, bot, '/'));
  if (missingBotAllows) {
    const allowHeader = [
      ...REQUIRED_AI_AND_SEARCH_BOTS.map((b) => `User-agent: ${b}`),
      'Allow: /',
      '',
      'User-agent: *',
      'Allow: /',
      '',
      `Sitemap: ${origin}/sitemap.xml`,
      '',
    ].join('\n');
    robotsTxt = allowHeader;
    fs.writeFileSync(robotsPath, robotsTxt, 'utf8');
  }

  const htmlFiles = listHtmlFiles(resolvedDist);
  const pageFactsEntries = [];
  const sitemapUrls = [];

  // Pre-load per-URL <lastmod> from existing sitemap.xml so JSON-LD dateModified
  // never disagrees with content-hash-derived sitemap <lastmod> claims.
  const sitemapLastmodByUrl = new Map();
  const existingSitemapPath = path.join(resolvedDist, 'sitemap.xml');
  if (fs.existsSync(existingSitemapPath)) {
    const smXml = fs.readFileSync(existingSitemapPath, 'utf8');
    for (const m of smXml.matchAll(/<url>([\s\S]*?)<\/url>/gi)) {
      const loc = (/<loc>([^<]+)<\/loc>/i.exec(m[1]) || [])[1]?.trim();
      const lm = (/<lastmod>([^<]+)<\/lastmod>/i.exec(m[1]) || [])[1]?.trim();
      if (loc && lm) sitemapLastmodByUrl.set(loc, lm);
    }
  }

  for (const htmlFile of htmlFiles) {
    let rawHtml = fs.readFileSync(htmlFile, 'utf8');
    const doc = parseHtmlDocument(rawHtml);
    if (
      queryAll(doc, (el) => el.tag === 'meta' && (el.attrs['http-equiv'] || '').toLowerCase() === 'refresh', true)
        .length > 0
    ) {
      continue;
    }

    const route = routeForFile(resolvedDist, htmlFile);
    const normRoute = (route === '/' ? '/' : route.replace(/\/+$/, '')).toLowerCase();
    const isNoindex =
      queryAll(
        doc,
        (el) =>
          el.tag === 'meta' &&
          ['robots', 'googlebot'].includes((el.attrs.name || '').toLowerCase()) &&
          /\b(?:noindex|none)\b/i.test(el.attrs.content || ''),
        true,
      ).length > 0;
    if (isNoindex || EXCLUDED_GOVERNANCE_ROUTES.has(normRoute)) {
      continue;
    }
    const pageUrl = `${origin}${route}`;
    sitemapUrls.push(pageUrl);

    const titleEl = queryAll(doc, (el) => el.tag === 'title', true)[0];
    const pageTitle = titleEl ? rawTextOf(titleEl).replace(/\s+/g, ' ').trim() : brandName || canonicalDomain;
    const descEl = queryAll(
      doc,
      (el) => el.tag === 'meta' && (el.attrs.name || '').toLowerCase() === 'description',
      true,
    )[0];
    const description = descEl?.attrs.content?.trim() || '';

    // Collect external https:// primary-source citations from DOM + existing JSON-LD + defaults
    const siteApex = canonicalDomain.toLowerCase();
    const citations = [...defaultCitations];
    for (const a of queryAll(doc, (el) => el.tag === 'a' && Boolean(el.attrs.href))) {
      const href = a.attrs.href.trim();
      if (!href.startsWith('https://')) continue;
      try {
        const host = new URL(href).hostname.replace(/^www\./, '').toLowerCase();
        if (host !== siteApex) citations.push(href);
      } catch {
        // ignore
      }
    }

    const existingEntities = [];
    for (const s of queryAll(
      doc,
      (el) => el.tag === 'script' && (el.attrs.type || '').toLowerCase().trim() === 'application/ld+json',
      true,
    )) {
      try {
        const parsed = JSON.parse(rawTextOf(s));
        if (Array.isArray(parsed?.['@graph'])) existingEntities.push(...parsed['@graph']);
        else if (Array.isArray(parsed)) existingEntities.push(...parsed);
        else if (parsed && typeof parsed === 'object') existingEntities.push(parsed);
      } catch {
        // replaced cleanly below
      }
    }

    // Preserve page's own honest dateModified (from existing JSON-LD, sitemap <lastmod>, or visible <time datetime>)
    let pageDateModified = existingEntities.map((e) => e?.dateModified).find((d) => typeof d === 'string' && d.trim());
    if (!pageDateModified && sitemapLastmodByUrl.has(pageUrl)) {
      pageDateModified = sitemapLastmodByUrl.get(pageUrl);
    }
    if (!pageDateModified) {
      const timeMatch = /Last\s+(?:updated|verified|reviewed)[\s\S]{0,60}?datetime=["'](\d{4}-\d{2}-\d{2}(?:T[^"']+)?)["']/i.exec(
        rawHtml,
      );
      if (timeMatch) pageDateModified = timeMatch[1];
    }
    if (!pageDateModified) {
      const textDateMatch = /Last\s+(?:updated|verified|reviewed)\s*[:\-–]?\s*(\d{4}-\d{2}-\d{2})/i.exec(rawHtml);
      if (textDateMatch) pageDateModified = textDateMatch[1];
    }
    const effectiveDateModified = pageDateModified || dateModifiedUtc;

    const connectedGraph = buildConnectedSymbioticGraph({
      canonicalOrigin: origin,
      pageUrl,
      brandName: brandName || pageTitle,
      pageTitle,
      description,
      vertical,
      dateModifiedUtc: effectiveDateModified,
      citations,
      existingEntities,
    });

    // Replace existing ld+json scripts with synchronized connected @graph using linear index scanner
    rawHtml = stripExistingJsonLdScripts(rawHtml).replace(/\r\n/g, '\n');

    const headInjections = [];
    if (!/<link\b[^>]*rel=["']canonical["']/i.test(rawHtml)) {
      headInjections.push(`  <link rel="canonical" href="${pageUrl}">`);
    }
    if (!/<meta\b[^>]*name=["']indexnow-key["']/i.test(rawHtml)) {
      headInjections.push(`  <meta name="indexnow-key" content="${keyToken}">`);
    }
    if (!/<link\b[^>]*type=["']application\/json["']/i.test(rawHtml)) {
      headInjections.push(`  <link rel="alternate" type="application/json" href="${factsRoute}">`);
    }
    const { _faqBlocks = [], ...graphDoc } = connectedGraph;
    headInjections.push(
      `  <script type="application/ld+json">${JSON.stringify(graphDoc).replace(/</g, '\\u003c')}</script>`,
    );
    for (const faqDoc of _faqBlocks) {
      headInjections.push(
        `  <script type="application/ld+json">${JSON.stringify(faqDoc).replace(/</g, '\\u003c')}</script>`,
      );
    }

    if (/<\/head>/i.test(rawHtml)) {
      rawHtml = rawHtml.replace(/<\/head>/i, `${headInjections.join('\n')}\n</head>`);
    }

    fs.writeFileSync(htmlFile, rawHtml, 'utf8');

    // Extract answer lead + structured text for page-facts.json
    const updatedDoc = parseHtmlDocument(rawHtml);
    const ansEl =
      queryAll(updatedDoc, (el) => 'data-aeo-answer' in el.attrs)[0] ||
      queryAll(updatedDoc, (el) => (el.attrs.class || '').split(/\s+/).includes('aeo-bluf'))[0] ||
      queryAll(updatedDoc, (el) => el.tag === 'p')[0];
    const answerLead = ansEl ? textContentOf(ansEl) : '';
    const structuredTexts = queryAll(updatedDoc, (el) => ['table', 'dl', 'ol', 'ul'].includes(el.tag)).map((el) =>
      textContentOf(el),
    );
    const uniqueCitations = Array.from(new Set(citations.filter((u) => u.startsWith('https://'))));
    const { substantiveBodySha256, jsonldGraphSha256 } = computeSubstantiveHashes({
      answerLead,
      structuredTexts,
      citations: uniqueCitations,
      jsonLdGraph: connectedGraph,
    });

    pageFactsEntries.push({
      page_url: pageUrl,
      route,
      title: pageTitle,
      vertical,
      date_modified_utc: effectiveDateModified,
      answer_lead: answerLead,
      citations: uniqueCitations,
      substantive_body_sha256: substantiveBodySha256,
      jsonld_graph_sha256: jsonldGraphSha256,
    });
  }

  // 3. Emit sitemap.xml if not already present
  const sitemapPath = path.join(resolvedDist, 'sitemap.xml');
  if (!fs.existsSync(sitemapPath) && !fs.existsSync(path.join(resolvedDist, 'sitemap-index.xml'))) {
    const urlEntries = sitemapUrls
      .map((u) => `  <url><loc>${u}</loc><lastmod>${dateModifiedUtc.slice(0, 10)}</lastmod></url>`)
      .join('\n');
    fs.writeFileSync(
      sitemapPath,
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries}\n</urlset>\n`,
      'utf8',
    );
  }

  // 4. Write machine-readable /data/page-facts.json artifact
  const factsDiskPath = path.join(resolvedDist, factsRoute.replace(/^\/+/, ''));
  fs.mkdirSync(path.dirname(factsDiskPath), { recursive: true });
  const factsPayload = {
    schema_version: '1.0.0',
    domain_id: domainId,
    canonical_origin: origin,
    indexnow_key: keyToken,
    generated_at_utc: dateModifiedUtc,
    pages: pageFactsEntries,
  };
  fs.writeFileSync(factsDiskPath, `${JSON.stringify(factsPayload, null, 2)}\n`, 'utf8');

  return {
    domain_id: domainId,
    canonical_origin: origin,
    indexnow_key: keyToken,
    facts_route: factsRoute,
    pages_enriched: pageFactsEntries.length,
    facts_payload: factsPayload,
  };
}

function parseCli(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dist-dir' && argv[i + 1]) opts.distDir = argv[++i];
    else if (a === '--domain-id' && argv[i + 1]) opts.domainId = argv[++i];
    else if (a === '--canonical-origin' && argv[i + 1]) opts.canonicalOrigin = argv[++i];
    else if (a === '--brand-name' && argv[i + 1]) opts.brandName = argv[++i];
    else if (a === '--vertical' && argv[i + 1]) opts.vertical = argv[++i];
    else if (a === '--date-modified' && argv[i + 1]) opts.dateModifiedUtc = argv[++i];
    else if (a === '--indexnow-key' && argv[i + 1]) opts.indexNowKey = argv[++i];
    else if (a === '--citation' && argv[i + 1]) {
      opts.defaultCitations = opts.defaultCitations || [];
      opts.defaultCitations.push(argv[++i]);
    } else if (a === '--facts-route' && argv[i + 1]) opts.factsRoute = argv[++i];
    else if (a === '--help' || a === '-h') opts.help = true;
  }
  return opts;
}

function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.help || !opts.distDir || !opts.domainId || !opts.canonicalOrigin) {
    console.log(
      'Usage: node scripts/build-symbiotic-geo.mjs --dist-dir DIR --domain-id dom_slug --canonical-origin https://domain.tld [--vertical ENUM] [--citation URL]',
    );
    return opts.help ? 0 : 1;
  }
  const summary = enrichStaticBuildWithSymbioticGeo(opts);
  console.log(
    `build-symbiotic-geo complete: domain=${summary.domain_id} pages=${summary.pages_enriched} indexnow=/${summary.indexnow_key}.txt facts=${summary.facts_route}`,
  );
  return 0;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  process.exitCode = main();
}
