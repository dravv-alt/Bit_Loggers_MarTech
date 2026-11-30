import assert from 'node:assert/strict';
import { Diagnostics } from '../server/diagnostics.js';
import { OutboxService } from '../server/outbox.js';
import { WorkflowService } from '../server/workflow.js';
import {
  authRateLimitKey,
  createCorsOptions,
  createRateLimiter,
  createSecurityHeadersMiddleware,
  isOriginAllowed,
  validateProductionEnvironment,
} from '../server/security.js';

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`[PASS] ${name}`);
  } catch (err) {
    results.push({ name, passed: false, error: err.message });
    console.error(`[FAIL] ${name}: ${err.message}`);
  }
}

await check('OutboxService uses FOR UPDATE SKIP LOCKED and processes rows atomically across concurrent workers', async () => {
  const claimedQueries = [];
  const events = [
    {
      event_id: 'evt-1',
      org_id: 'org-1',
      event_type: 'CAMPAIGN_APPROVED',
      payload: { recipients: ['usr-1'], title: 'Approved', message: 'Ready to launch', campaign_id: 'camp-1' },
      status: 'PENDING',
      attempts: 0,
      max_attempts: 3,
      next_retry_at: new Date(Date.now() - 1000).toISOString(),
      locked_at: null,
    },
  ];
  const notifications = [];
  let lockBusy = false;

  const client = {
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.includes('FOR UPDATE SKIP LOCKED') && s.includes('UPDATE outbox_events')) {
        claimedQueries.push(s);
        assert.ok(s.includes('locked_at = NOW()'));
        if (lockBusy) return { rows: [] };
        lockBusy = true;
        try {
          const due = events.filter((e) => e.status === 'PENDING' || e.status === 'FAILED');
          for (const e of due) {
            e.status = 'PROCESSING';
            e.locked_at = new Date().toISOString();
          }
          return { rows: due.slice(0, params[0] || 20) };
        } finally {
          lockBusy = false;
        }
      }
      if (s.startsWith('SELECT 1 FROM notifications')) {
        const hit = notifications.find((n) => n.recipient_id === params[1] && n.event_type === params[2]);
        return { rows: hit ? [{ '?column?': 1 }] : [] };
      }
      if (s.startsWith('INSERT INTO notifications')) {
        notifications.push({ notification_id: params[0], org_id: params[1], recipient_id: params[2], event_type: params[4] });
        return { rows: [] };
      }
      if (s.startsWith("UPDATE outbox_events SET status = 'PROCESSED'")) {
        const evt = events.find((e) => e.event_id === params[0]);
        if (evt) {
          evt.status = 'PROCESSED';
          evt.locked_at = null;
        }
        return { rows: evt ? [evt] : [] };
      }
      return { rows: [] };
    },
  };

  const mockDb = {
    query: (sql, params) => client.query(sql, params),
    withTransaction: (fn) => fn(client),
  };

  const diag = new Diagnostics(mockDb);
  const workerA = new OutboxService(mockDb, diag);
  const workerB = new OutboxService(mockDb, diag);

  const [resA, resB] = await Promise.all([workerA.processPendingEvents(), workerB.processPendingEvents()]);
  assert.ok(claimedQueries.length >= 2);
  assert.equal(resA.length + resB.length, 1);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].org_id, 'org-1');
  assert.equal(events[0].status, 'PROCESSED');
});

await check('WorkflowService maps PostgreSQL 23P01 btree_gist exclusion violation to 409 SCHEDULING_CONFLICT', async () => {
  const client = {
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.startsWith('SELECT * FROM campaigns WHERE campaign_id = $1 FOR UPDATE')) {
        return { rows: [{ campaign_id: 'camp-race', org_id: 'org-1', owner_id: 'u-1', status: 'Approved', current_version_id: 'ver-1', title: 'Race Flight' }] };
      }
      if (s.startsWith('SELECT * FROM campaigns WHERE campaign_id')) {
        return { rows: [{ campaign_id: 'camp-race', org_id: 'org-1', owner_id: 'u-1', status: 'Approved', current_version_id: 'ver-1', title: 'Race Flight' }] };
      }
      if (s.startsWith('SELECT * FROM approval_decisions WHERE version_id')) {
        return { rows: [{ decision_id: 'dec-1', decision_type: 'APPROVED', reviewer_id: 'u-rev' }] };
      }
      if (s.startsWith('SELECT * FROM campaign_versions WHERE version_id')) {
        return { rows: [{ version_id: 'ver-1', version_no: 1 }] };
      }
      if (s.startsWith('SELECT s.*, c.title FROM schedules')) {
        return { rows: [] }; // Simulates TOCTOU window between parallel transactions
      }
      if (s.startsWith('INSERT INTO schedules')) {
        const dbErr = new Error('conflicting key value violates exclusion constraint "excl_no_overlapping_active_schedules"');
        dbErr.code = '23P01';
        throw dbErr;
      }
      return { rows: [] };
    },
  };
  const mockDb = {
    query: (sql, params) => client.query(sql, params),
    withTransaction: (fn) => fn(client),
  };

  const diag = new Diagnostics(mockDb);
  const outbox = new OutboxService(mockDb, diag);
  const wf = new WorkflowService(mockDb, diag, outbox);
  const user = { id: 'u-1', org_id: 'org-1', role: 'contributor', name: 'Alice' };

  await assert.rejects(
    () =>
      wf.scheduleCampaign('camp-race', user, {
        versionId: 'ver-1',
        channel: 'Social',
        startsAt: '2027-03-01T00:00:00Z',
        endsAt: '2027-03-07T00:00:00Z',
      }),
    (err) => err.code === 'SCHEDULING_CONFLICT' && err.status === 409,
  );
});

