# Administrator pilot guide

Sign in on the approved HTTPS origin with a named operator-provisioned administrator account. Bootstrap and host recovery require a separate trusted deployment operator. Ordinary dashboard actions cannot grant platform administrator status.

| Task | Procedure and outcome |
| --- | --- |
| Review a pharmacy | Find the pending organization in Pharmacy verification. Independently verify representative authority, business details and license reference. Start review, record the basis and deadline, approve the organization, then review each branch. Rejection and suspension require a reason. Check history and verify public visibility after a decision. Explain that review is internal to MedicineMap. |
| Assign access | Confirm identity and branch authority. Locate the account and its assignments in Users. An administrator can assign a manager using the authenticated `PUT /api/v1/pharmacy/branches/{branch_id}/members/{user_id}` contract with role and reason. The request requires the session, exact Origin and CSRF header. Managers can then assign existing staff at their own branch. Revoke departing staff and use Users to suspend a compromised account. Only administrators can clear a platform hold. |
| Review catalog | Check name, ingredients, strength, form, classification, duplicates and references. Keep different strengths/forms separate. Manage aliases as spelling/name matches. Review eligibility before approving public listing. Archive withdrawn records and check the public finder. |
| Triage corrections | Filter Accuracy reports by branch, reason or status. Review, request pharmacy reconfirmation or resolve after verification. Check the resulting audit event. Only an explicit pharmacy stock observation updates the inventory. |
| Monitor and escalate | Check stale percentage, pending reviews, unresolved reports and recent changes. Review Audit logs by actor, entity and date. History is append-only. Escalate unexplained access or stock changes to the pilot owner and preserve the affected time range and request IDs. |

Do not put personal or medical details into decision reasons. Confirm the revalidation schedule and reviewer coverage before adding a participating branch. See the [verification state transitions](PHARMACY_ONBOARDING.md) and [operational recovery procedures](DEPLOYMENT.md).
