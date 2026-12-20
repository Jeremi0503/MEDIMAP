# API specification

This document describes the pilot API. Use local development OpenAPI for complete field definitions. The production service disables interactive API documentation.

## Foundation endpoints

| Method and route | Response |
| --- | --- |
| `GET /api/v1/health` | HTTP 200 with `{"status":"ok"}`. Checks API liveness independently of the database. |
| `GET /api/v1/ready` | HTTP 200 with `{"status":"ready"}` when the API can query PostGIS. Pilot readiness also checks PostgreSQL 18, PostGIS major 3, pg_trgm, the expected Alembic head and runtime role/grants. HTTP 503 with `{"status":"unavailable"}` otherwise. |

Both probes use `Cache-Control: no-store`. Local Swagger UI is at `/docs` and the local OpenAPI schema is at `/openapi.json`. Production mode disables these documentation endpoints.

## Conventions

- Prefix routes with `/api/v1`. Use JSON bodies and snake_case field names. Serialize timestamps as ISO 8601 UTC strings and render Philippine local time in the UI.
- Public resource IDs are opaque stable UUIDs. Protected route IDs refer to internal resources within the authenticated caller's scope.
- Return list responses as `items`, `page`, `page_size`, and `has_more`. Pages start at 1, with a proposed default size of 20, maximum size of 50, and maximum page of 100. Bind UI pagination to the current filter set. Results reflect current data and can change between requests.
- Return errors as `code`, `message`, `request_id`, and optional field errors. Use 401 for missing or invalid sessions, 403 for forbidden roles or invalid CSRF, 404 for missing or inaccessible scoped objects, 409 for invalid state transitions and version conflicts, 422 for invalid inputs, and 429 with `Retry-After` for throttling. Keep internal details out of error bodies.
- Send `Cache-Control: no-store` for API responses. Do not put coordinates, free-text search terms, or credentials into durable request logs. Refetch discovery when the results regain focus or when the next visible fresh report expires. Treat any response at or after `expires_at` as Unconfirmed during refresh.

## Public discovery

Catalog and branch directory routes are implemented under `/api/v1`. Product availability is implemented under the same prefix.

| Method and route | Inputs and behavior |
| --- | --- |
| `GET /public/products` | Require a trimmed query `q` of 2–100 characters. Each whitespace-separated term must match a generic name, brand, alias, strength, or dosage form. Full name and alias matches rank first, then prefixes and substrings, with deterministic name and public ID tie-breakers. Wildcard characters are treated literally. Returns the paginated product projection. |
| `GET /public/products/{public_id}` | Return one publicly eligible record by its public UUID. Ineligible, archived, and unknown records return 404. |
| `GET /public/products/suggestions` | Require `q`. Return `{"spelling_suggestions": [...]}` with up to five distinct catalog name or alias strings using PostgreSQL trigram similarity. Render these as suggested search spellings. Selecting one starts a new search. |
| `GET /public/products/{product_id}/availability` | Optional `latitude` and `longitude` must be supplied as a valid pair. Defaults with a location are a 10 km radius and distance ordering. Accept `radius_km` from 0.1 to 50 only with coordinates. Without coordinates, order by branch name and public ID. Include current reports of all derived statuses for eligible branches. |
| `GET /public/branches/{branch_id}` | Return public details for an active verified branch in an active organization. Return 404 if the branch is ineligible or unknown. |

Validate finite latitude in [-90, 90] and longitude in [-180, 180]. Distance is a straight-line estimate. Return 404 for unknown and ineligible products on the availability endpoint, and an empty list when an approved product has no matching eligible reports.

| Projection | Allowed fields |
| --- | --- |
| Product | Public `id`, `generic_name`, nullable `brand_name`, `strength`, `dosage_form`, `active_ingredients`, `classification`, nullable `manufacturer` and `regulatory_reference`, and `is_demo` |
| Branch | `id`, `name`, `address`, nullable `phone`, `latitude`, `longitude`, `is_demo` |
| Availability item | Public branch and product UUIDs, effective `availability`, `last_confirmed_at`, and `is_demo`. |

Allowlist each public field, including nested branch fields. Stock quantities, organization IDs, internal resource IDs, user IDs, audit records, and verification evidence stay private.

## Sessions and onboarding

