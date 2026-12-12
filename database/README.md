# Database

Docker Compose uses PostgreSQL 18 with PostGIS 3.7. It stores local data in the `postgres_data` named volume. The [initial Alembic revision](../backend/migrations/versions/0001_enable_postgis.py) enables PostGIS in the application database and can also run on a server with PostGIS already enabled. Downgrading leaves the extension installed because the database image can own it.

Keep application schema revisions under [backend/migrations](../backend/migrations). Use a separate `medicinemap_test` database for integration tests. The application connects in UTC. See the [root README](../README.md) for migration and local startup commands.

## Seed the development database

From `backend/` in PowerShell, point the root environment file at your local development database. Supply separate passwords of at least 16 characters at the masked prompts. Seed credentials are process environment variables. The loader stores salted scrypt hashes. Startup and migrations never invoke the loader.

```powershell
$env:APP_ENV = 'development'
py -3.13 -m uv run --locked alembic upgrade head
try {
    foreach ($role in 'STAFF','MANAGER','ADMIN') {
        $secret = Read-Host "Demo $role password" -AsSecureString
        [Environment]::SetEnvironmentVariable("MEDICINEMAP_DEMO_${role}_PASSWORD",
            [Net.NetworkCredential]::new('', $secret).Password, 'Process')
    }
    py -3.13 -m uv run --locked python -m app.seed
} finally {
    foreach ($role in 'STAFF','MANAGER','ADMIN') {
        [Environment]::SetEnvironmentVariable("MEDICINEMAP_DEMO_${role}_PASSWORD", $null, 'Process')
    }
}
```

The transaction creates five fictional branches, 25 products, and the accounts `staff@demo.invalid`, `manager@demo.invalid`, and `admin@demo.invalid`. A repeat invocation recognizes the seeded organization and preserves later edits. Inspect the demo immediately after seeding with `SELECT availability, count(*) FROM public_inventory WHERE is_demo GROUP BY availability`. Expect ten available, five out of stock, and ten unconfirmed. More observations expire over time.

For the integration suite use the test environment from the root README. The test role needs permission to create a temporary database, install PostGIS, and remove its temporary database. Run `py -3.13 -m uv run --locked pytest` from `backend/`. See the [ERD and schema design](../docs/DATABASE_DESIGN.md).

## Pilot operations

Use the [controlled installation](../docs/DEPLOYMENT.md) and [backup and restore procedure](../docs/DATABASE_OPERATIONS.md) with the separate pilot project. The runtime API uses mm_app. Only the maintenance container receives the schema owner credential. The pilot never runs the development fixture loader.
