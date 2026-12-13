import { resolveJwtSecret } from './auth.js';

const LOCAL_ORIGIN_PATTERN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const PLACEHOLDER_SECRET_PATTERN =
  /^(change[-_]?me|replace[-_]?with|dev[-_]?secret|example|test[-_]?secret|bitloggers[-_]?password)/i;

/**
 * Validates critical security configuration at server startup.
 * Fails fast in production when weak, wildcard, or unsafe defaults are present.
 */
export function validateProductionEnvironment(env = process.env) {
  const secret = resolveJwtSecret(env);

  if (env.NODE_ENV === 'production') {
    if (PLACEHOLDER_SECRET_PATTERN.test(secret)) {
      throw new Error('FATAL: JWT_SECRET cannot use a placeholder or example value in production.');
    }
    if (env.ALLOW_DEMO_AUTH === 'true') {
      throw new Error('FATAL: ALLOW_DEMO_AUTH cannot be enabled in production.');
    }
    if (!String(env.DATABASE_URL || '').trim()) {
      throw new Error('FATAL: DATABASE_URL environment variable must be configured in production.');
    }
    const rawOrigins = String(env.ALLOWED_ORIGINS || '').trim();
    if (rawOrigins.includes('*')) {
      throw new Error('FATAL: ALLOWED_ORIGINS cannot contain wildcard "*" in production.');
    }
    if (rawOrigins && env.ALLOW_INSECURE_HTTP_ORIGINS !== 'true') {
      for (const origin of parseAllowedOrigins(env)) {
        if (!origin.startsWith('https://')) {
          throw new Error(
            `FATAL: Production ALLOWED_ORIGINS entry "${origin}" must use https://.`,
          );
        }
      }
    }
  }
}

export function resolveAppBaseUrl(env = process.env) {
  return String(env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
}

export function buildAndroidAssetLinks(env = process.env) {
  const packageName = String(env.ANDROID_APP_ID || 'com.bitloggers.campaigngrid').trim();
  const fingerprints = String(env.ANDROID_SHA256_CERT_FINGERPRINTS || '')
    .split(',')
    .map((fp) => fp.trim().toUpperCase())
    .filter(Boolean);

  if (!packageName || fingerprints.length === 0) {
    return [];
  }
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: packageName,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}

export function buildAppleAppSiteAssociation(env = process.env) {
  const iosAppId = String(env.IOS_APP_ID || '').trim();
  const details = iosAppId
    ? [
        {
          appIDs: [iosAppId],
          components: [
            { '/': '/invite*', comment: 'Team invitation onboarding link' },
            { '/': '/reset-password*', comment: 'Password recovery link' },
            { '/': '/verify-email*', comment: 'Email verification link' },
          ],
        },
      ]
    : [];

  return {
    applinks: {
      details,
    },
  };
}

export function getPublicRuntimeConfig(env = process.env) {
  return {
    environment: env.NODE_ENV || 'development',
    google_sso_configured: Boolean(String(env.GOOGLE_CLIENT_ID || '').trim()),
    gemini_configured: Boolean(String(env.GEMINI_API_KEY || '').trim()),
    outbox_delivery_mode: String(env.OUTBOX_WEBHOOK_URL || '').trim()
      ? 'webhook'
      : 'local_stub',
    app_base_url: resolveAppBaseUrl(env) || null,
    android_app_links_configured: buildAndroidAssetLinks(env).length > 0,
  };
}

export function parseAllowedOrigins(env = process.env) {
  const raw = String(env.ALLOWED_ORIGINS || '').trim();
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((entry) => entry.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  );
}

export function isOriginAllowed(origin, env = process.env) {
  if (!origin) return true; // Non-browser clients (native mobile apps, health checks, curl)
  const cleanOrigin = String(origin).trim().replace(/\/+$/, '');
  const allowed = parseAllowedOrigins(env);
  if (allowed.has(cleanOrigin)) return true;

  if (env.NODE_ENV === 'production') {
    return false;
  }

  // Non-production permits explicit localhost loopbacks or open dev mode if ALLOWED_ORIGINS is empty
  if (allowed.size === 0) return true;
  return LOCAL_ORIGIN_PATTERN.test(cleanOrigin);
}

export function createCorsOptions(env = process.env) {
  return {
    origin(origin, callback) {
      if (isOriginAllowed(origin, env)) {
        return callback(null, true);
      }
      const err = new Error(`Cross-origin request blocked for origin "${origin}".`);
      err.code = 'CORS_ORIGIN_FORBIDDEN';
      err.status = 403;
      return callback(err);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Correlation-ID',
      'X-Expected-Version',
      'Idempotency-Key',
      'X-Idempotency-Key',
      'X-Org-Id',
      'X-User-Id',
      'X-Device-Label',
    ],
    exposedHeaders: [
      'X-Correlation-ID',
      'Retry-After',
      'X-RateLimit-Limit',
      'X-RateLimit-Remaining',
      'X-RateLimit-Reset',
    ],
    credentials: true,
    maxAge: 600,
  };
}

export function createSecurityHeadersMiddleware({ isProduction = process.env.NODE_ENV === 'production' } = {}) {
  const cspDirectives = [
    "default-src 'self'",
    "script-src 'self' https://accounts.google.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: https:",
    "connect-src 'self' https://oauth2.googleapis.com https://accounts.google.com",
    "frame-src https://accounts.google.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');

  return function securityHeaders(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Content-Security-Policy', cspDirectives);

    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    if (isProduction || isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    next();
  };
}

export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  maxRequests = 15,
  keyPrefix = 'rl',
  keyFn = null,
  message = 'Too many requests. Please try again later.',
  maxBuckets = 10000,
} = {}) {
  const buckets = new Map();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(k);
      }
    }
  }, Math.max(30000, Math.min(windowMs, 5 * 60 * 1000)));
  if (typeof cleanup.unref === 'function') {
    cleanup.unref();
  }

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const rawKey = keyFn ? keyFn(req, clientIp) : clientIp;
    const key = `${keyPrefix}:${rawKey}`;

    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      if (buckets.size >= maxBuckets) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey) buckets.delete(oldestKey);
      }
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, maxRequests - entry.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > maxRequests) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message,
          retry_after_seconds: retryAfterSeconds,
          correlation_id: req.correlationId,
        },
      });
    }

    return next();
  };
}

export function authRateLimitKey(req, clientIp) {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  return email ? `${clientIp}:${email}` : clientIp;
}
