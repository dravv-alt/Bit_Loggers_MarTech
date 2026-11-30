import assert from 'node:assert/strict';
import {
  CAMPAIGN_STAGES,
  CAMPAIGN_TRANSITIONS,
  ORG_ROLES,
  ROLE_CAPABILITY_MATRIX,
  assertCampaignTransition,
  evaluateCampaignCapabilities,
  evaluateLockState,
  evaluateOrgCapabilities,
  getStateMachineCatalog,
  normalizeCampaignStage,
  normalizeRole,
} from '../server/state-machines.js';

const orgOwner = { id: 'usr-owner-1', name: 'Sarah Jenkins', role: 'org_owner' };
const orgAdmin = { id: 'usr-admin-1', name: 'Devon Brooks', role: 'org_admin' };
const manager = { id: 'usr-manager-1', name: 'Priya Nair', role: 'workspace_manager', assigned_client_ids: ['cli-acme'] };
const marketer = { id: 'usr-marketer-1', name: 'Alice Cooper', role: 'marketer' };
const otherMarketer = { id: 'usr-marketer-2', name: 'Bob Jones', role: 'marketer' };
const reviewer = { id: 'usr-reviewer-1', name: 'Marcus Vance', role: 'reviewer' };
const clientGuest = { id: 'usr-client-1', name: 'Lucas Thorne', role: 'client_guest', assigned_client_ids: ['cli-acme'] };
const stakeholder = { id: 'usr-stake-1', name: 'Maya Lin', role: 'stakeholder', assigned_client_ids: ['cli-acme'] };
const adminOwner = { id: 'usr-admin-own', name: 'Maya Admin', role: 'admin' };

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push({ name, passed: true });
    console.log(`[PASS] ${name}`);
  } catch (err) {
    results.push({ name, passed: false, error: err.message });
    console.error(`[FAIL] ${name}: ${err.message}`);
  }
}

check('Catalog exposes all 6 explicit machines cleanly', () => {
  const catalog = getStateMachineCatalog({ outboxFailing: false, aiFailing: false });
  assert.equal(Object.keys(catalog.machines).length, 6);
  assert.ok(catalog.machines.campaign_lifecycle.states.Approved);
  assert.equal(catalog.machines.outbox_delivery.maxAttempts, 3);
});

check('Legacy alias normalization maps Revised -> Draft and InReview -> Submitted', () => {
  assert.equal(normalizeCampaignStage('Revised'), 'Draft');
  assert.equal(normalizeCampaignStage('InReview'), 'Submitted');
  assert.equal(normalizeCampaignStage('Changes Requested'), 'ChangesRequested');
  assert.equal(normalizeCampaignStage('unknown'), 'Draft');
});

check('Lifecycle blocks invalid transitions (Approved -> Submit, Draft -> Approve)', () => {
  const campApproved = { campaign_id: 'c1', owner_id: marketer.id, status: 'Approved' };
  assert.throws(
    () => assertCampaignTransition('Approved', 'SUBMIT_FOR_REVIEW', marketer, campApproved),
    (e) => e.code === 'INVALID_TRANSITION' && e.status === 409 && e.transition?.from_state === 'Approved',
  );

  const campDraft = { campaign_id: 'c1', owner_id: marketer.id, status: 'Draft' };
  assert.throws(
    () => assertCampaignTransition('Draft', 'APPROVE_VERSION', reviewer, campDraft),
    (e) => e.code === 'INVALID_TRANSITION' && e.status === 409 && e.transition?.allowed_from.includes('Submitted'),
  );
});

check('Separation of duties blocks self-approval even for admin owner', () => {
  const adminCamp = { campaign_id: 'c2', owner_id: adminOwner.id, status: 'Submitted' };
  assert.throws(
    () => assertCampaignTransition('Submitted', 'APPROVE_VERSION', adminOwner, adminCamp),
    (e) => e.code === 'FORBIDDEN' && e.status === 403,
  );
  const caps = evaluateCampaignCapabilities(adminCamp, adminOwner);
  assert.equal(caps.can_review, false);
  assert.ok(caps.review_blocked_reason.toLowerCase().includes('separation of duties'));
});

check('Non-owner marketer cannot review or edit submitted campaign', () => {
  const camp = { campaign_id: 'c3', owner_id: marketer.id, status: 'Submitted' };
  const caps = evaluateCampaignCapabilities(camp, otherMarketer);
  assert.equal(caps.can_review, false);
  assert.equal(caps.can_edit, false);
  assert.equal(caps.can_schedule, false);
});

