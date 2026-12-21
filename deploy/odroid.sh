#!/usr/bin/env bash
# Put the page on another machine in the tailnet and open it with Tailscale Funnel.
# Usage: deploy/odroid.sh user@host      (host = the Odroid's Tailscale name or IP)
# Needs: SSH access to that machine, python3 and tailscale on it.
set -euo pipefail
target="${1:?usage: deploy/odroid.sh user@host}"
here="$(cd "$(dirname "$0")/.." && pwd)"

# 1. Copy the page (pack.json is only the artifact fallback: not needed when hosted).
rsync -az --delete --exclude 'data/pack.json' "$here/site/" "$target:isochrone-site/"

# 2. Serve it on the machine itself, on localhost only, restarting at boot
#    (cron @reboot: works for an account without a systemd user session).
ssh "$target" 'cat > ~/isochrone-serve.sh <<"SH"
#!/bin/sh
cd "$HOME/isochrone-site" && exec /usr/bin/python3 -m http.server 8765 --bind 127.0.0.1
SH
chmod +x ~/isochrone-serve.sh
(crontab -l 2>/dev/null | grep -v isochrone-serve; echo "@reboot $HOME/isochrone-serve.sh >/dev/null 2>&1") | crontab -
ss -ltn | grep -q "127.0.0.1:8765" || { setsid nohup ~/isochrone-serve.sh >/dev/null 2>&1 < /dev/null & sleep 2; }
curl -s -o /dev/null -w "local http %{http_code}\n" http://127.0.0.1:8765/'

# 3. Publish through Funnel (prints the https://…ts.net link; the first time it
#    may print a link to enable Funnel/HTTPS for the tailnet in the admin console).
#    Needs root once on that machine:  sudo tailscale funnel --bg 8765
ssh "$target" 'tailscale funnel --bg 8765; tailscale funnel status'
