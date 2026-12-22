#!/bin/sh
# Publish the built timetable data to GitHub Pages.
#   deploy/publish-data.sh [--force] [DATA_DIR]   default: ~/isochrone-site/data
# Does nothing when the data is the same as at the last publish, unless --force.
#
# Force-pushes ONE commit to the "data" branch holding site/data/ and the
# deploy workflow, so the repository does not grow with every refresh.
# "main" holds the code only; the workflow joins both and deploys.
# On the Odroid this uses the write deploy key ~/.ssh/id_ed25519_pages.
set -eu
force=no
if [ "${1:-}" = "--force" ]; then force=yes; shift; fi
data=${1:-$HOME/isochrone-site/data}
repo=${ISOCHRONE_REPO:-git@github.com:isochrone-at/isochrone-at.github.io.git}
key=$HOME/.ssh/id_ed25519_pages
if [ -f "$key" ]; then
  GIT_SSH_COMMAND="ssh -i $key -o IdentitiesOnly=yes -o BatchMode=yes"
  export GIT_SSH_COMMAND
fi

[ -f "$data/meta.json" ] || { echo "no meta.json in $data" >&2; exit 2; }

# Skip when this exact data was already published from this machine.
stamp=$HOME/.isochrone-published
sum=$(cd "$data" && find . -maxdepth 1 -type f ! -name pack.json | sort | xargs sha256sum | sha256sum | cut -d' ' -f1)
if [ "$force" = no ] && [ -f "$stamp" ] && [ "$(cat "$stamp")" = "$sum" ]; then
  echo "data unchanged since last publish; nothing to do"
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
git init -q
git checkout -q -b data
# The workflow must exist on the pushed branch for GitHub to run it.
git fetch -q --depth 1 "$repo" main
git checkout -q FETCH_HEAD -- .github/workflows/pages.yml
mkdir -p site/data
for file in "$data"/*; do
  [ -f "$file" ] || continue
  [ "$(basename "$file")" = pack.json ] && continue
  cp "$file" site/data/
done
git add -A
git -c user.name=isochrone-at -c user.email=isochrone-at@users.noreply.github.com \
  commit -q -m "Timetable data $(date -u +%Y-%m-%d)"
git push -q --force "$repo" data
echo "$sum" > "$stamp"
echo "published $(ls site/data | wc -l) files to branch data"
