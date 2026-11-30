import assert from 'node:assert/strict';

// Minimal browser storage shim before importing src/api.js
const storage = new Map();
globalThis.window = {
  localStorage: {
    getItem(k) {
      return storage.has(k) ? storage.get(k) : null;
    },
    setItem(k, v) {
      storage.set(k, String(v));
    },
    removeItem(k) {
      storage.delete(k);
    },
  },
};

const {
  api,
  apiRequest,
  clearStoredAuthSession,
  getStoredAuthSession,
  saveStoredAuthSession,
  subscribeAuthExpired,
} = await import('../src/api.js');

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

await check('Bearer JWT requests coalesce concurrent 401s onto a single /api/auth/refresh call', async () => {
  clearStoredAuthSession();
  saveStoredAuthSession({
    accessToken: 'expired-jwt-1',
    refreshToken: 'rt-1',
    user: { id: 'u-1', org_id: 'org-1', role: 'org_owner' },
  });

  let refreshCount = 0;
  let campaignCalls = 0;

  globalThis.fetch = async (url, init = {}) => {
    if (url === '/api/auth/refresh') {
      refreshCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      const body = JSON.parse(init.body);
      assert.equal(body.refresh_token, 'rt-1');
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            accessToken: 'fresh-jwt-2',
            refreshToken: 'rt-2',
            user: { id: 'u-1', org_id: 'org-1', role: 'org_owner' },
          };
        },
      };
    }

    if (url.startsWith('/api/campaigns')) {
      campaignCalls += 1;
      const auth = init.headers?.Authorization;
      if (auth === 'Bearer expired-jwt-1') {
        return {
          ok: false,
          status: 401,
          async json() {
            return { error: { code: 'TOKEN_EXPIRED', message: 'Expired access token' } };
          },
        };
      }
      if (auth === 'Bearer fresh-jwt-2') {
        assert.equal(init.headers['X-Org-Id'], 'org-1');
        return {
          ok: true,
          status: 200,
          async json() {
            return { campaigns: [{ campaign_id: 'camp-ok' }] };
          },
        };
      }
    }

    throw new Error(`Unexpected fetch ${url}`);
  };

  const [r1, r2, r3] = await Promise.all([
    api.getCampaigns(),
    api.getCampaigns(),
    api.getCampaigns(),
  ]);

  assert.equal(refreshCount, 1);
  assert.equal(campaignCalls, 6);
  assert.equal(r1.campaigns[0].campaign_id, 'camp-ok');
  assert.equal(r2.campaigns[0].campaign_id, 'camp-ok');
  assert.equal(r3.campaigns[0].campaign_id, 'camp-ok');
  assert.equal(getStoredAuthSession().accessToken, 'fresh-jwt-2');
  assert.equal(getStoredAuthSession().refreshToken, 'rt-2');
});

await check('Revoked refresh token clears session and notifies auth expiry subscribers', async () => {
  saveStoredAuthSession({
    accessToken: 'expired-jwt-x',
    refreshToken: 'revoked-rt',
    user: { id: 'u-1', org_id: 'org-1', role: 'contributor' },
  });

  let expiredEvents = 0;
  const unsub = subscribeAuthExpired(() => {
    expiredEvents += 1;
  });

  globalThis.fetch = async (url) => {
    if (url === '/api/auth/refresh') {
      return {
        ok: false,
        status: 401,
        async json() {
          return { error: { code: 'SESSION_REVOKED', message: 'Session revoked' } };
        },
      };
    }
    return {
      ok: false,
      status: 401,
      async json() {
        return { error: { code: 'TOKEN_EXPIRED', message: 'Expired' } };
      },
    };
  };

  await assert.rejects(() => apiRequest('/api/orgs/current'), (e) => e.status === 401);
  unsub();
  assert.equal(expiredEvents, 1);
  assert.equal(getStoredAuthSession(), null);
});

const failed = results.filter((r) => !r.passed).length;
console.log(`\nClient Auth Transport Tests: ${results.length - failed}/${results.length} passed.`);
process.exit(failed > 0 ? 1 : 0);
