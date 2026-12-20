# Decisions

## Confirmed by the project brief

| ID | Decision |
| --- | --- |
| D-01 | Ship public customer, pharmacy, and administrator interfaces using the specified technology stack and a modular monolith. |
| D-02 | Restrict public discovery to approved products and verified pharmacy branches. Keep stock quantities private and derive Unconfirmed when reports become stale. |
| D-03 | Keep commercial and clinical workflows outside the MVP. Clearly label fictional demo branches. |
| D-04 | Store timestamps in UTC and display Philippine local time where useful. Enforce permissions on the backend. |

## Proposed planning defaults

These choices make the proposed contracts concrete. Revisit them in the indicated phase if pilot needs differ.

| ID | Default | Rationale and review point |
| --- | --- | --- |
| D-05 | Philippine pilot, anonymous customer access, optional one-time location. | Supports discovery with minimal data collection. Confirm pilot coverage before Phase 5. |
| D-06 | One React app and one same-origin FastAPI service, opaque session cookies, and explicit branch assignments for staff. | Simplifies deployment and gives immediate scoped access checks. Confirm identity details in Phase 2. |
| D-07 | Phase 2 adds optional private quantities and per-branch/product low-stock thresholds. Public reports use explicit availability and become Unconfirmed at 24 hours. | Supports private stock tracking and public discovery. Validate the freshness window with pilot pharmacies before Phase 4. |
| D-08 | Page size 20 by default, maximum 50, maximum page 100. With coordinates, use a 10 km default radius and a 50 km cap. | Bounds discovery work and keeps search usable without location. Review with realistic data in Phase 5. |
| D-09 | Use generic and brand names, strength, and dosage form for initial product identity. Use stable public IDs for products and branches. | Allows exact product discovery and keeps private identifiers separate. Confirm regional catalog variations in Phase 3. |
| D-10 | Use WCAG 2.2 AA as the accessibility target, and keep a keyboard-operable list alongside the map. | Supports discovery across devices and map availability. Review during feature work and pilot verification. |

## Open decisions

| ID | Decision needed | Resolve by |
| --- | --- | --- |
| O-01 | Confirm pilot geography, participating pharmacies, supported display languages, and catalog coverage. | Before Phase 5 |
| O-02 | Select identity and email providers or local credential handling. Define invitation expiry, account recovery, admin MFA, session lifetime, and initial admin provisioning. | Before Phase 2 |
| O-03 | Define catalog source, inclusion criteria, review ownership, and handling of restricted products. | Before Phase 3 |
| O-04 | Define pharmacy eligibility, required verification evidence, handling of material changes, and support ownership. | Before Phase 3 |
| O-05 | Select geocoding approach, tile provider, attribution, and privacy handling. Decide how administrators obtain and verify branch coordinates. | Geocoding before Phase 3, tiles before Phase 5 |
| O-06 | Confirm hosting and regions, retention and deletion policy, privacy notices, operational obligations, and legal review for the launch market. | Before pilot launch |
| O-07 | Agree on pilot load profile, latency and availability targets, alert ownership, and recovery objectives. | Before Phase 6 verification |

The project proposal PDF was unavailable during planning. Compare it with the baseline if it becomes available and record any resulting scope changes here.

## Phase 14 pilot decisions

Use operator-managed certificates, a same-origin HTTPS proxy, one API instance and a dedicated PostgreSQL 18/PostGIS 3.7 database. Keep the operator credential outside the running API. Use an interactive first-admin bootstrap, followed by individually provisioned staff accounts and branch assignments. Keep operational logging local and allowlisted. The default post-session retention grace is seven days, pending approval. External hosting, certificate and secret custody, admin recovery/MFA policy, long-term records retention, recovery objectives, on-call delivery, tile rights, privacy/terms approval and launch authorization remain with the pilot owner. See the [release gate](PILOT_CHECKLIST.md).

## Customer upgrade, 2026-12-20

Keep the existing React and Leaflet application. Use separate OSRM datasets for travel modes and an optional duration table request to avoid sending locations by default. Compare within one page and offer a greedy multi-stop preview only when current positives cover the whole list. No optimization or traffic guarantee is implied. Keep personal lists explicitly opt-in with separate credentials, revocable sessions and self-service deletion. Require a verified-recipient relay for external alerts. Translation review, pilot routing rights, relay operation, account recovery and retention remain open.


## Branch stock operations

Preserve existing manual observations and legacy counts. Batch conversion requires a manager-confirmed single opening lot or a zero balance before receiving new lots. Mixed legacy balances require reconciliation. A batch expires at the start of the printed expiry date in Manila. Keep barcodes branch-specific and conversions explicit. Confirm this expiry convention and the exact unit labels with pilot operators.

One transfer covers one product and, where applicable, one source lot. Destination staff post a single final receipt. Discrepancies remain visible for investigation. Stocktaking and purchase orders allow multiple lines. Managers can approve drafts in their own branch, including ones they created. No two-person approval policy was assumed. Notifications are in-app. Forecasts use declared outgoing movements only. The minimum history, fastest active supplier and seven-day replenishment buffer are pilot assumptions documented in [the inventory guide](PHARMACY_INVENTORY.md).

## Administrator and mobile release

- Use authorized foreground polling and local expiry clocks to avoid a second permissions and delivery system. For this pilot, 15 seconds is a target cadence and can be delayed by connectivity and browser scheduling.
- Use expiring, audience-scoped notices separately from maintenance enforcement. Store policy overrides per dataset. Keep external services optional and subscriptions inactive.
- Record private evidence only through an authorized operator, limited to normalized images. Await approved retention and deletion controls before collecting real evidence.
- Use coarse selected-branch restock watches for area interest. Suppress cells below ten distinct customers and prohibit arbitrary breakdowns and individual search or GPS history. Keep reliability indicators separate and avoid automatic sanctions.
- Keep offline access limited to a status page and icons. Require explicit location, camera, notification and update actions. External relay delivery and physical installation remain staging checks.
