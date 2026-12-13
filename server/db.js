import pg from 'pg';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOCAL_DB_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'timescaledb', 'postgres']);

export function resolveDbSslOptions(
  env = process.env,
  connectionString = env.DATABASE_URL || '',
) {
  const sslFlag = String(env.PG_SSL || '').trim().toLowerCase();
  const rawUrl = String(connectionString || '').trim();
  const hasRequireMode = /sslmode=(require|verify-ca|verify-full)/i.test(rawUrl);
  const hasDisableMode = /sslmode=disable/i.test(rawUrl);

  if (sslFlag === 'false' || hasDisableMode) {
    return false;
  }

  let hostname = '';
  try {
    hostname = new URL(rawUrl).hostname.toLowerCase();
  } catch (_) {}

  const isLocalHost = !hostname || LOCAL_DB_HOSTS.has(hostname);
  const enableSsl =
    sslFlag === 'true' ||
    hasRequireMode ||
    (env.NODE_ENV === 'production' && !isLocalHost);

  if (!enableSsl) {
    return false;
  }

  return {
    rejectUnauthorized: env.PG_SSL_REJECT_UNAUTHORIZED === 'true',
  };
}

const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgres://bitloggers:bitloggers_password@127.0.0.1:5438/bit_loggers';

// Configure TimescaleDB / PostgreSQL connection
export const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: resolveDbSslOptions(process.env, DATABASE_URL),
  max: Number(process.env.PG_POOL_MAX) || 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('[DATABASE] Unexpected error on idle client:', err.message);
});

// Helper for single queries
export async function query(text, params) {
  const start = Date.now();
  const res = await pool.query(text, params);
  const duration = Date.now() - start;
  // Optional query trace for diagnostics
  if (process.env.DEBUG_SQL === 'true') {
    console.log('[SQL]', { text, duration, rows: res.rowCount });
  }
  return res;
}

