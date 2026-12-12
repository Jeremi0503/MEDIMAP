#!/bin/sh
(
set -eu
runtime_password="$(cat /run/secrets/runtime_password)"
test "${#runtime_password}" -ge 32
owner_password="$(cat /run/secrets/owner_password)"
test "${#owner_password}" -ge 32 && test "$runtime_password" != "$owner_password" || {
    echo "Pilot installation requires distinct owner and runtime secrets of at least 32 characters." >&2
    exit 1
}
export runtime_password
psql -X --no-password --set=ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv role_secret runtime_password
CREATE ROLE mm_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD :'role_secret';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SQL
)
