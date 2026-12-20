-- Reapply after each migration or restore in the pilot database as the owner.
BEGIN;
GRANT USAGE ON SCHEMA public TO mm_app;
GRANT SELECT ON alembic_version, users, auth_sessions, pharmacies, pharmacy_branches,
  branch_memberships, pharmacy_verifications, medicine_catalog, medicine_aliases,
  branch_inventory, inventory_history, business_hours, accuracy_reports, audit_logs,
  inventory_imports, public_inventory, public_pharmacy_branches TO mm_app;
GRANT INSERT, UPDATE ON auth_sessions, pharmacies, pharmacy_branches, branch_memberships,
  medicine_catalog, medicine_aliases, branch_inventory, business_hours, accuracy_reports,
  inventory_imports TO mm_app;
GRANT UPDATE (active, platform_suspended) ON users TO mm_app;
GRANT DELETE ON medicine_aliases, business_hours TO mm_app;
GRANT INSERT ON audit_logs, pharmacy_verifications, inventory_history TO mm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON customers, customer_sessions, customer_saved TO mm_app;
GRANT SELECT ON branch_codes,stock_balances, lot_balances TO mm_app;
GRANT SELECT, INSERT ON stock_movements, stock_events, supply_links, stock_codes TO mm_app;
GRANT SELECT, INSERT, UPDATE ON suppliers, stock_batches, stock_documents, stock_lines TO mm_app;
GRANT SELECT, UPDATE ON platform_policies TO mm_app;
GRANT SELECT, INSERT, UPDATE ON notices, supported_locations, catalog_barcodes TO mm_app;
GRANT SELECT, INSERT ON verification_files, file_reviews, report_history, product_history, job_runs TO mm_app;
COMMIT;
