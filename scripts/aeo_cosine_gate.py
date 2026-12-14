#!/usr/bin/env python3
"""Vector similarity gate using gemini-embedding-001 (centroid >= 0.65, query >= 0.72)."""

from __future__ import annotations

import argparse
import json
import math
import os
from pathlib import Path
import re
import sys

try:
    import httpx
except ImportError:  # pragma: no cover
    httpx = None

try:
    from bs4 import BeautifulSoup
except ImportError:  # pragma: no cover
    BeautifulSoup = None


EMBED_MODEL = "gemini-embedding-001"
DEFAULT_CENTROID_MIN = 0.65
DEFAULT_QUERY_MIN = 0.72


def cosine_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    if not vec_a or len(vec_a) != len(vec_b):
        raise ValueError("Embedding vectors must be non-empty and equal length")
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    norm_a = math.sqrt(sum(a * a for a in vec_a))
    norm_b = math.sqrt(sum(b * b for b in vec_b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


def mean_vector(vectors: list[list[float]]) -> list[float]:
    if not vectors:
        raise ValueError("Cannot compute centroid of empty vector list")
    dim = len(vectors[0])
    return [sum(v[i] for v in vectors) / len(vectors) for i in range(dim)]


def extract_section_text(html_path: Path, section_id: str | None = None) -> str:
    html = html_path.read_text(encoding="utf-8-sig")
    if BeautifulSoup is None:
        return re.sub(r"<[^>]+>", " ", html)
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "template", "noscript"]):
        tag.decompose()
    node = soup.find(id=section_id) if section_id else (soup.find("article") or soup.find("main") or soup.body)
    if node is None:
        raise ValueError(f"Section {section_id!r} not found in {html_path}")
    return re.sub(r"\s+", " ", node.get_text(" ", strip=True)).strip()


def embed_text_gemini(text: str, api_key: str) -> list[float]:
    if httpx is None:
        raise RuntimeError("httpx is required when GEMINI_API_KEY is set")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{EMBED_MODEL}:embedContent"
    payload = {
        "model": f"models/{EMBED_MODEL}",
        "content": {"parts": [{"text": text[:8000]}]},
    }
    resp = httpx.post(
        url,
        params={"key": api_key},
        json=payload,
        timeout=30.0,
    )
    resp.raise_for_status()
    data = resp.json()
    values = data.get("embedding", {}).get("values")
    if not isinstance(values, list) or not values:
        raise ValueError("Gemini embedding response missing values")
    return [float(x) for x in values]


def evaluate_vector_targets(
    config: dict,
    dist_dir: Path,
    embed_fn,
    centroid_min: float = DEFAULT_CENTROID_MIN,
    query_min: float = DEFAULT_QUERY_MIN,
) -> tuple[bool, list[dict]]:
    targets = config.get("vector_targets") or []
    if not targets:
        return True, []

    results: list[dict] = []
    all_ok = True
    for target in targets:
        rel_file = target.get("file")
        route = target.get("path", "/")
        section_id = target.get("section_id")
        queries = target.get("queries") or []
        c_min = float(target.get("centroid_min", centroid_min))
        q_min = float(target.get("query_min", query_min))

        if rel_file:
            html_path = (dist_dir / rel_file).resolve()
        else:
            html_path = (
                (dist_dir / "index.html")
                if route == "/"
                else (dist_dir / route.strip("/") / "index.html")
            ).resolve()
            if not html_path.is_file():
                html_path = (dist_dir / f"{route.strip('/')}.html").resolve()

        passage_text = extract_section_text(html_path, section_id)
        passage_vec = embed_fn(passage_text)

        query_vecs = [embed_fn(q) for q in queries]
        if not query_vecs:
            continue

        centroid_vec = mean_vector(query_vecs)
        centroid_cos = cosine_similarity(passage_vec, centroid_vec)
        query_scores = [
            {"query": q, "cosine": round(cosine_similarity(passage_vec, qv), 4)}
            for q, qv in zip(queries, query_vecs)
        ]
        max_query_cos = max(item["cosine"] for item in query_scores)
        min_query_cos = min(item["cosine"] for item in query_scores)
        passed = centroid_cos >= c_min and min_query_cos >= q_min
        if not passed:
            all_ok = False

        results.append(
            {
                "file": str(html_path.relative_to(dist_dir.resolve()).as_posix()),
                "section_id": section_id,
                "centroid_cosine": round(centroid_cos, 4),
                "min_query_cosine": round(min_query_cos, 4),
                "max_query_cosine": round(max_query_cos, 4),
                "thresholds": {"centroid": c_min, "query": q_min},
                "passed": passed,
                "queries": query_scores,
            }
        )
    return all_ok, results


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=Path("aeo.config.json"))
    parser.add_argument("--dist-dir", "--build-dir", dest="dist_dir", type=Path, default=Path("dist"))
    args = parser.parse_args()

    config = json.loads(args.config.read_text(encoding="utf-8"))
    targets = config.get("vector_targets") or []
    if not targets:
        print("aeo_cosine_gate: no vector_targets configured; skipping.")
        return 0

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        print("aeo_cosine_gate: GEMINI_API_KEY not set; skipping embedding check.")
        return 0

    try:
        ok, results = evaluate_vector_targets(
            config,
            args.dist_dir,
            lambda txt: embed_text_gemini(txt, api_key),
        )
        print(json.dumps({"passed": ok, "results": results}, indent=2))
        return 0 if ok else 1
    except Exception as exc:
        print(f"aeo_cosine_gate error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
