#!/usr/bin/env bash
# CI only. Requires a fresh runner, Docker Compose, curl and openssl.
set -euo pipefail
: "${RUNNER_TEMP:?Run on a disposable CI runner}"
private=$(mktemp -d "$RUNNER_TEMP/mm-pilot.XXXXXX")
export PILOT_PRIVATE_DIR="$private" PILOT_ORIGIN=https://localhost:18443 PILOT_PORT=18443 PILOT_BIND=127.0.0.1 RELEASE_TAG=ci
umask 077
mkdir "$private/tls"
openssl rand -hex 32 > "$private/runtime-password"
openssl rand -hex 32 > "$private/owner-password"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=MedicineMap CI' \
  -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign \
  -out "$private/ca.pem" -keyout "$private/ca.key" 2>/dev/null
openssl req -new -newkey rsa:2048 -nodes -subj /CN=localhost \
  -keyout "$private/tls/privkey.pem" -out "$private/server.csr" 2>/dev/null
openssl x509 -req -in "$private/server.csr" -CA "$private/ca.pem" -CAkey "$private/ca.key" \
  -CAcreateserial -days 1 -out "$private/tls/fullchain.pem" -extfile <(printf '%s\n' \
    'subjectAltName=DNS:localhost' 'basicConstraints=critical,CA:FALSE' \
    'keyUsage=critical,digitalSignature,keyEncipherment' 'extendedKeyUsage=serverAuth' \
    'authorityKeyIdentifier=keyid,issuer' 'subjectKeyIdentifier=hash')
# Compose file secrets are bind mounts. Scope traversal to this temporary directory.
chmod 444 "$private/runtime-password" "$private/owner-password"
sudo chown -R 101:101 "$private/tls"
sudo chmod 755 "$private/tls"
sudo chmod 444 "$private/tls/fullchain.pem"
cp .env.pilot.example .env.pilot
export COMPOSE_PROJECT_NAME=medicinemap-ci-pilot
dc() { docker compose --env-file .env.pilot.example -p medicinemap-ci-pilot -f compose.pilot.yml "$@"; }
trap 'dc down --volumes' EXIT
dc config --quiet
dc build backend frontend
dc up -d --wait db
dc run --rm maintenance .venv/bin/alembic upgrade head
dc exec -T db psql -X -v ON_ERROR_STOP=1 -U mm_owner -d medicinemap_pilot -f /opt/medicinemap/grants.sql
dc run --rm maintenance .venv/bin/python -m app.operations check-partition
dc up -d --wait --wait-timeout 120 frontend
probe() { curl --silent --show-error --cacert "$private/ca.pem" "$@"; }
probe --fail "$PILOT_ORIGIN/api/v1/ready" | grep -q '"ready"'
SSL_CERT_FILE="$private/ca.pem" python3 scripts/monitor-pilot.py --origin "$PILOT_ORIGIN"
probe --fail "$PILOT_ORIGIN/privacy" | grep -qi '<!doctype html>'
test "$(probe -o /dev/null -w '%{http_code}' "$PILOT_ORIGIN/openapi.json")" = 404
test "$(probe -o /dev/null -w '%{http_code}' "$PILOT_ORIGIN/api/v1/medicines?q=demo&demo=true")" = 404
dc exec -T db pg_dump -Fc -U mm_owner -d medicinemap_pilot -f /tmp/pilot-check.dump
dc exec -T db createdb -T template0 -U mm_owner mm_restore_check
dc exec -T db pg_restore --exit-on-error --single-transaction --no-owner --no-acl -U mm_owner -d mm_restore_check /tmp/pilot-check.dump
dc exec -T db psql -X -v ON_ERROR_STOP=1 -U mm_owner -d mm_restore_check -f /opt/medicinemap/grants.sql
dc exec -T db psql -X -At -U mm_owner -d mm_restore_check -c 'SELECT version_num FROM alembic_version' | grep -qx 0011_platform_suspension
