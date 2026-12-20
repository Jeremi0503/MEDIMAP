# Known limits and launch gates

## Before real use

- Docker was unavailable on the test machine. Build and scan the actual images, exercise both Compose configurations, pilot HTTPS, CSP and forwarding, migration grants, restore, rollback and monitoring on a staging runner. Hosted GitHub Actions and live TLS were not exercised here.
- Approve the operator identity, pharmacy participation, support details, privacy and terms, data retention, customer erasure, application logging and backup handling. Private evidence is normalized and access-controlled. The app cannot detect personal details visible in images, authenticate a license, conduct malware analysis or decide retention. Establish a reviewed deletion and incident procedure before collecting real evidence.
- Verify supported browsers and real phones. Chromium emulation cannot establish actual installation prompts, OS splash layout, camera focus and decoding, locked-screen behavior, push permission delivery, road accuracy or accessibility for screen-reader users. Location and camera use are foreground-only. No offline inventory, offline work queue or background navigation is offered.
- Select approved routing and tile providers, test CSP and egress, and configure the verified-recipient relay and job schedule before offering external alerts. A successful job means the relay accepted messages. It cannot prove receipt. Review retries and idempotency with the provider. A failing batch can delay later watches.
- Validate realistic data sizes, shared-IP request limits, concurrency and slow mobile connections. The local timings cover five fictional branches. The worker error count resets on process restart. Job status covers the last recorded alert run only. Monitor crashes, delivery backlog and missed schedules externally.

## Operator expectations

- Updates normally arrive within a foreground polling cycle. Network loss or background throttling can delay them. A stale report becomes Unconfirmed locally by deadline. If interrupted, recover and verify the current version before repeating any write. A disconnected page can lose unsaved edits.
- Saved restock interest is a coarse, suppressed proxy for demand. Its layer may be empty. It excludes individual searches and customer movement. Branch markers are paged. Only the current results page is plotted. The aggregate layer is independent of filters.
- Earlier edits cannot be reconstructed from revision snapshots created after the upgrade. Earlier audit and verification records remain available. Expiration reminders are in the dashboard. Monitoring flags and reports never suspend a pharmacy automatically.
- Raising the freshness window may reclassify older observations. Change it only under a reviewed policy. Changing the default threshold affects new records. Dashboard maintenance mode leaves admin access available and is insufficient by itself for a database outage.
- External payments, subscriptions, diagnosis and dispensing are outside this release. No public deployment or real-data migration was performed. See the [deployment checklist](DEPLOYMENT_GUIDE.md).
