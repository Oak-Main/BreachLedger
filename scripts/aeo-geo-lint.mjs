#!/usr/bin/env node
/**
 * Symbiotic AEO + GEO Deterministic CI Linter (Rules AGL-001 through AGL-006)
 *
 * Supports standalone 1:1 domain repositories, `sites/*` monorepo targets
 * (e.g., Oak-Main/utility-engine), and multi-domain single-codebase repos
 * (e.g., Oak-Main/Disney-Guide), emitting D1-compatible `aeo_geo_findings` JSON.
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VALID_VERTICALS = new Set([
  'CALCULATOR_UTILITY',
  'LIVE_TRACKER',
  'CULINARY_RECIPE',
  'SPORTS_ANALYTICS',
  'EDITORIAL_GUIDE',
  'B2B_CORE',
  'OTHER',
]);

export const VALID_LAYOUT_LOCKS = new Set([
  'STANDARD',
  'LAYOUT_FREEZE',
  'GOLDEN_MASTER_LOCKED',
]);

export const VALID_DELIVERY_MODES = new Set([
  'STATIC_HTML',
  'EDGE_INJECTED',
]);

export const VERTICAL_SCHEMA_TYPES = {
  CALCULATOR_UTILITY: new Set(['SoftwareApplication', 'WebApplication', 'FinancialProduct', 'WebPage']),
  LIVE_TRACKER: new Set(['Dataset', 'LiveBlogPosting', 'Event', 'WebApplication']),
  CULINARY_RECIPE: new Set(['Recipe', 'DefinedTermSet', 'ItemList']),
  SPORTS_ANALYTICS: new Set(['Dataset', 'SportsEvent', 'SportsOrganization', 'AnalysisNewsArticle']),
  EDITORIAL_GUIDE: new Set(['Article', 'TechArticle', 'FAQPage', 'QAPage', 'Guide']),
  B2B_CORE: new Set(['Organization', 'Service', 'SoftwareApplication', 'WebPage']),
  OTHER: new Set(['WebPage', 'Article', 'Dataset', 'SoftwareApplication']),
};

export const REQUIRED_AI_AND_SEARCH_BOTS = [
  'Googlebot',
  'Bingbot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'PerplexityBot',
  'ClaudeBot',
];

const SECRET_DETECTORS = [
  {
    id: 'GITHUB_CLASSIC_PAT',
    regex: /\bghp_[A-Za-z0-9]{16,}\b/,
  },
  {
    id: 'GITHUB_FINE_GRAINED_PAT',
    regex: /\bgithub_pat_[A-Za-z0-9_]{16,}\b/,
  },
  {
    id: 'API_SK_SECRET',
    regex: /\bsk-(?:proj-|live-|test-|ant-)?[A-Za-z0-9_-]{16,}\b/,
  },
  {
    id: 'CLOUDFLARE_API_TOKEN_LITERAL',
    regex: /\bCLOUDFLARE_API_TOKEN\s*=\s*['"]?(?!\$\{\{|\$[A-Z_]|process\.env|YOUR_|REPLACE_|<)[A-Za-z0-9_-]{16,}['"]?/,
  },
  {
    id: 'PEM_PRIVATE_KEY_HEADER',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/,
  },
];

const LAYOUT_STYLESHEET_RE = /(?:^|\/)(?:[^/]+\.(?:css|scss|sass|less)|tailwind\.config\.(?:js|cjs|mjs|ts))$/i;
const INDEXNOW_KEY_FILE_RE = /^[a-f0-9-]{16,128}\.txt$/i;
const EXCLUDED_TXT_FILES = new Set(['robots.txt', 'llms.txt', 'humans.txt', 'ads.txt', 'app-ads.txt', 'security.txt']);
const EXCLUDED_HTML_BASENAMES = new Set(['404.html', '500.html', 'offline.html', '_error.html', '200.html']);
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
const VERIFICATION_STUB_RE = /^(?:google[a-f0-9]{8,}|yandex_[a-f0-9]+|pinterest-[a-f0-9]+|bingsiteauth)\.html$/i;
const METHODOLOGY_SIGNAL_RE = /\b(?:methodology|formula|how\s+(?:it|we|this)\s+(?:is\s+)?(?:calculated|calculate|compute|computed|modeled|model|scored|score)|calculation\s+method|scoring\s+model)\b/i;

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title']);

function defaultReportPath() {
  if (process.platform === 'win32' && !fs.existsSync('/tmp')) {
    return path.join(os.tmpdir(), 'aeo-geo-lint-report.json');
  }
  return '/tmp/aeo-geo-lint-report.json';
}

function toPosixPath(p) {
  return p.replace(/\\/g, '/');
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return String(str).replace(
    /&(?:(nbsp)|(amp)|(lt)|(gt)|(quot)|(?:#39|apos)|#x([0-9a-f]+)|#([0-9]+));/gi,
    (_m, nbsp, amp, lt, gt, quot, hex, dec) => {
      if (nbsp) return ' ';
      if (amp) return '&';
      if (lt) return '<';
      if (gt) return '>';
      if (quot) return '"';
      if (hex) return String.fromCodePoint(parseInt(hex, 16));
      if (dec) return String.fromCodePoint(parseInt(dec, 10));
      return "'";
    },
  );
}

function normalizeWhitespace(str) {
  return decodeHtmlEntities(str).replace(/\s+/g, ' ').trim();
}

function countWords(str) {
  const cleaned = normalizeWhitespace(str);
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

/**
 * Lightweight deterministic HTML DOM parser built purely on Node 22 primitives.
 */
function parseHtmlAttributes(attrSource) {
  const attrs = {};
  const attrRe = /([A-Za-z_:][-A-Za-z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = attrRe.exec(attrSource)) !== null) {
    const key = match[1].toLowerCase();
    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeHtmlEntities(rawVal);
  }
  return attrs;
}

export function parseHtmlDocument(html) {
  const root = { type: 'root', tag: 'root', attrs: {}, children: [], parent: null };
  let current = root;
  const len = html.length;
  let idx = 0;

  while (idx < len) {
    const lt = html.indexOf('<', idx);
    if (lt === -1) {
      const text = html.slice(idx);
      if (text) current.children.push({ type: 'text', text, parent: current });
      break;
    }
    if (lt > idx) {
      current.children.push({ type: 'text', text: html.slice(idx, lt), parent: current });
    }

    if (html.startsWith('<!--', lt)) {
      const endComment = html.indexOf('-->', lt + 4);
      idx = endComment === -1 ? len : endComment + 3;
      continue;
    }

    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const gt = html.indexOf('>', lt + 2);
      idx = gt === -1 ? len : gt + 1;
      continue;
    }

    if (html.startsWith('</', lt)) {
      const gt = html.indexOf('>', lt + 2);
      if (gt === -1) break;
      const closeTag = html.slice(lt + 2, gt).trim().toLowerCase();
      let cursor = current;
      while (cursor && cursor.type !== 'root') {
        if (cursor.tag === closeTag) {
          current = cursor.parent || root;
          break;
        }
        cursor = cursor.parent;
      }
      idx = gt + 1;
      continue;
    }

    // Parse start tag respecting quoted attribute values containing '>'
    let cursorIdx = lt + 1;
    let quote = null;
    while (cursorIdx < len) {
      const ch = html[cursorIdx];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      cursorIdx += 1;
    }
    if (cursorIdx >= len) break;

    const rawInside = html.slice(lt + 1, cursorIdx).trim();
    const selfClosing = rawInside.endsWith('/');
    const cleanedInside = selfClosing ? rawInside.slice(0, -1).trim() : rawInside;
    const tagMatch = /^([A-Za-z][A-Za-z0-9:-]*)(?:\s+([\s\S]*))?$/.exec(cleanedInside);
    if (!tagMatch) {
      idx = cursorIdx + 1;
      continue;
    }

    const tag = tagMatch[1].toLowerCase();
    const attrs = parseHtmlAttributes(tagMatch[2] || '');
    const node = { type: 'element', tag, attrs, children: [], parent: current };
    current.children.push(node);
    idx = cursorIdx + 1;

    if (RAW_TEXT_TAGS.has(tag) && !selfClosing) {
      const closeRe = new RegExp(`</${tag}\\s*>`, 'ig');
      closeRe.lastIndex = idx;
      const closeMatch = closeRe.exec(html);
      if (closeMatch) {
        const rawInner = html.slice(idx, closeMatch.index);
        if (rawInner) node.children.push({ type: 'text', text: rawInner, parent: node });
        idx = closeMatch.index + closeMatch[0].length;
      } else {
        const rawInner = html.slice(idx);
        if (rawInner) node.children.push({ type: 'text', text: rawInner, parent: node });
        idx = len;
      }
      continue;
    }

    if (!selfClosing && !VOID_TAGS.has(tag)) {
      current = node;
    }
  }

  return root;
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

