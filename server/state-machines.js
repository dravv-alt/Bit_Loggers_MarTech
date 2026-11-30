/**
 * ====================================================================
 * CAMPAIGNGRID — DECLARATIVE STATE MACHINE REGISTRY & GUARD ENGINE
 * Single authoritative source of truth across UX, DX, and AX:
 *   1. CAMPAIGN_LIFECYCLE_MACHINE (Draft -> Submitted -> Approved/ChangesRequested/Rejected -> Scheduled -> Completed)
 *   2. EDIT_LEASE_MACHINE (unlocked | held_by_me | held_by_other | expired)
 *   3. OUTBOX_DELIVERY_MACHINE (PENDING -> PROCESSING -> PROCESSED | FAILED)
 *   4. OFFLINE_SYNC_MACHINE (PENDING -> SYNCING -> SYNCED | FAILED)
 *   5. DIAGNOSTIC_OUTCOME_MACHINE (INFO | SUCCESS | WARNING | FAILURE)
 * ====================================================================
 */

export const ORG_ROLES = Object.freeze({
  org_owner: { id: 'org_owner', label: 'Org Owner', rank: 700 },
  org_admin: { id: 'org_admin', label: 'Org Admin', rank: 600 },
  workspace_manager: { id: 'workspace_manager', label: 'Workspace / Campaign Manager', rank: 500 },
  contributor: { id: 'contributor', label: 'Contributor / Editor', rank: 400 },
  reviewer: { id: 'reviewer', label: 'Reviewer / Approver', rank: 300 },
  client_guest: { id: 'client_guest', label: 'External Client / Guest', rank: 200 },
  stakeholder: { id: 'stakeholder', label: 'Read-Only Stakeholder', rank: 100 },
});

export const ROLE_CAPABILITY_MATRIX = Object.freeze({
  org_governance_billing: {
    label: 'Org Governance, SSO & Billing',
    org_owner: 'full',
    org_admin: 'billing_security_no_delete_org',
    workspace_manager: 'none',
    contributor: 'none',
    reviewer: 'none',
    client_guest: 'none',
    stakeholder: 'none',
  },
  team_group_management: {
    label: 'Team & User Group Management',
    org_owner: 'full',
    org_admin: 'full',
    workspace_manager: 'workspace_scoped',
    contributor: 'none',
    reviewer: 'none',
    client_guest: 'none',
    stakeholder: 'none',
  },
  resource_creation: {
    label: 'Resource Creation / Schema / Briefs',
    org_owner: 'full',
    org_admin: 'full',
    workspace_manager: 'full',
    contributor: 'create_drafts',
    reviewer: 'none',
    client_guest: 'request_only',
    stakeholder: 'none',
  },
  asset_campaign_editing: {
    label: 'Asset & Campaign Editing',
    org_owner: 'full',
    org_admin: 'full',
    workspace_manager: 'full',
    contributor: 'own_or_assigned',
    reviewer: 'none',
    client_guest: 'none',
    stakeholder: 'none',
  },
  approval_gates: {
    label: 'Approval Gates (Sign-off / Reject)',
    org_owner: 'override',
    org_admin: 'override',
    workspace_manager: 'tier_1',
    contributor: 'none',
    reviewer: 'assigned_gates',
    client_guest: 'client_signoff',
    stakeholder: 'none',
  },
  scheduling_publishing: {
    label: 'Scheduling & Live Publishing',
    org_owner: 'full',
    org_admin: 'full',
    workspace_manager: 'full_post_approval',
    contributor: 'request_publish',
    reviewer: 'none',
    client_guest: 'none',
    stakeholder: 'none',
  },
  internal_notes: {
    label: 'Internal-Only Notes & Agency Chat',
    org_owner: 'full',
    org_admin: 'full',
    workspace_manager: 'full',
    contributor: 'full',
    reviewer: 'internal_only',
    client_guest: 'blocked',
    stakeholder: 'internal_only',
  },
  client_comments: {
    label: 'Client-Visible Comments',
    org_owner: 'full',
    org_admin: 'full',
    workspace_manager: 'full',
    contributor: 'full',
    reviewer: 'full',
    client_guest: 'full',
    stakeholder: 'view_only',
  },
  cross_client_analytics: {
    label: 'Cross-Client Analytics & Margins',
    org_owner: 'full',
    org_admin: 'full',
    workspace_manager: 'assigned_clients',
    contributor: 'none',
    reviewer: 'none',
    client_guest: 'blocked',
    stakeholder: 'assigned_clients',
  },
});

