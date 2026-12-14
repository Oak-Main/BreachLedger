#!/usr/bin/env python3
"""Compile clean CITABLE Markdown mirrors, llms.txt (<4 KB), and kv_upload.json from built HTML."""

from __future__ import annotations

import argparse
from datetime import date
import hashlib
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

try:
    from bs4 import BeautifulSoup, Tag
except ImportError:  # pragma: no cover - bs4 is installed in .venv and CI
    BeautifulSoup = None
    Tag = None


MAX_LLMS_BYTES = 4096
UTM_PATTERN = re.compile(r"[?&]utm_[a-z0-9_]+=", re.IGNORECASE)
LAST_UPDATED_PATTERN = re.compile(r"Last updated:\s*(\d{4}-\d{2}-\d{2})", re.IGNORECASE)


def normalize_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def route_from_html_path(dist_dir: Path, html_path: Path) -> str:
    rel = html_path.relative_to(dist_dir).as_posix()
    if rel == "index.html":
        return "/"
    if rel.endswith("/index.html"):
        return "/" + rel[: -len("/index.html")]
    if rel.endswith(".html"):
        return "/" + rel[: -len(".html")]
    return "/" + rel


def md_relpath_from_route(route: str) -> str:
    if route == "/":
        return "index.md"
    clean = route.strip("/")
    return f"{clean}.md"


def slug_from_route(route: str) -> str:
    if route == "/":
        return "index"
    return route.strip("/").replace("/", "-")


def render_table_markdown(table_tag) -> list[str]:
    lines: list[str] = []
    caption = table_tag.find("caption")
    if caption:
        cap_txt = normalize_ws(caption.get_text(" ", strip=True))
        if cap_txt:
            lines.append(f"**{cap_txt}**")
            lines.append("")
    rows = table_tag.find_all("tr")
    matrix: list[list[str]] = []
    for tr in rows:
        cells = [normalize_ws(c.get_text(" ", strip=True)).replace("|", "\\|") for c in tr.find_all(["th", "td"])]
        if cells:
            matrix.append(cells)
    if not matrix:
        return lines
    width = max(len(r) for r in matrix)
    padded = [r + [""] * (width - len(r)) for r in matrix]
    lines.append("| " + " | ".join(padded[0]) + " |")
    lines.append("| " + " | ".join(["---"] * width) + " |")
    for row in padded[1:]:
        lines.append("| " + " | ".join(row) + " |")
    lines.append("")
    return lines


