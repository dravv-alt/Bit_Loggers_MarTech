import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDate } from '@internationalized/date';
import {
  RiAddLine,
  RiAlertLine,
  RiArrowDownSLine,
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiCalendarLine,
  RiCloseLine,
  RiLayoutColumnLine,
  RiListCheck2,
  RiRefreshLine,
  RiSearchLine,
  RiSidebarFoldLine,
  RiSidebarUnfoldLine,
  RiTimelineView,
} from '@remixicon/react';
import { Badge } from '@/components/base/badges/badge';
import { Button } from '@/components/base/buttons/button';
import { DatePicker } from '@/components/base/date-picker/date-picker';
import { InputBase } from '@/components/base/input/input';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { cx } from '@/utils/cx';
import {
  evaluateCampaignCapabilities,
  isManagerOrAdminRole,
  isScheduleActive,
  normalizeRole,
} from './stateMachine';
import type { Campaign, ScheduleEvent, WorkspaceUser } from './types';
import { workspaceApi } from './workspaceApi';
import { CalendarMiniSidebar } from './calendar/CalendarMiniSidebar';
import { CalendarMonthGrid } from './calendar/CalendarMonthGrid';
import {
  addDays,
  CALENDAR_CHANNELS,
  channelEventVisual,
  dayOnly,
  findFlightCollisions,
  monthOverlaps,
  parseFlightSpans,
  startOfWeekSun,
  type CalendarViewMode,
  type FlightSpan,
} from './calendar/calendarTypes';
import {
  CalendarAgendaView,
  CalendarTimelineGrid,
  CalendarWeekGrid,
} from './calendar/CalendarViewsExtra';
import { FlightPopoverCard } from './calendar/FlightPopoverCard';
import { ScheduleFlightModal } from './calendar/ScheduleFlightModal';

export interface CalendarFocusRequest {
  campaignId?: string | null;
  targetDate?: string | null;
  viewMode?: CalendarViewMode;
  openScheduleModal?: boolean;
}

