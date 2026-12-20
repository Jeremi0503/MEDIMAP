# Database design

Alembic revision `0002_core_schema` follows the foundation PostGIS revision. Each of the thirteen tables has a database-generated UUID primary key and a timezone-aware creation timestamp. SQLAlchemy connections use UTC. Branch and product public UUIDs are distinct from internal keys.

## Entity relationships

```mermaid
erDiagram
    users ||--o{ auth_sessions : owns
    users ||--o{ branch_memberships : holds
    pharmacies ||--o{ pharmacy_branches : operates
    pharmacy_branches ||--o{ branch_memberships : authorizes
    pharmacies ||--o{ pharmacy_verifications : reviewed
    pharmacy_branches o|--o{ pharmacy_verifications : reviewed
    users ||--o{ pharmacy_verifications : reviews
    pharmacy_branches ||--o{ business_hours : opens
    medicine_catalog ||--o{ medicine_aliases : includes
    medicine_catalog ||--o{ branch_inventory : stocked
    pharmacy_branches ||--o{ branch_inventory : reports
    users ||--o{ branch_inventory : observes
    branch_inventory ||--o{ inventory_history : snapshots
    users ||--o{ inventory_history : reported
    branch_inventory ||--o{ accuracy_reports : receives
    users o|--o{ audit_logs : acts
```

Sessions store token and CSRF digests and expiration and revocation times. Branch memberships grant a staff or manager role per user and branch. The demo manager has five assignments. Platform administration is an account flag. Verification decisions identify the reviewer and organization, with an optional branch constrained to that organization. Future governance writes should update the current state and insert the corresponding decision within one transaction.

Branch locations use `geography(Point,4326)` with a GiST index. Business hours use Philippine local wall time and Monday = 0 through Sunday = 6. Each row represents one opening interval within a day. Catalog identity uses trimmed case-insensitive generic name, brand, strength, and form. Alias records belong to one product. Accuracy reports reference the applicable inventory record and use structured categories without customer identity.

## Report writes and freshness

Revision `0004_pharmacy_review` adds private representative, contact, and reference fields and current decision metadata. Each review decision snapshots its reference and revalidation deadline in `pharmacy_verifications`. The `public_pharmacy_branches` view gates both directory reads and the existing public inventory projection. Legacy verified records require attributable time-bound review to regain visibility. Downgrade removes the new private columns and returns active review states and earlier approvals to pending. The extended PostgreSQL enum labels remain available for retained historical decisions.

