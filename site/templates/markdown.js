// Minimal, dependency-free Markdown renderer for the docs-backed pages
// (/sources, /corrections). Supports headings, paragraphs, bulleted and
// numbered lists (with indented continuation lines, and bullets nested in a
// numbered item), links, tables, inline code, bold, and
// horizontal rules — the subset the docs use.
//
// Safety properties (audited):
// - escapeHtml runs BEFORE inline processing, so no raw HTML survives.
// - Link hrefs are restricted to https/http/mailto/relative; anything else
//   (javascript:, data:, ...) renders as plain text.
// - Code spans are placeholder-protected: no bold/link processing inside them.
// - Every block branch consumes at least one line — no input can hang the
//   build (a hung build is the opposite of failing loudly).

function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SAFE_HREF = /^(https?:\/\/|\/|#|mailto:)/i;

function inline(s) {
  // s is already HTML-escaped. Protect code spans first so no other inline
  // rule applies inside them.
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => {
    codes.push(c);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // URL may contain one level of balanced parentheses (common in statute links).
  s = s.replace(/\[([^\]]+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/g, (match, text, url) =>
    SAFE_HREF.test(url) ? `<a href="${url}">${text}</a>` : match
  );
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => `<code>${codes[Number(n)]}</code>`);
}

const RE_HEADING = /^(#{1,6})\s+(.*)$/;
const RE_HR = /^---+\s*$/;
const RE_ITEM = /^\s*[-*]\s+/;
const RE_ORDERED = /^ {0,3}(\d{1,3})\.\s+/;
// Only an item numbered 1 may interrupt a paragraph, so a wrapped line that
// happens to begin with a number stays prose.
const RE_ORDERED_START = /^ {0,3}1\.\s+/;
const RE_TABLE = /^\s*\|/;
const RE_SEP_CELL = /^:?-+:?$/;

function isBlockStart(line) {
  return RE_HEADING.test(line) || RE_HR.test(line) || RE_ITEM.test(line) || RE_ORDERED_START.test(line) || RE_TABLE.test(line);
}

function splitRow(line) {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|')) t = t.slice(0, -1);
  return t.split('|').map((c) => c.trim());
}

function slugifyHeading(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/`[^`]*`/g, (m) => m.slice(1, -1))
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
}

function renderMarkdown(md, { tableCaptions = false } = {}) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;
  let lastHeading = '';
  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*$/.test(line)) { i++; continue; }

    const heading = line.match(RE_HEADING);
    if (heading) {
      const level = heading[1].length;
      lastHeading = heading[2].trim();
      out.push(`<h${level}>${inline(escapeHtml(heading[2]))}</h${level}>`);
      i++; continue;
    }

    if (RE_HR.test(line)) { out.push('<hr>'); i++; continue; }

    if (RE_ITEM.test(line)) {
      const items = [];
      while (i < lines.length && RE_ITEM.test(lines[i])) {
        let text = lines[i].replace(RE_ITEM, '');
        i++;
        // Indented continuation lines belong to the current item.
        while (i < lines.length && /^\s+\S/.test(lines[i]) && !isBlockStart(lines[i])) {
          text += ' ' + lines[i].trim();
          i++;
        }
        items.push(`<li>${inline(escapeHtml(text))}</li>`);
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    const ordered = line.match(RE_ORDERED);
    if (ordered) {
      const items = [];
      while (i < lines.length && RE_ORDERED.test(lines[i])) {
        let text = lines[i].replace(RE_ORDERED, '');
        const nested = [];
        i++;
        while (i < lines.length && /^\s+\S/.test(lines[i]) && !RE_ORDERED.test(lines[i])) {
          if (RE_ITEM.test(lines[i])) nested.push(lines[i].replace(RE_ITEM, ''));
          else if (nested.length) nested[nested.length - 1] += ' ' + lines[i].trim();
          else text += ' ' + lines[i].trim();
          i++;
        }
        const sub = nested.length
          ? `<ul>${nested.map((n) => `<li>${inline(escapeHtml(n))}</li>`).join('')}</ul>`
          : '';
        items.push(`<li>${inline(escapeHtml(text))}${sub}</li>`);
      }
      const start = Number(ordered[1]);
      out.push(`<ol${start === 1 ? '' : ` start="${start}"`}>${items.join('')}</ol>`);
      continue;
    }

    if (RE_TABLE.test(line)) {
      const rows = [];
      while (i < lines.length && RE_TABLE.test(lines[i])) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      const isSep = (r) => r.every((c) => RE_SEP_CELL.test(c));
      let header = null;
      let body = rows;
      if (rows.length >= 2 && isSep(rows[1])) {
        header = rows[0];
        body = rows.slice(2);
      } else {
        body = rows.filter((r) => !isSep(r)); // stray separator rows render nothing
      }
      if (header || body.length) {
        const cap = tableCaptions
          ? `<caption class="sr-only">${escapeHtml(lastHeading || 'Reference table')}</caption>`
          : '';
        const th = header
          ? `<thead><tr>${header.map((c) => `<th scope="col">${inline(escapeHtml(c))}</th>`).join('')}</tr></thead>`
          : '';
        const trs = body
          .map((r) => `<tr>${r.map((c) => `<td>${inline(escapeHtml(c))}</td>`).join('')}</tr>`)
          .join('');
        // Wrapped so a wide table scrolls within its own box instead of
        // dragging the whole document into horizontal scroll on narrow screens.
        out.push(`<div class="table-scroll"><table>${cap}${th}<tbody>${trs}</tbody></table></div>`);
      }
      continue;
    }

    const para = [];
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !isBlockStart(lines[i])) {
      para.push(lines[i]);
      i++;
    }
    if (!para.length) { i++; continue; } // defensive: guarantee forward progress
    out.push(`<p>${inline(escapeHtml(para.join(' ')))}</p>`);
  }
  return out.join('\n');
}

function renderMarkdownSections(md, { tableCaptions = true, skipH1 = true } = {}) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const sections = [];
  let current = null;
  let seenH2 = false;
  const usedIds = new Set();

  for (const line of lines) {
    if (skipH1 && !seenH2 && /^#\s+/.test(line)) continue;
    const h2 = line.match(/^##\s+(.*)$/);
    if (h2) {
      seenH2 = true;
      if (current) sections.push(current);
      let baseId = slugifyHeading(h2[1]);
      let id = baseId;
      let n = 2;
      while (usedIds.has(id)) {
        id = `${baseId}-${n++}`;
      }
      usedIds.add(id);
      current = { id, lines: [line] };
      continue;
    }
    if (current) {
      current.lines.push(line);
    }
  }
  if (current) sections.push(current);

  return sections
    .map((sec) => `<section id="${escapeHtml(sec.id)}">\n${renderMarkdown(sec.lines.join('\n'), { tableCaptions })}\n</section>`)
    .join('\n\n');
}

module.exports = { renderMarkdown, renderMarkdownSections, slugifyHeading, escapeHtml };
