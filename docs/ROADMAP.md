# Roadmap

Proceed one phase at a time on user instruction. Each phase ends with applicable checks, a manual walkthrough, updated documentation and progress, and a record of any remaining issues. The pilot gate depends on completion of all implementation phases.

| Phase | Depends on | Work | Acceptance gate |
| --- | --- | --- | --- |
| 0. Planning | Project brief | Define scope, roles, architecture, data and API contracts, interface patterns, delivery sequence, and open decisions. | All ten requested documents exist and agree on permissions, visibility, and freshness. |
| 1. Foundation | 0 | Scaffold frontend and backend, centralize settings, add Docker Compose with PostGIS, create GitHub Actions quality gates, and establish test and migration entry points. | Local startup and readiness work, strict type checking is enabled, and CI runs a production build and baseline tests. |
| 2. Database schema and migrations | 1 | Implement the core schema, private and public inventory representations, history, audit storage, and opt-in demo fixtures. | Migration round trip and database constraint tests pass against PostGIS. Authentication, session enforcement, invitations, and administrator provisioning require a subsequent access implementation before protected portals ship. |
| 3. Admin governance | 2 and moderation policy | Build catalog, organization, and branch review APIs and dashboard, manager onboarding and revocation, state transitions, and audit browsing. | Only authorized admins can make governance changes. Transitions enforce state constraints and produce audit records. |
| 4. Pharmacy portal | 2 and 3 | Build manager staff management, scoped branch views, and versioned report entry. Implement transactional writes and shared freshness computation. | Managers and staff can complete their scoped workflows. Concurrent edits, revocation, and the exact expiry boundary are covered. |
| 5. Public discovery | 3 and 4, plus tile provider choice for the deployed map | Build catalog search, public availability and branch APIs, spatial queries, responsive results and Leaflet map, expiry handling, and demo labeling. | Public results respect visibility rules and omit private fields. Location fallback, map and list parity, suspension, and expiry pass automated and manual checks. |
| 6. Pilot readiness | 1–5 and launch decisions | Run full regression, keyboard and responsive checks, verify logging and rate limits, measure search under the pilot load profile, and rehearse staging migrations and restore. Document deployment and support ownership. | CI and agreed pilot checks pass. Launch owners approve policies, provider choices, service targets, and release readiness. |

## Verification by layer

- **Pytest** covers validation, database constraints, authentication, authorization, visibility transitions, query semantics, and expiry using controlled time. Run PostGIS-specific tests against PostGIS.
- **Vitest** covers search and form states, availability labels and timestamps, map and list selection state, and user-facing conflict handling.
- **Playwright** covers administrator approval and branch verification, manager invitation and assignment, staff report submission, public discovery and suspension, mobile navigation, and location denial.
- **Manual review** covers keyboard navigation, zoom and narrow screens, report age messaging, and degraded map tiles. Capture the scenario, expected behavior, and observed result in the progress log.