| Method and route | Access and behavior |
| --- | --- |
| `POST /session` | Trusted-origin, rate-limited email and password sign-in. Sets the session and CSRF cookies for eight hours. |
| `GET /pharmacy/workspaces` | Return active branch assignments, roles and signed-in email. Missing or expired sessions return 401. |
| `DELETE /session` | Require an active session and CSRF token. Revoke the session and clear the cookie with 204. |
| Account provisioning | The pilot uses host-operator provisioning and separately authorized branch membership. The proposed invitation endpoint is not implemented. |

Use `X-CSRF-Token` for protected mutations. Check permissions against current membership on every protected request. Provision initial platform administrators through a controlled deployment procedure.

## Pharmacy portal

### Implemented onboarding routes

All paths below use `/api/v1`. Protected mutations use the same session, trusted origin, and CSRF checks as catalog administration. The revocation route additionally requires `X-Change-Reason`. Lists use the standard pagination envelope. See the [manual review runbook](PHARMACY_ONBOARDING.md) for a registration payload and the complete transition policy.

| Route | Access and behavior |
| --- | --- |
| `POST /pharmacy/registrations` | Anonymous. Creates a pending organization and its pending branches and hours in one transaction. Returns 201 with internal receipt IDs. |
| `GET /admin/organizations`, `GET /admin/organizations/{id}`, `PUT /admin/organizations/{id}` | Administrator. List, inspect, and correct private registration information. Admin list accepts `demo=true` outside production. |
| `POST /pharmacy/organizations/{id}/branches` | Administrator or manager of an active branch in the active organization. Creates a pending branch with its submitted hours. |
| `GET /pharmacy/branches`, `GET /pharmacy/branches/{id}` | Authorized staff and managers see assigned active branches. Administrators may inspect pending or inactive records. Filter list with `organization_id`. Detail includes hours and coordinates. |
| `PUT /pharmacy/branches/{id}` | Assigned manager or administrator. Replace registration details. Material edits require review. |
| `PUT /pharmacy/branches/{id}/hours` | Assigned manager or administrator. Atomically replace local business hours using `{"hours":[...]}`. Monday is 0. Intervals must be non-overlapping and contained within one local day. An empty schedule clears hours. |
| `GET /pharmacy/branches/{id}/members`, `PUT /pharmacy/branches/{id}/members/{user_id}`, `DELETE /pharmacy/branches/{id}/members/{user_id}` | Managers and administrators list active assignments and grant or revoke staff access. Only administrators grant, modify, or revoke manager assignments. PUT requires `role` and `reason`. |
| `PATCH /admin/organizations/{id}/verification`, `PATCH /admin/branches/{id}/verification` | Administrator. Submit `status`, `reason`, and `expected_revision`. Approval also accepts a timezone-aware `revalidate_at`. Returns current internal review information. |
| `PATCH /admin/organizations/{id}/activation`, `PATCH /admin/branches/{id}/activation` | Administrator. Submit `active` and `reason`. |
| `GET /admin/organizations/{id}/verification-history` | Administrator. Page through organization and branch decisions, newest first. |
| `GET /public/branches`, `GET /public/branches/{public_id}` | Public read-only projection. Search by optional case-insensitive branch name substring `q`. Eligible results expose public UUID, name, address, optional phone, coordinates, and demo flag. Unknown or ineligible detail returns 404. |

### Additional portal contracts

For branch assignments and operating hours, use the onboarding contracts above. The branch workspace and inventory contracts below describe the implemented stock and reporting operations. Accounts are provisioned by the host operator.

Report writes use version 0 to create and the current positive version to update. Reload on HTTP 409. A manual report sends `tracking_enabled: false` and one of `IN_STOCK`, `LOW_STOCK`, `OUT_OF_STOCK`, or `UNCONFIRMED`. A tracked report sends `tracking_enabled: true` and a nonnegative integer quantity. Either can include `low_stock_threshold`.

## Administrator dashboard

Catalog administration requires an active platform administrator and a live, unrevoked session. The API reads the opaque `medicinemap_session` cookie and looks up its SHA-256 hex digest. Writes require the matching `X-CSRF-Token` (also stored as a SHA-256 hex digest) and an `Origin` in the configured origin allowlist. Configure `CORS_ORIGINS` for the deployed browser origin. The pharmacy portal uses the session endpoints above.