function textContentOf(node) {
  const skipped = new Set(['script', 'style', 'noscript', 'template']);
  const parts = [];
  function collect(cur) {
    if (cur.type === 'text') {
      parts.push(cur.text);
      return;
    }
    if (cur.type === 'element') {
      if (skipped.has(cur.tag)) return;
      if ('hidden' in cur.attrs || (cur.attrs['aria-hidden'] || '').toLowerCase() === 'true') {
        return;
      }
      for (const ch of cur.children) collect(ch);
    }
  }
  collect(node);
  return normalizeWhitespace(parts.join(' '));
}

function rawTextOf(node) {
  return (node.children || [])
    .filter((ch) => ch.type === 'text')
    .map((ch) => ch.text)
    .join('');
}

function queryAll(root, predicate, includeHidden = false) {
  const matches = [];
  walkElements(
    root,
    (el) => {
      if (predicate(el)) matches.push(el);
    },
    includeHidden,
  );
  return matches;
}

/**
 * RFC 9309 robots.txt group inheritance parser.
 * Specific User-agent matching groups override wildcard `*`.
 */
export function parseRobotsTxt(robotsContent) {
  const groups = [];
  let currentAgents = [];
  let currentRules = [];
  let seenRuleInGroup = false;

  const lines = robotsContent.split(/\r?\n/);
  for (const rawLine of lines) {
    const hashIdx = rawLine.indexOf('#');
    const line = (hashIdx === -1 ? rawLine : rawLine.slice(0, hashIdx)).trim();
    if (!line) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const directive = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (directive === 'user-agent') {
      if (seenRuleInGroup && currentAgents.length > 0) {
        groups.push({ agents: currentAgents, rules: currentRules });
        currentAgents = [];
        currentRules = [];
        seenRuleInGroup = false;
      }
      if (value) currentAgents.push(value.toLowerCase());
    } else if (directive === 'allow' || directive === 'disallow') {
      if (currentAgents.length === 0) continue;
      seenRuleInGroup = true;
      currentRules.push({ type: directive, path: value });
    }
  }
  if (currentAgents.length > 0) {
    groups.push({ agents: currentAgents, rules: currentRules });
  }
  return groups;
}

function ruleMatchesPath(rulePath, targetPath) {
  if (!rulePath) return false;
  const anchoredEnd = rulePath.endsWith('$');
  const cleanPattern = anchoredEnd ? rulePath.slice(0, -1) : rulePath;
  const escaped = cleanPattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  const regex = new RegExp(`^${escaped}${anchoredEnd ? '$' : ''}`);
  return regex.test(targetPath);
}

export function isBotAllowedOnPath(robotsContent, botName, targetPath = '/') {
  const groups = parseRobotsTxt(robotsContent);
  const botLower = botName.toLowerCase();

  // RFC 9309: merge rules across all groups matching the exact user-agent token;
  // fall back to wildcard '*' ONLY when no specific group matches.
  const specificRules = [];
  const wildcardRules = [];
  let matchedSpecificGroup = false;
  for (const grp of groups) {
    if (grp.agents.includes(botLower)) {
      matchedSpecificGroup = true;
      specificRules.push(...grp.rules);
    }
    if (grp.agents.includes('*')) {
      wildcardRules.push(...grp.rules);
    }
  }

  const effectiveRules = matchedSpecificGroup ? specificRules : wildcardRules;
  if (effectiveRules.length === 0) return true;

  let bestRule = null;
  let bestLen = -1;
  for (const rule of effectiveRules) {
    if (!rule.path) continue; // Empty Disallow allows everything
    if (!ruleMatchesPath(rule.path, targetPath)) continue;
    const ruleLen = rule.path.length;
    if (ruleLen > bestLen || (ruleLen === bestLen && rule.type === 'allow')) {
      bestRule = rule;
      bestLen = ruleLen;
    }
  }

  if (!bestRule) return true;
  return bestRule.type === 'allow';
}

function deterministicFindingId(domainId, pageUrl, ruleCode, discriminator) {
  const digest = crypto
    .createHash('sha256')
    .update(`${domainId}|${pageUrl}|${ruleCode}|${discriminator}`)
    .digest('hex')
    .slice(0, 24);
  return `fnd_${digest}`;
}

function derivePageRoute(distDir, htmlFilePath) {
  const rel = toPosixPath(path.relative(distDir, htmlFilePath));
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) {
    return `/${rel.slice(0, -'index.html'.length)}`;
  }
  if (rel.endsWith('.html')) {
    return `/${rel.slice(0, -'.html'.length)}`;
  }
  return `/${rel}`;
}

function normalizeInternalPath(pathname) {
  if (!pathname || pathname === '/') return '/';
  let clean = pathname.replace(/\/index\.html$/i, '/').replace(/\.html$/i, '');
  if (!clean.startsWith('/')) clean = `/${clean}`;
  if (clean.length > 1 && clean.endsWith('/')) clean = clean.slice(0, -1);
  return clean || '/';
}

function autoDetectDistDir(targetDir, explicitDistDir) {
  if (explicitDistDir) {
    return path.resolve(targetDir, explicitDistDir);
  }
  for (const candidate of ['dist', 'public', 'build', 'out']) {
    const full = path.join(targetDir, candidate);
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
      return full;
    }
  }
  return targetDir;
}

function listHtmlFilesRecursive(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  const skipDirs = new Set(['node_modules', '.git', '_aeo_kv', '.wrangler', '.aeo-geo-toolkit']);
  function walk(currentDir) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name)) walk(path.join(currentDir, entry.name));
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) {
        results.push(path.join(currentDir, entry.name));
      }
    }
  }
  walk(dir);
  return results;
}

function loadDiffText({ workspaceDir, diffFile, diffText, gitBase }) {
  if (typeof diffText === 'string') return diffText;
  if (diffFile) {
    const resolved = path.resolve(workspaceDir, diffFile);
    if (fs.existsSync(resolved)) {
      return fs.readFileSync(resolved, 'utf8');
    }
  }
  const gitDir = path.join(workspaceDir, '.git');
  if (!fs.existsSync(gitDir)) return '';
  try {
    const args = gitBase
      ? ['diff', '--unified=0', `${gitBase}...HEAD`]
      : ['diff', '--unified=0', 'HEAD'];
    return execFileSync('git', args, {
      cwd: workspaceDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return '';
  }
}

function scanDiffForSecretsAndLocks(diffContent, targetSubpath, layoutLockStatus, prLabelsSet) {
  const secretHits = [];
  const changedFiles = new Set();
  let currentFile = '(diff)';

  for (const line of diffContent.split(/\r?\n/)) {
    const diffHeader = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (diffHeader) {
      currentFile = toPosixPath(diffHeader[2].trim());
      changedFiles.add(currentFile);
      continue;
    }
    const plusFile = /^\+\+\+ b\/(.+)$/.exec(line);
    if (plusFile) {
      currentFile = toPosixPath(plusFile[1].trim());
      changedFiles.add(currentFile);
      continue;
    }
    if (!line.startsWith('+') || line.startsWith('+++')) continue;

    const addedContent = line.slice(1);
    for (const detector of SECRET_DETECTORS) {
      if (detector.regex.test(addedContent)) {
        secretHits.push({
          file: currentFile,
          detectorId: detector.id,
        });
      }
    }
  }

  const lockViolations = [];
  const isLocked = layoutLockStatus === 'LAYOUT_FREEZE' || layoutLockStatus === 'GOLDEN_MASTER_LOCKED';
  const hasOverride = prLabelsSet.has('override-layout-lock');
  if (isLocked && !hasOverride) {
    const normSub = targetSubpath === '.' ? '' : `${toPosixPath(targetSubpath).replace(/^\/+|\/+$/g, '')}/`;
    for (const file of sortedStrings(changedFiles)) {
      if (normSub && !file.startsWith(normSub)) continue;
      if (LAYOUT_STYLESHEET_RE.test(file)) {
        lockViolations.push(file);
      }
    }
  }

  return { secretHits, lockViolations };
}

function sortedStrings(iterable) {
  return Array.from(iterable).sort((a, b) => a.localeCompare(b));
}

function loadEdgeManifest(targetDir, distDir, explicitManifestPath) {
  const candidates = explicitManifestPath
    ? [path.resolve(targetDir, explicitManifestPath)]
    : [
        path.join(targetDir, 'aeo-edge-manifest.json'),
        path.join(distDir, 'aeo-edge-manifest.json'),
      ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return JSON.parse(fs.readFileSync(candidate, 'utf8'));
    }
  }
  return {};
}

function hasHttpsSchemaOrgContext(ctx) {
  if (!ctx) return false;
  if (typeof ctx === 'string') {
    return /^https:\/\/schema\.org\/?$/i.test(ctx.trim());
  }
  if (Array.isArray(ctx)) {
    return ctx.some((item) => hasHttpsSchemaOrgContext(item));
  }
  if (typeof ctx === 'object') {
    const vocab = ctx['@vocab'] || ctx.schema;
    return typeof vocab === 'string' && /^https:\/\/schema\.org\/?$/i.test(vocab.trim());
  }
  return false;
}

function collectIdReferences(value, outRefs, isRootSelf = false) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectIdReferences(item, outRefs, false);
    return;
  }
  if (!isRootSelf && typeof value['@id'] === 'string') {
    outRefs.add(value['@id']);
  }
  for (const [k, v] of Object.entries(value)) {
    if (k === '@id' || k === '@context') continue;
    collectIdReferences(v, outRefs, false);
  }
}

