# Pharmacy pilot guide

1. **Get access.** The operator provisions a named account. An administrator confirms your authority and assigns a manager to each approved branch. Managers assign existing staff to their own branches. Sign in at `/auth/sign-in` on the pilot's HTTPS site. Confirm the selected branch before writing.
2. **Report a product.** Open Inventory, find the exact approved generic or brand name, strength and form, and add it to this branch. In manual mode choose the observed status. In quantity mode enter an internal nonnegative count and threshold. Zero means Out of stock. A positive count up to the threshold means Low stock. Internal quantities stay in the portal.
3. **Keep observations current.** Reconfirm only products someone has just checked. Use the row action for one product or select individual rows and confirm the selection for a batch. Missing and expired observations display Unconfirmed. The pilot default is 24 hours. Review timestamps in Philippine time. If another staff member changed a row, reload it and verify the observation before trying again.
4. **Import a stock sheet.** In Inventory, download the CSV template and copy IDs from the approved product lookup. The limit is 500 rows and 256 KiB. Fix row errors, check the branch and preview counts, then confirm within 15 minutes. If versions changed, preview again. Check the receipt and Inventory history.
5. **Manage the branch.** Managers maintain contact, location and published Manila operating hours. Material profile edits may return a listing to review. Check staff assignments when someone transfers or leaves. An administrator handles a platform-wide suspension.
6. **Respond to a correction.** Open Reports, check the branch and investigate the stated issue. A report or request for reconfirmation leaves stock unchanged. Record a fresh observation or correct the profile after checking. Use Help or the approved pilot support contact for access issues. Send the time, affected workflow and request ID if available. Keep patient details, passwords and precise customer locations out of support messages.

The customer sees pharmacy-reported availability. Ask customers to call ahead. MedicineMap does not dispense medicines, recommend treatments or guarantee stock. See the [onboarding and verification procedure](PHARMACY_ONBOARDING.md).


## Stock operations

See [Pharmacy inventory operations](PHARMACY_INVENTORY.md) for step-by-step instructions on the dashboard, opening stock, barcodes, batch safety, deliveries, counts, transfers, adjustment permissions, exports and forecasts. Reports still contains customer accuracy feedback. Analytics covers operational reports. Inventory history retains older observations made before the movement ledger was introduced.

## Working with platform updates

Watch the dashboard notices and current branch selector. The visible inventory view normally checks every 15 seconds. A successful write refreshes related views. Another staff member may save first. On a conflict, close the editor, check the latest record and verify the physical stock before trying again. The platform can revise the freshness interval and the initial low-stock threshold. Existing thresholds stay in place. A profile or threshold change does not count as a new observation.

A central package barcode is usable for the same product and matching base unit. Verify the conversion before committing. On mobile, explicitly choose Start camera and allow camera access only on a trusted secure origin. Switching away stops scanning. Use manual entry or a USB scanner when camera access fails. For batches, counts, exports and imports see the [stock operations guide](PHARMACY_INVENTORY.md).

When services are paused or disconnected, do not assume a pending update was saved. Reconnect, inspect Inventory history and check the current version before repeating an adjustment or import. A recall removes the product from approved listings. Escalate uncertainty to the authorized administrator and follow the pharmacy's separate safety procedure.
