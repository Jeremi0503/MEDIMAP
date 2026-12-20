# Pharmacy inventory operations

## Upgrade and verification

For the Windows fictional demo, stop the earlier launcher with Enter in its terminal. From the repository root run `& '.\Start MedicineMap.cmd'`. It installs missing spreadsheet and scanning libraries, starts the saved PostgreSQL cluster and upgrades the demo database before starting the API. Reopening an already-running launcher reuses its process, so restart once after updating. The one-command launcher uses its own local database and never provisions a pilot.

For a configured development environment with PostgreSQL 18 and PostGIS, back up the database, stop writes and run the following from the project root using the existing environment and owner credentials.

```powershell
uv sync --locked --project backend
npm.cmd --prefix frontend ci
Push-Location backend
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\alembic.exe current --check-heads
Pop-Location
```

Expect `0014_control`. Restart the API and frontend using the [README](../README.md). For a managed installation use the [deployment runbook](DEPLOYMENT.md), including the owner-only migration and restricted grants, instead of the demo launcher. Plan a maintenance window for indexing history. Compare counts, timestamps and versions before and after. Check a known tracked, manual and stale product. No pre-existing inventory is assigned a lot, new reporting time, unit or movement. Previous observations remain in Inventory history. Rehearse restore before rollout. Populated stock operations block downgrade. Use a forward fix or restore and reconcile every intervening change.

## Daily work