await check('Production environment validator, CORS allowlist & security headers enforce fail-closed defaults', () => {
  assert.throws(
    () => validateProductionEnvironment({ NODE_ENV: 'production', JWT_SECRET: 'short', DATABASE_URL: 'postgres://x' }),
    /JWT_SECRET/,
  );
  assert.throws(
    () =>
      validateProductionEnvironment({
        NODE_ENV: 'production',
        JWT_SECRET: 'a'.repeat(40),
        DATABASE_URL: 'postgres://x',
        ALLOW_DEMO_AUTH: 'true',
      }),
    /ALLOW_DEMO_AUTH/,
  );
  assert.throws(
    () =>
      validateProductionEnvironment({
        NODE_ENV: 'production',
        JWT_SECRET: 'a'.repeat(40),
        DATABASE_URL: '',
      }),
    /DATABASE_URL/,
  );
  assert.doesNotThrow(() =>
    validateProductionEnvironment({
      NODE_ENV: 'production',
      JWT_SECRET: 'a'.repeat(40),
      DATABASE_URL: 'postgres://prod-db/bit_loggers',
      ALLOW_DEMO_AUTH: 'false',
    }),
  );

  const prodEnv = { NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://app.campaigngrid.io/,https://studio.campaigngrid.io' };
  assert.equal(isOriginAllowed('https://app.campaigngrid.io', prodEnv), true);
  assert.equal(isOriginAllowed('https://evil.attacker.example', prodEnv), false);
  assert.equal(isOriginAllowed(undefined, prodEnv), true);

  let corsErr = null;
  const corsOpts = createCorsOptions(prodEnv);
  corsOpts.origin('https://evil.attacker.example', (err) => {
    corsErr = err;
  });
  assert.equal(corsErr?.status, 403);
  assert.equal(corsErr?.code, 'CORS_ORIGIN_FORBIDDEN');

  const headers = {};
  const secMw = createSecurityHeadersMiddleware({ isProduction: true });
  secMw(
    { secure: true, headers: {} },
    {
      setHeader(k, v) {
        headers[k] = v;
      },
    },
    () => {},
  );
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.ok(headers['Strict-Transport-Security']?.includes('max-age=31536000'));
  assert.ok(headers['Content-Security-Policy']?.includes("frame-ancestors 'none'"));
});

await check('Auth & API rate limiter throttles bursts cleanly with 429 + Retry-After', () => {
  const limiter = createRateLimiter({
    windowMs: 60000,
    maxRequests: 2,
    keyPrefix: 'auth',
    keyFn: authRateLimitKey,
  });

  const makeRes = () => {
    const out = { statusCode: 200, headers: {}, body: null };
    return {
      out,
      setHeader(k, v) {
        out.headers[k] = v;
      },
      status(code) {
        out.statusCode = code;
        return this;
      },
      json(payload) {
        out.body = payload;
        return this;
      },
    };
  };

  let nextCount = 0;
  const reqAlice = { ip: '10.0.0.5', body: { email: 'Alice@Acme.com' }, correlationId: 'c-1' };
  const reqBob = { ip: '10.0.0.5', body: { email: 'bob@acme.com' }, correlationId: 'c-2' };

  const r1 = makeRes();
  limiter(reqAlice, r1, () => {
    nextCount += 1;
  });
  const r2 = makeRes();
  limiter(reqAlice, r2, () => {
    nextCount += 1;
  });
  const r3 = makeRes();
  limiter(reqAlice, r3, () => {
    nextCount += 1;
  });
  const rBob = makeRes();
  limiter(reqBob, rBob, () => {
    nextCount += 1;
  });

  assert.equal(nextCount, 3);
  assert.equal(r1.out.headers['X-RateLimit-Remaining'], '1');
  assert.equal(r3.out.statusCode, 429);
  assert.equal(r3.out.body?.error?.code, 'RATE_LIMIT_EXCEEDED');
  assert.ok(Number(r3.out.headers['Retry-After']) >= 1);
  assert.equal(rBob.out.statusCode, 200);
});

const failed = results.filter((r) => !r.passed).length;
console.log(`\nSecurity & Concurrency Tests: ${results.length - failed}/${results.length} passed.`);
process.exit(failed > 0 ? 1 : 0);
