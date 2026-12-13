import crypto from 'node:crypto';

const JWT_ISSUER = 'campaigngrid-api';
const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes
const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const INVITE_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const VERIFY_TTL_SECONDS = 24 * 60 * 60; // 24 hours
const RESET_TTL_SECONDS = 60 * 60; // 1 hour

const ARGON2_PARAMS = Object.freeze({
  parallelism: 1,
  memory: 19456, // 19 MiB (OWASP baseline)
  passes: 2,
  tagLength: 32,
});

const DEV_EPHEMERAL_SECRET = crypto
  .createHash('sha256')
  .update(`cg-local-dev-jwt-${process.pid}-${process.env.PGDATABASE || 'bit_loggers'}`)
  .digest('hex');

export function resolveJwtSecret(env = process.env) {
  const configured = String(env.JWT_SECRET || '').trim();
  if (env.NODE_ENV === 'production') {
    if (configured.length < 32) {
      throw new Error('FATAL: JWT_SECRET environment variable (minimum 32 characters) must be configured in production.');
    }
    return configured;
  }
  return configured.length >= 16 ? configured : DEV_EPHEMERAL_SECRET;
}

export function authError(status, code, message, extra = {}) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  Object.assign(err, extra);
  return err;
}

export function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export function slugifyOrgName(name) {
  const base = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'workspace';
}