def extract_article_markdown(html_text: str, canonical_url: str, route: str, fallback_title: str) -> tuple[str, dict]:
    if BeautifulSoup is None:
        raise RuntimeError("beautifulsoup4 is required for compile_md_mirrors.py")

    soup = BeautifulSoup(html_text, "html.parser")
    for junk in soup(["script", "style", "template", "noscript", "svg", "form"]):
        junk.decompose()

    title_el = soup.find("h1") or soup.find("title")
    title = normalize_ws(title_el.get_text(" ", strip=True)) if title_el else fallback_title
    desc_meta = soup.find("meta", attrs={"name": re.compile(r"^description$", re.I)})
    description = normalize_ws(desc_meta.get("content", "")) if desc_meta else ""

    article = soup.find("article") or soup.find("main") or soup.body or soup
    full_text = normalize_ws(article.get_text(" ", strip=True))
    m_updated = LAST_UPDATED_PATTERN.search(full_text)
    last_updated = m_updated.group(1) if m_updated else date.today().isoformat()

    article_id = article.get("id") if hasattr(article, "get") else None
    article_id = article_id or slug_from_route(route)

    body_lines: list[str] = []
    seen_tables: set[int] = set()

    def walk(node) -> None:
        if not isinstance(node, Tag):
            return
        name = node.name.lower()
        if name in {"nav", "footer", "button"}:
            return
        if node.has_attr("hidden") or node.get("aria-hidden") == "true":
            return

        if name in {"h1", "h2", "h3", "h4"}:
            level = int(name[1])
            txt = normalize_ws(node.get_text(" ", strip=True))
            if txt:
                body_lines.append(f"{'#' * level} {txt}")
                body_lines.append("")
            return
        if name == "p":
            txt = normalize_ws(node.get_text(" ", strip=True))
            if txt:
                body_lines.append(txt)
                body_lines.append("")
            return
        if name in {"ul", "ol"}:
            for idx, li in enumerate(node.find_all("li", recursive=False), start=1):
                prefix = f"{idx}." if name == "ol" else "-"
                parts = []
                txt = normalize_ws(li.get_text(" ", strip=True))
                links = [a.get("href") for a in li.find_all("a", href=True) if str(a.get("href", "")).startswith("https://")]
                if txt:
                    if links and links[0] not in txt:
                        parts.append(f"{txt} ({links[0]})")
                    else:
                        parts.append(txt)
                if parts:
                    body_lines.append(f"{prefix} {' '.join(parts)}")
            body_lines.append("")
            return
        if name == "table":
            if id(node) not in seen_tables:
                seen_tables.add(id(node))
                body_lines.extend(render_table_markdown(node))
            return
        if name == "aside":
            label = node.get("aria-label") or "Key Facts"
            body_lines.append(f"### {normalize_ws(str(label))}")
            body_lines.append("")
            for child in node.children:
                walk(child)
            return

        for child in node.children:
            walk(child)

    walk(article)

    body_md = "\n".join(body_lines).strip()
    if not body_md:
        body_md = f"# {title}\n\n{full_text}"

    passage_sha256 = hashlib.sha256(body_md.encode("utf-8")).hexdigest()
    safe_title = title.replace('"', '\\"')
    safe_desc = description.replace('"', '\\"')
    frontmatter = [
        "---",
        f'title: "{safe_title}"',
        f'canonical_url: "{canonical_url}"',
        f'route: "{route}"',
        f'article_id: "{article_id}"',
        f'last_updated: "{last_updated}"',
        f'content_sha256: "{passage_sha256}"',
    ]
    if safe_desc:
        frontmatter.append(f'description: "{safe_desc}"')
    frontmatter.append("---")
    frontmatter.append("")

    markdown = "\n".join(frontmatter) + body_md + "\n"
    meta = {
        "title": title,
        "description": description,
        "route": route,
        "canonical_url": canonical_url,
        "last_updated": last_updated,
        "sha256": passage_sha256,
    }
    return markdown, meta


def discover_html_files(dist_dir: Path, config: dict) -> list[tuple[Path, str, str]]:
    """Return list of (html_path, route, fallback_title)."""
    pages = config.get("pages")
    results: list[tuple[Path, str, str]] = []
    if isinstance(pages, list) and pages:
        for page in pages:
            html_file = page.get("file")
            route = page.get("path") or "/"
            title = page.get("title") or config.get("name") or route
            if html_file:
                target = (dist_dir / html_file).resolve()
                if target.is_file():
                    results.append((target, route, title))
                    continue
            # Auto-resolve from route
            candidates = (
                [dist_dir / "index.html"]
                if route == "/"
                else [
                    dist_dir / route.strip("/") / "index.html",
                    dist_dir / f"{route.strip('/')}.html",
                ]
            )
            for cand in candidates:
                if cand.is_file():
                    results.append((cand.resolve(), route, title))
                    break
        if results:
            return results

    skip_dirs = {"_aeo_kv", "_next", "assets", "static"}
    for html_path in sorted(dist_dir.rglob("*.html")):
        rel_parts = set(html_path.relative_to(dist_dir).parts[:-1])
        if rel_parts & skip_dirs:
            continue
        if html_path.name in {"404.html", "500.html", "google*.html"}:
            continue
        route = route_from_html_path(dist_dir, html_path)
        results.append((html_path.resolve(), route, config.get("name") or route))
    return results


