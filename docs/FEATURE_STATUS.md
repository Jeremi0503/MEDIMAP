# Feature status · administrator and mobile release

| Area | Status | Scope and limits |
| --- | --- | --- |
| Central administration | Implemented locally | Fourteen routes, live counts, date-filtered activity, drill-downs, role checks and read-only audit listings. Customer registrations contribute only a count. |
| Verification | Implemented locally | Branch and organization decisions, independent activation, review deadlines and 30-day queue, license corrections, redacted private evidence and append-only assessments. Manual review, without government certification. |
| Catalog | Implemented locally | Draft editing, aliases, classification, duplicate gates, approval, archiving, central packages and recall/release. Revision snapshots start with changes under the new schema. |
| Inventory monitoring and map | Implemented locally | Paged branch indicators, status and area filters, marker links, list fallback and optional coarse restock demand. Suppressed below ten distinct watchers. |
| Reports | Implemented locally | Priority, administrator assignment, private notes, history, reconfirmation, review, dismissal and resolution. No automatic stock changes or sanctions. |
| Synchronization | Implemented locally | Foreground polling, invalidation after writes, reconnection, clock-based expiry and per-watch delivery keys. Polling introduces a delay and stops when inactive. |
| Platform management | Implemented locally | Audience-specific timed communications, maintenance switch, policy flags, threshold defaults, location shortcuts and worker-local health summaries. |
| Installable web app | Implemented, device verification pending | Manifest, icons, splash colors, install help, versioned update prompt and offline-only fallback. Chromium installability and offline recovery checked. |
| Optional integrations | Configuration dependent | Road routes, camera decoding, web push and email require supported devices or providers. External delivery requires an approved relay and scheduler. |
| Subscriptions | Design only | The policy boundary can accept future organization entitlements. No plans are assigned, no payment processing is active. |
| Deployment | Pending staging | Local builds and database checks passed. Container, operational, device and governance gates remain. |

See the [test evidence](FINAL_TEST_REPORT.md), [remaining issues](KNOWN_ISSUES.md), [customer](USER_GUIDE.md), [pharmacy](PHARMACY_GUIDE.md), [administrator](ADMIN_GUIDE.md) and [deployment](DEPLOYMENT_GUIDE.md) guides.
