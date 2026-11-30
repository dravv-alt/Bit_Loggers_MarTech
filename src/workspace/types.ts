export type OrgRole =
  | 'org_owner'
  | 'org_admin'
  | 'workspace_manager'
  | 'contributor'
  | 'reviewer'
  | 'client_guest'
  | 'stakeholder';

export interface OrgCapabilities {
  role: OrgRole;
  role_label: string;
  rank: number;
  spend_ceiling_usd: number;
  can_delete_org: boolean;
  can_manage_billing_sso: boolean;
  team_management_scope: 'full' | 'workspace_scoped' | 'none';
  briefs_mode: 'full' | 'draft_only' | 'request_only' | 'none';
  editing_scope: 'full' | 'own_or_assigned' | 'none';
  approval_scope: 'override' | 'tier_1_capped' | 'assigned_gates' | 'client_signoff' | 'none';
  scheduling_scope: 'full' | 'request_only' | 'none';
  internal_notes_scope: 'full' | 'internal_only' | 'blocked';
  client_comments_scope: 'full' | 'view_only';
  analytics_scope: 'full' | 'assigned_clients' | 'none' | 'blocked';
  can_view_internal_notes: boolean;
  can_post_internal_notes: boolean;
  can_view_client_comments: boolean;
  can_post_client_comments: boolean;
  can_view_cross_client_analytics: boolean;
}

export interface WorkspaceUser {
  id: string;
  user_id?: string;
  name: string;
  email: string;
  role: OrgRole | 'marketer' | 'reviewer' | 'admin' | string;
  org_id?: string;
  team_id?: string | null;
  title?: string | null;
  reports_to_user_id?: string | null;
  assigned_client_ids?: string[];
  email_verified?: boolean;
  capabilities?: OrgCapabilities;
}

export interface WorkspaceOrganization {
  org_id: string;
  name: string;
  slug: string;
  industry?: string;
  default_currency?: string;
  spend_ceiling_usd: number | string;
  approval_policy?: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
}

export interface OrgMembershipSummary {
  membership_id: string;
  org_id: string;
  org_name?: string;
  org_slug?: string;
  team_id?: string | null;
  role: OrgRole | string;
  title?: string | null;
  reports_to_user_id?: string | null;
  assigned_client_ids?: string[];
  status?: string;
}

export interface WorkspaceTeam {
  team_id: string;
  org_id: string;
  name: string;
  department?: string;
  lead_user_id?: string | null;
  lead_name?: string | null;
  member_count?: number | string;
  created_at?: string;
}

export interface OrgMemberRecord {
  user_id: string;
  name: string;
  email: string;
  email_verified?: boolean;
  user_status?: string;
  role: OrgRole | string;
  team_id?: string | null;
  team_name?: string | null;
  title?: string | null;
  reports_to_user_id?: string | null;
  reports_to_name?: string | null;
  assigned_client_ids?: string[];
  status: 'active' | 'suspended' | 'invited' | string;
}

export interface TeamInvitationRecord {
  invite_id: string;
  org_id: string;
  team_id?: string | null;
  team_name?: string | null;
  email: string;
  target_role: OrgRole | string;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED' | string;
  invited_by?: string;
  invited_by_name?: string;
  invite_token?: string;
  expires_at?: string;
  created_at?: string;
}

export interface AuthSessionBundle {
  user: WorkspaceUser;
  organization: WorkspaceOrganization | null;
  memberships: OrgMembershipSummary[];
  capabilities?: OrgCapabilities;
  accessToken: string;
  refreshToken: string;
  expiresIn?: number;
  auth_mode?: string;
}

export interface KpiMetrics {
  conversionRate: number;
  ctr: number;
  roi: number;
  cpa: number;
  aov: number;
}

export interface CampaignVersion {
  version_id: string;
  version_no: number;
  title?: string;
  objective: string;
  target_audience: string;
  channel: string;
  budget: number;
  kpi_projected: KpiMetrics;
  ai_summary?: string;
  creative_headline?: string;
  creative_cta?: string;
  created_by: string;
  created_at: string;
}

export interface ApprovalDecision {
  decision_id: string;
  version_id: string;
  reviewer_id: string;
  reviewer_name?: string;
  decision: 'APPROVED' | 'CHANGES_REQUESTED' | 'REJECTED' | string;
  reason: string;
  policy_reference?: string;
  decided_at: string;
}

export interface EditLock {
  campaign_id: string;
  holder_id: string;
  holder_name?: string;
  expires_at: string;
}

