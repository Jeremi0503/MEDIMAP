# Architecture

## Runtime topology

Use a modular monolith with one FastAPI application and one PostgreSQL database with PostGIS. Build one React application with public, pharmacy, and admin route groups. Serve the frontend and `/api/v1` from the same origin in production. Docker Compose provides a repeatable local environment for the frontend, backend, and spatial database.

| Layer | Stack and responsibilities |
| --- | --- |
| Web | React and strict TypeScript with Vite, React Router, Tailwind CSS, and shadcn/ui. TanStack Query owns server state. React Hook Form and Zod handle form UX and client validation. Leaflet renders map results. |
| API | FastAPI and Pydantic request and response models, typed Python service interfaces, SQLAlchemy persistence, and Alembic migrations. |
| Data | PostgreSQL with PostGIS for branch location, bounded radius filtering, and distance ordering. Keep migrations and seed data explicit and independent. |
| Verification | Pytest for backend logic and PostGIS integration, Vitest for UI logic and components, Playwright for end-to-end workflows, and GitHub Actions for CI. |

## Module responsibilities

| Module | Owns |
| --- | --- |
| Identity and access | Operator-provisioned accounts, sessions, role and branch authorization |
| Catalog | Medicine product identity, search, and approval transitions |
| Pharmacies | Organizations, branches, geographic data, and verification |
| Inventory | Latest observations, version conflicts, and freshness |
| Discovery | Public product and branch projections, spatial queries, and pagination |
| Audit | Append-only business events and administrative queries |

Routers handle transport and delegate to typed services. Services apply authorization and business rules, then coordinate queries and transaction boundaries. Discovery projects catalog, branch, and inventory data into dedicated public models. Mutations and their audit events commit in one database transaction. Inventory updates use optimistic concurrency. Read public visibility and freshness from committed data on each request.

## Security and privacy

- Use same-origin session cookies with HttpOnly, Secure in production, and SameSite configuration. Rotate session identifiers on sign-in and invalidate sessions on logout. Check session expiry and current account status on protected requests.
- Verify a session-bound CSRF token and trusted origin for authenticated writes. Apply origin checks and rate limits to public authentication endpoints, add rate limits to discovery, and keep request sizes bounded.
- Check permissions and resource scope server-side using the active account and membership. Apply least-privilege credentials for runtime access and isolate migration privileges. Use explicit response mappings to prevent accidental model serialization.
- Keep credentials, search text, coordinates, and request bodies out of request logs and traces by default. Request location only through a user action. Disclose the launch map provider and review information it receives.
- Record allowed event fields without tokens, passwords, or arbitrary payload dumps. Use secure deployment configuration for secrets, TLS, readiness checks, and database backups.

## Delivery and operations

The workspace uses `frontend/` and `backend/` with versioned API routes and Alembic in the backend. The initial CI workflow builds the stack, runs format and lint checks, type checks, migrations, tests, and the production frontend build. It uses a separate PostGIS database for backend integration tests. Public and role-based Playwright tests use isolated fictional fixtures. A separate CI job builds pilot images and exercises HTTPS, migrations, readiness and archive restoration.

The local Vite development and preview servers proxy `/api` to FastAPI. Compose checks frontend HTTP availability and gates backend startup on a PostGIS query. The API exposes process liveness separately from database readiness. See the [API contract](API_SPECIFICATION.md#foundation-endpoints).

Collect aggregate latency, status and error rates, and readiness signals. Correlate API errors through a request ID. Rehearse migration and restore procedures in staging. Deployment host, map tile provider, account technology, monitoring destination, and operational service targets remain open in [DECISIONS.md](DECISIONS.md).

## Single-host pilot

The production frontend image serves built assets with an unprivileged nginx process. Its HTTPS listener serves the SPA and forwards only the API namespace to FastAPI. The edge replaces incoming forwarding headers. Uvicorn trusts the isolated ingress network. The API and PostgreSQL have no published ports. The frontend has no database-network membership. Only trusted services may join these Compose networks. The database volume and secrets belong to the independent pilot project.

Production requires one exact HTTPS cookie/CSRF origin, disables OpenAPI documentation, and uses a restricted application role. Operator-only migrations, grants, bootstrap and retention commands run separately. The pilot frontend excludes development gallery and demo navigation. Request monitoring records only generated identifiers, status, duration and UTC time. See the [deployment and monitoring runbook](DEPLOYMENT.md) and [recovery procedure](DATABASE_OPERATIONS.md).

## Discovery and optional customer services

The FastAPI discovery module uses the existing gated public views, PostGIS, catalog predicates and timezone-aware schedule rules. The browser uses short-lived query state, Leaflet, opt-in OSRM requests and a single geolocation watch in the discovery layout. Route guidance and map loading remain independent of list availability. Customer credentials, saved records and notification preferences use their own sessions and tables. They confer no workforce privileges. The optional alerts command delivers generic messages through an operator-controlled relay. See [implementation and limits](CUSTOMER_UPGRADE.md).


## Pharmacy stock module

The pharmacy workspace loads its operations, scanner, documents and inventory components through the existing lazy portal route. The camera decoder loads after user action. The browser sends a code and package count. The backend validates the conversion. Operational queries stay under the branch-scoped workspace query key. Branch switching remounts controls and clears transient selections.

FastAPI mounts the private stock routes under the existing branch API. The stock service locks approved inventory, validates versions and writes movements in the transaction owned by the route. Document approval, dispatch, actual delivery and receipt use the same service. Read models for reports use bound SQL with allowlisted report types. The shared database views calculate usable stock, and the existing public projection applies its freshness rule. See [stock operations](PHARMACY_INVENTORY.md) and [database design](DATABASE_DESIGN.md).

## Administrative controls and synchronization

The modular monolith keeps administrator operations in the admin, platform, review_tools and monitoring API modules. Request dependencies resolve the current dataset from a verified workforce session or the validated discovery partition. Policy is transaction-local on PostgreSQL. A public projection exposes only active notices, supported area centers and public flags. Verification images, audit records, case notes, internal stock and contacts have separate protected APIs.

TanStack Query polls mounted foreground stock views and operational counts at about 15-second intervals. Lower-change private lists refresh every minute. Active queries refetch on reconnect, and write invalidation refreshes the current client. Local deadlines and visibility checks expire reports without waiting for polling. There is no shared broadcast channel. Every refresh uses the normal authorized, paginated endpoint. Writes retain version checks and are not queued offline. Notifications use an optional scheduled worker, row locks and stable per-watch idempotency keys. See the [delivery contract](CUSTOMER_UPGRADE.md#notifications-and-data-handling).

The worker caches the offline document and three local icons only. Navigation is network-first and API data bypasses the worker. Production build asset changes rotate the worker cache key. A waiting update requires a user action to avoid losing edits. Leaflet, finder pages, portals and the camera decoder are lazy loaded.

Future organization plans can be introduced by resolving entitlements after membership validation at the existing policy boundary. Intersect any allowed capabilities with platform flags and branch permissions. Entitlements must never grant identity, override verification or widen a public projection. This release has no commercial plan data, price calculation, billing or payment integration.
