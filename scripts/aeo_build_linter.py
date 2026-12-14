#!/usr/bin/env python3
"""Validate CITABLE DOM, statutory freshness, WebMCP safety, JSON-LD, and static Markdown mirrors."""

from __future__ import annotations

import argparse
from datetime import date
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

try:
    from bs4 import BeautifulSoup
except ImportError:  # pragma: no cover
    BeautifulSoup = None


SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*\Z")
ROUTE = re.compile(r"/(?:[a-z0-9-]+(?:/[a-z0-9-]+)*/?)?\Z")
BLOCK = {
    "address", "article", "aside", "blockquote", "br", "caption", "dd", "details", "div",
    "dl", "dt", "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6",
    "header", "hr", "li", "main", "nav", "ol", "p", "pre", "section", "summary", "table", "tr", "ul",
}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
SKIP = {"script", "style", "template", "form", "noscript"}
MAX_WORDS = 400
MAX_BLUF_WORDS = 110
MIN_LEAD_WORDS = 35
MAX_LEAD_WORDS = 155
MAX_TABLE_TBODY_ROWS = 10
LAST_UPDATED_RE = re.compile(r"Last\s+updated\b", re.IGNORECASE)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def field(record, key):
    value = record.get(key)
    require(isinstance(value, str) and value.strip() == value and bool(value), f"Missing or invalid {key}")
    require(not any(ord(character) < 32 for character in value), f"Control character in {key}")
    return value


def records(record, key):
    value = record.get(key)
    require(isinstance(value, list) and all(isinstance(item, dict) for item in value), f"Invalid {key}")
    return value


def https_url(url):
    parsed = urlsplit(url)
    require(parsed.scheme == "https" and bool(parsed.hostname) and parsed.netloc == parsed.hostname, f"Invalid HTTPS URL: {url}")
    require(not any(character.isspace() or character in "<>\\" for character in url), f"Invalid URL: {url}")
    return parsed


def parse_date(value):
    parsed = date.fromisoformat(value)
    require(parsed.isoformat() == value, f"Use YYYY-MM-DD for {value}")
    return parsed


def load_config(path):
    """Load v1 AEO config (backward-compatible with existing tests and v1 callers)."""
    config = json.loads(path.read_text(encoding="utf-8"))
    require(isinstance(config, dict) and config.get("version") in {1, 2}, "Expected AEO config version 1 or 2")
    origin = field(config, "origin")
    parsed = https_url(origin)
    require(origin == f"https://{parsed.hostname}", "Origin must be an HTTPS hostname")
    field(config, "name")
    field(config, "description")
    facts = {}
    for fact in records(config, "canonical_facts") if "canonical_facts" in config else []:
        identifier = field(fact, "id")
        require(SLUG.fullmatch(identifier) and identifier not in facts, f"Invalid or duplicate fact: {identifier}")
        for key in ("value", "jurisdiction", "applies_to", "source_title"):
            field(fact, key)
        https_url(field(fact, "source_url"))
        parse_date(field(fact, "effective_on"))
        verified = parse_date(field(fact, "verified_on"))
        require(verified <= date.today(), f"Future verification date: {identifier}")
        facts[identifier] = fact

    pages = records(config, "pages") if "pages" in config else []
    page_ids = set()
    if config.get("version") == 1 and not config.get("master_checks"):
        require(bool(pages), "Expected at least one public page")
    for page in pages:
        identifier = field(page, "id")
        require(SLUG.fullmatch(identifier) and identifier not in page_ids, f"Invalid or duplicate page: {identifier}")
        page_ids.add(identifier)
        route = field(page, "path")
        require(ROUTE.fullmatch(route), f"Invalid public page route: {route}")
        if "file" in page:
            source = field(page, "file")
            parts = source.split("/")
            require(all(SLUG.fullmatch(part) for part in parts[:-1]) and source.endswith(".html") and SLUG.fullmatch(parts[-1][:-5]), f"Invalid HTML output path: {source}")
        for key in ("title", "description"):
            field(page, key)
        if "section" in page:
            field(page, "section")
        identifiers = page.get("fact_ids", [])
        require(isinstance(identifiers, list) and all(isinstance(item, str) and item in facts for item in identifiers), f"Unknown fact in {identifier}")
        require(len(set(identifiers)) == len(identifiers), f"Duplicate fact in {identifier}")
        blacklist = page.get("stale_blacklist", [])
        require(isinstance(blacklist, list) and all(isinstance(item, str) and item.strip() for item in blacklist), f"Invalid stale blacklist in {identifier}")

    queries = set()
    for query in records(config, "fanout_queries") if "fanout_queries" in config else []:
        question = field(query, "query")
        page_id = field(query, "page_id")
        require(page_id in page_ids and question not in queries, f"Invalid or duplicate fan-out query: {question}")
        queries.add(question)
    return config, facts


