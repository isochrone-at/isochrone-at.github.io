#!/bin/sh
# Copy the page and the refresh tooling to the Odroid test copy
# (Tailscale Funnel link).
#   deploy/push-odroid.sh              page only; the Odroid keeps its own data
#   deploy/push-odroid.sh --with-data  also overwrite the Odroid's data with site/data
# The timetable data on the Odroid is rebuilt weekly by deploy/refresh.py
# (cron), so it is not overwritten by default.
# robots.txt exists only on the Odroid and keeps search engines away from the
# test link; the exclude protects it from --delete.
set -e
cd "$(dirname "$0")/.."
host=isochrone@bullseye-server
if [ "$1" = "--with-data" ]; then
  rsync -az --delete --exclude 'data/pack.json' --exclude 'robots.txt' \
    --exclude 'data.new' --exclude 'data.old' site/ "$host:isochrone-site/"
else
  rsync -az --delete --exclude '/data' --exclude '/data.new' --exclude '/data.old' \
    --exclude 'robots.txt' site/ "$host:isochrone-site/"
fi
ssh "$host" 'mkdir -p isochrone-refresh/build isochrone-refresh/deploy isochrone-refresh/data/borders'
rsync -az build/convert.py "$host:isochrone-refresh/build/"
rsync -az deploy/refresh.py deploy/publish-data.sh "$host:isochrone-refresh/deploy/"
rsync -az data/borders/countries-10m.json "$host:isochrone-refresh/data/borders/"
