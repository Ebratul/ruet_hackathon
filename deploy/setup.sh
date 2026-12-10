#!/usr/bin/env bash
# Night Watch — one-time VPS setup (Ubuntu/Debian). Run as root:  sudo bash setup.sh [domain]
#   domain: a DNS name pointing at this server (e.g. nightwatch.example.com or myname.duckdns.org).
#           If omitted, <public-ip>.sslip.io is used (works without owning a domain).
# Result: one always-on systemd service (C2) on 127.0.0.1:3000, behind Caddy with automatic HTTPS.
set -euo pipefail

REPO_URL="https://github.com/Ebratul/ruet_hackathon.git"
APP_DIR="/opt/night-watch"
APP_USER="nightwatch"
PORT=3000

[ "$(id -u)" -eq 0 ] || { echo "Run as root (sudo bash setup.sh [domain])"; exit 1; }

DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then
  IP=$(curl -4 -s https://api.ipify.org)
  DOMAIN="${IP//./-}.sslip.io"
fi
echo ">> Using domain: $DOMAIN"

echo ">> Installing base packages"
apt-get update -y
apt-get install -y curl git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  echo ">> Installing Node.js 24"
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
node -v

if ! command -v caddy >/dev/null; then
  echo ">> Installing Caddy"
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"

echo ">> Fetching code"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --quiet origin && git -C "$APP_DIR" reset --hard --quiet origin/main
else
  git clone --quiet "$REPO_URL" "$APP_DIR"
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

echo ">> Building"
sudo -u "$APP_USER" bash -c "cd $APP_DIR && npm ci --no-audit --no-fund && npm run build"

echo ">> systemd service"
cat > /etc/systemd/system/night-watch.service <<UNIT
[Unit]
Description=Night Watch rule engine (single process, in-memory state)
After=network-online.target
Wants=network-online.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
Environment=PORT=$PORT
ExecStart=/usr/bin/node dist/server.js
Restart=always
RestartSec=1
LimitNOFILE=65536

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now night-watch
systemctl restart night-watch

echo ">> Caddy (automatic HTTPS)"
cat > /etc/caddy/Caddyfile <<CADDY
$DOMAIN {
    encode gzip
    reverse_proxy 127.0.0.1:$PORT
}
CADDY
systemctl reload caddy || systemctl restart caddy

if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp && ufw allow 443/tcp
fi

echo ">> Waiting for the service"
for i in $(seq 1 30); do
  curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS "http://127.0.0.1:$PORT/health" && echo
echo ">> Checking HTTPS (certificate issuance can take ~30 s)"
for i in $(seq 1 20); do
  curl -fsS "https://$DOMAIN/health" >/dev/null 2>&1 && break
  sleep 3
done
curl -sS -w ' %{http_code}\n' "https://$DOMAIN/health" || true
echo
echo "BASE URL: https://$DOMAIN"