| Method and route | Behavior |
| --- | --- |
| `GET /admin/products` | Search using optional `q`; filter by `approval` (draft, approved, suspended), `listed`, `archived`, or exact `classification`. Supports `page` and `page_size`. |
| `GET /admin/products/{id}` | Read the internal record, public UUID, aliases, listing and review state, revision, reviewer, review time, and archive time. |
| `POST /admin/products` | Create an unlisted draft. Require generic name, strength, dosage form, active ingredients (text), and classification (text). Brand, manufacturer, and regulatory reference are optional. Publication fields in the request are rejected. Returns 201, or 409 for a duplicate normalized identity. |
| `PATCH /admin/products/{id}` | Send the metadata fields to change. Changes return the product to an unlisted draft. A different identity for a reviewed or stocked product requires a separate draft. |
| `PUT /admin/products/{id}/aliases` | Replace the search aliases with `{"aliases":["Example label"]}`. An empty array clears aliases. Accept up to 50 unique labels. Alias edits require fresh approval. |
| `PATCH /admin/products/{id}/approval` | Submit `expected_revision`, `listed`, and a review `reason`. If manufacturer or regulatory reference is present, the reviewer must also attest `verified_optional_fields: true`. Record the actor and UTC review time. A stale revision returns 409. |
| `POST /admin/products/{id}/archive` | Supply a reason. Archiving marks the product suspended, removes its listing, and preserves its references and history. Archived records are read-only. |
| `GET /admin/registrations` | Page through organization or branch registrations for review. |
| `PATCH /admin/branches/{id}/verification` | Apply a permitted verification decision with a revision and reason. |
| `GET /admin/audit` | Read and filter the administrative audit feed. |
 
Use an explicit reason for approval, verification, suspension, activation changes, and privileged membership revocations. For DELETE routes that require a reason, pass it in the protected `X-Change-Reason` header and exclude the header from request logs. Audit membership and visibility changes alongside inventory submissions. Field lengths, detailed admin filter shapes, and the OpenAPI examples are deliverables of the relevant implementation phases.

Public catalog reads require approval, explicit listing, an attributable review, and an active record. Search and suggestions apply the same gates. Default queries exclude demo data. In development or test, pass `demo=true` on public reads, admin list, or creation to select the separate demo collection. A demo administrator can manage only demo records. Production rejects demo access.

To manually verify, migrate the database and run the development seed on a fresh development database. Request `GET /api/v1/public/products?q=Fictional&demo=true&page_size=2`, then repeat without `demo=true`. To exercise the administrative workflow against a disposable database, run the catalog integration test using the [database runbook](../database/README.md). It provisions its own short-lived administrator session.

### Branch inventory operations

All paths below are relative to `/api/v1/pharmacy/branches/{branch_id}/reports`. Active staff or manager membership is required. Write operations also require origin and CSRF validation.

| Operation | Request |
| --- | --- |
| GET collection | Filter by effective `status` or boolean `stale`. Use `limit` (1�100, default 25) and `offset` for pagination. |
| PUT /{product_id} | Submit a complete stock observation for an approved internal product ID. The threshold is preserved when omitted. |
| PATCH /{product_id}/threshold | Send expected_version and low_stock_threshold. Preserves the confirmation time. |
| POST /{product_id}/reconfirm | Send expected_version to confirm the previous explicit observation. |
| POST /reconfirm | Send products containing 1�100 unique product_id and expected_version pairs. A conflict rolls back the entire selection. |
| GET /{product_id}/history | Read paginated private snapshots, newest first. |

## Public discovery (Phase 08)

All routes below are GET requests under `/api/v1`. UUIDs in this contract are public identifiers. Demo records require `demo=true` in a non-production environment. Collections return `items`, `page`, `page_size`, and `has_more`. Pages range from 1�100 and contain 1�50 items (default 20).

| Route | Inputs and behavior |
| --- | --- |
| /medicines | Required q (2�100 characters). Exact matches precede prefixes and partial matches across eligible products. |
| /medicines/autocomplete | Same product selection contract. Use a small page_size while typing. Each suggestion identifies one product, including strength and form. |
| /medicines/{id} | Exact public product; unavailable and ineligible identifiers return 404. |
| /pharmacies/nearby | Required latitude and longitude; optional radius_km and open_now. Returns eligible branches ordered by straight-line distance. |
| /pharmacies/{branch_id} | Public address, phone if published, coordinates, directions link, verification and schedule. |
| /availability | Required product_id; optional coordinate pair, radius_km, open_now, availability. Returns only branches with a report for that product. |

