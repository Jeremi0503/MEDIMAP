# Phase 13 test report

**5 December 2026.** The final native build passed 28 backend tests, 3 frontend unit tests and 12 Chromium browser tests. This report covers the local repository snapshot. Git metadata was unavailable.

## Environment and commands

Windows, Python 3.13.7, Node 24.8.0, PostgreSQL 18.3 and PostGIS 3.7.0. Database tests used the designated test database and disposable databases created by the integration fixtures. Browser tests used a Vite production preview, FastAPI and a separately seeded fictional database with generated credentials. No customer data was used.

| Check | Command or method | Result |
| --- | --- | --- |
| Backend regression | From backend, set APP_ENV=test, POSTGRES_DB=medicinemap_test and RUN_POSTGIS_TESTS=1, then run pytest -p no:cacheprovider -q | 28 passed, 69.59 s |
| Database migrations | alembic upgrade head and alembic current --check-heads; integration fixtures also downgrade and re-upgrade | Head 0011_platform_suspension |
| Python quality | ruff check app migrations ../tests/backend; ruff format --check app migrations ../tests/backend; mypy; python -m compileall -q app migrations | Passed, 52 files checked by formatting and mypy |
| Frontend regression | npm test | 3 passed |
| Frontend build and quality | npm run build, npm run lint, npm run format:check | Strict TypeScript, Vite production build, ESLint and Prettier passed |
| Browser regression | npm run test:e2e against local production preview and seeded API | 12 passed, 17.1 s |
| Accessibility sample | axe-core 4.10.3, WCAG 2 A/AA and 2.1 A/AA tags, Chromium at 390 × 844 | Initial sign-in wordmark contrast finding fixed. Final scans reported zero violations on home, medicine finder, sign-in, staff overview, inventory, admin overview and users. |
| Dependency advisories | npm audit on frontend tree; OSV batch query for all 39 registry packages in uv.lock | npm reported zero. Initial Python hits fixed; repeat query returned zero matches. |

## Functional and access coverage

- Production-configured session tests checked cookie attributes, allowed origin, CSRF rejection, successful logout, rejected reuse of a revoked token, expiration, administrator denial for staff, local-only API documentation and login throttling.
- PostgreSQL tests covered duplicate inventory constraints, optional quantities, threshold boundaries, simultaneous reconfirmations, version conflicts, atomic bulk operations, history, CSV validation, formula neutralization and rollback after a later CSV row failed.
- Verification and catalog tests covered pending, suspended and expired branches, restricted listing of products, demo isolation and private-field exclusions. A new regression removed reviewer attribution and checked both the database public projection and the legacy HTTP endpoint.
- Browser tests exercised exact medicine selection, public listing removal and restoration during review, branch switching, stock updates, import preview/commit, map failure, location denial and API retry. A controlled-clock test expired an already rendered stock badge between API polls.
- Keyboard tests exercised the combobox, navigation dialog, Escape and focus restoration. Responsive checks ranged from 320 to 1920 CSS pixels. Theme persistence and mobile rendering were checked in Chromium. No observed customer workflow produced diagnosis, substitutions or dosage advice.

## Performance evidence

The main JavaScript entry fell from the previous recorded 460.26 kB (142.51 kB gzip) to 423.32 kB (132.62 kB gzip). Workspace, administrator and design-system code now load on demand. Leaflet remains a separate 149.84 kB chunk. These are build sizes, not network timings.

CSV confirmation now reuses the inventory and eligible-product rows already fetched and locked for preview verification, eliminating two repeated validation selects per imported row. Existing concurrency and rollback tests passed with this change. Public availability uses SQL filtering, ordering and pagination. Catalog administration preloads aliases, and discovery aggregates hours inside SQL.

A one-kilometer geography predicate on the seeded branch table used an index scan on ix_branch_location in EXPLAIN ANALYZE (one row, 10.291 ms). Catalog trigram and product/branch indexes were also present. On the final seeded data, ten sequential warm requests per endpoint through the local frontend proxy gave autocomplete median 26.4 ms (11.1–43.2) and nearby availability median 31.9 ms (9.8–63.9). This five-branch sample does not establish production capacity. Audit joins, exact counts, large catalogs and competing branch writes still need representative load tests.

## Manual verification and remaining checks

1. Upgrade a disposable development database to head, rebuild the frontend, and restart the API. Use the README procedure to seed fictional records. Update both application and database before testing.
2. Log in as an administrator and suspend a branch staff account. Its session should stop working and the manager should be unable to reactivate it. Restore it as the administrator.
3. Open a demo product, review its branch and last-confirmed timestamp, and compare the legacy availability endpoint with the public finder. The controlled-clock browser test exercises the exact display boundary without waiting a day.
4. Check sign-in in light and dark modes, navigate the finder with the keyboard, and try a branch inventory update on a narrow screen.