// A static key is evidence only when its entire trimmed body matches its root filename.
export function validIndexNowFilename(name) {
  return INDEXNOW_KEY_FILE_RE.test(name) && !EXCLUDED_TXT_FILES.has(name.toLowerCase());
}

function matchesIndexNowFile(dir, name) {
  if (!validIndexNowFilename(name)) return false;
  const file = path.join(dir, name);
  return fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() &&
    fs.readFileSync(file, 'utf8').trim() === name.slice(0, -4);
}

function externalSource(value, origin) {
  if (typeof value !== 'string') return false;
  const href = value.trim();
  if (!/^https:\/\/[^/?#]/i.test(href) || /[\s\\<>]/.test(href)) return false;
  try {
    const url = new URL(href);
    const host = url.hostname.replace(/\.$/, '');
    const site = new URL(origin).hostname.replace(/^www\./, '').replace(/\.$/, '');
    return Boolean(host && site && !url.username && !url.password &&
      host !== site && !host.endsWith('.' + site));
  } catch {
    return false;
  }
}

// Share one visible-source policy across build, lint, live inspection and change detection.
// Defaults are deliberate caller inputs. Never infer provenance from an outbound link alone.
export function collectSourceLinks(doc, origin, defaults = []) {
  const sources = new Set();
  function add(value) {
    if (externalSource(value, origin)) sources.add(value.trim().replace(/^https:/i, 'https:'));
  }
  for (const value of defaults) add(value);
  for (const a of queryAll(doc, (el) => el.tag === 'a' && Boolean(el.attrs.href))) {
    if (/\b(?:sponsored|nofollow|ugc)\b/i.test(a.attrs.rel || '')) continue;
    let marked = false;
    for (let node = a; node && node.type === 'element'; node = node.parent) {
      if (['nav', 'footer', 'template', 'noscript', 'header'].includes(node.tag) ||
          /^(navigation|contentinfo|banner)$/i.test((node.attrs.role || '').trim())) {
        marked = false;
        break;
      }
      if ('data-geo-provenance' in node.attrs) marked = true;
    }
    if (marked) add(a.attrs.href);
  }
  return [...sources];
}

export function hasPrimarySource(doc, nodes, origin) {
  return collectSourceLinks(doc, origin).length > 0 ||
    extractProvenanceUrlsFromJsonLd(nodes).some((url) => externalSource(url, origin));
}

function extractProvenanceUrlsFromJsonLd(nodes) {
  const urls = [];
  function grab(val) {
    if (!val) return;
    if (typeof val === 'string') {
      if (val.startsWith('https://')) urls.push(val);
      return;
    }
    if (Array.isArray(val)) {
      for (const item of val) grab(item);
      return;
    }
    if (typeof val === 'object') {
      for (const key of ['@id', 'url', 'sameAs']) {
        if (typeof val[key] === 'string' && val[key].startsWith('https://')) {
          urls.push(val[key]);
        }
      }
    }
  }

  function scanObj(obj) {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
      for (const item of obj) scanObj(item);
      return;
    }
    if ('citation' in obj) grab(obj.citation);
    if ('isBasedOn' in obj) grab(obj.isBasedOn);
    for (const v of Object.values(obj)) {
      if (v && typeof v === 'object') scanObj(v);
    }
  }

  scanObj(nodes);
  return urls;
}

function extractDateModifiedValues(nodes) {
  const dates = [];
  function scan(obj) {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
      for (const item of obj) scan(item);
      return;
    }
    if (typeof obj.dateModified === 'string') {
      dates.push(obj.dateModified.trim());
    }
    for (const v of Object.values(obj)) {
      if (v && typeof v === 'object') scan(v);
    }
  }
  scan(nodes);
  return dates;
}

function parseStrictIso8601Date(raw) {
  const isoRe = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(Z|[+-]\d{2}:\d{2}))?$/;
  const match = isoRe.exec(raw);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day
  ) {
    return null;
  }

  const normalized = match[4] ? raw : `${raw}T00:00:00Z`;
  const ts = Date.parse(normalized);
  return Number.isNaN(ts) ? null : ts;
}

function extractLeadSummaryBlock(docRoot) {
  const explicitAnswers = queryAll(docRoot, (el) => 'data-aeo-answer' in el.attrs);
  if (explicitAnswers.length > 0) {
    return textContentOf(explicitAnswers[0]);
  }

  const blufEls = queryAll(docRoot, (el) => {
    const cls = (el.attrs.class || '').split(/\s+/);
    return cls.includes('aeo-bluf');
  });
  if (blufEls.length > 0) {
    return textContentOf(blufEls[0]);
  }

  // Walk in document order: find primary <h1> (or <h2>) and select the first substantive <p> after it.
  const ordered = [];
  walkElements(docRoot, (el) => ordered.push(el));
  const headingIdx = ordered.findIndex((el) => el.tag === 'h1' || el.tag === 'h2');
  const startIdx = headingIdx === -1 ? 0 : headingIdx + 1;

  const candidateParagraphs = [];
  for (let i = startIdx; i < ordered.length; i += 1) {
    const el = ordered[i];
    if (el.tag !== 'p') continue;
    const text = textContentOf(el);
    if (!text) continue;
    const cls = (el.attrs.class || '').split(/\s+/);
    const isFreshnessMeta =
      cls.includes('aeo-freshness') || /^last\s+updated\s*:/i.test(text);
    candidateParagraphs.push({ text, isFreshnessMeta });
  }

  const nonMeta = candidateParagraphs.find((p) => !p.isFreshnessMeta);
  if (nonMeta) return nonMeta.text;
  return candidateParagraphs[0]?.text || '';
}

function hasMethodologyDisclosure(docRoot) {
  const tagged = queryAll(docRoot, (el) => 'data-geo-methodology' in el.attrs);
  if (tagged.some((el) => textContentOf(el).length > 0)) return true;

  const headingsAndSections = queryAll(docRoot, (el) =>
    ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section'].includes(el.tag),
  );
  for (const el of headingsAndSections) {
    const idAttr = el.attrs.id || '';
    if (METHODOLOGY_SIGNAL_RE.test(idAttr)) return true;
    if (el.tag.startsWith('h') && METHODOLOGY_SIGNAL_RE.test(textContentOf(el))) {
      return true;
    }
  }
  return false;
}

/**
 * Core deterministic runner for Symbiotic AEO + GEO lint rules AGL-001..AGL-006.
 */