With coordinates, radius defaults to 10 km and accepts 0.1�50 km. Distance is spheroidal straight-line distance in meters, represented by `straight_line_distance_m`. Without coordinates this field is null. Directions links contain only the branch destination. Positive reports (IN_STOCK and LOW_STOCK) precede OUT_OF_STOCK, followed by UNCONFIRMED. Within each group, nearer branches precede more distant branches, then newer confirmations break ties. The freshness window and public verification gates apply on each query. Branch directory responses have null availability because no product was selected.

Schedules use Monday=0 through Sunday=6 in Asia/Manila. Closing time is exclusive. An earlier closing time indicates the following day. When no hours are published, open_now is null and neither opening filter matches. The API does not collect search history or store customer coordinates. Keep query strings out of proxy and analytics logs. The per-process discovery limit defaults to 120 requests per peer per minute and returns 429 when exceeded. Configure DISCOVERY_REQUESTS_PER_MINUTE for the deployment; deployments behind a shared proxy or with multiple workers should enforce a client-aware limit at the trusted edge.

## Customer website integration

GET /availability also accepts an optional public branch_id and sort=availability or distance. Distance sorting requires coordinates and applies before pagination. POST /pharmacies/{branch_id}/corrections accepts details_incorrect or availability_incorrect in the issue field. Availability corrections require product_id identifying an eligible product with inventory at that branch. Branch-only corrections require an eligible branch. Success returns 204. Demo isolation and the discovery rate limit apply. Corrections contain no free text, customer identity or location and do not change reported availability.

### Pharmacy dashboard

All workspace reads require an active session. Under `/pharmacy/branches/{branch_id}`, overview aggregates effective stock status and missing or expired confirmations across the full branch. Reports supports product text search with q. Activity lists private inventory snapshots with previous status, staff email and timestamp. Corrections lists customer accuracy reports for that branch. Activity and corrections accept limit and offset. Catalog searches approved products absent from current inventory with a minimum two-character q. Team lists assignments, including suspended ones, for authorized managers only.

PATCH team/{user_id} takes active and reason. Managers can change account activation only for a non-admin staff account assigned exclusively to their branch. Suspension revokes existing sessions. For shared accounts managers can suspend or restore just their branch assignment using the members endpoints. Only administrators grant manager membership. No changes to public response models or database migrations.

### Administrator dashboard

The administrator role is checked on every admin endpoint. The dashboard selects its dataset from the signed-in administrator. Development demo administrators operate on fictional records. Sign-in returns the destination workspace. Existing catalog and verification mutation contracts apply, including the revision check on approval.

| Route under /api/v1/admin | Behavior |
| --- | --- |
| GET /profile and /overview | Session identity and current policy; counts and stale percentage from the database. Active inventory counts approved products at active branches of active organizations. Staleness uses the configured inventory window. With no active inventory the percentage is null. Verified branch count uses the public eligibility view. |
| GET /registrations | Filter by kind (organizations or branches) and verification status, including effective expiration. Registration details and histories use the existing review endpoints. Organization history accepts branch_id or organization_only. |
| GET /accuracy-reports | Filter by branch_id, structured reason and report status. |
| PATCH /accuracy-reports/{id} | Send action reviewed, resolved, or request_reconfirmation. Requests target inventory reports and appear in branch Reports. Closed reports cannot be changed. |
| GET /users and PATCH /users/{id} | Search email using q and inspect branch assignments. The patch accepts only active. Suspension revokes existing sessions. Administrator accounts are protected from account-status changes here. |
| GET /audit | Filter exact action, actor_id, entity type and inclusive start/end dates in Philippine time. Returns timestamps, actor and resource identifiers, action and entity type. The projection excludes free-text reasons, account credentials and customer details. |

Collections use server-side page and page_size with has_more. Audit history is read-only in the dashboard. User, triage and verification changes are recorded in their mutation transaction.

### Phase 12 branch imports

All routes below are relative to /api/v1/pharmacy/branches/{branch_id}/imports. Active branch assignment is required; POST also requires session CSRF and trusted Origin. Upload raw bytes with Content-Type: text/csv. The service bounds the stream at 262144 bytes and parses up to 500 logical UTF-8 records after the exact header (UTF-8 BOM accepted). Spreadsheet exports use CSV quoting and neutralize formula prefixes.

