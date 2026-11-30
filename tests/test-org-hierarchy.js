import assert from 'node:assert/strict';
import { OrganizationService } from '../server/orgs.js';
import { WorkflowService } from '../server/workflow.js';
import { Diagnostics } from '../server/diagnostics.js';
import { OutboxService } from '../server/outbox.js';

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

function createMockOrgDb() {
  const orgs = [
    {
      org_id: 'org-1',
      name: 'Acme Studio',
      slug: 'acme',
      industry: 'Retail',
      default_currency: 'USD',
      spend_ceiling_usd: 50000,
      approval_policy: { require_dual_signoff_above: 50000 },
    },
  ];
  const memberships = [
    { membership_id: 'm1', org_id: 'org-1', user_id: 'u-owner', role: 'org_owner', team_id: 't1', assigned_client_ids: [], status: 'active' },
    { membership_id: 'm2', org_id: 'org-1', user_id: 'u-admin', role: 'org_admin', team_id: 't1', assigned_client_ids: [], status: 'active' },
    { membership_id: 'm3', org_id: 'org-1', user_id: 'u-mgr', role: 'workspace_manager', team_id: 't1', assigned_client_ids: ['cli-1'], status: 'active' },
    { membership_id: 'm4', org_id: 'org-1', user_id: 'u-contrib', role: 'contributor', team_id: 't1', assigned_client_ids: [], status: 'active' },
  ];
  const invitations = [];

  const dbClient = {
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.startsWith('SELECT * FROM organizations WHERE org_id')) {
        const hit = orgs.find((o) => o.org_id === params[0]);
        return { rows: hit ? [hit] : [] };
      }
      if (s.startsWith('SELECT name FROM organizations WHERE org_id')) {
        const hit = orgs.find((o) => o.org_id === params[0]);
        return { rows: hit ? [{ name: hit.name }] : [] };
      }
      if (s.startsWith('DELETE FROM organizations WHERE org_id')) {
        const idx = orgs.findIndex((o) => o.org_id === params[0]);
        if (idx === -1) return { rows: [] };
        const [removed] = orgs.splice(idx, 1);
        return { rows: [removed] };
      }
      if (s.startsWith('SELECT * FROM org_memberships WHERE org_id')) {
        const hit = memberships.find((m) => m.org_id === params[0] && m.user_id === params[1]);
        return { rows: hit ? [hit] : [] };
      }
      if (s.includes('FROM org_memberships') && s.includes("role IN ('org_owner', 'owner')")) {
        const others = memberships.filter((m) => m.org_id === params[0] && m.user_id !== params[1] && m.status === 'active' && m.role === 'org_owner');
        return { rows: [{ cnt: others.length }] };
      }
      if (s.startsWith('UPDATE org_memberships SET role')) {
        const m = memberships.find((x) => x.membership_id === params[6]);
        if (m) {
          m.role = params[0];
          m.team_id = params[1];
          m.status = params[5];
        }
        return { rows: m ? [m] : [] };
      }
      if (s.startsWith('INSERT INTO team_invitations')) {
        const inv = {
          invite_id: params[0],
          org_id: params[1],
          team_id: params[2],
          email: params[3],
          target_role: params[4],
          token_hash: params[5],
          invited_by: params[6],
          status: 'PENDING',
          expires_at: params[7],
        };
        invitations.push(inv);
        return { rows: [inv] };
      }
      return { rows: [] };
    },
  };
  return {
    query: (sql, params) => dbClient.query(sql, params),
    withTransaction: (fn) => fn(dbClient),
    invitations,
    memberships,
    orgs,
  };
}

await check('Org Admin can invite/update managers but CANNOT promote Org Owner or delete Org', async () => {
  const db = createMockOrgDb();
  const orgSvc = new OrganizationService(db);
  const orgAdmin = { id: 'u-admin', name: 'Devon', role: 'org_admin' };
  const orgOwner = { id: 'u-owner', name: 'Sarah', role: 'org_owner' };

  // Org Admin blocked from deleting org
  await assert.rejects(
    () => orgSvc.deleteOrganization('org-1', orgAdmin),
    (e) => e.code === 'ORG_DELETE_FORBIDDEN' && e.status === 403,
  );

  // Org Admin blocked from touching Org Owner or promoting someone to Org Owner
  await assert.rejects(
    () => orgSvc.updateMember('org-1', orgAdmin, 'u-owner', { role: 'contributor' }),
    (e) => e.status === 403,
  );
  await assert.rejects(
    () => orgSvc.updateMember('org-1', orgAdmin, 'u-contrib', { role: 'org_owner' }),
    (e) => e.status === 403,
  );

  // Org Admin CAN invite reviewer
  const inv = await orgSvc.createInvitation('org-1', orgAdmin, { email: 'newrev@acme.com', targetRole: 'reviewer' });
  assert.equal(inv.target_role, 'reviewer');
  assert.ok(inv.invite_token);

  // Org Owner CAN delete org cleanly
  const del = await orgSvc.deleteOrganization('org-1', orgOwner);
  assert.equal(del.deleted, true);
});

