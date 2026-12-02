#!/bin/sh
set -eu

preview=false
dry_run=false
worker_name=thundermile-portfolio
for argument in "$@"; do
  case "$argument" in
    --preview) preview=true ;;
    --dry-run) dry_run=true ;;
    *) printf 'Usage: %s [--preview] [--dry-run]\n' "$0" >&2; exit 2 ;;
  esac
done

repo=$(CDPATH="" cd -- "$(dirname -- "$0")/.." && pwd)
wrangler="$repo/backend/node_modules/.bin/wrangler"
staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT
mkdir "$staging/public"
revision=$(git -C "$repo" rev-parse HEAD)
git -C "$repo" archive "$revision" index.html assets experience projects > "$staging/site.tar"
tar -xf "$staging/site.tar" -C "$staging/public"

if [ "$preview" = true ]; then
  worker_name=thundermile-portfolio-preview
  mkdir "$staging/public/arts"
  git -C "$repo" archive "$revision:backend/arts" > "$staging/arts.tar"
  tar -xf "$staging/arts.tar" -C "$staging/public/arts"
  git -C "$repo" show "$revision:backend/arts-preview.html.in" > "$staging/public/arts/index.html"
  for file in index.html experience/index.html projects/index.html projects/widefield-assembly/index.html projects/classnote-live/index.html; do
    sed 's|<!-- arts-preview-nav -->|<a href="/arts/">Arts</a>|' "$staging/public/$file" > "$staging/page.html"
    mv "$staging/page.html" "$staging/public/$file"
  done
fi

cat > "$staging/wrangler.json" <<JSON
{
  "name": "$worker_name",
  "compatibility_date": "2026-12-01",
  "workers_dev": true,
  "preview_urls": false,
  "assets": { "directory": "./public", "html_handling": "auto-trailing-slash" }
}
JSON

cd "$staging"
set -- deploy --config wrangler.json
if [ "$dry_run" = true ]; then set -- "$@" --dry-run; fi
"$wrangler" "$@"
