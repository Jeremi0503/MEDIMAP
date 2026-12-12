# Database backup and restore

Use PostgreSQL 18 tools with the pilot's PostGIS 3.7 image. The supplied database volume uses the PostgreSQL 18 mount point `/var/lib/postgresql`. The examples use the `Pilot` PowerShell function from the [deployment runbook](DEPLOYMENT.md). Run with restricted host access. Assign an owner and record approved recovery point and recovery time objectives before the pilot. [PostGIS image reference](https://github.com/postgis/docker-postgis)

## Take a recovery point

Take a consistent custom-format archive before every migration and on the approved schedule. An initial pilot proposal is nightly plus before releases. The longest acceptable data loss determines whether that is sufficient or continuous WAL archiving is required. A logical dump covers one database. Keep separately protected role setup, secret recovery material, release images and configuration. [PostgreSQL backup reference](https://www.postgresql.org/docs/18/app-pgdump.html)

```powershell
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
$archive = "medicinemap-$stamp.dump"
# Point this at an existing restricted, encrypted backup directory outside this checkout.
$backupRoot = Read-Host 'Approved backup directory'
$destination = Join-Path (Resolve-Path -LiteralPath $backupRoot) $archive
Pilot exec -T -u postgres db pg_dump -Fc -U mm_owner -d medicinemap_pilot -f "/tmp/$archive"
Pilot exec -T -u postgres db pg_restore --list "/tmp/$archive" | Out-Null
Pilot cp "db:/tmp/$archive" "$destination"
Get-FileHash -Algorithm SHA256 -LiteralPath $destination
Pilot exec -T -u postgres db rm "/tmp/$archive"
```

Record the checksum, UTC time, revision, host, image IDs and archive size in the protected recovery record. Replicate to encrypted off-host storage with separate credentials. Restrict access to dumps as tightly as the live database. Verify the checksum after transfer. Use binary file copy on Windows. A readable archive catalog alone does not verify recoverability.

## Restore rehearsal

Use a disposable, isolated target cluster with compatible PostgreSQL and PostGIS binaries and an independently provisioned `mm_owner` and `mm_app`. Keep external ingress and outbound notifications disabled. Only restore trusted archives with verified checksums. On the target, define `Pilot` against that target's independent project and environment. The fresh database name below must be unused. Stop on an existing name.

```powershell
Pilot up -d --wait db
Pilot cp "$destination" "db:/tmp/restore.dump"
Pilot exec -T db createdb -U mm_owner -T template0 mm_restore_check
Pilot exec -T db pg_restore --exit-on-error --single-transaction --no-owner --no-acl -U mm_owner -d mm_restore_check /tmp/restore.dump
Pilot exec -T db psql -X -v ON_ERROR_STOP=1 -U mm_owner -d mm_restore_check -f /opt/medicinemap/grants.sql
Pilot exec -T db psql -X -v ON_ERROR_STOP=1 -U mm_owner -d mm_restore_check -c "SELECT version_num, postgis_lib_version() FROM alembic_version"
Pilot exec -T db psql -X -v ON_ERROR_STOP=1 -U mm_owner -d mm_restore_check -c "UPDATE auth_sessions SET revoked_at=now() WHERE revoked_at IS NULL"
Pilot exec -T db rm /tmp/restore.dump
```

Compare counts for catalog, branches, stock, immutable history and audit with the source snapshot. Verify spatial queries, public listing restrictions and the runtime role's privileges. For a full rehearsal start the matching API image with `POSTGRES_DB=mm_restore_check` in an isolated copy of the pilot manifest, check readiness and sign in with a rehearsal account. Logs should contain only safe operational fields. Record the restore time, validation outcome and follow-up actions. For disaster recovery, perform the same steps into an empty replacement database, then use the [controlled cutover](DEPLOYMENT.md#rollback-and-recovery). Preserve any later observations for reconciliation. Never restore over a running pilot to test a backup.