export function normalizeRole(rawRole) {
  const r = String(rawRole || 'contributor').trim().toLowerCase();
  switch (r) {
    case 'org_owner':
    case 'owner':
      return 'org_owner';
    case 'org_admin':
    case 'admin':
      return 'org_admin';
    case 'workspace_manager':
    case 'campaign_manager':
    case 'manager':
    case 'lead':
      return 'workspace_manager';
    case 'contributor':
    case 'editor':
    case 'marketer':
      return 'contributor';
    case 'reviewer':
    case 'approver':
      return 'reviewer';
    case 'client_guest':
    case 'client':
    case 'guest':
      return 'client_guest';
    case 'stakeholder':
    case 'viewer':
    case 'read_only':
      return 'stakeholder';
    default:
      return 'contributor';
  }
}

export function evaluateOrgCapabilities(user, { spendCeilingUsd = 50000 } = {}) {
  const role = normalizeRole(user?.role);
  const roleMeta = ORG_ROLES[role] || ORG_ROLES.contributor;
  const domainPermissions = {};
  for (const [domain, row] of Object.entries(ROLE_CAPABILITY_MATRIX)) {
    domainPermissions[domain] = row[role];
  }
  return {
    role,
    role_label: roleMeta.label,
    rank: roleMeta.rank,
    spend_ceiling_usd: Number(spendCeilingUsd) || 50000,
    can_delete_org: role === 'org_owner',
    can_manage_billing_sso: role === 'org_owner' || role === 'org_admin',
    team_management_scope: domainPermissions.team_group_management,
    brief_creation_scope: domainPermissions.resource_creation,
    editing_scope: domainPermissions.asset_campaign_editing,
    approval_scope: domainPermissions.approval_gates,
    publishing_scope: domainPermissions.scheduling_publishing,
    internal_notes_scope: domainPermissions.internal_notes,
    client_comments_scope: domainPermissions.client_comments,
    analytics_scope: domainPermissions.cross_client_analytics,
    can_view_internal_notes: domainPermissions.internal_notes !== 'blocked',
    can_post_internal_notes: ['org_owner', 'org_admin', 'workspace_manager', 'contributor', 'reviewer'].includes(role),
    can_view_client_comments: true,
    can_post_client_comments: domainPermissions.client_comments === 'full',
    can_view_cross_client_analytics: ['full', 'assigned_clients'].includes(domainPermissions.cross_client_analytics),
    domains: domainPermissions,
  };
}

export const CAMPAIGN_STAGES = Object.freeze({
  Draft: {
    id: 'Draft',
    label: 'Draft',
    tone: 'neutral',
    terminal: false,
    description: 'Editable working proposal version before formal review.',
  },
  Submitted: {
    id: 'Submitted',
    label: 'Awaiting review',
    tone: 'yellow',
    terminal: false,
    description: 'Locked for compliance/strategist review signoff on the active version.',
  },
  ChangesRequested: {
    id: 'ChangesRequested',
    label: 'Changes requested',
    tone: 'orange',
    terminal: false,
    description: 'Reviewer requested revisions before another submission.',
  },
  Approved: {
    id: 'Approved',
    label: 'Approved',
    tone: 'cyan',
    terminal: false,
    description: 'Approved on the current version and eligible for flight scheduling.',
  },
  Scheduled: {
    id: 'Scheduled',
    label: 'Scheduled',
    tone: 'lime',
    terminal: false,
    description: 'Conflict-free flight window booked on the channel calendar.',
  },
  Rejected: {
    id: 'Rejected',
    label: 'Rejected',
    tone: 'rose',
    terminal: false,
    description: 'Rejected by reviewer; can be revised into a fresh proposal version if revisited.',
  },
  Completed: {
    id: 'Completed',
    label: 'Completed',
    tone: 'neutral',
    terminal: true,
    description: 'Completed historical flight; immutable.',
  },
});

