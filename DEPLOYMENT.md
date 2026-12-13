# Production Deployment & Release Runbook

## 1. Environment Configuration
1. Copy `.env.example` to `.env` (or configure secrets in your cloud orchestrator):
   - **`NODE_ENV=production`**
   - **`JWT_SECRET`**: Required minimum 32 random characters (`openssl rand -hex 32`). Known example/default strings are rejected at startup.
   - **`ALLOW_DEMO_AUTH=false`**: Demo persona logins & unauthenticated `x-user-id` fallback headers stay disabled in production.
   - **`DATABASE_URL`**: PostgreSQL / TimescaleDB connection string. TLS (`ssl`) is automatically enabled for non-local database hosts in `production` (override with `PG_SSL=true|false` or `PG_SSL_REJECT_UNAUTHORIZED=true`).
   - **`ALLOWED_ORIGINS`**: Strict comma-separated HTTPS origin list (e.g., `https://app.campaigngrid.io`). Wildcards (`*`) and `http://` entries fail fast unless `ALLOW_INSECURE_HTTP_ORIGINS=true` for private internal proxies.
   - **`APP_BASE_URL`**: Canonical public web URL (`https://app.campaigngrid.io`) used to embed verification, password reset, and invite links into transactional outbox emails.
   - **`SEED_DEMO_DATA=false`**: Sample demo campaigns are skipped automatically in production unless explicitly opted in.

## 2. Transactional Email Delivery & Deep Links
- Configure **`OUTBOX_WEBHOOK_URL`** (and optional bearer **`OUTBOX_WEBHOOK_SECRET`**) to forward outbox events (`AUTH_EMAIL_VERIFICATION`, `AUTH_PASSWORD_RESET`, `TEAM_INVITATION_EMAIL`, approvals) to your SMTP/Resend/Postmark webhook worker with automatic retry backoff.
- Set **`ANDROID_APP_ID`** (`com.bitloggers.campaigngrid`) and **`ANDROID_SHA256_CERT_FINGERPRINTS`** (comma-separated Play App Signing SHA-256 hex fingerprints) so `GET /.well-known/assetlinks.json` auto-verifies Android App Links.
- Set **`IOS_APP_ID`** (`<TEAM_ID>.com.bitloggers.campaigngrid`) for `GET /.well-known/apple-app-site-association`.
- Safe non-secret capability discovery is served at `GET /api/config/public`.

## 3. Container Deployment (Docker / Cloud Run / ECS / Railway)
Build and run locally or in staging using TimescaleDB + Express + built Vite bundle:
```bash
docker compose up --build -d
```
Container health checks target `/healthz`; readiness probes verify database connectivity at `/readyz`.

## 4. CI/CD & Google Play Releases
- **Continuous Integration ([`.github/workflows/ci.yml`](.github/workflows/ci.yml))**:
  - Runs offline security/auth/RBAC unit suites + live TimescaleDB tests + TypeScript typecheck + Vite build.
  - Runs Flutter `pub get`, `analyze`, `auth_rbac_play_test.dart`, `widget_test.dart`, and release APK compilation.
- **Google Play Store Release ([`.github/workflows/release-playstore.yml`](.github/workflows/release-playstore.yml))**:
  - Trigger on tag `v*.*.*` or manual GitHub Actions dispatch.
  - Required GitHub Repository Secrets:
    - `ANDROID_KEYSTORE_BASE64`: Base64-encoded upload `.jks` keystore (`base64 -w0 upload-keystore.jks`)
    - `CG_KEYSTORE_PASSWORD`
    - `CG_KEY_ALIAS` (defaults to `upload`)
    - `CG_KEY_PASSWORD`
    - `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` (optional, for automated internal-track publishing)