| Method and path | Contract |
| --- | --- |
| GET /template | Download the CSV header. |
| GET /products?q= | Find up to 30 approved products in the branch dataset by generic/brand substring, minimum two characters. Returns internal catalog IDs. |
| POST /preview | Validate the entire file. Returns rows, row-specific errors and a receipt ID only if valid. Row 1 is the header. Structural errors return 422; size and row limits return 413. No stock changes. |
| POST /{receipt_id}/confirm | Send the same file after explicit confirmation. Only the previewing actor at the same branch can apply it. Changed observations, changed file or expired preview return 409. Returns created and updated counts. Reusing an applied receipt returns the original summary. |
| GET collection | List private import receipts with limit and offset, timestamps, actor and counts, newest first. |

Header: `product_id,tracking_enabled,status,quantity,low_stock_threshold`. The manual and tracked observation rules match the ordinary stock update API. A single transaction commits every stock/history update, the applied receipt and audit event. No uploaded file, filename or row contents are stored in the receipt.

### Structured accuracy corrections and analytics

The public branch corrections endpoint accepts availability_incorrect (requires product_id), incorrect_hours, incorrect_contact, incorrect_location and other_accuracy. The previous details_incorrect code remains accepted for compatibility. Unknown fields are rejected. The dedicated per-peer limit is six valid submission attempts per minute per process, in addition to the discovery limit. Matching open reports for the same target and reason are coalesced for ten minutes. Both new and coalesced submissions return 204. Behind shared proxies or across multiple workers enforce client-aware limits at the trusted edge.

GET /api/v1/pharmacy/branches/{branch_id}/analytics and GET /api/v1/admin/analytics return database-derived operational aggregates. Branch access and admin dataset partitioning apply. Fresh percentage is the proportion of eligible inventory rows with a nonexpired confirmation, or null for an empty denominator. Distribution uses effective status. The rolling seven-day count includes creates, edits, reconfirmations and imports recorded in inventory history. Active branches require both organization and branch to be active. Open and reviewed accuracy reports count as unresolved. No customer searches, individual customer breakdowns or location-based analytics are collected.

### Phase 13 contract updates

Discovery availability records include a nullable `expires_at` timestamp. Clients displaying a confirmed state should switch it to Unconfirmed at that instant, including while the page stays open. The API computes effective status on every query. Catalog approval and attributable review are required on both the discovery and legacy public inventory paths.

API writes have a 1 MiB body limit. CSV imports retain their smaller 256 KiB limit. Query strings are limited to 8 KiB. Legacy public reads share the discovery rate limit. An administrator must lift a platform suspension before a manager can reactivate the account.

## Pilot HTTPS contract

All browser calls use relative /api/v1 paths on the HTTPS frontend origin. Production requests receive an X-Request-ID header generated by the API. Monitoring uses the ID, UTC time, HTTP status and duration. The proxy may return its own error before the API generates an ID. OpenAPI and the development gallery are disabled on the pilot edge. The session cookie is Secure, HttpOnly and SameSite=Strict. The separate Secure CSRF cookie supplies the header for trusted-origin writes. Use [the deployment runbook](DEPLOYMENT.md) for probes and operator-only commands.

## Customer discovery upgrade

All paths use `/api/v1`. Existing discovery limits and development-only `demo=true` gates apply. Results contain public identifiers, effective status and timestamps. No private quantities or workforce identity are returned.

| Method and path | Contract |
| --- | --- |
| GET /medicines, /medicines/autocomplete, /public/products | Existing q token search plus optional literal strength and form substrings, each up to 80 characters |
| GET /public/products/suggestions | q and demo return spelling_suggestions from approved names and aliases |
| GET /pharmacies/nearby, /availability | Add always_open=true for continuous full-week coverage. Existing open_now, radius, sort and pagination rules remain. |
| POST /finder | JSON with product_ids (1-10 distinct public UUIDs), optional branch_id, complete_only, demo, paired latitude/longitude, radius_km (0.1-50 with origin), open_now, always_open, page (1-100), page_size (1-50). Returns a page of branches with observations containing product_id, availability, last_confirmed_at and expires_at. Absent products have no observation. |
| POST /customer/register, /customer/session | Email and password (12-256 characters), trusted Origin, rate limited. Issue separate eight-hour customer cookies and return 204. |
| GET /customer/profile | Private email, saved items, unread availability changes, channel settings and optional public push key |
| POST /customer/saved | Send branch_id for a favorite, product_ids for a list, or both with one product for a restock watch. Maximum 50 items per customer. A currently positive product cannot be watched. |
| DELETE /customer/saved/{item}, POST /customer/saved/{item}/read | Remove or dismiss only the caller's item |
| PATCH /customer/channels | Optional email boolean and push object with endpoint and keys (auth, p256dh). Use push null to clear. Demo delivery is disabled. |
| DELETE /customer/session, DELETE /customer/profile | Revoke current session or permanently delete the customer account and its owned data |