check('Edit lease expires cleanly when expires_at <= now', () => {
  const past = new Date(Date.now() - 5000).toISOString();
  const future = new Date(Date.now() + 120000).toISOString();
  const expiredState = evaluateLockState({ user_id: reviewer.id, holder_name: reviewer.name, expires_at: past }, marketer.id);
  assert.equal(expiredState.status, 'expired');
  assert.equal(expiredState.remaining_seconds, 0);

  const activeForeign = evaluateLockState({ user_id: reviewer.id, holder_name: reviewer.name, expires_at: future }, marketer.id);
  assert.equal(activeForeign.status, 'held_by_other');
  assert.ok(activeForeign.remaining_seconds > 100);

  const capsLocked = evaluateCampaignCapabilities(
    { campaign_id: 'c4', owner_id: marketer.id, status: 'Draft' },
    marketer,
    { activeLock: { user_id: reviewer.id, holder_name: reviewer.name, expires_at: future } },
  );
  assert.equal(capsLocked.can_edit, false);
  assert.equal(capsLocked.can_submit, false);
});

check('Schedule capability requires Approved/Scheduled and owner/admin', () => {
  const camp = { campaign_id: 'c5', owner_id: marketer.id, status: 'Approved' };
  const dec = { version_id: 'v1', decision_type: 'APPROVED' };
  const marketerCaps = evaluateCampaignCapabilities(camp, marketer, { currentVersionDecision: dec });
  const reviewerCaps = evaluateCampaignCapabilities(camp, reviewer, { currentVersionDecision: dec });
  assert.equal(marketerCaps.can_schedule, true);
  assert.equal(reviewerCaps.can_schedule, false);
});

check('Unschedule transition moves Scheduled -> Approved and requires owner/admin', () => {
  const schedCamp = { campaign_id: 'c5b', owner_id: marketer.id, status: 'Scheduled' };
  const nextStage = assertCampaignTransition('Scheduled', 'UNSCHEDULE_FLIGHT', marketer, schedCamp);
  assert.equal(nextStage, 'Approved');

  // Non-owner marketer cannot unschedule
  assert.throws(
    () => assertCampaignTransition('Scheduled', 'UNSCHEDULE_FLIGHT', otherMarketer, schedCamp),
    (e) => e.code === 'FORBIDDEN' && e.status === 403,
  );

  // Admin can unschedule
  const adminNext = assertCampaignTransition('Scheduled', 'UNSCHEDULE_FLIGHT', adminOwner, schedCamp);
  assert.equal(adminNext, 'Approved');

  // Cannot unschedule Draft or Submitted
  assert.throws(
    () => assertCampaignTransition('Draft', 'UNSCHEDULE_FLIGHT', marketer, { campaign_id: 'c5c', owner_id: marketer.id, status: 'Draft' }),
    (e) => e.code === 'INVALID_TRANSITION' && e.status === 409,
  );
});

check('Complete campaign transition moves Scheduled -> Completed and seals lifecycle', () => {
  const schedCamp = { campaign_id: 'c5d', owner_id: marketer.id, status: 'Scheduled' };
  const nextStage = assertCampaignTransition('Scheduled', 'COMPLETE_CAMPAIGN', marketer, schedCamp);
  assert.equal(nextStage, 'Completed');

  // Cannot complete Draft or Approved directly
  assert.throws(
    () => assertCampaignTransition('Approved', 'COMPLETE_CAMPAIGN', marketer, { campaign_id: 'c5e', owner_id: marketer.id, status: 'Approved' }),
    (e) => e.code === 'INVALID_TRANSITION' && e.status === 409,
  );
});

check('Completed campaigns are terminal for revisions', () => {
  const camp = { campaign_id: 'c6', owner_id: marketer.id, status: 'Completed' };
  assert.throws(
    () => assertCampaignTransition('Completed', 'REVISE_VERSION', marketer, camp),
    (e) => e.code === 'INVALID_TRANSITION' && CAMPAIGN_STAGES.Completed.terminal === true,
  );
  assert.ok(CAMPAIGN_TRANSITIONS.REVISE_VERSION.from.includes('Approved'));
});