// Transaction runner: acquires client, BEGIN -> callback -> COMMIT or ROLLBACK
export async function withTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Initialize database schema and default users
export async function initDatabase(maxRetries = 6, retryDelay = 2500) {
  let client;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      client = await pool.connect();
      break;
    } catch (err) {
      if ((err.code === 'ECONNREFUSED' || err.code === 'EACCES') && attempt < maxRetries) {
        console.warn(`[DATABASE] Connection to TimescaleDB (attempt ${attempt}/${maxRetries}) refused. Retrying in ${retryDelay / 1000}s... (Ensure Docker Desktop container bitloggers-timescaledb is started)`);
        await new Promise(r => setTimeout(r, retryDelay));
      } else {
        throw err;
      }
    }
  }
  try {
    // 1. Ensure TimescaleDB extension and tables exist
    const schemaPath = path.resolve(__dirname, 'schema.sql');
    if (fs.existsSync(schemaPath)) {
      const sql = fs.readFileSync(schemaPath, 'utf8');
      await client.query(sql);

      // Safe migration for FR-12 discussion enhancements and enriched enterprise data
      await client.query(`
        ALTER TABLE discussions ADD COLUMN IF NOT EXISTS parent_message_id VARCHAR(64) REFERENCES discussions(message_id) ON DELETE CASCADE;
        ALTER TABLE discussions ADD COLUMN IF NOT EXISTS version_id VARCHAR(64) REFERENCES campaign_versions(version_id) ON DELETE SET NULL;
        ALTER TABLE discussions ADD COLUMN IF NOT EXISTS version_no INT;
        ALTER TABLE discussions ADD COLUMN IF NOT EXISTS mentions JSONB DEFAULT '[]'::jsonb;
        ALTER TABLE discussions ADD COLUMN IF NOT EXISTS is_internal_only BOOLEAN NOT NULL DEFAULT FALSE;
        CREATE INDEX IF NOT EXISTS idx_discussions_campaign_id ON discussions(campaign_id);
        CREATE INDEX IF NOT EXISTS idx_discussions_parent_id ON discussions(parent_message_id);
        CREATE INDEX IF NOT EXISTS idx_discussions_version_id ON discussions(version_id);

        -- Enriched Real-World Marketing Dimensions
        ALTER TABLE campaign_versions ADD COLUMN IF NOT EXISTS creatives JSONB DEFAULT '[]'::jsonb;
        ALTER TABLE campaign_versions ADD COLUMN IF NOT EXISTS targeting JSONB DEFAULT '{}'::jsonb;
        ALTER TABLE campaign_versions ADD COLUMN IF NOT EXISTS financials JSONB DEFAULT '{}'::jsonb;
        ALTER TABLE campaign_versions ADD COLUMN IF NOT EXISTS compliance JSONB DEFAULT '{}'::jsonb;
        ALTER TABLE campaign_versions ADD COLUMN IF NOT EXISTS ad_network JSONB DEFAULT '{}'::jsonb;
        ALTER TABLE campaign_versions ADD COLUMN IF NOT EXISTS flight_phases JSONB DEFAULT '[]'::jsonb;
        ALTER TABLE campaign_versions ADD COLUMN IF NOT EXISTS tracking JSONB DEFAULT '{}'::jsonb;

        -- Enriched Raw Volume Telemetry & Funnel Steps
        ALTER TABLE kpi_metric_snapshots ADD COLUMN IF NOT EXISTS impressions INT DEFAULT 0;
        ALTER TABLE kpi_metric_snapshots ADD COLUMN IF NOT EXISTS clicks INT DEFAULT 0;
        ALTER TABLE kpi_metric_snapshots ADD COLUMN IF NOT EXISTS spend NUMERIC(12, 2) DEFAULT 0;
        ALTER TABLE kpi_metric_snapshots ADD COLUMN IF NOT EXISTS conversions INT DEFAULT 0;
        ALTER TABLE kpi_metric_snapshots ADD COLUMN IF NOT EXISTS revenue NUMERIC(12, 2) DEFAULT 0;

        -- Auth & Multi-Tenant Migrations for Existing Databases
        ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(32) NOT NULL DEFAULT 'password';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub VARCHAR(128);
        ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS status VARCHAR(32) NOT NULL DEFAULT 'active';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
        ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
        ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('org_owner', 'org_admin', 'workspace_manager', 'contributor', 'reviewer', 'client_guest', 'stakeholder', 'owner', 'admin', 'lead', 'marketer', 'viewer'));
        ALTER TABLE org_memberships ADD COLUMN IF NOT EXISTS assigned_client_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
        ALTER TABLE org_memberships DROP CONSTRAINT IF EXISTS org_memberships_role_check;
        ALTER TABLE org_memberships ADD CONSTRAINT org_memberships_role_check CHECK (role IN ('org_owner', 'org_admin', 'workspace_manager', 'contributor', 'reviewer', 'client_guest', 'stakeholder', 'owner', 'admin', 'lead', 'marketer', 'viewer'));
        ALTER TABLE team_invitations DROP CONSTRAINT IF EXISTS team_invitations_target_role_check;
        ALTER TABLE team_invitations ADD CONSTRAINT team_invitations_target_role_check CHECK (target_role IN ('org_admin', 'workspace_manager', 'contributor', 'reviewer', 'client_guest', 'stakeholder', 'admin', 'lead', 'marketer', 'viewer'));

        ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS team_id VARCHAR(64);
        ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS client_id VARCHAR(64);
        ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS client_name VARCHAR(120);
        ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS assigned_editor_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
        ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS assigned_reviewer_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
        ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS client_gate_enabled BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS is_brief_request BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE schedules ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE outbox_events ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE outbox_events ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ;
        ALTER TABLE notifications ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE discussions ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE diagnostic_logs ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE kpi_metric_snapshots ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';

        CREATE INDEX IF NOT EXISTS idx_outbox_locked_at ON outbox_events(status, locked_at) WHERE status = 'PROCESSING';
        CREATE INDEX IF NOT EXISTS idx_campaigns_org_status ON campaigns(org_id, status);
        CREATE INDEX IF NOT EXISTS idx_schedules_org_channel_dates ON schedules(org_id, channel, starts_at, ends_at);
        CREATE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL;
      `);

      // Enforce database-level overlap protection per org & channel using btree_gist exclusion constraint
      await client.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'excl_no_overlapping_active_schedules'
          ) THEN
            ALTER TABLE schedules
              ADD CONSTRAINT excl_no_overlapping_active_schedules
              EXCLUDE USING gist (
                org_id WITH =,
                channel WITH =,
                tstzrange(starts_at, ends_at, '[)') WITH &&
              ) WHERE (status = 'ACTIVE');
          END IF;
        EXCEPTION
          WHEN exclusion_violation THEN
            RAISE NOTICE 'Skipped btree_gist exclusion constraint creation due to existing overlapping active schedules.';
          WHEN undefined_object OR feature_not_supported THEN
            RAISE NOTICE 'Skipped btree_gist exclusion constraint because btree_gist extension is unavailable.';
        END $$;
      `);
    }

    // 2. Seed default organization, departments, RBAC users & memberships in dev/non-prod
    await client.query(
      `INSERT INTO organizations (org_id, name, slug, industry, default_currency, spend_ceiling_usd)
       VALUES ('org-demo-bitloggers', 'Bit Loggers Studio', 'bit-loggers', 'MarTech', 'USD', 50000.00)
       ON CONFLICT (org_id) DO NOTHING`
    );

    const usersCheck = await client.query('SELECT COUNT(*) as count FROM users');
    if (process.env.NODE_ENV !== 'production') {
      if (parseInt(usersCheck.rows[0].count, 10) === 0) {
        console.log('[DATABASE] Seeding default RBAC users and org hierarchy into PostgreSQL...');
      }
      const insertUser = `
        INSERT INTO users (user_id, name, email, role, auth_provider, email_verified, status)
        VALUES ($1, $2, $3, $4, 'demo', TRUE, 'active')
        ON CONFLICT (user_id) DO NOTHING
      `;
      await client.query(insertUser, ['usr-admin-1', 'Sarah Jenkins (Org Owner)', 'sarah.admin@bitloggers.com', 'org_owner']);
      await client.query(insertUser, ['usr-orgadmin-1', 'Devon Brooks (Org Admin)', 'devon.ops@bitloggers.com', 'org_admin']);
      await client.query(insertUser, ['usr-manager-1', 'Priya Nair (Campaign Manager)', 'priya.manager@bitloggers.com', 'workspace_manager']);
      await client.query(insertUser, ['usr-marketer-1', 'Alice Cooper (Contributor)', 'alice.marketer@bitloggers.com', 'contributor']);
      await client.query(insertUser, ['usr-reviewer-1', 'Marcus Vance (Reviewer)', 'marcus.reviewer@bitloggers.com', 'reviewer']);
      await client.query(insertUser, ['usr-reviewer-2', 'Elena Rostova (Compliance)', 'elena.compliance@bitloggers.com', 'reviewer']);
      await client.query(insertUser, ['usr-client-1', 'Lucas Thorne (External Client)', 'lucas@acmeclient.com', 'client_guest']);
      await client.query(insertUser, ['usr-stakeholder-1', 'Maya Lin (Read-Only Stakeholder)', 'maya.exec@bitloggers.com', 'stakeholder']);
    }

    // Ensure seeded teams & memberships stay aligned cleanly across the 7-role hierarchy
    if (process.env.NODE_ENV !== 'production') {
      await client.query(
        `INSERT INTO teams (team_id, org_id, name, department)
         VALUES
           ('team-growth', 'org-demo-bitloggers', 'Growth & Paid Media', 'Marketing'),
           ('team-compliance', 'org-demo-bitloggers', 'Brand & Legal Review', 'Compliance'),
           ('team-client-acme', 'org-demo-bitloggers', 'Acme Enterprise Account', 'Client Services')
         ON CONFLICT (team_id) DO NOTHING`
      );
      const demoMembers = [
        ['mem-admin-1', 'usr-admin-1', 'team-growth', 'org_owner', 'Founder & Org Owner', null, '[]'],
        ['mem-orgadmin-1', 'usr-orgadmin-1', 'team-growth', 'org_admin', 'VP Security & Billing Admin', 'usr-admin-1', '[]'],
        ['mem-manager-1', 'usr-manager-1', 'team-growth', 'workspace_manager', 'Campaign Operations Manager', 'usr-orgadmin-1', '["cli-acme","cli-nordic"]'],
        ['mem-marketer-1', 'usr-marketer-1', 'team-growth', 'contributor', 'Senior Campaign Strategist', 'usr-manager-1', '[]'],
        ['mem-reviewer-1', 'usr-reviewer-1', 'team-compliance', 'reviewer', 'Compliance Reviewer', 'usr-orgadmin-1', '[]'],
        ['mem-reviewer-2', 'usr-reviewer-2', 'team-compliance', 'reviewer', 'Brand Safety Approver', 'usr-orgadmin-1', '[]'],
        ['mem-client-1', 'usr-client-1', 'team-client-acme', 'client_guest', 'Client Brand Sponsor', null, '["cli-acme"]'],
        ['mem-stakeholder-1', 'usr-stakeholder-1', 'team-growth', 'stakeholder', 'Finance Stakeholder', 'usr-admin-1', '["cli-acme","cli-nordic"]'],
      ];
      for (const [mId, uId, tId, mRole, title, mgr, clientsJson] of demoMembers) {
        await client.query(
          `INSERT INTO org_memberships (membership_id, org_id, user_id, team_id, role, title, reports_to_user_id, assigned_client_ids, status)
           SELECT $1, 'org-demo-bitloggers', $2::varchar(64), $3, $4, $5, $6, $7::jsonb, 'active'
           WHERE EXISTS (SELECT 1 FROM users WHERE user_id = $2::varchar(64))
           ON CONFLICT (org_id, user_id) DO NOTHING`,
          [mId, uId, tId, mRole, title, mgr, clientsJson]
        );
      }
    }

    console.log('✅ [DATABASE] PostgreSQL + TimescaleDB initialized & verified.');
  } finally {
    client.release();
  }

  return {
    query,
    withTransaction,
    pool,
  };
}