Customer routes take demo as a query flag. Session-bound writes require a trusted Origin and the `X-CSRF-Token` header matching the `mm_customer_csrf` cookie and server digest. `mm_customer` is HttpOnly and both cookies use Strict SameSite and Secure in production. Authenticated writes return 204. Errors use 401 for missing or expired sessions, 403 for failed authorization, 404 for unpublished selections, 409 for conflicts, 422 for invalid data and 429 for throttling. See [customer guide](CUSTOMER_UPGRADE.md) for timing, privacy and external integrations.


## Private pharmacy stock operations

All paths below are relative to `/api/v1/pharmacy/branches/{branch_id}`. Require an authenticated active member, the existing session, permitted origin and CSRF token for writes. Actions require adjustment rights unless limited to managers. API responses and local files are private. No public route exposes quantity, cost, staff or supplier details.

| Method and path | Request and result |
| --- | --- |
| GET /reports | Existing pagination, status, stale and q plus exact barcode, mode (all/manual/tracked/batched/low), sort (product/name/quantity/confirmed/updated/expiry/frequency/status) and descending. Returns live usable stock, reported and effective status, packaging, unit, category, next active expiry and update count. |
| POST /imports/preview and /imports/{id}/confirm | Same two-stage raw-body protocol for text/csv or application/vnd.openxmlformats-officedocument.spreadsheetml.sheet. Use the original five columns. Reject batch-managed overwrites. |
| GET /stock/summary | Branch status totals, freshness, expiring lot windows, pending operations and differences. |
| POST /stock/settings | Manager submits product_id, expected_version, unit, safety_stock and optional barcode, factor and packaging. |
| POST /stock/adjust | items array of 1 to 100 distinct products. Each item has product_id, expected_version, amount, reason, kind and optional reference, barcode, batch_id or batch. Kinds are add, deduct, outgoing, delivery, damaged, expired, return, correction and opening. decrease applies to return or correction. Barcode amounts count packages. Batch fields are lot, expiry, received_on and optional manufactured, supplier_id and manager-verified verified_unit_cost. |
| POST /stock/batches/{batch} | Manager sends product_id, expected_version, state and reason. Active, quarantined, recalled and damaged dispositions are selectable. Expired and depleted are derived. |
| POST /stock/reverse/{movement} | Manager sends expected_version and reason. Preserves the original. |
| GET and POST /stock/suppliers | Read supplier profiles or manager save with optional id, name, contact, lead_days, active and products to link. |
| GET /stock/destinations | Other active branches in the same organization. |
| GET and POST /stock/documents | List by kind (order, transfer, count), pending, supplier_id, limit and offset. Create a draft with a unique id, kind, items of product_id, expected_version, quantity and optional batch_id. Orders require supplier_id and expected date. Transfers require destination. Counts may begin empty. |
| POST /stock/documents/{doc} | Send a unique action id with action count (item), approve, dispatch, receive (line_id, quantity, expected_received, optional batch or reason) or cancel (reason). Approve and cancel require managers. Only the destination records an incoming transfer. |
| POST /stock/permissions/{user} | Manager sets can_adjust for an active staff assignment at this branch. |
| GET /stock/reports/{report} | inventory, movements, batches, reorder, fast, slow, low, stockouts, period, freshness, losses, discrepancies, deliveries, orders, counts or transfers. format=json/csv/xlsx. JSON limit 1 to 100 and offset up to 100000. Date ranges accept start/end in YYYY-MM-DD and period=day/week/month. Optional q for movements or inventory, product for batches or movements, bucket=all/active/expired/7/30/60/90 for expiry and doc for a specific document. |

All document and action IDs are client-generated UUIDs. Do not replay a write with a new ID after a network failure. Refresh the record and verify its history first. Invalid data is rejected, inaccessible objects return 403 or 404, and stale versions, duplicate requests or invalid transitions return a conflict. See the [operating guide](PHARMACY_INVENTORY.md) for limits, effective dates and formulas.