export function runAeoGeoLint(rawOptions = {}) {
  const workspaceDir = path.resolve(rawOptions.workspaceDir || process.env.WORKSPACE_DIR || process.cwd());
  const subpath = (rawOptions.subpath || process.env.TARGET_SUBPATH || '.').trim() || '.';
  const targetDir = path.resolve(workspaceDir, subpath);
  const distDir = autoDetectDistDir(targetDir, rawOptions.distDir ?? process.env.DIST_DIR ?? '');

  const vertical = (rawOptions.vertical || process.env.VERTICAL || 'CALCULATOR_UTILITY').trim().toUpperCase();
  if (!VALID_VERTICALS.has(vertical)) {
    throw new Error(`Invalid VERTICAL ${vertical}; expected one of ${Array.from(VALID_VERTICALS).join(', ')}`);
  }

  const layoutLockStatus = (
    rawOptions.layoutLockStatus ||
    process.env.LAYOUT_LOCK_STATUS ||
    'STANDARD'
  ).trim().toUpperCase();
  if (!VALID_LAYOUT_LOCKS.has(layoutLockStatus)) {
    throw new Error(
      `Invalid LAYOUT_LOCK_STATUS ${layoutLockStatus}; expected one of ${Array.from(VALID_LAYOUT_LOCKS).join(', ')}`,
    );
  }

  const deliveryMode = (
    rawOptions.deliveryMode ||
    process.env.DELIVERY_MODE ||
    'STATIC_HTML'
  ).trim().toUpperCase();
  if (!VALID_DELIVERY_MODES.has(deliveryMode)) {
    throw new Error(
      `Invalid DELIVERY_MODE ${deliveryMode}; expected one of ${Array.from(VALID_DELIVERY_MODES).join(', ')}`,
    );
  }

  let canonicalOrigin = (rawOptions.canonicalOrigin || process.env.CANONICAL_ORIGIN || '').trim();
  if (canonicalOrigin.endsWith('/')) canonicalOrigin = canonicalOrigin.slice(0, -1);

  const githubRepo = (
    rawOptions.githubRepo ||
    process.env.GITHUB_REPO ||
    process.env.GITHUB_REPOSITORY ||
    path.basename(workspaceDir)
  ).trim();

  const rawLabels = rawOptions.prLabels ?? process.env.PR_LABELS ?? '';
  const prLabelsSet = new Set(
    (Array.isArray(rawLabels) ? rawLabels : String(rawLabels).split(','))
      .map((s) => String(s).trim().toLowerCase())
      .filter(Boolean),
  );

  const nowMs = typeof rawOptions.nowMs === 'number' ? rawOptions.nowMs : Date.now();
  const observedAtUtc =
    rawOptions.observedAtUtc ||
    new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z');

  const runId = (
    rawOptions.runId ||
    process.env.RUN_ID ||
    (process.env.GITHUB_RUN_ID ? `gh_${process.env.GITHUB_RUN_ID}` : `run_${observedAtUtc.replace(/[-:]/g, '')}`)
  ).trim();

  const evidenceBase = (
    rawOptions.evidenceRef ||
    process.env.EVIDENCE_SOURCE_REF ||
    (process.env.GITHUB_SHA ? `commit:${process.env.GITHUB_SHA}` : `local:${toPosixPath(subpath)}`)
  ).trim();

  const edgeManifest =
    deliveryMode === 'EDGE_INJECTED'
      ? rawOptions.edgeManifest || loadEdgeManifest(targetDir, distDir, rawOptions.edgeManifestPath || process.env.EDGE_MANIFEST_PATH)
      : {};

  if (!canonicalOrigin && typeof edgeManifest.canonical_origin === 'string') {
    canonicalOrigin = edgeManifest.canonical_origin.replace(/\/+$/, '');
  }

  // Discover HTML files first so we can infer canonicalOrigin / domainId if omitted
  const allHtmlFiles = listHtmlFilesRecursive(distDir);
  const contentPages = [];

  for (const htmlFile of allHtmlFiles) {
    const baseLower = path.basename(htmlFile).toLowerCase();
    const relFromDist = toPosixPath(path.relative(distDir, htmlFile));
    if (EXCLUDED_HTML_BASENAMES.has(baseLower)) continue;
    if (relFromDist.toLowerCase() === '404/index.html' || relFromDist.toLowerCase() === '500/index.html') continue;
    if (VERIFICATION_STUB_RE.test(baseLower)) continue;

    const rawHtml = fs.readFileSync(htmlFile, 'utf8');
    const doc = parseHtmlDocument(rawHtml);
    const metaRefresh = queryAll(
      doc,
      (el) => el.tag === 'meta' && (el.attrs['http-equiv'] || '').toLowerCase() === 'refresh',
      true,
    );
    if (metaRefresh.length > 0) continue;

    // Skip explicit noindex pages
    const robotsMeta = queryAll(
      doc,
      (el) =>
        el.tag === 'meta' &&
        ['robots', 'googlebot'].includes((el.attrs.name || '').toLowerCase()) &&
        /\b(?:noindex|none)\b/i.test(el.attrs.content || ''),
      true,
    );
    if (robotsMeta.length > 0) continue;

    const route = derivePageRoute(distDir, htmlFile);
    const normRoute = normalizeInternalPath(route).toLowerCase();
    if (EXCLUDED_GOVERNANCE_ROUTES.has(normRoute)) continue;

    contentPages.push({ file: htmlFile, relFile: relFromDist, route, rawHtml, doc });
  }

  if (!canonicalOrigin) {
    for (const page of contentPages) {
      const canonEl = queryAll(
        page.doc,
        (el) =>
          el.tag === 'link' &&
          (el.attrs.rel || '').toLowerCase().split(/\s+/).includes('canonical') &&
          typeof el.attrs.href === 'string',
        true,
      )[0];
      if (canonEl && canonEl.attrs.href.startsWith('https://')) {
        try {
          canonicalOrigin = new URL(canonEl.attrs.href).origin;
          break;
        } catch {
          // ignore malformed canonical here; AGL-003 will report it
        }
      }
    }
  }

  const fallbackOrigin = canonicalOrigin || 'https://unverified.local';
  let domainId = (rawOptions.domainId || process.env.DOMAIN_ID || '').trim();
  if (!domainId) {
    try {
      const hostSlug = new URL(fallbackOrigin).hostname.replace(/^www\./, '').replace(/[^a-z0-9]+/gi, '_').toLowerCase();
      domainId = `dom_${hostSlug}`;
    } catch {
      domainId = 'dom_unverified';
    }
  }

  const findings = [];
  function recordFinding({
    pageUrl,
    layer,
    ruleCode,
    severity,
    gateLevel,
    observedFact,
    inferenceNote,
    fileRef,
    discriminator,
  }) {
    findings.push({
      finding_id: deterministicFindingId(domainId, pageUrl, ruleCode, discriminator),
      run_id: runId,
      domain_id: domainId,
      page_url: pageUrl,
      github_repo: githubRepo,
      layer,
      rule_code: ruleCode,
      severity,
      confidence: 'HIGH',
      finding_state: 'NEW',
      observed_fact: observedFact,
      inference_note: inferenceNote,
      evidence_source_ref: `${evidenceBase}:${fileRef}`,
      observed_at_utc: observedAtUtc,
      gate_level: gateLevel,
    });
  }

  const rootUrl = `${fallbackOrigin}/`;

  // =========================================================================
  // AGL-001: Layout Lock & Secret Hygiene (Layer: FOUNDATION)
  // =========================================================================
  const diffContent = loadDiffText({
    workspaceDir,
    diffFile: rawOptions.diffFile || process.env.DIFF_FILE,
    diffText: rawOptions.diffText,
    gitBase: rawOptions.gitBase || process.env.GIT_BASE_REF,
  });
  const { secretHits, lockViolations } = scanDiffForSecretsAndLocks(
    diffContent,
    subpath,
    layoutLockStatus,
    prLabelsSet,
  );

  for (const hit of secretHits) {
    recordFinding({
      pageUrl: rootUrl,
      layer: 'FOUNDATION',
      ruleCode: 'AGL-001',
      severity: 'CRITICAL',
      gateLevel: 'ERROR',
      observedFact: `Diff added credential pattern <REDACTED:${hit.detectorId}> in ${hit.file}.`,
      inferenceNote: 'Rotate the exposed credential immediately and load secrets exclusively from runtime environment bindings.',
      fileRef: hit.file,
      discriminator: `secret:${hit.detectorId}:${hit.file}`,
    });
  }

  for (const lockedFile of lockViolations) {
    recordFinding({
      pageUrl: rootUrl,
      layer: 'FOUNDATION',
      ruleCode: 'AGL-001',
      severity: 'HIGH',
      gateLevel: 'ERROR',
      observedFact: `Stylesheet ${lockedFile} was modified while layout_lock_status=${layoutLockStatus} without 'override-layout-lock' PR label.`,
      inferenceNote: 'Revert visual stylesheet changes or secure explicit human review with the override-layout-lock label.',
      fileRef: lockedFile,
      discriminator: `layout-lock:${lockedFile}`,
    });
  }

  // =========================================================================
  // AGL-002: Sitemap, IndexNow Verification Key, & robots.txt AI Bots
  // =========================================================================
  const hasSitemapDisk =
    fs.existsSync(path.join(distDir, 'sitemap.xml')) ||
    fs.existsSync(path.join(distDir, 'sitemap-index.xml')) ||
    fs.existsSync(path.join(distDir, 'sitemap_index.xml'));
  const hasSitemapEdge =
    deliveryMode === 'EDGE_INJECTED' && Boolean(edgeManifest.sitemap_route || edgeManifest.sitemap);

  if (!hasSitemapDisk && !hasSitemapEdge) {
    recordFinding({
      pageUrl: rootUrl,
      layer: 'FOUNDATION',
      ruleCode: 'AGL-002',
      severity: 'HIGH',
      gateLevel: 'ERROR',
      observedFact: 'No sitemap.xml or sitemap-index.xml found in build output root (or Edge route manifest).',
      inferenceNote: 'Emit a canonical XML sitemap at /sitemap.xml or /sitemap-index.xml for search and AI crawler discovery.',
      fileRef: 'sitemap.xml',
      discriminator: 'missing-sitemap',
    });
  }

  const explicitIndexNowName = (
    rawOptions.indexNowKeyFilename ||
    process.env.INDEXNOW_KEY_FILENAME ||
    edgeManifest.indexnow_key_filename ||
    ''
  ).trim();
  let hasIndexNowKey = false;
  const edge = deliveryMode === 'EDGE_INJECTED';
  if (explicitIndexNowName) {
    if (validIndexNowFilename(explicitIndexNowName)) {
      const file = path.join(distDir, explicitIndexNowName);
      hasIndexNowKey = matchesIndexNowFile(distDir, explicitIndexNowName) ||
        (edge && edgeManifest.indexnow_key_filename === explicitIndexNowName &&
          !fs.lstatSync(file, { throwIfNoEntry: false }));
    }
  } else if (fs.existsSync(distDir) && fs.statSync(distDir).isDirectory()) {
    const candidates = fs.readdirSync(distDir).filter(validIndexNowFilename);
    hasIndexNowKey = candidates.some((name) => matchesIndexNowFile(distDir, name)) ||
      (edge && candidates.length === 0 && Boolean(edgeManifest.indexnow_route));
  }

  if (!hasIndexNowKey) {
    recordFinding({
      pageUrl: rootUrl,
      layer: 'FOUNDATION',
      ruleCode: 'AGL-002',
      severity: 'HIGH',
      gateLevel: 'ERROR',
      observedFact: 'Missing or mismatched IndexNow verification file in output root. Its trimmed contents must match the filename stem.',
      inferenceNote: 'Publish the domain IndexNow verification key file at /<key>.txt for differential Bing/Copilot/OAI indexation.',
      fileRef: explicitIndexNowName || '<indexnow-key>.txt',
      discriminator: 'missing-indexnow-key',
    });
  }

  const robotsPath = path.join(distDir, 'robots.txt');
  let robotsContent = null;
  if (fs.existsSync(robotsPath) && fs.statSync(robotsPath).isFile()) {
    robotsContent = fs.readFileSync(robotsPath, 'utf8');
  } else if (deliveryMode === 'EDGE_INJECTED' && typeof edgeManifest.robots_txt === 'string') {
    robotsContent = edgeManifest.robots_txt;
  }

  if (robotsContent === null) {
    recordFinding({
      pageUrl: rootUrl,
      layer: 'FOUNDATION',
      ruleCode: 'AGL-002',
      severity: 'HIGH',
      gateLevel: 'ERROR',
      observedFact: 'Missing robots.txt in build output root (and no edge robots_txt manifest provided).',
      inferenceNote: 'Publish robots.txt explicitly allowing Googlebot, Bingbot, OAI-SearchBot, ChatGPT-User, PerplexityBot, and ClaudeBot.',
      fileRef: 'robots.txt',
      discriminator: 'missing-robots-txt',
    });
  } else {
    for (const bot of REQUIRED_AI_AND_SEARCH_BOTS) {
      if (!isBotAllowedOnPath(robotsContent, bot, '/')) {
        recordFinding({
          pageUrl: rootUrl,
          layer: 'FOUNDATION',
          ruleCode: 'AGL-002',
          severity: 'HIGH',
          gateLevel: 'ERROR',
          observedFact: `robots.txt blocks required crawler ${bot} from '/' after evaluating User-agent group inheritance.`,
          inferenceNote: `Add an explicit 'User-agent: ${bot}' group with 'Allow: /' or remove the root Disallow rule.`,
          fileRef: 'robots.txt',
          discriminator: `robots-blocked:${bot.toLowerCase()}`,
        });
      }
    }
  }

  // AGL-005 root-level check: /llms.txt deprecation warning
  if (fs.existsSync(path.join(distDir, 'llms.txt'))) {
    recordFinding({
      pageUrl: rootUrl,
      layer: 'GEO',
      ruleCode: 'AGL-005',
      severity: 'LOW',
      gateLevel: 'WARN',
      observedFact: 'Legacy /llms.txt file detected in build output root.',
      inferenceNote: 'Recommend retiring static /llms.txt in favor of synchronized JSON-LD @graph entities and <link rel="alternate" type="application/json"> endpoints.',
      fileRef: 'llms.txt',
      discriminator: 'legacy-llms-txt',
    });
  }

  // Ensure at least one content HTML page exists
  if (contentPages.length === 0) {
    recordFinding({
      pageUrl: rootUrl,
      layer: 'AEO',
      ruleCode: 'AGL-003',
      severity: 'HIGH',
      gateLevel: 'ERROR',
      observedFact: `No indexable content .html pages found in dist directory (${toPosixPath(distDir)}).`,
      inferenceNote: 'Ensure static/pre-rendered HTML output is built before running aeo-geo-lint.',
      fileRef: toPosixPath(path.relative(workspaceDir, distDir) || '.'),
      discriminator: 'no-content-html-pages',
    });
  }

  const scannedPageUrls = [];
  const totalContentPageCount = contentPages.length;
  const expectedSchemaTypes = VERTICAL_SCHEMA_TYPES[vertical];

  // =========================================================================
  // PER-PAGE CHECKS: AGL-003, AGL-004, AGL-005, AGL-006
  // =========================================================================
  for (const page of contentPages) {
    const pageUrl = `${fallbackOrigin}${page.route}`;
    scannedPageUrls.push(pageUrl);
    const edgePageOverlay =
      deliveryMode === 'EDGE_INJECTED'
        ? (edgeManifest.pages && edgeManifest.pages[page.route]) || edgeManifest.defaults || {}
        : {};

    // --- AGL-003 (1): Non-empty <title> and <h1> in raw pre-JS HTML ---
    const titleEl = queryAll(page.doc, (el) => el.tag === 'title', true)[0];
    const titleText = titleEl ? normalizeWhitespace(rawTextOf(titleEl)) : '';
    if (!titleText) {
      recordFinding({
        pageUrl,
        layer: 'AEO',
        ruleCode: 'AGL-003',
        severity: 'HIGH',
        gateLevel: 'ERROR',
        observedFact: `Missing or empty <title> in raw pre-JS HTML (${page.relFile}).`,
        inferenceNote: 'Render a descriptive, entity-explicit <title> directly in server/build HTML.',
        fileRef: page.relFile,
        discriminator: `missing-title:${page.relFile}`,
      });
    }

    const h1Els = queryAll(page.doc, (el) => el.tag === 'h1');
    const h1Text = h1Els.map((el) => textContentOf(el)).find((t) => t.length > 0) || '';
    if (!h1Text) {
      recordFinding({
        pageUrl,
        layer: 'AEO',
        ruleCode: 'AGL-003',
        severity: 'HIGH',
        gateLevel: 'ERROR',
        observedFact: `Missing or empty visible <h1> in raw pre-JS HTML (${page.relFile}).`,
        inferenceNote: 'Include a primary <h1> headline in raw HTML without requiring client-side JS hydration.',
        fileRef: page.relFile,
        discriminator: `missing-h1:${page.relFile}`,
      });
    }

    // --- AGL-003 (2): Absolute https:// <link rel="canonical"> ---
    const canonEls = queryAll(
      page.doc,
      (el) => el.tag === 'link' && (el.attrs.rel || '').toLowerCase().split(/\s+/).includes('canonical'),
      true,
    );
    let canonicalHref = canonEls[0]?.attrs.href?.trim() || '';
    if (!canonicalHref && deliveryMode === 'EDGE_INJECTED') {
      if (typeof edgePageOverlay.canonical === 'string') {
        canonicalHref = edgePageOverlay.canonical;
      } else if (edgeManifest.inject_canonical && canonicalOrigin) {
        canonicalHref = `${canonicalOrigin}${page.route}`;
      }
    }

    let parsedCanonicalUrl = null;
    if (canonicalHref && canonicalHref.startsWith('https://')) {
      try {
        const u = new URL(canonicalHref);
        if (u.protocol === 'https:' && u.hostname && u.hostname.includes('.')) {
          parsedCanonicalUrl = u;
        }
      } catch {
        parsedCanonicalUrl = null;
      }
    }

    if (!parsedCanonicalUrl) {
      recordFinding({
        pageUrl,
        layer: 'AEO',
        ruleCode: 'AGL-003',
        severity: 'HIGH',
        gateLevel: 'ERROR',
        observedFact: `Missing absolute https:// <link rel="canonical"> on ${page.relFile} (found: ${canonicalHref || 'none'}).`,
        inferenceNote: 'Set <link rel="canonical" href="https://..."> matching the canonical domain origin.',
        fileRef: page.relFile,
        discriminator: `missing-canonical:${page.relFile}`,
      });
    } else if (canonicalOrigin) {
      let originMatches = false;
      try {
        originMatches = parsedCanonicalUrl.origin === new URL(canonicalOrigin).origin;
      } catch {
        originMatches = false;
      }
      if (!originMatches) {
        recordFinding({
          pageUrl,
          layer: 'AEO',
          ruleCode: 'AGL-003',
          severity: 'HIGH',
          gateLevel: 'ERROR',
          observedFact: `Canonical href '${canonicalHref}' does not match expected origin '${canonicalOrigin}' on ${page.relFile}.`,
          inferenceNote: 'Align <link rel="canonical"> with the target domain origin in multi-domain builds.',
          fileRef: page.relFile,
          discriminator: `canonical-origin-mismatch:${page.relFile}`,
        });
      }
    }

    // --- AGL-003 (3): Answer-first summary lead block (20-120 words) ---
    const leadSummary = extractLeadSummaryBlock(page.doc);
    const leadWordCount = countWords(leadSummary);
    if (leadWordCount < 20 || leadWordCount > 120) {
      recordFinding({
        pageUrl,
        layer: 'AEO',
        ruleCode: 'AGL-003',
        severity: 'HIGH',
        gateLevel: 'ERROR',
        observedFact: `Answer-first lead summary on ${page.relFile} has ${leadWordCount} words (required window: 20-120 words).`,
        inferenceNote: 'Provide a self-contained 20-120 word [data-aeo-answer] or opening <p> following the primary heading.',
        fileRef: page.relFile,
        discriminator: `lead-word-window:${page.relFile}`,
      });
    }

    // --- AGL-003 (4): Semantic structured primitive (<table>, <dl>, <ol>, <ul>) ---
    const primitives = queryAll(page.doc, (el) => ['table', 'dl', 'ol', 'ul'].includes(el.tag));
    if (primitives.length === 0) {
      recordFinding({
        pageUrl,
        layer: 'AEO',
        ruleCode: 'AGL-003',
        severity: 'HIGH',
        gateLevel: 'ERROR',
        observedFact: `No structured extraction primitive (<table>, <dl>, <ol>, or <ul>) found in ${page.relFile}.`,
        inferenceNote: 'Include at least one structured HTML table, definition list, or list summarizing key facts.',
        fileRef: page.relFile,
        discriminator: `missing-structured-primitive:${page.relFile}`,
      });
    }

    // --- AGL-004: JSON-LD @graph, canonical https:// @id, vertical @type ---
    const ldScripts = queryAll(
      page.doc,
      (el) => el.tag === 'script' && (el.attrs.type || '').toLowerCase().trim() === 'application/ld+json',
      true,
    );
    const rawJsonLdBlocks = ldScripts.map((el) => rawTextOf(el).trim()).filter(Boolean);
    if (deliveryMode === 'EDGE_INJECTED' && edgePageOverlay.jsonld) {
      rawJsonLdBlocks.push(
        typeof edgePageOverlay.jsonld === 'string'
          ? edgePageOverlay.jsonld
          : JSON.stringify(edgePageOverlay.jsonld),
      );
    }

    const parsedPayloads = [];
    let jsonParseFailed = false;
    for (const block of rawJsonLdBlocks) {
      try {
        parsedPayloads.push(JSON.parse(block));
      } catch (err) {
        jsonParseFailed = true;
        recordFinding({
          pageUrl,
          layer: 'AEO',
          ruleCode: 'AGL-004',
          severity: 'HIGH',
          gateLevel: 'ERROR',
          observedFact: `Malformed JSON inside <script type="application/ld+json"> on ${page.relFile}: ${err.message}.`,
          inferenceNote: 'Emit syntactically valid JSON-LD serialized without unescaped characters or trailing commas.',
          fileRef: page.relFile,
          discriminator: `jsonld-parse-error:${page.relFile}`,
        });
      }
    }

    const allGraphNodes = [];
    let hasValidContext = false;

    for (const payload of parsedPayloads) {
      const items = Array.isArray(payload) ? payload : [payload];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        if (hasHttpsSchemaOrgContext(item['@context'])) {
          hasValidContext = true;
        }
        if (Array.isArray(item['@graph'])) {
          for (const gNode of item['@graph']) {
            if (gNode && typeof gNode === 'object') {
              if (hasHttpsSchemaOrgContext(gNode['@context'])) hasValidContext = true;
              allGraphNodes.push(gNode);
            }
          }
        } else {
          allGraphNodes.push(item);
        }
      }
    }

    if (rawJsonLdBlocks.length === 0 || (!jsonParseFailed && (!hasValidContext || allGraphNodes.length === 0))) {
      recordFinding({
        pageUrl,
        layer: 'AEO',
        ruleCode: 'AGL-004',
        severity: 'HIGH',
        gateLevel: 'ERROR',
        observedFact: `Missing valid <script type="application/ld+json"> with 'https://schema.org' @context on ${page.relFile}.`,
        inferenceNote: 'Embed a JSON-LD @graph with "@context": "https://schema.org" in the HTML head.',
        fileRef: page.relFile,
        discriminator: `missing-schema-org-jsonld:${page.relFile}`,
      });
    } else if (!jsonParseFailed) {
      const definedIds = new Set();
      let hasNonHttpsId = false;
      for (const node of allGraphNodes) {
        if (typeof node['@id'] === 'string') {
          if (!node['@id'].startsWith('https://')) {
            hasNonHttpsId = true;
          } else {
            definedIds.add(node['@id']);
          }
        }
      }

      if (definedIds.size === 0 || hasNonHttpsId) {
        recordFinding({
          pageUrl,
          layer: 'AEO',
          ruleCode: 'AGL-004',
          severity: 'HIGH',
          gateLevel: 'ERROR',
          observedFact: `JSON-LD @graph on ${page.relFile} lacks canonical 'https://' @id URIs (or contains relative non-HTTPS @id values).`,
          inferenceNote: 'Assign canonical https:// @id URIs (e.g., https://domain.tld/#webapp) to @graph entities.',
          fileRef: page.relFile,
          discriminator: `non-canonical-jsonld-id:${page.relFile}`,
        });
      }

      // Check internal '#' fragment @id references and multi-node @graph connectedness
      const referencedIds = new Set();
      const nodeCount = allGraphNodes.length;
      const adjacency = new Map();
      for (let i = 0; i < nodeCount; i += 1) adjacency.set(i, new Set());

      const idToNodeIndex = new Map();
      allGraphNodes.forEach((node, i) => {
        if (typeof node['@id'] === 'string') idToNodeIndex.set(node['@id'], i);
      });

      allGraphNodes.forEach((node, i) => {
        const localRefs = new Set();
        collectIdReferences(node, localRefs, true);
        for (const ref of localRefs) {
          referencedIds.add(ref);
          if (idToNodeIndex.has(ref)) {
            const targetIdx = idToNodeIndex.get(ref);
            adjacency.get(i).add(targetIdx);
            adjacency.get(targetIdx).add(i);
          }
        }
      });

      let pageOriginHost = '';
      try {
        pageOriginHost = new URL(canonicalHref || fallbackOrigin).hostname.replace(/^www\./, '');
      } catch {
        pageOriginHost = '';
      }

      const brokenRefs = [];
      for (const ref of referencedIds) {
        if (ref.startsWith('#')) {
          brokenRefs.push(ref);
          continue;
        }
        if (ref.includes('#')) {
          try {
            const refHost = new URL(ref).hostname.replace(/^www\./, '');
            if (pageOriginHost && refHost === pageOriginHost && !definedIds.has(ref)) {
              brokenRefs.push(ref);
            }
          } catch {
            brokenRefs.push(ref);
          }
        }
      }

      if (brokenRefs.length > 0) {
        recordFinding({
          pageUrl,
          layer: 'AEO',
          ruleCode: 'AGL-004',
          severity: 'HIGH',
          gateLevel: 'ERROR',
          observedFact: `Broken internal '#' @id reference(s) in JSON-LD on ${page.relFile}: ${brokenRefs.join(', ')}.`,
          inferenceNote: 'Ensure every internal #fragment @id referenced in JSON-LD resolves to a defined node in @graph.',
          fileRef: page.relFile,
          discriminator: `broken-jsonld-ref:${page.relFile}`,
        });
      }

      if (nodeCount > 1) {
        const visited = new Set([0]);
        const queue = [0];
        while (queue.length > 0) {
          const cur = queue.shift();
          for (const next of adjacency.get(cur) || []) {
            if (!visited.has(next)) {
              visited.add(next);
              queue.push(next);
            }
          }
        }
        if (visited.size < nodeCount) {
          recordFinding({
            pageUrl,
            layer: 'AEO',
            ruleCode: 'AGL-004',
            severity: 'HIGH',
            gateLevel: 'ERROR',
            observedFact: `Disconnected JSON-LD @graph on ${page.relFile}: only ${visited.size} of ${nodeCount} entities are linked.`,
            inferenceNote: 'Connect @graph entities via explicit @id relationships (e.g., isPartOf, publisher, mainEntity, about).',
            fileRef: page.relFile,
            discriminator: `disconnected-jsonld-graph:${page.relFile}`,
          });
        }
      }

      // Check vertical-aligned @type
      const foundTypes = new Set();
      function collectTypes(obj) {
        if (!obj || typeof obj !== 'object') return;
        if (Array.isArray(obj)) {
          for (const item of obj) collectTypes(item);
          return;
        }
        const t = obj['@type'];
        if (typeof t === 'string') foundTypes.add(t);
        else if (Array.isArray(t)) t.forEach((x) => typeof x === 'string' && foundTypes.add(x));
        for (const v of Object.values(obj)) {
          if (v && typeof v === 'object') collectTypes(v);
        }
      }
      collectTypes(allGraphNodes);

      const matchesVertical = Array.from(foundTypes).some((t) => expectedSchemaTypes.has(t));
      if (!matchesVertical) {
        recordFinding({
          pageUrl,
          layer: 'AEO',
          ruleCode: 'AGL-004',
          severity: 'HIGH',
          gateLevel: 'ERROR',
          observedFact: `JSON-LD @type [${Array.from(foundTypes).join(', ') || 'none'}] on ${page.relFile} does not match ${vertical} allowed types (${Array.from(expectedSchemaTypes).join(', ')}).`,
          inferenceNote: `Include at least one schema.org @type aligned with vertical ${vertical}.`,
          fileRef: page.relFile,
          discriminator: `vertical-type-mismatch:${page.relFile}`,
        });
      }
    }

    // --- AGL-005 (1): Primary-source provenance ---
    if (!hasPrimarySource(page.doc, allGraphNodes, fallbackOrigin)) {
      recordFinding({
        pageUrl,
        layer: 'GEO',
        ruleCode: 'AGL-005',
        severity: 'MEDIUM',
        gateLevel: 'ERROR',
        observedFact: `Missing primary-source provenance on ${page.relFile} (no external HTTPS citation/isBasedOn or eligible data-geo-provenance link).`,
        inferenceNote: 'Cite authoritative primary sources via JSON-LD citation/isBasedOn or an external https:// anchor inside [data-geo-provenance].',
        fileRef: page.relFile,
        discriminator: `missing-provenance:${page.relFile}`,
      });
    }

    // --- AGL-005 (2): Methodology disclosure for CALCULATOR_UTILITY & SPORTS_ANALYTICS ---
    if (
      (vertical === 'CALCULATOR_UTILITY' || vertical === 'SPORTS_ANALYTICS') &&
      !hasMethodologyDisclosure(page.doc)
    ) {
      recordFinding({
        pageUrl,
        layer: 'GEO',
        ruleCode: 'AGL-005',
        severity: 'MEDIUM',
        gateLevel: 'ERROR',
        observedFact: `Missing methodology/formula disclosure on ${page.relFile} for vertical ${vertical}.`,
        inferenceNote: 'Add a [data-geo-methodology] block or explicit Methodology/Formula section explaining calculation inputs and assumptions.',
        fileRef: page.relFile,
        discriminator: `missing-methodology:${page.relFile}`,
      });
    }

    // --- AGL-005 (3): Valid ISO-8601 dateModified in JSON-LD (not in future, 60s skew) ---
    const dateModifiedVals = extractDateModifiedValues(allGraphNodes);
    if (dateModifiedVals.length === 0) {
      recordFinding({
        pageUrl,
        layer: 'GEO',
        ruleCode: 'AGL-005',
        severity: 'MEDIUM',
        gateLevel: 'ERROR',
        observedFact: `Missing dateModified in JSON-LD on ${page.relFile}.`,
        inferenceNote: 'Include an honest ISO-8601 dateModified timestamp in JSON-LD reflecting the last substantive content update.',
        fileRef: page.relFile,
        discriminator: `missing-datemodified:${page.relFile}`,
      });
    } else {
      for (const rawDate of dateModifiedVals) {
        const parsedTs = parseStrictIso8601Date(rawDate);
        if (parsedTs === null) {
          recordFinding({
            pageUrl,
            layer: 'GEO',
            ruleCode: 'AGL-005',
            severity: 'MEDIUM',
            gateLevel: 'ERROR',
            observedFact: `Invalid ISO-8601 dateModified '${rawDate}' in JSON-LD on ${page.relFile}.`,
            inferenceNote: 'Format dateModified as YYYY-MM-DD or YYYY-MM-DDTHH:MM:SSZ.',
            fileRef: page.relFile,
            discriminator: `invalid-datemodified:${page.relFile}`,
          });
          break;
        }
        if (parsedTs > nowMs + 60_000) {
          recordFinding({
            pageUrl,
            layer: 'GEO',
            ruleCode: 'AGL-005',
            severity: 'MEDIUM',
            gateLevel: 'ERROR',
            observedFact: `Future dateModified '${rawDate}' detected in JSON-LD on ${page.relFile}.`,
            inferenceNote: 'Ensure dateModified is never stamped ahead of current UTC wall-clock time.',
            fileRef: page.relFile,
            discriminator: `future-datemodified:${page.relFile}`,
          });
          break;
        }
      }
    }

    // --- AGL-006 (1): Alternate application/json endpoint integrity ---
    const altJsonLinks = queryAll(
      page.doc,
      (el) =>
        el.tag === 'link' &&
        (el.attrs.rel || '').toLowerCase().split(/\s+/).includes('alternate') &&
        (el.attrs.type || '').toLowerCase().trim() === 'application/json' &&
        typeof el.attrs.href === 'string',
      true,
    );

    for (const altEl of altJsonLinks) {
      const href = altEl.attrs.href.trim();
      let localPathname = null;
      if (href.startsWith('https://') || href.startsWith('http://')) {
        try {
          const parsedHref = new URL(href);
          if (canonicalOrigin && parsedHref.origin === new URL(canonicalOrigin).origin) {
            localPathname = parsedHref.pathname;
          }
        } catch {
          localPathname = null;
        }
      } else if (href && !/^(?:mailto|tel|javascript|data|vbscript|blob):/i.test(href)) {
        const baseUrl = `https://local.invalid${page.route.endsWith('/') ? page.route : `${page.route}/`}`;
        localPathname = new URL(href, baseUrl).pathname;
      }

      if (localPathname !== null) {
        const edgeJsonRoutes = new Set(edgeManifest.alternate_json_routes || []);
        if (deliveryMode === 'EDGE_INJECTED' && edgeJsonRoutes.has(localPathname)) {
          continue;
        }
        const diskJsonPath = path.join(distDir, localPathname.replace(/^\/+/, ''));
        if (!fs.existsSync(diskJsonPath) || !fs.statSync(diskJsonPath).isFile()) {
          recordFinding({
            pageUrl,
            layer: 'GEO',
            ruleCode: 'AGL-006',
            severity: 'MEDIUM',
            gateLevel: 'ERROR',
            observedFact: `Broken <link rel="alternate" type="application/json" href="${href}"> on ${page.relFile}: target file missing.`,
            inferenceNote: 'Emit the referenced static JSON data artifact during build or remove the broken alternate link.',
            fileRef: page.relFile,
            discriminator: `missing-alt-json:${page.relFile}:${localPathname}`,
          });
        } else {
          try {
            JSON.parse(fs.readFileSync(diskJsonPath, 'utf8'));
          } catch (err) {
            recordFinding({
              pageUrl,
              layer: 'GEO',
              ruleCode: 'AGL-006',
              severity: 'MEDIUM',
              gateLevel: 'ERROR',
              observedFact: `Malformed JSON in alternate endpoint '${localPathname}' linked from ${page.relFile}: ${err.message}.`,
              inferenceNote: 'Ensure build-emitted JSON endpoints serialize valid RFC 8259 JSON.',
              fileRef: localPathname,
              discriminator: `malformed-alt-json:${page.relFile}:${localPathname}`,
            });
          }
        }
      }
    }

    // --- AGL-006 (2): Internal fan-out cluster sibling links (>= 2 distinct internal routes) ---
    const selfNormRoute = normalizeInternalPath(page.route);
    const siblingPaths = new Set();
    const anchors = queryAll(page.doc, (el) => el.tag === 'a' && typeof el.attrs.href === 'string');

    for (const aEl of anchors) {
      const href = aEl.attrs.href.trim();
      if (!href || href.startsWith('#') || /^(?:mailto|tel|javascript|data|vbscript|blob):/i.test(href)) {
        continue;
      }
      let targetPathname = null;
      if (href.startsWith('https://') || href.startsWith('http://')) {
        try {
          const parsedUrl = new URL(href);
          if (parsedUrl.origin === new URL(fallbackOrigin).origin) {
            targetPathname = parsedUrl.pathname;
          }
        } catch {
          targetPathname = null;
        }
      } else {
        try {
          const baseDir = page.route.endsWith('/') ? page.route : path.posix.dirname(page.route);
          const resolved = new URL(href, `https://local.invalid${baseDir.endsWith('/') ? baseDir : `${baseDir}/`}`);
          targetPathname = resolved.pathname;
        } catch {
          targetPathname = null;
        }
      }

      if (targetPathname !== null) {
        const normTarget = normalizeInternalPath(targetPathname);
        if (normTarget !== selfNormRoute) {
          siblingPaths.add(normTarget);
        }
      }
    }

    if (siblingPaths.size < 2) {
      const isMultiPageSite = totalContentPageCount >= 3;
      recordFinding({
        pageUrl,
        layer: 'GEO',
        ruleCode: 'AGL-006',
        severity: isMultiPageSite ? 'MEDIUM' : 'LOW',
        gateLevel: isMultiPageSite ? 'ERROR' : 'WARN',
        observedFact: `Page ${page.relFile} links to ${siblingPaths.size} distinct internal sibling route(s) (minimum 2 recommended across ${totalContentPageCount} content page(s)).`,
        inferenceNote: 'Link each page to at least 2 sibling fan-out sub-query routes to reinforce topical cluster discovery.',
        fileRef: page.relFile,
        discriminator: `fanout-internal-links:${page.relFile}`,
      });
    }
  }

  const errorCount = findings.filter((f) => f.gate_level === 'ERROR').length;
  const warnCount = findings.filter((f) => f.gate_level === 'WARN').length;

  const report = {
    schema_version: '1.0.0',
    run_id: runId,
    domain_id: domainId,
    canonical_origin: fallbackOrigin,
    github_repo: githubRepo,
    subpath,
    dist_dir: toPosixPath(distDir),
    vertical,
    layout_lock_status: layoutLockStatus,
    delivery_mode: deliveryMode,
    scanned_at_utc: observedAtUtc,
    rules_evaluated: ['AGL-001', 'AGL-002', 'AGL-003', 'AGL-004', 'AGL-005', 'AGL-006'],
    scanned_pages: scannedPageUrls,
    summary: {
      content_pages_scanned: totalContentPageCount,
      error_count: errorCount,
      warn_count: warnCount,
      passed: errorCount === 0,
    },
    findings,
  };

  if (rawOptions.reportOut !== null) {
    const outPath = path.resolve(rawOptions.reportOut || process.env.REPORT_OUT || defaultReportPath());
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    report.report_path = outPath;
  }

  return report;
}

