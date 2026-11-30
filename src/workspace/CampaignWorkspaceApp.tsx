import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RiAddFill,
  RiBarChartBoxLine,
  RiCalendarLine,
  RiComputerLine,
  RiDashboardLine,
  RiHome4Line,
  RiKanbanView2,
  RiLogoutBoxRLine,
  RiMenuLine,
  RiNotification3Line,
  RiSettings4Line,
  RiShieldCheckLine,
  RiSmartphoneLine,
  RiWifiOffLine,
} from '@remixicon/react';
import { NotificationBell } from '@/components/application/app-shell/notification-bell';
import {
  DashboardSidebar,
  type DashboardNavItem,
} from '@/components/application/dashboard/dashboard-sidebar';
import type { DashboardUserOption } from '@/components/application/dashboard/dashboard-user-menu';
import { Badge } from '@/components/base/badges/badge';
import { Breadcrumb, BreadcrumbItem } from '@/components/base/breadcrumb/breadcrumb';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import {
  Notification,
  NotificationViewport,
  type NotificationStatus,
} from '@/components/base/notification/notification';
import { DirectionProvider } from '@/components/foundations/direction/direction';
import { cx } from '@/utils/cx';
import { AnalyticsView } from './AnalyticsView';
import { AuthOnboardingView } from './AuthOnboardingView';
import { CalendarView, type CalendarFocusRequest } from './CalendarView';
import { CampaignDetailDrawer } from './CampaignDetailDrawer';
import { GovernanceView } from './GovernanceView';
import { NotificationsView, toBoardUINotification } from './NotificationsView';
import { OverviewView } from './OverviewView';
import { PipelineView } from './PipelineView';
import { ProposalStudioModal } from './ProposalStudioModal';
import {
  canCreateCampaign,
  evaluateOrgCapabilities,
  normalizeRole,
  roleDisplayLabel,
} from './stateMachine';
import type {
  AuthSessionBundle,
  Campaign,
  OrgMembershipSummary,
  ScheduleEvent,
  WorkspaceNotification,
  WorkspaceOrganization,
  WorkspacePreferences,
  WorkspaceUser,
} from './types';
import { WorkspaceSettingsModal } from './WorkspaceSettingsModal';
import { workspaceApi } from './workspaceApi';

type SectionKey =
  | 'overview'
  | 'pipeline'
  | 'calendar'
  | 'analytics'
  | 'notifications'
  | 'governance';

interface ToastBanner {
  id: string;
  title: string;
  description: string;
  status: NotificationStatus;
}

const SECTION_META: Record<
  SectionKey,
  { title: string; subtitle: string; icon: typeof RiKanbanView2 }
> = {
  overview: {
    title: 'Overview',
    subtitle: 'Executive command hub across review priorities, budget pacing, and channel flights.',
    icon: RiHome4Line,
  },
  pipeline: {
    title: 'Pipeline',
    subtitle: 'Track versioned briefs across authoring, compliance review, and live flights.',
    icon: RiKanbanView2,
  },
  calendar: {
    title: 'Calendar',
    subtitle: 'Coordinate conflict-free channel windows bound to approved campaign versions.',
    icon: RiCalendarLine,
  },
  analytics: {
    title: 'Analytics',
    subtitle: 'Monitor projected vs actual ROI, conversion, and live CPA spend guardrails.',
    icon: RiBarChartBoxLine,
  },
  notifications: {
    title: 'Notifications',
    subtitle: 'Real-time review decisions, revision requests, and scheduled flight alerts.',
    icon: RiNotification3Line,
  },
  governance: {
    title: 'Governance & QA',
    subtitle: 'Inspect audit transitions, offline sync replay, outbox retries, diagnostics, and tests.',
    icon: RiShieldCheckLine,
  },
};