export function CalendarView({
  currentUser,
  campaigns = [],
  focusRequest = null,
  onConsumeFocus,
  onInspectCampaign,
  onRefreshWorkspace,
  onNotify,
}: {
  currentUser: WorkspaceUser;
  campaigns?: Campaign[];
  focusRequest?: CalendarFocusRequest | null;
  onConsumeFocus?: () => void;
  onInspectCampaign: (campaignId: string, tab?: string) => void;
  onRefreshWorkspace?: () => Promise<void>;
  onNotify?: (
    title: string,
    description: string,
    status?: 'success' | 'error' | 'information',
  ) => void;
}) {
  const [events, setEvents] = useState<ScheduleEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [timelineDays, setTimelineDays] = useState<14 | 21 | 30>(14);
  const [railOpen, setRailOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleChannels, setVisibleChannels] = useState<Set<string>>(
    () => new Set(CALENDAR_CHANNELS),
  );

  const [focusedMonth, setFocusedMonth] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [anchorDate, setAnchorDate] = useState<Date>(() => dayOnly(new Date()));
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [highlightedCampaignId, setHighlightedCampaignId] = useState<string | null>(null);

  // Inline DatePicker month switcher
  const monthTriggerRef = useRef<HTMLButtonElement>(null);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);

  // Interactive Flight Popover
  const [activePopover, setActivePopover] = useState<{
    flight: FlightSpan;
    anchor: HTMLElement;
  } | null>(null);

  // Schedule Flight Modal
  const [scheduleModal, setScheduleModal] = useState<{
    open: boolean;
    campaign: Campaign | null;
    startDay: Date | null;
    endDay: Date | null;
    channel: string | null;
  }>({ open: false, campaign: null, startDay: null, endDay: null, channel: null });

  const load = async (autoFocusMonth = false) => {
    setLoading(true);
    try {
      const res = await workspaceApi.getCalendar(currentUser);
      setEvents(res);
      if (autoFocusMonth && res.length > 0 && !focusRequest) {
        const spans = parseFlightSpans(res, campaigns);
        setFocusedMonth((cur) => {
          if (spans.some((s) => monthOverlaps(cur, s.startDay, s.endDay))) return cur;
          const first = spans[0].startDay;
          return new Date(first.getFullYear(), first.getMonth(), 1);
        });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(true);
  }, [currentUser.id]);

  // Apply deep-link focus requests from Overview / Pipeline / Detail Drawer
  useEffect(() => {
    if (!focusRequest) return;
    const { campaignId, targetDate, viewMode: reqMode, openScheduleModal } = focusRequest;
    if (reqMode) setViewMode(reqMode);
    if (campaignId) setHighlightedCampaignId(campaignId);

    const parsedDate = targetDate ? new Date(targetDate) : null;
    const matchingSpan =
      campaignId && events.length > 0
        ? parseFlightSpans(events, campaigns).find((s) => s.event.campaign_id === campaignId)
        : null;
    const dest =
      parsedDate && !Number.isNaN(parsedDate.getTime())
        ? dayOnly(parsedDate)
        : matchingSpan?.startDay ?? null;

    if (dest) {
      setFocusedMonth(new Date(dest.getFullYear(), dest.getMonth(), 1));
      setAnchorDate(dest);
      setSelectedDay(dest);
    }

    if (openScheduleModal && campaignId) {
      const targetCamp = campaigns.find((c) => c.campaign_id === campaignId) ?? null;
      if (targetCamp) {
        setScheduleModal({
          open: true,
          campaign: targetCamp,
          startDay: dest,
          endDay: matchingSpan?.endDay ?? null,
          channel: matchingSpan?.event.channel ?? targetCamp.channel,
        });
      }
    }
    onConsumeFocus?.();
  }, [focusRequest, events, campaigns, onConsumeFocus]);

  const allUnfilteredSpans = useMemo(
    () => parseFlightSpans(events, campaigns),
    [events, campaigns],
  );

  const { pairs: detectedConflicts, byScheduleId: conflictMap } = useMemo(
    () => findFlightCollisions(allUnfilteredSpans),
    [allUnfilteredSpans],
  );

  const conflictIds = useMemo(
    () => new Set(conflictMap.keys()),
    [conflictMap],
  );

  const visibleSpans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allUnfilteredSpans.filter((sp) => {
      const match = CALENDAR_CHANNELS.find(
        (ch) => ch.toLowerCase() === sp.event.channel.toLowerCase(),
      );
      if (match && !visibleChannels.has(match)) return false;
      if (q) {
        const hay = `${sp.event.title} ${sp.event.channel} v${sp.event.version_no}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allUnfilteredSpans, visibleChannels, searchQuery]);

  const monthSpans = useMemo(
    () => visibleSpans.filter((sp) => monthOverlaps(focusedMonth, sp.startDay, sp.endDay)),
    [visibleSpans, focusedMonth],
  );

  const selectedDaySpans = useMemo(() => {
    if (!selectedDay) return [];
    const t = selectedDay.getTime();
    return visibleSpans.filter((sp) => t >= sp.startDay.getTime() && t <= sp.endDay.getTime());
  }, [visibleSpans, selectedDay]);

  const hasSchedulableCampaigns = useMemo(
    () => campaigns.some((c) => evaluateCampaignCapabilities(c, currentUser).canSchedule),
    [campaigns, currentUser],
  );

  const canModifyFlight = (flight: FlightSpan): boolean => {
    if (flight.campaign) {
      return evaluateCampaignCapabilities(flight.campaign, currentUser).canSchedule;
    }
    const r = normalizeRole(currentUser.role);
    return isManagerOrAdminRole(r) || r === 'contributor';
  };

  const toggleChannel = (channel: string) => {
    setVisibleChannels((prev) => {
      const next = new Set(prev);
      if (next.has(channel)) {
        if (next.size === 1) return prev;
        next.delete(channel);
      } else {
        next.add(channel);
      }
      return next;
    });
  };

  const resetChannels = () => setVisibleChannels(new Set(CALENDAR_CHANNELS));

  const stepPeriod = (dir: -1 | 1) => {
    if (viewMode === 'week' || viewMode === 'timeline') {
      const nextAnchor = addDays(anchorDate, dir * (viewMode === 'timeline' ? timelineDays : 7));
      setAnchorDate(nextAnchor);
      setFocusedMonth(new Date(nextAnchor.getFullYear(), nextAnchor.getMonth(), 1));
    } else {
      const nextMonth = new Date(focusedMonth.getFullYear(), focusedMonth.getMonth() + dir, 1);
      setFocusedMonth(nextMonth);
      setAnchorDate(nextMonth);
    }
  };

  const jumpToToday = () => {
    const nowDay = dayOnly(new Date());
    setFocusedMonth(new Date(nowDay.getFullYear(), nowDay.getMonth(), 1));
    setAnchorDate(nowDay);
    setSelectedDay(nowDay);
  };

  const handleSelectDay = (day: Date) => {
    const clickedMonth = new Date(day.getFullYear(), day.getMonth(), 1);
    setSelectedDay((prev) => (prev && prev.getTime() === day.getTime() ? null : day));
    setAnchorDate(day);
    if (
      clickedMonth.getFullYear() !== focusedMonth.getFullYear() ||
      clickedMonth.getMonth() !== focusedMonth.getMonth()
    ) {
      setFocusedMonth(clickedMonth);
    }
  };

  const openQuickSchedule = (opts?: {
    campaign?: Campaign | null;
    startDay?: Date | null;
    endDay?: Date | null;
    channel?: string | null;
  }) => {
    setScheduleModal({
      open: true,
      campaign: opts?.campaign ?? null,
      startDay: opts?.startDay ?? null,
      endDay: opts?.endDay ?? null,
      channel: opts?.channel ?? null,
    });
  };

  const handleScheduled = async () => {
    await load(false);
    if (onRefreshWorkspace) await onRefreshWorkspace();
  };

  const handleSeedFlights = async () => {
    const seeded = await workspaceApi.seedCalendarFlights(currentUser);
    await handleScheduled();
    onNotify?.(
      'Demo slot added',
      `Added ${seeded} sample flight slot for overlap inspection.`,
      'information',
    );
  };

  const handleShiftFlight = async (flight: FlightSpan, deltaDays: number) => {
    const nextStart = addDays(flight.startDay, deltaDays);
    const nextEnd = addDays(flight.endDay, deltaDays);
    try {
      await workspaceApi.scheduleCampaign(
        flight.event.campaign_id,
        {
          version_id: flight.event.version_id,
          channel: flight.event.channel,
          starts_at: nextStart.toISOString(),
          ends_at: nextEnd.toISOString(),
        },
        currentUser,
      );
      await handleScheduled();
      onNotify?.(
        'Flight window updated',
        `Moved "${flight.event.title}" by ${deltaDays > 0 ? `+${deltaDays}` : deltaDays}d.`,
        'success',
      );
    } catch (err: unknown) {
      onNotify?.('Shift blocked', (err as Error).message, 'error');
    }
  };

  const handleShiftToClear = async (blocker: FlightSpan, target: FlightSpan) => {
    const nextStart = addDays(blocker.endDay, 1);
    const duration = Math.max(0, target.spanDays - 1);
    const nextEnd = addDays(nextStart, duration);
    try {
      await workspaceApi.scheduleCampaign(
        target.event.campaign_id,
        {
          version_id: target.event.version_id,
          channel: target.event.channel,
          starts_at: nextStart.toISOString(),
          ends_at: nextEnd.toISOString(),
        },
        currentUser,
      );
      await handleScheduled();
      onNotify?.(
        'Collision resolved',
        `Shifted "${target.event.title}" cleanly past "${blocker.event.title}" on ${target.event.channel}.`,
        'success',
      );
    } catch (err: unknown) {
      onNotify?.('Resolution blocked', (err as Error).message, 'error');
    }
  };

  const handleUnscheduleFlight = async (flight: FlightSpan) => {
    try {
      await workspaceApi.unscheduleCampaign(flight.event.campaign_id, currentUser);
      await handleScheduled();
      onNotify?.(
        'Flight released',
        `"${flight.event.title}" returned to Approved ready-to-schedule queue.`,
        'information',
      );
    } catch (err: unknown) {
      onNotify?.('Unschedule blocked', (err as Error).message, 'error');
    }
  };

  const headerPeriodTitle = useMemo(() => {
    if (viewMode === 'week') {
      const ws = startOfWeekSun(anchorDate);
      const we = addDays(ws, 6);
      const fmtStart = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
      const fmtEnd = new Intl.DateTimeFormat('en-US', {
        month: ws.getMonth() === we.getMonth() ? undefined : 'short',
        day: 'numeric',
        year: 'numeric',
      });
      return `${fmtStart.format(ws)} – ${fmtEnd.format(we)}`;
    }
    if (viewMode === 'timeline') {
      const te = addDays(anchorDate, timelineDays - 1);
      const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
      return `${fmt.format(anchorDate)} – ${fmt.format(te)}`;
    }
    return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(
      focusedMonth,
    );
  }, [viewMode, anchorDate, focusedMonth, timelineDays]);

  const pickerDateValue = useMemo(() => {
    const d = selectedDay ?? focusedMonth;
    return new CalendarDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }, [selectedDay, focusedMonth]);

  return (
    <div className="flex flex-col gap-4">
      {/* Unified Apple Calendar Studio Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-separator-border bg-background-secondary-default px-3.5 py-2.5 shadow-card">
        {/* Left: Sidebar Toggle + BoardUI Inline DatePicker + Unified Nav Pill */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="small"
            variant="secondary"
            aria-label={railOpen ? 'Collapse calendar sidebar' : 'Expand calendar sidebar'}
            onClick={() => setRailOpen((v) => !v)}
            leadingIcon={railOpen ? RiSidebarFoldLine : RiSidebarUnfoldLine}
          >
            <span className="hidden md:inline">{railOpen ? 'Sidebar' : 'Sidebar'}</span>
          </Button>

          <button
            ref={monthTriggerRef}
            type="button"
            onClick={() => setMonthPickerOpen((o) => !o)}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-border-button-default bg-background-inner-default px-3 text-body-semibold text-text-primary shadow-2xs transition-colors hover:border-border-button-hover tabular-nums"
          >
            <span>{headerPeriodTitle}</span>
            <RiArrowDownSLine
              className={cx(
                'size-4 text-text-secondary transition-transform duration-150',
                monthPickerOpen && 'rotate-180',
              )}
              aria-hidden
            />
          </button>

          <DatePicker
            aria-label="Jump to month or date"
            triggerRef={monthTriggerRef}
            isOpen={monthPickerOpen}
            onOpenChange={setMonthPickerOpen}
            value={pickerDateValue}
            onChange={(cd) => {
              if (!cd) return;
              const nextDate = new Date(cd.year, cd.month - 1, cd.day);
              setFocusedMonth(new Date(cd.year, cd.month - 1, 1));
              setAnchorDate(nextDate);
              setSelectedDay(nextDate);
            }}
          />

          <div className="inline-flex items-center overflow-hidden rounded-xl border border-border-button-default bg-background-inner-default shadow-2xs">
            <button
              type="button"
              aria-label="Previous period"
              onClick={() => stepPeriod(-1)}
              className="flex h-8 w-8 cursor-pointer items-center justify-center text-text-secondary transition-colors hover:bg-background-secondary-default hover:text-text-primary"
            >
              <RiArrowLeftSLine className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={jumpToToday}
              className="h-8 cursor-pointer border-x border-separator-border px-2.5 text-caption-1-semibold text-text-primary transition-colors hover:bg-background-secondary-default"
            >
              Today
            </button>
            <button
              type="button"
              aria-label="Next period"
              onClick={() => stepPeriod(1)}
              className="flex h-8 w-8 cursor-pointer items-center justify-center text-text-secondary transition-colors hover:bg-background-secondary-default hover:text-text-primary"
            >
              <RiArrowRightSLine className="size-4" aria-hidden />
            </button>
          </div>
        </div>

        {/* Right: Live Search + 4-Mode View Switcher + Actions + Single Primary CTA */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-44 sm:w-52">
            <InputBase
              size="small"
              type="search"
              placeholder="Search flights…"
              aria-label="Filter calendar flights"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              leadingIcon={RiSearchLine}
            />
          </div>

          <SegmentedControl
            aria-label="Calendar view mode"
            selectedKeys={[viewMode]}
            onSelectionChange={(keys) => {
              const first = Array.from(keys)[0] as CalendarViewMode | undefined;
              if (first) setViewMode(first);
            }}
          >
            <SegmentedControlItem id="month">
              <span className="inline-flex items-center gap-1.5">
                <RiCalendarLine className="size-3.5" aria-hidden />
                Month
              </span>
            </SegmentedControlItem>
            <SegmentedControlItem id="week">
              <span className="inline-flex items-center gap-1.5">
                <RiLayoutColumnLine className="size-3.5" aria-hidden />
                Week
              </span>
            </SegmentedControlItem>
            <SegmentedControlItem id="timeline">
              <span className="inline-flex items-center gap-1.5">
                <RiTimelineView className="size-3.5" aria-hidden />
                Timeline
              </span>
            </SegmentedControlItem>
            <SegmentedControlItem id="agenda">
              <span className="inline-flex items-center gap-1.5">
                <RiListCheck2 className="size-3.5" aria-hidden />
                Agenda
              </span>
            </SegmentedControlItem>
          </SegmentedControl>

          <Button
            variant="secondary"
            size="small"
            onClick={handleSeedFlights}
            aria-label="Seed demo slot"
            title="Seed sample conflict slot for overlap rehearsal"
          >
            Seed slot
          </Button>

          <Button
            variant="secondary"
            size="small"
            aria-label="Sync calendar"
            title="Sync calendar"
            onClick={() => load(false)}
          >
            <RiRefreshLine className={cx('size-4', loading && 'animate-spin')} aria-hidden />
          </Button>

          {hasSchedulableCampaigns && (
            <Button
              variant="primary"
              size="small"
              leadingIcon={RiAddLine}
              onClick={() => openQuickSchedule({ startDay: selectedDay })}
            >
              Schedule flight
            </Button>
          )}
        </div>
      </div>

      {/* Active Overlap Collision Alert (Only shown when a real conflict exists) */}
      {detectedConflicts.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-rose-text/30 bg-status-rose-background/60 px-4 py-3 text-status-rose-text">
          <div className="flex items-start gap-2.5">
            <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="flex flex-col gap-0.5">
              <span className="text-body-2-semibold">
                {detectedConflicts.length} channel collision
                {detectedConflicts.length === 1 ? '' : 's'} detected
              </span>
              <span className="text-caption-1-regular">
                &ldquo;{detectedConflicts[0].a.event.title}&rdquo; overlaps &ldquo;
                {detectedConflicts[0].b.event.title}&rdquo; on {detectedConflicts[0].a.event.channel}.
              </span>
            </div>
          </div>
          <Button
            size="small"
            variant="secondary"
            onClick={() => handleShiftToClear(detectedConflicts[0].a, detectedConflicts[0].b)}
          >
            Shift to clear →
          </Button>
        </div>
      )}

      {/* Compact Mobile/Tablet Channel Pills (when left rail is hidden or stacked below xl) */}
      <div className={cx('flex items-center gap-1.5 overflow-x-auto pb-0.5', railOpen && 'xl:hidden')}>
        {CALENDAR_CHANNELS.map((channel) => {
          const active = visibleChannels.has(channel);
          const vis = channelEventVisual(channel);
          const count = allUnfilteredSpans.filter(
            (s) => s.event.channel.toLowerCase() === channel.toLowerCase(),
          ).length;
          return (
            <button
              key={channel}
              type="button"
              onClick={() => toggleChannel(channel)}
              className={cx(
                'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-caption-1-medium transition-colors',
                active
                  ? 'border-border-button-default bg-background-primary-default text-text-primary shadow-2xs'
                  : 'border-transparent bg-background-secondary-default/50 text-text-tertiary opacity-65',
              )}
            >
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: vis.accentHex }}
                aria-hidden
              />
              <span>{channel}</span>
              <span className="text-[11px] font-semibold text-text-tertiary tabular-nums">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Split Workspace (Left Apple Calendar Rail + Full-Height Calendar Canvas) */}
      <div
        className={cx(
          'grid grid-cols-1 items-start gap-4',
          railOpen && 'xl:grid-cols-[276px_minmax(0,1fr)]',
        )}
      >
        {railOpen && (
          <div className="order-last xl:order-first">
            <CalendarMiniSidebar
              focusedMonth={focusedMonth}
              selectedDay={selectedDay}
              allSpans={allUnfilteredSpans}
              collisionCount={detectedConflicts.length}
              visibleChannels={visibleChannels}
              campaigns={campaigns}
              currentUser={currentUser}
              onSelectDay={handleSelectDay}
              onClearSelectedDay={() => setSelectedDay(null)}
              onFlightClick={(flight, anchor) => setActivePopover({ flight, anchor })}
              onToggleChannel={toggleChannel}
              onResetChannels={resetChannels}
              onQuickSchedule={(camp, startDay) =>
                openQuickSchedule({ campaign: camp, startDay: startDay ?? null, channel: camp.channel })
              }
              onQuickScheduleDay={
                hasSchedulableCampaigns ? (day) => openQuickSchedule({ startDay: day }) : undefined
              }
            />
          </div>
        )}

        {/* Right Primary Calendar Canvas */}
        <div className="flex min-w-0 flex-col gap-4">
          {viewMode !== 'agenda' ? (
            <section className="overflow-hidden rounded-2xl border border-separator-border bg-background-primary-default shadow-card">
              {viewMode === 'month' && (
                <CalendarMonthGrid
                  focusedMonth={focusedMonth}
                  selectedDay={selectedDay}
                  allSpans={visibleSpans}
                  conflictIds={conflictIds}
                  highlightedCampaignId={highlightedCampaignId}
                  canQuickSchedule={hasSchedulableCampaigns}
                  onSelectDay={handleSelectDay}
                  onFlightClick={(flight, anchor) => setActivePopover({ flight, anchor })}
                  onQuickScheduleDay={(day) => openQuickSchedule({ startDay: day })}
                  onQuickScheduleRange={(startDay, endDay) =>
                    openQuickSchedule({ startDay, endDay })
                  }
                />
              )}

              {viewMode === 'week' && (
                <CalendarWeekGrid
                  anchorDate={anchorDate}
                  allSpans={visibleSpans}
                  conflictIds={conflictIds}
                  highlightedCampaignId={highlightedCampaignId}
                  selectedDay={selectedDay}
                  canQuickSchedule={hasSchedulableCampaigns}
                  onSelectDay={handleSelectDay}
                  onFlightClick={(flight, anchor) => setActivePopover({ flight, anchor })}
                  onQuickScheduleDay={(day, ch) =>
                    openQuickSchedule({ startDay: day, channel: ch ?? null })
                  }
                />
              )}

              {viewMode === 'timeline' && (
                <CalendarTimelineGrid
                  windowStart={anchorDate}
                  daysCount={timelineDays}
                  allSpans={visibleSpans}
                  visibleChannels={visibleChannels}
                  conflictIds={conflictIds}
                  highlightedCampaignId={highlightedCampaignId}
                  canQuickSchedule={hasSchedulableCampaigns}
                  onFlightClick={(flight, anchor) => setActivePopover({ flight, anchor })}
                  onQuickScheduleDay={(day, channel) =>
                    openQuickSchedule({ startDay: day, channel })
                  }
                  onQuickScheduleRange={(startDay, endDay, channel) =>
                    openQuickSchedule({ startDay, endDay, channel })
                  }
                  onChangeDaysCount={setTimelineDays}
                />
              )}
            </section>
          ) : (
            <CalendarAgendaView
              spans={monthSpans.length > 0 ? monthSpans : visibleSpans}
              conflictMap={conflictMap}
              canModify={hasSchedulableCampaigns}
              emptyTitle="No flights matching active filters"
              emptyDescription="Enable another channel lane from the sidebar, clear search, or schedule an approved brief."
              onFlightClick={(flight, anchor) => setActivePopover({ flight, anchor })}
              onShiftFlight={handleShiftFlight}
              onInspectCampaign={(cid) => onInspectCampaign(cid)}
            />
          )}

          {/* Contextual Selected Day Strip for Mobile / Collapsed Rail Only */}
          {selectedDay && !railOpen && viewMode !== 'agenda' && (
            <div className="flex flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default/55 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-headline-medium text-text-primary">
                    {new Intl.DateTimeFormat('en-US', {
                      weekday: 'long',
                      month: 'short',
                      day: 'numeric',
                    }).format(selectedDay)}
                  </h3>
                  <Badge color="neutral" className="tabular-nums">
                    {selectedDaySpans.length}
                  </Badge>
                </div>
                <Button
                  size="small"
                  variant="ghost"
                  leadingIcon={RiCloseLine}
                  onClick={() => setSelectedDay(null)}
                >
                  Clear day
                </Button>
              </div>
              <CalendarAgendaView
                spans={selectedDaySpans}
                conflictMap={conflictMap}
                canModify={hasSchedulableCampaigns}
                emptyTitle="Open capacity on this date"
                emptyDescription="All selected channels have runway available. Click Schedule flight to place an approved brief."
                onFlightClick={(flight, anchor) => setActivePopover({ flight, anchor })}
                onShiftFlight={handleShiftFlight}
                onInspectCampaign={(cid) => onInspectCampaign(cid)}
              />
            </div>
          )}
        </div>
      </div>

      {/* Floating Flight Details & Edit Popover */}
      <FlightPopoverCard
        flight={activePopover?.flight ?? null}
        anchorEl={activePopover?.anchor ?? null}
        conflictsWith={
          activePopover ? conflictMap.get(activePopover.flight.event.schedule_id) ?? [] : []
        }
        canModify={activePopover ? canModifyFlight(activePopover.flight) : false}
        onClose={() => setActivePopover(null)}
        onInspectCampaign={(cid) => onInspectCampaign(cid)}
        onViewTimeline={() => {
          if (activePopover) {
            setAnchorDate(activePopover.flight.startDay);
            setViewMode('timeline');
          }
        }}
        onEditFlight={(flight) =>
          openQuickSchedule({
            campaign: flight.campaign ?? null,
            startDay: flight.startDay,
            endDay: flight.endDay,
            channel: flight.event.channel,
          })
        }
        onShiftFlight={handleShiftFlight}
        onResolveConflict={handleShiftToClear}
        onUnscheduleFlight={handleUnscheduleFlight}
      />

      {/* Interactive Schedule / Edit Flight Modal (BoardUI DateRangePicker + Open-Slot Snapper) */}
      <ScheduleFlightModal
        isOpen={scheduleModal.open}
        initialCampaign={scheduleModal.campaign}
        initialStartDay={scheduleModal.startDay}
        initialEndDay={scheduleModal.endDay}
        initialChannel={scheduleModal.channel}
        campaigns={campaigns}
        existingEvents={events}
        currentUser={currentUser}
        onClose={() => setScheduleModal((s) => ({ ...s, open: false }))}
        onScheduled={handleScheduled}
        onNotify={(title, desc, status) => onNotify?.(title, desc, status)}
      />
    </div>
  );
}
