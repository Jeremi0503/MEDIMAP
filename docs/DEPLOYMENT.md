# Pilot deployment runbook

**Scope.** This is a single-host, Linux AMD64 Docker Compose pilot. Development uses `docker-compose.yml`. The pilot uses the standalone `compose.pilot.yml`, its own Compose project, credentials, networks, certificates and volume. Use a separate host or VM for each environment. Keep the pilot bound to loopback for rehearsal. Only the project owner can approve public access, paid services or use of real records.

## Prepare the host

1. Assign an operator, release identifier, intended HTTPS origin, approved tile provider, monitored support address, backup custodian and alert recipient. Confirm clock synchronization, disk capacity, encrypted storage, restricted Docker access and a firewall permitting only the approved ingress. Docker/host access is privileged.
2. Copy `.env.pilot.example` to the ignored `.env.pilot`. Set `RELEASE_TAG` to a unique release identifier. Set `PILOT_ORIGIN` to the exact external origin including a nonstandard port, without a path or trailing slash. `PILOT_BIND` defaults to 127.0.0.1 and `PILOT_PORT` to 8443. Use HTTPS directly at this edge. Adding another proxy changes the client trust and throttling model and requires review.
3. Set `PILOT_PRIVATE_DIR` to a private absolute directory outside the checkout, preferably on encrypted storage. Place independent, randomly generated database passwords of at least 32 characters in `owner-password` and `runtime-password`, each on one line. The runtime API receives only the runtime file. Compose file secrets are bind mounts. On Linux, use a host-private parent (0700) and read permissions inside the containers for the API service user and the database initialization user. A read-only dedicated secret source with file mode 0444 inside a host-private parent works. On Windows, restrict host ACLs to the operator and Docker Desktop. Exclude this directory from source control and cloud sync.
4. Under that directory, mount `tls/fullchain.pem` and `tls/privkey.pem` for the approved hostname. The unprivileged web container runs as UID/GID 101 and needs read/traverse access. Give only this identity and the operator access to the key. Arrange renewal, expiry alerts and a tested frontend restart after renewal. Use an isolated trusted test CA for rehearsal. The Compose file publishes only the TLS port.
5. Set `VITE_SUPPORT_EMAIL`, and if using custom tiles set both `VITE_TILE_URL` and trusted `VITE_TILE_ATTRIBUTION`. These are public build inputs. Confirm provider permission and attribution. Inventory freshness defaults to 24 hours, verification validity to 365 days, and discovery throttling to 120 requests per peer per minute. Approval history keeps its recorded deadlines.

## Controlled install or upgrade

Run from the repository root. Examples use PowerShell and Docker Desktop or PowerShell on the host. This function always selects the pilot configuration and stops a runbook command on failure.

```powershell
function Pilot {
    docker compose --env-file .env.pilot -f compose.pilot.yml @args
    if ($LASTEXITCODE -ne 0) { throw 'Pilot Compose command failed' }
}
Pilot config --quiet
Pilot build backend frontend
Pilot up -d --wait db
```

On an existing installation, stop frontend and API traffic, record the previous image IDs, environment revision and schema revision, then take and verify a recovery point. Keep the previous images and configuration. Never run two migrations concurrently. For a new volume, PostgreSQL initializes PostGIS and creates the restricted login from the mounted secret. A failed first initialization requires operator inspection before retry. Existing volumes preserve their roles and passwords.

```powershell
Pilot run --rm maintenance .venv/bin/alembic current
Pilot run --rm maintenance .venv/bin/alembic upgrade head
Pilot run --rm maintenance .venv/bin/alembic current --check-heads
Pilot exec -T db psql -X -v ON_ERROR_STOP=1 -U mm_owner -d medicinemap_pilot -f /opt/medicinemap/grants.sql
Pilot run --rm maintenance .venv/bin/python -m app.operations check-partition
Pilot up -d --wait backend frontend
Pilot ps
```

Expected revision is `0014_control`. Migrations run with owner privileges only during maintenance. Each schema change needs a reviewed grants update and readiness revision. The API can read/write required operational rows and append history. Workforce account creation, DDL and history deletion are outside its grants. Record tested image IDs/digests, base image digests, release tag, configuration revision and backup identifier with the release. Archive the tested images or promote the same immutable registry digests to the next environment. Rebuilding a moving base tag can produce a different image.

Check the externally trusted URL using `curl.exe --fail https://YOUR-HOST/api/v1/health` and `/api/v1/ready`. For a private test CA pass `--cacert PATH`. Readiness requires PostgreSQL 18, PostGIS major 3, pg_trgm, this schema head and the runtime role/grants. Liveness checks only the API. Inspect the external certificate chain and hostname, HSTS header, disabled `/openapi.json`, secure cookies, draft pages and authenticated sign-out. The development demo query should return 404. Obtain approval before changing ingress.

## Accounts and credential handling

From a trusted interactive host terminal, run the following after migration. The command prompts for email and a masked password twice. Use unique generated credentials and an approved private delivery channel. Keep a host operator access record. The bootstrap refuses duplicate accounts, a second administrator or a database containing demo records. The transaction records an audit event. Never use the development seeder in the pilot.

