#!/usr/bin/env bash
# Rebuild cats/index.json from the photos in cats/.
# Run after adding or removing photos, then click Reload on chrome://extensions.
# HEIC photos (iPhone default) are converted to JPEG with macOS `sips`,
# because Chrome can't display HEIC.
set -euo pipefail

cd "$(dirname "$0")/../cats"
shopt -s nullglob nocaseglob

for heic in *.heic; do
  jpg="${heic%.*}.jpg"
  if [ -e "$jpg" ]; then
    continue
  fi
  if command -v sips >/dev/null 2>&1; then
    sips -s format jpeg "$heic" --out "$jpg" >/dev/null
    echo "Converted $heic -> $jpg"
  else
    echo "Skipping $heic: Chrome can't show HEIC; convert it to JPEG." >&2
  fi
done

files=(*.jpg *.jpeg *.png *.gif *.webp *.avif)
{
  printf '['
  sep=''
  for f in "${files[@]}"; do
    escaped=${f//\\/\\\\}
    escaped=${escaped//\"/\\\"}
    printf '%s\n  "%s"' "$sep" "$escaped"
    sep=','
  done
  [ ${#files[@]} -gt 0 ] && printf '\n'
  printf ']\n'
} > index.json

echo "cats/index.json now lists ${#files[@]} photo(s)."