await check('Workspace Manager team management is scoped to Contributor/Reviewer/Client/Stakeholder only', async () => {
  const db = createMockOrgDb();
  const orgSvc = new OrganizationService(db);
  const manager = { id: 'u-mgr', name: 'Priya', role: 'workspace_manager' };
  const contrib = { id: 'u-contrib', name: 'Alice', role: 'contributor' };

  // Manager can promote contributor -> reviewer or client_guest
  const updated = await orgSvc.updateMember('org-1', manager, 'u-contrib', { role: 'reviewer' });
  assert.equal(updated.role, 'reviewer');

  // Manager CANNOT elevate anyone to org_admin or workspace_manager
  await assert.rejects(
    () => orgSvc.updateMember('org-1', manager, 'u-contrib', { role: 'org_admin' }),
    (e) => e.status === 403,
  );
  await assert.rejects(
    () => orgSvc.createInvitation('org-1', manager, { email: 'bad@acme.com', targetRole: 'org_admin' }),
    (e) => e.status === 403,
  );

  // Contributor has zero team management privileges
  await assert.rejects(
    () => orgSvc.createInvitation('org-1', contrib, { email: 'peer@acme.com', targetRole: 'contributor' }),
    (e) => e.status === 403,
  );
});

function createMockWorkflowDb() {
  const orgs = [{ org_id: 'org-1', spend_ceiling_usd: 50000 }, { org_id: 'org-2', spend_ceiling_usd: 50000 }];
  const users = [
    { user_id: 'u-mgr', org_id: 'org-1', role: 'workspace_manager', name: 'Priya', email: 'priya@acme.com', assigned_client_ids: ['cli-1'] },
    { user_id: 'u-contrib', org_id: 'org-1', role: 'contributor', name: 'Alice', email: 'alice@acme.com', assigned_client_ids: [] },
    { user_id: 'u-rev', org_id: 'org-1', role: 'reviewer', name: 'Marcus', email: 'marcus@acme.com', assigned_client_ids: [] },
    { user_id: 'u-client', org_id: 'org-1', role: 'client_guest', name: 'Lucas', email: 'lucas@client.com', assigned_client_ids: ['cli-1'] },
    { user_id: 'u-stake', org_id: 'org-1', role: 'stakeholder', name: 'Maya', email: 'maya@exec.com', assigned_client_ids: ['cli-1'] },
    { user_id: 'u-other-org', org_id: 'org-2', role: 'org_owner', name: 'Other', email: 'o@other.com', assigned_client_ids: [] },
  ];
  const campaigns = [];
  const versions = [];
  const decisions = [];
  const discussions = [];
  const notifications = [];

  const client = {
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.startsWith('SELECT spend_ceiling_usd FROM organizations')) {
        const org = orgs.find((o) => o.org_id === params[0]);
        return { rows: org ? [org] : [] };
      }
      if (s.startsWith('INSERT INTO campaigns')) {
        const row = {
          campaign_id: params[0],
          org_id: params[1],
          team_id: params[2],
          client_id: params[3],
          client_name: params[4],
          title: params[5],
          owner_id: params[6],
          assigned_editor_ids: JSON.parse(params[7]),
          assigned_reviewer_ids: JSON.parse(params[8]),
          client_gate_enabled: params[9],
          is_brief_request: params[10],
          status: 'Draft',
          current_version_id: params[11],
          created_at: params[12],
          updated_at: params[12],
        };
        campaigns.push(row);
        return { rows: [row] };
      }
      if (s.startsWith('INSERT INTO campaign_versions')) {
        const ver = {
          version_id: params[0],
          campaign_id: params[1],
          version_no: params[2],
          title: params[3],
          budget: params[7],
          channel: params[6],
        };
        versions.push(ver);
        return { rows: [ver] };
      }
      if (s.startsWith('SELECT * FROM campaigns WHERE campaign_id = $1 AND org_id = $2')) {
        const hit = campaigns.find((c) => c.campaign_id === params[0] && c.org_id === params[1]);
        return { rows: hit ? [hit] : [] };
      }
      if (s.startsWith('SELECT * FROM campaigns WHERE campaign_id = $1')) {
        const hit = campaigns.find((c) => c.campaign_id === params[0]);
        return { rows: hit ? [hit] : [] };
      }
      if (s.startsWith('SELECT * FROM campaign_versions WHERE version_id = $1')) {
        const v = versions.find((x) => x.version_id === params[0]);
        return { rows: v ? [v] : [] };
      }
      if (s.startsWith('SELECT * FROM edit_locks')) {
        return { rows: [] };
      }
      if (s.startsWith('SELECT * FROM approval_decisions WHERE version_id')) {
        const d = decisions.find((x) => x.version_id === params[0]);
        return { rows: d ? [d] : [] };
      }
      if (s.startsWith('SELECT DISTINCT u.user_id')) {
        return { rows: users.filter((u) => u.org_id === params[0] && u.user_id !== params[1] && u.role === 'reviewer') };
      }
      if (s.startsWith("UPDATE campaigns SET status = 'Submitted'")) {
        const c = campaigns.find((x) => x.campaign_id === params[1]);
        if (c) {
          c.status = 'Submitted';
          c.updated_at = params[0];
        }
        return { rows: c ? [c] : [] };
      }
      if (s.startsWith('UPDATE campaigns SET status = $1')) {
        const c = campaigns.find((x) => x.campaign_id === params[2]);
        if (c) {
          c.status = params[0];
          c.updated_at = params[1];
        }
        return { rows: c ? [c] : [] };
      }
      if (s.startsWith('SELECT d.*, u.name as author_name')) {
        const hideInternal = s.includes('AND d.is_internal_only = FALSE');
        const rows = discussions
          .filter((d) => d.campaign_id === params[0] && (!hideInternal || !d.is_internal_only))
          .map((d) => ({ ...d, author_name: 'Author', author_role: 'reviewer', author_email: 'a@acme.com' }));
        return { rows };
      }
      if (s.startsWith('SELECT u.user_id, u.name')) {
        return { rows: users.filter((u) => u.org_id === params[0]) };
      }
      if (s.startsWith('INSERT INTO discussions')) {
        const msg = {
          message_id: params[0],
          org_id: params[1],
          campaign_id: params[2],
          user_id: params[3],
          content: params[4],
          parent_message_id: params[5],
          version_id: params[6],
          version_no: params[7],
          mentions: JSON.parse(params[8]),
          is_internal_only: params[9],
          created_at: params[10],
        };
        discussions.push(msg);
        return { rows: [msg] };
      }
      if (s.startsWith('INSERT INTO notifications')) {
        notifications.push({ notification_id: params[0], org_id: params[1], recipient_id: params[2] });
        return { rows: [] };
      }
      if (s.includes('FROM campaigns c JOIN campaign_versions v') && s.includes('GROUP BY v.channel')) {
        return { rows: [{ channel: 'Social', total_campaigns: 1, total_budget: 60000, avg_conv_rate: 4.0, avg_ctr: 4.5, avg_roi: 4.1, avg_cpa: 22, avg_aov: 100 }] };
      }
      if (s.includes('FROM campaigns c JOIN campaign_versions v')) {
        return { rows: [{ count: 1, total_budget: 60000, avg_conv: 4.0, avg_ctr: 4.5, avg_roi: 4.1, avg_cpa: 22, avg_aov: 100 }] };
      }
      if (s.includes('FROM kpi_metric_snapshots k') && !s.includes('time_bucket')) {
        return { rows: [{ total_impressions: 1000, total_clicks: 50, total_spend: 500, total_conversions: 10, total_revenue: 2500, actual_ctr: 5.0, actual_conv: 20.0, actual_cpa: 50.0, actual_roi: 5.0, actual_aov: 250.0 }] };
      }
      return { rows: [] };
    },
  };
  return {
    query: (sql, params) => client.query(sql, params),
    withTransaction: (fn) => fn(client),
    campaigns,
    discussions,
    notifications,
  };
}

