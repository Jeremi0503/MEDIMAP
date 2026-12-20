# Pharmacy onboarding and internal review

MedicineMap verification is an internal decision about participation in its directory. The public directory presents branch contact and location details. Government certification and regulatory determinations belong to the issuing authorities.

## Register and review

1. Submit the legal or business name, authorized representative, private contact email and number, and organization license reference. Include 1–25 branches, each with its own license reference, complete business address, coordinates, optional public phone number, and local operating hours. Submission creates all records atomically as pending. Keep the receipt IDs for correspondence.
2. An authorized administrator locates the application in the private organization list, reads its branch details, and starts review using the current revision. Confirm the representative's authority through an independently obtained business contact. Manually compare the name, reference, covered location, and validity period against reliable issuing-source information. Confirm the address and map coordinates correspond to the submitted branch.
3. Record a concise decision reason and the basis of the check. If evidence is insufficient, reject the application and explain what must be corrected. Public registration accepts text references only. An administrator may separately record and assess redacted private evidence under the [administrator procedure](ADMIN_GUIDE.md). Review remains manual. Keep sensitive evidence and personal details out of audit reasons.
4. Approve the organization, then approve each reviewed branch independently. Use a UTC revalidation deadline no later than the evidence validity date or the configured internal review window. The API defaults to the configured window when the reviewer omits the deadline. Set `VERIFICATION_VALID_DAYS` for new approvals (default 365, allowed range 1–3650). Existing deadlines are stored with the decision.
5. An administrator may grant an existing account a branch manager assignment after confirming authority. Submission of a contact email or possession of a receipt grants no membership. A manager may assign staff at their own branch and propose a new pending branch within an organization where they manage an active branch. This gives them management access to the new branch only.

## State transitions

| Action | Allowed starting states | Effect |
| --- | --- | --- |
| Start or reopen review | Pending, rejected, suspended, expired, verified | Moves the subject under review and withdraws listing eligibility during review. |
| Approve | Under review | Requires an active subject, a recorded license reference, complete organization contact information, and a valid deadline. A branch also requires a currently approved active organization. |
| Reject | Under review | Records the reason and keeps the subject private. |
| Suspend | Verified or under review | Withdraws listing eligibility immediately and records the decision. |
| Record expiry | Stored verified status whose deadline has passed or is missing | Records an explicit expiry history entry. The directory already treats the verification as expired. |

Every administrator decision uses `expected_revision`, stores the actor and time, and appends an immutable history record with the reference and revalidation date. A stale revision returns HTTP 409. Material registration edits invalidate a verified or in-review record. Correcting a rejected or suspended application leaves its disposition intact until an administrator reopens review. Updating operating hours leaves the verification state intact. Administrative activation is a separate, audited gate.

The directory and inventory require an active, verified organization **and** an active, verified branch. Both must have reviewer attribution, a license reference, and a deadline strictly in the future. Expiry takes effect at read time without a scheduler. Earlier registrations with missing verification metadata require review before they can appear. Demo branch reads require an explicit non-production demo query.

## Manual API check

From the local Swagger UI, submit the following fictional payload to `POST /api/v1/pharmacy/registrations` on a disposable development database.

```json
{
  "name": "Example Lantern Group",
  "representative": "Example Representative",
  "contact_email": "office@example.invalid",
  "contact_number": "0000000000",
  "license_reference": "EXAMPLE-ORG",
  "branches": [{
    "name": "Example Lantern Branch",
    "address": "12 Fictional Lane, Example City, Example Province",
    "license_reference": "EXAMPLE-BRANCH",
    "longitude": 121.01,
    "latitude": 14.61,
    "hours": [{"weekday": 0, "opens_at": "08:00", "closes_at": "17:00"}]
  }]
}
```

Confirm the receipt says `pending` and that `GET /api/v1/public/branches?q=Lantern` omits the new branch. To exercise the full private workflow, run the [database integration suite](../database/README.md) with `pytest ../tests/backend/test_onboarding.py` from `backend/`. The tests create short-lived administrator, manager, and staff sessions and use only fictional registrations. The open deployment decisions include who staffs the review queue and which evidence sources reviewers accept for the pilot.
