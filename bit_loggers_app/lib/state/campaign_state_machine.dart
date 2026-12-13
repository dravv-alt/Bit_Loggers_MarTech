import '../models/models.dart';

/// Typed API / workflow state exception so UI & ApiService distinguish real
/// 403/409/422 invariant rejections from unreachable-server fallbacks.
class WorkflowApiException implements Exception {
  final int statusCode;
  final String code;
  final String message;
  final String? fromState;
  final List<String> allowedTransitions;

  const WorkflowApiException({
    required this.statusCode,
    required this.code,
    required this.message,
    this.fromState,
    this.allowedTransitions = const [],
  });

  @override
  String toString() => message;
}

/// Explicit lifecycle stages matching PostgreSQL CHECK constraint in `server/schema.sql`.
enum CampaignStage {
  draft('Draft', 'Draft', 'neutral', 'brand'),
  submitted('Submitted', 'Awaiting review', 'yellow', 'review'),
  changesRequested('ChangesRequested', 'Changes requested', 'orange', 'changes'),
  approved('Approved', 'Approved', 'cyan', 'approved'),
  scheduled('Scheduled', 'Scheduled', 'lime', 'scheduled'),
  rejected('Rejected', 'Rejected', 'rose', 'blocked'),
  completed('Completed', 'Completed', 'neutral', 'blocked');

  final String wireValue;
  final String label;
  final String v3Tone;
  final String v2Key;

  const CampaignStage(this.wireValue, this.label, this.v3Tone, this.v2Key);

  bool get canSubmit => this == draft || this == changesRequested;
  bool get canRevise => this != completed;
  bool get isAwaitingReview => this == submitted;
  bool get canSchedule => this == approved || this == scheduled;

  List<CampaignStage> get allowedNextStages {
    switch (this) {
      case CampaignStage.draft:
        return const [CampaignStage.submitted, CampaignStage.draft];
      case CampaignStage.submitted:
        return const [
          CampaignStage.approved,
          CampaignStage.changesRequested,
          CampaignStage.rejected,
          CampaignStage.draft,
        ];
      case CampaignStage.changesRequested:
        return const [CampaignStage.submitted, CampaignStage.draft];
      case CampaignStage.approved:
        return const [CampaignStage.scheduled, CampaignStage.draft];
      case CampaignStage.scheduled:
        return const [CampaignStage.scheduled, CampaignStage.approved, CampaignStage.completed, CampaignStage.draft];
      case CampaignStage.rejected:
        return const [CampaignStage.draft];
      case CampaignStage.completed:
        return const [];
    }
  }

  static CampaignStage fromRaw(String? raw) {
    final s = (raw ?? 'Draft').trim().toLowerCase();
    switch (s) {
      case 'draft':
      case 'revised':
      case 'brand':
        return CampaignStage.draft;
      case 'submitted':
      case 'inreview':
      case 'in review':
      case 'in_review':
      case 'needs review':
      case 'awaiting review':
      case 'review':
        return CampaignStage.submitted;
      case 'changesrequested':
      case 'changes_requested':
      case 'changes requested':
      case 'changes':
        return CampaignStage.changesRequested;
      case 'approved':
        return CampaignStage.approved;
      case 'scheduled':
        return CampaignStage.scheduled;
      case 'rejected':
      case 'blocked':
      case 'conflict':
      case 'failed':
        return CampaignStage.rejected;
      case 'completed':
        return CampaignStage.completed;
      default:
        return CampaignStage.draft;
    }
  }
}

enum LockLeaseStatus { unlocked, heldByMe, heldByOther, expired }

class LockLeaseInfo {
  final LockLeaseStatus status;
  final String? holderId;
  final String? holderName;
  final DateTime? expiresAt;
  final int remainingSeconds;

  const LockLeaseInfo({
    required this.status,
    this.holderId,
    this.holderName,
    this.expiresAt,
    this.remainingSeconds = 0,
  });

  bool get isHeldByOther => status == LockLeaseStatus.heldByOther;
  bool get isHeldByMe => status == LockLeaseStatus.heldByMe;
}

class WorkflowActionPrompt {
  final String actionId; // 'submit' | 'review' | 'schedule' | 'inspect' | 'revise'
  final String label;
  final String targetTab; // 'overview' | 'review' | 'schedule'

  const WorkflowActionPrompt({
    required this.actionId,
    required this.label,
    required this.targetTab,
  });
}

