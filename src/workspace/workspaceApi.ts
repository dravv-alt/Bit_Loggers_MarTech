import {
  api,
  apiRequest,
  clearStoredAuthSession,
  getStoredAuthSession,
  saveStoredAuthSession,
  subscribeAuthExpired,
} from '../api.js';
import {
  canCreateCampaign,
  evaluateCampaignCapabilities,
  evaluateLockState,
  evaluateOrgCapabilities,
  isManagerOrAdminRole,
  isScheduleActive,
  normalizeCampaignStage,
  normalizeRole,
  runClientStateMachineSelfTests,
} from './stateMachine';
import type {
  AnalyticsPayload,
  ApprovalDecision,
  AuditEventItem,
  AuthSessionBundle,
  Campaign,
  CampaignVersion,
  CollaboratorOption,
  DiagnosticLogItem,
  DiscussionMessage,
  OfflineSyncItem,
  OrgMemberRecord,
  OrgMembershipSummary,
  OutboxEventItem,
  ScheduleEvent,
  SpendGuardrailState,
  TeamInvitationRecord,
  TestReport,
  WorkspaceNotification,
  WorkspaceOrganization,
  WorkspacePreferences,
  WorkspaceTeam,
  WorkspaceUser,
} from './types';

export const STATUS_CHIP_COLOR: Record<
  string,
  'lime' | 'rose' | 'yellow' | 'orange' | 'cyan' | 'neutral'
> = {
  Draft: 'neutral',
  Revised: 'neutral',
  Submitted: 'yellow',
  ChangesRequested: 'orange',
  Approved: 'cyan',
  Scheduled: 'lime',
  Rejected: 'rose',
};

export function statusLabel(status: string): string {
  switch (status) {
    case 'Submitted':
      return 'Awaiting review';
    case 'ChangesRequested':
      return 'Changes requested';
    case 'Approved':
      return 'Approved';
    case 'Scheduled':
      return 'Scheduled';
    case 'Rejected':
      return 'Rejected';
    default:
      return 'Draft';
  }
}

export function channelChipColor(
  channel: string,
): 'blue' | 'purple' | 'orange' | 'cyan' | 'lime' | 'rose' {
  switch (channel) {
    case 'Social':
      return 'blue';
    case 'Search':
      return 'orange';
    case 'Email':
      return 'purple';
    case 'Display':
      return 'cyan';
    case 'Video':
      return 'rose';
    default:
      return 'lime';
  }
}

export function formatMoney(amount: number): string {
  return `$${Math.round(amount).toLocaleString('en-US')}`;
}