## Administrator controls and foreground refresh (0014_control)

Paths below are relative to `/api/v1`. All admin routes require an active administrator session. All workforce mutations require the trusted Origin and session-bound X-CSRF-Token. The server selects the operator dataset. Use the existing catalog demo flag for the demo catalog. Paginated administration lists return items, page, page_size and has_more. The maximum page size is 50. Conflicts require refetch and review.

| Method and path | Contract |
| --- | --- |
| GET /platform?demo=false | Active public notices, enabled area names and coordinates, maintenance, location_enabled and reports_enabled. Demo is unavailable in production. |
| GET /workspace/notices | Signed-in dashboard notices by role, maintenance and default threshold. |
| GET /admin/overview | Organization, branch, review, expiry reminder, approved product, active stock, stale percentage, workforce, customer and open report counts. Null stale percentage means no denominator. |
| GET /admin/trends | Optional start and end dates, inclusive Manila dates, 1–93 days through today. Default is 14 days. Returns daily workspace audit actions, inventory changes and reviews. |
| GET /admin/registrations | Filter by kind, name q and status, including due for current approvals expiring in 30 days. |
| PATCH /admin/{kind}/{id}/license | kind is organizations or branches. Send license_reference, expected_revision and reason. Material changes invalidate approval. The existing activation and verification actions remain independent. |
| GET or POST /admin/{kind}/{id}/evidence | List file metadata and assessments or post raw PNG or JPEG with a label query parameter. Maximum 1 MiB, single frame, six megapixels. No public download. |
| GET /admin/evidence/{id} | Authorized, audited image/jpeg response with no-store and same-origin resource policy. |
| POST /admin/evidence/{id}/reviews | outcome accepted or insufficient and note of 1–200 characters. No automatic approval. |
| GET or POST /admin/products/{id}/barcodes | List active catalog codes or assign code, packaging, unit, positive integer factor, expected_revision and reason. PATCH the same path plus /{code_id} with revision and reason to retire. |
| PATCH /admin/products/{id}/recall | active, expected_revision and reason. A hold suspends and unlists the product. Release requires fresh approval. |
| GET /admin/products/{id}/history | Paged revision snapshots including the active barcode set. Edit, alias and archive requests also accept expected_revision. The dashboard supplies it. |
| GET /admin/coverage | mode all, verified, pending, suspended, expired, active, stale or unresolved. Optional q, supported location UUID and radius of 1–250 km. Paged branch indicators and management links. |
| GET /admin/demand | Up to 500 fixed half-degree branch cells, each containing center coordinates and a count band. Suppress fewer than ten distinct customers with undismissed, undelivered single-product branch watches. No medicine, GPS, location trace or customer identifiers. |
| GET /admin/investigators | Active administrators in the same partition. |
| GET /admin/accuracy-reports | Additional branch name q and priority normal, high or urgent alongside branch_id, reason and status. |
| PATCH /admin/accuracy-reports/{id} | investigate requires priority, assignee_id or null, note up to 600 characters, expected_revision. Also supports reviewed, resolved, dismissed and request_reconfirmation. GET the /history suffix for the paged timeline. |
| GET or PATCH /admin/policy | Read policy, revision and locations. Update with expected_revision, reason, freshness_hours 1–8760, threshold 0–1000000 and booleans maintenance, alerts_enabled, reports_enabled and location_enabled. |
| POST /admin/locations | Supply name, latitude, longitude and active. Include existing id to change its activation state. |
| GET or POST /admin/notices | List notices or send title, message, audience public/pharmacy/admin/all, kind announcement/maintenance, starts_at and ends_at with explicit offsets. PATCH /admin/notices/{id} to withdraw. |
| GET /admin/system | Database readiness, last alert job, failures, delivery configuration, waiting and delivered watch counts and process-local HTTP server errors. No credentials, raw logs or traces. |

Public discovery, active stock views, watch profiles and key dashboard indicators use authenticated or public HTTP reads as appropriate. Background refetch normally occurs every 15 seconds for active views. Availability expires at the supplied expires_at boundary even between reads. No event payload exposes staff or quantities. Maintenance returns 503 on paused paths. Administrators, status notices, health checks and sign-out remain accessible. Platform reads have a separate process-local limit of 90 per minute per client bucket. Evidence uploads allow 20 per minute per bucket. Existing discovery, authentication, correction, registration and proxy limits remain in place.