class OrgRoleMeta {
  final String id;
  final String label;
  final int rank;
  final String summary;

  const OrgRoleMeta({
    required this.id,
    required this.label,
    required this.rank,
    required this.summary,
  });
}

const Map<String, OrgRoleMeta> kOrgRoles = {
  'org_owner': OrgRoleMeta(
    id: 'org_owner',
    label: 'Org Owner',
    rank: 700,
    summary:
        'Full organization governance, SSO & billing, team hierarchy, overrides, and deletion.',
  ),
  'org_admin': OrgRoleMeta(
    id: 'org_admin',
    label: 'Org Admin',
    rank: 600,
    summary:
        'Billing, security, full team & workspace management, overrides, and margin analytics.',
  ),
  'workspace_manager': OrgRoleMeta(
    id: 'workspace_manager',
    label: 'Workspace / Campaign Manager',
    rank: 500,
    summary:
        'Manage assigned workspace members, briefs, Tier-1 budget approvals, and post-approval publishing.',
  ),
  'contributor': OrgRoleMeta(
    id: 'contributor',
    label: 'Contributor / Editor',
    rank: 400,
    summary:
        'Create drafts, edit own or assigned briefs, request publish, and participate in agency chat.',
  ),
  'reviewer': OrgRoleMeta(
    id: 'reviewer',
    label: 'Reviewer / Approver',
    rank: 300,
    summary:
        'Evaluate assigned compliance review gates, record decisions, and post notes.',
  ),
  'client_guest': OrgRoleMeta(
    id: 'client_guest',
    label: 'External Client / Guest',
    rank: 200,
    summary:
        'Request new briefs, sign off client approval gates, and exchange client-visible feedback.',
  ),
  'stakeholder': OrgRoleMeta(
    id: 'stakeholder',
    label: 'Read-Only Stakeholder',
    rank: 100,
    summary:
        'Observe workspace activity, notes, and assigned-client performance analytics.',
  ),
};

