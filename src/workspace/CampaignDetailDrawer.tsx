import { useEffect, useMemo, useRef, useState } from 'react';
import { getLocalTimeZone } from '@internationalized/date';
import {
  RiArrowRightUpLine,
  RiCalendarCheckLine,
  RiCalendarLine,
  RiChat3Line,
  RiCheckDoubleLine,
  RiDeleteBinLine,
  RiEditLine,
  RiErrorWarningFill,
  RiEyeLine,
  RiGitBranchLine,
  RiHistoryLine,
  RiLockLine,
  RiLockUnlockLine,
  RiReplyLine,
  RiSendPlaneLine,
  RiShieldCheckLine,
  RiSparkling2Fill,
  RiSparkling2Line,
} from '@remixicon/react';
import { Avatar } from '@/components/base/avatar/avatar';
import { Badge } from '@/components/base/badges/badge';
import { Chip } from '@/components/base/badges/chip';
import { StatusDot } from '@/components/base/badges/status-dot';
import { Button } from '@/components/base/buttons/button';
import { CloseButton } from '@/components/base/buttons/close-button';
import { DateRangePicker, type DateRangeValue } from '@/components/base/date-picker/date-range-picker';
import { Input } from '@/components/base/input/input';
import { Notification } from '@/components/base/notification/notification';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Select, SelectItem } from '@/components/base/select/select';
import { Switch } from '@/components/base/switch/switch';
import { Tab, TabList, TabPanel, Tabs } from '@/components/base/tabs/tabs';
import { Textarea } from '@/components/base/textarea/textarea';
import { cx } from '@/utils/cx';
import { AdMockupPreview } from './AdMockupPreview';
import type { CalendarFocusRequest } from './CalendarView';
import {
  addDays,
  dayOnly,
  diffDays,
  findNextOpenWindow,
  formatFlightRange,
  fromCalendarDate,
  toCalendarDate,
} from './calendar/calendarTypes';
import { CampaignAuditTimeline, VersionsDiffPanel } from './DrawerDiffAndAuditTabs';
import { evaluateCampaignCapabilities, evaluateOrgCapabilities, isScheduleActive } from './stateMachine';
import type {
  AuditEventItem,
  Campaign,
  CollaboratorOption,
  DiscussionMessage,
  ScheduleEvent,
  WorkspaceUser,
} from './types';
import {
  STATUS_CHIP_COLOR,
  channelChipColor,
  formatMoney,
  formatRelativeTime,
  statusLabel,
  workspaceApi,
} from './workspaceApi';

const CHANNELS = ['Social', 'Search', 'Email', 'Display', 'Video', 'Influencer'];
const PINNED_POLICIES = ['POL-CPA-CAP', 'POL-BRAND-SAFE', 'POL-AUDIENCE-PII', 'POL-BUDGET-TIER2'];