def build_llms_txt(config: dict, pages_meta: list[dict], origin: str) -> str:
    name = config.get("name") or urlsplit(origin).hostname or "Oak & Main"
    description = config.get("description") or "Verified public calculators and reference guides."
    lines = [
        f"# {name}",
        "",
        f"> {description}",
        "",
        "## Canonical Markdown Mirrors",
        "",
    ]
    for meta in pages_meta:
        md_rel = md_relpath_from_route(meta["route"])
        url = f"{origin}/{md_rel}"
        desc = f" — {meta['description']}" if meta.get("description") else ""
        lines.append(f"- [{meta['title']}]({url}){desc}")

    llms_text = "\n".join(lines).strip() + "\n"
    if UTM_PATTERN.search(llms_text):
        raise ValueError("llms.txt must not contain UTM tracking parameters")
    encoded = llms_text.encode("utf-8")
    if len(encoded) >= MAX_LLMS_BYTES:
        # Trim descriptions to guarantee strict < 4096 bytes while keeping all routes.
        compact = [f"# {name}", "", f"> {description[:200]}", "", "## Canonical Markdown Mirrors", ""]
        for meta in pages_meta:
            md_rel = md_relpath_from_route(meta["route"])
            compact.append(f"- [{meta['title'][:80]}]({origin}/{md_rel})")
        llms_text = "\n".join(compact).strip() + "\n"
        encoded = llms_text.encode("utf-8")
        if len(encoded) >= MAX_LLMS_BYTES:
            raise ValueError(f"llms.txt exceeds {MAX_LLMS_BYTES} bytes ({len(encoded)} bytes)")
    return llms_text


def compile_mirrors(config_path: Path, dist_dir: Path) -> dict:
    config = json.loads(config_path.read_text(encoding="utf-8"))
    origin = str(config.get("origin", "")).rstrip("/")
    parsed_origin = urlsplit(origin)
    if parsed_origin.scheme != "https" or not parsed_origin.hostname:
        raise ValueError(f"Invalid HTTPS origin in {config_path}: {origin}")
    host = parsed_origin.hostname.lower()

    dist_resolved = dist_dir.resolve(strict=True)
    kv_dir = dist_resolved / "_aeo_kv"
    kv_dir.mkdir(parents=True, exist_ok=True)

    html_targets = discover_html_files(dist_resolved, config)
    if not html_targets:
        raise ValueError(f"No built HTML files discovered in {dist_resolved}")

    kv_entries: list[dict[str, str]] = []
    seen_kv_keys: set[str] = set()
    pages_meta: list[dict] = []

    def add_kv(key: str, value: str) -> None:
        if key not in seen_kv_keys:
            seen_kv_keys.add(key)
            kv_entries.append({"key": key, "value": value})

    for html_path, route, fallback_title in html_targets:
        html_text = html_path.read_text(encoding="utf-8-sig")
        canonical_url = f"{origin}{route}"
        markdown, meta = extract_article_markdown(html_text, canonical_url, route, fallback_title)
        if UTM_PATTERN.search(markdown):
            raise ValueError(f"Compiled Markdown for {route} contains UTM parameters")

        md_rel = md_relpath_from_route(route)
        out_kv_file = kv_dir / md_rel
        out_kv_file.parent.mkdir(parents=True, exist_ok=True)
        out_kv_file.write_text(markdown, encoding="utf-8", newline="\n")

        # Also emit direct public mirror in dist/ for static hosts without worker fallback.
        out_pub_file = dist_resolved / md_rel
        out_pub_file.parent.mkdir(parents=True, exist_ok=True)
        out_pub_file.write_text(markdown, encoding="utf-8", newline="\n")

        # Register canonical host keys (apex + www if applicable) and /aeo/<slug>.md alias.
        add_kv(f"{host}/{md_rel}", markdown)
        slug = slug_from_route(route)
        add_kv(f"{host}/aeo/{slug}.md", markdown)
        pages_meta.append(meta)

    llms_txt = build_llms_txt(config, pages_meta, origin)
    (dist_resolved / "llms.txt").write_text(llms_txt, encoding="utf-8", newline="\n")
    (kv_dir / "llms.txt").write_text(llms_txt, encoding="utf-8", newline="\n")
    add_kv(f"{host}/llms.txt", llms_txt)

    kv_upload_path = kv_dir / "kv_upload.json"
    kv_upload_path.write_text(json.dumps(kv_entries, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")

    return {
        "origin": origin,
        "pages_compiled": len(pages_meta),
        "kv_entries": len(kv_entries),
        "llms_bytes": len(llms_txt.encode("utf-8")),
        "kv_upload_path": str(kv_upload_path),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=Path("aeo.config.json"))
    parser.add_argument("--dist-dir", "--build-dir", dest="dist_dir", type=Path, default=Path("dist"))
    args = parser.parse_args()
    try:
        summary = compile_mirrors(args.config, args.dist_dir)
        print(json.dumps(summary))
        return 0
    except Exception as exc:
        print(f"compile_md_mirrors error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