class SourceSection(HTMLParser):
    def __init__(self, section_id):
        super().__init__(convert_charrefs=True)
        self.section_id = section_id
        self.found = 0
        self.stack = []
        self.parts = []
        self.links = set()
        self.canonicals = []
        self.noindex = False
        self.autosubmit = False
        self.tables = []

    def handle_starttag(self, tag, entries):
        attrs = dict(entries)
        self.autosubmit |= "toolautosubmit" in attrs
        if tag == "meta" and (attrs.get("name") or "").lower() in {"robots", "googlebot"}:
            self.noindex |= bool(re.search(r"\b(?:noindex|none)\b", attrs.get("content") or "", re.I))
        if tag == "link" and "canonical" in (attrs.get("rel") or "").lower().split():
            self.canonicals.append(attrs.get("href"))
        parent_hidden = bool(self.stack and self.stack[-1][1])
        parent_selected = bool(self.stack and self.stack[-1][2])
        hidden = parent_hidden or tag in SKIP or "hidden" in attrs or attrs.get("aria-hidden") == "true"
        matches = attrs.get("id") == self.section_id
        if matches:
            self.found += 1
            require(tag not in VOID and not hidden, f"Section is not a visible container: {self.section_id}")
        selected = matches or parent_selected
        if tag not in VOID:
            self.stack.append((tag, hidden, selected))
        if hidden or not selected:
            return
        if tag == "a" and attrs.get("href"):
            self.links.add(attrs["href"])
        if tag == "table":
            self.tables.append(False)
        if tag == "caption" and self.tables:
            self.tables[-1] = True
        if tag in BLOCK:
            self.parts.append("\n")
        if tag in {"th", "td"}:
            self.parts.append(" | ")

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, -1, -1):
            opened_tag, hidden, selected = self.stack[index]
            if opened_tag == tag:
                if tag in BLOCK and selected and not hidden:
                    self.parts.append("\n")
                del self.stack[index:]
                break

    def handle_data(self, data):
        if self.stack and self.stack[-1][2] and not self.stack[-1][1]:
            self.parts.append(re.sub(r"\s+", " ", data))


def markdown_text(value):
    return re.sub(r"([\\<>&`*_\[\]])", r"\\\1", value)


def render(config, facts, build_dir):
    origin = config["origin"]
    artifact_index = [f"# {markdown_text(config['name'])}", "", f"> {markdown_text(config['description'])}", "", "## Public guides", ""]
    outputs = {}
    for page in config["pages"]:
        artifact = f"aeo/{page['id']}.md"
        source = (build_dir / page["file"]).resolve()
        require(source.is_relative_to(build_dir), f"HTML outside build directory: {page['file']}")
        parsed = SourceSection(page["section"])
        parsed.feed(source.read_text(encoding="utf-8-sig"))
        parsed.close()
        canonical = origin + page["path"]
        require(parsed.canonicals == [canonical], f"Expected exactly one canonical for {page['path']}: {canonical}")
        require(not parsed.noindex, f"Cannot mirror a noindex page: {page['path']}")
        require(not parsed.autosubmit, f"WebMCP form autosubmit is enabled: {page['path']}")
        require(parsed.found == 1 and not any(selected for _, _, selected in parsed.stack),
                f"Expected exactly one complete section: {page['section']}")
        require(all(parsed.tables), f"Missing table caption: {page['path']}")
        lines = [line.strip(" |") for line in "".join(parsed.parts).splitlines() if line.strip(" |")]
        words = " ".join(" ".join(lines).split())
        require(0 < len(words.split()) <= MAX_WORDS, f"Section must contain 1–{MAX_WORDS} words: {page['section']}")
        for stale in page.get("stale_blacklist", []):
            require(" ".join(stale.split()).casefold() not in words.casefold(), f"Stale statement in {page['section']}: {stale}")

        title = markdown_text(page["title"])
        output = [f"# {title}", "", f"[Read the public page](<{canonical}>)", ""]
        output.extend(markdown_text(line) for line in lines)
        selected = [facts[identifier] for identifier in page["fact_ids"]]
        if selected:
            output += ["", "## Sources", ""]
        for fact in selected:
            require(" ".join(fact["value"].split()).casefold() in words.casefold(), f"Missing expected value for {fact['id']}")
            require(fact["source_url"] in parsed.links, f"Missing exact source link for {fact['id']}")
            source_title = markdown_text(fact["source_title"])
            output.append(f"- [{source_title}](<{fact['source_url']}>) · {markdown_text(fact['applies_to'])} · verified {fact['verified_on']}")
        outputs[artifact] = "\n".join(output) + "\n"
        description = markdown_text(page["description"])
        artifact_index.append(f"- [{title}](<{origin}/{artifact}>) – {description}")

    outputs["llms.txt"] = "\n".join(artifact_index) + "\n"
    return outputs