Docker image builds, Compose runtime checks and hosted GitHub Actions were not run; Docker was unavailable and the snapshot had no Git metadata. The Python application was compiled and served natively. Manual screen-reader testing, physical devices, Firefox/WebKit, low-end mobile profiling, production-scale concurrency and deployment-specific security checks remain outstanding. See [the security review](SECURITY_REVIEW.md).

## Customer upgrade verification, 2026-12-20

Tests used a separate local PostgreSQL 18/PostGIS installation, a dedicated test database, and a distinct seeded browser database. Application data was fictional. No existing user database was reset.

| Verification | Result |
| --- | --- |
| Backend | `python -m pytest -q -p no:cacheprovider --tb=short` with RUN_POSTGIS_TESTS=1 passed all 36 tests in 69.49 s. Customer tests cover filtering, complete and partial matches, approval and demo isolation, 24/7 hours, origin and CSRF checks, workspace denial, alerts and deletion. |
| Schema | `alembic current --check-heads` returned 0012_customer. The integration fixture exercised migration downgrade and upgrade. Both Compose files parsed as YAML. |
| Static checks | Ruff check and format check, mypy over 60 files, ESLint, Prettier and strict TypeScript passed. |
| Unit tests | `npm.cmd test -- --pool=threads` passed 6 tests, including closing boundaries, stale and incomplete coverage, turn progression, off-route fixes and arrival. |
| Browser tests | `npm.cmd run test:e2e -- --workers=1 --reporter=list` passed all 19 Chromium tests. New cases cover guest lists and comparison without tiles, customer registration and erasure, tablet settings, manual area changes, simulated walking guidance, reroute, arrival and stop. Existing admin and workforce tests ran against the isolated browser fixture. |
| Build | Standard and VITE_PILOT=true Vite builds passed. Pilot main JavaScript was 496.27 kB (154.18 kB gzip). Leaflet and guidance load separately. |
| Manual smoke | Reviewed home at desktop, tablet and phone widths, the narrow portal form, admin overview and tile failure fallback. Exercised a two-branch bicycle route and car time matrix with simulated provider responses. The finder fit 320 CSS pixels. Same-origin health and readiness checks returned ok and ready. |

The initial driving regression reproduced transient geolocation failure during movement. Retaining the watch on a recoverable interruption fixed it. The initial restock-conflict test assumed the first seed product had stock. It now uses an API-confirmed positive. Tests rely on deterministic simulated GPS and routing data. No live road accuracy, physical wake lock, audio quality, real email or push delivery is asserted. Docker was unavailable. Container startup, pilot egress, hosted CI, cross-browser behavior, manual screen-reader review, load and live provider tests remain outstanding. See [manual verification](CUSTOMER_UPGRADE.md).


## Pharmacy stock verification on 2026-12-20

- Local PostgreSQL 18 and PostGIS integration run with RUN_POSTGIS_TESTS=1 passed 39 backend tests. The three Windows launcher tests passed separately. Ruff check and format verification passed. Strict mypy checked 68 files. A separate uv sync --locked --no-dev environment loaded FastAPI and the stock routes.
- Revision 0013_stock was confirmed with alembic current --check-heads. A populated 0012_customer round trip preserved all 25 fictional inventory rows including quantities, versions, confirmation timestamps and history. Populated operations blocked downgrade. Tests covered rollback, FEFO, reversal, expiry, held stock, duplicate writes, outstanding receipts, destination-only receipt, source balance redaction and manager-only actions.
- A local transaction applied pilot grants to a temporary restricted role, read the balances and public view and inserted a triggered report. The role had append access without update or delete privileges on movements or update access on events. The transaction was rolled back.
- ESLint, Prettier, tsc --noEmit, six Vitest tests and the VITE_PILOT=true production build passed. Local browser checks at a 390 px viewport found no document overflow on the pharmacy pages. The camera library is a separate on-demand chunk.
- Docker CLI was unavailable. Container builds and pilot Compose checks remain open. Physical camera switching, USB scanner behavior, device-specific barcode formats and representative pilot-volume performance require on-site checks. No real pharmacy data or public deployment was used.
- The final Chromium Playwright run passed all 21 tests with one worker. The two new workflows cover packaging, duplicate manual scans, stock adjustments, manager-approved counts, partial order receipts and lot quarantine. The browser suite used separate fictional branch data. Its two temporary databases and application servers were removed after verification. The pre-existing local launcher and its database were left in place.
