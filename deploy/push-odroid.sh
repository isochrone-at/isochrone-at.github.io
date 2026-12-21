#!/bin/sh
# Copy site/ to the Odroid test copy (Tailscale Funnel link).
# robots.txt exists only on the Odroid and keeps search engines away from the
# test link; the exclude protects it from --delete.
set -e
cd "$(dirname "$0")/.."
rsync -az --delete --exclude 'data/pack.json' --exclude 'robots.txt' \
  site/ isochrone@bullseye-server:isochrone-site/
