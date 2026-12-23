#!/bin/sh
# Packs the built app as a release does: package-app.sh <folder name> <archive>, run from the
# checkout after the build. release.yml uploads what this makes, and the end-to-end tests
# install it, so what they run is what users get.
#
# SPDX-License-Identifier: MIT
set -eu

app="$1"
archive="$2"

# The App Store downloads no more than this of a release (MAX_DOWNLOAD_SIZE in
# nextcloud/appstore), and says so only once the tag is pushed and the release is on GitHub.
limit=$((30 * 1024 * 1024))

# "$app" is inside the folder being copied: leave it out, or rsync reads its own half-written
# temporary files and fails when they vanish (v3.14.0's first run). A leading slash is the
# checkout itself: Composer's packages have folders of the same names. The screenshots are
# shown by the App Store and the README from GitHub, and src/ is what js/ is built from.
mkdir "$app"
rsync -a ./ "$app" \
  --exclude "/$app/" \
  --exclude "/$archive" \
  --exclude ".git" \
  --exclude ".github/" \
  --exclude "node_modules" \
  --exclude "tests/" \
  --exclude "test-results/" \
  --exclude "playwright-report/" \
  --exclude "blob-report/" \
  --exclude "docs/" \
  --exclude "docker/" \
  --exclude "scripts/" \
  --exclude "vendor-bin/" \
  --exclude "dist/" \
  --exclude "threedviewer-app/" \
  --exclude "threedviewer-*/" \
  --exclude "/src/" \
  --exclude "/img/screenshots/" \
  --exclude "/package-lock.json" \
  --exclude "*.map"
tar -czf "$archive" "$app"

size=$(($(wc -c < "$archive")))
echo "$archive: $((size / 1024)) KB of $((limit / 1024)) KB"
if [ "$size" -gt "$limit" ]; then
  rm "$archive"
  echo "The package is over the 30 MB the App Store accepts" >&2
  exit 1
fi
