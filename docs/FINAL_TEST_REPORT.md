# Final local validation · 20 December 2026

## Scope and environment

Windows PowerShell, Python 3.13, Node 24, native PostgreSQL 18 with PostGIS 3.7.0, and Playwright Chromium on loopback. The backend integration fixture migrates disposable databases. Browser checks used a separate database with fictional branches and products. There was no public deployment, third-party alert delivery or real pharmacy data. Tests exercised the existing architecture with revision `0014_control`.

| Check | Result |
| --- | --- |
| Backend with `RUN_POSTGIS_TESTS=1`, `python -m pytest -p no:cacheprovider -q --tb=short` in backend | 44 passed in 104.66 s, including isolated PostgreSQL migrations, permissions, integrity, stock and discovery |
| Launcher tests, `python -m pytest -q -p no:cacheprovider tests/test_run_demo.py` | 3 passed |
| Ruff check and format check plus strict mypy | Passed across 74 Python files |
| Locked isolated backend runtime, `uv sync --locked --project backend --no-dev` | Passed. FastAPI generated an OpenAPI schema with 102 paths |
| Frontend ESLint, Prettier, strict TypeScript | Passed |
| Vitest, `npm.cmd test -- --pool=threads` | 6 passed |
| Chromium, `npm.cmd run test:e2e -- --workers=1 --reporter=list` | 26 passed in 3.1 minutes on final run |
| Standard and VITE_PILOT=true builds, `npm.cmd run build` | Both passed. Pilot entry 491.86 kB, 153.45 kB gzip. Admin module 36.20 kB, 10.08 kB gzip |
| Alembic head and grants | `alembic current --check-heads` reported 0014_control. A temporary restricted role read the new tables and views and had insert without update or delete on history and files. The grants rehearsal rolled back |
| Production preview | Chromium reported no manifest or installability errors. Versioned static cache present. Offline reload and subsequent reconnection passed. A second simulated local worker release triggered the waiting update prompt. Explicit update reloaded the page and removed the older cache. |

## Workflows and findings

- The database suite covers existing seed preservation through migration, verification and catalog gates, scope checks, CSRF, expiry boundaries, concurrent stock writes, corrections and batch workflows. Added cases exercise image size, MIME and role restrictions, document review, license invalidation, barcode conflicts, recall visibility and release to draft, case assignment, histories and scoped notices.
- Policy tests measured the change in effective freshness, blocked stale revisions, disabled reports and paused only the selected partition. Synthetic watch data verified suppression at nine distinct accounts and a coarse band at ten. An isolated notification worker test mocked eligible input and delivery. It verified pause, failure accounting, retry with the same watch ID and suppression after successful delivery.
- Playwright covered guest search, saved lists, registration/erasure, denied and simulated GPS, route failure, rerouting, tracking cleanup, map fallback, expired reports, branch switching, CSV imports, manager stock operations, barcode entry, counts, receipts, quarantine, verification and public listing removal. Additional cases covered a marker-to-profile link, admin-only announcements and withdrawal, a sample image assessment and product recall. A second browser saw an actual staff stock update without reloading.
- Offline checks verified that Cache Storage held only the offline HTML and three icons. Browser disconnect hid the signed-in view. Reconnection refetched it. An early assertion failed on the formatted line break in the fallback paragraph. A whitespace-tolerant assertion verified the actual rendered message on rerun.
- The responsive sweep opened 14 public/sign-in paths, 17 manager paths and 14 administrator paths at 320, 375, 390, 430, 768, 1024, 1366 and 1920 CSS pixels. All 360 route-width checks passed with light and dark preferences sampled. No page-level horizontal overflow, uncaught page error or API 5xx was detected during that sweep. Desktop light and 320-pixel dark administrator overviews were also visually inspected. This does not exhaust every possible dialog, translation or assistive technology.
- Separate Chromium checks opened the dated audit log, assigned an urgent investigation and saw its note in history, disabled and restored a location, toggled maintenance (directory 503, then 200), and downloaded inventory.csv and inventory.xlsx. No export download failed.
- The initial pilot build reported a 506.99 kB entry. Deferring the finder removed the chunk warning. Eight sequential browser reads per endpoint through the development proxy measured local median/max in milliseconds of 16/23 for overview, 15/17 for coverage, 13/22 for trends and 14/19 for fictional name search. These are small-data observations only.

## Reproduction and remaining work

Use [Windows setup](../README.md) for manual practice. Automated testing requires a separate disposable seed with the matching staff, manager and administrator password variables, a loopback API and the corresponding PLAYWRIGHT_BASE_URL. Browser workflows write records. Never target a pilot database. Verify the dashboard under /admin, search in the demo partition and repeat the upgrade checks in [the operator guide](DEPLOYMENT_GUIDE.md).

Docker CLI was absent. Container builds, Compose and real reverse-proxy checks could not run. Hosted CI, independent security review, load and stress testing, physical devices, real notification delivery, production providers and manual accessibility review remain open. See [known limits](KNOWN_ISSUES.md).
