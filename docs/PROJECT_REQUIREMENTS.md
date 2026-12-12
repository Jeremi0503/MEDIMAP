# Project requirements

## Scope

Customers can discover medicine products and check reported availability at participating pharmacies. The MVP covers the public website, pharmacy portal, and administrator dashboard. It excludes diagnosis, dosage recommendations, medicine substitutions, prescriptions, payments, reservations, delivery, and stock guarantees. Strength and dosage form are catalog attributes used to distinguish products.

The initial market assumption is the Philippines. Display operational dates in Philippine local time and keep timestamps in UTC. Validate pilot geography, catalog policy, and release obligations before launch. See [DECISIONS.md](DECISIONS.md).

## Roles and permissions

| Role | Authorized actions |
| --- | --- |
| Public customer | Search approved products and view public branch details and reported availability anonymously. |
| Pharmacy staff | Read branch and report data and submit reports for explicitly assigned branches in their organization. |
| Pharmacy manager | Read organization branch and report data, submit reports, and provision or revoke staff access for branches in their organization. |
| Platform administrator | Manage catalog approval, branch verification and suspension, manager provisioning, and platform audit review. |

Administrator privileges cover platform governance. Report submission requires a pharmacy role with branch access. Each protected request checks the active account, role, organization, and branch scope as applicable. The API rejects cross-organization access even if a caller knows a resource ID.

## Functional requirements and acceptance

| ID | Requirement | Acceptance criteria |
| --- | --- | --- |
| FR-01 | Search by generic or brand name. Distinguish products by name, strength, and dosage form. | Case and surrounding whitespace yield equivalent searches. The results include approved products only. Selecting a result retains the exact product identity. |
| FR-02 | Show public availability as accessible list results and map markers. Allow search without supplying a location and optional nearby ordering. | Only approved products at active verified branches appear. When valid coordinates are provided, results sort by distance within a bounded radius. Declining location leaves text search and the branch list usable. Map and list show the same result page. |
| FR-03 | Surface status, reporting time, branch address and contact when available, and the possibility of change. | Fresh observations show In stock, Low stock, Out of stock, or explicitly Unconfirmed. Missing confirmation times and observations at or beyond expiry yield Unconfirmed. Branches without a report for the selected product are omitted. The API and page omit internal inventory quantities. |
| FR-04 | Let pharmacy users view current reports and submit fresh observations for eligible products at authorized branches. | Staff can update assigned branches and managers can update their organization's active branches. Invalid products, out-of-scope branches, and conflicting edits are rejected. Accepted reports record server time and actor. |
| FR-05 | Let managers manage staff access at branches they oversee. | A manager can invite a staff member, assign or revoke branch access, and revoke the organization membership. Revocation takes effect on the next protected request. Cross-organization changes and manager privilege grants fail. |
| FR-06 | Let administrators manage the catalog and branch visibility. | Draft and suspended products stay hidden. Pending and suspended branches stay hidden. Approving a product and verifying a branch make qualifying reports discoverable. Suspension removes matching public results on the next request. Privileged changes record the actor, timestamp, and reason. |
| FR-07 | Provide audit history and operational traceability. | Administrators can filter and page through governed events. Reports and governance changes commit with their audit records. Public callers cannot retrieve audit records. |
| FR-08 | Keep sample data recognizable as demo data. | Demo branch names are fictional and visibly labeled in listings, map popups, and branch details. Demo data is absent from production. |

## Non-functional requirements

| ID | Requirement | Acceptance criteria |
| --- | --- | --- |
| NFR-01 | Backend authorization, safe sessions, and protected write operations. | Automated checks exercise unauthenticated, wrong-role, cross-organization, and revoked access, plus CSRF validation for cookie-authenticated writes. Production configuration uses HTTPS, secure cookies, and injected secrets. |
| NFR-02 | Minimize personal data and isolate private fields. | Anonymous search requires no account. Precise location and search terms are excluded from durable analytics and request logging by default. Public contract tests verify the response field allowlist and generic errors. |
| NFR-03 | Responsive, accessible operation. | Public discovery and protected forms work at mobile, tablet, and desktop widths. Keyboard users can complete the core flows using the list, and availability is understandable without color. Target WCAG 2.2 AA. |
| NFR-04 | Consistency and data integrity. | UTC round trips, exact freshness expiry, concurrent writes, and approval or verification changes are covered. The database enforces identity and relationship constraints. |
| NFR-05 | Operability and maintainability. | CI runs the required quality checks against reproducible dependencies. Apply migrations to a dedicated test database and rehearse a backup restore before pilot launch. |
| NFR-06 | Bounded resource use and observable performance. | Search bounds page size and geographic radius. Pilot readiness includes measured search latency under a documented load profile. Confirm numeric targets before launch. |
