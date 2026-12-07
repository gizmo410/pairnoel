#!/bin/sh
# Removes files left after a build, test, or deploy. Local runs keep the
# development server build. The Heroku slug keeps only the built app.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
cd "$ROOT"

if [ "${GIFTMAS_SLUG_CLEANUP:-}" = "1" ]; then
  if [ ! -f .meteor/heroku_build/app/main.js ]; then
    echo "Slug cleanup skipped: the Meteor bundle is not in this directory."
    exit 1
  fi
  echo "Removing source, dependencies, and build caches from the slug."
  find . -mindepth 1 -maxdepth 1 ! -name .meteor ! -name .profile.d -exec rm -rf {} +
  find .meteor -mindepth 1 -maxdepth 1 ! -name heroku_build -exec rm -rf {} +
  # Meteor's server boot reads the package source maps. Leave *.map in place.
  find .meteor/heroku_build/app -type f \
    \( -name "README.md" -o -name "LICENSE" -o -name "CHANGELOG.md" \) \
    -delete
  exit 0
fi

echo "Removing local build artifacts."
if [ -d _build ]; then
  find _build -mindepth 1 -maxdepth 1 ! -name main-dev -exec rm -rf {} +
fi
rm -rf .rsdoctor .meteor/heroku_build bundle

if [ -d .meteor/local ]; then
  find .meteor/local \( -name "* 2" -o -name "* 2.*" \) -delete
fi

for meteor_file in .meteor/packages .meteor/versions; do
  if [ -f "$meteor_file" ] && grep -q "meteortesting:" "$meteor_file"; then
    grep -v "meteortesting:" "$meteor_file" > "$meteor_file.clean"
    mv "$meteor_file.clean" "$meteor_file"
  fi
done

node scripts/clean-test-data.mjs