export const CAMPAIGN_TRANSITIONS = Object.freeze({
  CREATE_CAMPAIGN: {
    event: 'CREATE_CAMPAIGN',
    label: 'Create draft',
    from: [],
    to: 'Draft',
    allowedRoles: ['org_owner', 'org_admin', 'workspace_manager', 'contributor', 'client_guest'],
    requiresOwnerUnlessAdmin: false,
    forbidsOwner: false,
    description: 'Create campaign shell (or client brief request) with immutable version v1 in Draft.',
  },
  REVISE_VERSION: {
    event: 'REVISE_VERSION',
    label: 'Revise version',
    from: ['Draft', 'Submitted', 'ChangesRequested', 'Approved', 'Scheduled', 'Rejected'],
    to: 'Draft',
    allowedRoles: ['org_owner', 'org_admin', 'workspace_manager', 'contributor'],
    requiresOwnerUnlessAdmin: true,
    forbidsOwner: false,
    description: 'Snapshot immutable next version v(N+1) and promote back to Draft.',
  },
  SUBMIT_FOR_REVIEW: {
    event: 'SUBMIT_FOR_REVIEW',
    label: 'Submit for review',
    from: ['Draft', 'ChangesRequested'],
    to: 'Submitted',
    allowedRoles: ['org_owner', 'org_admin', 'workspace_manager', 'contributor'],
    requiresOwnerUnlessAdmin: true,
    forbidsOwner: false,
    description: 'Submit Draft or revised proposal version to reviewer queue.',
  },
  APPROVE_VERSION: {
    event: 'APPROVE_VERSION',
    label: 'Approve',
    from: ['Submitted'],
    to: 'Approved',
    allowedRoles: ['org_owner', 'org_admin', 'workspace_manager', 'reviewer', 'client_guest'],
    requiresOwnerUnlessAdmin: false,
    forbidsOwner: true,
    requiresReason: true,
    description: 'Approve current submitted version (requires non-owner approver within budget/gate scope + reason).',
  },
  REQUEST_CHANGES: {
    event: 'REQUEST_CHANGES',
    label: 'Request changes',
    from: ['Submitted'],
    to: 'ChangesRequested',
    allowedRoles: ['org_owner', 'org_admin', 'workspace_manager', 'reviewer', 'client_guest'],
    requiresOwnerUnlessAdmin: false,
    forbidsOwner: true,
    requiresReason: true,
    description: 'Return submitted version to author with mandatory rationale.',
  },
  REJECT_VERSION: {
    event: 'REJECT_VERSION',
    label: 'Reject',
    from: ['Submitted'],
    to: 'Rejected',
    allowedRoles: ['org_owner', 'org_admin', 'workspace_manager', 'reviewer', 'client_guest'],
    requiresOwnerUnlessAdmin: false,
    forbidsOwner: true,
    requiresReason: true,
    description: 'Reject submitted version with mandatory rationale.',
  },
  SCHEDULE_FLIGHT: {
    event: 'SCHEDULE_FLIGHT',
    label: 'Schedule flight',
    from: ['Approved', 'Scheduled'],
    to: 'Scheduled',
    allowedRoles: ['org_owner', 'org_admin', 'workspace_manager', 'contributor'],
    requiresOwnerUnlessAdmin: true,
    forbidsOwner: false,
    requiresApprovedCurrentVersion: true,
    description: 'Lock an approved current version onto a non-overlapping channel flight window.',
  },
  UNSCHEDULE_FLIGHT: {
    event: 'UNSCHEDULE_FLIGHT',
    label: 'Unschedule flight',
    from: ['Scheduled'],
    to: 'Approved',
    allowedRoles: ['org_owner', 'org_admin', 'workspace_manager', 'contributor'],
    requiresOwnerUnlessAdmin: true,
    forbidsOwner: false,
    description: 'Release booked flight window and return campaign to Approved stage.',
  },
  COMPLETE_CAMPAIGN: {
    event: 'COMPLETE_CAMPAIGN',
    label: 'Complete campaign',
    from: ['Scheduled'],
    to: 'Completed',
    allowedRoles: ['org_owner', 'org_admin', 'workspace_manager', 'contributor'],
    requiresOwnerUnlessAdmin: true,
    forbidsOwner: false,
    description: 'Mark flight as completed and permanently archive; immutable.',
  },
});

