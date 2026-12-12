# Limited pilot release gate

**Current decision: hold public launch.** All items below require an assigned owner, date, outcome and evidence in the private release record. A check on fictional data gives no permission to enter real records.

- [ ] **Product owner:** define pilot branches, scope, hours of support, fallback contact and success/stop criteria. Obtain explicit permission for real records, public ingress and any costs separately.
- [ ] **Privacy and legal reviewers:** review the draft pages at `/privacy` and `/terms`. Finalize operator identity, support and privacy contacts, actual infrastructure and map recipients, retention periods, participant agreement, rights requests and incident handling. Approve notices before publication.
- [ ] **Release operator:** run hosted CI for the release, build and scan both production images and the database image, record immutable digests, test Compose HTTPS using a trusted certificate and run the same-origin cookie/CSRF and readiness checks in staging. Keep the prior release and recovery point.
- [ ] **Database owner:** verify PostgreSQL/PostGIS, migration head, runtime permissions, zero demo records, protected backups, a timed restore and a rollback rehearsal. Agree on recovery objectives and reconcile any observations made after the recovery point.
- [ ] **Operations owner:** restrict host/ingress, protect and rotate keys, schedule renewal and session cleanup, connect sanitized monitoring to a staffed destination and demonstrate alert delivery. Review all upstream logs, including backups and map-provider privacy. Agree on administrator access, recovery and incident escalation.
- [ ] **QA/accessibility owner:** run a representative pilot workload plus a screen-reader and real-device browser walkthrough. Test public visibility withdrawal, expired observations, phone/directions, portal authorization, reporting and list fallback. Record any accepted limitations.
- [ ] **Review lead:** train reviewers on manual license/reference checks. Name who reviews pending submissions and impending revalidations. Only list individually approved active organizations and branches.
- [ ] **Branch manager:** verify authority and public contact information, coordinates, Philippine hours and assigned staff. Train staff on exact product/strength/form selection, reconfirmation, CSV previews and report handling. Confirm only observations actually made.
- [ ] **Pilot owner:** review evidence and unresolved risks, authorize the intended release and access scope in writing, then record the first post-release health, search and branch checks.

Use the [deployment runbook](DEPLOYMENT.md), [pharmacy guide](PHARMACY_GUIDE.md), [administrator guide](ADMIN_GUIDE.md) and [troubleshooting guide](TROUBLESHOOTING.md).