def verify_or_write(outputs, build_dir, write):
    for relative, content in outputs.items():
        for directory in (build_dir, build_dir / "_aeo_kv"):
            target = directory / relative
            require(target.resolve().is_relative_to(build_dir), f"AEO output outside build directory: {target}")
            expected = content.encode("utf-8")
            if write:
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(expected)
            else:
                require(target.is_file() and target.read_bytes() == expected, f"Missing or stale AEO output: {target}")


def _word_count(text: str) -> int:
    return len(re.findall(r"\S+", text or ""))


def _visible_text(node) -> str:
    clone = BeautifulSoup(str(node), "html.parser")
    for tag in clone(["script", "style", "template", "noscript"]):
        tag.decompose()
    return re.sub(r"\s+", " ", clone.get_text(" ", strip=True)).strip()


def lint_master_html(html_text: str, rel_label: str, blacklist: list[str]) -> list[str]:
    """Deterministic Master AEO DOM audit for a single built HTML document."""
    if BeautifulSoup is None:
        raise RuntimeError("beautifulsoup4 is required for Master AEO HTML linting")

    errors: list[str] = []
    soup = BeautifulSoup(html_text, "html.parser")

    # 1. Global WebMCP safety: forbid toolautosubmit anywhere in any <form>.
    for form in soup.find_all("form"):
        if form.has_attr("toolautosubmit"):
            errors.append(f"{rel_label}: <form> contains forbidden 'toolautosubmit' attribute")

    # 2. Global stale_blacklist check on visible document text.
    body_text = _visible_text(soup.body or soup)
    body_folded = body_text.casefold()
    for phrase in blacklist:
        normalized_phrase = " ".join(phrase.split()).casefold()
        if normalized_phrase and normalized_phrase in body_folded:
            errors.append(f"{rel_label}: stale_blacklist match found: {phrase!r}")

    # 3. Required <main> and <article> landmarks.
    main_el = soup.find("main")
    if main_el is None:
        errors.append(f"{rel_label}: missing <main> landmark")
    article_el = main_el.find("article") if main_el is not None else soup.find("article")
    if article_el is None:
        errors.append(f"{rel_label}: missing <article> landmark inside <main>")
    else:
        # 4. Header freshness ("Last updated") and BLUF word ceiling (<= 110 words).
        header_el = article_el.find("header")
        if header_el is None:
            errors.append(f"{rel_label}: missing <header> inside <article>")
        else:
            header_text = _visible_text(header_el)
            if not LAST_UPDATED_RE.search(header_text):
                errors.append(f"{rel_label}: missing 'Last updated' freshness stamp inside <article><header>")
            bluf_el = header_el.find(attrs={"class": re.compile(r"\baeo-bluf\b")}) or header_el.find("p")
            if bluf_el is not None:
                bluf_words = _word_count(_visible_text(bluf_el))
                if bluf_words > MAX_BLUF_WORDS:
                    errors.append(f"{rel_label}: BLUF exceeds {MAX_BLUF_WORDS} words ({bluf_words} words)")

        # 5. Direct/content <section> checks inside <article>: permanent id, <=400 words, lead <p> 35-155 words.
        sections = article_el.find_all("section")
        for idx, sec in enumerate(sections, start=1):
            if sec.has_attr("hidden") or sec.get("aria-hidden") == "true":
                continue
            sec_id = (sec.get("id") or "").strip()
            if not sec_id or not SLUG.fullmatch(sec_id):
                errors.append(f"{rel_label}: <section> #{idx} missing valid permanent kebab-case id (got {sec_id!r})")
            sec_text = _visible_text(sec)
            sec_words = _word_count(sec_text)
            if sec_words > MAX_WORDS:
                errors.append(f"{rel_label}: <section id='{sec_id}'> exceeds {MAX_WORDS} words ({sec_words} words)")

            # Check lead <p> on editorial CITABLE sections (skip interactive-only calculator widget sections marked data-aeo-interactive="true").
            if sec.get("data-aeo-interactive") != "true":
                lead_p = sec.find("p")
                if lead_p is not None:
                    lead_words = _word_count(_visible_text(lead_p))
                    if lead_words < MIN_LEAD_WORDS or lead_words > MAX_LEAD_WORDS:
                        errors.append(
                            f"{rel_label}: <section id='{sec_id}'> lead <p> has {lead_words} words "
                            f"(required {MIN_LEAD_WORDS}–{MAX_LEAD_WORDS} words)"
                        )

        # 6. Every <table> inside <article> must have <caption> and <= 10 tbody rows.
        for t_idx, table in enumerate(article_el.find_all("table"), start=1):
            caption = table.find("caption")
            if caption is None or not _visible_text(caption):
                errors.append(f"{rel_label}: <table> #{t_idx} missing non-empty <caption>")
            tbody = table.find("tbody")
            rows = tbody.find_all("tr") if tbody is not None else [
                tr for tr in table.find_all("tr") if tr.find("td") is not None
            ]
            if len(rows) > MAX_TABLE_TBODY_ROWS:
                errors.append(
                    f"{rel_label}: <table> #{t_idx} has {len(rows)} tbody rows (max {MAX_TABLE_TBODY_ROWS})"
                )

    # 7. Required valid application/ld+json script.
    ld_scripts = soup.find_all("script", attrs={"type": re.compile(r"^application/ld\+json$", re.I)})
    if not ld_scripts:
        errors.append(f"{rel_label}: missing <script type='application/ld+json'> structured data")
    else:
        for s_idx, script in enumerate(ld_scripts, start=1):
            raw = (script.string or script.get_text() or "").strip()
            try:
                parsed_json = json.loads(raw)
                if not isinstance(parsed_json, (dict, list)):
                    errors.append(f"{rel_label}: JSON-LD block #{s_idx} must be a JSON object or array")
            except Exception as exc:
                errors.append(f"{rel_label}: JSON-LD block #{s_idx} invalid JSON ({exc})")

    return errors


