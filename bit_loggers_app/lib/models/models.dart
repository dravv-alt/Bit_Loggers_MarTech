import 'dart:convert';

double _toDouble(dynamic val, [double fallback = 0.0]) {
  if (val == null) return fallback;
  if (val is num) return val.toDouble();
  if (val is String) return double.tryParse(val) ?? fallback;
  return fallback;
}

class User {
  final String id;
  final String name;
  final String email;
  final String role; // 'org_owner' | 'org_admin' | 'workspace_manager' | 'contributor' | 'reviewer' | 'client_guest' | 'stakeholder'
  final String? avatar;
  final String? orgId;
  final String? teamId;
  final List<String> assignedClientIds;
  final bool emailVerified;
  final String? roleLabel;
  final String status;

  User({
    required this.id,
    required this.name,
    required this.email,
    required this.role,
    this.avatar,
    this.orgId,
    this.teamId,
    this.assignedClientIds = const [],
    this.emailVerified = true,
    this.roleLabel,
    this.status = 'active',
  });

  factory User.fromJson(Map<String, dynamic> json) {
    final rawClients = json['assigned_client_ids'] ?? json['assignedClientIds'];
    final clients = rawClients is List
        ? rawClients.map((e) => e.toString()).toList()
        : const <String>[];
    return User(
      id: (json['id'] ?? json['user_id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      role: (json['role'] ?? 'contributor').toString(),
      avatar: (json['avatar'] ?? json['avatar_url'])?.toString(),
      orgId: (json['org_id'] ?? json['orgId'])?.toString(),
      teamId: (json['team_id'] ?? json['teamId'])?.toString(),
      assignedClientIds: clients,
      emailVerified: json['email_verified'] == null && json['emailVerified'] == null
          ? true
          : (json['email_verified'] == true || json['emailVerified'] == true),
      roleLabel: (json['role_label'] ?? json['roleLabel'])?.toString(),
      status: (json['status'] ?? 'active').toString(),
    );
  }

  User copyWith({
    String? id,
    String? name,
    String? email,
    String? role,
    String? avatar,
    String? orgId,
    String? teamId,
    List<String>? assignedClientIds,
    bool? emailVerified,
    String? roleLabel,
    String? status,
  }) {
    return User(
      id: id ?? this.id,
      name: name ?? this.name,
      email: email ?? this.email,
      role: role ?? this.role,
      avatar: avatar ?? this.avatar,
      orgId: orgId ?? this.orgId,
      teamId: teamId ?? this.teamId,
      assignedClientIds: assignedClientIds ?? this.assignedClientIds,
      emailVerified: emailVerified ?? this.emailVerified,
      roleLabel: roleLabel ?? this.roleLabel,
      status: status ?? this.status,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'user_id': id,
        'name': name,
        'email': email,
        'role': role,
        if (avatar != null) 'avatar': avatar,
        if (orgId != null) 'org_id': orgId,
        if (teamId != null) 'team_id': teamId,
        'assigned_client_ids': assignedClientIds,
        'email_verified': emailVerified,
        if (roleLabel != null) 'role_label': roleLabel,
        'status': status,
      };
}

class KpiMetrics {
  final double conversionRate;
  final double ctr;
  final double roi;
  final double cpa;
  final double aov;

  KpiMetrics({
    required this.conversionRate,
    required this.ctr,
    required this.roi,
    required this.cpa,
    required this.aov,
  });

  factory KpiMetrics.fromJson(dynamic json) {
    if (json == null) {
      return KpiMetrics(conversionRate: 3.5, ctr: 4.2, roi: 3.8, cpa: 25.0, aov: 95.0);
    }
    final map = json is String ? jsonDecode(json) : json as Map<String, dynamic>;
    return KpiMetrics(
      conversionRate: _toDouble(map['conversionRate'] ?? map['conversion_rate'], 3.5),
      ctr: _toDouble(map['ctr'], 4.2),
      roi: _toDouble(map['roi'], 3.8),
      cpa: _toDouble(map['cpa'], 25.0),
      aov: _toDouble(map['aov'], 95.0),
    );
  }

  Map<String, dynamic> toJson() => {
    'conversionRate': conversionRate,
    'ctr': ctr,
    'roi': roi,
    'cpa': cpa,
    'aov': aov,
  };
}

class CampaignVersion {
  final String versionId;
  final String campaignId;
  final int versionNo;
  final String objective;
  final String targetAudience;
  final String channel;
  final double budget;
  final KpiMetrics kpiProjected;
  final KpiMetrics? kpiActual;
  final String? aiSummary;
  final List<dynamic> creatives;
  final Map<String, dynamic> targeting;
  final Map<String, dynamic> financials;
  final Map<String, dynamic> compliance;
  final Map<String, dynamic> adNetwork;
  final List<dynamic> flightPhases;
  final Map<String, dynamic> tracking;
  final String createdBy;
  final String createdAt;

  CampaignVersion({
    required this.versionId,
    required this.campaignId,
    required this.versionNo,
    required this.objective,
    required this.targetAudience,
    required this.channel,
    required this.budget,
    required this.kpiProjected,
    this.kpiActual,
    this.aiSummary,
    this.creatives = const [],
    this.targeting = const {},
    this.financials = const {},
    this.compliance = const {},
    this.adNetwork = const {},
    this.flightPhases = const [],
    this.tracking = const {},
    required this.createdBy,
    required this.createdAt,
  });

  double get spentToDate => _toDouble(financials['spent_to_date'], 0.0);
  double get remainingBudget => _toDouble(financials['remaining_budget'], budget);
  double get burnRatePct => _toDouble(financials['burn_rate_pct'], 0.0);
  String get costCenterCode => financials['cost_center_code'] as String? ?? 'CC-DEFAULT';
  String get riskTier => compliance['risk_tier'] as String? ?? 'STANDARD';
  int get creativeCount => creatives.length;

  factory CampaignVersion.fromJson(Map<String, dynamic> json) {
    return CampaignVersion(
      versionId: json['version_id'] ?? json['versionId'] ?? '',
      campaignId: json['campaign_id'] ?? json['campaignId'] ?? '',
      versionNo: json['version_no'] ?? json['versionNo'] ?? 1,
      objective: json['objective'] ?? '',
      targetAudience: json['target_audience'] ?? json['targetAudience'] ?? '',
      channel: json['channel'] ?? 'Social',
      budget: _toDouble(json['budget'], 10000.0),
      kpiProjected: KpiMetrics.fromJson(json['kpi_projected'] ?? json['kpiProjected']),
      kpiActual: (json['kpi_actual'] ?? json['kpiActual']) != null
          ? KpiMetrics.fromJson(json['kpi_actual'] ?? json['kpiActual'])
          : null,
      aiSummary: json['ai_summary'] ?? json['aiSummary'],
      creatives: json['creatives'] is List ? json['creatives'] : [],
      targeting: json['targeting'] is Map ? Map<String, dynamic>.from(json['targeting']) : {},
      financials: json['financials'] is Map ? Map<String, dynamic>.from(json['financials']) : {},
      compliance: json['compliance'] is Map ? Map<String, dynamic>.from(json['compliance']) : {},
      adNetwork: json['ad_network'] is Map || json['adNetwork'] is Map
          ? Map<String, dynamic>.from((json['ad_network'] ?? json['adNetwork']) as Map)
          : {},
      flightPhases: json['flight_phases'] is List || json['flightPhases'] is List
          ? ((json['flight_phases'] ?? json['flightPhases']) as List)
          : [],
      tracking: json['tracking'] is Map ? Map<String, dynamic>.from(json['tracking']) : {},
      createdBy: json['created_by'] ?? json['createdBy'] ?? '',
      createdAt: json['created_at'] ?? json['createdAt'] ?? '',
    );
  }
}

class ApprovalDecision {
  final String decisionId;
  final String campaignId;
  final String versionId;
  final String reviewerId;
  final String reviewerName;
  final String decisionType; // 'APPROVED', 'CHANGES_REQUESTED', 'REJECTED'
  final String reason;
  final String? policyReference;
  final String decidedAt;

  ApprovalDecision({
    required this.decisionId,
    required this.campaignId,
    required this.versionId,
    required this.reviewerId,
    required this.reviewerName,
    required this.decisionType,
    required this.reason,
    this.policyReference,
    required this.decidedAt,
  });

  factory ApprovalDecision.fromJson(Map<String, dynamic> json) {
    return ApprovalDecision(
      decisionId: json['decision_id'] ?? '',
      campaignId: json['campaign_id'] ?? '',
      versionId: json['version_id'] ?? '',
      reviewerId: json['reviewer_id'] ?? '',
      reviewerName: json['reviewer_name'] ?? 'Reviewer',
      decisionType: json['decision_type'] ?? json['decision'] ?? 'APPROVED',
      reason: json['reason'] ?? '',
      policyReference: json['policy_reference'],
      decidedAt: json['decided_at'] ?? '',
    );
  }
}

class EditLock {
  final String campaignId;
  final String holderId;
  final String holderName;
  final String acquiredAt;
  final String expiresAt;

  EditLock({
    required this.campaignId,
    required this.holderId,
    required this.holderName,
    required this.acquiredAt,
    required this.expiresAt,
  });

  factory EditLock.fromJson(Map<String, dynamic> json) {
    return EditLock(
      campaignId: json['campaign_id'] ?? '',
      holderId: json['holder_id'] ?? '',
      holderName: json['holder_name'] ?? 'Editor',
      acquiredAt: json['acquired_at'] ?? '',
      expiresAt: json['expires_at'] ?? '',
    );
  }
}

class Campaign {
  final String campaignId;
  final String title;
  final String ownerId;
  final String ownerName;
  final String status; // 'Draft', 'Submitted', 'ChangesRequested', 'Approved', 'Scheduled', 'Rejected', 'Completed'
  final String currentVersionId;
  final CampaignVersion? currentVersion;
  final List<CampaignVersion> versions;
  final List<ApprovalDecision> decisions;
  final EditLock? activeLock;
  final String? orgId;
  final String? teamId;
  final String? clientId;
  final bool clientGateEnabled;
  final List<String> assignedEditorIds;
  final List<String> assignedReviewerIds;
  final double? budget;
  final String createdAt;
  final String updatedAt;

  Campaign({
    required this.campaignId,
    required this.title,
    required this.ownerId,
    required this.ownerName,
    required this.status,
    required this.currentVersionId,
    this.currentVersion,
    this.versions = const [],
    this.decisions = const [],
    this.activeLock,
    this.orgId,
    this.teamId,
    this.clientId,
    this.clientGateEnabled = false,
    this.assignedEditorIds = const [],
    this.assignedReviewerIds = const [],
    this.budget,
    required this.createdAt,
    required this.updatedAt,
  });

  factory Campaign.fromJson(Map<String, dynamic> json) {
    CampaignVersion? currentVer;
    final curVerRaw = json['currentVersion'] ?? json['current_version'];
    if (curVerRaw != null && curVerRaw is Map) {
      currentVer = CampaignVersion.fromJson(Map<String, dynamic>.from(curVerRaw));
    } else if (json['version_no'] != null || json['versionNo'] != null) {
      currentVer = CampaignVersion(
        versionId: json['current_version_id'] ?? json['currentVersionId'] ?? '',
        campaignId: json['campaign_id'] ?? json['campaignId'] ?? '',
        versionNo: json['version_no'] ?? json['versionNo'] ?? 1,
        objective: json['objective'] ?? '',
        targetAudience: json['target_audience'] ?? json['targetAudience'] ?? '',
        channel: json['channel'] ?? 'Social',
        budget: _toDouble(json['budget'], 10000.0),
        kpiProjected: KpiMetrics.fromJson(json['kpi_projected'] ?? json['kpiProjected']),
        kpiActual: (json['kpi_actual'] ?? json['kpiActual']) != null
            ? KpiMetrics.fromJson(json['kpi_actual'] ?? json['kpiActual'])
            : null,
        aiSummary: json['ai_summary'] ?? json['aiSummary'],
        createdBy: json['owner_id'] ?? json['ownerId'] ?? '',
        createdAt: json['created_at'] ?? json['createdAt'] ?? '',
      );
    }

    final versList = (json['versions'] as List?)
            ?.map((v) => CampaignVersion.fromJson(v))
            .toList() ??
        [];
    final decsList = (json['decisions'] as List?)
            ?.map((d) => ApprovalDecision.fromJson(d))
            .toList() ??
        [];

    EditLock? lock;
    if (json['active_lock'] != null) {
      lock = EditLock.fromJson(json['active_lock']);
    }

    final editorsRaw = json['assigned_editor_ids'] ?? json['assignedEditorIds'];
    final reviewersRaw = json['assigned_reviewer_ids'] ?? json['assignedReviewerIds'];

    return Campaign(
      campaignId: json['campaign_id'] ?? '',
      title: json['title'] ?? '',
      ownerId: json['owner_id'] ?? '',
      ownerName: json['owner_name'] ?? 'Contributor',
      status: json['status'] ?? 'Draft',
      currentVersionId: json['current_version_id'] ?? '',
      currentVersion: currentVer,
      versions: versList,
      decisions: decsList,
      activeLock: lock,
      orgId: (json['org_id'] ?? json['orgId'])?.toString(),
      teamId: (json['team_id'] ?? json['teamId'])?.toString(),
      clientId: (json['client_id'] ?? json['clientId'])?.toString(),
      clientGateEnabled:
          json['client_gate_enabled'] == true || json['clientGateEnabled'] == true,
      assignedEditorIds: editorsRaw is List
          ? editorsRaw.map((e) => e.toString()).toList()
          : const [],
      assignedReviewerIds: reviewersRaw is List
          ? reviewersRaw.map((e) => e.toString()).toList()
          : const [],
      budget: json['budget'] != null ? _toDouble(json['budget']) : currentVer?.budget,
      createdAt: json['created_at'] ?? '',
      updatedAt: json['updated_at'] ?? '',
    );
  }
}

class AppNotification {
  final String notificationId;
  final String title;
  final String message;
  final String channel; // 'in-app', 'push', 'email'
  final String priority;
  final bool isRead;
  final String createdAt;
  final String? campaignId;

  AppNotification({
    required this.notificationId,
    required this.title,
    required this.message,
    required this.channel,
    required this.priority,
    required this.isRead,
    required this.createdAt,
    this.campaignId,
  });

  factory AppNotification.fromJson(Map<String, dynamic> json) {
    return AppNotification(
      notificationId: json['notification_id'] ?? '',
      title: json['title'] ?? '',
      message: json['message'] ?? '',
      channel: json['channel'] ?? 'in-app',
      priority: json['priority'] ?? 'medium',
      isRead: (json['is_read'] == 1 || json['is_read'] == true),
      createdAt: json['created_at'] ?? '',
      campaignId: json['campaign_id'],
    );
  }
}

class Collaborator {
  final String userId;
  final String name;
  final String role;
  final String email;

  Collaborator({
    required this.userId,
    required this.name,
    required this.role,
    required this.email,
  });

  factory Collaborator.fromJson(Map<String, dynamic> json) {
    return Collaborator(
      userId: json['user_id'] ?? '',
      name: json['name'] ?? '',
      role: json['role'] ?? '',
      email: json['email'] ?? '',
    );
  }
}

class DiscussionMessage {
  final String messageId;
  final String authorName;
  final String authorRole;
  final String content;
  final String createdAt;
  final String? parentMessageId;
  final String? versionId;
  final int? versionNo;
  final bool isInternalOnly;
  final List<String> mentions;

  DiscussionMessage({
    required this.messageId,
    required this.authorName,
    required this.authorRole,
    required this.content,
    required this.createdAt,
    this.parentMessageId,
    this.versionId,
    this.versionNo,
    this.isInternalOnly = false,
    this.mentions = const [],
  });

  factory DiscussionMessage.fromJson(Map<String, dynamic> json) {
    List<String> parsedMentions = [];
    if (json['mentions'] is List) {
      parsedMentions = (json['mentions'] as List).map((e) => e.toString()).toList();
    }
    return DiscussionMessage(
      messageId: json['message_id'] ?? '',
      authorName: json['author_name'] ?? '',
      authorRole: json['author_role'] ?? '',
      content: json['content'] ?? '',
      createdAt: json['created_at'] ?? '',
      parentMessageId: json['parent_message_id'],
      versionId: json['version_id'],
      versionNo: json['version_no'] != null
          ? (json['version_no'] as num).toInt()
          : (json['anchored_version_no'] != null ? (json['anchored_version_no'] as num).toInt() : null),
      isInternalOnly: json['is_internal_only'] == true || json['is_internal_only'] == 1,
      mentions: parsedMentions,
    );
  }
}

class ScheduleEvent {
  final String scheduleId;
  final String campaignId;
  final String title;
  final String channel;
  final int versionNo;
  final double budget;
  final String startsAt;
  final String endsAt;
  final String status;

  ScheduleEvent({
    required this.scheduleId,
    required this.campaignId,
    required this.title,
    required this.channel,
    required this.versionNo,
    required this.budget,
    required this.startsAt,
    required this.endsAt,
    required this.status,
  });

  factory ScheduleEvent.fromJson(Map<String, dynamic> json) {
    return ScheduleEvent(
      scheduleId: json['schedule_id'] ?? json['scheduleId'] ?? '',
      campaignId: json['campaign_id'] ?? json['campaignId'] ?? '',
      title: json['title'] ?? '',
      channel: json['channel'] ?? 'Social',
      versionNo: (json['version_no'] ?? json['versionNo'] ?? 1) is int
          ? (json['version_no'] ?? json['versionNo'] ?? 1) as int
          : int.tryParse((json['version_no'] ?? json['versionNo'] ?? 1).toString()) ?? 1,
      budget: _toDouble(json['budget'], 0.0),
      startsAt: json['starts_at'] ?? json['startsAt'] ?? '',
      endsAt: json['ends_at'] ?? json['endsAt'] ?? '',
      status: json['status'] ?? 'SCHEDULED',
    );
  }
}

class AuditEventItem {
  final String eventId;
  final String? campaignId;
  final String? versionId;
  final String? actorId;
  final String actorName;
  final String eventType;
  final String? previousState;
  final String? newState;
  final String summary;
  final String details;
  final Map<String, dynamic>? rawDetails;
  final String? correlationId;
  final String occurredAt;

  AuditEventItem({
    required this.eventId,
    this.campaignId,
    this.versionId,
    this.actorId,
    required this.actorName,
    required this.eventType,
    this.previousState,
    this.newState,
    required this.summary,
    required this.details,
    this.rawDetails,
    this.correlationId,
    required this.occurredAt,
  });

  factory AuditEventItem.fromJson(Map<String, dynamic> json) {
    Map<String, dynamic>? parsedDetails;
    if (json['details'] is Map) {
      parsedDetails = Map<String, dynamic>.from(json['details']);
    } else if (json['details'] is String) {
      try {
        parsedDetails = Map<String, dynamic>.from(jsonDecode(json['details']));
      } catch (_) {}
    }

    final summaryText = json['summary']?.toString() ?? '';
    final detailsStr = json['details'] is Map
        ? jsonEncode(json['details'])
        : (json['details']?.toString() ?? summaryText);

    return AuditEventItem(
      eventId: json['event_id'] ?? '',
      campaignId: json['campaign_id'],
      versionId: json['version_id'] ?? parsedDetails?['version_id'],
      actorId: json['actor_id'] ?? parsedDetails?['actor_id'],
      actorName: json['actor_name'] ?? json['actor_id'] ?? 'System',
      eventType: json['event_type'] ?? '',
      previousState: json['previous_state'] ?? parsedDetails?['previous_state'],
      newState: json['new_state'] ?? parsedDetails?['new_state'] ?? parsedDetails?['decision'],
      summary: summaryText.isNotEmpty ? summaryText : detailsStr,
      details: detailsStr,
      rawDetails: parsedDetails,
      correlationId: json['correlation_id'] ?? parsedDetails?['correlation_id'] ?? parsedDetails?['correlationId'],
      occurredAt: json['created_at'] ?? json['occurred_at'] ?? '',
    );
  }
}

class DiagnosticLogItem {
  final String logId;
  final String correlationId;
  final String eventType;
  final String outcome;
  final String message;
  final String timestamp;

  DiagnosticLogItem({
    required this.logId,
    required this.correlationId,
    required this.eventType,
    required this.outcome,
    required this.message,
    required this.timestamp,
  });

  factory DiagnosticLogItem.fromJson(Map<String, dynamic> json) {
    return DiagnosticLogItem(
      logId: json['log_id'] ?? '',
      correlationId: json['correlation_id'] ?? '',
      eventType: json['event_type'] ?? '',
      outcome: json['outcome'] ?? 'INFO',
      message: json['message'] ?? (json['details'] is Map ? jsonEncode(json['details']) : (json['details']?.toString() ?? '')),
      timestamp: json['recorded_at'] ?? json['timestamp'] ?? '',
    );
  }
}

// --- Mobile Offline Write Sync Queue (FR-13, ADR-005) ---
class OfflineSyncAction {
  final String actionId;
  final String idempotencyKey;
  final String actionType; // 'CREATE_CAMPAIGN', 'UPDATE_CAMPAIGN', 'SAVE_DRAFT', 'SUBMIT_CAMPAIGN', 'MAKE_DECISION', 'SCHEDULE_CAMPAIGN', 'POST_DISCUSSION'
  final String endpoint;
  final String method;
  final Map<String, dynamic> payload;
  final String createdAt;
  String status; // 'PENDING', 'SYNCING', 'SYNCED', 'FAILED'
  String? error;
  int retryCount;
  bool isReplay;
  Map<String, dynamic>? serverResponse;

  OfflineSyncAction({
    required this.actionId,
    required this.idempotencyKey,
    required this.actionType,
    required this.endpoint,
    this.method = 'POST',
    required this.payload,
    required this.createdAt,
    this.status = 'PENDING',
    this.error,
    this.retryCount = 0,
    this.isReplay = false,
    this.serverResponse,
  });

  Map<String, dynamic> toServerAction() => {
    'action_id': actionId,
    'idempotency_key': idempotencyKey,
    'action_type': actionType,
    'endpoint': endpoint,
    'method': method,
    'payload': payload,
    'created_at': createdAt,
  };

  factory OfflineSyncAction.fromJson(Map<String, dynamic> json) {
    return OfflineSyncAction(
      actionId: json['action_id'] ?? json['actionId'] ?? '',
      idempotencyKey: json['idempotency_key'] ?? json['idempotencyKey'] ?? '',
      actionType: json['action_type'] ?? json['actionType'] ?? '',
      endpoint: json['endpoint'] ?? '',
      method: json['method'] ?? 'POST',
      payload: json['payload'] is Map ? Map<String, dynamic>.from(json['payload']) : {},
      createdAt: json['created_at'] ?? json['createdAt'] ?? '',
      status: json['status'] ?? 'PENDING',
      error: json['error'] is Map ? json['error']['message'] ?? jsonEncode(json['error']) : json['error']?.toString(),
      retryCount: json['retry_count'] ?? json['retryCount'] ?? 0,
      isReplay: json['is_replay'] ?? json['isReplay'] ?? false,
      serverResponse: json['data'] is Map
          ? Map<String, dynamic>.from(json['data'])
          : (json['server_response'] is Map ? Map<String, dynamic>.from(json['server_response']) : null),
    );
  }

  Map<String, dynamic> toJson() => {
    'action_id': actionId,
    'idempotency_key': idempotencyKey,
    'action_type': actionType,
    'endpoint': endpoint,
    'method': method,
    'payload': payload,
    'created_at': createdAt,
    'status': status,
    'error': error,
    'retry_count': retryCount,
    'is_replay': isReplay,
    'server_response': serverResponse,
  };
}

// --- Transactional Outbox Event Item (FR-14, ADR-004) ---
class OutboxEventItem {
  final String eventId;
  final String eventType;
  final Map<String, dynamic> payload;
  final String status; // 'PENDING', 'PROCESSING', 'PROCESSED', 'FAILED'
  final int attempts;
  final int maxAttempts;
  final String? nextRetryAt;
  final String? errorLog;
  final String createdAt;
  final String? processedAt;

  OutboxEventItem({
    required this.eventId,
    required this.eventType,
    required this.payload,
    required this.status,
    required this.attempts,
    required this.maxAttempts,
    this.nextRetryAt,
    this.errorLog,
    required this.createdAt,
    this.processedAt,
  });

  factory OutboxEventItem.fromJson(Map<String, dynamic> json) {
    Map<String, dynamic> parsedPayload = {};
    if (json['payload'] is Map) {
      parsedPayload = Map<String, dynamic>.from(json['payload']);
    } else if (json['payload'] is String) {
      try {
        parsedPayload = Map<String, dynamic>.from(jsonDecode(json['payload']));
      } catch (_) {}
    }
    return OutboxEventItem(
      eventId: json['event_id'] ?? json['eventId'] ?? '',
      eventType: json['event_type'] ?? json['eventType'] ?? '',
      payload: parsedPayload,
      status: json['status'] ?? 'PENDING',
      attempts: json['attempts'] ?? 0,
      maxAttempts: json['max_attempts'] ?? json['maxAttempts'] ?? 3,
      nextRetryAt: json['next_retry_at'] ?? json['nextRetryAt'],
      errorLog: json['error_log'] ?? json['errorLog'],
      createdAt: json['created_at'] ?? json['createdAt'] ?? '',
      processedAt: json['processed_at'] ?? json['processedAt'],
    );
  }

  Map<String, dynamic> toJson() => {
    'event_id': eventId,
    'event_type': eventType,
    'payload': payload,
    'status': status,
    'attempts': attempts,
    'max_attempts': maxAttempts,
    'next_retry_at': nextRetryAt,
    'error_log': errorLog,
    'created_at': createdAt,
    'processed_at': processedAt,
  };
}

class OutboxStats {
  final int pending;
  final int processing;
  final int processed;
  final int failed;
  final int total;
  final bool isEmailServiceFailing;

  OutboxStats({
    required this.pending,
    this.processing = 0,
    required this.processed,
    required this.failed,
    required this.total,
    required this.isEmailServiceFailing,
  });

  factory OutboxStats.fromJson(Map<String, dynamic> json) {
    final stats = json['stats'] is Map ? json['stats'] : json;
    final p = (stats['pending'] as num?)?.toInt() ?? 0;
    final proc = (stats['processing'] as num?)?.toInt() ?? 0;
    final pr = (stats['processed'] as num?)?.toInt() ?? 0;
    final f = (stats['failed'] as num?)?.toInt() ?? 0;
    final rawTotal = (stats['total'] as num?)?.toInt();
    return OutboxStats(
      pending: p,
      processing: proc,
      processed: pr,
      failed: f,
      total: rawTotal ?? (p + proc + pr + f),
      isEmailServiceFailing: json['isEmailServiceFailing'] == true,
    );
  }
}

// --- Multi-Tenant Auth, Organization & 7-Role Hierarchy Models ---
class WorkspaceOrganization {
  final String orgId;
  final String name;
  final String slug;
  final String industry;
  final String defaultCurrency;
  final double spendCeilingUsd;
  final Map<String, dynamic> approvalPolicy;
  final String status;

  const WorkspaceOrganization({
    required this.orgId,
    required this.name,
    required this.slug,
    this.industry = 'General',
    this.defaultCurrency = 'USD',
    this.spendCeilingUsd = 50000.0,
    this.approvalPolicy = const {},
    this.status = 'active',
  });

  factory WorkspaceOrganization.fromJson(Map<String, dynamic> json) {
    final rawPolicy = json['approval_policy'] ?? json['approvalPolicy'];
    Map<String, dynamic> policy = {};
    if (rawPolicy is Map) {
      policy = Map<String, dynamic>.from(rawPolicy);
    } else if (rawPolicy is String && rawPolicy.isNotEmpty) {
      try {
        final decoded = jsonDecode(rawPolicy);
        if (decoded is Map) policy = Map<String, dynamic>.from(decoded);
      } catch (_) {}
    }
    return WorkspaceOrganization(
      orgId: (json['org_id'] ?? json['orgId'] ?? '').toString(),
      name: (json['name'] ?? json['org_name'] ?? 'Workspace').toString(),
      slug: (json['slug'] ?? json['org_slug'] ?? 'workspace').toString(),
      industry: (json['industry'] ?? 'General').toString(),
      defaultCurrency:
          (json['default_currency'] ?? json['defaultCurrency'] ?? 'USD').toString(),
      spendCeilingUsd: _toDouble(
        json['spend_ceiling_usd'] ?? json['spendCeilingUsd'],
        50000.0,
      ),
      approvalPolicy: policy,
      status: (json['status'] ?? 'active').toString(),
    );
  }

  Map<String, dynamic> toJson() => {
        'org_id': orgId,
        'name': name,
        'slug': slug,
        'industry': industry,
        'default_currency': defaultCurrency,
        'spend_ceiling_usd': spendCeilingUsd,
        'approval_policy': approvalPolicy,
        'status': status,
      };
}

class OrgMembershipSummary {
  final String membershipId;
  final String orgId;
  final String orgName;
  final String orgSlug;
  final String role;
  final String? teamId;
  final String? teamName;
  final String? title;
  final String defaultCurrency;
  final double spendCeilingUsd;
  final List<String> assignedClientIds;
  final String status;

  const OrgMembershipSummary({
    required this.membershipId,
    required this.orgId,
    required this.orgName,
    required this.orgSlug,
    required this.role,
    this.teamId,
    this.teamName,
    this.title,
    this.defaultCurrency = 'USD',
    this.spendCeilingUsd = 50000.0,
    this.assignedClientIds = const [],
    this.status = 'active',
  });

  factory OrgMembershipSummary.fromJson(Map<String, dynamic> json) {
    final rawClients = json['assigned_client_ids'] ?? json['assignedClientIds'];
    return OrgMembershipSummary(
      membershipId: (json['membership_id'] ?? '').toString(),
      orgId: (json['org_id'] ?? '').toString(),
      orgName: (json['org_name'] ?? json['name'] ?? 'Workspace').toString(),
      orgSlug: (json['org_slug'] ?? json['slug'] ?? 'workspace').toString(),
      role: (json['role'] ?? 'contributor').toString(),
      teamId: json['team_id']?.toString(),
      teamName: json['team_name']?.toString(),
      title: json['title']?.toString(),
      defaultCurrency: (json['default_currency'] ?? 'USD').toString(),
      spendCeilingUsd: _toDouble(json['spend_ceiling_usd'], 50000.0),
      assignedClientIds: rawClients is List
          ? rawClients.map((e) => e.toString()).toList()
          : const [],
      status: (json['status'] ?? 'active').toString(),
    );
  }
}

class OrgCapabilities {
  final String role;
  final String roleLabel;
  final int rank;
  final double spendCeilingUsd;
  final bool canDeleteOrg;
  final bool canManageBillingSso;
  final String teamManagementScope; // 'full' | 'workspace_scoped' | 'none'
  final String briefsMode; // 'full' | 'create_drafts' | 'request_only' | 'none'
  final String editingScope; // 'full' | 'own_or_assigned' | 'none'
  final String approvalScope; // 'override' | 'tier_1' | 'assigned_gates' | 'client_signoff' | 'none'
  final String schedulingScope; // 'full' | 'full_post_approval' | 'request_publish' | 'none'
  final String internalNotesScope; // 'full' | 'internal_only' | 'blocked'
  final String clientCommentsScope; // 'full' | 'view_only'
  final String analyticsScope; // 'full' | 'assigned_clients' | 'blocked' | 'none'
  final bool canViewInternalNotes;
  final bool canPostInternalNotes;
  final bool canViewClientComments;
  final bool canPostClientComments;
  final bool canViewCrossClientAnalytics;

  const OrgCapabilities({
    required this.role,
    required this.roleLabel,
    required this.rank,
    this.spendCeilingUsd = 50000.0,
    required this.canDeleteOrg,
    required this.canManageBillingSso,
    required this.teamManagementScope,
    required this.briefsMode,
    required this.editingScope,
    required this.approvalScope,
    required this.schedulingScope,
    required this.internalNotesScope,
    required this.clientCommentsScope,
    required this.analyticsScope,
    required this.canViewInternalNotes,
    required this.canPostInternalNotes,
    required this.canViewClientComments,
    required this.canPostClientComments,
    required this.canViewCrossClientAnalytics,
  });

  factory OrgCapabilities.fromJson(Map<String, dynamic> json) {
    return OrgCapabilities(
      role: (json['role'] ?? 'contributor').toString(),
      roleLabel: (json['role_label'] ?? json['roleLabel'] ?? 'Contributor').toString(),
      rank: (json['rank'] as num?)?.toInt() ?? 400,
      spendCeilingUsd: _toDouble(
        json['spend_ceiling_usd'] ?? json['spendCeilingUsd'],
        50000.0,
      ),
      canDeleteOrg: json['can_delete_org'] == true,
      canManageBillingSso: json['can_manage_billing_sso'] == true,
      teamManagementScope: (json['team_management_scope'] ?? 'none').toString(),
      briefsMode: (json['briefs_mode'] ?? json['brief_creation_scope'] ?? 'none').toString(),
      editingScope: (json['editing_scope'] ?? 'none').toString(),
      approvalScope: (json['approval_scope'] ?? 'none').toString(),
      schedulingScope: (json['scheduling_scope'] ?? json['publishing_scope'] ?? 'none').toString(),
      internalNotesScope: (json['internal_notes_scope'] ?? 'full').toString(),
      clientCommentsScope: (json['client_comments_scope'] ?? 'full').toString(),
      analyticsScope: (json['analytics_scope'] ?? 'none').toString(),
      canViewInternalNotes: json['can_view_internal_notes'] != false,
      canPostInternalNotes: json['can_post_internal_notes'] == true,
      canViewClientComments: json['can_view_client_comments'] != false,
      canPostClientComments: json['can_post_client_comments'] == true,
      canViewCrossClientAnalytics: json['can_view_cross_client_analytics'] == true,
    );
  }
}

class WorkspaceTeam {
  final String teamId;
  final String orgId;
  final String name;
  final String department;
  final String? leadUserId;
  final String? leadName;
  final int memberCount;

  const WorkspaceTeam({
    required this.teamId,
    required this.orgId,
    required this.name,
    this.department = 'Marketing',
    this.leadUserId,
    this.leadName,
    this.memberCount = 0,
  });

  factory WorkspaceTeam.fromJson(Map<String, dynamic> json) {
    return WorkspaceTeam(
      teamId: (json['team_id'] ?? '').toString(),
      orgId: (json['org_id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      department: (json['department'] ?? 'Marketing').toString(),
      leadUserId: json['lead_user_id']?.toString(),
      leadName: json['lead_name']?.toString(),
      memberCount: (json['member_count'] as num?)?.toInt() ??
          int.tryParse(json['member_count']?.toString() ?? '0') ??
          0,
    );
  }
}

class OrgMemberRecord {
  final String membershipId;
  final String orgId;
  final String userId;
  final String? teamId;
  final String role;
  final String roleLabel;
  final int rank;
  final String? title;
  final String? reportsToUserId;
  final String? managerName;
  final String? teamName;
  final String? teamDepartment;
  final List<String> assignedClientIds;
  final String status;
  final String name;
  final String email;
  final bool emailVerified;
  final String? avatarUrl;

  const OrgMemberRecord({
    required this.membershipId,
    required this.orgId,
    required this.userId,
    this.teamId,
    required this.role,
    required this.roleLabel,
    required this.rank,
    this.title,
    this.reportsToUserId,
    this.managerName,
    this.teamName,
    this.teamDepartment,
    this.assignedClientIds = const [],
    this.status = 'active',
    required this.name,
    required this.email,
    this.emailVerified = true,
    this.avatarUrl,
  });

  factory OrgMemberRecord.fromJson(Map<String, dynamic> json) {
    final rawClients = json['assigned_client_ids'] ?? json['assignedClientIds'];
    return OrgMemberRecord(
      membershipId: (json['membership_id'] ?? '').toString(),
      orgId: (json['org_id'] ?? '').toString(),
      userId: (json['user_id'] ?? json['id'] ?? '').toString(),
      teamId: json['team_id']?.toString(),
      role: (json['role'] ?? 'contributor').toString(),
      roleLabel: (json['role_label'] ?? json['role'] ?? 'Contributor').toString(),
      rank: (json['rank'] as num?)?.toInt() ?? 400,
      title: json['title']?.toString(),
      reportsToUserId: json['reports_to_user_id']?.toString(),
      managerName: json['manager_name']?.toString(),
      teamName: json['team_name']?.toString(),
      teamDepartment: json['team_department']?.toString(),
      assignedClientIds: rawClients is List
          ? rawClients.map((e) => e.toString()).toList()
          : const [],
      status: (json['status'] ?? 'active').toString(),
      name: (json['name'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      emailVerified: json['email_verified'] == true,
      avatarUrl: json['avatar_url']?.toString(),
    );
  }
}

class TeamInvitationRecord {
  final String inviteId;
  final String orgId;
  final String? teamId;
  final String? teamName;
  final String email;
  final String targetRole;
  final String targetRoleLabel;
  final String status;
  final String? invitedByName;
  final String expiresAt;
  final String? acceptedAt;
  final String createdAt;
  final String? inviteToken;

  const TeamInvitationRecord({
    required this.inviteId,
    required this.orgId,
    this.teamId,
    this.teamName,
    required this.email,
    required this.targetRole,
    required this.targetRoleLabel,
    required this.status,
    this.invitedByName,
    required this.expiresAt,
    this.acceptedAt,
    required this.createdAt,
    this.inviteToken,
  });

  factory TeamInvitationRecord.fromJson(Map<String, dynamic> json) {
    return TeamInvitationRecord(
      inviteId: (json['invite_id'] ?? '').toString(),
      orgId: (json['org_id'] ?? '').toString(),
      teamId: json['team_id']?.toString(),
      teamName: json['team_name']?.toString(),
      email: (json['email'] ?? '').toString(),
      targetRole: (json['target_role'] ?? 'contributor').toString(),
      targetRoleLabel:
          (json['target_role_label'] ?? json['target_role'] ?? 'Contributor')
              .toString(),
      status: (json['status'] ?? 'PENDING').toString(),
      invitedByName: json['invited_by_name']?.toString(),
      expiresAt: (json['expires_at'] ?? '').toString(),
      acceptedAt: json['accepted_at']?.toString(),
      createdAt: (json['created_at'] ?? '').toString(),
      inviteToken: json['invite_token']?.toString(),
    );
  }
}

class AuthSessionBundle {
  final User user;
  final WorkspaceOrganization? organization;
  final List<OrgMembershipSummary> memberships;
  final OrgCapabilities? capabilities;
  final String? accessToken;
  final String? refreshToken;
  final int expiresInSeconds;
  final String? sessionId;
  final String? tokenFamilyId;

  const AuthSessionBundle({
    required this.user,
    this.organization,
    this.memberships = const [],
    this.capabilities,
    this.accessToken,
    this.refreshToken,
    this.expiresInSeconds = 900,
    this.sessionId,
    this.tokenFamilyId,
  });

  factory AuthSessionBundle.fromJson(Map<String, dynamic> json) {
    final rawUser = json['user'] is Map
        ? Map<String, dynamic>.from(json['user'] as Map)
        : const <String, dynamic>{};
    final rawOrg = json['organization'] is Map
        ? Map<String, dynamic>.from(json['organization'] as Map)
        : null;
    final rawMemberships = json['memberships'] is List
        ? (json['memberships'] as List)
            .whereType<Map>()
            .map((m) => OrgMembershipSummary.fromJson(Map<String, dynamic>.from(m)))
            .toList()
        : const <OrgMembershipSummary>[];
    final rawCaps = json['capabilities'] is Map
        ? Map<String, dynamic>.from(json['capabilities'] as Map)
        : null;

    return AuthSessionBundle(
      user: User.fromJson(rawUser),
      organization: rawOrg != null ? WorkspaceOrganization.fromJson(rawOrg) : null,
      memberships: rawMemberships,
      capabilities: rawCaps != null ? OrgCapabilities.fromJson(rawCaps) : null,
      accessToken: (json['accessToken'] ?? json['access_token'])?.toString(),
      refreshToken: (json['refreshToken'] ?? json['refresh_token'])?.toString(),
      expiresInSeconds:
          (json['expiresIn'] ?? json['expires_in'] as num?)?.toInt() ?? 900,
      sessionId: (json['sessionId'] ?? json['session_id'])?.toString(),
      tokenFamilyId: (json['tokenFamilyId'] ?? json['token_family_id'])?.toString(),
    );
  }
}



