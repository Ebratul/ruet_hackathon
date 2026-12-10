#!/usr/bin/env bash
# Redeploy the latest main: sudo bash /opt/night-watch/deploy/update.sh
# WARNING: a restart wipes every in-memory night. Never run during the evaluation window
# (2026-12-10 22:00 → 2026-12-12 22:00 BST).
set -euo pipefail
APP_DIR="/opt/night-watch"
NOW=$(date +%s); LOCK=$(date -d '2026-12-10T22:00:00+06:00' +%s); UNLOCK=$(date -d '2026-12-12T22:00:00+06:00' +%s)
if [ "$NOW" -ge "$LOCK" ] && [ "$NOW" -lt "$UNLOCK" ]; then echo "Frozen: evaluation window. Not redeploying."; exit 1; fi
git -C "$APP_DIR" fetch --quiet origin && git -C "$APP_DIR" reset --hard --quiet origin/main
chown -R nightwatch:nightwatch "$APP_DIR"
sudo -u nightwatch bash -c "cd $APP_DIR && npm ci --no-audit --no-fund && npm run build"
systemctl restart night-watch
sleep 2 && curl -fsS http://127.0.0.1:3000/health && echo " — deployed $(git -C "$APP_DIR" log --oneline -1)"