// --- Password Hashing (OWASP Argon2id via Node 24 built-in C++ crypto) ---
export function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw authError(400, 'WEAK_PASSWORD', 'Password must be at least 8 characters long.');
  }
  if (password.length > 128) {
    throw authError(400, 'PASSWORD_TOO_LONG', 'Password cannot exceed 128 characters.');
  }
  const nonce = crypto.randomBytes(16);
  const tag = crypto.argon2Sync('argon2id', {
    message: Buffer.from(password, 'utf8'),
    nonce,
    ...ARGON2_PARAMS,
  });
  return `$argon2id$v=19$m=${ARGON2_PARAMS.memory},t=${ARGON2_PARAMS.passes},p=${ARGON2_PARAMS.parallelism}$${nonce.toString('base64')}$${tag.toString('base64')}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string' || password.length > 128) {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[1] !== 'argon2id' || parts[2] !== 'v=19') {
    return false;
  }
  const paramMap = {};
  for (const seg of parts[3].split(',')) {
    const [k, v] = seg.split('=');
    paramMap[k] = Number(v);
  }
  const memory = paramMap.m;
  const passes = paramMap.t;
  const parallelism = paramMap.p;
  if (!Number.isFinite(memory) || !Number.isFinite(passes) || !Number.isFinite(parallelism)) {
    return false;
  }
  try {
    const nonce = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    if (nonce.length < 8 || expected.length < 16) return false;
    const derived = crypto.argon2Sync('argon2id', {
      message: Buffer.from(password, 'utf8'),
      nonce,
      memory,
      passes,
      parallelism,
      tagLength: expected.length,
    });
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch (_) {
    return false;
  }
}

// --- Opaque Tokens & SHA-256 Storage Digests ---
export function generateOpaqueToken(byteLength = 32) {
  return crypto.randomBytes(byteLength).toString('base64url');
}

export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

// --- HS256 JWT Signing & Constant-Time Verification ---
function base64UrlEncode(input) {
  return Buffer.from(typeof input === 'string' ? input : JSON.stringify(input), 'utf8').toString('base64url');
}

function base64UrlDecodeJson(segment) {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json);
}

export function signAccessToken(claims, { secret = resolveJwtSecret(), ttlSeconds = ACCESS_TTL_SECONDS, nowSeconds = Math.floor(Date.now() / 1000) } = {}) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    ...claims,
    iss: JWT_ISSUER,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
    jti: crypto.randomUUID(),
  };
  const signingInput = `${base64UrlEncode(header)}.${base64UrlEncode(payload)}`;
  const sig = crypto.createHmac('sha256', secret).update(signingInput).digest('base64url');
  return `${signingInput}.${sig}`;
}

export function verifyAccessToken(token, { secret = resolveJwtSecret(), nowSeconds = Math.floor(Date.now() / 1000) } = {}) {
  if (typeof token !== 'string' || !token) {
    throw authError(401, 'MISSING_TOKEN', 'Authentication token is required.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw authError(401, 'INVALID_TOKEN', 'Malformed JWT format.');
  }
  const [headerSeg, payloadSeg, sigSeg] = parts;
  let header;
  let payload;
  try {
    header = base64UrlDecodeJson(headerSeg);
    payload = base64UrlDecodeJson(payloadSeg);
  } catch (_) {
    throw authError(401, 'INVALID_TOKEN', 'Unreadable JWT payload.');
  }
  if (!header || header.alg !== 'HS256' || header.typ !== 'JWT') {
    throw authError(401, 'INVALID_TOKEN_ALG', 'Unsupported JWT signing algorithm.');
  }
  const expectedSig = crypto.createHmac('sha256', secret).update(`${headerSeg}.${payloadSeg}`).digest();
  let actualSig;
  try {
    actualSig = Buffer.from(sigSeg, 'base64url');
  } catch (_) {
    throw authError(401, 'INVALID_TOKEN', 'Invalid token signature encoding.');
  }
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    throw authError(401, 'INVALID_SIGNATURE', 'JWT signature verification failed.');
  }
  if (payload.iss !== JWT_ISSUER) {
    throw authError(401, 'INVALID_ISSUER', 'JWT issuer mismatch.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) {
    throw authError(401, 'TOKEN_EXPIRED', 'Access token has expired.');
  }
  return payload;
}

// --- Google OAuth ID Token Verifier ---
export async function verifyGoogleIdToken(
  idToken,
  { expectedAud = process.env.GOOGLE_CLIENT_ID, fetchImpl = fetch, nowSeconds = Math.floor(Date.now() / 1000) } = {},
) {
  if (!idToken || typeof idToken !== 'string') {
    throw authError(400, 'MISSING_GOOGLE_TOKEN', 'Google ID token is required.');
  }
  if (!expectedAud) {
    throw authError(503, 'GOOGLE_AUTH_UNCONFIGURED', 'Google Sign-In client ID is not configured on this server.');
  }
  const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
  const res = await fetchImpl(url, { method: 'GET' });
  if (!res || !res.ok) {
    throw authError(401, 'GOOGLE_AUTH_FAILED', 'Google rejected the supplied ID token.');
  }
  const info = await res.json();
  if (info.aud !== expectedAud) {
    throw authError(401, 'GOOGLE_AUDIENCE_MISMATCH', 'Google ID token audience does not match this application.');
  }
  const emailVerified = info.email_verified === true || info.email_verified === 'true';
  if (!emailVerified || !info.sub || !info.email) {
    throw authError(401, 'GOOGLE_EMAIL_UNVERIFIED', 'Google account email must be verified.');
  }
  if (info.exp && Number(info.exp) <= nowSeconds) {
    throw authError(401, 'GOOGLE_TOKEN_EXPIRED', 'Google ID token has expired.');
  }
  return {
    sub: String(info.sub),
    email: normalizeEmail(info.email),
    name: String(info.name || info.email.split('@')[0]),
    picture: info.picture ? String(info.picture) : null,
  };
}

// --- Stateful AuthService (DB-backed Sign Up, Sign In, Rotation & Revocation) ---
export class AuthService {
  constructor(db, outbox = null, options = {}) {
    this.db = db;
    this.outbox = outbox;
    this.jwtSecret = options.jwtSecret || resolveJwtSecret();
    this.accessTtlSeconds = options.accessTtlSeconds || ACCESS_TTL_SECONDS;
    this.refreshTtlSeconds = options.refreshTtlSeconds || REFRESH_TTL_SECONDS;
  }

  _id(prefix) {
    return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
  }

  async _issueTokenPair(client, { user, activeOrg, role, teamId = null, tokenFamilyId = null, deviceLabel = null, userAgent = null, ipAddress = null }) {
    const familyId = tokenFamilyId || this._id('fam');
    const sessionId = this._id('sess');
    const rawRefreshToken = generateOpaqueToken(32);
    const refreshHash = hashToken(rawRefreshToken);
    const expiresAt = new Date(Date.now() + this.refreshTtlSeconds * 1000).toISOString();

    await client.query(
      `INSERT INTO auth_sessions
       (session_id, user_id, org_id, token_family_id, refresh_token_hash, device_label, user_agent, ip_address, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [sessionId, user.user_id, activeOrg.org_id, familyId, refreshHash, deviceLabel, userAgent, ipAddress, expiresAt],
    );

    const accessToken = signAccessToken(
      {
        sub: user.user_id,
        email: user.email,
        name: user.name,
        org_id: activeOrg.org_id,
        role,
        team_id: teamId,
        sid: sessionId,
      },
      { secret: this.jwtSecret, ttlSeconds: this.accessTtlSeconds },
    );

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      expiresIn: this.accessTtlSeconds,
      sessionId,
      tokenFamilyId: familyId,
    };
  }

  async _enqueueOutboxEmail(client, { orgId, eventType, recipientId, recipientEmail, title, message }) {
    const eventId = this._id('outbox');
    await client.query(
      `INSERT INTO outbox_events (event_id, org_id, event_type, payload, status, created_at, next_retry_at)
       VALUES ($1, $2, $3, $4, 'PENDING', NOW(), NOW())`,
      [
        eventId,
        orgId,
        eventType,
        JSON.stringify({
          recipients: [recipientId],
          recipient_emails: recipientEmail ? [recipientEmail] : [],
          title,
          message,
        }),
      ],
    );
  }

  async _createUserVerificationToken(client, userId, purpose, ttlSeconds) {
    const raw = generateOpaqueToken(24);
    const digest = hashToken(raw);
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    await client.query(
      `INSERT INTO verification_tokens (token_id, user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [this._id('vtok'), userId, purpose, digest, expiresAt],
    );
    return raw;
  }

  async getUserMemberships(clientOrDb, userId) {
    const res = await clientOrDb.query(
      `SELECT m.membership_id, m.org_id, m.team_id, m.role, m.title, m.reports_to_user_id, m.assigned_client_ids, m.status,
              o.name as org_name, o.slug as org_slug, o.default_currency, o.spend_ceiling_usd, o.approval_policy,
              t.name as team_name, t.department as team_department
       FROM org_memberships m
       JOIN organizations o ON m.org_id = o.org_id
       LEFT JOIN teams t ON m.team_id = t.team_id
       WHERE m.user_id = $1 AND m.status = 'active'
       ORDER BY m.created_at ASC`,
      [userId],
    );
    return res.rows;
  }

  async _applyInviteOrCreateOrg(client, { userId, userName, userEmail, orgName, inviteToken, industry = 'General', currency = 'USD' }) {
    if (inviteToken) {
      const tokenHash = hashToken(inviteToken);
      const invRes = await client.query(
        `SELECT * FROM team_invitations WHERE token_hash = $1`,
        [tokenHash],
      );
      const inv = invRes.rows[0];
      if (!inv || inv.status !== 'PENDING') {
        throw authError(400, 'INVALID_INVITE', 'Team invitation link is invalid or has already been used.');
      }
      if (new Date(inv.expires_at) <= new Date()) {
        await client.query(`UPDATE team_invitations SET status = 'EXPIRED' WHERE invite_id = $1`, [inv.invite_id]);
        throw authError(400, 'INVITE_EXPIRED', 'Team invitation has expired. Ask an admin to send a fresh invite.');
      }
      if (inv.email && normalizeEmail(inv.email) !== normalizeEmail(userEmail)) {
        throw authError(403, 'INVITE_EMAIL_MISMATCH', `This invitation was issued for ${inv.email}.`);
      }

      const memId = this._id('mem');
      await client.query(
        `INSERT INTO org_memberships (membership_id, org_id, user_id, team_id, role, status)
         VALUES ($1, $2, $3, $4, $5, 'active')
         ON CONFLICT (org_id, user_id) DO UPDATE SET role = EXCLUDED.role, team_id = COALESCE(EXCLUDED.team_id, org_memberships.team_id), status = 'active'`,
        [memId, inv.org_id, userId, inv.team_id || null, inv.target_role],
      );
      await client.query(
        `UPDATE team_invitations SET status = 'ACCEPTED', accepted_at = NOW() WHERE invite_id = $1`,
        [inv.invite_id],
      );
      await client.query(`UPDATE users SET role = $1 WHERE user_id = $2`, [inv.target_role, userId]);

      const orgRes = await client.query(`SELECT * FROM organizations WHERE org_id = $1`, [inv.org_id]);
      return { org: orgRes.rows[0], role: inv.target_role, teamId: inv.team_id || null };
    }

    const cleanOrgName = String(orgName || `${userName.split(' ')[0]}'s Workspace`).trim();
    const orgId = this._id('org');
    const slug = `${slugifyOrgName(cleanOrgName)}-${crypto.randomUUID().slice(0, 4)}`;
    await client.query(
      `INSERT INTO organizations (org_id, name, slug, industry, default_currency, spend_ceiling_usd)
       VALUES ($1, $2, $3, $4, $5, 50000.00)`,
      [orgId, cleanOrgName, slug, industry, currency],
    );

    const defaultTeamId = this._id('team');
    await client.query(
      `INSERT INTO teams (team_id, org_id, name, department, lead_user_id)
       VALUES ($1, $2, 'Core Marketing', 'Marketing', $3)`,
      [defaultTeamId, orgId, userId],
    );

    await client.query(
      `INSERT INTO org_memberships (membership_id, org_id, user_id, team_id, role, title, status)
       VALUES ($1, $2, $3, $4, 'org_owner', 'Org Owner', 'active')`,
      [this._id('mem'), orgId, userId, defaultTeamId],
    );
    await client.query(`UPDATE users SET role = 'org_owner' WHERE user_id = $1`, [userId]);

    const orgRes = await client.query(`SELECT * FROM organizations WHERE org_id = $1`, [orgId]);
    return { org: orgRes.rows[0], role: 'org_owner', teamId: defaultTeamId };
  }

  async signup({ name, email, password, orgName, inviteToken = null, industry = 'General', currency = 'USD', deviceLabel = null, userAgent = null, ipAddress = null }) {
    const cleanEmail = normalizeEmail(email);
    const cleanName = String(name || '').trim();
    if (!cleanName || cleanName.length < 2) {
      throw authError(400, 'INVALID_NAME', 'Full name is required (minimum 2 characters).');
    }
    if (!isValidEmail(cleanEmail)) {
      throw authError(400, 'INVALID_EMAIL', 'Please provide a valid email address.');
    }

    const pwHash = hashPassword(password);

    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT user_id, status FROM users WHERE LOWER(email) = $1`, [cleanEmail]);
      if (existing.rows.length > 0 && existing.rows[0].status !== 'deleted') {
        throw authError(409, 'EMAIL_EXISTS', 'An account with this email already exists. Please sign in.');
      }

      const userId = this._id('usr');
      await client.query(
        `INSERT INTO users (user_id, name, email, role, password_hash, auth_provider, email_verified, status)
         VALUES ($1, $2, $3, 'marketer', $4, 'password', FALSE, 'active')`,
        [userId, cleanName, cleanEmail, pwHash],
      );

      const { org, role, teamId } = await this._applyInviteOrCreateOrg(client, {
        userId,
        userName: cleanName,
        userEmail: cleanEmail,
        orgName,
        inviteToken,
        industry,
        currency,
      });

      const verifyToken = await this._createUserVerificationToken(client, userId, 'email_verify', VERIFY_TTL_SECONDS);
      const appUrl = String(process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
      const verifyLink = appUrl ? ` Verify link: ${appUrl}/?verify=${verifyToken}` : '';
      await this._enqueueOutboxEmail(client, {
        orgId: org.org_id,
        eventType: 'AUTH_EMAIL_VERIFICATION',
        recipientId: userId,
        recipientEmail: cleanEmail,
        title: 'Verify your CampaignGrid email',
        message: `Welcome to ${org.name}. Confirm your email using token ${verifyToken}.${verifyLink}`,
      });

      const userRow = { user_id: userId, id: userId, name: cleanName, email: cleanEmail, role, org_id: org.org_id, team_id: teamId, assigned_client_ids: [], email_verified: false };
      const tokens = await this._issueTokenPair(client, { user: userRow, activeOrg: org, role, teamId, deviceLabel, userAgent, ipAddress });
      const memberships = await this.getUserMemberships(client, userId);

      return { user: userRow, organization: org, memberships, ...tokens };
    });
  }

  async login({ email, password, orgId = null, deviceLabel = null, userAgent = null, ipAddress = null }) {
    const cleanEmail = normalizeEmail(email);
    if (!isValidEmail(cleanEmail) || typeof password !== 'string' || !password) {
      throw authError(400, 'INVALID_CREDENTIALS_FORMAT', 'Email and password are required.');
    }

    return this.db.withTransaction(async (client) => {
      const userRes = await client.query(
        `SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1`,
        [cleanEmail],
      );
      const user = userRes.rows[0];
      if (!user || user.status !== 'active' || !verifyPassword(password, user.password_hash || '')) {
        throw authError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
      }

      const memberships = await this.getUserMemberships(client, user.user_id);
      if (memberships.length === 0) {
        throw authError(403, 'NO_ACTIVE_ORG', 'Your account has no active workspace memberships.');
      }

      const activeMem = (orgId && memberships.find((m) => m.org_id === orgId)) || memberships[0];
      const activeOrg = {
        org_id: activeMem.org_id,
        name: activeMem.org_name,
        slug: activeMem.org_slug,
        default_currency: activeMem.default_currency,
        spend_ceiling_usd: activeMem.spend_ceiling_usd,
        approval_policy: activeMem.approval_policy,
      };
      const userObj = {
        user_id: user.user_id,
        id: user.user_id,
        name: user.name,
        email: user.email,
        role: activeMem.role,
        org_id: activeOrg.org_id,
        team_id: activeMem.team_id,
        email_verified: Boolean(user.email_verified),
      };

      const tokens = await this._issueTokenPair(client, {
        user: userObj,
        activeOrg,
        role: activeMem.role,
        teamId: activeMem.team_id,
        deviceLabel,
        userAgent,
        ipAddress,
      });

      return { user: userObj, organization: activeOrg, memberships, ...tokens };
    });
  }

  async demoLogin({ userId, orgId = null, deviceLabel = null, userAgent = null, ipAddress = null }) {
    if (process.env.NODE_ENV === 'production' || process.env.ALLOW_DEMO_AUTH === 'false') {
      throw authError(403, 'DEMO_AUTH_DISABLED', 'Demo quick-login is disabled in production.');
    }
    if (!userId) {
      throw authError(400, 'MISSING_USER_ID', 'user_id is required for development quick-login.');
    }
    return this.db.withTransaction(async (client) => {
      const userRes = await client.query(
        `SELECT user_id, name, email, role, email_verified, status
         FROM users
         WHERE user_id = $1 AND status = 'active'`,
        [userId],
      );
      const user = userRes.rows[0];
      if (!user) {
        throw authError(404, 'USER_NOT_FOUND', 'Requested demo account was not found.');
      }

      const memberships = await this.getUserMemberships(client, user.user_id);
      const activeMem = (orgId ? memberships.find((m) => m.org_id === orgId) : null) || memberships[0];
      if (!activeMem) {
        throw authError(403, 'NO_ACTIVE_ORG', 'Demo account has no active workspace membership.');
      }

      const orgRes = await client.query(`SELECT * FROM organizations WHERE org_id = $1`, [activeMem.org_id]);
      const activeOrg = orgRes.rows[0];
      const userObj = {
        id: user.user_id,
        user_id: user.user_id,
        name: user.name,
        email: user.email,
        role: activeMem.role,
        org_id: activeOrg.org_id,
        team_id: activeMem.team_id,
        title: activeMem.title || null,
        reports_to_user_id: activeMem.reports_to_user_id || null,
        assigned_client_ids: activeMem.assigned_client_ids || [],
        email_verified: Boolean(user.email_verified),
      };

      const tokens = await this._issueTokenPair(client, {
        user: userObj,
        activeOrg,
        role: activeMem.role,
        teamId: activeMem.team_id,
        deviceLabel,
        userAgent,
        ipAddress,
      });

      return { user: userObj, organization: activeOrg, memberships, ...tokens };
    });
  }

  async loginWithGoogle({ idToken, orgName = null, inviteToken = null, fetchImpl = fetch, deviceLabel = null, userAgent = null, ipAddress = null }) {
    const profile = await verifyGoogleIdToken(idToken, { fetchImpl });

    return this.db.withTransaction(async (client) => {
      const existingRes = await client.query(
        `SELECT * FROM users WHERE google_sub = $1 OR LOWER(email) = $2 LIMIT 1`,
        [profile.sub, profile.email],
      );
      let user = existingRes.rows[0];

      if (!user || user.status === 'deleted') {
        const userId = this._id('usr');
        await client.query(
          `INSERT INTO users (user_id, name, email, role, auth_provider, google_sub, email_verified, avatar_url, status)
           VALUES ($1, $2, $3, 'marketer', 'google', $4, TRUE, $5, 'active')`,
          [userId, profile.name, profile.email, profile.sub, profile.picture],
        );
        const { org, role, teamId } = await this._applyInviteOrCreateOrg(client, {
          userId,
          userName: profile.name,
          userEmail: profile.email,
          orgName,
          inviteToken,
        });
        const userObj = { user_id: userId, id: userId, name: profile.name, email: profile.email, role, org_id: org.org_id, team_id: teamId, email_verified: true };
        const tokens = await this._issueTokenPair(client, { user: userObj, activeOrg: org, role, teamId, deviceLabel, userAgent, ipAddress });
        const memberships = await this.getUserMemberships(client, userId);
        return { user: userObj, organization: org, memberships, ...tokens };
      }

      if (user.status !== 'active') {
        throw authError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended.');
      }

      if (!user.google_sub) {
        await client.query(
          `UPDATE users SET google_sub = $1, email_verified = TRUE, avatar_url = COALESCE($2, avatar_url) WHERE user_id = $3`,
          [profile.sub, profile.picture, user.user_id],
        );
      }

      if (inviteToken) {
        await this._applyInviteOrCreateOrg(client, {
          userId: user.user_id,
          userName: user.name,
          userEmail: user.email,
          inviteToken,
        });
      }

      const memberships = await this.getUserMemberships(client, user.user_id);
      if (memberships.length === 0) {
        await this._applyInviteOrCreateOrg(client, {
          userId: user.user_id,
          userName: user.name,
          userEmail: user.email,
          orgName,
        });
      }

      const refreshedMemberships = await this.getUserMemberships(client, user.user_id);
      const activeMem = refreshedMemberships[0];
      const activeOrg = {
        org_id: activeMem.org_id,
        name: activeMem.org_name,
        slug: activeMem.org_slug,
        default_currency: activeMem.default_currency,
        spend_ceiling_usd: activeMem.spend_ceiling_usd,
      };
      const userObj = {
        user_id: user.user_id,
        id: user.user_id,
        name: user.name,
        email: user.email,
        role: activeMem.role,
        org_id: activeOrg.org_id,
        team_id: activeMem.team_id,
        email_verified: true,
      };
      const tokens = await this._issueTokenPair(client, {
        user: userObj,
        activeOrg,
        role: activeMem.role,
        teamId: activeMem.team_id,
        deviceLabel,
        userAgent,
        ipAddress,
      });

      return { user: userObj, organization: activeOrg, memberships: refreshedMemberships, ...tokens };
    });
  }

  async refreshSession({ refreshToken, deviceLabel = null, userAgent = null, ipAddress = null }) {
    if (!refreshToken || typeof refreshToken !== 'string') {
      throw authError(400, 'MISSING_REFRESH_TOKEN', 'Refresh token is required.');
    }
    const digest = hashToken(refreshToken);

    return this.db.withTransaction(async (client) => {
      const sessRes = await client.query(
        `SELECT s.*, u.name, u.email, u.status as user_status, u.email_verified
         FROM auth_sessions s
         JOIN users u ON s.user_id = u.user_id
         WHERE s.refresh_token_hash = $1`,
        [digest],
      );
      const sess = sessRes.rows[0];
      if (!sess) {
        throw authError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is not recognized.');
      }

      // Token Reuse Detection: if a rotated token is replayed, compromise is assumed -> revoke entire family!
      if (sess.revoked_at !== null) {
        await client.query(
          `UPDATE auth_sessions SET revoked_at = NOW() WHERE token_family_id = $1 AND revoked_at IS NULL`,
          [sess.token_family_id],
        );
        throw authError(401, 'TOKEN_REUSE_DETECTED', 'Session token reuse detected. All sessions in this family were revoked for security.');
      }

      if (new Date(sess.expires_at) <= new Date() || sess.user_status !== 'active') {
        throw authError(401, 'SESSION_EXPIRED', 'Session has expired. Please sign in again.');
      }

      const memberships = await this.getUserMemberships(client, sess.user_id);
      const activeMem = (sess.org_id && memberships.find((m) => m.org_id === sess.org_id)) || memberships[0];
      if (!activeMem) {
        throw authError(403, 'NO_ACTIVE_ORG', 'No active organization membership remains.');
      }

      const activeOrg = {
        org_id: activeMem.org_id,
        name: activeMem.org_name,
        slug: activeMem.org_slug,
        default_currency: activeMem.default_currency,
        spend_ceiling_usd: activeMem.spend_ceiling_usd,
      };
      const userObj = {
        user_id: sess.user_id,
        id: sess.user_id,
        name: sess.name,
        email: sess.email,
        role: activeMem.role,
        org_id: activeOrg.org_id,
        team_id: activeMem.team_id,
        email_verified: Boolean(sess.email_verified),
      };

      const nextTokens = await this._issueTokenPair(client, {
        user: userObj,
        activeOrg,
        role: activeMem.role,
        teamId: activeMem.team_id,
        tokenFamilyId: sess.token_family_id,
        deviceLabel: deviceLabel || sess.device_label,
        userAgent: userAgent || sess.user_agent,
        ipAddress: ipAddress || sess.ip_address,
      });

      await client.query(
        `UPDATE auth_sessions SET revoked_at = NOW(), replaced_by_session_id = $1 WHERE session_id = $2`,
        [nextTokens.sessionId, sess.session_id],
      );

      return { user: userObj, organization: activeOrg, memberships, ...nextTokens };
    });
  }

  async logout({ refreshToken = null, userId = null, allDevices = false }) {
    if (allDevices && userId) {
      await this.db.query(`UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [userId]);
      return { success: true };
    }
    if (refreshToken) {
      await this.db.query(`UPDATE auth_sessions SET revoked_at = NOW() WHERE refresh_token_hash = $1 AND revoked_at IS NULL`, [hashToken(refreshToken)]);
    }
    return { success: true };
  }

  async verifyEmail({ token }) {
    if (!token) throw authError(400, 'MISSING_TOKEN', 'Verification token is required.');
    const digest = hashToken(token);
    return this.db.withTransaction(async (client) => {
      const res = await client.query(
        `SELECT * FROM verification_tokens WHERE token_hash = $1 AND purpose = 'email_verify'`,
        [digest],
      );
      const row = res.rows[0];
      if (!row || row.consumed_at || new Date(row.expires_at) <= new Date()) {
        throw authError(400, 'INVALID_VERIFICATION_TOKEN', 'Verification link is invalid or expired.');
      }
      await client.query(`UPDATE verification_tokens SET consumed_at = NOW() WHERE token_id = $1`, [row.token_id]);
      await client.query(`UPDATE users SET email_verified = TRUE WHERE user_id = $1`, [row.user_id]);
      return { verified: true, user_id: row.user_id };
    });
  }

  async requestPasswordReset({ email }) {
    const cleanEmail = normalizeEmail(email);
    if (!isValidEmail(cleanEmail)) return { accepted: true };

    return this.db.withTransaction(async (client) => {
      const userRes = await client.query(`SELECT user_id, email FROM users WHERE LOWER(email) = $1 AND status = 'active'`, [cleanEmail]);
      const user = userRes.rows[0];
      if (!user) return { accepted: true };

      const resetToken = await this._createUserVerificationToken(client, user.user_id, 'password_reset', RESET_TTL_SECONDS);
      const memberships = await this.getUserMemberships(client, user.user_id);
      const orgId = memberships[0]?.org_id || 'org-demo-bitloggers';
      const appUrl = String(process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
      const resetLink = appUrl ? ` Reset link: ${appUrl}/?reset=${resetToken}` : '';
      await this._enqueueOutboxEmail(client, {
        orgId,
        eventType: 'AUTH_PASSWORD_RESET',
        recipientId: user.user_id,
        recipientEmail: user.email,
        title: 'Reset your CampaignGrid password',
        message: `Use password reset token ${resetToken} within 60 minutes.${resetLink}`,
      });
      return { accepted: true, ...(process.env.NODE_ENV !== 'production' ? { dev_reset_token: resetToken } : {}) };
    });
  }

  async resetPassword({ token, newPassword }) {
    if (!token) throw authError(400, 'MISSING_TOKEN', 'Reset token is required.');
    const pwHash = hashPassword(newPassword);
    const digest = hashToken(token);

    return this.db.withTransaction(async (client) => {
      const res = await client.query(
        `SELECT * FROM verification_tokens WHERE token_hash = $1 AND purpose = 'password_reset'`,
        [digest],
      );
      const row = res.rows[0];
      if (!row || row.consumed_at || new Date(row.expires_at) <= new Date()) {
        throw authError(400, 'INVALID_RESET_TOKEN', 'Password reset token is invalid or expired.');
      }
      await client.query(`UPDATE verification_tokens SET consumed_at = NOW() WHERE token_id = $1`, [row.token_id]);
      await client.query(`UPDATE users SET password_hash = $1 WHERE user_id = $2`, [pwHash, row.user_id]);
      await client.query(`UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [row.user_id]);
      return { reset: true };
    });
  }

  async switchOrganization({ userId, orgId, refreshToken = null }) {
    return this.db.withTransaction(async (client) => {
      const memberships = await this.getUserMemberships(client, userId);
      const target = memberships.find((m) => m.org_id === orgId);
      if (!target) {
        throw authError(403, 'NOT_ORG_MEMBER', 'You do not have an active membership in this organization.');
      }
      const userRes = await client.query(`SELECT user_id, name, email, email_verified FROM users WHERE user_id = $1 AND status = 'active'`, [userId]);
      const user = userRes.rows[0];
      if (!user) throw authError(401, 'USER_INACTIVE', 'Account is not active.');

      const activeOrg = {
        org_id: target.org_id,
        name: target.org_name,
        slug: target.org_slug,
        default_currency: target.default_currency,
        spend_ceiling_usd: target.spend_ceiling_usd,
      };
      const userObj = {
        user_id: user.user_id,
        id: user.user_id,
        name: user.name,
        email: user.email,
        role: target.role,
        org_id: target.org_id,
        team_id: target.team_id,
        email_verified: Boolean(user.email_verified),
      };

      if (refreshToken) {
        await client.query(`UPDATE auth_sessions SET revoked_at = NOW() WHERE refresh_token_hash = $1`, [hashToken(refreshToken)]);
      }
      const tokens = await this._issueTokenPair(client, { user: userObj, activeOrg, role: target.role, teamId: target.team_id });
      return { user: userObj, organization: activeOrg, memberships, ...tokens };
    });
  }

  async deleteAccount({ userId }) {
    return this.db.withTransaction(async (client) => {
      // Prevent stranding an active organization with zero owners
      const soleOwnerRes = await client.query(
        `SELECT m.org_id, o.name
         FROM org_memberships m
         JOIN organizations o ON m.org_id = o.org_id
         WHERE m.user_id = $1 AND m.role IN ('org_owner', 'owner') AND m.status = 'active'
           AND (SELECT COUNT(*) FROM org_memberships om2 WHERE om2.org_id = m.org_id AND om2.status = 'active' AND om2.user_id != $1) > 0
           AND (SELECT COUNT(*) FROM org_memberships om3 WHERE om3.org_id = m.org_id AND om3.role IN ('org_owner', 'owner') AND om3.status = 'active' AND om3.user_id != $1) = 0`,
        [userId],
      );
      if (soleOwnerRes.rows.length > 0) {
        throw authError(
          409,
          'OWNERSHIP_TRANSFER_REQUIRED',
          `Transfer ownership of "${soleOwnerRes.rows[0].name}" to another team member before deleting your account.`,
        );
      }

      await client.query(`UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [userId]);
      await client.query(`DELETE FROM edit_locks WHERE user_id = $1`, [userId]);
      await client.query(`UPDATE org_memberships SET status = 'suspended', updated_at = NOW() WHERE user_id = $1`, [userId]);
      await client.query(
        `UPDATE users
         SET status = 'deleted',
             deleted_at = NOW(),
             password_hash = NULL,
             google_sub = NULL,
             avatar_url = NULL,
             name = 'Deleted User',
             email = $2
         WHERE user_id = $1`,
        [userId, `deleted-${userId}@removed.campaigngrid.local`],
      );
      return { deleted: true, user_id: userId };
    });
  }

  async resolveAuthenticatedContext(req, { allowDemoHeaderFallback = process.env.NODE_ENV !== 'production' } = {}) {
    const authHeader = String(req.headers.authorization || '');
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const claims = verifyAccessToken(token, { secret: this.jwtSecret });
      const userRes = await this.db.query(
        `SELECT user_id, name, email, status, email_verified FROM users WHERE user_id = $1`,
        [claims.sub],
      );
      const user = userRes.rows[0];
      if (!user || user.status !== 'active') {
        throw authError(401, 'USER_INACTIVE', 'Account is deactivated or deleted.');
      }
      const requestedOrgId = req.headers['x-org-id'] || claims.org_id;
      const memberships = await this.getUserMemberships(this.db, user.user_id);
      const activeMem = memberships.find((m) => m.org_id === requestedOrgId) || memberships[0];
      if (!activeMem) {
        throw authError(403, 'NOT_ORG_MEMBER', 'Active workspace membership required.');
      }
      return {
        authMode: 'jwt',
        user: {
          id: user.user_id,
          user_id: user.user_id,
          name: user.name,
          email: user.email,
          role: activeMem.role,
          org_id: activeMem.org_id,
          team_id: activeMem.team_id,
          title: activeMem.title || null,
          reports_to_user_id: activeMem.reports_to_user_id || null,
          assigned_client_ids: activeMem.assigned_client_ids || [],
          email_verified: Boolean(user.email_verified),
        },
        orgId: activeMem.org_id,
        memberships,
      };
    }

    if (allowDemoHeaderFallback) {
      const demoId = req.headers['x-user-id'] || 'usr-marketer-1';
      const userRes = await this.db.query(
        `SELECT u.user_id, u.name, u.email, u.role, u.email_verified, m.org_id, m.team_id, m.role as mem_role, m.title, m.reports_to_user_id, m.assigned_client_ids
         FROM users u
         LEFT JOIN org_memberships m ON u.user_id = m.user_id AND m.status = 'active'
         WHERE u.user_id = $1 AND u.status = 'active'
         LIMIT 1`,
        [demoId],
      );
      const row = userRes.rows[0];
      if (row) {
        const orgId = row.org_id || 'org-demo-bitloggers';
        return {
          authMode: 'demo-dev-header',
          user: {
            id: row.user_id,
            user_id: row.user_id,
            name: row.name,
            email: row.email,
            role: row.mem_role || row.role,
            org_id: orgId,
            team_id: row.team_id || null,
            title: row.title || null,
            reports_to_user_id: row.reports_to_user_id || null,
            assigned_client_ids: row.assigned_client_ids || [],
            email_verified: Boolean(row.email_verified),
          },
          orgId,
          memberships: [],
        };
      }
    }

    throw authError(401, 'UNAUTHORIZED', 'Valid Bearer authentication token is required.');
  }
}