check('7-Role Hierarchy & 9 Capability Domains match governance specification', () => {
  assert.equal(Object.keys(ORG_ROLES).length, 7);
  assert.equal(Object.keys(ROLE_CAPABILITY_MATRIX).length, 9);
  assert.equal(normalizeRole('marketer'), 'contributor');
  assert.equal(normalizeRole('lead'), 'workspace_manager');
  assert.equal(normalizeRole('viewer'), 'stakeholder');

  const ownerCaps = evaluateOrgCapabilities(orgOwner);
  const adminCaps = evaluateOrgCapabilities(orgAdmin);
  assert.equal(ownerCaps.can_delete_org, true);
  assert.equal(ownerCaps.can_manage_billing_sso, true);
  assert.equal(adminCaps.can_delete_org, false);
  assert.equal(adminCaps.can_manage_billing_sso, true);
  assert.equal(adminCaps.team_management_scope, 'full');
  assert.equal(evaluateOrgCapabilities(manager).team_management_scope, 'workspace_scoped');
});

check('Workspace Manager enforces Tier-1 budget cap (<$50k pass, >=$50k block)', () => {
  const smallCamp = { campaign_id: 'c7a', owner_id: marketer.id, status: 'Submitted', budget: 25000 };
  const bigCamp = { campaign_id: 'c7b', owner_id: marketer.id, status: 'Submitted', budget: 75000 };

  assert.equal(assertCampaignTransition('Submitted', 'APPROVE_VERSION', manager, smallCamp, { spendCeilingUsd: 50000 }), 'Approved');
  assert.throws(
    () => assertCampaignTransition('Submitted', 'APPROVE_VERSION', manager, bigCamp, { spendCeilingUsd: 50000 }),
    (e) => e.code === 'TIER_1_BUDGET_EXCEEDED' && e.status === 403,
  );
  // Org Admin & Reviewer override Tier-1 limit
  assert.equal(assertCampaignTransition('Submitted', 'APPROVE_VERSION', orgAdmin, bigCamp, { spendCeilingUsd: 50000 }), 'Approved');
  assert.equal(assertCampaignTransition('Submitted', 'APPROVE_VERSION', reviewer, bigCamp, { spendCeilingUsd: 50000 }), 'Approved');
});

check('External Client Guest & Stakeholder respect privacy, comment, and analytics walls', () => {
  const clientCaps = evaluateOrgCapabilities(clientGuest);
  const stakeCaps = evaluateOrgCapabilities(stakeholder);
  const contribCaps = evaluateOrgCapabilities(marketer);

  // Internal notes: Contributor/Stakeholder can read; Client Guest is strictly blocked
  assert.equal(contribCaps.can_view_internal_notes, true);
  assert.equal(stakeCaps.can_view_internal_notes, true);
  assert.equal(clientCaps.can_view_internal_notes, false);

  // Client-visible comments: Client Guest can post, Stakeholder is view-only
  assert.equal(clientCaps.can_post_client_comments, true);
  assert.equal(stakeCaps.can_post_client_comments, false);

  // Cross-client analytics: Manager/Stakeholder scoped to assigned clients; Client/Contributor blocked
  assert.equal(evaluateOrgCapabilities(manager).analytics_scope, 'assigned_clients');
  assert.equal(stakeCaps.analytics_scope, 'assigned_clients');
  assert.equal(clientCaps.can_view_cross_client_analytics, false);
  assert.equal(contribCaps.can_view_cross_client_analytics, false);

  // Client guest can only approve client-gate / assigned client campaigns
  const unlinkedCamp = { campaign_id: 'c8a', owner_id: marketer.id, status: 'Submitted', client_id: 'cli-other', client_gate_enabled: false };
  const linkedCamp = { campaign_id: 'c8b', owner_id: marketer.id, status: 'Submitted', client_id: 'cli-acme', client_gate_enabled: true };
  assert.throws(
    () => assertCampaignTransition('Submitted', 'APPROVE_VERSION', clientGuest, unlinkedCamp),
    (e) => e.code === 'CLIENT_GATE_FORBIDDEN' && e.status === 403,
  );
  assert.equal(assertCampaignTransition('Submitted', 'APPROVE_VERSION', clientGuest, linkedCamp), 'Approved');
});

const failed = results.filter((r) => !r.passed).length;
console.log(`\nState Machine Tests: ${results.length - failed}/${results.length} passed.`);
process.exit(failed > 0 ? 1 : 0);