export function CampaignDetailDrawer({
  campaignId,
  initialTab = 'overview',
  currentUser,
  onClose,
  onEditCampaign,
  onOpenCalendar,
  onMutated,
  onNotify,
}: {
  campaignId: string | null;
  initialTab?: string;
  currentUser: WorkspaceUser;
  onClose: () => void;
  onEditCampaign: (campaign: Campaign) => void;
  onOpenCalendar?: (req: CalendarFocusRequest) => void;
  onMutated: () => Promise<void>;
  onNotify: (title: string, description: string, status?: 'success' | 'error' | 'information') => void;
}) {
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [discussions, setDiscussions] = useState<DiscussionMessage[]>([]);
  const [auditItems, setAuditItems] = useState<AuditEventItem[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<ScheduleEvent[]>([]);
  const [collaborators, setCollaborators] = useState<CollaboratorOption[]>([]);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [loading, setLoading] = useState(false);

  // Live Lease Timer Tick
  const [nowMs, setNowMs] = useState(() => Date.now());

  // AI Summary Override
  const [summarizing, setSummarizing] = useState(false);

  // Decision state
  const [decisionType, setDecisionType] = useState<'APPROVED' | 'CHANGES_REQUESTED' | 'REJECTED'>(
    'APPROVED',
  );
  const [reason, setReason] = useState('');
  const [policyRef, setPolicyRef] = useState('');
  const [submittingDecision, setSubmittingDecision] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);
  const holdTimerRef = useRef<number | null>(null);

  // Schedule state (BoardUI DateRangePicker + smart slot finder)
  const [schedChannel, setSchedChannel] = useState('Social');
  const [schedRange, setSchedRange] = useState<DateRangeValue | null>(() => {
    const s = dayOnly(addDays(new Date(), 1));
    return { start: toCalendarDate(s), end: toCalendarDate(addDays(s, 7)) };
  });
  const [submittingSchedule, setSubmittingSchedule] = useState(false);

  // Discussion state
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const [discussionVersionFilter, setDiscussionVersionFilter] = useState<string>('ALL');
  const [anchorToVersion, setAnchorToVersion] = useState(true);
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [replyTarget, setReplyTarget] = useState<DiscussionMessage | null>(null);
  const [togglingLock, setTogglingLock] = useState(false);

  const load = async (id: string) => {
    setLoading(true);
    try {
      const [camp, msgs, aud, cal, collabs] = await Promise.all([
        workspaceApi.getCampaign(id, currentUser),
        workspaceApi.getDiscussions(id, currentUser),
        workspaceApi.getAudit(currentUser, id),
        workspaceApi.getCalendar(currentUser),
        workspaceApi.getCollaborators(id, currentUser),
      ]);
      setCampaign(camp);
      setDiscussions(msgs);
      setAuditItems(aud);
      setCalendarEvents(cal);
      setCollaborators(collabs);
      const resolvedChannel = camp.current_version?.channel || camp.channel || 'Social';
      const existingFlight = cal.find(
        (ev) => ev.campaign_id === id && isScheduleActive(ev),
      );
      if (existingFlight) {
        setSchedChannel(existingFlight.channel || resolvedChannel);
        const s = dayOnly(new Date(existingFlight.starts_at));
        const e = dayOnly(new Date(existingFlight.ends_at));
        setSchedRange({
          start: toCalendarDate(s),
          end: toCalendarDate(e.getTime() >= s.getTime() ? e : addDays(s, 6)),
        });
      } else {
        setSchedChannel(resolvedChannel);
        const open = findNextOpenWindow(cal, resolvedChannel, 7, id);
        setSchedRange({
          start: toCalendarDate(open.startDay),
          end: toCalendarDate(open.endDay),
        });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, campaignId]);

  useEffect(() => {
    if (campaignId) load(campaignId);
  }, [campaignId, currentUser.id]);

  useEffect(() => {
    if (!campaignId || !campaign?.active_lock?.expires_at) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [campaignId, campaign?.active_lock?.expires_at]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) window.clearInterval(holdTimerRef.current);
    };
  }, []);

  const versions = useMemo(
    () => [...(campaign?.versions || [])].sort((a, b) => a.version_no - b.version_no),
    [campaign?.versions],
  );
  const curVer = campaign?.current_version || versions[versions.length - 1];
  const prevVer = versions.length > 1 ? versions[versions.length - 2] : null;
  const caps = campaign ? evaluateCampaignCapabilities(campaign, currentUser) : null;
  const canEdit = Boolean(caps?.canEdit);
  const isLockedByMe = caps?.lockInfo.status === 'held_by_me';
  const isLocked =
    caps?.lockInfo.status === 'held_by_me' || caps?.lockInfo.status === 'held_by_other';

  const lockCountdown = useMemo(() => {
    if (!isLocked || !campaign?.active_lock?.expires_at) return null;
    const sec = Math.max(0, Math.floor((Date.parse(campaign.active_lock.expires_at) - nowMs) / 1000));
    return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  }, [isLocked, campaign?.active_lock?.expires_at, nowMs]);

  const activeBooking = useMemo(
    () =>
      campaign
        ? calendarEvents.find(
            (ev) => ev.campaign_id === campaign.campaign_id && isScheduleActive(ev),
          ) || null
        : null,
    [calendarEvents, campaign],
  );

  // 4-Gate Pre-Flight Collision Verification
  const scheduleCollision = useMemo(() => {
    if (!campaign || !schedRange) return null;
    const s = fromCalendarDate(schedRange.start);
    const e = fromCalendarDate(schedRange.end);
    const startMs = s.getTime();
    const endMs = e.getTime();
    if (endMs < startMs) return null;
    return (
      calendarEvents.find(
        (ev) =>
          isScheduleActive(ev) &&
          ev.campaign_id !== campaign.campaign_id &&
          ev.channel.toLowerCase() === schedChannel.toLowerCase() &&
          dayOnly(new Date(ev.starts_at)).getTime() <= endMs &&
          dayOnly(new Date(ev.ends_at)).getTime() >= startMs,
      ) || null
    );
  }, [calendarEvents, campaign, schedRange, schedChannel]);

  const orgCaps = evaluateOrgCapabilities(currentUser);
  const filteredDiscussions = useMemo(() => {
    const visible = discussions.filter((m) =>
      m.is_internal_only ? orgCaps.can_view_internal_notes : true,
    );
    if (discussionVersionFilter === 'ALL') return visible;
    const vNo = Number(discussionVersionFilter);
    return visible.filter((m) => m.version_no === vNo || m.version_id === curVer?.version_id);
  }, [curVer?.version_id, discussionVersionFilter, discussions, orgCaps.can_view_internal_notes]);

  if (!campaignId) return null;

  const displayChannel = curVer?.channel || campaign?.channel || 'Social';
  const displayBudget = Number(curVer?.budget ?? campaign?.budget ?? 0);
  const ceilingRatio = Math.min(100, Math.round((displayBudget / 80000) * 100));

  const handleToggleLock = async () => {
    if (!campaign || togglingLock) return;
    setTogglingLock(true);
    try {
      if (isLockedByMe) {
        await workspaceApi.releaseLock(campaign.campaign_id, currentUser);
        onNotify('Edit lease released', 'Other authors can now revise this brief.', 'information');
      } else {
        const res = await workspaceApi.acquireLock(campaign.campaign_id, currentUser);
        if (res && res.granted === false) {
          onNotify(
            'Edit lease unavailable',
            res.holder_name ? `Held by ${res.holder_name}.` : 'Held by another editor.',
            'error',
          );
          return;
        }
        onNotify(
          '5-minute edit lease acquired',
          'Your draft edits are protected from concurrent overwrites.',
          'success',
        );
      }
      await load(campaign.campaign_id);
      await onMutated();
    } catch (err: unknown) {
      onNotify('Lease action failed', (err as Error).message, 'error');
    } finally {
      setTogglingLock(false);
    }
  };

  const handleRefreshAiSummary = async () => {
    if (!campaign) return;
    setSummarizing(true);
    try {
      const next = await workspaceApi.summarizeWithAI(
        {
          title: campaign.title,
          channel: displayChannel,
          budget: displayBudget,
          objective: curVer?.objective || campaign.objective || '',
          target_audience: curVer?.target_audience || campaign.target_audience || '',
        },
        currentUser,
      );
      if (curVer) curVer.ai_summary = next;
      setCampaign({ ...campaign });
      onNotify('AI summary refreshed', 'Executive summary regenerated cleanly.', 'success');
    } catch (err: unknown) {
      onNotify('AI summary unavailable', (err as Error).message, 'error');
    } finally {
      setSummarizing(false);
    }
  };

  const handleSubmitForReview = async () => {
    if (!campaign) return;
    try {
      await workspaceApi.submitCampaign(campaign.campaign_id, currentUser);
      onNotify('Submitted for review', `${campaign.title} moved to reviewer queue.`, 'success');
      await load(campaign.campaign_id);
      await onMutated();
    } catch (err: unknown) {
      onNotify('Submission failed', (err as Error).message, 'error');
    }
  };

  const commitDecision = async (overrideType?: 'APPROVED' | 'CHANGES_REQUESTED' | 'REJECTED') => {
    if (!campaign || !curVer) return;
    const type = overrideType || decisionType;
    const finalReason =
      reason.trim() ||
      (overrideType === 'APPROVED' ? 'Verified CPA, ROI targets, and brand compliance.' : '');
    if (!finalReason) {
      onNotify(
        'Rationale required',
        'Provide compliance or optimization feedback before saving a decision.',
        'error',
      );
      return;
    }
    setSubmittingDecision(true);
    try {
      await workspaceApi.makeDecision(
        campaign.campaign_id,
        type,
        {
          version_id: curVer.version_id,
          reason: finalReason,
          policy_reference: policyRef.trim() || undefined,
        },
        currentUser,
      );
      setReason('');
      setPolicyRef('');
      onNotify(
        'Review decision recorded',
        `Recorded ${type.replaceAll('_', ' ')} on v${curVer.version_no}.`,
        'success',
      );
      await load(campaign.campaign_id);
      await onMutated();
      setActiveTab('overview');
    } catch (err: unknown) {
      onNotify('Decision blocked', (err as Error).message, 'error');
    } finally {
      setSubmittingDecision(false);
    }
  };

  const startHoldApprove = () => {
    if (!caps?.canReview || submittingDecision) return;
    if (holdTimerRef.current) window.clearInterval(holdTimerRef.current);
    const started = Date.now();
    holdTimerRef.current = window.setInterval(() => {
      const pct = Math.min(100, Math.round(((Date.now() - started) / 900) * 100));
      setHoldProgress(pct);
      if (pct >= 100) {
        if (holdTimerRef.current) window.clearInterval(holdTimerRef.current);
        holdTimerRef.current = null;
        setHoldProgress(0);
        commitDecision('APPROVED');
      }
    }, 30);
  };

  const cancelHoldApprove = () => {
    if (holdTimerRef.current) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHoldProgress(0);
  };

  const handleSchedule = async () => {
    if (!campaign || !curVer || !schedRange) return;
    setSubmittingSchedule(true);
    try {
      const startIso = new Date(
        schedRange.start.toDate(getLocalTimeZone()).setHours(9, 0, 0, 0),
      ).toISOString();
      const endIso = new Date(
        schedRange.end.toDate(getLocalTimeZone()).setHours(18, 0, 0, 0),
      ).toISOString();
      await workspaceApi.scheduleCampaign(
        campaign.campaign_id,
        {
          version_id: curVer.version_id,
          channel: schedChannel,
          starts_at: startIso,
          ends_at: endIso,
        },
        currentUser,
      );
      onNotify(
        activeBooking ? 'Flight window updated' : 'Flight scheduled cleanly',
        `${campaign.title} locked on ${schedChannel}.`,
        'success',
      );
      await load(campaign.campaign_id);
      await onMutated();
      setActiveTab('overview');
    } catch (err: unknown) {
      onNotify('Schedule blocked', (err as Error).message, 'error');
    } finally {
      setSubmittingSchedule(false);
    }
  };

  const handleUnschedule = async () => {
    if (!campaign) return;
    setSubmittingSchedule(true);
    try {
      await workspaceApi.unscheduleCampaign(campaign.campaign_id, currentUser);
      onNotify(
        'Flight window released',
        `${campaign.title} returned to Approved queue.`,
        'information',
      );
      await load(campaign.campaign_id);
      await onMutated();
    } catch (err: unknown) {
      onNotify('Release blocked', (err as Error).message, 'error');
    } finally {
      setSubmittingSchedule(false);
    }
  };

  const handleSendComment = async () => {
    if (!campaign || !commentText.trim()) return;
    setSendingComment(true);
    try {
      await workspaceApi.postDiscussion(
        campaign.campaign_id,
        {
          content: commentText.trim(),
          parent_message_id: replyTarget?.message_id,
          version_id: anchorToVersion ? curVer?.version_id : undefined,
          version_no: anchorToVersion ? curVer?.version_no : undefined,
          is_internal_only: isInternalNote,
        },
        currentUser,
      );
      setCommentText('');
      setReplyTarget(null);
      await load(campaign.campaign_id);
      await onMutated();
    } finally {
      setSendingComment(false);
    }
  };

  const rationalePlaceholder =
    decisionType === 'APPROVED'
      ? 'Confirm policy alignment, CPA thresholds, and creative readiness…'
      : decisionType === 'CHANGES_REQUESTED'
        ? 'Specify required budget, audience exclusions, or creative revisions…'
        : 'State compliance breach or disqualification reason for rejection…';

  const topLevelMsgs = filteredDiscussions.filter((m) => !m.parent_message_id);
  const repliesByParent = new Map<string, DiscussionMessage[]>();
  for (const m of filteredDiscussions) {
    if (m.parent_message_id) {
      const list = repliesByParent.get(m.parent_message_id) || [];
      list.push(m);
      repliesByParent.set(m.parent_message_id, list);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={campaign?.title || 'Campaign detail'}
        className="flex h-full w-full max-w-4xl flex-col overflow-hidden border-s border-border-button-default bg-background-primary-default shadow-waitlist"
      >
        {/* Top Drawer Bar */}
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-separator-border px-6 py-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              {campaign && (
                <>
                  <Chip variant="bold" color={STATUS_CHIP_COLOR[campaign.status] || 'neutral'}>
                    {statusLabel(campaign.status)}
                  </Chip>
                  <Chip variant="caption" color={channelChipColor(displayChannel)}>
                    {displayChannel}
                  </Chip>
                  <Badge color="neutral">v{curVer?.version_no ?? 1}</Badge>
                  {isLocked && (
                    <Chip
                      variant="caption"
                      color={caps?.lockInfo.status === 'held_by_other' ? 'orange' : 'cyan'}
                    >
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <RiLockLine className="size-3" aria-hidden />
                        {caps?.lockInfo.status === 'held_by_other'
                          ? `Locked by ${caps.lockInfo.holderName}`
                          : 'My edit lease'}
                        {lockCountdown ? ` · ${lockCountdown}` : ''}
                      </span>
                    </Chip>
                  )}
                </>
              )}
            </div>
            <h2 className="truncate text-title-1-semibold text-text-primary">
              {loading && !campaign ? 'Loading brief…' : campaign?.title}
            </h2>
            {campaign && (
              <p className="text-body-2-regular text-text-secondary">
                Owned by {campaign.owner_name || 'Alice Cooper'} · Updated{' '}
                {formatRelativeTime(campaign.updated_at)}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {campaign && canEdit && (
              <>
                <Button
                  size="small"
                  variant="secondary"
                  leadingIcon={isLockedByMe ? RiLockUnlockLine : RiLockLine}
                  disabled={togglingLock}
                  onClick={handleToggleLock}
                >
                  {togglingLock
                    ? 'Updating…'
                    : isLockedByMe
                      ? 'Release lock'
                      : 'Lease edit'}
                </Button>
                <Button
                  size="small"
                  variant="secondary"
                  leadingIcon={RiEditLine}
                  onClick={() => {
                    onClose();
                    onEditCampaign(campaign);
                  }}
                >
                  Revise
                </Button>
              </>
            )}
            <CloseButton aria-label="Close detail" onClick={onClose} />
          </div>
        </header>

        {/* Scrollable Content */}
        {campaign && (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5">
            <Tabs selectedKey={activeTab} onSelectionChange={(key) => setActiveTab(String(key))}>
              <TabList aria-label="Campaign detail tabs" className="overflow-x-auto">
                <Tab id="overview" icon={RiShieldCheckLine}>
                  Overview
                </Tab>
                <Tab id="creative" icon={RiEyeLine}>
                  Creative
                </Tab>
                <Tab id="versions" icon={RiHistoryLine} count={versions.length}>
                  Versions & diff
                </Tab>
                <Tab id="review" icon={RiCheckDoubleLine} count={campaign.decisions?.length || 0}>
                  Review gate
                </Tab>
                <Tab id="schedule" icon={RiCalendarLine}>
                  Flight window
                </Tab>
                <Tab id="discussions" icon={RiChat3Line} count={filteredDiscussions.length}>
                  Discussion
                </Tab>
                <Tab id="audit" icon={RiGitBranchLine} count={auditItems.length}>
                  Audit trail
                </Tab>
              </TabList>

              {/* TAB 1: OVERVIEW */}
              <TabPanel id="overview" className="flex flex-col gap-5 pt-2">
                {prevVer && curVer && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-button-default bg-background-secondary-default px-4 py-3">
                    <div className="flex items-center gap-2">
                      <RiGitBranchLine className="size-4 text-accent-600" aria-hidden />
                      <span className="text-body-medium text-text-primary">
                        Budget change from v{prevVer.version_no} → v{curVer.version_no}:
                      </span>
                    </div>
                    <Chip
                      variant="bold"
                      color={curVer.budget >= prevVer.budget ? 'yellow' : 'lime'}
                    >
                      {formatMoney(prevVer.budget)} → {formatMoney(curVer.budget)}
                    </Chip>
                  </div>
                )}

                {/* 6 KPI Grid (incl. AOV!) */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <div className="rounded-2xl border border-border-button-default bg-background-secondary-default p-3">
                    <span className="block text-caption-1-medium text-text-tertiary">Budget</span>
                    <span className="text-title-3-medium text-text-primary tabular-nums">
                      {formatMoney(displayBudget)}
                    </span>
                  </div>
                  <div className="rounded-2xl border border-border-button-default bg-background-secondary-default p-3">
                    <span className="block text-caption-1-medium text-text-tertiary">Est. CVR</span>
                    <span className="text-title-3-medium text-text-primary tabular-nums">
                      {curVer?.kpi_projected?.conversionRate.toFixed(1) ?? '4.2'}%
                    </span>
                  </div>
                  <div className="rounded-2xl border border-border-button-default bg-background-secondary-default p-3">
                    <span className="block text-caption-1-medium text-text-tertiary">Est. CTR</span>
                    <span className="text-title-3-medium text-text-primary tabular-nums">
                      {curVer?.kpi_projected?.ctr.toFixed(1) ?? '4.8'}%
                    </span>
                  </div>
                  <div className="rounded-2xl border border-border-button-default bg-background-secondary-default p-3">
                    <span className="block text-caption-1-medium text-text-tertiary">Est. ROI</span>
                    <span className="text-title-3-medium text-text-primary tabular-nums">
                      {curVer?.kpi_projected?.roi.toFixed(1) ?? '4.6'}x
                    </span>
                  </div>
                  <div className="rounded-2xl border border-border-button-default bg-background-secondary-default p-3">
                    <span className="block text-caption-1-medium text-text-tertiary">CPA cap</span>
                    <span className="text-title-3-medium text-text-primary tabular-nums">
                      ${curVer?.kpi_projected?.cpa.toFixed(0) ?? '22'}
                    </span>
                  </div>
                  <div className="rounded-2xl border border-border-button-default bg-background-secondary-default p-3">
                    <span className="block text-caption-1-medium text-text-tertiary">Avg order value</span>
                    <span className="text-title-3-medium text-text-primary tabular-nums">
                      ${curVer?.kpi_projected?.aov.toFixed(0) ?? '135'}
                    </span>
                  </div>
                </div>

                {/* Budget Pacing & Audience Reach Composition Bar */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-2 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5">
                    <div className="flex items-center justify-between text-caption-1-medium">
                      <span className="text-text-tertiary">Allocation ceiling pacing</span>
                      <span className="text-text-primary tabular-nums">{ceilingRatio}% of tier</span>
                    </div>
                    <div className="relative h-2 w-full overflow-hidden rounded-full bg-background-tertiary-default">
                      <div
                        className={cx(
                          'h-full rounded-full',
                          ceilingRatio > 75 ? 'bg-status-orange-text' : 'bg-accent-600',
                        )}
                        style={{ width: `${Math.max(10, ceilingRatio)}%` }}
                      />
                      <span className="absolute top-0 bottom-0 left-[75%] w-0.5 bg-text-primary/50" />
                    </div>
                    <span className="text-[11px] text-text-tertiary tabular-nums">
                      Est. daily burn: {formatMoney(displayBudget / 14)}/day
                    </span>
                  </div>

                  <div className="flex flex-col gap-2 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5">
                    <div className="flex items-center justify-between text-caption-1-medium">
                      <span className="text-text-tertiary">Audience cohort composition</span>
                      <span className="text-text-primary">45 / 30 / 15 / 10</span>
                    </div>
                    <div className="flex h-2 w-full overflow-hidden rounded-full">
                      <div className="h-full bg-[var(--color-chart-6)]" style={{ width: '45%' }} title="Core intent 45%" />
                      <div className="h-full bg-[var(--color-chart-2)]" style={{ width: '30%' }} title="Lookalike 30%" />
                      <div className="h-full bg-[var(--color-chart-5)]" style={{ width: '15%' }} title="Retargeting 15%" />
                      <div className="h-full bg-background-tertiary-default" style={{ width: '10%' }} title="Suppression buffer 10%" />
                    </div>
                    <span className="text-[11px] text-text-tertiary">
                      Core · Lookalike · Retargeting · Suppressed exclusion
                    </span>
                  </div>
                </div>

                {/* Spec Sheet + AI Summary Refresh */}
                <div className="flex flex-col gap-4 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <div>
                    <h4 className="text-caption-1-semibold text-text-tertiary">Campaign objective</h4>
                    <p className="mt-1 text-body-regular text-text-primary">
                      {curVer?.objective || campaign.objective}
                    </p>
                  </div>
                  <div className="border-t border-separator-border pt-3">
                    <h4 className="text-caption-1-semibold text-text-tertiary">Target audience</h4>
                    <p className="mt-1 text-body-regular text-text-primary">
                      {curVer?.target_audience || campaign.target_audience}
                    </p>
                  </div>
                  <div className="border-t border-separator-border pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-caption-1-semibold text-text-tertiary">Governance note</h4>
                      <Button
                        size="xs"
                        variant="ghost"
                        leadingIcon={RiSparkling2Line}
                        disabled={summarizing}
                        onClick={handleRefreshAiSummary}
                      >
                        {summarizing ? 'Refreshing…' : 'Summarize with AI'}
                      </Button>
                    </div>
                    <p className="mt-1 text-body-regular text-text-secondary">
                      {curVer?.ai_summary || 'No AI governance summary generated yet.'}
                    </p>
                  </div>
                </div>

                {/* Recent Review Decisions History on Overview */}
                {campaign.decisions && campaign.decisions.length > 0 && (
                  <div className="flex flex-col gap-2.5 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                    <span className="text-caption-1-semibold text-text-tertiary">
                      Review decisions history
                    </span>
                    <div className="flex flex-col gap-2">
                      {[...campaign.decisions].reverse().map((d) => (
                        <div
                          key={d.decision_id}
                          className="flex flex-col gap-1 rounded-xl border border-separator-border bg-background-primary-default p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Chip
                                variant="caption"
                                color={
                                  d.decision === 'APPROVED'
                                    ? 'lime'
                                    : d.decision === 'CHANGES_REQUESTED'
                                      ? 'orange'
                                      : 'rose'
                                }
                              >
                                {d.decision.replaceAll('_', ' ')}
                              </Chip>
                              <span className="text-body-2-medium text-text-primary">
                                {d.reviewer_name || 'Reviewer'}
                              </span>
                              {d.policy_reference && (
                                <Badge color="neutral">{d.policy_reference}</Badge>
                              )}
                            </div>
                            <span className="text-caption-1-regular text-text-tertiary">
                              {formatRelativeTime(d.decided_at)}
                            </span>
                          </div>
                          <p className="text-body-2-regular text-text-secondary">{d.reason}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {caps?.canSubmit && (
                  <div className="flex justify-end">
                    <Button
                      variant="primary"
                      leadingIcon={RiSendPlaneLine}
                      onClick={handleSubmitForReview}
                    >
                      Submit v{curVer?.version_no ?? 1} for review
                    </Button>
                  </div>
                )}
              </TabPanel>

              {/* TAB 2: CREATIVE MOCKUP */}
              <TabPanel id="creative" className="pt-2">
                <AdMockupPreview
                  title={campaign.title}
                  channel={displayChannel}
                  budget={displayBudget}
                  objective={curVer?.objective || campaign.objective || ''}
                  targetAudience={curVer?.target_audience || campaign.target_audience || ''}
                  headline={curVer?.creative_headline}
                  cta={curVer?.creative_cta}
                  ctr={curVer?.kpi_projected?.ctr}
                  conversionRate={curVer?.kpi_projected?.conversionRate}
                />
              </TabPanel>

              {/* TAB 3: VERSION LINEAGE & DIFF COMPARATOR */}
              <TabPanel id="versions">
                <VersionsDiffPanel
                  versions={versions}
                  decisions={campaign.decisions || []}
                  currentVersionId={campaign.current_version_id}
                />
              </TabPanel>

              {/* TAB 4: REVIEW GATE */}
              <TabPanel id="review" className="flex flex-col gap-4 pt-2">
                {!caps?.canReview && (
                  <Notification
                    status="information"
                    title={
                      caps?.isOwner && !caps.isAdmin
                        ? 'Owner self-approval lock active'
                        : 'Review gate locked'
                    }
                    description={
                      caps?.reviewBlockedReason ||
                      'Separation of duties prevents campaign authors from approving their own brief.'
                    }
                    dismissible={false}
                    className="w-full max-w-none"
                  />
                )}

                <div className="flex flex-col gap-4 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-body-medium text-text-primary">
                      Decision on v{curVer?.version_no ?? 1}
                    </span>
                    <SegmentedControl
                      aria-label="Decision type"
                      selectedKeys={[decisionType]}
                      onSelectionChange={(keys) => {
                        const val = Array.from(keys)[0] as
                          | 'APPROVED'
                          | 'CHANGES_REQUESTED'
                          | 'REJECTED';
                        if (val) setDecisionType(val);
                      }}
                    >
                      <SegmentedControlItem id="APPROVED">Approve</SegmentedControlItem>
                      <SegmentedControlItem id="CHANGES_REQUESTED">
                        Request changes
                      </SegmentedControlItem>
                      <SegmentedControlItem id="REJECTED">Reject</SegmentedControlItem>
                    </SegmentedControl>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-caption-1-semibold text-text-tertiary">
                        Decision rationale
                      </span>
                      <Chip variant="caption" color={reason.trim().length > 0 ? 'lime' : 'neutral'}>
                        {reason.trim().length > 0
                          ? `Valid reason (${reason.trim().length} chars)`
                          : 'Required (non-empty)'}
                      </Chip>
                    </div>
                    <Textarea
                      aria-label="Decision rationale"
                      placeholder={rationalePlaceholder}
                      rows={3}
                      value={reason}
                      onChange={setReason}
                      isRequired
                    />
                  </div>

                  {/* Pinned Policy Clauses */}
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-caption-1-medium text-text-tertiary">
                        Pinned clauses:
                      </span>
                      {PINNED_POLICIES.map((pol) => (
                        <button
                          key={pol}
                          type="button"
                          onClick={() => setPolicyRef(pol)}
                          className={cx(
                            'cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                            policyRef === pol
                              ? 'border-accent-600 bg-accent-600 text-white'
                              : 'border-border-button-default bg-background-primary-default text-text-secondary hover:text-text-primary',
                          )}
                        >
                          {pol}
                        </button>
                      ))}
                    </div>
                    <Input
                      label="Policy reference (optional)"
                      placeholder="e.g. POL-CPA-CAP"
                      value={policyRef}
                      onChange={setPolicyRef}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {/* Tactile Hold-to-Approve */}
                    <button
                      type="button"
                      disabled={!caps?.canReview || submittingDecision}
                      onMouseDown={startHoldApprove}
                      onMouseUp={cancelHoldApprove}
                      onMouseLeave={cancelHoldApprove}
                      onTouchStart={startHoldApprove}
                      onTouchEnd={cancelHoldApprove}
                      className={cx(
                        'relative overflow-hidden rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2 text-caption-1-semibold text-text-primary transition-opacity',
                        (!caps?.canReview || submittingDecision) && 'cursor-not-allowed opacity-50',
                        caps?.canReview && 'cursor-pointer hover:border-status-lime-border',
                      )}
                    >
                      <span
                        className="pointer-events-none absolute inset-y-0 left-0 bg-status-lime-bg transition-[width]"
                        style={{ width: `${holdProgress}%` }}
                      />
                      <span className="relative z-10">
                        {holdProgress > 0 ? `Holding… ${holdProgress}%` : 'Hold to approve v' + (curVer?.version_no ?? 1)}
                      </span>
                    </button>

                    <Button
                      variant={decisionType === 'REJECTED' ? 'danger' : 'primary'}
                      leadingIcon={
                        decisionType === 'REJECTED' ? RiErrorWarningFill : RiCheckDoubleLine
                      }
                      disabled={!caps?.canReview || submittingDecision}
                      onClick={() => commitDecision()}
                    >
                      {submittingDecision
                        ? 'Recording…'
                        : `Record ${decisionType === 'APPROVED' ? 'approval' : decisionType === 'CHANGES_REQUESTED' ? 'change request' : 'rejection'}`}
                    </Button>
                  </div>
                </div>

                {/* Decision History inside Review Tab */}
                {campaign.decisions && campaign.decisions.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className="text-caption-1-semibold text-text-tertiary">
                      Recorded review history
                    </span>
                    {[...campaign.decisions].reverse().map((d) => (
                      <div
                        key={d.decision_id}
                        className="flex flex-col gap-1 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Chip
                              variant="caption"
                              color={
                                d.decision === 'APPROVED'
                                  ? 'lime'
                                  : d.decision === 'CHANGES_REQUESTED'
                                    ? 'orange'
                                    : 'rose'
                              }
                            >
                              {d.decision.replaceAll('_', ' ')}
                            </Chip>
                            <span className="text-body-2-medium text-text-primary">
                              {d.reviewer_name || 'Reviewer'}
                            </span>
                          </div>
                          <span className="text-caption-1-regular text-text-tertiary">
                            {formatRelativeTime(d.decided_at)}
                          </span>
                        </div>
                        <p className="text-body-2-regular text-text-secondary">{d.reason}</p>
                      </div>
                    ))}
                  </div>
                )}
              </TabPanel>

              {/* TAB 5: SCHEDULE + 4-GATE PRE-FLIGHT INVARIANTS */}
              <TabPanel id="schedule" className="flex flex-col gap-4 pt-2">
                {!caps?.canSchedule && (
                  <Notification
                    status="error"
                    title={
                      caps?.stage !== 'Approved' && caps?.stage !== 'Scheduled'
                        ? 'Approval required before scheduling'
                        : 'Schedule permission restricted'
                    }
                    description={
                      caps?.scheduleBlockedReason ||
                      'Only approved versions can lock a slot on the production channel calendar.'
                    }
                    dismissible={false}
                    className="w-full max-w-none"
                  />
                )}

                {/* 4-Gate Pre-Flight Verification Checklist */}
                <div className="flex flex-col gap-2 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <span className="text-caption-1-semibold text-text-tertiary">
                    4-Gate pre-flight verification
                  </span>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="flex items-center gap-2 rounded-xl bg-background-primary-default px-3 py-2 text-caption-1-medium">
                      <StatusDot color="green" />
                      <span>Version v{curVer?.version_no ?? 1} bound to brief</span>
                    </div>
                    <div className="flex items-center gap-2 rounded-xl bg-background-primary-default px-3 py-2 text-caption-1-medium">
                      <StatusDot
                        color={caps?.stage === 'Approved' || caps?.stage === 'Scheduled' ? 'green' : 'rose'}
                      />
                      <span>
                        {caps?.stage === 'Approved' || caps?.stage === 'Scheduled'
                          ? 'Approved by compliance reviewer'
                          : 'Waiting on reviewer approval'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 rounded-xl bg-background-primary-default px-3 py-2 text-caption-1-medium">
                      <StatusDot
                        color={curVer?.version_id === campaign.current_version_id ? 'green' : 'rose'}
                      />
                      <span>Matches active head version</span>
                    </div>
                    <div className="flex items-center gap-2 rounded-xl bg-background-primary-default px-3 py-2 text-caption-1-medium">
                      <StatusDot color={scheduleCollision ? 'rose' : 'green'} />
                      <span className="truncate">
                        {scheduleCollision
                          ? `Collides with "${scheduleCollision.title}"`
                          : `0 overlaps on ${schedChannel}`}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Current Live Flight Card when already scheduled */}
                {activeBooking && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-lime-text/30 bg-status-lime-background/40 p-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="inline-flex items-center gap-1.5 text-caption-1-semibold text-status-lime-text">
                        <RiCalendarCheckLine className="size-4" aria-hidden />
                        Live on calendar · {activeBooking.channel}
                      </span>
                      <span className="text-body-2-semibold text-text-primary tabular-nums">
                        {
                          formatFlightRange(
                            dayOnly(new Date(activeBooking.starts_at)),
                            dayOnly(new Date(activeBooking.ends_at)),
                          ).label
                        }{' '}
                        ({
                          formatFlightRange(
                            dayOnly(new Date(activeBooking.starts_at)),
                            dayOnly(new Date(activeBooking.ends_at)),
                          ).days
                        }
                        d flight)
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {onOpenCalendar && (
                        <Button
                          size="small"
                          variant="secondary"
                          trailingIcon={RiArrowRightUpLine}
                          onClick={() => {
                            onClose();
                            onOpenCalendar({
                              campaignId: campaign.campaign_id,
                              targetDate: activeBooking.starts_at,
                            });
                          }}
                        >
                          Open in Calendar
                        </Button>
                      )}
                      {caps?.canSchedule && (
                        <Button
                          size="small"
                          variant="ghost"
                          leadingIcon={RiDeleteBinLine}
                          disabled={submittingSchedule}
                          onClick={handleUnschedule}
                        >
                          Release
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-4 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <span className="text-body-2-medium text-text-primary">Channel lane</span>
                      <Select
                        aria-label="Schedule channel"
                        selectedKey={schedChannel}
                        onSelectionChange={(k) => setSchedChannel(String(k))}
                        className="w-full"
                        triggerClassName="w-full"
                      >
                        {CHANNELS.map((ch) => (
                          <SelectItem key={ch} id={ch} textValue={ch}>
                            {ch}
                          </SelectItem>
                        ))}
                      </Select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-body-2-medium text-text-primary">Flight window</span>
                        <button
                          type="button"
                          onClick={() => {
                            const spanLen = schedRange
                              ? Math.max(
                                  1,
                                  diffDays(
                                    fromCalendarDate(schedRange.end),
                                    fromCalendarDate(schedRange.start),
                                  ) + 1,
                                )
                              : 7;
                            const open = findNextOpenWindow(
                              calendarEvents,
                              schedChannel,
                              spanLen,
                              campaign.campaign_id,
                            );
                            setSchedRange({
                              start: toCalendarDate(open.startDay),
                              end: toCalendarDate(open.endDay),
                            });
                          }}
                          className="inline-flex cursor-pointer items-center gap-1 text-caption-1-semibold text-accent-600 hover:underline dark:text-accent-400"
                        >
                          <RiSparkling2Fill className="size-3.5" aria-hidden />
                          Snap clean slot
                        </button>
                      </div>
                      <DateRangePicker
                        aria-label="Campaign flight dates"
                        value={schedRange}
                        onChange={setSchedRange}
                        className="w-full justify-between"
                        popoverClassName="z-[70]"
                      />
                    </div>
                  </div>

                  {schedRange && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-background-primary-default px-3.5 py-2.5 text-caption-1-medium text-text-secondary tabular-nums">
                      <span>
                        Window length:{' '}
                        <strong className="text-text-primary">
                          {Math.max(
                            1,
                            diffDays(
                              fromCalendarDate(schedRange.end),
                              fromCalendarDate(schedRange.start),
                            ) + 1,
                          )}{' '}
                          days
                        </strong>
                      </span>
                      <span>
                        Daily pace:{' '}
                        <strong className="text-text-primary">
                          {formatMoney(
                            Number(curVer?.budget ?? campaign.budget ?? 0) /
                              Math.max(
                                1,
                                diffDays(
                                  fromCalendarDate(schedRange.end),
                                  fromCalendarDate(schedRange.start),
                                ) + 1,
                              ),
                          )}
                          /d
                        </strong>
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {onOpenCalendar ? (
                      <Button
                        size="small"
                        variant="secondary"
                        trailingIcon={RiArrowRightUpLine}
                        onClick={() => {
                          onClose();
                          onOpenCalendar({
                            campaignId: campaign.campaign_id,
                            targetDate: activeBooking?.starts_at,
                            openScheduleModal: Boolean(caps?.canSchedule && !activeBooking),
                          });
                        }}
                      >
                        Plan visually in Calendar
                      </Button>
                    ) : (
                      <span aria-hidden />
                    )}
                    <Button
                      variant="primary"
                      leadingIcon={RiCalendarLine}
                      disabled={!caps?.canSchedule || !schedRange || Boolean(scheduleCollision) || submittingSchedule}
                      onClick={handleSchedule}
                    >
                      {submittingSchedule
                        ? 'Checking collisions…'
                        : activeBooking
                          ? 'Update flight window'
                          : 'Confirm flight window'}
                    </Button>
                  </div>
                </div>
              </TabPanel>

              {/* TAB 6: THREADED TEAM DISCUSSION */}
              <TabPanel id="discussions" className="flex flex-col gap-4 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDiscussionVersionFilter('ALL')}
                      className={cx(
                        'cursor-pointer rounded-full border px-2.5 py-1 text-caption-1-medium',
                        discussionVersionFilter === 'ALL'
                          ? 'border-accent-600 bg-accent-600 text-white'
                          : 'border-border-button-default bg-background-secondary-default text-text-secondary',
                      )}
                    >
                      All versions
                    </button>
                    {versions.map((v) => (
                      <button
                        key={v.version_id}
                        type="button"
                        onClick={() => setDiscussionVersionFilter(String(v.version_no))}
                        className={cx(
                          'cursor-pointer rounded-full border px-2.5 py-1 text-caption-1-medium tabular-nums',
                          discussionVersionFilter === String(v.version_no)
                            ? 'border-accent-600 bg-accent-600 text-white'
                            : 'border-border-button-default bg-background-secondary-default text-text-secondary',
                        )}
                      >
                        v{v.version_no}
                      </button>
                    ))}
                  </div>
                  <span className="text-caption-1-regular text-text-tertiary">
                    {filteredDiscussions.length} message{filteredDiscussions.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="flex flex-col gap-2.5">
                  {topLevelMsgs.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border-button-default bg-background-secondary-default p-6 text-center text-body-regular text-text-secondary">
                      No comments for this filter. Mention a teammate below to dispatch a notification.
                    </div>
                  ) : (
                    topLevelMsgs.map((msg) => {
                      const children = repliesByParent.get(msg.message_id) || [];
                      return (
                        <div key={msg.message_id} className="flex flex-col gap-2">
                          <div
                            className={cx(
                              'flex gap-3 rounded-2xl border p-3.5',
                              msg.is_internal_only
                                ? 'border-status-yellow-border bg-status-yellow-bg/40'
                                : 'border-border-button-default bg-background-secondary-default',
                            )}
                          >
                            <Avatar
                              size="sm"
                              color="blue"
                              initials={(msg.author_name || 'A').slice(0, 1).toUpperCase()}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-body-medium text-text-primary">
                                    {msg.author_name || 'Team member'}
                                  </span>
                                  {msg.version_no && (
                                    <Badge color="neutral">v{msg.version_no}</Badge>
                                  )}
                                  {msg.is_internal_only && (
                                    <Chip variant="caption" color="yellow">
                                      Internal note
                                    </Chip>
                                  )}
                                </div>
                                <span className="text-caption-1-medium text-text-tertiary">
                                  {formatRelativeTime(msg.created_at)}
                                </span>
                              </div>
                              <p className="mt-1 text-body-regular text-text-secondary">
                                {msg.content}
                              </p>
                              <div className="mt-1.5 flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => setReplyTarget(msg)}
                                  className="inline-flex cursor-pointer items-center gap-1 text-caption-1-medium text-accent-600 hover:underline"
                                >
                                  <RiReplyLine className="size-3.5" aria-hidden />
                                  Reply
                                </button>
                              </div>
                            </div>
                          </div>

                          {children.map((rep) => (
                            <div
                              key={rep.message_id}
                              className="ms-6 flex gap-3 rounded-2xl border border-border-button-default bg-background-primary-default p-3"
                            >
                              <Avatar
                                size="xs"
                                color="blue"
                                initials={(rep.author_name || 'A').slice(0, 1).toUpperCase()}
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-body-2-medium text-text-primary">
                                    {rep.author_name || 'Team member'}
                                  </span>
                                  <span className="text-caption-1-regular text-text-tertiary">
                                    {formatRelativeTime(rep.created_at)}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-body-2-regular text-text-secondary">
                                  {rep.content}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5">
                  {replyTarget && (
                    <div className="flex items-center justify-between rounded-xl bg-background-primary-default px-3 py-1.5 text-caption-1-medium text-text-secondary">
                      <span>Replying to {replyTarget.author_name || 'note'}</span>
                      <button
                        type="button"
                        onClick={() => setReplyTarget(null)}
                        className="cursor-pointer text-accent-600 hover:underline"
                      >
                        Cancel
                      </button>
                    </div>
                  )}

                  {/* Quick @mention collaborator chips */}
                  {collaborators.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-caption-1-regular text-text-tertiary">Mention:</span>
                      {collaborators.map((collab) => (
                        <button
                          key={collab.id}
                          type="button"
                          onClick={() =>
                            setCommentText((prev) =>
                              `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@${collab.name} `,
                            )
                          }
                          className="cursor-pointer rounded-full border border-border-button-default bg-background-primary-default px-2.5 py-0.5 text-[11px] font-medium text-text-secondary hover:border-accent-500 hover:text-text-primary"
                        >
                          @{collab.name}
                        </button>
                      ))}
                    </div>
                  )}

                  <Textarea
                    placeholder="Add review note or @mention a teammate…"
                    rows={2}
                    value={commentText}
                    onChange={setCommentText}
                    aria-label="Discussion message"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="flex items-center gap-2 text-caption-1-medium text-text-secondary">
                        <Switch
                          aria-label="Anchor to current version"
                          isSelected={anchorToVersion}
                          onChange={setAnchorToVersion}
                        />
                        <span>Anchor to v{curVer?.version_no ?? 1}</span>
                      </div>
                      {orgCaps.can_post_internal_notes && (
                        <div className="flex items-center gap-2 text-caption-1-medium text-text-secondary">
                          <Switch
                            aria-label="Internal agency note"
                            isSelected={isInternalNote}
                            onChange={setIsInternalNote}
                          />
                          <span>Internal note</span>
                        </div>
                      )}
                    </div>

                    <Button
                      size="small"
                      variant="primary"
                      leadingIcon={RiSendPlaneLine}
                      disabled={
                        sendingComment ||
                        !commentText.trim() ||
                        (isInternalNote ? !orgCaps.can_post_internal_notes : !orgCaps.can_post_client_comments)
                      }
                      onClick={handleSendComment}
                    >
                      {!orgCaps.can_post_client_comments
                        ? 'View only'
                        : sendingComment
                          ? 'Sending…'
                          : 'Post note'}
                    </Button>
                  </div>
                </div>
              </TabPanel>

              {/* TAB 7: PER-CAMPAIGN AUDIT TRAIL */}
              <TabPanel id="audit" className="pt-2">
                <CampaignAuditTimeline items={auditItems} />
              </TabPanel>
            </Tabs>
          </div>
        )}
      </div>
    </div>
  );
}
