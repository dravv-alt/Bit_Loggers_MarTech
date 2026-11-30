import assert from 'node:assert/strict';
import {
  AuthService,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  resolveJwtSecret,
  signAccessToken,
  verifyAccessToken,
  verifyGoogleIdToken,
  verifyPassword,
} from '../server/auth.js';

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

await check('Argon2id hashes passwords cleanly and rejects wrong or malformed hashes', async () => {
  const hash = hashPassword('CampaignGrid#2026');
  assert.ok(hash.startsWith('$argon2id$v=19$'));
  assert.equal(verifyPassword('CampaignGrid#2026', hash), true);
  assert.equal(verifyPassword('WrongPassword', hash), false);
  assert.equal(verifyPassword('CampaignGrid#2026', '$bcrypt$fake$hash'), false);
  assert.throws(() => hashPassword('short'), (e) => e.code === 'WEAK_PASSWORD' && e.status === 400);
});

await check('HS256 JWT signs, verifies, and blocks tampering, expiry, and alg=none attacks', async () => {
  const secret = 'test-super-secret-signing-key-32-chars!!';
  const now = 1700000000;
  const token = signAccessToken(
    { sub: 'usr-1', org_id: 'org-1', role: 'owner' },
    { secret, ttlSeconds: 900, nowSeconds: now },
  );
  const claims = verifyAccessToken(token, { secret, nowSeconds: now + 60 });
  assert.equal(claims.sub, 'usr-1');
  assert.equal(claims.role, 'owner');

  // Expired rejection
  assert.throws(
    () => verifyAccessToken(token, { secret, nowSeconds: now + 901 }),
    (e) => e.code === 'TOKEN_EXPIRED' && e.status === 401,
  );

  // Tampered signature rejection
  const parts = token.split('.');
  const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -4)}AAAA`;
  assert.throws(
    () => verifyAccessToken(tampered, { secret, nowSeconds: now }),
    (e) => e.code === 'INVALID_SIGNATURE' && e.status === 401,
  );

  // alg=none rejection
  const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const forged = `${noneHeader}.${parts[1]}.`;
  assert.throws(
    () => verifyAccessToken(forged, { secret, nowSeconds: now }),
    (e) => e.code === 'INVALID_TOKEN_ALG' && e.status === 401,
  );
});

await check('Production mode rejects missing or short JWT_SECRET', async () => {
  assert.throws(() => resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'too-short' }));
  assert.equal(
    resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: '0123456789abcdef0123456789abcdef' }),
    '0123456789abcdef0123456789abcdef',
  );
});

await check('Google ID token verifier enforces audience and verified email', async () => {
  const mockFetch = async () => ({
    ok: true,
    json: async () => ({
      aud: 'client-id-123',
      sub: 'google-sub-99',
      email: 'Maya@Example.com',
      email_verified: 'true',
      name: 'Maya Lin',
      exp: String(Math.floor(Date.now() / 1000) + 3600),
    }),
  });
  const prof = await verifyGoogleIdToken('valid-token', { expectedAud: 'client-id-123', fetchImpl: mockFetch });
  assert.equal(prof.email, 'maya@example.com');
  assert.equal(prof.sub, 'google-sub-99');

  await assert.rejects(
    () => verifyGoogleIdToken('valid-token', { expectedAud: 'other-client', fetchImpl: mockFetch }),
    (e) => e.code === 'GOOGLE_AUDIENCE_MISMATCH' && e.status === 401,
  );
});

await check('AuthService rotates refresh tokens and revokes token family on replay reuse', async () => {
  const sessions = [];
  const fakeUser = { user_id: 'usr-1', name: 'Maya', email: 'maya@org.io', status: 'active', email_verified: true };
  const fakeMem = {
    membership_id: 'mem-1',
    org_id: 'org-1',
    team_id: 'team-1',
    role: 'owner',
    org_name: 'Acme Growth',
    org_slug: 'acme',
    default_currency: 'USD',
    spend_ceiling_usd: 50000,
  };

  const mockClient = {
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.startsWith('INSERT INTO auth_sessions')) {
        sessions.push({
          session_id: params[0],
          user_id: params[1],
          org_id: params[2],
          token_family_id: params[3],
          refresh_token_hash: params[4],
          device_label: params[5],
          user_agent: params[6],
          ip_address: params[7],
          expires_at: params[8],
          revoked_at: null,
          replaced_by_session_id: null,
          name: fakeUser.name,
          email: fakeUser.email,
          user_status: 'active',
          email_verified: true,
        });
        return { rows: [] };
      }
      if (s.includes('FROM auth_sessions s JOIN users u')) {
        const hit = sessions.find((x) => x.refresh_token_hash === params[0]);
        return { rows: hit ? [hit] : [] };
      }
      if (s.includes('FROM org_memberships m JOIN organizations o')) {
        return { rows: [fakeMem] };
      }
      if (s.startsWith('UPDATE auth_sessions SET revoked_at = NOW(), replaced_by_session_id')) {
        const target = sessions.find((x) => x.session_id === params[1]);
        if (target) {
          target.revoked_at = new Date().toISOString();
          target.replaced_by_session_id = params[0];
        }
        return { rows: [] };
      }
      if (s.startsWith('UPDATE auth_sessions SET revoked_at = NOW() WHERE token_family_id')) {
        for (const sess of sessions) {
          if (sess.token_family_id === params[0] && sess.revoked_at === null) {
            sess.revoked_at = new Date().toISOString();
          }
        }
        return { rows: [] };
      }
      return { rows: [] };
    },
  };
  const mockDb = {
    query: (sql, params) => mockClient.query(sql, params),
    withTransaction: (fn) => fn(mockClient),
  };

  const auth = new AuthService(mockDb, null, { jwtSecret: 'unit-test-secret-key-at-least-32-chars' });
  const rawInitial = generateOpaqueToken(32);
  await mockClient.query(
    `INSERT INTO auth_sessions (session_id, user_id, org_id, token_family_id, refresh_token_hash, device_label, user_agent, ip_address, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    ['sess-0', 'usr-1', 'org-1', 'fam-1', hashToken(rawInitial), 'Pixel 8', null, null, new Date(Date.now() + 86400000).toISOString()],
  );

  // First rotation succeeds
  const rotated = await auth.refreshSession({ refreshToken: rawInitial });
  assert.ok(rotated.accessToken);
  assert.notEqual(rotated.refreshToken, rawInitial);
  assert.equal(sessions.filter((s) => s.revoked_at === null).length, 1);

  // Replaying already-rotated token triggers family revocation!
  await assert.rejects(
    () => auth.refreshSession({ refreshToken: rawInitial }),
    (e) => e.code === 'TOKEN_REUSE_DETECTED' && e.status === 401,
  );
  assert.equal(sessions.filter((s) => s.revoked_at === null).length, 0);
});

const failed = results.filter((r) => !r.passed).length;
console.log(`\nAuth Engine Tests: ${results.length - failed}/${results.length} passed.`);
process.exit(failed > 0 ? 1 : 0);