await check('WorkflowService enforces tenant isolation, Tier-1 budget cap, internal notes privacy & analytics blocks', async () => {
  const db = createMockWorkflowDb();
  const diag = new Diagnostics(db);
  const outbox = new OutboxService(db, diag);
  const wf = new WorkflowService(db, diag, outbox);

  const contrib = { id: 'u-contrib', name: 'Alice', role: 'contributor', org_id: 'org-1', assigned_client_ids: [] };
  const mgr = { id: 'u-mgr', name: 'Priya', role: 'workspace_manager', org_id: 'org-1', assigned_client_ids: ['cli-1'] };
  const rev = { id: 'u-rev', name: 'Marcus', role: 'reviewer', org_id: 'org-1', assigned_client_ids: [] };
  const clientUser = { id: 'u-client', name: 'Lucas', role: 'client_guest', org_id: 'org-1', assigned_client_ids: ['cli-1'] };
  const stake = { id: 'u-stake', name: 'Maya', role: 'stakeholder', org_id: 'org-1', assigned_client_ids: ['cli-1'] };
  const otherOrg = { id: 'u-other-org', name: 'Other', role: 'org_owner', org_id: 'org-2', assigned_client_ids: [] };

  // 1. Client brief request sets is_brief_request=true automatically
  const clientBrief = await wf.createCampaign(clientUser, { title: 'Client Q4 Request', budget: 12000 });
  assert.equal(clientBrief.is_brief_request, true);
  assert.equal(clientBrief.client_id, 'cli-1');

  // 2. Contributor creates $60k campaign for cli-1 and submits
  const camp = await wf.createCampaign(contrib, { title: 'Acme High Budget Launch', client_id: 'cli-1', budget: 60000 });
  await wf.submitCampaign(camp.campaign_id, contrib);

  // 3. Cross-tenant user gets null / 404 on another org's campaign
  assert.equal(await wf.getCampaign(camp.campaign_id, otherOrg.org_id), null);
  await assert.rejects(() => wf.submitCampaign(camp.campaign_id, otherOrg), (e) => e.status === 404);

  // 4. Workspace Manager blocked on >= $50k decision (TIER_1_BUDGET_EXCEEDED), Reviewer succeeds
  await assert.rejects(
    () => wf.makeDecision(camp.campaign_id, mgr, { versionId: camp.current_version_id, decision: 'APPROVED', reason: 'Over cap check' }),
    (e) => e.code === 'TIER_1_BUDGET_EXCEEDED' && e.status === 403,
  );
  const approved = await wf.makeDecision(camp.campaign_id, rev, { versionId: camp.current_version_id, decision: 'APPROVED', reason: 'Compliance approved' });
  assert.equal(approved.decision_type, 'APPROVED');
  assert.equal((await wf.getCampaign(camp.campaign_id)).status, 'Approved');

  // 5. Internal notes: Contributor sees them; Client Guest is stripped + blocked from posting internal notes; Stakeholder is read-only
  await wf.postDiscussionMessage(camp.campaign_id, rev, { content: 'Margin cap 42% @Alice @Lucas', isInternalOnly: true });
  const contribNotes = await wf.getDiscussions(camp.campaign_id, { user: contrib });
  const clientNotes = await wf.getDiscussions(camp.campaign_id, { user: clientUser });
  assert.equal(contribNotes.some((m) => m.is_internal_only), true);
  assert.equal(clientNotes.some((m) => m.is_internal_only), false);
  // Internal note mention should notify Alice, NOT client Lucas
  assert.equal(db.notifications.some((n) => n.recipient_id === 'u-client'), false);
  assert.equal(db.notifications.some((n) => n.recipient_id === 'u-contrib'), true);

  await assert.rejects(
    () => wf.postDiscussionMessage(camp.campaign_id, clientUser, { content: 'Hidden', isInternalOnly: true }),
    (e) => e.code === 'INTERNAL_NOTES_FORBIDDEN' && e.status === 403,
  );
  await assert.rejects(
    () => wf.postDiscussionMessage(camp.campaign_id, stake, { content: 'Feedback', isInternalOnly: false }),
    (e) => e.code === 'READ_ONLY_STAKEHOLDER' && e.status === 403,
  );

  // 6. Analytics: Client Guest & Contributor blocked; Workspace Manager permitted for assigned_clients
  await assert.rejects(() => wf.getAnalytics({ user: clientUser }), (e) => e.code === 'ANALYTICS_FORBIDDEN' && e.status === 403);
  await assert.rejects(() => wf.getAnalytics({ user: contrib }), (e) => e.code === 'ANALYTICS_FORBIDDEN' && e.status === 403);
  const mgrAnalytics = await wf.getAnalytics({ user: mgr });
  assert.equal(mgrAnalytics.summary.totalCampaigns, 1);
});

const failed = results.filter((r) => !r.passed).length;
console.log(`\nOrg & Hierarchy Tests: ${results.length - failed}/${results.length} passed.`);
process.exit(failed > 0 ? 1 : 0);
