# Google Play Store Release & Security Checklist

## 1. Build-Time Backend URL & Application ID
Pass your HTTPS production API domain via `--dart-define` and build an Android App Bundle (`.aab`) with Play App Signing:

```bash
flutter build appbundle --release \
  --dart-define=CAMPAIGNGRID_API_URL=https://api.campaigngrid.io
```

Optional white-label application ID override:
```bash
flutter build appbundle --release \
  -PCAMPAIGNGRID_APP_ID=com.bitloggers.campaigngrid \
  --dart-define=CAMPAIGNGRID_API_URL=https://api.campaigngrid.io
```

## 2. Upload Keystore Setup (Never Commit Keystores)
1. Generate upload key once:
   ```bash
   keytool -genkey -v -keystore android/upload-keystore.jks \
     -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```
2. Copy `android/key.properties.example` to `android/key.properties` and fill in your credentials (or inject `CG_KEYSTORE_PATH`, `CG_KEYSTORE_PASSWORD`, `CG_KEY_ALIAS`, `CG_KEY_PASSWORD` in CI).
3. Release APK/AAB builds automatically enable R8 minification, resource shrinking (`proguard-rules.pro`), `minSdk >= 23`, `targetSdk 34`, and disallow cleartext HTTP traffic (`network_security_config.xml`).

## 3. Deep Links & Android App Links (`assetlinks.json`)
`AndroidManifest.xml` handles:
- Custom scheme: `campaigngrid://auth?invite=<token>` / `?reset=<token>` / `?verify=<token>`
- Verified HTTPS App Links: `https://app.campaigngrid.io/invite`, `/reset-password`, `/verify-email`

Host `/.well-known/assetlinks.json` on `https://app.campaigngrid.io` with the SHA-256 certificate fingerprint from Google Play Console App Signing.

## 4. Google Play Console Data Safety Declarations
| Data Category | Collected | Shared | Purpose & Security |
| --- | --- | --- | --- |
| Account Info (Name, Email, User ID) | Yes | No | Workspace authentication, role-based access, team invites (TLS + JWT) |
| Photos & Camera Capture | Optional (User-initiated) | Only within organization | Attaching creative campaign assets (`READ_MEDIA_IMAGES` / `CAMERA`) |
| Audio Recordings (Speech-to-Text) | Ephemeral (OS recognizer) | No | Voice-to-brief dictation (`RECORD_AUDIO`, transcribed on-device / OS engine) |
| App Activity & Diagnostics Logs | Yes | No | Immutable audit trail & error telemetry inside customer tenant |
| Encrypted Credentials | Local only | No | `AndroidKeyStore` AES-256-GCM encrypted JWT refresh tokens (`allowBackup=false`) |

## 5. Account Deletion Requirement (Play Policy)
Users can permanently delete their account and revoke all active sessions via `DELETE /api/auth/account` and directly inside **Workspace & Governance -> Account Security** in the mobile app.
