import assert from 'node:assert/strict';
import { resolveDbSslOptions } from '../server/db.js';
import { EmailService } from '../server/outbox.js';
import {
  buildAndroidAssetLinks,
  buildAppleAppSiteAssociation,
  getPublicRuntimeConfig,
  validateProductionEnvironment,
} from '../server/security.js';

const results = [];
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      results.push({ name, passed: true });
      console.log(`[PASS] ${name}`);
    })
    .catch((err) => {
      results.push({ name, passed: false, error: err.message });
      console.error(`[FAIL] ${name}: ${err.message}`);
    });
}

await check('validateProductionEnvironment rejects placeholder secrets, wildcard CORS, and insecure origins', () => {
  assert.throws(
    () =>
      validateProductionEnvironment({
        NODE_ENV: 'production',
        JWT_SECRET: 'change_me_super_long_template_key_123456',
        DATABASE_URL: 'postgres://prod-host:5432/app',
      }),
    /placeholder/,
  );

  assert.throws(
    () =>
      validateProductionEnvironment({
        NODE_ENV: 'production',
        JWT_SECRET: 'k9f8d7s6a5p4o3i2u1y0t9r8e7w6q5z4x3',
        DATABASE_URL: 'postgres://prod-host:5432/app',
        ALLOWED_ORIGINS: '*',
      }),
    /wildcard/,
  );

  assert.throws(
    () =>
      validateProductionEnvironment({
        NODE_ENV: 'production',
        JWT_SECRET: 'k9f8d7s6a5p4o3i2u1y0t9r8e7w6q5z4x3',
        DATABASE_URL: 'postgres://prod-host:5432/app',
        ALLOWED_ORIGINS: 'http://app.campaigngrid.io',
      }),
    /must use https/,
  );

  assert.doesNotThrow(() =>
    validateProductionEnvironment({
      NODE_ENV: 'production',
      JWT_SECRET: 'k9f8d7s6a5p4o3i2u1y0t9r8e7w6q5z4x3',
      DATABASE_URL: 'postgres://prod-host:5432/app',
      ALLOWED_ORIGINS: 'https://app.campaigngrid.io,https://admin.campaigngrid.io',
      ALLOW_DEMO_AUTH: 'false',
    }),
  );
});

await check('resolveDbSslOptions enables TLS cleanly for managed remote Postgres and skips localhost', () => {
  assert.equal(
    resolveDbSslOptions(
      { NODE_ENV: 'development' },
      'postgres://bitloggers:pw@127.0.0.1:5438/bit_loggers',
    ),
    false,
  );

  assert.deepEqual(
    resolveDbSslOptions(
      { NODE_ENV: 'production' },
      'postgres://user:pw@db.neon.tech:5432/campaigngrid',
    ),
    { rejectUnauthorized: false },
  );

  assert.deepEqual(
    resolveDbSslOptions(
      { NODE_ENV: 'production', PG_SSL_REJECT_UNAUTHORIZED: 'true' },
      'postgres://user:pw@rds.aws.example.com:5432/campaigngrid',
    ),
    { rejectUnauthorized: true },
  );

  assert.equal(
    resolveDbSslOptions(
      { NODE_ENV: 'production', PG_SSL: 'false' },
      'postgres://user:pw@timescaledb:5432/bit_loggers',
    ),
    false,
  );
});

await check('Asset Links, Apple App Site Association, and public config hide secrets cleanly', () => {
  const env = {
    NODE_ENV: 'production',
    APP_BASE_URL: 'https://app.campaigngrid.io/',
    GOOGLE_CLIENT_ID: '12345-apps.googleusercontent.com',
    GEMINI_API_KEY: 'secret-gemini-should-never-leak',
    OUTBOX_WEBHOOK_URL: 'https://hooks.mailer.example/send',
    ANDROID_APP_ID: 'com.bitloggers.campaigngrid',
    ANDROID_SHA256_CERT_FINGERPRINTS: 'aa:bb:cc:dd, 11:22:33:44',
    IOS_APP_ID: 'ABCDE12345.com.bitloggers.campaigngrid',
  };

  const links = buildAndroidAssetLinks(env);
  assert.equal(links.length, 1);
  assert.equal(links[0].target.package_name, 'com.bitloggers.campaigngrid');
  assert.deepEqual(links[0].target.sha256_cert_fingerprints, ['AA:BB:CC:DD', '11:22:33:44']);

  const aasa = buildAppleAppSiteAssociation(env);
  assert.equal(aasa.applinks.details[0].appIDs[0], 'ABCDE12345.com.bitloggers.campaigngrid');

  const cfg = getPublicRuntimeConfig(env);
  assert.equal(cfg.google_sso_configured, true);
  assert.equal(cfg.gemini_configured, true);
  assert.equal(cfg.outbox_delivery_mode, 'webhook');
  assert.equal(cfg.app_base_url, 'https://app.campaigngrid.io');
  assert.equal(cfg.android_app_links_configured, true);
  assert.equal(JSON.stringify(cfg).includes('secret-gemini'), false);
});

await check('EmailService dispatches HTTP webhook when configured and raises on 5xx for outbox retry', async () => {
  const deliveries = [];
  const okMailer = new EmailService({
    webhookUrl: 'https://mailer.example.com/events',
    webhookSecret: 'hook-secret-123',
    fetchImpl: async (url, init) => {
      deliveries.push({ url, init: { ...init, body: JSON.parse(init.body) } });
      return { ok: true, status: 202 };
    },
  });

  const receipt = await okMailer.send({
    to: ['alex@acme.io'],
    subject: 'Verify email',
    body: 'Click link',
    metadata: { eventType: 'AUTH_EMAIL_VERIFICATION' },
  });
  assert.equal(receipt.provider, 'WebhookMailer');
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].init.headers.Authorization, 'Bearer hook-secret-123');
  assert.deepEqual(deliveries[0].init.body.to, ['alex@acme.io']);

  const failMailer = new EmailService({
    webhookUrl: 'https://mailer.example.com/events',
    fetchImpl: async () => ({ ok: false, status: 503 }),
  });
  await assert.rejects(
    () => failMailer.send({ to: 'a@b.com', subject: 'x', body: 'y' }),
    (err) => err.code === 'EMAIL_WEBHOOK_HTTP_503',
  );
});

const failed = results.filter((r) => !r.passed).length;
console.log(`\nProduction Config Tests: ${results.length - failed}/${results.length} passed.`);
process.exit(failed > 0 ? 1 : 0);