export const EDIT_LEASE_MACHINE = Object.freeze({
  ttlSeconds: 300,
  states: ['unlocked', 'held_by_me', 'held_by_other', 'expired'],
  transitions: [
    { event: 'ACQUIRE_LEASE', from: ['unlocked', 'expired', 'held_by_me'], to: 'held_by_me' },
    { event: 'RELEASE_LEASE', from: ['held_by_me'], to: 'unlocked' },
    { event: 'LEASE_TTL_ELAPSED', from: ['held_by_me', 'held_by_other'], to: 'expired' },
  ],
});

export const OUTBOX_DELIVERY_MACHINE = Object.freeze({
  maxAttempts: 3,
  states: ['PENDING', 'PROCESSING', 'PROCESSED', 'FAILED'],
  transitions: [
    { event: 'CLAIM_EVENT', from: ['PENDING', 'FAILED'], to: 'PROCESSING' },
    { event: 'DELIVERY_SUCCEEDED', from: ['PROCESSING'], to: 'PROCESSED' },
    { event: 'DELIVERY_RETRY_SCHEDULED', from: ['PROCESSING'], to: 'PENDING' },
    { event: 'DELIVERY_FAILED_OR_EXHAUSTED', from: ['PROCESSING'], to: 'FAILED' },
  ],
});

export const OFFLINE_SYNC_MACHINE = Object.freeze({
  states: ['PENDING', 'SYNCING', 'SYNCED', 'FAILED'],
  supportedActionTypes: [
    'CREATE_CAMPAIGN',
    'UPDATE_CAMPAIGN',
    'SAVE_DRAFT',
    'SUBMIT_CAMPAIGN',
    'MAKE_DECISION',
    'SCHEDULE_CAMPAIGN',
    'POST_DISCUSSION',
  ],
  transitions: [
    { event: 'ENQUEUE', from: [], to: 'PENDING' },
    { event: 'BEGIN_DRAIN', from: ['PENDING', 'FAILED'], to: 'SYNCING' },
    { event: 'SYNC_ACK', from: ['SYNCING'], to: 'SYNCED' },
    { event: 'SYNC_ERROR', from: ['SYNCING'], to: 'FAILED' },
  ],
});

export const DIAGNOSTIC_OUTCOME_MACHINE = Object.freeze({
  outcomes: {
    INFO: { id: 'INFO', label: 'Info', tone: 'blue' },
    SUCCESS: { id: 'SUCCESS', label: 'Success', tone: 'lime' },
    WARNING: { id: 'WARNING', label: 'Warning', tone: 'yellow' },
    FAILURE: { id: 'FAILURE', label: 'Failure', tone: 'rose' },
  },
});

export function normalizeCampaignStage(rawStatus) {
  const s = String(rawStatus || 'Draft').trim();
  const lower = s.toLowerCase();
  if (lower === 'revised' || lower === 'draft') return 'Draft';
  if (lower === 'submitted' || lower === 'inreview' || lower === 'in review' || lower === 'needs review' || lower === 'awaiting review') {
    return 'Submitted';
  }
  if (lower === 'changesrequested' || lower === 'changes_requested' || lower === 'changes requested' || lower === 'changes') {
    return 'ChangesRequested';
  }
  if (lower === 'approved') return 'Approved';
  if (lower === 'scheduled') return 'Scheduled';
  if (lower === 'rejected') return 'Rejected';
  if (lower === 'completed') return 'Completed';
  return CAMPAIGN_STAGES[s] ? s : 'Draft';
}

