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
COMMIT;
