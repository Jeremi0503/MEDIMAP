# Project progress

## Phase 0 â€“ Planning

Completed on 2026-12-04. The workspace was empty, with no Git metadata, existing application, repository instructions, or `MedicineMap_Project_Proposal.pdf` found. Planning used the supplied project brief.

Created root-level contributor instructions and a README. Added requirements, architecture, roadmap, database design, API specification, design system, progress, and decisions under `docs/`. Defined the three interfaces and their permissions, public visibility gates, automatic freshness, and the acceptance gates for later phases.

## Verification

Verified the 10-file scope, 22 local links and anchors, and consistent column counts for 19 Markdown tables. Cross-checked the requirements, design, and API for matching public visibility, stock privacy, role scope, and freshness rules.

Application tests, linting, type checks, and builds are inapplicable to this phase. The workspace contains planning documents and has no application code or quality-check configuration.

For a manual review, start with the [README](../README.md), open each linked document, then trace [requirements FR-03 and FR-06](PROJECT_REQUIREMENTS.md#functional-requirements-and-acceptance) through the [database freshness rule](DATABASE_DESIGN.md#report-writes-and-freshness) and the [public API behavior](API_SPECIFICATION.md#public-discovery). Check that a fresh approved product report at an active verified branch is visible, the same report becomes Unconfirmed at expiry, and suspension removes it from discovery.

## Remaining issues

Compare the proposal if it becomes available. Confirm the provisional defaults and open decisions by the phases listed in [DECISIONS.md](DECISIONS.md).

## Phase 1 â€“ Project initialization

The monorepo foundation was implemented on 2026-12-04. It uses Node.js 24, Python 3.13, and PostgreSQL 18 with PostGIS 3.7. The Vite development server and the local Compose preview both proxy API requests through the frontend origin.

- `frontend/` contains the React shell, Tailwind and shadcn/ui setup, strict TypeScript, linting and formatting, Vitest and Playwright checks, and the npm lockfile.
- `backend/` contains FastAPI settings, development CORS and documentation, liveness and readiness endpoints, SQLAlchemy setup, the initial Alembic revision, and the uv lockfile.
- `docker-compose.yml`, the Dockerfiles, `.env.example`, and `.github/workflows/ci.yml` configure the development stack, persistent PostGIS storage, health checks, and CI.
- `tests/backend/` covers the API and PostGIS, and `scripts/check-foundation.ps1` checks the running frontend, API, and database together. The [README](../README.md) documents both Windows startup paths.

### Verification

| Check | Result |
| --- | --- |
| Clean dependency install and lockfiles | `npm ci` passed without changing the npm lockfile, and `uv lock --check` passed. |
| Prettier, ESLint, strict TypeScript, and Vite production build | Passed |
| Ruff lint and format and mypy | Passed |
| Vitest | 3 passed |
| Pytest | 5 passed, including the PostGIS integration test |
| Playwright Chromium | 2 passed, including mobile API connectivity and retry after an API error |
| Native PostgreSQL and PostGIS | Initialized an isolated PostgreSQL 18.3 cluster, applied and confirmed the Alembic revision, and ran a PostGIS spatial query. Readiness returned 503 before the migration and 200 after it. |
| Native PowerShell smoke test | Passed against Vite development and production preview with a running FastAPI API and PostGIS |
| Docker Compose | Configuration validated with Compose v5.8.1. The stack build and startup could not run because the local Docker engine named pipe was unavailable. GitHub Actions execution remains unverified. |

### Manual verification

Start the stack using the [README](../README.md#start-with-docker-on-windows). Open the frontend and select **Check connection**. Confirm that the API connects and that `/api/v1/health` returns `ok` and `/api/v1/ready` returns `ready`. Run the documented PowerShell smoke script to verify the shell and both endpoints.

The remaining Phase 1 verification is `docker compose up --build --wait` on a machine with a running Docker engine. Phase 2 awaits user instruction and the authentication decisions in [DECISIONS.md](DECISIONS.md).

## Phase 2 â€“ Database schema and migrations

Implemented the thirteen core entities, SQLAlchemy request session dependency, revision `0002_core_schema`, public availability view, transactional inventory history and audit triggers, and an explicit development seed. Updated the schema design, ERD, roadmap, and database runbook.

Verified against a native PostgreSQL 18.3 cluster with PostGIS 3.7. All six backend tests passed, including a fresh upgrade, downgrade to the extension revision, re-upgrade, fixture replay, relationship and uniqueness constraints, privacy, stale reports, and append-only history. Ruff and strict mypy checks passed. Docker and hosted CI execution remain unverified.

For manual verification, follow the [seed runbook](../database/README.md#seed-the-development-database) and query the public view. Authentication policy, account recovery, and runtime access enforcement remain open for the access implementation.

## Phase 04 â€“ UI foundation and design system

Implemented the requested frontend phase on 2026-12-04. The public, pharmacy, administration, and sign-in layouts share a wordmark, locally served Inter, Lucide icons, and semantic colors. Added shared navigation, form and table controls, status indicators, dialogs, notification and feedback states, and pagination. The component preview uses local example data. The public homepage retains the live API connection check.

Updated the frontend shell, components, styles, font dependency and lockfile, browser tests, README, and [design system](DESIGN_SYSTEM.md). ESLint, Prettier, strict TypeScript, and the production build passed. All three Vitest tests and five Chromium Playwright tests passed. Browser checks covered keyboard menu dismissal, focus restoration and route focus, confirmed reset, filtering, pagination, API recovery, and layout overflow at 320, 768, and 1280 CSS pixels. White text on the primary button measured 4.89:1. The four status text/background pairs measured at least 7.42:1.

For manual review, start the frontend using the root README, open `/design-system`, and navigate the four layouts using the keyboard at desktop and mobile widths. Screen-reader and cross-browser accessibility audits remain outstanding. The workspace and sign-in routes contain labeled placeholders.

## Phase 05 â€“ Medicine catalog management

Added catalog revision `0003_catalog_review`, SQLAlchemy metadata, protected product and alias administration, public product reads, and a separate spelling suggestion endpoint. Review and archive actions record the actor and reason in the same transaction as the product update. New and edited records require explicit administrator review and listing. The migration converts earlier unattributed approvals to unlisted drafts. The development seed now creates explicitly fictional ingredient and classification metadata with demo reviewer attribution.

The catalog uses the existing session table and enforces role, session expiry, revocation, trusted origin, and CSRF checks on the backend. Tests provision short-lived sessions directly. Interactive sign-in and selection of an authoritative production catalog source remain pending. The phase added API functionality and used fictional fixtures exclusively.

For manual verification, follow the catalog walkthrough in the [API specification](API_SPECIFICATION.md#administrator-dashboard). The isolated PostgreSQL integration suite exercises duplicate handling, separate strengths and forms, review conflicts, alias lookup, spelling suggestions, deterministic pagination, archiving, and demo visibility.

Verification passed on native PostgreSQL 18 with PostGIS and pg_trgm. All eight backend tests passed, including migration round trips. Alembic reported no schema drift. Ruff lint and formatting checks and strict mypy passed across 27 Python files. Docker and hosted CI were not exercised in this phase.

## Phase 06 â€“ Pharmacy onboarding and verification

Added anonymous pending registration, private organization and branch management, branch-scoped memberships, operating hours, administrator review, activation, decision history, and audited changes. Revision `0004_pharmacy_review` introduces a shared eligibility view for the public branch directory and public inventory. Configured time-limited internal review defaults to 365 days. The MVP uses manual review of references. Representative contact details, license references, and review reasons stay private.

Updated SQLAlchemy models, migration, seed, settings and Compose environment, session dependencies, API routes, and database and API documentation. See the [manual verification runbook](PHARMACY_ONBOARDING.md) for a fictional registration and the integration test command.

All 10 backend tests passed on PostgreSQL 18 with PostGIS, including migration round trips, stale and invalid review transitions, rejection, suspension, expiry at both levels, directory field privacy, cross-branch denial, manager privilege limits, and immediate membership revocation. Alembic found no schema drift. Ruff lint, formatting, and strict mypy passed across 33 Python files. Docker and hosted CI execution remain unverified. Pilot review ownership and evidence-source selection remain open.

## Phase 07 — Branch inventory service

Implemented manual and quantity-tracked reports, explicit single and selected bulk reconfirmation, threshold edits, version conflicts, private history and filtered pagination. The public availability endpoint derives freshness from the configured window on each read and projects public IDs and status only, alongside confirmation time and demo labeling. The schema migration retains legacy observations.

Validated on local PostgreSQL/PostGIS using isolated test databases. The full backend suite passed (20 tests), including migration round trips, expiry boundaries, concurrent reconfirmation, bulk rollback, input validation, authorization, and public response privacy. Strict mypy, Ruff lint, backend formatting and Python compilation passed. No frontend changes were required.

Manual verification: apply Alembic head, open the local API docs and inspect the Inventory routes. With a provisioned branch session and CSRF token, report quantity 3 with threshold 3, then change the threshold to 2. Verify the status changes from LOW_STOCK to IN_STOCK while last_confirmed_at stays fixed. Reconfirm with the current version and inspect history. Reusing the prior version returns 409. Interactive session issuance and staff inventory screens remain pending.

## Phase 08 — Public medicine and pharmacy discovery

Added the public discovery router for medicine search, autocomplete, exact product selection, nearby pharmacies, branch details and ranked product availability. It reuses the catalog eligibility and inventory freshness rules and exposes public branch projections. Geography queries bound the radius and return straight-line meters. Schedule validation and migration 0006 support overnight hours, including the Sunday-to-Monday boundary. The backend configuration and Compose environment expose a bounded per-process rate limit. No frontend work was included.

Added PostgreSQL/PostGIS integration coverage for radius boundaries, ordering, stale reports, filters, pagination, and suspension, plus schedule and limiter checks. The full backend suite passed (23 tests). Ruff lint and formatting, strict mypy and Python compilation passed. A targeted pytest invocation without the backend config failed to resolve the app package; the documented full-suite invocation from backend succeeded.

Manual check: migrate to head and follow the discovery example in README. Compare the first page with and without coordinates, then request a single effective availability status. Missing schedules return unknown opening status. Operational limitations: the limiter uses the immediate network peer and is local to each API process; configure trusted edge limits for a shared proxy or multi-worker deployment. Customer search UI remains a later phase.

## Phase 09 — Public customer website

Implemented the responsive home, medicine selection and results, branch details, About and Help pages using the existing public layout and design system. Added debounced keyboard-accessible suggestions, optional location, server-side filters and distance order, numbered Leaflet markers, contact links and anonymous branch or inventory corrections. Locations stay in page memory. Operator support email and tile-provider settings are configurable. The API now supports a public branch filter and distance-first sort; migration 0007 supports branch-only corrections. Updated dependencies, CI demo seeding, API and database documentation, and the setup walkthrough.

Verified the production frontend against a real FastAPI process and a separate seeded PostgreSQL/PostGIS database. All 7 Chromium Playwright tests, 3 Vitest tests and 23 backend tests passed. Frontend build, strict TypeScript, ESLint, Prettier, mypy, Ruff lint and formatting passed. Browser coverage includes reload, denied location, tile failure, API retry, filtering, sorting and successful correction submission. External tile delivery depends on the configured provider; the browser test deliberately interrupts tile requests to exercise list fallback. A monitored general support email still needs operator configuration.

Manual check: follow the customer website walkthrough in README, select Demo Fictional Product 01, choose Manila, compare list/map, open Demo Lantern Branch and submit a correction. Development preview for this verification uses port 5109 and an isolated demo database; normal Compose instructions use port 5173.

## Phase 10 — Pharmacy staff and manager workspace

Implemented the seven pharmacy routes, branch selector, responsive inventory rows, catalog additions, version-checked edits, explicit reconfirmation, stock aggregates, paged history, branch edits, opening hours, staff assignments, scoped account controls and branch accuracy reports. Added sign-in and sign-out using the existing password hashes, session table, CSRF and trusted-origin checks. Added private read endpoints and extended the private inventory projection. Statistics are computed from current branch records, including freshness at query time.

Verified against a separate local PostGIS development database. Eight Playwright tests passed including sign-in, branch switching, stock updates, reload persistence, history and the staff access boundary. Three Vitest and 23 backend tests passed. Strict TypeScript, production build, ESLint, Prettier, Ruff lint/format and mypy passed. Manual walkthrough and seed requirements are in README. The manager assignment form requires the ID of an existing account. Account invitation and password recovery remain outside this phase.

## Phase 11 — Administrator dashboard

Delivered all nine administrator sections and role-aware sign-in. Added private aggregate and collection APIs, paged review queues and history, catalog actions, report triage with pharmacy reconfirmation requests, protected account activation and a filtered read-only audit feed. Added migration 0008_report_triage, updated the pharmacy report projection, and documented the contracts and manual walkthrough.

Verified with a separate seeded PostgreSQL/PostGIS database. All 24 backend tests, 9 Playwright tests and 3 Vitest tests passed. The production build, strict TypeScript, frontend lint and formatting, Ruff and strict mypy passed. Browser verification moved a branch under review and checked that public discovery removed it, then confirmed it returned after approval. Integration checks covered staff denial, protected administrator accounts, escalation attempts, report workflow, pagination, audit attribution and unchanged inventory after reconfirmation requests.

Operational decisions: policy settings are displayed from environment configuration. Reconfirmation requests are delivered through the branch Reports page. Dashboard account controls cannot alter roles or suspend administrator accounts. Apply the migration before deployment.

## Phase 12 — Pharmacy productivity and basic reporting

Added the protected branch CSV template, approved-product lookup, bounded streaming upload, complete validation preview, version-bound confirmation, receipt history and audit events. Staff can import observations from Inventory using the same stock calculation as manual entry. Migration 0009_productivity adds import receipts and structured correction reasons. Public corrections now reject unexpected fields, apply a dedicated limiter and coalesce duplicate open reports. Pharmacy and administrator Overviews expose operational aggregates. Search interest is explicitly unavailable; there is no search telemetry or customer segmentation.

Verified the production frontend with real FastAPI and seeded PostgreSQL/PostGIS. All 26 backend tests, 9 Playwright tests and 3 Vitest tests passed. Strict mypy and TypeScript, Ruff lint and format, Prettier, ESLint and the frontend production build passed. Coverage includes invalid files, row limits, unauthorized branches and actors, preview conflicts, idempotency, and rollback after a database failure on the second row. The browser test verified unchanged stock during preview and updated status after explicit confirmation.

Manual walkthrough and API contracts are in README and API_SPECIFICATION. Apply Alembic head before deployment. Rate counters are process-local; use the trusted edge for deployment-wide abuse limits. Only successful validations create preview receipts; rejected CSV contents are discarded.

## Responsive UI and appearance

Completed on 2026-12-04. Updated the React headers, shared design tokens, customer and workspace styles, and browser tests. The shared Appearance control follows the device setting by default and saves explicit Light and Dark choices in the current browser. The customer finder sits higher on phones, the map and list can appear side by side on desktop, and the workspace uses more of the available space on large monitors.

Prettier, ESLint, strict TypeScript, and the Vite production build passed. All 3 Vitest tests passed with `npm.cmd test -- --pool=threads` because the sandbox blocks the default worker processes. All 10 Playwright tests passed in Chromium against FastAPI and a disposable seeded PostGIS database. Browser coverage includes 320 to 1920 CSS pixels, the navigation breakpoint, mobile and desktop map layouts, keyboard operation, and theme persistence. Firefox, Safari, and real-device accessibility checks remain open.

For manual verification, open the home page and switch between System, Light, and Dark. Reload and open Portal sign in to check that the selection carries over. At a narrow viewport, open navigation and find Portal sign in in the menu. With demo data, open a medicine result and select Show map. Resize the viewport and verify that the branch list stays usable beside or below the map. See the [design system](DESIGN_SYSTEM.md) for the layout and appearance rules.

Fixed public navigation losing the demo catalog selection. The local medicine finder also links directly to fictional demo search. Verified the production build, frontend lint, and a Chromium regression test from the demo homepage through Medicines to Demo Lantern Branch on the running site.

## Phase 13 - Testing, security review and performance

Completed the local audit on 5 December 2026. Fixed administrator suspension enforcement, catalog visibility in the legacy availability path and stock badges that stayed positive past expiry. Added request and pagination limits, sanitized validation errors, upgraded two dependencies with advisories and corrected sign-in contrast. Reduced repeated CSV import queries and deferred private frontend bundles.

All 28 backend, 3 frontend unit and 12 Chromium browser tests passed. Python and frontend static checks and the frontend production build passed. Seven mobile viewport accessibility scans reported zero automated violations after the contrast fix. Apply migrations through `0011_platform_suspension` with this release. Docker, hosted CI, other browser engines, manual screen-reader verification and representative load testing remain open. See the [test results and manual walkthrough](TEST_REPORT.md) and [security findings](SECURITY_REVIEW.md).

## Phase 14 - Pilot deployment preparation and final MVP status

5 December 2026. The MVP implementation and local Phase 14 rehearsal are complete. Public launch is on hold. Work used only loopback services and synthetic data. No production environment, paid service or public DNS was provisioned.

Delivered separate development and pilot Compose configurations, multi-stage API and frontend images, same-origin nginx HTTPS, certificate mounts, isolated database and ingress networks, restricted runtime grants, exact production origin validation and schema-aware readiness. Production emits allowlisted operational events. The host monitor checks readiness and aggregate 5xx responses. Added interactive first-admin and staff provisioning, session pruning, draft privacy and terms routes, a pilot CI build/restore job, Windows instructions and the deployment, database, pharmacy, administrator, troubleshooting and onboarding runbooks. The existing schema head remains 0011_platform_suspension.

| Verification | Observed result |
| --- | --- |
| Python and PostGIS | 35 backend tests passed in 67.54 s. Ruff lint/format, strict mypy (56 project files), Python compilation and the standalone monitor checks passed. |
| Frontend | ESLint, Prettier, strict TypeScript, 3 Vitest tests and both standard and pilot Vite builds passed. The pilot main entry was 426.34 kB, 133.61 kB gzip. |
| Browser | All 13 Chromium Playwright tests passed in 25.4 s against the final development-compatible build and an isolated seeded database. A separate pilot-bundle smoke check exercised both draft pages, disabled demo/gallery navigation and same-origin API readiness through a local preview proxy. |
| Operations | Native PostgreSQL 18.3/PostGIS 3.7.0 migrated to head. The restricted mm_app login passed readiness, administrator session issuance, protected profile, logout, demo rejection and privilege checks. A custom-format archive restored into a fresh database. Schema, extension, account, audit and session counts matched. Session pruning and bootstrap safeguards passed integration tests. |
| Manifests and monitoring | Compose and workflow YAML parsed, new runbook links resolved, Bash scripts passed syntax checks and Uvicorn logging JSON parsed. Monitor fixtures exercised successful readiness, failed readiness and the 5xx threshold. |

**Outstanding launch gates.** Docker is absent here. Container image builds/scans, Compose startup, the actual nginx TLS/forwarding path and hosted GitHub Actions still need to pass on a Docker-capable staging runner. Confirm native results with the promoted image digests. Rehearse certificate renewal, restricted database and host access, migration rollback, encrypted off-host restore within agreed recovery objectives, and delivery to a named on-call contact. Approve the privacy and terms drafts, operator identity, support channel, retention periods, administrator recovery policy, tile provider and participant permission. Representative load, screen-reader, physical-device and cross-browser checks remain open. Public access, real pharmacy data and paid services require explicit owner approval.

For manual verification, follow the [controlled installation](DEPLOYMENT.md), use the external trusted HTTPS origin to inspect health/readiness and draft notices, verify the first administrator can sign in and sign out, and complete the [isolated restore](DATABASE_OPERATIONS.md). Record release evidence in the [pilot checklist](PILOT_CHECKLIST.md).

## Customer experience and navigation upgrade, 2026-12-20

Completed the [implementation checklist and manual guide](CUSTOMER_UPGRADE.md) in the existing modular application. Updated the responsive home, original illustration, account pages, search, maps, portal shells, sign-in and settings. Added light and dark presentation, adjustable type and English/Filipino customer controls. Added exact multi-product discovery, full-week hours, three-branch comparison and a suggested split-trip preview. Extended the existing Leaflet and OSRM integration with travel modes, opt-in travel times, GPS follow, accuracy, pre-departure checks, foreground guidance, optional voice and a wake lock. Added optional customer accounts, saved items, in-app restock notices and delivery through a separately configured relay. Existing branch stock management and workforce permissions were left intact.

The additive Alembic head is `0012_customer`. Update operator grants after migration. The new revision was applied only to local, isolated QA data. No public deployment, external notification, purchase or real pharmacy import occurred. The previously committed README conflict delimiters were removed while preserving the project documentation. No proposal PDF was available.

Final local verification passed with 36 pytest tests including PostGIS, 6 Vitest tests and 19 Playwright tests on Chromium. Ruff, mypy, ESLint, Prettier, strict TypeScript and normal and pilot Vite builds passed. Health and readiness succeeded via the same-origin Vite proxy. Both Compose manifests parsed as YAML. The [test report](TEST_REPORT.md) records coverage and limits. A transient GPS error had stopped the watch, which now waits for a new fix unless permission was denied. A new restock test was corrected to select an actual positive report.

Remaining work includes approved pilot tile and routing providers, relay setup and ownership verification, account recovery, privacy and retention approval, translation review, physical device and assistive technology tests, staging TLS, Docker and hosted CI. Multi-stop suggestions and driving-time reranking use the current result page. Multi-stop routes are previews. Guidance is per destination without live traffic. No new inventory phase was started.

## One-command Windows demo, 2026-12-20

Added `Start MedicineMap.cmd` and `scripts/run_demo.py`. Run the launcher from PowerShell or double-click it in Explorer. It starts the local demo database, applies pending migrations, runs the idempotent fictional seed and opens the site after verifying the frontend, API and demo catalog. Press Enter to stop the services it started. The launcher reuses existing demo records and credentials.

Verified a cold start, a second launch while running, health and readiness through the frontend, and clean shutdown. Inventory and history counts and the latest report timestamp matched before and after restart. A temporary empty database initialized, migrated and seeded successfully. Three launcher tests, Ruff and strict mypy passed. Dependency download on a completely fresh Windows machine was not exercised. The launcher uses installed Windows runtimes and PostGIS. See the one-command instructions in [README.md](../README.md).

## 2026-12-20 - Pharmacy inventory operations

Implemented the pharmacy workspace upgrade through the requested inventory scope. The responsive overview uses branch data, with links into inventory, stock movements, notifications, batch monitoring, reports and purchasing. Staff can use quantity shortcuts, manual observations, selective confirmations, bulk changes, saved views, barcode package conversion and bounded CSV or Excel workflows. Managers control adjustment rights, lot dispositions, supplier setup, approvals and compensating entries. Orders, physical counts and transfers write through the versioned service. Effective public availability now excludes unsafe or expired stock before freshness is applied.

The private stock module, Alembic revision 0013_stock, grants, readiness check, workspace components, package locks, Windows launcher and tests changed together. See [inventory instructions](PHARMACY_INVENTORY.md), [API](API_SPECIFICATION.md), [schema](DATABASE_DESIGN.md), [decisions](DECISIONS.md) and [test details](TEST_REPORT.md).

Verification passed for 39 backend tests with PostGIS, 3 launcher tests, 6 Vitest tests and 21 Playwright tests. Ruff, mypy, ESLint, Prettier, TypeScript, production Vite build, locked runtime dependency import, grants check, populated migration and git whitespace check passed. The temporary QA services were stopped. Restart a running Windows demo once to install the new packages and upgrade its saved database. No existing demo or pilot database was migrated during QA.

Remaining pilot work includes Docker image and Compose validation (Docker CLI unavailable), camera and USB hardware trials, representative data volume measurements and agreement on expiry and replenishment policy. Conversion of mixed legacy balances requires reconciliation. Transfers cover a single product/lot with a final destination receipt. Forecasts depend on sufficient recorded outgoing history. Notifications stay in the portal. No purchases, external messages, real data import, public deployment or administrator dashboard expansion occurred. Stopped at pharmacy operations.

## 2026-12-20 Â· Administrator, synchronization and mobile release

Implemented the 14-route administrator workspace, clickable counts, Manila activity chart, expiring-review queue, private evidence and assessments, license and activation controls, central packages, recalls and revision histories. Added the paged branch map, reliability indicators, suppressed watch bands, investigation and assignment history, timed notices, scoped platform policies and system checks. Added foreground synchronization, reconnect handling, camera and GPS cleanup, install assets, update prompt and a static offline fallback. Deferred the finder and administrator map. Existing pharmacy, customer and authentication workflows remain in place.

Backend, frontend, migration, restricted grants, startup dependency detection, pilot revision checks, tests and operating guides changed together. The new head is `0014_control`. Managed installations require a backup, owner migration and grants refresh. The local launcher handles the upgrade at next startup. Only isolated test databases were migrated here. QA services were stopped and both temporary browser databases removed. The existing local demo database remains in place.

Final local validation passed 44 backend tests, 3 launcher tests, 6 frontend unit tests and 26 Chromium workflows. Ruff, mypy, Prettier, ESLint, TypeScript, both web builds, dependency-locked backend import, update and installation checks passed. The responsive sweep covered 45 routes at eight widths. See [test report](FINAL_TEST_REPORT.md), [release status](FEATURE_STATUS.md) and [remaining launch gates](KNOWN_ISSUES.md). Docker, hosted CI, physical mobile checks, external notification delivery, authorized provider testing, load, manual accessibility, evidence retention and operational approvals remain outstanding. No public deployment, purchase, payment or real pharmacy import occurred.

Manual verification starts with `& '.\Start MedicineMap.cmd'` from the project root. Use [the administrator guide](ADMIN_GUIDE.md) to open coverage and review a branch, compare a fictional product in a separate customer browser with a [pharmacy update](PHARMACY_GUIDE.md), then try [installation and offline recovery](USER_GUIDE.md). See the [managed upgrade](DEPLOYMENT_GUIDE.md) before staging.
