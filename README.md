# MedicineMap â€“ Pharmacy Availability and Medicine Locator Platform

**Find the medicine. Find the pharmacy. Save the trip.**

MedicineMap helps customers search for approved medicine products and locate verified participating pharmacies that have recently reported availability. Customers can check when a branch reported its stock status and contact the branch before traveling.

## Run the local demo in one command

Open PowerShell in the MedicineMap folder and run this command.

```powershell
& '.\Start MedicineMap.cmd'
```

The launcher starts PostgreSQL, the API and the website, then opens the demo in your browser. Keep the terminal open while you use the app. Press **Enter** in the terminal to stop it. A second launch opens the existing demo.

The launcher uses the saved demo database and accounts on this machine. On a fresh Windows setup, it needs Python 3.13, Node.js 24 and PostgreSQL 18 with PostGIS. It installs missing project dependencies, creates a separate local demo database, runs the migrations and loads fictional data. The local demo needs no Docker or `.env` setup. Use the manual setup below if you want to connect to a different database.

## Administrator, mobile and synchronization release

Stop the old launcher before starting this version. Sign in from [Portal sign in](http://127.0.0.1:5173/auth/sign-in) with `admin@demo.invalid`, `manager@demo.invalid` or `staff@demo.invalid`. For the Windows launcher, read the generated password privately with `Get-Content -Raw .\.venv\mm15\admin`. Substitute the role name for the other two accounts. Keep these files private. Remote or manually seeded installations use their own credentials.

The new database head is `0014_control`. The launcher upgrades its local demo automatically. Back up managed installations, run owner migrations and reapply restricted grants before starting the new API. No external key is required for the local demo. Alerts outside the app and pilot road routing have separate configuration.

- [Feature status](docs/FEATURE_STATUS.md), [test evidence](docs/FINAL_TEST_REPORT.md) and [known limitations](docs/KNOWN_ISSUES.md)
- [Customer and installation guide](docs/USER_GUIDE.md), [pharmacy guide](docs/PHARMACY_GUIDE.md) and [administrator guide](docs/ADMIN_GUIDE.md)
- [Deployment checklist](docs/DEPLOYMENT_GUIDE.md) and [pilot runbook](docs/DEPLOYMENT.md)

## Pharmacy stock operations

If the demo was already open when you updated the project, press Enter in its launcher window before starting it again. Sign in through [portal sign in](http://127.0.0.1:5173/auth/sign-in). Choose your branch and open Inventory. The [inventory guide](docs/PHARMACY_INVENTORY.md) covers units, barcodes, deliveries, expiry, counts, permissions, reporting, limits and manual checks.

## Customer discovery and navigation

Upgrade the configured database to `0014_control` before starting this version. See the [customer guide and configuration](docs/CUSTOMER_UPGRADE.md) for Windows instructions, account privacy, travel profiles, notification delivery and limits. Use the updated dependency locks for Excel and camera scanning.

For an existing local development seed, open [the fictional demo](http://127.0.0.1:5173/?demo=true), search for **Demo Fictional Product 02** and choose Manila. For two branches try **02** and **07** in the multiple medicine finder. The default catalog intentionally excludes demo data. Selecting a city works without GPS. Use simulated coordinates for demo navigation.

## MVP interfaces

| Interface | Purpose |
| --- | --- |
| Customer website | Search for medicine products and view participating branches on a list and map. |
| Pharmacy portal | Let authorized staff report availability for assigned branches and let managers manage staff access within their organization. |
| Administrator dashboard | Review catalog products and pharmacy branches, control public visibility, and review audit history. |

Reported stock availability can change. Reports past their freshness window appear as **Unconfirmed**. MedicineMap supports discovery and inventory visibility. The MVP excludes diagnosis, dosage recommendations, substitutions, prescriptions, payments, reservations, and delivery.

## Limited pilot

The pilot release uses a separate HTTPS-only Compose stack. The application reports pharmacy observations. It does not dispense medicines, recommend treatments or guarantee stock. Real pharmacy records, public access and paid services require explicit owner approval. Draft privacy and terms pages are available at `/privacy` and `/terms` for professional review.

| Reader | Start here |
| --- | --- |
| Release and support operators | [Pilot installation, migrations, bootstrap and monitoring](docs/DEPLOYMENT.md), [backup and restore](docs/DATABASE_OPERATIONS.md), [troubleshooting](docs/TROUBLESHOOTING.md) |
| Pharmacy staff and managers | [Pharmacy guide](docs/PHARMACY_GUIDE.md) |
| Platform administrators | [Administrator guide](docs/ADMIN_GUIDE.md), [onboarding and verification](docs/PHARMACY_ONBOARDING.md) |
| Pilot owner | [Launch checklist](docs/PILOT_CHECKLIST.md), [verification results and remaining blockers](docs/PROGRESS.md) |

For Windows development use the commands below. Use a distinct database, credentials and certificate set for a pilot rehearsal. The deployment runbook describes the independent production configuration.

## Start with Docker on Windows

Run these commands from the repository root in PowerShell with Docker Desktop running Linux containers. Create the ignored local environment file once and keep the same password while using the same database volume.

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    $localPassword = [Guid]::NewGuid().ToString('N')
    (Get-Content -LiteralPath .env.example) -replace '^POSTGRES_PASSWORD=$', "POSTGRES_PASSWORD=$localPassword" |
        Set-Content -LiteralPath .env -Encoding ascii
}
docker compose config --quiet
docker compose up --build --wait
docker compose exec backend .venv/bin/alembic upgrade head
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\check-foundation.ps1
```

| Address | Use |
| --- | --- |
| [http://127.0.0.1:5173](http://127.0.0.1:5173) | Public medicine finder. The Help page includes the API connection check. |
| [http://127.0.0.1:8000/api/v1/health](http://127.0.0.1:8000/api/v1/health) | API liveness. Returns HTTP 200 with `{"status":"ok"}`. |
| [http://127.0.0.1:8000/api/v1/ready](http://127.0.0.1:8000/api/v1/ready) | PostgreSQL and PostGIS readiness. Returns HTTP 200 when ready and 503 when unavailable. |
| [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) | Local Swagger UI. |

The database is published on loopback port 55432 by default. The named volume persists when you run `docker compose down`. The development PostGIS image uses Linux AMD64. Compose serves a frontend build and proxies `/api` internally. For hot reload, use the native frontend and backend commands below with just the database container running.

## Native development on Windows

Install Node.js 24 and Python 3.13. Use the root `.env` created above. For an existing local PostGIS installation, set `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, and `POSTGRES_PASSWORD` in `.env` to match it.

```powershell
# Optional if your database already runs locally.
docker compose up --wait db
```

In one PowerShell terminal from the repository root, install the pinned Python tool in the interpreter's user environment (or in your activated tool environment), migrate, and run the API.

```powershell
py -3.13 -m pip install --user uv==0.10.6
Set-Location backend
py -3.13 -m uv sync --locked
py -3.13 -m uv run --locked alembic upgrade head
py -3.13 -m uv run --locked uvicorn app.main:app --reload --no-access-log
```

In a second terminal from the root, run Vite.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

Open the Help page and check that the API connection becomes **Connected**. Use the smoke script to verify the API, PostGIS, and frontend proxy together. If you change the native API port, set `API_PROXY_TARGET` in `.env` and pass the port to Uvicorn. If you use custom URLs with the smoke script, pass `-ApiBaseUrl` and `-WebBaseUrl`. The standard same-origin proxy works without a browser CORS override.

## Quality checks

With Vite running, visit `/design-system` to inspect shared controls and exercise the example filter, pagination, and confirmation dialog. Use `/pharmacy`, `/admin`, and `/auth/sign-in` to review the workspace and sign-in layouts. Planned product workflows are labeled on their pages.

From `frontend/` run `npm.cmd run format:check`, `npm.cmd run lint`, `npm.cmd test`, and `npm.cmd run build`. The build also runs the strict TypeScript check. With the application running, install Chromium with `npx.cmd --no-install playwright install chromium` and run `npm.cmd run test:e2e`.

From `backend/` run `py -3.13 -m uv run --locked ruff check app migrations ../tests/backend`, `py -3.13 -m uv run --locked ruff format --check app migrations ../tests/backend`, `py -3.13 -m uv run --locked mypy`, and `py -3.13 -m uv run --locked pytest`. For the PostGIS integration test, create an empty database named `medicinemap_test`, set `APP_ENV=test`, `POSTGRES_DB=medicinemap_test`, and `RUN_POSTGIS_TESTS=1` in that terminal, then run Alembic and pytest. CI creates and uses the separate database for this check.

## Planning documents

For pharmacy registration, reviewer procedures, listing eligibility, and an example API request, see the [pharmacy onboarding runbook](docs/PHARMACY_ONBOARDING.md).

The foundation phase uses the supplied project brief and the planning baseline. `MedicineMap_Project_Proposal.pdf` was unavailable in the workspace.

| Document | What it covers |
| --- | --- |
| [Contributor instructions](AGENTS.md) | Phase workflow and implementation constraints |
| [Project requirements](docs/PROJECT_REQUIREMENTS.md) | Scope, permissions, and acceptance criteria |
| [Architecture](docs/ARCHITECTURE.md) | Stack, module boundaries, security, and operations |
| [Roadmap](docs/ROADMAP.md) | Phases, dependencies, and completion gates |
| [Database design](docs/DATABASE_DESIGN.md) | Entities, constraints, freshness, and indexes |
| [API specification](docs/API_SPECIFICATION.md) | Routes, permissions, request and response contracts |
| [Design system](docs/DESIGN_SYSTEM.md) | Interface patterns, responsive layouts, and accessibility |
| [Progress](docs/PROGRESS.md) | Completed work, verification, and remaining issues |
| [Decisions](docs/DECISIONS.md) | Confirmed constraints, provisional defaults, and open decisions |

### Try the public discovery API

After applying migrations, open the local Swagger UI and expand **Public discovery**. Search for a product with `GET /api/v1/medicines?q=Demo&demo=true` in a development database containing the fictional seed. Copy a returned product ID into `GET /api/v1/availability`, use latitude 14.6 and longitude 121, and enable demo mode. Omit the coordinates to check product availability without sharing a location.

### Customer website

Apply Alembic head before using branch corrections. Search by generic or brand name, select an exact strength and dosage form, then choose **Find pharmacies**. Location is optional. The manual selector uses city centers; browser location is requested only by **Use my location**. Coordinates remain in memory on the website. The map and directions services receive branch-area requests when used.

For a local walkthrough, run the documented development seed and visit `/?demo=true`. Search for **Demo Fictional Product 01**. Open a branch card to check its report time and send a correction. Run Playwright against this seeded development server using `npm run test:e2e` from frontend. Set PLAYWRIGHT_BASE_URL if the frontend uses another port.

Leaflet defaults to OpenStreetMap standard raster tiles with visible attribution for interactive viewing. For another permitted provider, set VITE_TILE_URL and VITE_TILE_ATTRIBUTION in the root environment before building. Only put publishable values in VITE variables. Set VITE_SUPPORT_EMAIL to a monitored address to publish an additional contact channel. Anonymous correction submission works without an email address. Review the [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/).

To populate a local development Compose database with the fictional catalog and branches, run the following once from PowerShell. Passwords are generated for the seed process; customer browsing requires no account.

```powershell
foreach ($role in 'ADMIN','MANAGER','STAFF') {
  [Environment]::SetEnvironmentVariable("MEDICINEMAP_DEMO_${role}_PASSWORD", [guid]::NewGuid().ToString('N'), 'Process')
}
docker compose exec -T -e MEDICINEMAP_DEMO_ADMIN_PASSWORD -e MEDICINEMAP_DEMO_MANAGER_PASSWORD -e MEDICINEMAP_DEMO_STAFF_PASSWORD backend .venv/bin/python -m app.seed
```

### Pharmacy workspace

Start Compose, apply the existing migrations, then open `/auth/sign-in`. On a seeded development database use `staff@demo.invalid` or `manager@demo.invalid` with the corresponding password supplied when that database was first seeded. Re-running the seed preserves existing passwords. Configure the frontend origin in CORS_ORIGINS when using a non-default port; use HTTPS in production for secure session cookies.

Select a branch, open Inventory, and update a product. For example, a tracked quantity of 2 with a threshold of 3 yields Low stock. Inventory history shows the change and signed-in staff member. Switch branches to see the other branch’s separate inventory. Managers can edit contact details and hours, assign existing staff accounts, and suspend branch access with an audit reason. Account-wide suspension is limited to staff whose only branch assignment belongs to that manager’s selected branch. Settings includes sign-out. For the browser suite, export MEDICINEMAP_DEMO_STAFF_PASSWORD matching the local seed and test against a disposable development database.

### Administrator dashboard

Upgrade through 0014_control before opening the dashboard. On Compose run `docker compose exec backend .venv/bin/alembic upgrade head`. Sign in at `/auth/sign-in` using a provisioned administrator account. In a seeded development database, use `admin@demo.invalid` with the admin password supplied during the original seed. The browser suite now requires MEDICINEMAP_DEMO_ADMIN_PASSWORD, MEDICINEMAP_DEMO_MANAGER_PASSWORD and MEDICINEMAP_DEMO_STAFF_PASSWORD for its disposable database.

Open Verification Center for pending applications or use Branch Management to review a verified demo branch. Move the branch under review, check the public directory, and approve it again with a reason and optional future revalidation date. The parent organization must have current approval. For an inventory accuracy report, request reconfirmation and check the assigned pharmacy's Reports page. Staff must explicitly confirm or update inventory. Platform Settings controls policy for the current dataset.

### CSV inventory imports and operational reporting

Apply migration `0009_productivity` using `docker compose exec backend .venv/bin/alembic upgrade head`. Sign in as branch staff or a manager, select the intended branch, then open **Inventory ? Import branch inventory**. Download the template and use **Find an approved product ID** to copy the exact product UUID for each strength and form. Keep the header unchanged.

| Field | What to enter |
| --- | --- |
| product_id | Internal approved catalog UUID, once per file. |
| tracking_enabled | Lowercase true or false. |
| status | For manual observations enter IN_STOCK, LOW_STOCK, OUT_OF_STOCK or UNCONFIRMED. Leave blank for tracked stock. |
| quantity | Nonnegative whole number for tracked stock. Leave blank for manual observations. |
| low_stock_threshold | Optional nonnegative whole number. Blank preserves the existing threshold, or uses zero for a new record. |

Upload UTF-8 CSV, at most 256 KiB and 500 data rows. Preview shows the product, create/update action, effective threshold, quantity and proposed reported status. Fix row errors and preview again. Check the branch and confirm only observations you have actually verified. Confirmation records a new observation time for known stock; UNCONFIRMED clears the confirmation time. Previews expire after 15 minutes. If a catalog or stock record changes in the meantime, generate a fresh preview. Import history separates unapplied previews from applied batches.

Customers can flag a reported medicine as unavailable, incorrect hours, phone or location, or another accuracy issue from a branch page. No login, medical details, contact information or free text are required. The branch Reports and administrator Accuracy reports pages receive the submission. Staff review and update source records separately.

Both Overview pages now show freshness, effective stock distribution, changes over the last seven days, active branches and unresolved customer reports. Freshness is unavailable for an empty inventory. Customer search interest is unavailable because searches are not tracked.

### Phase 13 upgrade and verification

Rebuild with the updated dependency locks and run `docker compose exec backend .venv/bin/alembic upgrade head` before serving requests. The Phase 13 revision was `0011_platform_suspension`. The current head is `0014_control`. Operators upgrading an existing deployment should review previously reactivated staff accounts in the audit log. See the [test results and manual walkthrough](docs/TEST_REPORT.md) and [security findings and deployment checks](docs/SECURITY_REVIEW.md).