export function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Recent';
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}h ago`;
  const diffD = Math.floor(diffH / 24);
  return `${diffD}d ago`;
}

const DEFAULT_USERS: WorkspaceUser[] = [
  {
    id: 'usr-admin-1',
    name: 'Sarah Jenkins (Org Owner)',
    email: 'sarah.admin@bitloggers.com',
    role: 'org_owner',
    org_id: 'org-demo-bitloggers',
    assigned_client_ids: [],
  },
  {
    id: 'usr-orgadmin-1',
    name: 'Devon Brooks (Org Admin)',
    email: 'devon.ops@bitloggers.com',
    role: 'org_admin',
    org_id: 'org-demo-bitloggers',
    assigned_client_ids: [],
  },
  {
    id: 'usr-manager-1',
    name: 'Priya Nair (Campaign Manager)',
    email: 'priya.manager@bitloggers.com',
    role: 'workspace_manager',
    org_id: 'org-demo-bitloggers',
    assigned_client_ids: ['cli-acme', 'cli-nordic'],
  },
  {
    id: 'usr-marketer-1',
    name: 'Alice Cooper (Contributor)',
    email: 'alice.marketer@bitloggers.com',
    role: 'contributor',
    org_id: 'org-demo-bitloggers',
    assigned_client_ids: [],
  },
  {
    id: 'usr-reviewer-1',
    name: 'Marcus Vance (Reviewer)',
    email: 'marcus.reviewer@bitloggers.com',
    role: 'reviewer',
    org_id: 'org-demo-bitloggers',
    assigned_client_ids: [],
  },
  {
    id: 'usr-reviewer-2',
    name: 'Elena Rostova (Compliance)',
    email: 'elena.compliance@bitloggers.com',
    role: 'reviewer',
    org_id: 'org-demo-bitloggers',
    assigned_client_ids: [],
  },
  {
    id: 'usr-client-1',
    name: 'Lucas Thorne (External Client)',
    email: 'lucas@acmeclient.com',
    role: 'client_guest',
    org_id: 'org-demo-bitloggers',
    assigned_client_ids: ['cli-acme'],
  },
  {
    id: 'usr-stakeholder-1',
    name: 'Maya Lin (Read-Only Stakeholder)',
    email: 'maya.exec@bitloggers.com',
    role: 'stakeholder',
    org_id: 'org-demo-bitloggers',
    assigned_client_ids: ['cli-acme', 'cli-nordic'],
  },
];

function buildInitialStore() {
  const now = Date.now();
  const iso = (offsetMs: number) => new Date(now + offsetMs).toISOString();
  const day = 86400000;

  const camp1v1: CampaignVersion = {
    version_id: 'ver-camp-01-1',
    version_no: 1,
    objective: 'Launch summer solar battery rebates across Tier-1 metro households.',
    target_audience: 'Homeowners age 28-54 researching residential clean energy',
    channel: 'Social',
    budget: 18500,
    kpi_projected: { conversionRate: 4.1, ctr: 4.8, roi: 4.4, cpa: 22.0, aov: 145.0 },
    ai_summary: 'Initial metro pilot focusing on rooftop solar incentive calculators.',
    created_by: 'usr-marketer-1',
    created_at: iso(-5 * day),
  };
  const camp1v2: CampaignVersion = {
    version_id: 'ver-camp-01-2',
    version_no: 2,
    objective: 'Scale verified solar rebate creatives with tighter lookalike exclusion caps.',
    target_audience: 'Clean-tech homeowners within utility TOU tariff zones (exclude recent buyers)',
    channel: 'Social',
    budget: 24500,
    kpi_projected: { conversionRate: 4.6, ctr: 5.3, roi: 5.1, cpa: 19.4, aov: 158.0 },
    ai_summary: 'Version 2 raises daily pacing cap by 32% with strict frequency caps.',
    creative_headline: 'Cut summer grid bills by up to 42% with verified rebate tiers',
    creative_cta: 'Calculate rebate',
    created_by: 'usr-marketer-1',
    created_at: iso(-2 * day),
  };

  const camp2v1: CampaignVersion = {
    version_id: 'ver-camp-02-1',
    version_no: 1,
    objective: 'Pre-holiday VIP early access pass for high-LTV CRM subscribers.',
    target_audience: 'All loyalty tiers with >=1 prior purchase',
    channel: 'Email',
    budget: 22000,
    kpi_projected: { conversionRate: 5.2, ctr: 6.1, roi: 5.1, cpa: 17.5, aov: 132.0 },
    ai_summary: 'Broad loyalty blast requested narrower cohorting during compliance check.',
    created_by: 'usr-marketer-1',
    created_at: iso(-3 * day),
  };

  const camp3v1: CampaignVersion = {
    version_id: 'ver-camp-03-1',
    version_no: 1,
    objective: 'Capture high-intent enterprise workflow search demand across NA & EU.',
    target_audience: 'VP Marketing & RevOps leads evaluating campaign governance tooling',
    channel: 'Search',
    budget: 28000,
    kpi_projected: { conversionRate: 4.8, ctr: 6.5, roi: 5.5, cpa: 38.0, aov: 240.0 },
    ai_summary: 'Awaiting final reviewer signoff on exact-match competitor keywords.',
    created_by: 'usr-marketer-1',
    created_at: iso(-6 * 3600000),
  };

  const camp4v1: CampaignVersion = {
    version_id: 'ver-camp-04-1',
    version_no: 1,
    objective: 'Interactive display retargeting sequence for abandoned trial signups.',
    target_audience: 'Workspace admins who started onboarding within 14 days',
    channel: 'Display',
    budget: 15000,
    kpi_projected: { conversionRate: 2.1, ctr: 1.9, roi: 2.4, cpa: 44.0, aov: 112.0 },
    ai_summary: 'Ready for initial compliance submission.',
    created_by: 'usr-marketer-1',
    created_at: iso(-12 * 3600000),
  };

  const campaigns: Campaign[] = [
    {
      campaign_id: 'camp-01',
      title: 'Summer Solar Flash Sale',
      status: 'Scheduled',
      owner_id: 'usr-marketer-1',
      owner_name: 'Alice Cooper',
      channel: camp1v2.channel,
      budget: camp1v2.budget,
      objective: camp1v2.objective,
      target_audience: camp1v2.target_audience,
      current_version_id: camp1v2.version_id,
      current_version: camp1v2,
      versions: [camp1v1, camp1v2],
      decisions: [
        {
          decision_id: 'dec-01',
          version_id: camp1v2.version_id,
          reviewer_id: 'usr-reviewer-1',
          reviewer_name: 'Marcus Vance',
          decision: 'APPROVED',
          reason: 'CPA ceiling ($25) and utility tariff compliance disclaimers verified.',
          policy_reference: 'POL-CPA-2026',
          decided_at: iso(-36 * 3600000),
        },
      ],
      active_lock: null,
      created_at: camp1v1.created_at,
      updated_at: iso(-24 * 3600000),
    },
    {
      campaign_id: 'camp-02',
      title: 'Black Friday VIP Pass',
      status: 'ChangesRequested',
      owner_id: 'usr-marketer-1',
      owner_name: 'Alice Cooper',
      channel: camp2v1.channel,
      budget: camp2v1.budget,
      objective: camp2v1.objective,
      target_audience: camp2v1.target_audience,
      current_version_id: camp2v1.version_id,
      current_version: camp2v1,
      versions: [camp2v1],
      decisions: [
        {
          decision_id: 'dec-02',
          version_id: camp2v1.version_id,
          reviewer_id: 'usr-reviewer-1',
          reviewer_name: 'Marcus Vance',
          decision: 'CHANGES_REQUESTED',
          reason: 'Narrow cohort to top 20% RFM segment before second send approval.',
          policy_reference: 'POL-CRM-14',
          decided_at: iso(-4 * 3600000),
        },
      ],
      active_lock: null,
      created_at: camp2v1.created_at,
      updated_at: iso(-4 * 3600000),
    },
    {
      campaign_id: 'camp-03',
      title: 'Enterprise AI Rollout',
      status: 'Submitted',
      owner_id: 'usr-marketer-1',
      owner_name: 'Alice Cooper',
      channel: camp3v1.channel,
      budget: camp3v1.budget,
      objective: camp3v1.objective,
      target_audience: camp3v1.target_audience,
      current_version_id: camp3v1.version_id,
      current_version: camp3v1,
      versions: [camp3v1],
      decisions: [],
      active_lock: null,
      created_at: camp3v1.created_at,
      updated_at: iso(-5 * 3600000),
    },
    {
      campaign_id: 'camp-04',
      title: 'Display Trial Recovery',
      status: 'Approved',
      owner_id: 'usr-marketer-1',
      owner_name: 'Alice Cooper',
      channel: camp4v1.channel,
      budget: camp4v1.budget,
      objective: camp4v1.objective,
      target_audience: camp4v1.target_audience,
      current_version_id: camp4v1.version_id,
      current_version: camp4v1,
      versions: [camp4v1],
      decisions: [
        {
          decision_id: 'dec-04',
          version_id: camp4v1.version_id,
          reviewer_id: 'usr-reviewer-1',
          reviewer_name: 'Marcus Vance',
          decision: 'APPROVED',
          reason: 'Retargeting frequency capped cleanly; approved for calendar flight.',
          policy_reference: 'POL-DSP-08',
          decided_at: iso(-2 * 3600000),
        },
      ],
      active_lock: null,
      created_at: camp4v1.created_at,
      updated_at: iso(-2 * 3600000),
    },
  ];

  const calendar: ScheduleEvent[] = [
    {
      schedule_id: 'sch-01',
      campaign_id: 'camp-01',
      version_id: camp1v2.version_id,
      version_no: 2,
      title: 'Summer Solar Flash Sale',
      channel: 'Social',
      status: 'ACTIVE',
      starts_at: iso(1 * day),
      ends_at: iso(9 * day),
    },
    {
      schedule_id: 'sch-02',
      campaign_id: 'camp-03',
      version_id: camp3v1.version_id,
      version_no: 1,
      title: 'Enterprise Search Core Window',
      channel: 'Search',
      status: 'ACTIVE',
      starts_at: iso(4 * day),
      ends_at: iso(14 * day),
    },
  ];

  const notifications: WorkspaceNotification[] = [
    {
      notification_id: 'notif-01',
      title: 'Revisions requested on Black Friday VIP Pass',
      message: 'Marcus Vance requested tighter top 20% VIP cohort targeting before signoff.',
      channel: 'in-app',
      priority: 'high',
      is_read: 0,
      created_at: iso(-24 * 60000),
      campaign_id: 'camp-02',
    },
    {
      notification_id: 'notif-02',
      title: 'Enterprise AI Rollout awaiting review',
      message: 'Version v1 ($28,000 Search) submitted for compliance approval.',
      channel: 'push',
      priority: 'medium',
      is_read: 0,
      created_at: iso(-3 * 3600000),
      campaign_id: 'camp-03',
    },
    {
      notification_id: 'notif-03',
      title: 'Summer Solar Flash Sale scheduled',
      message: 'Flight window confirmed on Social lane without overlap collisions.',
      channel: 'email',
      priority: 'low',
      is_read: 1,
      created_at: iso(-1 * day),
      campaign_id: 'camp-01',
    },
  ];

  const audit: AuditEventItem[] = [
    {
      event_id: 'aud-104',
      campaign_id: 'camp-04',
      actor_id: 'usr-reviewer-1',
      actor_name: 'Marcus Vance',
      event_type: 'CAMPAIGN_APPROVED',
      previous_state: 'Submitted',
      new_state: 'Approved',
      summary: 'Approved Display Trial Recovery (v1) with POL-DSP-08.',
      details: 'Retargeting frequency cap confirmed at 3 impressions / 24h.',
      occurred_at: iso(-2 * 3600000),
    },
    {
      event_id: 'aud-103',
      campaign_id: 'camp-02',
      actor_id: 'usr-reviewer-1',
      actor_name: 'Marcus Vance',
      event_type: 'CHANGES_REQUESTED',
      previous_state: 'Submitted',
      new_state: 'ChangesRequested',
      summary: 'Requested audience cohort refinement on Black Friday VIP Pass.',
      details: 'Reason: Narrow cohort to top 20% RFM segment before second send approval.',
      occurred_at: iso(-4 * 3600000),
    },
    {
      event_id: 'aud-102',
      campaign_id: 'camp-03',
      actor_id: 'usr-marketer-1',
      actor_name: 'Alice Cooper',
      event_type: 'CAMPAIGN_SUBMITTED',
      previous_state: 'Draft',
      new_state: 'Submitted',
      summary: 'Submitted Enterprise AI Rollout v1 for reviewer evaluation.',
      details: 'Idempotency key verified; outbox email + push notification queued.',
      occurred_at: iso(-5 * 3600000),
    },
    {
      event_id: 'aud-101',
      campaign_id: 'camp-01',
      actor_id: 'usr-marketer-1',
      actor_name: 'Alice Cooper',
      event_type: 'CAMPAIGN_SCHEDULED',
      previous_state: 'Approved',
      new_state: 'Scheduled',
      summary: 'Scheduled Summer Solar Flash Sale v2 on Social lane.',
      details: 'No overlapping GiST exclusion collision found in flight window.',
      occurred_at: iso(-24 * 3600000),
    },
  ];

  const outbox: OutboxEventItem[] = [
    {
      event_id: 'obx-903',
      event_type: 'CAMPAIGN_APPROVED_EMAIL',
      status: 'PROCESSED',
      attempts: 1,
      max_attempts: 3,
      error_log: null,
      next_retry_at: iso(-2 * 3600000),
      created_at: iso(-2 * 3600000),
    },
    {
      event_id: 'obx-902',
      event_type: 'CHANGES_REQUESTED_PUSH',
      status: 'PROCESSED',
      attempts: 1,
      max_attempts: 3,
      error_log: null,
      next_retry_at: iso(-4 * 3600000),
      created_at: iso(-4 * 3600000),
    },
    {
      event_id: 'obx-901',
      event_type: 'CAMPAIGN_SUBMITTED_EMAIL',
      status: 'PENDING',
      attempts: 0,
      max_attempts: 3,
      error_log: null,
      next_retry_at: iso(60000),
      created_at: iso(-5 * 3600000),
    },
  ];

  const diagnostics: DiagnosticLogItem[] = [
    {
      log_id: 'diag-01',
      event_type: 'VERSION_CHECK',
      outcome: 'SUCCESS',
      correlation_id: 'c-4821a9f0',
      campaign_id: 'camp-01',
      message: 'Verified optimistic lock expected_version=2 before flight scheduling.',
      occurred_at: iso(-24 * 3600000),
    },
    {
      log_id: 'diag-02',
      event_type: 'RBAC_DECISION_GUARD',
      outcome: 'SUCCESS',
      correlation_id: 'c-71b40e22',
      campaign_id: 'camp-02',
      message: 'Enforced separation-of-duties review policy for reviewer usr-reviewer-1.',
      occurred_at: iso(-4 * 3600000),
    },
  ];

  const discussions: Record<string, DiscussionMessage[]> = {
    'camp-01': [
      {
        message_id: 'msg-1',
        campaign_id: 'camp-01',
        author_id: 'usr-reviewer-1',
        author_name: 'Marcus Vance',
        author_role: 'reviewer',
        content: 'Version v2 looks clean. Utility disclaimer contrast verified at 4.9:1.',
        created_at: iso(-30 * 3600000),
      },
    ],
    'camp-02': [
      {
        message_id: 'msg-2',
        campaign_id: 'camp-02',
        author_id: 'usr-reviewer-1',
        author_name: 'Marcus Vance',
        author_role: 'reviewer',
        content: '@Alice Cooper please filter out dormant 180-day opt-outs so deliverability stays above 98%.',
        created_at: iso(-3.5 * 3600000),
      },
    ],
  };

  const initialPreferences: WorkspacePreferences = {
    themePreset: 'default',
    emailDigest: true,
    decisionAlerts: true,
    collisionAlerts: true,
    compactDensity: false,
    spendCeilingUsd: 25,
  };

  let savedPrefs = initialPreferences;
  let savedQueue: OfflineSyncItem[] = [];
  if (typeof window !== 'undefined') {
    try {
      const rawPrefs = window.localStorage.getItem('cg_v3_preferences');
      if (rawPrefs) savedPrefs = { ...initialPreferences, ...JSON.parse(rawPrefs) };
      const rawQueue = window.localStorage.getItem('cg_v3_sync_queue');
      if (rawQueue) savedQueue = JSON.parse(rawQueue);
    } catch {
      // ignore storage failure
    }
  }

  return {
    users: DEFAULT_USERS,
    campaigns,
    calendar,
    notifications,
    audit,
    outbox,
    diagnostics,
    discussions,
    isEmailFailing: false,
    isGeminiFailing: false,
    isOfflineSimulated: false,
    usingOfflineFallback: false,
    syncQueue: savedQueue,
    spendGuardrail: {
      isPaused: false,
      cpaCeiling: savedPrefs.spendCeilingUsd || 25,
      activeCpa: 22.8,
      overrideHistory: [
        {
          id: 'sg-init-1',
          action: 'CEILING_UPDATED',
          actorName: 'Marcus Vance',
          reason: 'Set Q4 enterprise blended CPA ceiling to $25.00 before holiday scaling.',
          occurredAt: iso(-16 * 3600000),
        },
      ],
    } as SpendGuardrailState,
    preferences: savedPrefs,
  };
}

const store = buildInitialStore();

function persistSyncAndPrefs() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem('cg_v3_preferences', JSON.stringify(store.preferences));
    window.localStorage.setItem('cg_v3_sync_queue', JSON.stringify(store.syncQueue));
  } catch {
    // ignore
  }
}

function pushLocalEvent(opts: {
  campaignId?: string;
  actor: WorkspaceUser;
  eventType: string;
  previousState?: string;
  newState?: string;
  summary: string;
  details?: string;
  notifTitle?: string;
  notifMessage?: string;
  priority?: string;
}) {
  const now = new Date().toISOString();
  store.audit.unshift({
    event_id: `aud-${Date.now() % 100000}`,
    campaign_id: opts.campaignId,
    actor_id: opts.actor.id,
    actor_name: opts.actor.name,
    event_type: opts.eventType,
    previous_state: opts.previousState,
    new_state: opts.newState,
    summary: opts.summary,
    details: opts.details,
    occurred_at: now,
  });

  if (opts.notifTitle && opts.notifMessage) {
    store.notifications.unshift({
      notification_id: `notif-${Date.now() % 100000}`,
      title: opts.notifTitle,
      message: opts.notifMessage,
      channel: 'in-app',
      priority: opts.priority || 'high',
      is_read: 0,
      created_at: now,
      campaign_id: opts.campaignId,
    });
    store.outbox.unshift({
      event_id: `obx-${Date.now() % 100000}`,
      event_type: opts.eventType,
      status: store.isEmailFailing ? 'FAILED' : 'PROCESSED',
      attempts: 1,
      max_attempts: 3,
      error_log: store.isEmailFailing ? 'EmailProviderGatewayTimeout: MockSMTP unreachable' : null,
      created_at: now,
    });
  }
}

function normalizeCampaign(raw: Record<string, unknown>): Campaign {
  const c = raw as unknown as Campaign;
  return {
    ...c,
    status: normalizeCampaignStage(c.status),
    channel: c.channel || c.current_version?.channel || 'Social',
    budget: Number(c.budget ?? c.current_version?.budget ?? 0),
    objective: c.objective ?? c.current_version?.objective ?? '',
    target_audience: c.target_audience ?? c.current_version?.target_audience ?? '',
  };
}

function hydrateLock(c: Campaign, user: WorkspaceUser): Campaign {
  const lockState = evaluateLockState(c.active_lock, user.id);
  if (lockState.status === 'expired') {
    return { ...c, active_lock: null };
  }
  return c;
}

export const workspaceApi = {
  get isOfflineMode() {
    return store.usingOfflineFallback;
  },

  isDevBuild(): boolean {
    const env = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
    return Boolean(env?.DEV);
  },

  getPublicEnv(key: string): string | undefined {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return env?.[key];
  },

  getDefaultDemoUsers(): WorkspaceUser[] {
    return [...DEFAULT_USERS];
  },

  getStoredAuthSession(): AuthSessionBundle | null {
    return getStoredAuthSession() as AuthSessionBundle | null;
  },

  clearStoredAuthSession(): void {
    clearStoredAuthSession();
  },

  subscribeAuthExpired(listener: () => void): () => void {
    return subscribeAuthExpired(listener);
  },

  async restoreAuthSession(): Promise<AuthSessionBundle | null> {
    const cached = getStoredAuthSession() as AuthSessionBundle | null;
    if (!cached?.accessToken && !cached?.refreshToken) {
      return null;
    }
    try {
      const me = await api.getMe();
      const latest = (getStoredAuthSession() as AuthSessionBundle | null) || cached;
      const merged: AuthSessionBundle = {
        ...latest,
        user: me.user,
        organization: me.organization || latest.organization || null,
        memberships: me.memberships || latest.memberships || [],
        capabilities: me.capabilities || latest.capabilities,
        auth_mode: me.auth_mode || 'jwt',
      };
      saveStoredAuthSession(merged);
      store.usingOfflineFallback = false;
      return merged;
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 401 || status === 403) {
        clearStoredAuthSession();
        return null;
      }
      // Network unreachable — preserve offline fallback session if user was signed in
      if (cached?.user) {
        store.usingOfflineFallback = true;
        return cached;
      }
      return null;
    }
  },

  async signup(payload: {
    name: string;
    email: string;
    password: string;
    org_name?: string;
    invite_token?: string;
    industry?: string;
    currency?: string;
  }): Promise<AuthSessionBundle> {
    return (await api.signup(payload)) as AuthSessionBundle;
  },

  async login(payload: { email: string; password: string; org_id?: string }): Promise<AuthSessionBundle> {
    return (await api.login(payload)) as AuthSessionBundle;
  },

  async loginWithGoogle(payload: {
    id_token: string;
    org_name?: string;
    invite_token?: string;
  }): Promise<AuthSessionBundle> {
    return (await api.loginWithGoogle(payload)) as AuthSessionBundle;
  },

  async demoLogin(userId: string, orgId?: string): Promise<AuthSessionBundle> {
    try {
      const fn = api.demoLogin as (id: string, org?: string | null) => Promise<unknown>;
      const session = (await fn(userId, orgId ?? null)) as AuthSessionBundle;
      store.usingOfflineFallback = false;
      return session;
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 403 || status === 404) throw err;
      const fallbackUser = DEFAULT_USERS.find((u) => u.id === userId) || DEFAULT_USERS[3];
      store.usingOfflineFallback = true;
      const localBundle: AuthSessionBundle = {
        user: fallbackUser,
        organization: {
          org_id: 'org-demo-bitloggers',
          name: 'Bit Loggers Studio',
          slug: 'bit-loggers',
          industry: 'MarTech',
          default_currency: 'USD',
          spend_ceiling_usd: 50000,
        },
        memberships: [
          {
            membership_id: `mem-${fallbackUser.id}`,
            org_id: 'org-demo-bitloggers',
            org_name: 'Bit Loggers Studio',
            role: fallbackUser.role,
          },
        ],
        capabilities: evaluateOrgCapabilities(fallbackUser),
        accessToken: '',
        refreshToken: '',
      };
      return localBundle;
    }
  },

  async logout(): Promise<void> {
    await api.logout();
  },

  async logoutAll(): Promise<void> {
    await api.logoutAll();
  },

  async switchOrganization(orgId: string): Promise<AuthSessionBundle> {
    return (await api.switchOrganization(orgId)) as AuthSessionBundle;
  },

  async verifyEmail(token: string): Promise<{ verified: boolean; user_id: string }> {
    return (await api.verifyEmail(token)) as { verified: boolean; user_id: string };
  },

  async requestPasswordReset(email: string): Promise<{ accepted: boolean; dev_reset_token?: string }> {
    return (await api.forgotPassword(email)) as { accepted: boolean; dev_reset_token?: string };
  },

  async resetPassword(token: string, newPassword: string): Promise<{ reset: boolean }> {
    return (await api.resetPassword(token, newPassword)) as { reset: boolean };
  },

  async deleteAccount(): Promise<{ deleted: boolean; user_id: string }> {
    return (await api.deleteAccount()) as { deleted: boolean; user_id: string };
  },

  async getCurrentOrganization(): Promise<{
    organization: WorkspaceOrganization;
    capabilities: AuthSessionBundle['capabilities'];
  }> {
    return (await api.getCurrentOrganization()) as {
      organization: WorkspaceOrganization;
      capabilities: AuthSessionBundle['capabilities'];
    };
  },

  async updateOrganization(patch: {
    name?: string;
    industry?: string;
    default_currency?: string;
    spend_ceiling_usd?: number;
  }): Promise<{ organization: WorkspaceOrganization; capabilities: AuthSessionBundle['capabilities'] }> {
    const res = (await api.updateOrganization(patch)) as {
      organization: WorkspaceOrganization;
      capabilities: AuthSessionBundle['capabilities'];
    };
    const stored = getStoredAuthSession() as AuthSessionBundle | null;
    if (stored && res?.organization) {
      saveStoredAuthSession({
        ...stored,
        organization: res.organization,
        capabilities: res.capabilities || stored.capabilities,
      });
    }
    return res;
  },

  async deleteOrganization(): Promise<{ deleted: boolean; org_id: string }> {
    return (await api.deleteOrganization()) as { deleted: boolean; org_id: string };
  },

  async listTeams(): Promise<WorkspaceTeam[]> {
    const res = (await api.listTeams()) as { teams?: WorkspaceTeam[] };
    return res.teams || [];
  },

  async createTeam(payload: { name: string; department?: string; lead_user_id?: string | null }): Promise<WorkspaceTeam> {
    const res = (await api.createTeam(payload)) as { team: WorkspaceTeam };
    return res.team;
  },

  async listMembers(): Promise<OrgMemberRecord[]> {
    const res = (await api.listMembers()) as { members?: OrgMemberRecord[] };
    return res.members || [];
  },

  async updateMember(
    userId: string,
    patch: {
      role?: string;
      team_id?: string | null;
      title?: string | null;
      reports_to_user_id?: string | null;
      assigned_client_ids?: string[];
      status?: string;
    },
  ): Promise<OrgMemberRecord> {
    const res = (await api.updateMember(userId, patch)) as { member: OrgMemberRecord };
    return res.member;
  },

  async listInvitations(): Promise<TeamInvitationRecord[]> {
    const res = (await api.listInvitations()) as { invitations?: TeamInvitationRecord[] };
    return res.invitations || [];
  },

  async createInvitation(payload: {
    email: string;
    target_role: string;
    team_id?: string | null;
  }): Promise<TeamInvitationRecord> {
    const res = (await api.createInvitation(payload)) as { invitation: TeamInvitationRecord };
    return res.invitation;
  },

  async revokeInvitation(inviteId: string): Promise<void> {
    await api.revokeInvitation(inviteId);
  },

  async acceptInvitation(inviteToken: string): Promise<{ joined: boolean; org_id: string; role: string }> {
    return (await api.acceptInvitation(inviteToken)) as { joined: boolean; org_id: string; role: string };
  },

  async getUsers(): Promise<WorkspaceUser[]> {
    try {
      const res = await api.getUsers();
      if (Array.isArray(res?.users) && res.users.length > 0) {
        store.usingOfflineFallback = false;
        return res.users;
      }
    } catch {
      store.usingOfflineFallback = true;
    }
    return store.users;
  },

  async getCampaigns(user: WorkspaceUser): Promise<Campaign[]> {
    try {
      const res = await api.getCampaigns({}, user);
      if (Array.isArray(res?.campaigns)) {
        store.usingOfflineFallback = false;
        return res.campaigns.map((c: Record<string, unknown>) =>
          hydrateLock(normalizeCampaign(c), user),
        );
      }
    } catch {
      store.usingOfflineFallback = true;
    }
    return store.campaigns.map((c) => hydrateLock({ ...c }, user));
  },

  async getCampaign(id: string, user: WorkspaceUser): Promise<Campaign> {
    try {
      const res = await api.getCampaign(id, user);
      if (res?.campaign_id) {
        store.usingOfflineFallback = false;
        return hydrateLock(normalizeCampaign(res), user);
      }
    } catch {
      store.usingOfflineFallback = true;
    }
    const found = store.campaigns.find((c) => c.campaign_id === id) || store.campaigns[0];
    return hydrateLock({ ...found }, user);
  },

  async createCampaign(
    payload: {
      title: string;
      channel: string;
      budget: number;
      objective: string;
      target_audience: string;
      kpi_projected: CampaignVersion['kpi_projected'];
      ai_summary?: string;
    },
    user: WorkspaceUser,
  ): Promise<Campaign> {
    try {
      const res = await api.createCampaign(payload, user);
      if (res?.campaign_id) return normalizeCampaign(res);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status && status < 500 && status !== 401) throw err;
      store.usingOfflineFallback = true;
    }

    if (!canCreateCampaign(user)) {
      throw new Error('Only marketers or administrators can create campaign proposals.');
    }

    const now = new Date().toISOString();
    const id = `camp-${Date.now() % 10000}`;
    const ver: CampaignVersion = {
      version_id: `ver-${id}-1`,
      version_no: 1,
      objective: payload.objective,
      target_audience: payload.target_audience,
      channel: payload.channel,
      budget: Number(payload.budget),
      kpi_projected: payload.kpi_projected,
      ai_summary: payload.ai_summary,
      created_by: user.id,
      created_at: now,
    };
    const camp: Campaign = {
      campaign_id: id,
      title: payload.title,
      status: 'Draft',
      owner_id: user.id,
      owner_name: user.name,
      channel: payload.channel,
      budget: Number(payload.budget),
      objective: payload.objective,
      target_audience: payload.target_audience,
      current_version_id: ver.version_id,
      current_version: ver,
      versions: [ver],
      decisions: [],
      active_lock: null,
      created_at: now,
      updated_at: now,
    };
    store.campaigns.unshift(camp);
    pushLocalEvent({
      campaignId: camp.campaign_id,
      actor: user,
      eventType: 'VERSION_CREATED',
      newState: 'Draft',
      summary: `Created ${camp.title} (v1 draft).`,
    });
    return camp;
  },

  async updateCampaign(
    id: string,
    payload: {
      title: string;
      channel: string;
      budget: number;
      objective: string;
      target_audience: string;
      kpi_projected: CampaignVersion['kpi_projected'];
      ai_summary?: string;
    },
    user: WorkspaceUser,
    expectedVersion?: number,
  ): Promise<Campaign> {
    try {
      const res = await api.updateCampaign(id, payload, user, expectedVersion);
      if (res?.campaign_id) return normalizeCampaign(res);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 409 || status === 400 || status === 403 || status === 423) throw err;
      store.usingOfflineFallback = true;
    }

    const idx = store.campaigns.findIndex((c) => c.campaign_id === id);
    if (idx < 0) throw new Error('Campaign not found');
    const prev = hydrateLock(store.campaigns[idx], user);
    const caps = evaluateCampaignCapabilities(prev, user);
    if (!caps.canEdit) {
      throw new Error(caps.editBlockedReason || 'Only the campaign owner can edit this proposal.');
    }
    const currentNo = prev.current_version?.version_no || 1;
    if (expectedVersion !== undefined && expectedVersion !== currentNo) {
      throw new Error(`Version conflict: expected v${expectedVersion}, current is v${currentNo}.`);
    }
    const nextNo = currentNo + 1;
    const now = new Date().toISOString();
    const ver: CampaignVersion = {
      version_id: `ver-${id}-${nextNo}`,
      version_no: nextNo,
      objective: payload.objective,
      target_audience: payload.target_audience,
      channel: payload.channel,
      budget: Number(payload.budget),
      kpi_projected: payload.kpi_projected,
      ai_summary: payload.ai_summary,
      created_by: user.id,
      created_at: now,
    };
    const nextStatus = 'Draft';
    const updated: Campaign = {
      ...prev,
      title: payload.title,
      status: nextStatus,
      channel: payload.channel,
      budget: Number(payload.budget),
      objective: payload.objective,
      target_audience: payload.target_audience,
      current_version_id: ver.version_id,
      current_version: ver,
      versions: [...(prev.versions || []), ver],
      updated_at: now,
    };
    store.campaigns[idx] = updated;
    pushLocalEvent({
      campaignId: id,
      actor: user,
      eventType: 'VERSION_CREATED',
      previousState: prev.status,
      newState: nextStatus,
      summary: `Revised ${updated.title} -> v${nextNo}.`,
    });
    return updated;
  },

  async submitCampaign(id: string, user: WorkspaceUser): Promise<void> {
    const campPreview = store.campaigns.find((c) => c.campaign_id === id);
    const idemKey = `submit-${id}-v${campPreview?.current_version?.version_no || 1}`;
    try {
      await api.submitCampaign(id, user, idemKey);
      return;
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status && status < 500 && status !== 401) throw err;
      store.usingOfflineFallback = true;
    }

    const camp = store.campaigns.find((c) => c.campaign_id === id);
    if (!camp) throw new Error('Campaign not found');
    const caps = evaluateCampaignCapabilities(hydrateLock(camp, user), user);
    if (!caps.canSubmit) {
      throw new Error(caps.submitBlockedReason || 'Campaign cannot be submitted in its current state.');
    }
    const prev = camp.status;
    camp.status = 'Submitted';
    camp.updated_at = new Date().toISOString();
    pushLocalEvent({
      campaignId: id,
      actor: user,
      eventType: 'CAMPAIGN_SUBMITTED',
      previousState: prev,
      newState: 'Submitted',
      summary: `Submitted ${camp.title} v${camp.current_version?.version_no || 1} for review.`,
      notifTitle: `${camp.title} submitted for review`,
      notifMessage: `${user.name} queued v${camp.current_version?.version_no || 1} (${formatMoney(camp.budget)} ${camp.channel}) for compliance approval.`,
      priority: 'medium',
    });
  },

  async makeDecision(
    id: string,
    decision: 'APPROVED' | 'CHANGES_REQUESTED' | 'REJECTED',
    data: { version_id: string; reason: string; policy_reference?: string },
    user: WorkspaceUser,
  ): Promise<void> {
    try {
      if (decision === 'APPROVED') await api.approveCampaign(id, data, user);
      else if (decision === 'CHANGES_REQUESTED') await api.requestChanges(id, data, user);
      else await api.rejectCampaign(id, data, user);
      return;
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status && status < 500 && status !== 401) throw err;
      store.usingOfflineFallback = true;
    }

    const camp = store.campaigns.find((c) => c.campaign_id === id);
    if (!camp) throw new Error('Campaign not found');
    if (!data.reason || !data.reason.trim()) {
      throw new Error('A non-empty justification reason is required for every review decision.');
    }
    const caps = evaluateCampaignCapabilities(hydrateLock(camp, user), user);
    if (!caps.canReview) {
      throw new Error(caps.reviewBlockedReason || 'Review signoff cannot be recorded in this state.');
    }
    const prevState = camp.status;
    const nextState =
      decision === 'APPROVED'
        ? 'Approved'
        : decision === 'CHANGES_REQUESTED'
          ? 'ChangesRequested'
          : 'Rejected';
    camp.status = nextState;
    camp.updated_at = new Date().toISOString();
    const record: ApprovalDecision = {
      decision_id: `dec-${Date.now() % 100000}`,
      version_id: data.version_id,
      reviewer_id: user.id,
      reviewer_name: user.name,
      decision,
      reason: data.reason.trim(),
      policy_reference: data.policy_reference,
      decided_at: camp.updated_at,
    };
    camp.decisions = [...(camp.decisions || []), record];

    pushLocalEvent({
      campaignId: id,
      actor: user,
      eventType: `CAMPAIGN_${decision}`,
      previousState: prevState,
      newState: nextState,
      summary: `${user.name} marked ${camp.title} as ${statusLabel(nextState)}.`,
      details: data.reason.trim(),
      notifTitle: `${camp.title} — ${statusLabel(nextState)}`,
      notifMessage: `${user.name}: ${data.reason.trim()}`,
      priority: decision === 'APPROVED' ? 'medium' : 'high',
    });
  },

  async scheduleCampaign(
    id: string,
    payload: { version_id: string; channel: string; starts_at: string; ends_at: string },
    user: WorkspaceUser,
  ): Promise<void> {
    try {
      await api.scheduleCampaign(id, payload, user);
      return;
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status && status < 500 && status !== 401) throw err;
      store.usingOfflineFallback = true;
    }

    const camp = store.campaigns.find((c) => c.campaign_id === id);
    if (!camp) throw new Error('Campaign not found');
    const caps = evaluateCampaignCapabilities(hydrateLock(camp, user), user);
    if (!caps.canSchedule) {
      throw new Error(
        caps.scheduleBlockedReason || 'Only approved campaigns can be scheduled onto the channel calendar.',
      );
    }
    if (camp.current_version_id !== payload.version_id) {
      throw new Error('Scheduling blocked: this version has been superseded by a newer draft.');
    }
    const startMs = Date.parse(payload.starts_at);
    const endMs = Date.parse(payload.ends_at);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      throw new Error('Invalid schedule window: end date must be strictly after start date.');
    }
    const conflict = store.calendar.find(
      (ev) =>
        isScheduleActive(ev) &&
        ev.channel.toLowerCase() === payload.channel.toLowerCase() &&
        ev.campaign_id !== id &&
        Date.parse(ev.starts_at) < endMs &&
        Date.parse(ev.ends_at) > startMs,
    );
    if (conflict) {
      throw new Error(
        `Flight collision on ${payload.channel}: overlaps "${conflict.title}". Choose another date window or channel.`,
      );
    }

    const prevState = camp.status;
    camp.status = 'Scheduled';
    camp.channel = payload.channel;
    if (camp.current_version) camp.current_version.channel = payload.channel;
    camp.updated_at = new Date().toISOString();
    store.calendar = store.calendar.map((ev) =>
      ev.campaign_id === id && isScheduleActive(ev) ? { ...ev, status: 'CANCELLED' } : ev,
    );
    store.calendar.unshift({
      schedule_id: `sch-${Date.now() % 10000}`,
      campaign_id: id,
      version_id: payload.version_id,
      version_no: camp.current_version?.version_no || 1,
      title: camp.title,
      channel: payload.channel,
      status: 'ACTIVE',
      starts_at: payload.starts_at,
      ends_at: payload.ends_at,
    });
    pushLocalEvent({
      campaignId: id,
      actor: user,
      eventType: 'CAMPAIGN_SCHEDULED',
      previousState: prevState,
      newState: 'Scheduled',
      summary: `Scheduled ${camp.title} on ${payload.channel} lane.`,
      notifTitle: `${camp.title} flight confirmed`,
      notifMessage: `Locked on ${payload.channel} (${payload.starts_at.slice(0, 10)} → ${payload.ends_at.slice(0, 10)}).`,
      priority: 'low',
    });
  },

  async unscheduleCampaign(id: string, user: WorkspaceUser): Promise<void> {
    try {
      await api.unscheduleCampaign(id, user);
      return;
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status && status < 500 && status !== 401) throw err;
      store.usingOfflineFallback = true;
    }

    const camp = store.campaigns.find((c) => c.campaign_id === id);
    if (!camp) throw new Error('Campaign not found');
    if (!isManagerOrAdminRole(user.role) && camp.owner_id !== user.id) {
      throw new Error('Only the campaign owner or an administrator can release this flight window.');
    }
    const prevState = camp.status;
    store.calendar = store.calendar.map((ev) =>
      ev.campaign_id === id && isScheduleActive(ev) ? { ...ev, status: 'CANCELLED' } : ev,
    );
    if (normalizeCampaignStage(camp.status) === 'Scheduled') {
      camp.status = 'Approved';
      camp.updated_at = new Date().toISOString();
    }
    pushLocalEvent({
      campaignId: id,
      actor: user,
      eventType: 'CAMPAIGN_UNSCHEDULED',
      previousState: prevState,
      newState: camp.status,
      summary: `Released calendar window for ${camp.title}.`,
      notifTitle: `${camp.title} unscheduled`,
      notifMessage: `${user.name} released the active calendar slot and returned the brief to Approved.`,
      priority: 'low',
    });
  },

  async completeCampaign(id: string, user: WorkspaceUser): Promise<void> {
    try {
      await api.completeCampaign(id, user);
      return;
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status && status < 500 && status !== 401) throw err;
      store.usingOfflineFallback = true;
    }

    const camp = store.campaigns.find((c) => c.campaign_id === id);
    if (!camp) throw new Error('Campaign not found');
    if (!isManagerOrAdminRole(user.role) && camp.owner_id !== user.id) {
      throw new Error('Only the campaign owner or manager can archive a completed flight.');
    }
    camp.status = 'Completed';
    camp.updated_at = new Date().toISOString();
    pushLocalEvent({
      campaignId: id,
      actor: user,
      eventType: 'CAMPAIGN_COMPLETED',
      previousState: 'Scheduled',
      newState: 'Completed',
      summary: `Marked ${camp.title} Completed and archived flight.`,
    });
  },

  async acquireLock(id: string, user: WorkspaceUser) {
    try {
      return await api.acquireLock(id, user);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 409) {
        const body = (err as { data?: { error?: Record<string, unknown> } })?.data?.error;
        return {
          granted: false,
          holder_name: (body?.holder as string) || 'Another editor',
          expires_at: body?.expires_at as string | undefined,
          message: (body?.message as string) || 'Campaign is currently locked by another editor.',
        };
      }
      const camp = store.campaigns.find((c) => c.campaign_id === id);
      if (camp) {
        const lockState = evaluateLockState(camp.active_lock, user.id);
        if (lockState.status === 'held_by_other') {
          return {
            granted: false,
            holder_id: lockState.holderId,
            holder_name: lockState.holderName,
            expires_at: lockState.expiresAt,
            message: `Campaign is currently locked by ${lockState.holderName}.`,
          };
        }
        camp.active_lock = {
          campaign_id: id,
          holder_id: user.id,
          holder_name: user.name,
          expires_at: new Date(Date.now() + 5 * 60000).toISOString(),
        };
        return { granted: true, ...camp.active_lock };
      }
      return null;
    }
  },

  async releaseLock(id: string, user: WorkspaceUser) {
    try {
      await api.releaseLock(id, user);
    } catch {
      const camp = store.campaigns.find((c) => c.campaign_id === id);
      if (camp && (!camp.active_lock || camp.active_lock.holder_id === user.id)) {
        camp.active_lock = null;
      }
    }
  },

  async getCollaborators(id: string, user: WorkspaceUser): Promise<CollaboratorOption[]> {
    try {
      const res = await (apiRequest as (e: string, o?: Record<string, unknown>) => Promise<any>)(
        `/api/campaigns/${id}/collaborators`,
        { user },
      );
      if (Array.isArray(res?.collaborators)) return res.collaborators;
    } catch {
      // fallback to workspace users
    }
    return store.users.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
      email: u.email,
    }));
  },

  async getDiscussions(id: string, user: WorkspaceUser): Promise<DiscussionMessage[]> {
    try {
      const res = await api.getDiscussions(id, user);
      if (Array.isArray(res?.messages)) return res.messages;
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status && status < 500 && status !== 401) throw err;
    }
    const orgCaps = evaluateOrgCapabilities(user);
    return (store.discussions[id] || []).filter((m) =>
      m.is_internal_only ? orgCaps.can_view_internal_notes : true,
    );
  },

  async postDiscussion(
    id: string,
    input:
      | string
      | {
          content: string;
          parent_message_id?: string;
          version_id?: string;
          version_no?: number;
          is_internal_only?: boolean;
        },
    user: WorkspaceUser,
  ): Promise<void> {
    const body =
      typeof input === 'string'
        ? { content: input }
        : input;
    try {
      if (store.isOfflineSimulated) throw new Error('Simulated offline');
      await api.postDiscussion(id, body, user);
      return;
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status && status < 500 && status !== 401) throw err;
      const orgCaps = evaluateOrgCapabilities(user);
      if (body.is_internal_only && !orgCaps.can_post_internal_notes) {
        throw new Error('Your role cannot post internal-only agency notes.');
      }
      if (!body.is_internal_only && !orgCaps.can_post_client_comments) {
        throw new Error('Read-only stakeholders cannot post comments.');
      }
      const list = store.discussions[id] || [];
      list.push({
        message_id: `msg-${Date.now() % 100000}`,
        campaign_id: id,
        version_id: body.version_id,
        version_no: body.version_no,
        parent_message_id: body.parent_message_id,
        is_internal_only: Boolean(body.is_internal_only),
        author_id: user.id,
        author_name: user.name,
        author_role: user.role,
        content: body.content,
        created_at: new Date().toISOString(),
      });
      store.discussions[id] = list;
      if (body.content.includes('@')) {
        const camp = store.campaigns.find((c) => c.campaign_id === id);
        pushLocalEvent({
          campaignId: id,
          actor: user,
          eventType: 'DISCUSSION_MENTION',
          summary: `${user.name} mentioned a teammate on ${camp?.title || id}.`,
          notifTitle: `Mention on ${camp?.title || 'campaign'}`,
          notifMessage: `${user.name}: ${body.content}`,
          priority: 'high',
        });
      }
    }
  },

  async getNotifications(
    user: WorkspaceUser,
  ): Promise<{ notifications: WorkspaceNotification[]; unreadCount: number }> {
    try {
      const res = await api.getNotifications(user);
      if (Array.isArray(res?.notifications)) {
        return {
          notifications: res.notifications,
          unreadCount:
            typeof res.unreadCount === 'number'
              ? res.unreadCount
              : res.notifications.filter((n: WorkspaceNotification) => !n.is_read).length,
        };
      }
    } catch {
      // fallback
    }
    return {
      notifications: [...store.notifications],
      unreadCount: store.notifications.filter((n) => !n.is_read).length,
    };
  },

  async markNotificationRead(id: string, user: WorkspaceUser): Promise<void> {
    store.notifications = store.notifications.map((n) =>
      n.notification_id === id ? { ...n, is_read: 1 } : n,
    );
    try {
      await api.markNotificationRead(id, user);
    } catch {
      // local state already updated
    }
  },

  async markAllNotificationsRead(user: WorkspaceUser): Promise<void> {
    store.notifications = store.notifications.map((n) => ({ ...n, is_read: 1 }));
    try {
      await api.markAllNotificationsRead(user);
    } catch {
      // local state already updated
    }
  },

  async getCalendar(user: WorkspaceUser): Promise<ScheduleEvent[]> {
    try {
      const res = await api.getCalendar(user);
      if (Array.isArray(res?.events)) {
        return res.events.filter((ev: ScheduleEvent) => isScheduleActive(ev));
      }
    } catch {
      // fallback
    }
    return store.calendar.filter((ev) => isScheduleActive(ev));
  },

  async getAnalytics(channel: string, user: WorkspaceUser): Promise<AnalyticsPayload> {
    try {
      if (!store.isOfflineSimulated) {
        const res = await api.getAnalytics(channel === 'All' ? '' : channel, user);
        if (res?.summary?.kpis) return res;
      }
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status && status < 500 && status !== 401) throw err;
    }

    const orgCaps = evaluateOrgCapabilities(user);
    if (!orgCaps.can_view_cross_client_analytics) {
      const role = normalizeRole(user?.role);
      throw new Error(
        role === 'client_guest'
          ? 'External client accounts cannot access cross-client analytics and margins.'
          : 'Your role does not include cross-client analytics and margins access.',
      );
    }

    const channelMap = new Map<string, { channel: string; count: number; budget: number; roiSum: number; convSum: number }>();
    const baselineChannels: Array<{ channel: string; count: number; budget: number; roi: number; conv: number }> = [
      { channel: 'Search', count: 0, budget: 0, roi: 5.5, conv: 4.8 },
      { channel: 'Social', count: 0, budget: 0, roi: 5.1, conv: 4.6 },
      { channel: 'Email', count: 0, budget: 0, roi: 5.1, conv: 5.2 },
      { channel: 'Display', count: 0, budget: 0, roi: 2.9, conv: 2.4 },
      { channel: 'Video', count: 0, budget: 14500, roi: 4.4, conv: 3.9 },
      { channel: 'Influencer', count: 0, budget: 11200, roi: 4.9, conv: 4.3 },
    ];
    for (const b of baselineChannels) {
      channelMap.set(b.channel, { channel: b.channel, count: b.count, budget: b.budget, roiSum: 0, convSum: 0 });
    }
    for (const c of store.campaigns) {
      const ch = c.current_version?.channel || c.channel || 'Social';
      const entry = channelMap.get(ch) || { channel: ch, count: 0, budget: 0, roiSum: 0, convSum: 0 };
      entry.count += 1;
      entry.budget += Number(c.current_version?.budget ?? c.budget ?? 0);
      entry.roiSum += Number(c.current_version?.kpi_projected?.roi ?? 4.5);
      entry.convSum += Number(c.current_version?.kpi_projected?.conversionRate ?? 4.2);
      channelMap.set(ch, entry);
    }

    const baseChannels: AnalyticsPayload['channelBreakdown'] = Array.from(channelMap.values())
      .map((entry) => {
        const fallback = baselineChannels.find((b) => b.channel === entry.channel);
        const budget = entry.budget || fallback?.budget || 12000;
        const count = entry.count || 1;
        const roi = entry.count ? Number((entry.roiSum / entry.count).toFixed(2)) : (fallback?.roi ?? 4.4);
        const conv = entry.count ? Number((entry.convSum / entry.count).toFixed(2)) : (fallback?.conv ?? 4.0);
        return { channel: entry.channel, count, budget, roi, conv };
      })
      .filter((row) => row.budget > 0);

    const filtered =
      channel && channel !== 'All'
        ? baseChannels.filter((c) => c.channel.toLowerCase() === channel.toLowerCase())
        : baseChannels;
    const totalBudget = filtered.reduce((sum, c) => sum + c.budget, 0);
    const scale = totalBudget / 95000 || 0.25;
    const avgRoi = filtered.length
      ? Number((filtered.reduce((s, c) => s + c.roi, 0) / filtered.length).toFixed(2))
      : 4.5;
    const avgConv = filtered.length
      ? Number((filtered.reduce((s, c) => s + c.conv, 0) / filtered.length).toFixed(2))
      : 4.2;

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const trends = months.map((m, idx) => {
      const wave = 1 + Math.sin(idx * 0.65) * 0.14 + idx * 0.03;
      const proj = Math.round(14500 * scale * wave);
      const act = Math.round(proj * (1.06 + Math.cos(idx * 0.8) * 0.06));
      return {
        date: m,
        projectedRevenue: proj,
        actualRevenue: act,
        projectedConversions: Math.round(420 * scale * wave),
        actualConversions: Math.round(455 * scale * (wave + 0.04)),
      };
    });

    return {
      summary: {
        kpis: {
          conversionRate: { projected: avgConv, actual: Number((avgConv * 1.11).toFixed(2)) },
          ctr: { projected: 4.8, actual: 5.4 },
          roi: { projected: avgRoi, actual: Number((avgRoi * 1.09).toFixed(2)) },
          cpa: { projected: 26.5, actual: store.spendGuardrail.activeCpa || 22.8 },
          aov: { projected: 148.0, actual: 162.5 },
        },
      },
      channelBreakdown: filtered,
      trends,
    };
  },

  async getAudit(user: WorkspaceUser, campaignId?: string | null): Promise<AuditEventItem[]> {
    try {
      if (!store.isOfflineSimulated) {
        const res = await api.getAudit(campaignId || null, user);
        if (Array.isArray(res?.audit)) return res.audit;
      }
    } catch {
      // fallback
    }
    return campaignId
      ? store.audit.filter((a) => a.campaign_id === campaignId)
      : [...store.audit];
  },

  async getOutbox(
    user: WorkspaceUser,
  ): Promise<{ events: OutboxEventItem[]; isEmailServiceFailing: boolean }> {
    try {
      const res = await api.getOutbox(user);
      if (Array.isArray(res?.events)) {
        return {
          events: res.events,
          isEmailServiceFailing: Boolean(res.isEmailServiceFailing),
        };
      }
    } catch {
      // fallback
    }
    return {
      events: [...store.outbox],
      isEmailServiceFailing: store.isEmailFailing,
    };
  },

  async toggleEmailFailure(failing: boolean, user: WorkspaceUser): Promise<boolean> {
    try {
      const res = await api.toggleEmailFailure(failing, user);
      store.isEmailFailing = Boolean(res.isEmailServiceFailing);
      return store.isEmailFailing;
    } catch {
      store.isEmailFailing = failing;
      return store.isEmailFailing;
    }
  },

  async processOutbox(user: WorkspaceUser): Promise<number> {
    try {
      const res = await api.processOutbox(user);
      return res.processed?.length || 0;
    } catch {
      let processed = 0;
      store.outbox = store.outbox.map((ev) => {
        if (ev.status === 'PENDING' || ev.status === 'FAILED') {
          processed += 1;
          return {
            ...ev,
            status: store.isEmailFailing ? 'FAILED' : 'PROCESSED',
            attempts: ev.attempts + 1,
            error_log: store.isEmailFailing
              ? 'EmailProviderGatewayTimeout: MockSMTP unreachable'
              : null,
          };
        }
        return ev;
      });
      return processed;
    }
  },

  async getDiagnostics(
    user: WorkspaceUser,
    params: Record<string, string> = {},
  ): Promise<DiagnosticLogItem[]> {
    try {
      if (!store.isOfflineSimulated) {
        const res = await api.getDiagnostics(user, params);
        if (Array.isArray(res?.logs)) {
          return res.logs.map((d: DiagnosticLogItem) => ({
            ...d,
            message: d.message || d.details || '',
            occurred_at: d.occurred_at || d.recorded_at || new Date().toISOString(),
          }));
        }
      }
    } catch {
      // fallback
    }
    const list = [...store.diagnostics];
    if (params.event_type && params.event_type !== 'ALL') {
      return list.filter((item) => item.event_type === params.event_type);
    }
    return list;
  },

  async runTests(user: WorkspaceUser): Promise<TestReport> {
    try {
      if (!store.isOfflineSimulated) {
        const res = await api.runTests(user);
        if (Array.isArray(res?.results)) return res;
      }
    } catch {
      // fallback to live in-browser state-machine verification
    }
    const results = runClientStateMachineSelfTests();
    const qa1 = results.filter((r) => r.category === 'QA-01');
    const qa2 = results.filter((r) => r.category === 'QA-02');
    const qa3 = results.filter((r) => r.category === 'QA-03');
    const passedCount = results.filter((r) => r.passed).length;
    return {
      allPassed: passedCount === results.length,
      passedCount,
      total: results.length,
      isSimulated: true,
      qaSummary: {
        qa01Consistency: `${qa1.filter((r) => r.passed).length}/${qa1.length} client invariants`,
        qa02Reliability: `${qa2.filter((r) => r.passed).length}/${qa2.length} client invariants`,
        qa03Security: `${qa3.filter((r) => r.passed).length}/${qa3.length} client invariants`,
      },
      results,
    };
  },

  async draftWithAI(
    input: { prompt: string; title?: string; channel?: string; budget?: number },
    user: WorkspaceUser,
  ) {
    if (store.isGeminiFailing) {
      store.diagnostics.unshift({
        log_id: `diag-${Date.now() % 100000}`,
        event_type: 'AI_REQUEST_FAILED',
        outcome: 'FAILURE',
        correlation_id: `ai-err-${Date.now().toString(16).slice(-4)}`,
        message: 'Gemini draft blocked: simulated AI service outage is active.',
        occurred_at: new Date().toISOString(),
      });
      throw new Error('Gemini AI Assistant is currently in simulated outage mode. Disable outage simulation in Governance or Settings to resume.');
    }
    try {
      if (!store.isOfflineSimulated) {
        const res = await api.draftAI(input, user);
        if (res?.objective) return res;
      }
    } catch {
      await new Promise((r) => setTimeout(r, 950));
    }

    const topic = input.prompt.trim() || input.title?.trim() || 'Q4 Revenue Acceleration';
    const ch = input.channel || 'Search';
    const bud = Number(input.budget) || 24000;
    return {
      title: input.title?.trim() || `${topic.slice(0, 34)} Launch`,
      channel: ch,
      budget: bud,
      objective: `Drive qualified mid-market pipeline for "${topic}" with capped CPA bidding and structured creative testing across ${ch}.`,
      target_audience: `Growth & operations decision-makers evaluating ${ch.toLowerCase()} workflows with recent category intent signals.`,
      kpi_projected: { conversionRate: 4.5, ctr: 5.2, roi: 4.9, cpa: 23.0, aov: 155.0 },
      ai_summary: `Synthesized compliant brief targeting ${(bud * 4.9).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })} projected return.`,
    };
  },

  async summarizeWithAI(
    data: { title: string; channel: string; budget: number; objective: string; target_audience: string },
    user: WorkspaceUser,
  ): Promise<string> {
    if (store.isGeminiFailing) {
      throw new Error('Gemini summarizer unavailable while AI outage simulation is enabled.');
    }
    try {
      if (!store.isOfflineSimulated) {
        const res = await api.summarizeAI(data, user);
        if (res?.summary) return String(res.summary);
      }
    } catch {
      await new Promise((r) => setTimeout(r, 550));
    }
    return `Executive brief for ${data.title} (${data.channel}): commits ${formatMoney(data.budget)} toward "${data.target_audience.slice(0, 72)}" with policy-gated review and collision-safe flighting.`;
  },

  getSimulationFlags() {
    return {
      isEmailFailing: store.isEmailFailing,
      isGeminiFailing: store.isGeminiFailing,
      isOfflineSimulated: store.isOfflineSimulated,
      pendingSyncCount: store.syncQueue.filter((q) => q.status === 'PENDING').length,
    };
  },

  async toggleGeminiFailure(failing: boolean, user: WorkspaceUser): Promise<boolean> {
    store.isGeminiFailing = failing;
    try {
      const res = await api.toggleGeminiFailure(failing, user);
      if (typeof res?.isGeminiFailing === 'boolean') store.isGeminiFailing = res.isGeminiFailing;
    } catch {
      // keep local state
    }
    store.diagnostics.unshift({
      log_id: `diag-${Date.now() % 100000}`,
      event_type: failing ? 'AI_REQUEST_FAILED' : 'AI_SERVICE_RESTORED',
      outcome: failing ? 'WARNING' : 'SUCCESS',
      correlation_id: `ai-sim-${Date.now().toString(16).slice(-4)}`,
      message: failing
        ? `${user.name} activated Gemini AI outage simulation.`
        : `${user.name} restored Gemini AI brief generation.`,
      occurred_at: new Date().toISOString(),
    });
    return store.isGeminiFailing;
  },

  async createTestOutboxEvent(user: WorkspaceUser): Promise<void> {
    try {
      if (!store.isOfflineSimulated) {
        await (apiRequest as (e: string, o?: Record<string, unknown>) => Promise<any>)(
          '/api/outbox/test-event',
          { method: 'POST', user },
        );
        return;
      }
    } catch {
      // fallback
    }
    store.outbox.unshift({
      event_id: `obx-test-${Date.now() % 100000}`,
      event_type: 'TEST_DISPATCH_ALERT',
      status: store.isEmailFailing ? 'FAILED' : 'PENDING',
      attempts: store.isEmailFailing ? 1 : 0,
      max_attempts: 3,
      error_log: store.isEmailFailing ? 'EmailProviderGatewayTimeout: Simulated SMTP outage' : null,
      next_retry_at: store.isEmailFailing ? new Date(Date.now() + 30000).toISOString() : undefined,
      created_at: new Date().toISOString(),
      payload: { actor: user.name, channel: 'email', priority: 'high' },
    });
  },

  async resetOutbox(user: WorkspaceUser): Promise<void> {
    try {
      if (!store.isOfflineSimulated) {
        await (apiRequest as (e: string, o?: Record<string, unknown>) => Promise<any>)(
          '/api/outbox/reset',
          { method: 'POST', user },
        );
        return;
      }
    } catch {
      // fallback
    }
    store.outbox = [];
  },

  async seedWorkspace(user: WorkspaceUser): Promise<void> {
    try {
      if (!store.isOfflineSimulated) {
        await api.seedData(user);
        return;
      }
    } catch {
      // fallback
    }
    const fresh = buildInitialStore();
    store.campaigns = fresh.campaigns;
    store.calendar = fresh.calendar;
    store.notifications = fresh.notifications;
    store.audit = fresh.audit;
    store.outbox = fresh.outbox;
    store.diagnostics = fresh.diagnostics;
    store.discussions = fresh.discussions;
  },

  async seedCalendarFlights(user: WorkspaceUser): Promise<number> {
    try {
      if (!store.isOfflineSimulated) {
        const res = await (apiRequest as (e: string, o?: Record<string, unknown>) => Promise<any>)(
          '/api/seed/calendar',
          { method: 'POST', user },
        );
        if (typeof res?.seeded === 'number') return res.seeded;
        return 1;
      }
    } catch {
      // fallback adds a realistic pair incl. a deliberate conflict candidate so planners can test Shift to clear
    }
    const nowDay = new Date();
    const dayIso = (offset: number) => new Date(nowDay.getTime() + offset * 86400000).toISOString();
    const extra: ScheduleEvent = {
      schedule_id: `sch-demo-${Date.now() % 10000}`,
      campaign_id: 'camp-02',
      version_id: 'ver-02-2',
      version_no: 2,
      title: 'Winter Partner Enablement (Demo Slot)',
      channel: 'Social',
      status: 'ACTIVE',
      starts_at: dayIso(3),
      ends_at: dayIso(9),
    };
    store.calendar.unshift(extra);
    pushLocalEvent({
      campaignId: 'camp-02',
      actor: user,
      eventType: 'CALENDAR_SEEDED',
      summary: `${user.name} seeded a sample flight slot on Social lane for collision rehearsal.`,
    });
    return 1;
  },

  getSpendGuardrail(): SpendGuardrailState {
    return { ...store.spendGuardrail, overrideHistory: [...store.spendGuardrail.overrideHistory] };
  },

  updateSpendGuardrail(
    patch: { isPaused?: boolean; cpaCeiling?: number; reason: string },
    user: WorkspaceUser,
  ): SpendGuardrailState {
    const prevPaused = store.spendGuardrail.isPaused;
    const nextPaused = patch.isPaused ?? prevPaused;
    const nextCeiling = patch.cpaCeiling ?? store.spendGuardrail.cpaCeiling;
    const action: 'PAUSED' | 'RESUMED' | 'CEILING_UPDATED' =
      nextPaused !== prevPaused ? (nextPaused ? 'PAUSED' : 'RESUMED') : 'CEILING_UPDATED';

    store.spendGuardrail = {
      ...store.spendGuardrail,
      isPaused: nextPaused,
      cpaCeiling: nextCeiling,
      overrideHistory: [
        {
          id: `sg-${Date.now() % 100000}`,
          action,
          actorName: user.name,
          reason: patch.reason.trim(),
          occurredAt: new Date().toISOString(),
        },
        ...store.spendGuardrail.overrideHistory,
      ],
    };

    store.preferences = { ...store.preferences, spendCeilingUsd: nextCeiling };
    persistSyncAndPrefs();

    pushLocalEvent({
      actor: user,
      eventType:
        action === 'PAUSED'
          ? 'DELIVERY_PAUSED'
          : action === 'RESUMED'
            ? 'DELIVERY_RESUMED'
            : 'CPA_CEILING_UPDATED',
      summary: `${user.name} ${action === 'PAUSED' ? 'paused ad spend delivery' : action === 'RESUMED' ? 'resumed ad spend delivery' : `set CPA ceiling to $${nextCeiling}`}.`,
      details: patch.reason.trim(),
      notifTitle:
        action === 'PAUSED'
          ? 'Spend guardrail paused delivery'
          : action === 'RESUMED'
            ? 'Spend delivery resumed'
            : 'CPA ceiling updated',
      notifMessage: `${user.name}: ${patch.reason.trim()}`,
      priority: action === 'PAUSED' ? 'high' : 'medium',
    });

    return this.getSpendGuardrail();
  },

  getSyncQueue(): OfflineSyncItem[] {
    return [...store.syncQueue];
  },

  setOfflineMode(enabled: boolean, user: WorkspaceUser): boolean {
    store.isOfflineSimulated = enabled;
    store.diagnostics.unshift({
      log_id: `diag-${Date.now() % 100000}`,
      event_type: enabled ? 'OFFLINE_MODE_ENABLED' : 'OFFLINE_MODE_DISABLED',
      outcome: enabled ? 'WARNING' : 'SUCCESS',
      correlation_id: `sync-${Date.now().toString(16).slice(-4)}`,
      message: enabled
        ? `${user.name} enabled offline queue simulation.`
        : `${user.name} restored online transport.`,
      occurred_at: new Date().toISOString(),
    });
    return store.isOfflineSimulated;
  },

  enqueueSyncAction(
    item: Omit<OfflineSyncItem, 'queue_id' | 'status' | 'attempts' | 'created_at'>,
  ): OfflineSyncItem {
    const entry: OfflineSyncItem = {
      ...item,
      queue_id: `sync-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      status: 'PENDING',
      attempts: 0,
      created_at: new Date().toISOString(),
    };
    store.syncQueue = [entry, ...store.syncQueue];
    persistSyncAndPrefs();
    return entry;
  },

  async drainSyncQueue(user: WorkspaceUser): Promise<{ synced: number; conflicts: number }> {
    let synced = 0;
    let conflicts = 0;
    const next: OfflineSyncItem[] = [];
    for (const item of store.syncQueue) {
      if (item.status === 'SYNCED') {
        next.push(item);
        continue;
      }
      try {
        if (!store.isOfflineSimulated) {
          await (apiRequest as (e: string, o?: Record<string, unknown>) => Promise<any>)(
            '/api/sync/queue',
            {
              method: 'POST',
              body: { action: item.action_type, idempotency_key: item.idempotency_key, payload: item.payload },
              user,
              idempotencyKey: item.idempotency_key,
            },
          );
        }
        if (item.action_type === 'UPDATE_CAMPAIGN' && item.campaign_id) {
          await this.updateCampaign(
            item.campaign_id,
            item.payload as {
              title: string;
              channel: string;
              budget: number;
              objective: string;
              target_audience: string;
              kpi_projected: CampaignVersion['kpi_projected'];
              ai_summary?: string;
            },
            user,
            item.expected_version,
          );
        } else if (item.action_type === 'CREATE_CAMPAIGN') {
          await this.createCampaign(
            item.payload as {
              title: string;
              channel: string;
              budget: number;
              objective: string;
              target_audience: string;
              kpi_projected: CampaignVersion['kpi_projected'];
              ai_summary?: string;
            },
            user,
          );
        }
        synced += 1;
        next.push({
          ...item,
          status: 'SYNCED',
          attempts: item.attempts + 1,
          synced_at: new Date().toISOString(),
          server_response: { replayed: true, idempotency_key: item.idempotency_key, status: 'APPLIED' },
        });
      } catch (err: unknown) {
        conflicts += 1;
        next.push({
          ...item,
          status: 'CONFLICT',
          attempts: item.attempts + 1,
          error_message: (err as Error).message,
        });
      }
    }
    store.syncQueue = next;
    persistSyncAndPrefs();
    return { synced, conflicts };
  },

  clearSyncedQueue(): void {
    store.syncQueue = store.syncQueue.filter((item) => item.status !== 'SYNCED');
    persistSyncAndPrefs();
  },

  removeSyncItem(queueId: string): void {
    store.syncQueue = store.syncQueue.filter((item) => item.queue_id !== queueId);
    persistSyncAndPrefs();
  },

  getPreferences(): WorkspacePreferences {
    return { ...store.preferences };
  },

  updatePreferences(patch: Partial<WorkspacePreferences>): WorkspacePreferences {
    store.preferences = { ...store.preferences, ...patch };
    if (patch.spendCeilingUsd !== undefined) {
      store.spendGuardrail = { ...store.spendGuardrail, cpaCeiling: patch.spendCeilingUsd };
    }
    persistSyncAndPrefs();
    return { ...store.preferences };
  },
};