def run_master_lint(config_path: Path, dist_dir: Path) -> list[str]:
    config = json.loads(config_path.read_text(encoding="utf-8"))
    dist_resolved = dist_dir.resolve(strict=True)
    global_blacklist = list(config.get("stale_blacklist", []))

    targets: list[tuple[Path, list[str]]] = []
    pages = config.get("pages")
    if isinstance(pages, list) and pages:
        for page in pages:
            page_blacklist = global_blacklist + list(page.get("stale_blacklist", []))
            if page.get("file"):
                p = (dist_resolved / page["file"]).resolve()
                if not p.is_file():
                    return [f"Missing configured HTML file: {page['file']}"]
                targets.append((p, page_blacklist))
            elif page.get("path"):
                route = page["path"]
                cands = (
                    [dist_resolved / "index.html"]
                    if route == "/"
                    else [
                        dist_resolved / route.strip("/") / "index.html",
                        dist_resolved / f"{route.strip('/')}.html",
                    ]
                )
                found = next((c.resolve() for c in cands if c.is_file()), None)
                if found is None:
                    return [f"Missing built HTML for route {route}"]
                targets.append((found, page_blacklist))
    else:
        skip_dirs = {"_aeo_kv", "_next", "assets", "static"}
        for html_path in sorted(dist_resolved.rglob("*.html")):
            rel_parts = set(html_path.relative_to(dist_resolved).parts[:-1])
            if rel_parts & skip_dirs:
                continue
            if html_path.name in {"404.html", "500.html"}:
                continue
            targets.append((html_path.resolve(), global_blacklist))

    if not targets:
        return [f"No HTML files found in {dist_resolved}"]

    all_errors: list[str] = []
    for html_path, blacklist in targets:
        rel_label = html_path.relative_to(dist_resolved).as_posix()
        html_text = html_path.read_text(encoding="utf-8-sig")
        all_errors.extend(lint_master_html(html_text, rel_label, blacklist))
    return all_errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=Path("aeo.config.json"))
    parser.add_argument("--build-dir", "--dist-dir", dest="build_dir", type=Path, required=True)
    parser.add_argument("--write", action="store_true", help="Generate v1 outputs. The default verifies existing outputs.")
    parser.add_argument("--mode", choices=["auto", "master", "v1"], default="auto")
    args = parser.parse_args()
    try:
        raw_cfg = json.loads(args.config.read_text(encoding="utf-8"))
        mode = args.mode
        if mode == "auto":
            mode = "master" if (raw_cfg.get("master_checks") or raw_cfg.get("version") == 2 or "stale_blacklist" in raw_cfg) else "v1"

        if mode == "master":
            errors = run_master_lint(args.config, args.build_dir)
            if errors:
                for err in errors:
                    print(f"AEO LINT FAIL: {err}", file=sys.stderr)
                raise SystemExit(1)
            print(f"AEO Master lint PASSED for {raw_cfg.get('origin', args.build_dir)}")
            return

        config, facts = load_config(args.config)
        build_dir = args.build_dir.resolve(strict=True)
        outputs = render(config, facts, build_dir)
        verify_or_write(outputs, build_dir, args.write)
        action = "Generated" if args.write else "Verified"
        print(f"{action} {len(outputs)} public AEO files for {config['origin']}")
    except (OSError, ValueError) as error:
        parser.exit(1, f"AEO build gate: {error}\n")


if __name__ == "__main__":
    main()