export function validEventsFromStage(stage) {
  const normalized = normalizeCampaignStage(stage);
  return Object.values(CAMPAIGN_TRANSITIONS)
    .filter((t) => t.from.includes(normalized))
    .map((t) => ({
      event: t.event,
      target_stage: t.to,
      label: t.label,
      allowed_roles: t.allowedRoles,
    }));
}

export function createWorkflowError({
  status = 409,
  code = 'INVALID_TRANSITION',
  message,
  event = null,
  fromState = null,
  allowedFrom = null,
  allowedTransitions = null,
  extra = {},
}) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  err.transition = {
    machine: 'campaign_lifecycle',
    event,
    from_state: fromState,
    allowed_from: allowedFrom,
    allowed_transitions: allowedTransitions || (fromState ? validEventsFromStage(fromState) : []),
  };
  Object.assign(err, extra);
  return err;
}

export function assertCampaignTransition(
  currentStatus,
  eventName,
  user,
  campaign = null,
  { spendCeilingUsd = 50000, campaignBudget = null } = {},
) {
  const spec = CAMPAIGN_TRANSITIONS[eventName];
  if (!spec) {
    throw createWorkflowError({
      status: 400,
      code: 'UNKNOWN_TRANSITION',
      message: `Unknown workflow transition event: ${eventName}`,
      event: eventName,
    });
  }

  const normalized = currentStatus ? normalizeCampaignStage(currentStatus) : null;
  const role = normalizeRole(user?.role);

  if (!spec.allowedRoles.includes(role)) {
    throw createWorkflowError({
      status: 403,
      code: 'FORBIDDEN',
      message: `Action "${spec.label}" is not permitted for role "${ORG_ROLES[role]?.label || role}".`,
      event: eventName,
      fromState: normalized,
      allowedFrom: spec.from,
    });
  }

  const isPrivilegedManager = ['org_owner', 'org_admin', 'workspace_manager'].includes(role);
  const assignedEditors = Array.isArray(campaign?.assigned_editor_ids) ? campaign.assigned_editor_ids : [];
  const isAssignedEditor = Boolean(user?.id && assignedEditors.includes(user.id));

  if (campaign && spec.requiresOwnerUnlessAdmin) {
    if (campaign.owner_id !== user.id && !isPrivilegedManager && !isAssignedEditor) {
      throw createWorkflowError({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Only the campaign owner, an assigned editor, or a workspace manager/admin can perform this action.',
        event: eventName,
        fromState: normalized,
        allowedFrom: spec.from,
      });
    }
  }

  if (campaign && spec.forbidsOwner && campaign.owner_id === user.id) {
    throw createWorkflowError({
      status: 403,
      code: 'FORBIDDEN',
      message: 'Self-approval violation: You cannot review or approve your own campaign.',
      event: eventName,
      fromState: normalized,
      allowedFrom: spec.from,
    });
  }

  // Tier-1 Budget Gate for Workspace / Campaign Manager (< spendCeilingUsd, e.g. <$50k)
  if (['APPROVE_VERSION', 'REQUEST_CHANGES', 'REJECT_VERSION'].includes(eventName)) {
    const effectiveBudget = Number(campaignBudget ?? campaign?.budget ?? campaign?.current_version?.budget ?? 0);
    if (role === 'workspace_manager' && effectiveBudget >= Number(spendCeilingUsd || 50000)) {
      throw createWorkflowError({
        status: 403,
        code: 'TIER_1_BUDGET_EXCEEDED',
        message: `Workspace Manager sign-off is capped at Tier-1 budgets under $${Number(spendCeilingUsd || 50000).toLocaleString('en-US')}. Escalate to Compliance Reviewer or Org Admin/Owner.`,
        event: eventName,
        fromState: normalized,
        allowedFrom: spec.from,
      });
    }
    if (role === 'client_guest') {
      const revList = Array.isArray(campaign?.assigned_reviewer_ids) ? campaign.assigned_reviewer_ids : [];
      const userClients = Array.isArray(user?.assigned_client_ids) ? user.assigned_client_ids : [];
      const clientAuthorized =
        Boolean(campaign?.client_gate_enabled) ||
        (user?.id && revList.includes(user.id)) ||
        (campaign?.client_id && userClients.includes(campaign.client_id));
      if (!clientAuthorized) {
        throw createWorkflowError({
          status: 403,
          code: 'CLIENT_GATE_FORBIDDEN',
          message: 'External Client approval is restricted to assigned client sign-off gates.',
          event: eventName,
          fromState: normalized,
          allowedFrom: spec.from,
        });
      }
    }
  }

  if (normalized && spec.from.length > 0 && !spec.from.includes(normalized)) {
    const validHere = validEventsFromStage(normalized).map((v) => v.event);
    throw createWorkflowError({
      status: 409,
      code: 'INVALID_TRANSITION',
      message: `Cannot ${spec.label.toLowerCase()} while campaign is in "${normalized}" stage. Allowed from: ${spec.from.join(', ')}.`,
      event: eventName,
      fromState: normalized,
      allowedFrom: spec.from,
      allowedTransitions: validHere,
    });
  }

  return spec.to;
}

