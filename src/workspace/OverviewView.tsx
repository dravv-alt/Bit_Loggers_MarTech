import { useMemo } from 'react';
import {
  RiAlertLine,
  RiArrowRightLine,
  RiCalendarCheckLine,
  RiCheckboxCircleLine,
  RiEditLine,
  RiFlashlightLine,
  RiKanbanView2,
  RiShieldCheckLine,
  RiSparkling2Line,
} from '@remixicon/react';
import { Avatar } from '@/components/base/avatar/avatar';
import { Badge } from '@/components/base/badges/badge';
import { Chip } from '@/components/base/badges/chip';
import { Button } from '@/components/base/buttons/button';
import { CHANNEL_COLORS } from './marketing/SpendByChannelCard';
import type { CalendarFocusRequest } from './CalendarView';
import {
  canCreateCampaign,
  evaluateCampaignCapabilities,
  evaluateOrgCapabilities,
  normalizeRole,
  roleDisplayLabel,
} from './stateMachine';
import type { Campaign, ScheduleEvent, WorkspaceUser } from './types';
import {
  STATUS_CHIP_COLOR,
  channelChipColor,
  formatMoney,
  formatRelativeTime,
  statusLabel,
} from './workspaceApi';

export function OverviewView({
  campaigns,
  scheduleEvents,
  currentUser,
  onNavigateSection,
  onOpenCalendar,
  onInspectCampaign,
  onNewBrief,
}: {
  campaigns: Campaign[];
  scheduleEvents: ScheduleEvent[];
  currentUser: WorkspaceUser;
  onNavigateSection: (section: 'pipeline' | 'calendar' | 'analytics' | 'notifications' | 'governance') => void;
  onOpenCalendar?: (req: CalendarFocusRequest) => void;
  onInspectCampaign: (campaignId: string, tab?: string) => void;
  onNewBrief: () => void;
}) {
  const todayLabel = useMemo(
    () =>
      new Date().toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
      }),
    [],
  );

  const stats = useMemo(() => {
    const inReview = campaigns.filter((c) => c.status === 'Submitted' || c.status === 'IN_REVIEW');
    const revisions = campaigns.filter((c) => c.status === 'ChangesRequested' || c.status === 'CHANGES_REQUESTED');
    const approved = campaigns.filter((c) => c.status === 'Approved' || c.status === 'APPROVED');
    const scheduled = campaigns.filter((c) => c.status === 'Scheduled' || c.status === 'SCHEDULED');
    const totalBudget = campaigns.reduce((sum, c) => sum + Number(c.current_version?.budget ?? c.budget ?? 0), 0);
    const activeSpend = scheduled.reduce((sum, c) => sum + Number(c.current_version?.budget ?? c.budget ?? 0), 0);
    const ceilingCap = Math.max(totalBudget * 0.75, 1);
    const burnRatio = totalBudget > 0 ? Math.min(100, Math.round((activeSpend / totalBudget) * 100)) : 0;

    return {
      inReview,
      revisions,
      approved,
      scheduled,
      totalBudget,
      activeSpend,
      ceilingCap,
      burnRatio,
    };
  }, [campaigns]);

  const orgCaps = evaluateOrgCapabilities(currentUser);
  const role = normalizeRole(currentUser.role);

  // Highest-priority spotlight item matched to current user role
  const spotlightCampaign = useMemo(() => {
    if ((role === 'reviewer' || role === 'client_guest') && stats.inReview.length > 0) {
      return stats.inReview[0];
    }
    return (
      stats.revisions[0] ||
      stats.approved[0] ||
      stats.inReview[0] ||
      campaigns[0] ||
      null
    );
  }, [campaigns, role, stats]);

  const channelAllocations = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of campaigns) {
      const ch = c.current_version?.channel || c.channel || 'Social';
      map.set(ch, (map.get(ch) || 0) + Number(c.current_version?.budget ?? c.budget ?? 0));
    }
    const entries = Array.from(map.entries()).map(([channel, budget]) => ({ channel, budget }));
    const total = entries.reduce((sum, e) => sum + e.budget, 0) || 1;
    return entries
      .sort((a, b) => b.budget - a.budget)
      .map((item, idx) => ({
        ...item,
        share: Math.round((item.budget / total) * 100),
        color: CHANNEL_COLORS[idx % CHANNEL_COLORS.length],
      }));
  }, [campaigns]);

  const attentionItems = useMemo(() => {
    return campaigns
      .map((camp) => {
        const caps = evaluateCampaignCapabilities(camp, currentUser);
        let actionLabel = 'Inspect brief';
        let targetTab = 'overview';
        let priority = 0;

        if (caps.canReview) {
          actionLabel = 'Review brief';
          targetTab = 'review';
          priority = 4;
        } else if (camp.status === 'ChangesRequested' && caps.canEdit) {
          actionLabel = 'Address feedback';
          targetTab = 'versions';
          priority = 3;
        } else if (caps.canSchedule && caps.stage === 'Approved') {
          actionLabel = 'Schedule flight';
          targetTab = 'schedule';
          priority = 3;
        } else if (caps.canSubmit) {
          actionLabel = 'Submit draft';
          targetTab = 'overview';
          priority = 2;
        }

        return { camp, caps, actionLabel, targetTab, priority };
      })
      .filter((entry) => entry.priority > 0)
      .sort((a, b) => b.priority - a.priority)
      .slice(0, 6);
  }, [campaigns, currentUser]);

  const upcomingFlights = useMemo(() => {
    return [...scheduleEvents]
      .filter((ev) => ev.status !== 'CANCELLED')
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
      .slice(0, 4);
  }, [scheduleEvents]);

  return (
    <div className="flex flex-col gap-5">
      {/* Executive Hero Spotlight + Quick Pulse */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="flex flex-col justify-between gap-4 rounded-3xl border border-border-button-default bg-background-secondary-default p-5 shadow-card lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge color="primary">{todayLabel}</Badge>
              <span className="text-caption-1-medium text-text-secondary">
                Welcome back, {currentUser.name.split(' ')[0]}
              </span>
            </div>
            <Button
              variant="ghost"
              size="small"
              trailingIcon={RiArrowRightLine}
              onClick={() => onNavigateSection('pipeline')}
            >
              Open pipeline
            </Button>
          </div>

          {spotlightCampaign ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Chip
                    variant="bold"
                    color={STATUS_CHIP_COLOR[spotlightCampaign.status] || 'neutral'}
                  >
                    {statusLabel(spotlightCampaign.status)}
                  </Chip>
                  <Chip
                    variant="caption"
                    color={channelChipColor(
                      spotlightCampaign.current_version?.channel || spotlightCampaign.channel,
                    )}
                  >
                    {spotlightCampaign.current_version?.channel || spotlightCampaign.channel}
                  </Chip>
                  <Badge color="neutral">
                    v{spotlightCampaign.current_version?.version_no ?? 1}
                  </Badge>
                </div>
                <span className="text-body-medium text-text-primary tabular-nums">
                  {formatMoney(spotlightCampaign.current_version?.budget ?? spotlightCampaign.budget)}
                </span>
              </div>

              <div>
                <h2 className="text-title-2-semibold text-text-primary">
                  {spotlightCampaign.title}
                </h2>
                <p className="mt-1 line-clamp-2 text-body-2-regular text-text-secondary">
                  {spotlightCampaign.current_version?.objective || spotlightCampaign.objective}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator-border pt-3">
                <div className="flex items-center gap-2">
                  <Avatar
                    size="xs"
                    color="blue"
                    initials={(spotlightCampaign.owner_name || 'A').slice(0, 1).toUpperCase()}
                  />
                  <span className="text-caption-1-medium text-text-secondary">
                    {spotlightCampaign.owner_name || 'Alice Cooper'} · Updated{' '}
                    {formatRelativeTime(spotlightCampaign.updated_at)}
                  </span>
                </div>
                <Button
                  variant="primary"
                  size="small"
                  leadingIcon={
                    role === 'reviewer' ? RiCheckboxCircleLine : RiFlashlightLine
                  }
                  onClick={() =>
                    onInspectCampaign(
                      spotlightCampaign.campaign_id,
                      spotlightCampaign.status === 'Submitted' && orgCaps.approval_scope !== 'none'
                        ? 'review'
                        : 'overview',
                    )
                  }
                >
                  {spotlightCampaign.status === 'Submitted' &&
                  spotlightCampaign.owner_id !== currentUser.id &&
                  orgCaps.approval_scope !== 'none'
                    ? 'Review brief now'
                    : 'Open workspace brief'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border-button-default bg-background-primary-default p-6 text-center">
              <RiSparkling2Line className="size-7 text-accent-600" aria-hidden />
              <p className="text-body-medium text-text-primary">No campaign proposals yet</p>
              {canCreateCampaign(currentUser) && (
                <Button variant="primary" size="small" onClick={onNewBrief}>
                  {role === 'client_guest' ? 'Request first brief' : 'Create first brief'}
                </Button>
              )}
            </div>
          )}
        </div>

        {/* 3-Metric Pulse Strip + Portfolio Pacing */}
        <div className="flex flex-col justify-between gap-3 rounded-3xl border border-border-button-default bg-background-secondary-default p-5 shadow-card lg:col-span-5">
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigateSection('pipeline')}
              className="flex cursor-pointer flex-col gap-1 rounded-2xl border border-border-button-default bg-background-primary-default p-3 text-left transition-colors hover:border-accent-500"
            >
              <span className="text-caption-1-medium text-text-tertiary">In review</span>
              <span className="text-title-1-semibold text-text-primary tabular-nums">
                {stats.inReview.length}
              </span>
              <span className="text-caption-2-regular text-status-yellow-text">Decision queue</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('calendar')}
              className="flex cursor-pointer flex-col gap-1 rounded-2xl border border-border-button-default bg-background-primary-default p-3 text-left transition-colors hover:border-accent-500"
            >
              <span className="text-caption-1-medium text-text-tertiary">Live flights</span>
              <span className="text-title-1-semibold text-text-primary tabular-nums">
                {stats.scheduled.length}
              </span>
              <span className="text-caption-2-regular text-status-lime-text">Locked slots</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('pipeline')}
              className="flex cursor-pointer flex-col gap-1 rounded-2xl border border-border-button-default bg-background-primary-default p-3 text-left transition-colors hover:border-accent-500"
            >
              <span className="text-caption-1-medium text-text-tertiary">Revisions</span>
              <span className="text-title-1-semibold text-text-primary tabular-nums">
                {stats.revisions.length}
              </span>
              <span className="text-caption-2-regular text-status-orange-text">Needs edit</span>
            </button>
          </div>

          {/* Portfolio Budget Pacing Tile with 75% ceiling threshold marker */}
          <div className="flex flex-col gap-2.5 rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <span className="text-caption-1-semibold text-text-tertiary">
                  Portfolio budget commitment
                </span>
                <span className="text-title-2-medium text-text-primary tabular-nums">
                  {formatMoney(stats.activeSpend)}{' '}
                  <span className="text-body-2-regular text-text-secondary">
                    / {formatMoney(stats.totalBudget)} total
                  </span>
                </span>
              </div>
              <Chip variant="bold" color={stats.burnRatio > 75 ? 'yellow' : 'lime'}>
                {stats.burnRatio}% committed
              </Chip>
            </div>

            <div className="relative pt-1">
              <div className="h-2 w-full overflow-hidden rounded-full bg-background-tertiary-default">
                <div
                  className={
                    stats.burnRatio > 75
                      ? 'h-full rounded-full bg-status-orange-text'
                      : 'h-full rounded-full bg-accent-600'
                  }
                  style={{ width: `${Math.max(4, stats.burnRatio)}%` }}
                />
              </div>
              <div
                title="75% active spend guardrail threshold"
                className="pointer-events-none absolute top-0 bottom-0 left-[75%] flex flex-col items-center"
              >
                <span className="h-4 w-0.5 bg-status-orange-text" />
              </div>
            </div>

            <div className="flex items-center justify-between text-caption-1-regular text-text-secondary">
              <span>75% ceiling marker ({formatMoney(stats.ceilingCap)})</span>
              {orgCaps.can_view_cross_client_analytics && (
                <button
                  type="button"
                  onClick={() => onNavigateSection('analytics')}
                  className="cursor-pointer font-medium text-accent-600 hover:underline"
                >
                  Spend guardrails →
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Proportional Channel Allocation Bar */}
      <section className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-headline-medium text-text-primary">Channel allocation mix</h3>
            <p className="text-caption-1-regular text-text-secondary">
              Proportional planned & active budget across campaign lanes.
            </p>
          </div>
          {orgCaps.can_view_cross_client_analytics && (
            <Button
              variant="ghost"
              size="small"
              trailingIcon={RiArrowRightLine}
              onClick={() => onNavigateSection('analytics')}
            >
              Deep analytics
            </Button>
          )}
        </div>

        <div className="flex h-3 w-full overflow-hidden rounded-full bg-background-tertiary-default">
          {channelAllocations.map((seg) => (
            <div
              key={seg.channel}
              style={{
                width: `${Math.max(seg.share, 4)}%`,
                backgroundColor: seg.color,
              }}
              title={`${seg.channel}: ${formatMoney(seg.budget)} (${seg.share}%)`}
              className="h-full border-r border-background-primary-default last:border-r-0"
            />
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {channelAllocations.map((seg) => (
            <div key={seg.channel} className="flex items-center gap-1.5 text-caption-1-medium">
              <span
                className="size-2.5 rounded-full"
                style={{ backgroundColor: seg.color }}
                aria-hidden
              />
              <span className="text-text-primary">{seg.channel}</span>
              <span className="text-text-tertiary tabular-nums">
                {seg.share}% · {formatMoney(seg.budget)}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Bottom Split: Grouped Attention List + 4-Day Schedule Preview */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Attention Required Inset Grouped List */}
        <div className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4 shadow-card lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RiAlertLine className="size-4 text-status-orange-text" aria-hidden />
              <h3 className="text-headline-medium text-text-primary">Attention required</h3>
              <Badge color="neutral" className="tabular-nums">
                {attentionItems.length}
              </Badge>
            </div>
            <Button
              variant="ghost"
              size="small"
              leadingIcon={RiKanbanView2}
              onClick={() => onNavigateSection('pipeline')}
            >
              All campaigns
            </Button>
          </div>

          <div className="divide-y divide-separator-border overflow-hidden rounded-2xl border border-border-button-default bg-background-primary-default">
            {attentionItems.length === 0 ? (
              <div className="flex items-center gap-2.5 p-4 text-body-2-regular text-text-secondary">
                <RiShieldCheckLine className="size-5 text-status-lime-text" aria-hidden />
                All active briefs are up to date for your {roleDisplayLabel(currentUser.role).toLowerCase()} permissions.
              </div>
            ) : (
              attentionItems.map(({ camp, actionLabel, targetTab }) => (
                <div
                  key={camp.campaign_id}
                  onClick={() => onInspectCampaign(camp.campaign_id, targetTab)}
                  className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-background-secondary-default"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-body-medium text-text-primary">
                        {camp.title}
                      </span>
                      <Chip variant="bold" color={STATUS_CHIP_COLOR[camp.status] || 'neutral'}>
                        {statusLabel(camp.status)}
                      </Chip>
                    </div>
                    <p className="mt-0.5 truncate text-caption-1-regular text-text-secondary">
                      {camp.current_version?.channel || camp.channel} · v
                      {camp.current_version?.version_no ?? 1} ·{' '}
                      {formatMoney(camp.current_version?.budget ?? camp.budget)}
                    </p>
                  </div>
                  <Button
                    size="xs"
                    variant="secondary"
                    leadingIcon={targetTab === 'versions' ? RiEditLine : RiArrowRightLine}
                    onClick={(e) => {
                      e.stopPropagation();
                      onInspectCampaign(camp.campaign_id, targetTab);
                    }}
                  >
                    {actionLabel}
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* 4-Day Forward Schedule Strip */}
        <div className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4 shadow-card lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RiCalendarCheckLine className="size-4 text-status-lime-text" aria-hidden />
              <h3 className="text-headline-medium text-text-primary">Upcoming flight windows</h3>
            </div>
            <Button
              variant="ghost"
              size="small"
              onClick={() => onNavigateSection('calendar')}
            >
              Calendar →
            </Button>
          </div>

          <div className="divide-y divide-separator-border overflow-hidden rounded-2xl border border-border-button-default bg-background-primary-default">
            {upcomingFlights.length === 0 ? (
              <div className="p-4 text-body-2-regular text-text-secondary">
                No locked flights in this window. Approved briefs can be scheduled cleanly on Calendar.
              </div>
            ) : (
              upcomingFlights.map((ev) => (
                <div
                  key={ev.schedule_id}
                  onClick={() =>
                    onOpenCalendar
                      ? onOpenCalendar({ campaignId: ev.campaign_id, targetDate: ev.starts_at })
                      : onInspectCampaign(ev.campaign_id, 'schedule')
                  }
                  className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-background-secondary-default"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-body-medium text-text-primary">{ev.title}</span>
                      <Badge color="neutral">v{ev.version_no}</Badge>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-caption-1-regular text-text-secondary tabular-nums">
                      <Chip variant="caption" color={channelChipColor(ev.channel)}>
                        {ev.channel}
                      </Chip>
                      <span>
                        {new Date(ev.starts_at).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                        })}{' '}
                        →{' '}
                        {new Date(ev.ends_at).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onInspectCampaign(ev.campaign_id, 'schedule');
                    }}
                    className="shrink-0 cursor-pointer rounded-lg px-2 py-1 text-caption-1-medium text-text-secondary hover:bg-background-tertiary-default hover:text-text-primary"
                  >
                    Brief
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