Revision `0003_catalog_review` adds active ingredients, classification, optional manufacturer and regulatory reference, review attribution, archive time, and a revision counter to the catalog. The migration enables `pg_trgm` and creates GIN indexes for generic names, brands, and aliases. Historical approvals from the earlier schema return to unlisted drafts because that schema lacked reviewer attribution. Product UUIDs and inventory references are preserved. Downgrading removes the new review metadata and keeps the shared extension installed. Consult the [catalog API contract](API_SPECIFICATION.md#public-discovery) for review and search behavior.

Each branch and product pair has at most one current observation. Private fields include optional quantity and a nonnegative low-stock threshold per pair. Tracked observations derive status from quantity and threshold. Manual observations use the reported status. The `public_inventory` view projects public IDs, report time, demo labeling, and derived availability. Both the branch and its organization must be active and verified, and the product must be approved and listed. At the configured freshness boundary (24 hours by default) the view returns `unconfirmed`. Pairs without reports have no rows.

Database triggers snapshot each inventory insert or update and append an audit event within the same transaction. History retains the observation time and the time the snapshot was recorded. Inventory identity is immutable. Historical rows, verification decisions, and audit events reject updates, deletes, and truncation. Foreign keys restrict parent deletion. Routine operations should revoke, suspend, or deactivate records. Downgrading the core migration removes its tables and data and retains the shared PostGIS extension.

Request handlers can depend on `app.db.session.get_session`. It closes the request session and rolls back uncommitted work. Write services own the commit boundary. Expose the public projection through dedicated response models in the discovery phase. See the [database runbook](../database/README.md) for the development fixture and verification commands.

Revision `0005_inventory` stores tracking mode, update source, and record version. Existing observations retain their original timestamp and manual status. Earlier history has no inferred version. Explicitly tracked zero quantity is out of stock, positive quantity up to the threshold is low stock, and larger quantity is in stock. A before-update trigger advances the version and an after-write trigger snapshots the change and writes its audit entry in the same transaction. Application sessions configure the database freshness function via `INVENTORY_FRESHNESS_HOURS` (default 24). Missing timestamps and timestamps at or beyond expiry return Unconfirmed. Threshold changes do not extend freshness.

Revision `0006_discovery` allows overnight schedules, adds a product-first inventory index, and evaluates published intervals against Manila local time. A GiST geography index supports radius filtering with ST_DWithin. ST_Distance returns spheroidal meters. Downgrading requires resolving overnight schedules first because the previous constraint rejects them.

Revision 0007_branch_corrections allows each accuracy report to target either an inventory record or a branch. Historical inventory reports retain their existing reference. A check constraint requires exactly one target. Downgrade requires resolving retained branch-only reports before restoring the old inventory requirement.

Revision 0008_report_triage extends accuracy_state with resolved and adds a nullable UTC reconfirmation_requested_at on accuracy_reports. A request changes report metadata and appends an audit event. It does not update branch_inventory or its history. Downgrade refuses to discard recorded requests or resolutions.

Revision 0009_productivity adds structured accuracy reasons and inventory_imports receipts. Receipts reference a branch and actor, store a digest binding file bytes and observed stock/catalog versions, and record counts and application time. History and audit writes share the inventory transaction. Historical receipts and newly categorized reports must be preserved before downgrade. No search event table is introduced.

Revision `0010_catalog_visibility` tightens the public inventory view to require attributable review, approval, public listing eligibility and an unarchived catalog record. Revision `0011_platform_suspension` adds a platform hold to users and prevents a held account from being active. It backfills inactive accounts whose latest recorded platform decision was suspension. Downgrade requires resolving outstanding holds.

## Pilot database lifecycle

The limited pilot uses PostgreSQL 18 with PostGIS 3.x (Compose image line 3.7), pg_trgm and schema head 0014_control. PostgreSQL initializes the restricted login with database/pilot-init.sh. The migration owner applies reviewed runtime grants from database/pilot-grants.sql after upgrades and restores. Workforce account creation is an interactive operator action. Ended sessions have configurable, operator-scheduled pruning. Operational history is preserved. See [backup, restore and validation](DATABASE_OPERATIONS.md).

## Optional customer data

Revision `0012_customer` follows `0011_platform_suspension`. It creates three UUID tables without changing operational stock, catalog, audit or workforce records.

```mermaid
erDiagram
  customers ||--o{ customer_sessions : authenticates
  customers ||--o{ customer_saved : owns
  pharmacy_branches o|--o{ customer_saved : "public branch reference"
  customer_saved }o..o{ medicine_catalog : "public IDs validated by application"
```

The customer namespace is unique on normalized email and demo scope. Sessions hold only token and CSRF digests with UTC expiry. The optional subscription is private JSON. Saved items contain an optional public branch UUID and a sorted array of up to ten distinct public product UUIDs. The array is validated in application code and resolved again under current publication rules. Missing entries stay removable. A PostgreSQL 15+ NULLS NOT DISTINCT uniqueness constraint prevents duplicate lists and watches. Only customer-owned preferences and sessions cascade on account deletion. A populated customer table blocks downgrade. Private backups and restore retention need operator approval.


## Pharmacy stock revision 0013_stock

The additive revision follows 0012_customer. The operational module uses bound SQL and database views alongside the existing mapped inventory, membership and immutable history entities. Stock units start unset, safety stock starts at zero and existing adjustment rights are retained. No demo facts are added. See the [migration checklist](PHARMACY_INVENTORY.md).

```mermaid
erDiagram
  pharmacy_branches ||--o{ suppliers : uses
  suppliers ||--o{ supply_links : offers
  branch_inventory ||--o{ supply_links : sources
  branch_inventory ||--o{ stock_codes : packages
  branch_inventory ||--o{ stock_batches : receives
  suppliers o|--o{ stock_batches : supplies
  branch_inventory ||--o{ stock_movements : records
  stock_batches o|--o{ stock_movements : identifies
  users ||--o{ stock_movements : posts
  pharmacy_branches ||--o{ stock_documents : originates
  pharmacy_branches o|--o{ stock_documents : receives
  suppliers o|--o{ stock_documents : fulfills
  stock_documents ||--o{ stock_events : tracks
  stock_documents ||--o{ stock_lines : contains
  branch_inventory ||--o{ stock_lines : identifies
  stock_batches o|--o{ stock_lines : selects
```

Composite foreign keys preserve the branch and inventory associations. Private lot_balances and stock_balances views compute expiry and usable quantity at statement time. branch_inventory.quantity is a write-time snapshot for a batched product. Use stock_balances.usable and stock_balances.observed for current reads, then apply inventory_status with the configured freshness window. The public view retains its narrow projection and approval gates. Changes to quantity history and stock_events/stock_movements are append-only. A trigger captures traditional reports, reconfirmations and sheet observations. The stock service records explicit deltas per allocation. The versioned observation, movement and document event share a transaction. An indexed reversal reference allows a single compensating posting per eligible line. Indexes cover FEFO order, alert dates, branch movement feeds, documents, event history and versioned daily history lookups.

## Revision 0014_control

- `platform_policies` has one revisioned row per dataset. Null freshness inherits the application setting. `supported_locations` adds active search shortcuts. `notices` references the author and has an audience and bounded display interval.
- `verification_files` references an organization, an optional matching branch and an uploader. Normalized JPEG bytes remain private. `file_reviews` appends assessments. Evidence cannot change the verification state by itself.
- `medicine_catalog.recalled_at` requires suspension and an unlisted product while set. `catalog_barcodes` has a unique active code per dataset. The `branch_codes` view combines matching base units with existing local packages. Point assignments in the two registries share a transaction advisory lock per code. `product_history` stores one JSON snapshot per changed revision.
- `accuracy_reports` gains priority, assignment and revision. `report_history` records actions and snapshots of the assignment, priority and optional note. `job_runs` stores aggregate outcomes. History, assessments and job rows have mutation guards. The runtime role has append-only access to those records.
- Indexes cover review deadlines, case queues, evidence and review timelines, catalog codes, activity, watch aggregation and worker health. No customer GPS or search history table was introduced.

Apply the [controlled upgrade](DEPLOYMENT_GUIDE.md) and refresh grants. The migration leaves existing observations and history untouched. Product and report snapshots start with new actions. It does not synthesize earlier revisions. Populated control tables block destructive downgrade.