1. Sign in with a named pharmacy account. Verify the current branch at the top of the page. The overview shows fresh public status totals and separately counts lots and requests. Links open the relevant lists. Notifications are in the portal and refresh while open. No messages are sent to suppliers or customers.
2. In Inventory press **/** to search by name, strength, form, category or barcode. **Alt+N** opens Add product. Choose the exact approved record. Keep manual reporting for items without a reliable physical count. Enable Track quantity only after verifying the count. Changing between modes on unbatched stock is an explicit new observation.
3. Under Packaging a manager sets the base unit and safety stock. Record a verified barcode, package label and the positive integer number of base units in each package. Repeat for other pack sizes. Units are fixed once saved. Check codes and factors before saving. There is no automatic product creation or automatic code reassignment.
4. Pick Adjust, a signed shortcut or a custom amount, then confirm. Use **Outgoing** for consumption. Deduct is a general reduction and does not inform forecasts. Record reasons for discrepancies, damage, returns and expiry. Return and correction have explicit directions. Never include patient details in notes. Confirming a change to usable stock records an observation. Setup, hold changes, reversals and writing off already excluded stock leave the confirmation time unchanged.
5. Select individual products on one page for reconfirmation or a common base-unit adjustment to tracked products without lots. Confirm only observations you checked. If a version conflicts, reopen the product and check the balance again. Saved views remember filters, sort and columns locally per branch. Search text is excluded.
6. Stock Movements shows lot balances for batch changes and overall usable quantities for disposition changes. A manager can reverse eligible adjustments once, with a reason. Split deductions have a line per lot. Review every affected line. For a receipt, transfer or an unavailable lot, use a documented count or correction after investigating. The original entry is retained.
7. Managers assign existing staff accounts in Staff Management. Restrict adjustments to make inventory read-only for a member at this branch. Existing assignments retain stock access by default. Only managers configure packaging and suppliers, enter verified costs, hold or release lots, reverse adjustments, approve counts, approve orders and authorize dispatch through transfer approval. Account suspension remains limited to staff under the manager's sole branch authority. Use the existing operator process for new identities and multi-branch account changes.

## Barcode scanner

Use a secure HTTPS origin or localhost. Camera access begins with Start camera. Select a different device if needed, then stop capture when finished. Decoding happens on the device. The matched code goes to the branch API. USB keyboard scanners and typed codes use the barcode field and Enter. No photo upload is required.

Choose Search, Receive packages or Record outgoing. Multiple products can be scanned before confirmation. Each code is accepted once per scan set and each product appears once. Correct the package count directly. Remove the line and reset scans to choose different packaging for the same item. Reset scans also allows a previously seen code after submission. Verify the displayed conversion. Use Batch Management to receive lots. Scanned outgoing entries use FEFO. Unknown or unapproved products cannot be adjusted.

## Batches and expiry

Use Receive batch for a newly received lot. Enter the actual lot, received amount, dates and known supplier. The manager can also enter verified PHP cost per base unit. A tracked item with zero opening stock can receive its first lot immediately. If all existing stock belongs to one verified lot, a manager can assign that complete opening balance without adding it again. For an unverified or mixed legacy balance, keep it unbatched pending reconciliation. Do not guess dates, create placeholder lots or zero a balance to force conversion.

Each receipt is a separate lot record. The batch quantity is a base-unit count. Only positive, active lots with an expiry date after today in Manila are usable. The earliest expiry is allocated first, then the earliest receipt and stable ID. Holds, damage, recall and expiry remove stock from availability without deleting records. Use Expiration Monitoring for the overlapping 7, 30, 60 and 90 day windows and expired stock. Record a disposal separately through Adjust and choose the lot. A loss amount is shown only for an expired write-off with a verified cost. Missing cost remains blank.

## Purchasing, stocktaking and transfers

- A manager adds an active supplier, contact, delivery lead time and tracked products. Purchase history links to its orders. A staff member creates an internal draft with quantities and an expected date. Approval does not change inventory. Confirm each line's actual receipt. A partial order stays open until completed or cancelled. Cancellation leaves posted deliveries intact. Receive a new lot for each delivery of batch-managed stock. Printing and downloading are explicit user actions.
- Start a stocktaking session, expand Add physical count and scan or choose the product. Enter the physical count in base units for the item or the selected active lot. Record up to 100 distinct lines. Managers compare snapshots and variances before approval. Changed versions require a new count. Cancel an incorrect draft with a reason. Approval applies all differences atomically.
- Set up matching approved tracked products and base units at both branches in the same organization. Request one product and one eligible lot per transfer. The source manager approves. Dispatch deducts stock and places the request in transit. Destination staff confirm the actual quantity once. Short deliveries, including zero, require a reason. Investigate shortages in Discrepancies. There is no automatic credit to the sender. Lot identity and expiry follow the transfer. Receiving an expired lot does not make it usable. Escalate a disputed shipment or destination setup change before posting any further adjustment.

## Reports and forecasting

Dates are inclusive Manila calendar dates, defaulting to the last 30 days, with a maximum of 366 days. Group movements by day, week or month. Current inventory, low-stock and batch reports are snapshots. Order reports use creation dates and show cumulative receipts. Stockouts count recorded transitions from available or low to out of stock. Historical freshness uses each day's last available observation under the configured window. A missing day is not an invented zero. Compare quantities only for compatible units. The product ranking uses outgoing base units.

Forecasts require at least seven days, a ledger entry by the start date and outgoing activity on three separate days. Only unreversed Outgoing lines count. Damage, deductions, corrections, expiry and transfers are excluded. The active linked supplier with the shortest lead time is used.

- Daily use equals outgoing units divided by days in the range.
- Days remaining equals current usable units divided by daily use.
- The reorder point is daily use multiplied by lead days plus safety stock, rounded up.
- At or below that point the proposal targets lead time plus seven days of demand and safety stock, rounded up, less current usable stock. Check outstanding orders and actual stock before saving a draft. No order is placed automatically.

CSV and Excel exports contain private operational information. Limit access to authorized staff. Exports use a 10,000-row ceiling, and Print uses the displayed page. Inventory exports are full snapshots. Imports have a separate template. Use the five-column CSV template or save the same fields as one plain XLSX worksheet. The upload limit is 256 KiB, 500 observations, 40 workbook entries and 3 MB expanded content. No formulas, embedded objects or multiple sheets. Preview, correct errors and confirm within 15 minutes. Imports cannot replace batch balances.

## Quick acceptance check with fictional data

1. Use the demo manager and select Demo Lantern Branch. Track Demo Fictional Product 04 with eight pieces and a threshold of three. Configure a new fictional code with three pieces per pack.
2. Add five, scan the same code twice for outgoing stock and confirm one pack. Expect ten pieces. Count nine and approve the difference. Verify movements, timestamps and the activity history.
3. On a separate zero-count tracked item receive two five-unit lots expiring in seven and thirty days. Deduct six. Expect zero and four remaining. Quarantine the second lot and check that usable stock falls to zero. Check the public listing exposes no quantities or supplier information.
4. Create an order for a linked product, approve and receive part of it. Check that only the delivered quantity posts. Verify a transfer at both branches, including a short receipt and the receiving branch's discrepancy report.
5. Sign in as staff with adjustments restricted. Confirm that reporting and approval are refused. Test camera switching and denial on a phone and test the USB scanner with the actual package formats before pilot use.
