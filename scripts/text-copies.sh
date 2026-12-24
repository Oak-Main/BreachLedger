#!/usr/bin/env bash
# Plain-text copies (/index.md, /rights/ca.md, /llms.txt ...) are served to
# readers and AI agents by the shared edge worker from a KV namespace, not from
# this site's own files. Until 2026-12-24 nothing in the pipeline updated them,
# and the California copy went on stating superseded law after the page was
# corrected. Both publishing workflows now run this around the deploy:
#
#   scripts/text-copies.sh compile   after the build, before the deploy
#   scripts/text-copies.sh upload    after the deploy
set -euo pipefail

NAMESPACE_ID=acdfe3e449874e9482758b647bac0559   # AEO_MD_KV, shared across sites
BUNDLE="${RUNNER_TEMP:-/tmp}/breachbook-text-copies.json"

case "${1:-}" in
  compile)
    python3 -m venv "${RUNNER_TEMP:-/tmp}/text-copies-venv"
    "${RUNNER_TEMP:-/tmp}/text-copies-venv/bin/pip" install --quiet beautifulsoup4
    "${RUNNER_TEMP:-/tmp}/text-copies-venv/bin/python" scripts/compile_md_mirrors.py --config aeo.config.json --dist-dir dist
    # The bundle is an upload file, not a page: keep it out of the deploy.
    mv dist/_aeo_kv/kv_upload.json "$BUNDLE"
    rm -r dist/_aeo_kv
    # The namespace holds other sites' files too. Refuse anything not ours.
    node -e '
      const rows = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      const foreign = rows.filter((r) => !r.key.startsWith("breachbook.org/") || !r.value);
      if (!rows.length || foreign.length) { console.error("refusing text copies:", rows.length, "rows,", foreign.map((r) => r.key)); process.exit(1); }
      console.log(rows.length, "text copies ready");
    ' "$BUNDLE"
    ;;
  upload)
    npx wrangler kv bulk put "$BUNDLE" --namespace-id "$NAMESPACE_ID" --remote
    ;;
  *)
    echo "usage: $0 compile|upload" >&2
    exit 2
    ;;
esac