export function evaluateLockState(lock, currentUserId, now = new Date()) {
  if (!lock || !lock.expires_at) {
    return {
      status: 'unlocked',
      holder_id: null,
      holder_name: null,
      expires_at: null,
      remaining_seconds: 0,
    };
  }
  const expiresMs = Date.parse(lock.expires_at);
  const nowMs = now.getTime();
  if (Number.isNaN(expiresMs) || expiresMs <= nowMs) {
    return {
      status: 'expired',
      holder_id: lock.user_id || lock.holder_id || null,
      holder_name: lock.holder_name || null,
      expires_at: lock.expires_at,
      remaining_seconds: 0,
    };
  }
  const holderId = lock.user_id || lock.holder_id;
  const remainingSeconds = Math.max(0, Math.ceil((expiresMs - nowMs) / 1000));
  return {
    status: holderId === currentUserId ? 'held_by_me' : 'held_by_other',
    holder_id: holderId,
    holder_name: lock.holder_name || 'Another editor',
    expires_at: lock.expires_at,
    remaining_seconds: remainingSeconds,
  };
}

export function evaluateCampaignCapabilities(
  campaign,
  user,
  { activeLock = null, currentVersionDecision = null, spendCeilingUsd = 50000, now = new Date() } = {},
) {
  const stage = normalizeCampaignStage(campaign?.status);
  const stageMeta = CAMPAIGN_STAGES[stage] || CAMPAIGN_STAGES.Draft;
  const orgCaps = evaluateOrgCapabilities(user, { spendCeilingUsd });
  const role = orgCaps.role;
  const isOwner = Boolean(campaign && user && campaign.owner_id === user.id);
  const isManagerOrAdmin = ['org_owner', 'org_admin', 'workspace_manager'].includes(role);
  const isAdmin = role === 'org_owner' || role === 'org_admin';
  const isReviewer = role === 'reviewer';
  const assignedEditors = Array.isArray(campaign?.assigned_editor_ids) ? campaign.assigned_editor_ids : [];
  const isAssignedEditor = Boolean(user?.id && assignedEditors.includes(user.id));

  const lockState = evaluateLockState(activeLock || campaign?.active_lock, user?.id, now);
  const lockedByOther = lockState.status === 'held_by_other';

  // Edit / Revise
  let canEdit = false;
  let editBlockedReason = null;
  if (stage === 'Completed') {
    editBlockedReason = 'Completed campaigns are archived and read-only.';
  } else if (!CAMPAIGN_TRANSITIONS.REVISE_VERSION.allowedRoles.includes(role)) {
    editBlockedReason = `Role "${orgCaps.role_label}" does not have brief editing privileges.`;
  } else if (!isOwner && !isManagerOrAdmin && !isAssignedEditor) {
    editBlockedReason = 'Only the campaign owner, assigned editors, or a manager/admin can revise this brief.';
  } else if (lockedByOther) {
    editBlockedReason = `Active edit lease held by ${lockState.holder_name || 'another editor'}.`;
  } else {
    canEdit = CAMPAIGN_TRANSITIONS.REVISE_VERSION.from.includes(stage);
  }

  // Submit for Review
  let canSubmit = false;
  let submitBlockedReason = null;
  if (!CAMPAIGN_TRANSITIONS.SUBMIT_FOR_REVIEW.allowedRoles.includes(role)) {
    submitBlockedReason = `Role "${orgCaps.role_label}" cannot submit briefs for review.`;
  } else if (!isOwner && !isManagerOrAdmin && !isAssignedEditor) {
    submitBlockedReason = 'Only the campaign owner or manager can submit this proposal for review.';
  } else if (lockedByOther) {
    submitBlockedReason = `Cannot submit while edit lease is held by ${lockState.holder_name}.`;
  } else if (!CAMPAIGN_TRANSITIONS.SUBMIT_FOR_REVIEW.from.includes(stage)) {
    submitBlockedReason =
      stage === 'Submitted'
        ? 'Already submitted and awaiting reviewer signoff.'
        : `Submit is available from Draft or Changes requested (currently ${stageMeta.label}).`;
  } else {
    canSubmit = true;
  }

  // Review Decision (with Tier-1 budget gate & client sign-off gate)
  let canReview = false;
  let reviewBlockedReason = null;
  const alreadyDecided = Boolean(currentVersionDecision);
  const effectiveBudget = Number(campaign?.budget ?? campaign?.current_version?.budget ?? 0);
  if (isOwner) {
    reviewBlockedReason = 'Separation of duties active: owners cannot review their own campaigns.';
  } else if (!CAMPAIGN_TRANSITIONS.APPROVE_VERSION.allowedRoles.includes(role)) {
    reviewBlockedReason = 'Approval privileges required to record signoff decisions.';
  } else if (role === 'workspace_manager' && effectiveBudget >= Number(spendCeilingUsd || 50000)) {
    reviewBlockedReason = `Tier-1 manager approval applies only under $${Number(spendCeilingUsd || 50000).toLocaleString('en-US')}.`;
  } else if (alreadyDecided) {
    reviewBlockedReason = `Current version already received a ${currentVersionDecision.decision_type} decision.`;
  } else if (stage !== 'Submitted') {
    reviewBlockedReason = `Proposals must be in Awaiting review before signoff (currently ${stageMeta.label}).`;
  } else if (role === 'client_guest') {
    const revList = Array.isArray(campaign?.assigned_reviewer_ids) ? campaign.assigned_reviewer_ids : [];
    const userClients = Array.isArray(user?.assigned_client_ids) ? user.assigned_client_ids : [];
    const okClient =
      Boolean(campaign?.client_gate_enabled) ||
      (user?.id && revList.includes(user.id)) ||
      (campaign?.client_id && userClients.includes(campaign.client_id));
    if (!okClient) {
      reviewBlockedReason = 'External Client signoff is restricted to assigned client-gate campaigns.';
    } else {
      canReview = true;
    }
  } else {
    canReview = true;
  }

  // Schedule Flight
  let canSchedule = false;
  let scheduleBlockedReason = null;
  const hasApprovedDecision = Boolean(
    currentVersionDecision && currentVersionDecision.decision_type === 'APPROVED',
  );
  if (!CAMPAIGN_TRANSITIONS.SCHEDULE_FLIGHT.allowedRoles.includes(role)) {
    scheduleBlockedReason = `Role "${orgCaps.role_label}" cannot schedule production flight windows.`;
  } else if (!isOwner && !isManagerOrAdmin) {
    scheduleBlockedReason = 'Only the campaign owner, a manager, or an admin can book flight windows.';
  } else if (stage !== 'Approved' && stage !== 'Scheduled') {
    scheduleBlockedReason = 'Only approved versions can lock a slot on the production channel calendar.';
  } else if (currentVersionDecision && !hasApprovedDecision) {
    scheduleBlockedReason = 'Active version approval is required before scheduling.';
  } else {
    canSchedule = true;
  }

  let nextRecommendedAction = null;
  if (canReview) {
    nextRecommendedAction = { action: 'review', label: 'Review version', target_tab: 'review' };
  } else if (canSchedule && stage === 'Approved') {
    nextRecommendedAction = {
      action: 'schedule',
      label: role === 'contributor' ? 'Request flight' : 'Schedule flight',
      target_tab: 'schedule',
    };
  } else if (canSubmit) {
    nextRecommendedAction = { action: 'submit', label: 'Submit for review', target_tab: 'overview' };
  } else if (stage === 'Scheduled') {
    nextRecommendedAction = { action: 'inspect', label: 'Flight live', target_tab: 'overview' };
  }

  return {
    stage,
    stage_label: stageMeta.label,
    role,
    role_label: orgCaps.role_label,
    is_owner: isOwner,
    is_admin: isAdmin,
    is_reviewer: isReviewer,
    can_edit: canEdit,
    edit_blocked_reason: editBlockedReason,
    can_submit: canSubmit,
    submit_blocked_reason: submitBlockedReason,
    can_review: canReview,
    review_blocked_reason: reviewBlockedReason,
    can_schedule: canSchedule,
    schedule_mode: orgCaps.publishing_scope,
    schedule_blocked_reason: scheduleBlockedReason,
    can_view_internal_notes: orgCaps.can_view_internal_notes,
    can_post_client_comments: orgCaps.can_post_client_comments,
    can_view_analytics: orgCaps.can_view_cross_client_analytics,
    org_capabilities: orgCaps,
    lock_state: lockState,
    valid_transitions: validEventsFromStage(stage),
    next_recommended_action: nextRecommendedAction,
  };
}

