# Release checklist for the administrator and mobile update

The release has been exercised locally with synthetic data. No public rollout is authorized. Use the [full pilot runbook](DEPLOYMENT.md) for host setup, TLS, secret files, account provisioning and the PowerShell Pilot helper. The Windows demo launcher is a local development tool.

## Upgrade from stock operations

1. Rehearse with an isolated restore. Record image digests, database version, configuration, branch and inventory counts, record versions and latest confirmation times. Check that no demo or test accounts, catalog entries or branches are present in the pilot.
2. Provision PostgreSQL 18, PostGIS 3 and pg_trgm. Rebuild from both locks. The backend now requires Pillow. Build the frontend with `VITE_PILOT=true`. Review approved tile attribution, routing origins and the proxy content policy together.
3. Schedule a notice with Philippine dates, then enable maintenance. Stop external ingress, workers and app traffic before migrating. Take and validate an encrypted backup using the [database runbook](DATABASE_OPERATIONS.md). Application maintenance mode alone cannot isolate database writes.
4. With the migration owner, run `alembic upgrade head` once and `alembic current --check-heads`. Expect **0014_control** after 0013_stock. Reapply [the runtime grants](../database/pilot-grants.sql) and run the partition check before opening traffic. The owner-only Compose commands are in the [controlled installation](DEPLOYMENT.md#controlled-install-or-upgrade).
5. Verify /api/v1/health and /api/v1/ready through the same HTTPS origin. Check that the restricted role can read policy and branch codes, append history and cannot edit it. Compare the pre-upgrade inventory sample. Verify administrator sign-in, policy, report assignment, privacy of evidence, recall removal and expiry. Resume services and clear maintenance when checks pass.
6. Verify /app.webmanifest, /push.js, /offline.html and all three PNG icons are served as static files over HTTPS on the application origin. Check installability, cache contents, offline reload, update prompt and recovery on actual pilot devices. Keep HTML and worker files revalidating and bypass caching for all API paths. Serve old hashed assets for open tabs through the update transition.

## Required configuration

- The pilot uses `PILOT_ORIGIN`, `PILOT_PRIVATE_DIR`, isolated owner/runtime database password files and TLS certificate files per [.env.pilot.example](../.env.pilot.example). Compose sets production mode and CORS. Do not put credentials or signed URLs in Vite variables. Production rejects the demo partition.
- `INVENTORY_FRESHNESS_HOURS` defaults to 24 until an administrator saves a partition override. `VERIFICATION_VALID_DAYS` controls new reviews. Configure `VITE_SUPPORT_EMAIL` with the approved support identity.
- No commercial key is required for the built-in list or local demo. Configure permitted `VITE_TILE_URL` and `VITE_TILE_ATTRIBUTION`. Configure `VITE_ROUTING_URL`, `VITE_WALKING_URL` and `VITE_CYCLING_URL` only for approved routing datasets. Allow only trusted origins through CSP. Keep a working list when providers are unavailable.
- Outbound alerts are optional. Supply `ALERT_RELAY_URL`, runtime-only `ALERT_RELAY_TOKEN` and the relay's public VAPID `PUSH_PUBLIC_KEY` for web push. Private signing material stays on the relay. Approve recipient verification, unsubscribe behavior, endpoint validation, egress and idempotency first. See the [relay contract](CUSTOMER_UPGRADE.md#notifications-and-data-handling). Schedule `python -m app.alerts` or `Pilot --profile notifications run --rm alerts` externally, for example once per minute. It processes up to 20 eligible watches per invocation. Check last-run age and failures under System Health. An absent run is unknown. Paused jobs do not send.

## Data protection and rollback

Redacted internal evidence and review notes live in PostgreSQL, including backups. Approve a documented lawful collection process, retention and deletion schedule before enabling real submissions. Review encryption, database and backup access, staff training, privacy terms, provider contracts and incident response. Do not place documents in public object storage or support tickets.

On failure close ingress, pause notifications and preserve audit and stock writes. The downgrade guard protects populated control records. Prefer a compatible forward repair. If restore is necessary, use a separate validated backup, compatible images, restricted grants and reconciliation of all later observations and deliveries. Recheck readiness and public restrictions before switching traffic. Never discard records to bypass the guard. See [known limits](KNOWN_ISSUES.md).