```powershell
Pilot run --rm maintenance .venv/bin/python -m app.operations bootstrap-admin
Pilot run --rm maintenance .venv/bin/python -m app.operations create-staff
```

A staff account starts with no branch access. Grant memberships only after verification. The operator command cannot promote an existing account. The application has no self-service recovery or administrator MFA. Establish host access restrictions, named operators and a reviewed recovery path before onboarding. Updating a mounted database password file alone does not rotate the database login. During maintenance, use the database owner's interactive psql `\password mm_app` or `\password mm_owner` command, synchronize the secret store, recreate affected containers and verify readiness. Keep release secrets outside application backups.

## Monitoring and retention

Production emits JSON lines to the API container stream with UTC time, event, HTTP status, generated request ID and elapsed milliseconds. The response header carries the ID. The edge writes status-only 5xx events. URI, query, IP, user, cookies, bodies, exception messages and SQL are omitted. Database statement and failed-statement logging are disabled for the pilot. Do not enable proxy access logs, session replay, APM request capture or automatic exception uploads without a privacy review.

Configure the host collector to read Docker service logs with the local driver, filtering `event=api_response` and `event=edge_error`. Example pilot thresholds pending owner sign-off: probe the trusted HTTPS readiness URL each minute and alert after three failures, or alert on five 5xx events in five minutes. Check volume space and certificate expiry daily. Send only service, time range, aggregate count and request IDs to the on-call destination. Validate delivery by stopping the API on an isolated rehearsal host and restoring it. No remote monitoring account or destination is created by this repository.

Run `python scripts/monitor-pilot.py --origin https://YOUR-HOST --threshold 5` every minute from the host scheduler. It checks the certificate and readiness and counts each service's 5xx events over five minutes. It exits 1 on a failed probe, missing log source or threshold breach. Route its exit status to the approved on-call monitor and configure consecutive-probe alerts there. The output contains only UTC time, probe state and aggregate counts.

| Data | Pilot configuration and action |
| --- | --- |
| API, database and edge container streams | Compose local rotation, 5 MB per file and three files per container. This bounds storage by size. Configure any host collector's time-based expiry and access separately. |
| Ended sessions | `SESSION_RETENTION_DAYS` defaults to 7 (1–90). Schedule the command below daily as an authorized operator. Active sessions remain usable until logout, revocation or expiry. |
| Stock and verification history, audit, correction and import receipts | History remains intact. Approve retention periods, access, legal holds and an archival/deletion procedure before real data collection. No automatic purge is configured. |
| Backups | Set encrypted off-host lifecycle, access roles and a tested deletion schedule consistent with legal holds and recovery objectives. Confirm expiry of old copies after rotation. |
| Customer searches and precise customer coordinates | No application persistence or search analytics. Include upstream infrastructure and external map providers in the privacy review. |

```powershell
Pilot run --rm maintenance .venv/bin/python -m app.operations prune-sessions
Pilot run --rm maintenance .venv/bin/python -m app.operations prune-sessions --apply
```

The first command counts eligible sessions. The second removes up to 5,000 per transaction. Re-run until the count reaches zero. Preserve the aggregate outcome in the operator record.

## Rollback and recovery

1. Stop new traffic and writes. Preserve current logs, audit information, failed database and image IDs. Record the last successful migration and whether any writes followed it.
2. If the schema and configuration remain compatible, change the tag to the retained previous images and use `Pilot up -d --no-build --wait backend frontend`. Verify readiness against the old image's expected revision and test sign-in and a read-only branch workflow.
3. For incompatible schema changes, restore the pre-release archive into an isolated replacement cluster. Use the matching previous release, roles and grants. Revoke restored sessions. Validate before cutover. A restore discards later changes unless reconciled. The owner must approve the reconciliation or recovery point. Avoid blind Alembic downgrades and preserve the original volume for investigation.
4. Record who authorized cutover, which release and recovery point are active, observations lost or reconciled, and who confirmed recovery. See the [backup and restore procedure](DATABASE_OPERATIONS.md) and [pilot checklist](PILOT_CHECKLIST.md).

## Customer upgrade

Back up and verify the database before maintenance. Apply revision `0014_control` through the owner migration service and reapply `database/pilot-grants.sql` before switching the backend image. Check readiness, demo rejection, customer session isolation and deletion using approved staging data. The schema is additive. Populated customer and stock records block their respective downgrades. Verify the [stock upgrade](PHARMACY_INVENTORY.md), especially expiry at Manila midnight and the restricted grants. Preserve post-release data and prefer a forward fix. Never erase accounts to make rollback pass. The previous image checks an exact revision, so use a compatible patched image or a reviewed restore and reconciliation plan.

Pilot route modes are disabled until configured. The optional notifications worker has a separate network for outbound relay calls. Schedule it only after privacy, relay verification and outbound restrictions are approved. See [customer settings, build variables and relay contract](CUSTOMER_UPGRADE.md).