export interface Campaign {
  campaign_id: string;
  org_id?: string;
  team_id?: string | null;
  client_id?: string | null;
  client_name?: string | null;
  assigned_editor_ids?: string[];
  assigned_reviewer_ids?: string[];
  client_gate_enabled?: boolean;
  is_brief_request?: boolean;
  title: string;
  status: string;
  owner_id: string;
  owner_name?: string;
  channel: string;
  budget: number;
  objective?: string;
  target_audience?: string;
  current_version_id?: string;
  current_version?: CampaignVersion;
  versions?: CampaignVersion[];
  decisions?: ApprovalDecision[];
  active_lock?: EditLock | null;
  created_at: string;
  updated_at: string;
}

export interface ScheduleEvent {
  schedule_id: string;
  campaign_id: string;
  version_id: string;
  version_no: number;
  title: string;
  channel: string;
  status: string;
  starts_at: string;
  ends_at: string;
}

export interface WorkspaceNotification {
  notification_id: string;
  title: string;
  message: string;
  channel: string;
  priority: string;
  is_read: number | boolean;
  created_at: string;
  campaign_id?: string;
}

export interface AuditEventItem {
  event_id: string;
  campaign_id?: string;
  actor_id?: string;
  actor_name?: string;
  event_type: string;
  previous_state?: string;
  new_state?: string;
  summary: string;
  details?: string;
  occurred_at: string;
}

export interface OutboxEventItem {
  event_id: string;
  event_type: string;
  status: string;
  attempts: number;
  max_attempts?: number;
  error_log?: string | null;
  next_retry_at?: string;
  created_at: string;
  payload?: Record<string, unknown>;
}

export interface DiagnosticLogItem {
  log_id: string;
  event_type: string;
  outcome: 'SUCCESS' | 'FAILURE' | 'WARNING' | 'INFO' | string;
  correlation_id?: string;
  campaign_id?: string;
  error_category?: string;
  message?: string;
  details?: string;
  occurred_at?: string;
  recorded_at?: string;
}

export interface DiscussionMessage {
  message_id: string;
  campaign_id: string;
  version_id?: string;
  version_no?: number;
  parent_message_id?: string;
  is_internal_only?: boolean;
  author_id: string;
  author_name?: string;
  author_role?: string;
  content: string;
  created_at: string;
}

export interface OfflineSyncItem {
  queue_id: string;
  action_type: 'UPDATE_CAMPAIGN' | 'CREATE_CAMPAIGN' | 'SUBMIT_CAMPAIGN' | 'RECORD_DECISION' | 'POST_DISCUSSION';
  title: string;
  campaign_id?: string;
  idempotency_key: string;
  expected_version?: number;
  payload: Record<string, unknown>;
  status: 'PENDING' | 'SYNCED' | 'CONFLICT';
  attempts: number;
  error_message?: string;
  server_response?: Record<string, unknown>;
  created_at: string;
  synced_at?: string;
}

export interface SpendGuardrailState {
  isPaused: boolean;
  cpaCeiling: number;
  activeCpa: number;
  overrideHistory: Array<{
    id: string;
    action: 'PAUSED' | 'RESUMED' | 'CEILING_UPDATED';
    actorName: string;
    reason: string;
    occurredAt: string;
  }>;
}

export interface WorkspacePreferences {
  themePreset: 'default' | 'gesso' | 'chiaroscuro' | 'neoplastic';
  emailDigest: boolean;
  decisionAlerts: boolean;
  collisionAlerts: boolean;
  compactDensity: boolean;
  spendCeilingUsd: number;
}

export interface CollaboratorOption {
  id: string;
  name: string;
  role: string;
  email?: string;
}

export interface ChannelBreakdownItem {
  channel: string;
  count: number;
  budget: number;
  roi: number;
  conv: number;
}

export interface AnalyticsPayload {
  summary: {
    kpis: Record<
      keyof KpiMetrics,
      {
        projected: number;
        actual: number;
      }
    >;
  };
  channelBreakdown: ChannelBreakdownItem[];
  trends: Array<{
    date: string;
    projectedRevenue: number;
    actualRevenue: number;
    projectedConversions: number;
    actualConversions: number;
  }>;
}

export interface TestCaseResult {
  id: string;
  category?: string;
  qa?: string;
  name: string;
  passed: boolean;
  durationMs?: number;
  note?: string;
  details?: string;
}

export interface TestReport {
  allPassed: boolean;
  passedCount: number;
  total: number;
  isSimulated?: boolean;
  qaSummary: {
    qa01Consistency: string;
    qa02Reliability: string;
    qa03Security: string;
  };
  results: TestCaseResult[];
}

