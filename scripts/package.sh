#!/usr/bin/env bash
# Builds the submission: bash scripts/package.sh <roll-number>
# Only committed files are included, so .env, node_modules and builds cannot enter.
set -euo pipefail
roll=${1:?roll number}
cd "$(git rev-parse --show-toplevel)"
rm -rf "submission/$roll" "submission/$roll.zip"
mkdir -p "submission/$roll"
git archive HEAD | tar -x -C "submission/$roll"
rm "submission/$roll/scripts/challenge.cjs" # a one-off check of the live site, kept in the repository only
cp docs/Parallax-report.pdf "submission/$roll/$roll-report.pdf"
cd "submission/$roll"
{
  echo "Parallax submission, commit $(git -C "$OLDPWD" rev-parse HEAD)"
  echo "SHA-256  bytes  file"
  find . -type f ! -name MANIFEST.txt | sort | while read -r f; do
    printf '%s  %s  %s\n' "$(sha256sum "$f" | cut -d' ' -f1)" "$(stat -c %s "$f")" "${f#./}"
  done
} > MANIFEST.txt
cd ..
python3 -m zipfile -c "$roll.zip" "$roll"
ls -l "$roll.zip"