export function getStateMachineCatalog({ outboxFailing = false, aiFailing = false } = {}) {
  return {
    version: '1.1.0',
    roles: ORG_ROLES,
    role_capability_matrix: ROLE_CAPABILITY_MATRIX,
    machines: {
      campaign_lifecycle: {
        initial: 'Draft',
        states: CAMPAIGN_STAGES,
        transitions: CAMPAIGN_TRANSITIONS,
        invariants: [
          'Owners cannot review or approve their own campaigns (enforced even for admin).',
          'At most one approval decision may be recorded per immutable version_id.',
          'Decisions require campaign status Submitted and non-empty justification reason.',
          'Flight scheduling requires campaign.current_version_id to hold an APPROVED decision and non-overlapping ACTIVE channel window.',
          'Revisions snapshot a new version_no + 1, transition campaign back to Draft, and fail with 409 VERSION_CONFLICT if expected_version is stale or 409 EDIT_LOCK_HELD if locked by another user.',
        ],
      },
      edit_lease: EDIT_LEASE_MACHINE,
      outbox_delivery: {
        ...OUTBOX_DELIVERY_MACHINE,
        runtime_simulation: { smtp_outage: Boolean(outboxFailing) },
      },
      offline_sync: OFFLINE_SYNC_MACHINE,
      diagnostic_outcomes: DIAGNOSTIC_OUTCOME_MACHINE,
      ai_assistant: {
        states: ['READY', 'DEGRADED'],
        current_state: aiFailing ? 'DEGRADED' : 'READY',
        fallback_behavior: 'Manual campaign authoring continues uninterrupted with 503 AI_UNAVAILABLE.',
      },
    },
  };
}