export function CampaignWorkspaceApp({ onOpenOverview }: { onOpenOverview: () => void }) {
  const [navOpen, setNavOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<SectionKey>(() => {
    if (typeof window === 'undefined') return 'overview';
    const sec = new URLSearchParams(window.location.search).get('section');
    if (
      sec === 'overview' ||
      sec === 'pipeline' ||
      sec === 'calendar' ||
      sec === 'analytics' ||
      sec === 'notifications' ||
      sec === 'governance'
    ) {
      return sec;
    }
    return 'overview';
  });
  const [governanceTab, setGovernanceTab] = useState<
    'audit' | 'outbox' | 'sync' | 'diagnostics' | 'tests'
  >('audit');

  const [authState, setAuthState] = useState<'checking' | 'unauthenticated' | 'authenticated'>('checking');
  const [organization, setOrganization] = useState<WorkspaceOrganization | null>(null);
  const [memberships, setMemberships] = useState<OrgMembershipSummary[]>([]);
  const [urlAuthParams] = useState(() => {
    if (typeof window === 'undefined') {
      return { invite: '', verify: '', reset: '' };
    }
    const q = new URLSearchParams(window.location.search);
    return {
      invite: q.get('invite') || '',
      verify: q.get('verify') || '',
      reset: q.get('reset') || '',
    };
  });

  const [users, setUsers] = useState<WorkspaceUser[]>([]);
  const [currentUser, setCurrentUser] = useState<WorkspaceUser>({
    id: 'usr-marketer-1',
    name: 'Alice Cooper (Contributor)',
    email: 'alice.marketer@bitloggers.com',
    role: 'contributor',
    org_id: 'org-demo-bitloggers',
  });
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [scheduleEvents, setScheduleEvents] = useState<ScheduleEvent[]>([]);
  const [notifications, setNotifications] = useState<WorkspaceNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [simFlags, setSimFlags] = useState(() => workspaceApi.getSimulationFlags());
  const [prefs, setPrefs] = useState<WorkspacePreferences>(() => workspaceApi.getPreferences());

  const [inspectId, setInspectId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('campaign');
  });
  const [inspectTab, setInspectTab] = useState(() => {
    if (typeof window === 'undefined') return 'overview';
    return new URLSearchParams(window.location.search).get('tab') || 'overview';
  });
  const [studioOpen, setStudioOpen] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState<Campaign | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobilePreviewFrame, setMobilePreviewFrame] = useState(false);
  const [calendarFocus, setCalendarFocus] = useState<CalendarFocusRequest | null>(null);
  const [toasts, setToasts] = useState<ToastBanner[]>([]);

  const handleOpenInCalendar = useCallback((req: CalendarFocusRequest) => {
    setCalendarFocus(req);
    setActiveSection('calendar');
  }, []);

  const pushToast = useCallback(
    (title: string, description: string, status: NotificationStatus = 'information') => {
      const id = `toast-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
      setToasts((prev) => [{ id, title, description, status }, ...prev].slice(0, 3));
    },
    [],
  );

  const applySessionBundle = useCallback((session: AuthSessionBundle) => {
    setCurrentUser({
      ...session.user,
      capabilities: session.capabilities || session.user.capabilities,
    });
    setOrganization(session.organization || null);
    setMemberships(session.memberships || []);
    setAuthState('authenticated');
  }, []);

  const loadWorkspace = useCallback(
    async (user: WorkspaceUser = currentUser) => {
      const [userList, campList, calList, notifRes] = await Promise.all([
        workspaceApi.getUsers(),
        workspaceApi.getCampaigns(user),
        workspaceApi.getCalendar(user),
        workspaceApi.getNotifications(user),
      ]);
      setUsers(userList);
      setCampaigns(campList);
      setScheduleEvents(calList);
      setNotifications(notifRes.notifications);
      setUnreadCount(notifRes.unreadCount);
      setSimFlags(workspaceApi.getSimulationFlags());
    },
    [currentUser],
  );

  // Restore stored JWT session on boot & handle single-flight expiry notifications
  useEffect(() => {
    let active = true;
    const unsubscribe = workspaceApi.subscribeAuthExpired(() => {
      if (!active) return;
      setAuthState('unauthenticated');
      pushToast('Session expired', 'Please sign in again to continue.', 'information');
    });

    (async () => {
      if (urlAuthParams.reset || urlAuthParams.verify) {
        if (active) setAuthState('unauthenticated');
        return;
      }
      const restored = await workspaceApi.restoreAuthSession();
      if (!active) return;
      if (restored?.user) {
        applySessionBundle(restored);
      } else {
        setAuthState('unauthenticated');
      }
    })();

    return () => {
      active = false;
      unsubscribe();
    };
  }, [applySessionBundle, pushToast, urlAuthParams.reset, urlAuthParams.verify]);

  useEffect(() => {
    if (authState === 'authenticated') {
      loadWorkspace(currentUser);
    }
  }, [authState, currentUser.id, currentUser.org_id, currentUser.role]);

  // Global Escape handler for stacked overlays (parity with Flutter v3 V3Shell)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (settingsOpen) setSettingsOpen(false);
      else if (studioOpen) {
        setStudioOpen(false);
        setEditingCampaign(null);
      } else if (inspectId) setInspectId(null);
      else if (navOpen) setNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectId, navOpen, settingsOpen, studioOpen]);

  // Apply Editorial Preset accent overrides cleanly without breaking dark mode
  const accentStyle = useMemo(() => {
    if (prefs.themePreset === 'neoplastic') {
      return {
        '--color-accent-500': '#d97706',
        '--color-accent-600': '#b45309',
      } as React.CSSProperties;
    }
    if (prefs.themePreset === 'chiaroscuro') {
      return {
        '--color-accent-500': '#334155',
        '--color-accent-600': '#1e293b',
      } as React.CSSProperties;
    }
    if (prefs.themePreset === 'gesso') {
      return {
        '--color-accent-500': '#2563eb',
        '--color-accent-600': '#1d4ed8',
      } as React.CSSProperties;
    }
    return undefined;
  }, [prefs.themePreset]);

  const handleSelectUser = async (userId: string) => {
    try {
      const session = await workspaceApi.demoLogin(userId);
      applySessionBundle(session);
      pushToast(
        `Operating as ${session.user.name}`,
        `Active permissions switched to ${roleDisplayLabel(session.user.role)}.`,
        'information',
      );
      return;
    } catch {
      const match = users.find((u) => u.id === userId);
      if (!match) return;
      setCurrentUser(match);
      pushToast(
        `Operating as ${match.name}`,
        `Active permissions switched to ${roleDisplayLabel(match.role)}.`,
        'information',
      );
    }
  };

  const handleSignedOut = useCallback(() => {
    setAuthState('unauthenticated');
    setOrganization(null);
    setMemberships([]);
    setCampaigns([]);
    setScheduleEvents([]);
    setNotifications([]);
    setUnreadCount(0);
    setInspectId(null);
    setSettingsOpen(false);
  }, []);

  const handleMarkRead = async (notificationId: string) => {
    await workspaceApi.markNotificationRead(notificationId, currentUser);
    await loadWorkspace(currentUser);
  };

  const handleMarkAllRead = async () => {
    await workspaceApi.markAllNotificationsRead(currentUser);
    await loadWorkspace(currentUser);
    pushToast('Notifications cleared', 'All workspace dispatches marked as read.', 'success');
  };

  const handleSubmitCampaign = async (campaignId: string) => {
    try {
      await workspaceApi.submitCampaign(campaignId, currentUser);
      await loadWorkspace(currentUser);
      pushToast('Submitted for review', 'Brief locked to current version for reviewer signoff.', 'success');
    } catch (err: unknown) {
      pushToast('Submission failed', (err as Error).message, 'error');
    }
  };

  const handleDuplicateCampaign = async (source: Campaign) => {
    const ver = source.current_version;
    try {
      const created = await workspaceApi.createCampaign(
        {
          title: `${source.title} (Copy)`,
          channel: ver?.channel || source.channel || 'Social',
          budget: Number(ver?.budget ?? source.budget ?? 18000),
          objective: ver?.objective || source.objective || 'Incremental channel expansion',
          target_audience:
            ver?.target_audience || source.target_audience || 'Lookalike high-intent audience',
          kpi_projected: ver?.kpi_projected || {
            conversionRate: 4.2,
            ctr: 4.8,
            roi: 4.6,
            cpa: 22,
            aov: 135,
          },
          ai_summary: ver?.ai_summary,
        },
        currentUser,
      );
      await loadWorkspace(currentUser);
      pushToast('Draft duplicated', `Created "${created.title}" in Drafts.`, 'success');
    } catch (err: unknown) {
      pushToast('Duplicate blocked', (err as Error).message, 'error');
    }
  };

  const handleBatchSubmitCampaigns = async (campaignIds: string[]) => {
    let submitted = 0;
    let firstError: string | null = null;
    for (const cid of campaignIds) {
      try {
        await workspaceApi.submitCampaign(cid, currentUser);
        submitted++;
      } catch (err: unknown) {
        if (!firstError) firstError = (err as Error).message;
      }
    }
    await loadWorkspace(currentUser);
    if (submitted > 0) {
      pushToast(
        `Submitted ${submitted} brief${submitted === 1 ? '' : 's'}`,
        firstError ? `Some selections were skipped: ${firstError}` : 'Selected proposals moved to Awaiting review.',
        firstError ? 'information' : 'success',
      );
    } else if (firstError) {
      pushToast('Batch submission blocked', firstError, 'error');
    }
  };

  const orgCaps = useMemo(
    () =>
      currentUser.capabilities ||
      evaluateOrgCapabilities(currentUser, Number(organization?.spend_ceiling_usd || 50000)),
    [currentUser, organization?.spend_ceiling_usd],
  );

  const userOptions: DashboardUserOption[] = useMemo(
    () =>
      users.map((u, idx) => ({
        id: u.id,
        initials: u.name.slice(0, 1).toUpperCase(),
        color: idx === 0 ? 'neutral' : idx === 1 ? 'lime' : 'blue',
        name: u.name,
        roleLabel: roleDisplayLabel(u.role),
      })),
    [users],
  );

  const navItems: DashboardNavItem[] = useMemo(
    () => {
      const items: DashboardNavItem[] = [
        {
          key: 'overview',
          label: 'Overview',
          icon: RiHome4Line,
        },
        {
          key: 'pipeline',
          label: 'Pipeline',
          icon: RiKanbanView2,
          badge: campaigns.length,
        },
        {
          key: 'calendar',
          label: 'Calendar',
          icon: RiCalendarLine,
        },
      ];
      if (orgCaps.can_view_cross_client_analytics) {
        items.push({
          key: 'analytics',
          label: 'Analytics',
          icon: RiBarChartBoxLine,
        });
      }
      items.push(
        {
          key: 'notifications',
          label: 'Notifications',
          icon: RiNotification3Line,
          badge: unreadCount > 0 ? unreadCount : undefined,
        },
        {
          key: 'governance',
          label: 'Governance & QA',
          icon: RiShieldCheckLine,
          badge: simFlags.pendingSyncCount > 0 ? simFlags.pendingSyncCount : undefined,
        },
      );
      return items;
    },
    [campaigns.length, orgCaps.can_view_cross_client_analytics, simFlags.pendingSyncCount, unreadCount],
  );

  const mappedNotifs = useMemo(
    () => notifications.map(toBoardUINotification),
    [notifications],
  );

  const meta = SECTION_META[activeSection];

  if (authState === 'checking') {
    return (
      <DirectionProvider locale="en-US">
        <div
          style={accentStyle}
          className="flex min-h-dvh w-full items-center justify-center bg-background-full p-6 text-text-secondary"
        >
          <div className="flex items-center gap-3 rounded-2xl border border-border-button-default bg-background-primary-default px-5 py-3.5 shadow-card">
            <span className="size-2.5 animate-pulse rounded-full bg-accent-600" aria-hidden />
            <span className="text-body-2-medium text-text-primary">Restoring workspace session…</span>
          </div>
        </div>
      </DirectionProvider>
    );
  }

  if (authState === 'unauthenticated') {
    return (
      <DirectionProvider locale="en-US">
        <div style={accentStyle} className="min-h-dvh w-full bg-background-full">
          <AuthOnboardingView
            initialInviteToken={urlAuthParams.invite}
            initialVerifyToken={urlAuthParams.verify}
            initialResetToken={urlAuthParams.reset}
            onAuthenticated={applySessionBundle}
            onBackToOverview={onOpenOverview}
            onNotify={pushToast}
          />
          <NotificationViewport position="bottom-end">
            {toasts.map((t) => (
              <Notification
                key={t.id}
                title={t.title}
                description={t.description}
                status={t.status}
                autoDismissDuration={4500}
                onDismiss={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              />
            ))}
          </NotificationViewport>
        </div>
      </DirectionProvider>
    );
  }

  return (
    <DirectionProvider locale="en-US">
      <div
        style={accentStyle}
        className="relative flex h-dvh w-full gap-4 overflow-hidden bg-background-full p-3 text-text-primary"
      >
        {/* Desktop Floating BoardUI Sidebar */}
        <DashboardSidebar
          items={navItems}
          selected={activeSection}
          onSelect={(key) => setActiveSection(key as SectionKey)}
          userName={currentUser.name}
          userInitials={currentUser.name.slice(0, 1).toUpperCase()}
          users={userOptions}
          selectedUserId={currentUser.id}
          onSelectUser={handleSelectUser}
          teamName={organization?.name || 'Bit Loggers Studio'}
          teamSubtitle={roleDisplayLabel(currentUser.role)}
          onOpenOverview={onOpenOverview}
          onSupportClick={() => {
            setGovernanceTab('tests');
            setActiveSection('governance');
          }}
          onSettingsClick={() => setSettingsOpen(true)}
          className="hidden lg:flex"
        />

        {/* Mobile Drawer Sidebar */}
        {navOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setNavOpen(false)}
              className="absolute inset-0 cursor-pointer bg-black/40"
            />
            <div className="relative flex h-full p-3">
              <DashboardSidebar
                mobile
                items={navItems}
                selected={activeSection}
                onSelect={(key) => setActiveSection(key as SectionKey)}
                onClose={() => setNavOpen(false)}
                userName={currentUser.name}
                userInitials={currentUser.name.slice(0, 1).toUpperCase()}
                users={userOptions}
                selectedUserId={currentUser.id}
                onSelectUser={handleSelectUser}
                teamName={organization?.name || 'Bit Loggers Studio'}
                teamSubtitle={roleDisplayLabel(currentUser.role)}
                onOpenOverview={onOpenOverview}
                onSupportClick={() => {
                  setGovernanceTab('tests');
                  setActiveSection('governance');
                }}
                onSettingsClick={() => setSettingsOpen(true)}
                className="flex"
              />
            </div>
          </div>
        )}

        {/* Main BoardUI 1300px Canvas (or 430px Mobile Preview Frame) */}
        <main className="relative flex min-h-0 min-w-0 flex-1 justify-center overflow-x-hidden overflow-y-auto bg-background-full px-1 sm:px-2 sm:pt-3">
          <div
            className={cx(
              'flex w-full flex-col gap-5 pb-10 transition-[max-width]',
              mobilePreviewFrame
                ? 'mx-auto max-w-[430px] rounded-3xl border border-border-button-default bg-background-full p-4 shadow-waitlist'
                : 'max-w-[1300px]',
            )}
          >
            {/* Header Breadcrumb & Toolbar */}
            <header className="flex w-full flex-col gap-2">
              <Breadcrumb>
                <BreadcrumbItem icon={RiDashboardLine} onClick={onOpenOverview}>
                  CampaignGrid v3
                </BreadcrumbItem>
                <BreadcrumbItem>{currentUser.name}</BreadcrumbItem>
                <BreadcrumbItem icon={meta.icon} current>
                  {meta.title}
                </BreadcrumbItem>
              </Breadcrumb>

              <div className="flex w-full flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <IconButton
                    icon={RiMenuLine}
                    size="medium"
                    aria-label="Open navigation"
                    onClick={() => setNavOpen(true)}
                    className="lg:hidden"
                  />
                  <div className="flex min-w-0 flex-col">
                    <div className="flex items-center gap-2">
                      <h1 className="text-title-1-semibold text-text-primary">
                        {meta.title}
                      </h1>
                      <Badge color="primary">v3</Badge>
                    </div>
                    <p className="text-body-regular text-text-secondary">
                      {meta.subtitle}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {(simFlags.isOfflineSimulated || simFlags.pendingSyncCount > 0) && (
                    <Button
                      variant="secondary"
                      size="small"
                      leadingIcon={RiWifiOffLine}
                      onClick={() => {
                        setGovernanceTab('sync');
                        setActiveSection('governance');
                      }}
                    >
                      {simFlags.isOfflineSimulated
                        ? `Offline · ${simFlags.pendingSyncCount} queued`
                        : `Sync ${simFlags.pendingSyncCount} queued`}
                    </Button>
                  )}

                  <Button
                    variant="ghost"
                    size="small"
                    leadingIcon={mobilePreviewFrame ? RiComputerLine : RiSmartphoneLine}
                    onClick={() => setMobilePreviewFrame((v) => !v)}
                    aria-label="Toggle mobile viewport preview"
                  >
                    <span className="hidden xl:inline">
                      {mobilePreviewFrame ? 'Desktop view' : 'Mobile frame'}
                    </span>
                  </Button>

                  <Button
                    variant="ghost"
                    size="small"
                    leadingIcon={RiSettings4Line}
                    onClick={() => setSettingsOpen(true)}
                    aria-label="Open workspace settings"
                  >
                    <span className="hidden sm:inline">Settings</span>
                  </Button>

                  <Button variant="ghost" size="small" onClick={onOpenOverview}>
                    Showcase
                  </Button>

                  <Button
                    variant="ghost"
                    size="small"
                    leadingIcon={RiLogoutBoxRLine}
                    onClick={async () => {
                      await workspaceApi.logout();
                      handleSignedOut();
                      pushToast('Signed out', 'Your workspace session ended safely.', 'information');
                    }}
                    aria-label="Sign out"
                  >
                    <span className="hidden xl:inline">Sign out</span>
                  </Button>

                  <NotificationBell
                    notifications={mappedNotifs}
                    onMarkAllRead={handleMarkAllRead}
                    onAction={(nid, aid) => {
                      const found = notifications.find((n) => n.notification_id === nid);
                      if (found && !found.is_read) handleMarkRead(nid);
                      if (aid === 'inspect' && found?.campaign_id) {
                        setInspectTab('overview');
                        setInspectId(found.campaign_id);
                      }
                    }}
                  />

                  {canCreateCampaign(currentUser) && (
                    <Button
                      variant="primary"
                      size="medium"
                      leadingIcon={RiAddFill}
                      onClick={() => {
                        setEditingCampaign(null);
                        setStudioOpen(true);
                      }}
                    >
                      {normalizeRole(currentUser.role) === 'client_guest' ? 'Request brief' : 'New brief'}
                    </Button>
                  )}
                </div>
              </div>
            </header>

            {/* Active Workspace View */}
            {activeSection === 'overview' && (
              <OverviewView
                campaigns={campaigns}
                scheduleEvents={scheduleEvents}
                currentUser={currentUser}
                onNavigateSection={(sec) => setActiveSection(sec)}
                onOpenCalendar={handleOpenInCalendar}
                onInspectCampaign={(cid, tab = 'overview') => {
                  setInspectTab(tab);
                  setInspectId(cid);
                }}
                onNewBrief={() => {
                  setEditingCampaign(null);
                  setStudioOpen(true);
                }}
              />
            )}

            {activeSection === 'pipeline' && (
              <PipelineView
                campaigns={campaigns}
                currentUser={currentUser}
                onInspectCampaign={(cid, tab = 'overview') => {
                  setInspectTab(tab);
                  setInspectId(cid);
                }}
                onEditCampaign={(camp) => {
                  setEditingCampaign(camp);
                  setStudioOpen(true);
                }}
                onSubmitCampaign={handleSubmitCampaign}
                onOpenSchedule={(cid) => {
                  const target = campaigns.find((c) => c.campaign_id === cid);
                  const existingFlight = scheduleEvents.find((ev) => ev.campaign_id === cid);
                  handleOpenInCalendar({
                    campaignId: cid,
                    targetDate: existingFlight?.starts_at,
                    openScheduleModal: target?.status !== 'Scheduled',
                  });
                }}
                onDuplicateCampaign={handleDuplicateCampaign}
                onBatchSubmitCampaigns={handleBatchSubmitCampaigns}
                onNotify={pushToast}
              />
            )}

            {activeSection === 'calendar' && (
              <CalendarView
                currentUser={currentUser}
                campaigns={campaigns}
                focusRequest={calendarFocus}
                onConsumeFocus={() => setCalendarFocus(null)}
                onInspectCampaign={(cid, tab = 'overview') => {
                  setInspectTab(tab);
                  setInspectId(cid);
                }}
                onRefreshWorkspace={() => loadWorkspace(currentUser)}
                onNotify={pushToast}
              />
            )}

            {activeSection === 'analytics' && (
              <AnalyticsView
                currentUser={currentUser}
                campaigns={campaigns}
                onInspectCampaign={(cid) => {
                  setInspectTab('overview');
                  setInspectId(cid);
                }}
                onAuditRecorded={() => loadWorkspace(currentUser)}
                onNotify={pushToast}
              />
            )}

            {activeSection === 'notifications' && (
              <NotificationsView
                notifications={notifications}
                unreadCount={unreadCount}
                onMarkRead={handleMarkRead}
                onMarkAllRead={handleMarkAllRead}
                onInspectCampaign={(cid) => {
                  setInspectTab('overview');
                  setInspectId(cid);
                }}
                onRefresh={() => loadWorkspace(currentUser)}
              />
            )}

            {activeSection === 'governance' && (
              <GovernanceView
                currentUser={currentUser}
                initialTab={governanceTab}
                onInspectCampaign={(cid) => {
                  setInspectTab('overview');
                  setInspectId(cid);
                }}
                onWorkspaceChanged={() => loadWorkspace(currentUser)}
                onNotify={pushToast}
              />
            )}
          </div>
        </main>

        {/* Detail Drawer + Proposal Authoring Studio + Settings */}
        <CampaignDetailDrawer
          campaignId={inspectId}
          initialTab={inspectTab}
          currentUser={currentUser}
          onClose={() => setInspectId(null)}
          onEditCampaign={(camp) => {
            setEditingCampaign(camp);
            setStudioOpen(true);
          }}
          onOpenCalendar={handleOpenInCalendar}
          onMutated={() => loadWorkspace(currentUser)}
          onNotify={pushToast}
        />

        <ProposalStudioModal
          isOpen={studioOpen}
          campaign={editingCampaign}
          currentUser={currentUser}
          onClose={() => {
            setStudioOpen(false);
            setEditingCampaign(null);
          }}
          onSaved={() => loadWorkspace(currentUser)}
          onNotify={pushToast}
        />

        <WorkspaceSettingsModal
          isOpen={settingsOpen}
          currentUser={currentUser}
          users={users}
          organization={organization}
          memberships={memberships}
          onSelectUser={handleSelectUser}
          onSessionUpdated={applySessionBundle}
          onSignedOut={handleSignedOut}
          onClose={() => {
            setSettingsOpen(false);
            setSimFlags(workspaceApi.getSimulationFlags());
          }}
          onWorkspaceReset={() => loadWorkspace(currentUser)}
          onPreferencesChange={setPrefs}
          onNotify={pushToast}
        />

        {/* Real-Time Viewport Toast Notifications */}
        <NotificationViewport position="bottom-end">
          {toasts.map((t) => (
            <Notification
              key={t.id}
              title={t.title}
              description={t.description}
              status={t.status}
              autoDismissDuration={4500}
              onDismiss={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
            />
          ))}
        </NotificationViewport>
      </div>
    </DirectionProvider>
  );
}
