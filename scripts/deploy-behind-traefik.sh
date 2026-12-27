#!/usr/bin/env bash
# Starts (or updates) DM AI CHAT on a server where Traefik already serves other sites, such as one with Coolify.
# It only adds this app: the proxy and your other sites are not changed or restarted.
#
#   First time:  bash scripts/deploy-behind-traefik.sh chat.yourbusiness.com
#   Update:      git pull && bash scripts/deploy-behind-traefik.sh
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
stop() { printf '\n\033[31mStopped:\033[0m %s\n' "$*" >&2; exit 1; }

# .env, one KEY=value per line. Values are kept in single quotes, so $ and # in a password stay as typed.
saved() { [ -f .env ] || return 0; sed -n "s/^$1=//p" .env | tail -1 | sed "s/^'\(.*\)'\$/\1/"; }
save() {
  touch .env
  { grep -v "^$1=" .env || true; printf "%s='%s'\n" "$1" "$2"; } > .env.new
  mv .env.new .env
}

# --- Checks. Nothing is changed until they all pass. ---
command -v docker >/dev/null || stop "Docker isn't installed on this server."
docker info >/dev/null 2>&1 || stop "Can't talk to Docker. Run this as root."
docker compose version >/dev/null 2>&1 || stop "The Docker Compose plugin is missing."

domain="${1:-$(saved DMAICHAT_DOMAIN)}"
domain="${domain#https://}"; domain="${domain#http://}"; domain="${domain%/}"
[[ "$domain" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || stop "Add your address, like: bash scripts/deploy-behind-traefik.sh chat.yourbusiness.com"

proxy="$(docker ps --filter publish=443 --format '{{.Names}} {{.Image}}' | awk 'tolower($2) ~ /traefik/ {print $1; exit}')"
[ -n "$proxy" ] || stop "No Traefik proxy is serving port 443 here. Follow “Put it online” in the README instead."
args="$(docker inspect -f '{{range .Args}}{{println .}}{{end}}' "$proxy")"
entrypoint() { sed -nE "s/^--entrypoints\.([^.]+)\.address=.*:$1(\/tcp)?\$/\1/Ip" <<<"$args" | head -1; }
https="$(entrypoint 443)"; http="$(entrypoint 80)"
resolver="$(sed -nE 's/^--certificatesresolvers\.([^.]+)\..*/\1/Ip' <<<"$args" | head -1)"
[ -n "$https" ] && [ -n "$http" ] && [ -n "$resolver" ] || stop "Couldn't read the settings of the proxy “$proxy” (its ports 80 and 443, and where it gets certificates)."
networks="$(docker inspect -f '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' "$proxy" | grep -vxE 'bridge|host|none|' || true)"
network="$(grep -x coolify <<<"$networks" || head -1 <<<"$networks")"
[ -n "$network" ] || stop "The proxy “$proxy” isn't on a Docker network this app can join."

free_mb="$(df -Pm . | awk 'NR==2 {print $4}')"
[ "$free_mb" -ge 4000 ] || stop "Only ${free_mb} MB of disk is free. The build needs about 4 GB."

# --- Password: asked once, then kept in .env (readable only by you) ---
if [ -z "$(saved DMAICHAT_PASSWORD)" ]; then
  { : </dev/tty; } 2>/dev/null || stop "Run this in a terminal, so it can ask for a password."
  say "Choose a password for the app (8 characters or more). It stays invisible while you type."
  while :; do
    read -rsp "Password: " password </dev/tty; echo
    if [ "${#password}" -lt 8 ]; then echo "Too short. Use 8 characters or more."; continue; fi
    if [[ "$password" == *[\'\\]* ]]; then echo "Leave out ' and \\ please."; continue; fi
    read -rsp "Again: " again </dev/tty; echo
    [ "$password" = "$again" ] && break
    echo "Those don't match. Try again."
  done
  save DMAICHAT_PASSWORD "$password"
fi

save DMAICHAT_DOMAIN "$domain"
save PROXY_NETWORK "$network"
save PROXY_HTTPS "$https"
save PROXY_HTTP "$http"
save PROXY_RESOLVER "$resolver"
# So plain "docker compose logs", "ps" and "down" work in this folder too.
save COMPOSE_FILE docker-compose.traefik.yml

# The app runs as user 1000, not root.
mkdir -p .data
chown 1000:1000 .data

say "Building and starting the app (a few minutes the first time)…"
if ! docker compose up -d --build --wait --wait-timeout 180; then
  docker compose logs --tail 30 app || true
  stop "The app didn't start. The lines above say why. Your other sites are not affected."
fi

say "Waiting for the https certificate…"
for _ in $(seq 1 30); do
  # Through the proxy on this server, with the certificate checked.
  if curl -fsS -m 5 --noproxy '*' --resolve "$domain:443:127.0.0.1" "https://$domain/api/health" >/dev/null 2>&1; then
    say "Done. Open https://$domain and log in."
    exit 0
  fi
  sleep 3
done
stop "The app is running, but https://$domain has no valid certificate yet. Check that the domain points to this server, then run this again. To see why: docker logs --tail 50 $proxy"
