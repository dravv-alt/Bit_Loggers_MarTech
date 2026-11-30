import pg from 'pg';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Configure TimescaleDB / PostgreSQL connection
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://bitloggers:bitloggers_password@127.0.0.1:5438/bit_loggers',
  max: 20,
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
        ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('owner', 'admin', 'lead', 'marketer', 'reviewer', 'viewer'));

        ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE schedules ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE outbox_events ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE notifications ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE discussions ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE diagnostic_logs ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
        ALTER TABLE kpi_metric_snapshots ADD COLUMN IF NOT EXISTS org_id VARCHAR(64) NOT NULL DEFAULT 'org-demo-bitloggers';
      `);
    }

    // 2. Seed default organization, departments, RBAC users & memberships in dev/non-prod
    await client.query(
      `INSERT INTO organizations (org_id, name, slug, industry, default_currency, spend_ceiling_usd)
       VALUES ('org-demo-bitloggers', 'Bit Loggers Studio', 'bit-loggers', 'MarTech', 'USD', 50000.00)
       ON CONFLICT (org_id) DO NOTHING`
    );

    const usersCheck = await client.query('SELECT COUNT(*) as count FROM users');
    if (parseInt(usersCheck.rows[0].count, 10) === 0 && process.env.NODE_ENV !== 'production') {
      console.log('[DATABASE] Seeding default RBAC users and org hierarchy into PostgreSQL...');
      const insertUser = `
        INSERT INTO users (user_id, name, email, role, auth_provider, email_verified, status)
        VALUES ($1, $2, $3, $4, 'demo', TRUE, 'active')
        ON CONFLICT (user_id) DO NOTHING
      `;
      await client.query(insertUser, ['usr-admin-1', 'Sarah Jenkins (Admin)', 'sarah.admin@bitloggers.com', 'admin']);
      await client.query(insertUser, ['usr-marketer-1', 'Alice Cooper (Marketer)', 'alice.marketer@bitloggers.com', 'marketer']);
      await client.query(insertUser, ['usr-reviewer-1', 'Marcus Vance (Reviewer)', 'marcus.reviewer@bitloggers.com', 'reviewer']);
      await client.query(insertUser, ['usr-reviewer-2', 'Elena Rostova (Compliance)', 'elena.compliance@bitloggers.com', 'reviewer']);
    }

    // Ensure seeded teams & memberships stay aligned cleanly
    if (process.env.NODE_ENV !== 'production') {
      await client.query(
        `INSERT INTO teams (team_id, org_id, name, department)
         VALUES
           ('team-growth', 'org-demo-bitloggers', 'Growth & Paid Media', 'Marketing'),
           ('team-compliance', 'org-demo-bitloggers', 'Brand & Legal Review', 'Compliance')
         ON CONFLICT (team_id) DO NOTHING`
      );
      const demoMembers = [
        ['mem-admin-1', 'usr-admin-1', 'team-growth', 'owner', 'VP Marketing Operations', null],
        ['mem-marketer-1', 'usr-marketer-1', 'team-growth', 'marketer', 'Senior Campaign Strategist', 'usr-admin-1'],
        ['mem-reviewer-1', 'usr-reviewer-1', 'team-compliance', 'reviewer', 'Compliance Lead', 'usr-admin-1'],
        ['mem-reviewer-2', 'usr-reviewer-2', 'team-compliance', 'reviewer', 'Brand Safety Counsel', 'usr-admin-1'],
      ];
      for (const [mId, uId, tId, mRole, title, mgr] of demoMembers) {
        await client.query(
          `INSERT INTO org_memberships (membership_id, org_id, user_id, team_id, role, title, reports_to_user_id, status)
           SELECT $1, 'org-demo-bitloggers', $2, $3, $4, $5, $6, 'active'
           WHERE EXISTS (SELECT 1 FROM users WHERE user_id = $2)
           ON CONFLICT (org_id, user_id) DO NOTHING`,
          [mId, uId, tId, mRole, title, mgr]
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