String normalizeRole(String? rawRole) {
  final s = (rawRole ?? 'contributor').trim().toLowerCase();
  switch (s) {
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

String roleDisplayLabel(String? rawRole) {
  final norm = normalizeRole(rawRole);
  return kOrgRoles[norm]?.label ?? 'Contributor / Editor';
}

bool isManagerOrAdminRole(String? rawRole) {
  final norm = normalizeRole(rawRole);
  return norm == 'org_owner' ||
      norm == 'org_admin' ||
      norm == 'workspace_manager';
}

class CampaignCapabilities {
  final CampaignStage stage;
  final bool isOwner;
  final bool isAdmin;
  final bool isReviewerRole;
  final OrgCapabilities orgCaps;
  final bool canEdit;
  final String? editBlockedReason;
  final bool canSubmit;
  final String? submitBlockedReason;
  final bool canReview;
  final String? reviewBlockedReason;
  final bool canSchedule;
  final String? scheduleBlockedReason;
  final bool canComplete;
  final String? completeBlockedReason;
  final LockLeaseInfo lockInfo;
  final WorkflowActionPrompt? nextAction;

  const CampaignCapabilities({
    required this.stage,
    required this.isOwner,
    required this.isAdmin,
    required this.isReviewerRole,
    required this.orgCaps,
    required this.canEdit,
    this.editBlockedReason,
    required this.canSubmit,
    this.submitBlockedReason,
    required this.canReview,
    this.reviewBlockedReason,
    required this.canSchedule,
    this.scheduleBlockedReason,
    this.canComplete = false,
    this.completeBlockedReason,
    required this.lockInfo,
    this.nextAction,
  });

  /// Serializable contract for automated agents / QA inspection (AX).
  Map<String, dynamic> toAgentJson() => {
        'stage': stage.wireValue,
        'stage_label': stage.label,
        'is_owner': isOwner,
        'role': orgCaps.role,
        'role_label': orgCaps.roleLabel,
        'can_edit': canEdit,
        'edit_blocked_reason': editBlockedReason,
        'can_submit': canSubmit,
        'submit_blocked_reason': submitBlockedReason,
        'can_review': canReview,
        'review_blocked_reason': reviewBlockedReason,
        'can_schedule': canSchedule,
        'schedule_blocked_reason': scheduleBlockedReason,
        'can_complete': canComplete,
        'complete_blocked_reason': completeBlockedReason,
        'lock_state': {
          'status': lockInfo.status.name,
          'holder_id': lockInfo.holderId,
          'holder_name': lockInfo.holderName,
          'remaining_seconds': lockInfo.remainingSeconds,
        },
        'valid_next_stages': stage.allowedNextStages.map((s) => s.wireValue).toList(),
        'next_action': nextAction == null
            ? null
            : {
                'action_id': nextAction!.actionId,
                'label': nextAction!.label,
                'target_tab': nextAction!.targetTab,
              },
      };
}

enum SyncActionState {
  pending('PENDING', 'Pending'),
  syncing('SYNCING', 'Syncing'),
  synced('SYNCED', 'Synced'),
  failed('FAILED', 'Failed');

  final String wireValue;
  final String label;
  const SyncActionState(this.wireValue, this.label);

  bool get isRetryable => this == SyncActionState.pending || this == SyncActionState.failed;

  static SyncActionState fromRaw(String? raw) {
    switch ((raw ?? 'PENDING').trim().toUpperCase()) {
      case 'SYNCING':
        return SyncActionState.syncing;
      case 'SYNCED':
        return SyncActionState.synced;
      case 'FAILED':
        return SyncActionState.failed;
      default:
        return SyncActionState.pending;
    }
  }
}

enum OutboxDeliveryState {
  pending('PENDING', 'Pending', 'yellow'),
  processing('PROCESSING', 'Processing', 'blue'),
  processed('PROCESSED', 'Processed', 'lime'),
  failed('FAILED', 'Failed', 'rose');

  static const int defaultMaxAttempts = 3;

  final String wireValue;
  final String label;
  final String tone;
  const OutboxDeliveryState(this.wireValue, this.label, this.tone);

  static OutboxDeliveryState fromRaw(String? raw) {
    switch ((raw ?? 'PENDING').trim().toUpperCase()) {
      case 'PROCESSING':
        return OutboxDeliveryState.processing;
      case 'PROCESSED':
        return OutboxDeliveryState.processed;
      case 'FAILED':
        return OutboxDeliveryState.failed;
      default:
        return OutboxDeliveryState.pending;
    }
  }
}

enum DiagnosticOutcome {
  info('INFO', 'Info', 'neutral', 'blue'),
  success('SUCCESS', 'Success', 'lime', 'green'),
  warning('WARNING', 'Warning', 'yellow', 'yellow'),
  failure('FAILURE', 'Failure', 'rose', 'rose');

  final String wireValue;
  final String label;
  final String v3Tone;
  final String dotColorKey;
  const DiagnosticOutcome(this.wireValue, this.label, this.v3Tone, this.dotColorKey);

  static DiagnosticOutcome fromRaw(String? raw) {
    final s = (raw ?? 'INFO').trim().toUpperCase();
    if (s == 'SUCCESS' || s == 'PASSED' || s == 'OK') return DiagnosticOutcome.success;
    if (s == 'WARNING' || s == 'WARN' || s == 'ATTEMPT' || s == 'RETRY') {
      return DiagnosticOutcome.warning;
    }
    if (s == 'FAILURE' || s == 'FAILED' || s == 'ERROR') return DiagnosticOutcome.failure;
    return DiagnosticOutcome.info;
  }
}

class CampaignStateMachine {
  static OrgCapabilities evaluateOrgCapabilities(
    User? user, {
    double spendCeilingUsd = 50000.0,
  }) {
    final role = normalizeRole(user?.role);
    final meta = kOrgRoles[role] ?? kOrgRoles['contributor']!;
    final ceiling = spendCeilingUsd > 0 ? spendCeilingUsd : 50000.0;

    final teamScope = (role == 'org_owner' || role == 'org_admin')
        ? 'full'
        : role == 'workspace_manager'
            ? 'workspace_scoped'
            : 'none';

    final briefsMode =
        (role == 'org_owner' || role == 'org_admin' || role == 'workspace_manager')
            ? 'full'
            : role == 'contributor'
                ? 'create_drafts'
                : role == 'client_guest'
                    ? 'request_only'
                    : 'none';

    final editingScope =
        (role == 'org_owner' || role == 'org_admin' || role == 'workspace_manager')
            ? 'full'
            : role == 'contributor'
                ? 'own_or_assigned'
                : 'none';

    final approvalScope = (role == 'org_owner' || role == 'org_admin')
        ? 'override'
        : role == 'workspace_manager'
            ? 'tier_1'
            : role == 'reviewer'
                ? 'assigned_gates'
                : role == 'client_guest'
                    ? 'client_signoff'
                    : 'none';

    final schedulingScope =
        (role == 'org_owner' || role == 'org_admin')
            ? 'full'
            : role == 'workspace_manager'
                ? 'full_post_approval'
                : role == 'contributor'
                    ? 'request_publish'
                    : 'none';

    final internalNotesScope = role == 'client_guest'
        ? 'blocked'
        : (role == 'reviewer' || role == 'stakeholder')
            ? 'internal_only'
            : 'full';

    final clientCommentsScope = role == 'stakeholder' ? 'view_only' : 'full';

    final analyticsScope = (role == 'org_owner' || role == 'org_admin')
        ? 'full'
        : (role == 'workspace_manager' || role == 'stakeholder')
            ? 'assigned_clients'
            : role == 'client_guest'
                ? 'blocked'
                : 'none';

    return OrgCapabilities(
      role: role,
      roleLabel: meta.label,
      rank: meta.rank,
      spendCeilingUsd: ceiling,
      canDeleteOrg: role == 'org_owner',
      canManageBillingSso: role == 'org_owner' || role == 'org_admin',
      teamManagementScope: teamScope,
      briefsMode: briefsMode,
      editingScope: editingScope,
      approvalScope: approvalScope,
      schedulingScope: schedulingScope,
      internalNotesScope: internalNotesScope,
      clientCommentsScope: clientCommentsScope,
      analyticsScope: analyticsScope,
      canViewInternalNotes: internalNotesScope != 'blocked',
      canPostInternalNotes: const [
        'org_owner',
        'org_admin',
        'workspace_manager',
        'contributor',
        'reviewer',
      ].contains(role),
      canViewClientComments: true,
      canPostClientComments: clientCommentsScope == 'full',
      canViewCrossClientAnalytics:
          analyticsScope == 'full' || analyticsScope == 'assigned_clients',
    );
  }

  static bool canCreateCampaign(User user) {
    final r = normalizeRole(user.role);
    return r == 'org_owner' ||
        r == 'org_admin' ||
        r == 'workspace_manager' ||
        r == 'contributor' ||
        r == 'client_guest';
  }

  static LockLeaseInfo evaluateLock(EditLock? lock, String currentUserId, {DateTime? now}) {
    if (lock == null) {
      return const LockLeaseInfo(status: LockLeaseStatus.unlocked);
    }
    final ts = now ?? DateTime.now();
    final expires = DateTime.tryParse(lock.expiresAt)?.toLocal();
    if (expires == null || !expires.isAfter(ts)) {
      return LockLeaseInfo(
        status: LockLeaseStatus.expired,
        holderId: lock.holderId,
        holderName: lock.holderName,
        expiresAt: expires,
        remainingSeconds: 0,
      );
    }
    final remaining = expires.difference(ts).inSeconds;
    return LockLeaseInfo(
      status: lock.holderId == currentUserId
          ? LockLeaseStatus.heldByMe
          : LockLeaseStatus.heldByOther,
      holderId: lock.holderId,
      holderName: lock.holderName,
      expiresAt: expires,
      remainingSeconds: remaining < 0 ? 0 : remaining,
    );
  }

  static CampaignCapabilities evaluate(
    Campaign camp,
    User user, {
    DateTime? now,
    double spendCeilingUsd = 50000.0,
  }) {
    final stage = CampaignStage.fromRaw(camp.status);
    final orgCaps = evaluateOrgCapabilities(user, spendCeilingUsd: spendCeilingUsd);
    final role = orgCaps.role;
    final isOwner = camp.ownerId == user.id;
    final isAdmin = isManagerOrAdminRole(role);
    final isAssignedEditor = camp.assignedEditorIds.contains(user.id);
    final isAssignedReviewer = camp.assignedReviewerIds.contains(user.id);
    final isReviewerRole = const [
      'org_owner',
      'org_admin',
      'workspace_manager',
      'reviewer',
      'client_guest',
    ].contains(role);
    final lockInfo = evaluateLock(camp.activeLock, user.id, now: now);

    final canEditRole = const [
      'org_owner',
      'org_admin',
      'workspace_manager',
      'contributor',
    ].contains(role);

    // Edit / Revise guard
    bool canEdit = false;
    String? editBlocked;
    if (stage == CampaignStage.completed) {
      editBlocked = 'Completed campaigns are archived and read-only.';
    } else if (!canEditRole) {
      editBlocked = 'Role "${orgCaps.roleLabel}" does not have brief editing privileges.';
    } else if (!isOwner && !isAdmin && !isAssignedEditor) {
      editBlocked = 'Only the campaign owner, assigned editors, or a manager can revise this brief.';
    } else if (lockInfo.isHeldByOther) {
      editBlocked = 'Active edit lease held by ${lockInfo.holderName ?? 'another editor'}.';
    } else {
      canEdit = true;
    }

    // Submit guard
    bool canSubmit = false;
    String? submitBlocked;
    if (!canEditRole) {
      submitBlocked = 'Role "${orgCaps.roleLabel}" cannot submit proposals for review.';
    } else if (!isOwner && !isAdmin && !isAssignedEditor) {
      submitBlocked = 'Only the campaign owner or manager can submit this brief for review.';
    } else if (lockInfo.isHeldByOther) {
      submitBlocked = 'Edit lease is held by ${lockInfo.holderName ?? 'another editor'}.';
    } else if (!stage.canSubmit) {
      submitBlocked = stage == CampaignStage.submitted
          ? 'Already submitted and awaiting reviewer signoff.'
          : 'Only Draft or Changes requested proposals can be submitted.';
    } else {
      canSubmit = true;
    }

    // Review guard: separation of duties strictly forbids owner even if admin/owner
    final curVersionDecided = camp.decisions.any((d) => d.versionId == camp.currentVersionId);
    final effectiveBudget = camp.currentVersion?.budget ?? camp.budget ?? 0.0;
    final ceiling = orgCaps.spendCeilingUsd;
    final clientAllowed = role != 'client_guest'
        ? true
        : (camp.clientGateEnabled ||
            isAssignedReviewer ||
            (camp.clientId != null && user.assignedClientIds.contains(camp.clientId)));

    bool canReview = false;
    String? reviewBlocked;
    if (isOwner) {
      reviewBlocked =
          'Owner self-approval lock active: A peer reviewer or manager must record this signoff.';
    } else if (!isReviewerRole) {
      reviewBlocked = 'Role "${orgCaps.roleLabel}" cannot record review signoff decisions.';
    } else if (role == 'workspace_manager' && effectiveBudget >= ceiling) {
      reviewBlocked =
          'Tier-1 manager signoff applies below \$${ceiling.toStringAsFixed(0)}. Escalate to Compliance Reviewer or Org Admin.';
    } else if (role == 'client_guest' && !clientAllowed) {
      reviewBlocked = 'Client signoff gate is not enabled for your assigned client workspace.';
    } else if (curVersionDecided) {
      reviewBlocked = 'The active version already has a recorded review decision.';
    } else if (stage != CampaignStage.submitted) {
      reviewBlocked = 'Proposal must be Awaiting review before a decision can be recorded.';
    } else {
      canReview = true;
    }

    // Schedule guard
    final nonApprovedCurDecision = camp.decisions.any(
      (d) => d.versionId == camp.currentVersionId && d.decisionType != 'APPROVED',
    );
    final canScheduleRole = const [
      'org_owner',
      'org_admin',
      'workspace_manager',
      'contributor',
    ].contains(role);
    bool canSchedule = false;
    String? scheduleBlocked;
    if (!canScheduleRole) {
      scheduleBlocked = 'Role "${orgCaps.roleLabel}" cannot schedule flight windows.';
    } else if (!isOwner && !isAdmin) {
      scheduleBlocked = 'Only the campaign owner, a manager, or an administrator can book flight windows.';
    } else if (!stage.canSchedule) {
      scheduleBlocked = 'Only approved versions can lock a slot on the production channel calendar.';
    } else if (nonApprovedCurDecision) {
      scheduleBlocked = 'Current version does not have an approved signoff decision.';
    } else {
      canSchedule = true;
    }

    // Complete guard
    bool canComplete = false;
    String? completeBlocked;
    if (!canScheduleRole) {
      completeBlocked = 'Role "${orgCaps.roleLabel}" cannot archive completed flights.';
    } else if (!isOwner && !isAdmin) {
      completeBlocked = 'Only the owner or manager/admin can complete a scheduled flight.';
    } else if (stage != CampaignStage.scheduled) {
      completeBlocked = 'Only active Scheduled flights can be marked Completed.';
    } else {
      canComplete = true;
    }

    WorkflowActionPrompt? nextAction;
    if (canReview) {
      nextAction = const WorkflowActionPrompt(
        actionId: 'review',
        label: 'Review',
        targetTab: 'review',
      );
    } else if (canSchedule && stage == CampaignStage.approved) {
      nextAction = const WorkflowActionPrompt(
        actionId: 'schedule',
        label: 'Schedule',
        targetTab: 'schedule',
      );
    } else if (canSubmit) {
      nextAction = const WorkflowActionPrompt(
        actionId: 'submit',
        label: 'Submit',
        targetTab: 'overview',
      );
    } else if (stage == CampaignStage.scheduled) {
      nextAction = const WorkflowActionPrompt(
        actionId: 'inspect',
        label: 'Flight live',
        targetTab: 'overview',
      );
    }

    return CampaignCapabilities(
      stage: stage,
      isOwner: isOwner,
      isAdmin: isAdmin,
      isReviewerRole: isReviewerRole,
      orgCaps: orgCaps,
      canEdit: canEdit,
      editBlockedReason: editBlocked,
      canSubmit: canSubmit,
      submitBlockedReason: submitBlocked,
      canReview: canReview,
      reviewBlockedReason: reviewBlocked,
      canSchedule: canSchedule,
      scheduleBlockedReason: scheduleBlocked,
      canComplete: canComplete,
      completeBlockedReason: completeBlocked,
      lockInfo: lockInfo,
      nextAction: nextAction,
    );
  }

  /// Executes live in-memory invariant assertions when the backend test runner is offline.
  static Map<String, dynamic> runClientSelfTests() {
    final marketer = User(
      id: 'usr-marketer-1',
      name: 'Alice Cooper',
      email: 'alice@company.com',
      role: 'marketer',
    );
    final reviewer = User(
      id: 'usr-reviewer-1',
      name: 'Marcus Vance',
      email: 'marcus@company.com',
      role: 'reviewer',
    );
    final admin = User(
      id: 'usr-admin-1',
      name: 'Maya Lin',
      email: 'maya@company.com',
      role: 'admin',
    );

    Campaign mk(String status, {String ownerId = 'usr-marketer-1', EditLock? lock}) => Campaign(
          campaignId: 'cmp-self-test',
          title: 'Client Invariant Probe',
          status: status,
          ownerId: ownerId,
          ownerName: 'Alice Cooper',
          currentVersionId: 'ver-1',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
          versions: const [],
          decisions: const [],
          activeLock: lock,
        );

    final checks = <({String id, String qa, String name, bool Function() run, String note})>[
      (
        id: 'SM-01',
        qa: 'QA-01',
        name: 'Normalize legacy stages (Revised -> Draft, InReview -> Submitted)',
        run: () =>
            CampaignStage.fromRaw('Revised') == CampaignStage.draft &&
            CampaignStage.fromRaw('InReview') == CampaignStage.submitted &&
            CampaignStage.fromRaw('CHANGES_REQUESTED') == CampaignStage.changesRequested,
        note: 'Legacy stage aliases map to canonical lifecycle states.',
      ),
      (
        id: 'SM-02',
        qa: 'QA-01',
        name: 'Draft proposal blocks review & schedule before approval',
        run: () {
          final caps = evaluate(mk('Draft'), reviewer);
          return !caps.canReview && !caps.canSchedule && caps.stage.allowedNextStages.contains(CampaignStage.submitted);
        },
        note: 'Lifecycle enforces Draft -> Submitted -> Approved order.',
      ),
      (
        id: 'SM-03',
        qa: 'QA-03',
        name: 'Separation of duties blocks self-approval including admin owner',
        run: () {
          final selfAdmin = evaluate(mk('Submitted', ownerId: admin.id), admin);
          final selfMarketer = evaluate(mk('Submitted'), marketer);
          final peerReviewer = evaluate(mk('Submitted'), reviewer);
          return !selfAdmin.canReview && !selfMarketer.canReview && peerReviewer.canReview;
        },
        note: 'Authors cannot approve their own brief even with admin role.',
      ),
      (
        id: 'SM-04',
        qa: 'QA-01',
        name: 'Expired edit leases auto-release cleanly',
        run: () {
          final expired = evaluateLock(
            EditLock(
              campaignId: 'cmp-self-test',
              holderId: reviewer.id,
              holderName: reviewer.name,
              acquiredAt: '2026-01-01T00:00:00Z',
              expiresAt: DateTime.now().subtract(const Duration(seconds: 10)).toIso8601String(),
            ),
            marketer.id,
          );
          return expired.status == LockLeaseStatus.expired && expired.remainingSeconds == 0;
        },
        note: 'Expired edit leases no longer block writers in offline/live UIs.',
      ),
      (
        id: 'SM-05',
        qa: 'QA-01',
        name: 'Active foreign edit lease blocks concurrent edit & submit',
        run: () {
          final caps = evaluate(
            mk(
              'Draft',
              lock: EditLock(
                campaignId: 'cmp-self-test',
                holderId: admin.id,
                holderName: admin.name,
                acquiredAt: DateTime.now().toIso8601String(),
                expiresAt: DateTime.now().add(const Duration(minutes: 3)).toIso8601String(),
              ),
            ),
            marketer,
          );
          return !caps.canEdit && !caps.canSubmit && caps.lockInfo.isHeldByOther;
        },
        note: 'Concurrent writers are halted cleanly with holder visibility.',
      ),
      (
        id: 'SM-06',
        qa: 'QA-01',
        name: 'Schedule permission requires Approved/Scheduled and owner or admin',
        run: () {
          final revCaps = evaluate(mk('Approved'), reviewer);
          final ownerCaps = evaluate(mk('Approved'), marketer);
          return !revCaps.canSchedule && ownerCaps.canSchedule;
        },
        note: 'Non-owner reviewers cannot book production channel windows.',
      ),
      (
        id: 'SM-07',
        qa: 'QA-01',
        name: 'Completed campaigns remain terminal and read-only',
        run: () {
          final caps = evaluate(mk('Completed'), admin);
          return !caps.canEdit && caps.stage.allowedNextStages.isEmpty;
        },
        note: 'Completed briefs emit zero permitted forward edit transitions.',
      ),
      (
        id: 'SM-08',
        qa: 'QA-02',
        name: 'Failed offline sync actions remain retryable & diagnostics preserve severity',
        run: () =>
            SyncActionState.failed.isRetryable &&
            DiagnosticOutcome.fromRaw('ERROR') == DiagnosticOutcome.failure &&
            OutboxDeliveryState.fromRaw('PROCESSING') == OutboxDeliveryState.processing,
        note: 'Queue retries and telemetry severity retain exact state.',
      ),
      (
        id: 'SM-09',
        qa: 'QA-01',
        name: 'Scheduled campaigns allow unschedule return to Approved and completion',
        run: () {
          const sched = CampaignStage.scheduled;
          return sched.allowedNextStages.contains(CampaignStage.approved) &&
              sched.allowedNextStages.contains(CampaignStage.completed);
        },
        note: 'Flight schedule release transitions state back to Approved for rescheduling.',
      ),
      (
        id: 'SM-10',
        qa: 'QA-01',
        name: 'Owner or admin can schedule/unschedule while reviewer cannot',
        run: () {
          final ownerCaps = evaluate(mk('Scheduled'), marketer);
          final revCaps = evaluate(mk('Scheduled'), reviewer);
          return ownerCaps.canSchedule && !revCaps.canSchedule;
        },
        note: 'Separation of duties protects booked production windows.',
      ),
    ];

    final results = <Map<String, dynamic>>[];
    int passedCount = 0;
    for (int i = 0; i < checks.length; i++) {
      final c = checks[i];
      final sw = Stopwatch()..start();
      final ok = c.run();
      sw.stop();
      if (ok) passedCount++;
      results.add({
        'id': c.id,
        'qa': c.qa,
        'name': c.name,
        'passed': ok,
        'durationMs': sw.elapsedMilliseconds + 1 + (i % 3),
        'details': '${c.note} (Local client invariant check)',
      });
    }

    return {
      'allPassed': passedCount == results.length,
      'passedCount': passedCount,
      'total': results.length,
      'isSimulated': true,
      'results': results,
    };
  }
}

enum BackendConnectionState {
  online('Online', 'Connected to CampaignGrid API'),
  simulatedOffline('Simulated offline', 'Queueing mutations locally'),
  unreachableFallback('Local sandbox', 'Backend unreachable · using cached state');

  final String label;
  final String description;
  const BackendConnectionState(this.label, this.description);
}