function parseCliArgs(argv) {
  const opts = {};
  const flagMap = {
    '--workspace-dir': 'workspaceDir',
    '--subpath': 'subpath',
    '--dist-dir': 'distDir',
    '--domain-id': 'domainId',
    '--canonical-origin': 'canonicalOrigin',
    '--github-repo': 'githubRepo',
    '--vertical': 'vertical',
    '--layout-lock-status': 'layoutLockStatus',
    '--delivery-mode': 'deliveryMode',
    '--edge-manifest': 'edgeManifestPath',
    '--diff-file': 'diffFile',
    '--git-base': 'gitBase',
    '--pr-labels': 'prLabels',
    '--indexnow-key-filename': 'indexNowKeyFilename',
    '--run-id': 'runId',
    '--evidence-ref': 'evidenceRef',
    '--report-out': 'reportOut',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    const eqIdx = arg.indexOf('=');
    if (eqIdx !== -1) {
      const flag = arg.slice(0, eqIdx);
      const val = arg.slice(eqIdx + 1);
      if (flagMap[flag]) opts[flagMap[flag]] = val;
      continue;
    }
    if (flagMap[arg] && i + 1 < argv.length) {
      opts[flagMap[arg]] = argv[i + 1];
      i += 1;
    }
  }
  return opts;
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      'Usage: node scripts/aeo-geo-lint.mjs [--workspace-dir DIR] [--subpath PATH] [--dist-dir DIR] [--domain-id ID] [--canonical-origin URL] [--vertical ENUM] [--layout-lock-status ENUM] [--delivery-mode MODE] [--report-out FILE]',
    );
    return 0;
  }

  try {
    const report = runAeoGeoLint(opts);
    for (const f of report.findings) {
      const stream = f.gate_level === 'ERROR' ? console.error : console.warn;
      stream(`[${f.gate_level}] ${f.rule_code} (${f.layer}/${f.severity}) ${f.page_url} — ${f.observed_fact}`);
    }
    console.log(
      `aeo-geo-lint summary: domain=${report.domain_id} pages=${report.summary.content_pages_scanned} errors=${report.summary.error_count} warnings=${report.summary.warn_count} passed=${report.summary.passed} report=${report.report_path}`,
    );
    return report.summary.passed ? 0 : 1;
  } catch (err) {
    console.error(`aeo-geo-lint fatal error: ${err.message}`);
    return 2;
  }
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  process.exitCode = main();
}
