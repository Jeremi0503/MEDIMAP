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
