#!/usr/bin/env bash
# Publish dengogt.com: build here, upload dist to the server, reinstall deps and restart pm2 «dengo-site».
# Caddy serves dist/client and proxies /api/* to node on 127.0.0.1:4500 (~/dengo/caddy/dengo-site.caddy).
#   bash scripts/deploy.sh
set -e
cd "$(dirname "$0")/.."
SERVER=${SERVER:-root@2.29.42.85}
npx astro build
tar czf - dist package.json package-lock.json | ssh "$SERVER" 'set -e
  mkdir -p /home/deploy/dengo/site && cd /home/deploy/dengo/site
  rm -rf dist.new && mkdir dist.new && tar xzf - -C dist.new
  mv dist.new/package.json dist.new/package-lock.json . && rm -rf dist.old && { [ -d dist ] && mv dist dist.old || true; } && mv dist.new/dist dist && rm -rf dist.new
  chown -R deploy:deploy /home/deploy/dengo/site
  sudo -u deploy -H bash -lc "cd ~/dengo/site && npm ci --omit=dev --no-audit --no-fund >/dev/null && export HOST=127.0.0.1 PORT=4500 && (pm2 restart dengo-site --update-env || pm2 start dist/server/entry.mjs --name dengo-site) >/dev/null && pm2 save >/dev/null"
  rm -rf dist.old
  sleep 2; curl -s -o /dev/null -w "node: %{http_code}\n" http://127.0.0.1:4500/'
curl -s -o /dev/null -w "dengogt.com: %{http_code}\n" --resolve dengogt.com:443:2.29.42.85 https://dengogt.com/
