"""Private review evidence, operational policy and administrative histories."""

from alembic import op

revision = "0014_control"
down_revision = "0013_stock"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    CREATE TABLE platform_policies(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),is_demo boolean UNIQUE NOT NULL,
      revision int NOT NULL DEFAULT 1, freshness_hours int CHECK(freshness_hours BETWEEN 1 AND 8760),
      threshold int NOT NULL DEFAULT 0 CHECK(threshold BETWEEN 0 AND 1000000),
      maintenance boolean NOT NULL DEFAULT false, reports_enabled boolean NOT NULL DEFAULT true,
      alerts_enabled boolean NOT NULL DEFAULT true, location_enabled boolean NOT NULL DEFAULT true,
      updated_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO platform_policies(is_demo) VALUES(true),(false);
    CREATE TABLE supported_locations(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),is_demo boolean NOT NULL,name varchar(80) NOT NULL,
      latitude float8 NOT NULL CHECK(latitude BETWEEN -90 AND 90),longitude float8 NOT NULL CHECK(longitude BETWEEN -180 AND 180),
      active boolean NOT NULL DEFAULT true, UNIQUE(is_demo,name));
    INSERT INTO supported_locations(is_demo,name,latitude,longitude)
      SELECT is_demo,name,lat,lon FROM platform_policies CROSS JOIN
      (VALUES('Manila',14.5995,120.9842),('Quezon City',14.676,121.0437),
      ('Cebu City',10.3157,123.8854),('Davao City',7.1907,125.4553)) cities(name,lat,lon);
    CREATE TABLE notices(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),is_demo boolean NOT NULL,author_id uuid NOT NULL REFERENCES users,
      audience text NOT NULL CHECK(audience IN ('public','pharmacy','admin','all')),
      kind text NOT NULL CHECK(kind IN ('announcement','maintenance')),
      title varchar(100) NOT NULL,message varchar(600) NOT NULL,starts_at timestamptz NOT NULL,
      ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),withdrawn_at timestamptz,created_at timestamptz NOT NULL DEFAULT now());
    CREATE INDEX notices_live ON notices(is_demo,ends_at) WHERE withdrawn_at IS NULL;
    CREATE TABLE verification_files(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES pharmacies,
      branch_id uuid,uploaded_by uuid NOT NULL REFERENCES users,label varchar(80) NOT NULL,
      content bytea NOT NULL CHECK(octet_length(content) BETWEEN 1 AND 1048576),created_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY(branch_id,organization_id) REFERENCES pharmacy_branches(id,pharmacy_id));
    CREATE INDEX verification_files_owner ON verification_files(organization_id,branch_id,created_at DESC);
    CREATE TABLE file_reviews(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),file_id uuid NOT NULL REFERENCES verification_files,actor_id uuid NOT NULL REFERENCES users,
      outcome text NOT NULL CHECK(outcome IN ('accepted','insufficient')),note varchar(400) NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
    CREATE INDEX evidence_review_history ON file_reviews(file_id,created_at DESC);
    ALTER TABLE accuracy_reports ADD priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal','high','urgent')),
      ADD assignee_id uuid REFERENCES users, ADD revision integer NOT NULL DEFAULT 1;
    CREATE INDEX triage_queue ON accuracy_reports(state,priority,created_at DESC);
    CREATE TABLE report_history(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),report_id uuid NOT NULL REFERENCES accuracy_reports,actor_id uuid NOT NULL REFERENCES users,
      action text NOT NULL,priority text NOT NULL,assignee_id uuid REFERENCES users,note varchar(600),created_at timestamptz NOT NULL DEFAULT now());
    CREATE INDEX report_timeline ON report_history(report_id,created_at DESC);
    ALTER TABLE medicine_catalog ADD recalled_at timestamptz,ADD CONSTRAINT recall_hidden CHECK(recalled_at IS NULL OR (NOT listed AND approval='suspended'));
    CREATE TABLE catalog_barcodes(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid NOT NULL REFERENCES medicine_catalog,
      is_demo boolean NOT NULL,code varchar(80) NOT NULL, packaging varchar(60) NOT NULL,unit varchar(32) NOT NULL,
      factor int NOT NULL CHECK(factor>0),retired_at timestamptz,created_at timestamptz NOT NULL DEFAULT now());
    CREATE UNIQUE INDEX current_catalog_code ON catalog_barcodes(is_demo,code) WHERE retired_at IS NULL;
    CREATE INDEX product_codes ON catalog_barcodes(product_id);
    CREATE VIEW branch_codes AS
      SELECT inventory_id,branch_id,barcode,packaging,factor FROM stock_codes
      UNION ALL SELECT i.id,i.branch_id,c.code,c.packaging,c.factor FROM catalog_barcodes c
      JOIN branch_inventory i ON i.product_id=c.product_id AND i.unit=c.unit
      WHERE c.retired_at IS NULL AND NOT EXISTS(SELECT FROM stock_codes s WHERE s.branch_id=i.branch_id AND s.barcode=c.code);
    CREATE TABLE product_history(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid NOT NULL REFERENCES medicine_catalog,revision int NOT NULL,
      actor_id uuid REFERENCES users,action text NOT NULL,reason varchar(500),snapshot jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(product_id,revision));
    CREATE TABLE job_runs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job text NOT NULL,finished_at timestamptz NOT NULL DEFAULT now(),
        failures int NOT NULL CHECK(failures>=0),processed int NOT NULL CHECK(processed>=0));
    CREATE INDEX recent_jobs ON job_runs(job,finished_at DESC);
    CREATE INDEX catalog_by_partition ON medicine_catalog(is_demo,approval,listed);
    CREATE INDEX branch_review_deadline ON pharmacy_branches(verification_state,revalidate_at);
    CREATE INDEX pharmacy_review_deadline ON pharmacies(is_demo,verification_state,revalidate_at);
    CREATE INDEX admin_actor_actions ON audit_logs(actor_id,created_at DESC);
    CREATE INDEX saved_demand ON customer_saved(branch_id,customer_id) WHERE NOT dismissed AND cardinality(product_ids)=1;
    """)
    for name in ("product_history", "report_history", "file_reviews", "job_runs"):
        op.execute(
            f"CREATE TRIGGER immutable_records BEFORE UPDATE OR DELETE OR TRUNCATE ON {name} FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change()"
        )


def downgrade() -> None:
    op.execute("""DO $$ BEGIN IF EXISTS(SELECT FROM platform_policies WHERE revision>1)
      OR EXISTS(SELECT FROM verification_files) OR EXISTS(SELECT FROM notices)
      OR EXISTS(SELECT FROM report_history) OR EXISTS(SELECT FROM product_history) OR EXISTS(SELECT FROM catalog_barcodes)
      OR EXISTS(SELECT FROM job_runs) OR EXISTS(SELECT FROM medicine_catalog WHERE recalled_at IS NOT NULL)
      OR EXISTS(SELECT FROM audit_logs WHERE resource_type='supported_locations')
      THEN RAISE EXCEPTION 'Preserve platform operations before downgrade'; END IF; END $$;
      DROP INDEX catalog_by_partition,branch_review_deadline,pharmacy_review_deadline,admin_actor_actions,saved_demand;
      DROP VIEW branch_codes;
      DROP TABLE job_runs,product_history,catalog_barcodes,report_history,file_reviews,verification_files,notices,supported_locations,platform_policies;
      ALTER TABLE accuracy_reports DROP COLUMN priority,DROP COLUMN assignee_id,DROP COLUMN revision;
      ALTER TABLE medicine_catalog DROP COLUMN recalled_at;""")
