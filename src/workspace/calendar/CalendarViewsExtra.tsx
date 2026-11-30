import { useEffect, useMemo, useState } from 'react';
import {
  RiAddLine,
  RiAlertLine,
  RiCalendarCheckLine,
  RiCalendarLine,
  RiEyeLine,
  RiFlashlightLine,
  RiShieldCheckLine,
} from '@remixicon/react';
import { Badge } from '@/components/base/badges/badge';
import { Chip } from '@/components/base/badges/chip';
import { StatusDot } from '@/components/base/badges/status-dot';
import { Button } from '@/components/base/buttons/button';
import { cx } from '@/utils/cx';
import { channelChipColor, formatMoney } from '../workspaceApi';
import {
  addDays,
  CALENDAR_CHANNELS,
  channelEventVisual,
  computeTimelineLanePlacements,
  computeWeekPlacements,
  dateKey,
  dayOnly,
  formatFlightRange,
  sameDay,
  startOfWeekSun,
  type FlightSpan,
} from './calendarTypes';

export function CalendarWeekGrid({
  anchorDate,
  allSpans,
  conflictIds,
  highlightedCampaignId,
  selectedDay,
  canQuickSchedule,
  onSelectDay,
  onFlightClick,
  onQuickScheduleDay,
}: {
  anchorDate: Date;
  allSpans: FlightSpan[];
  conflictIds?: Set<string>;
  highlightedCampaignId?: string | null;
  selectedDay: Date | null;
  canQuickSchedule: boolean;
  onSelectDay: (day: Date) => void;
  onFlightClick: (flight: FlightSpan, el: HTMLElement) => void;
  onQuickScheduleDay: (day: Date, channel?: string) => void;
}) {
  const weekStart = startOfWeekSun(anchorDate);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const today = dayOnly(new Date());

  const { placements } = useMemo(
    () => computeWeekPlacements(allSpans, weekStart),
    [allSpans, weekStart],
  );
  const trackCount = placements.reduce((m, p) => Math.max(m, p.track + 1), 0);

  return (
    <div className="flex flex-col">
      {/* 7-Day Column Header with Daily Budget Pace */}
      <div className="grid grid-cols-7 border-b border-separator-border bg-background-secondary-default/75">
        {weekDays.map((day, idx) => {
          const isToday = sameDay(day, today);
          const isSelected = selectedDay ? sameDay(day, selectedDay) : false;
          const t = day.getTime();
          const dayFlights = allSpans.filter(
            (s) => t >= s.startDay.getTime() && t <= s.endDay.getTime(),
          );
          const dailySpend = dayFlights.reduce((sum, s) => sum + s.dailyPace, 0);
          const weekdayLabel = new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(day);

          return (
            <button
              key={dateKey(day)}
              type="button"
              onClick={() => onSelectDay(day)}
              className={cx(
                'flex cursor-pointer flex-col items-center justify-center gap-0.5 border-e border-separator-border/60 py-2.5 transition-colors last:border-e-0 hover:bg-background-secondary-default',
                isToday && 'bg-accent-500/[0.05]',
                isSelected && !isToday && 'bg-accent-500/[0.04]',
                (idx === 0 || idx === 6) && !isToday && 'bg-background-secondary-default/25',
              )}
            >
              <span
                className={cx(
                  'text-[10.5px] font-semibold tracking-wider uppercase',
                  isToday ? 'text-accent-600 dark:text-accent-400' : 'text-text-tertiary',
                )}
              >
                {weekdayLabel}
              </span>
              <span
                className={cx(
                  'mt-0.5 inline-flex size-7 items-center justify-center rounded-full text-body-2-semibold tabular-nums',
                  isToday
                    ? 'bg-accent-500 text-white shadow-xs'
                    : isSelected
                      ? 'bg-accent-500/15 text-accent-600 dark:text-accent-300'
                      : 'text-text-primary',
                )}
              >
                {day.getDate()}
              </span>
              <span className="mt-0.5 hidden text-[10px] font-medium text-text-tertiary tabular-nums sm:inline">
                {dailySpend > 0 ? `${formatMoney(dailySpend)}/d` : 'Open'}
              </span>
            </button>
          );
        })}
      </div>

      {/* Continuous Packed Multi-Day Spanning Tracks */}
      <div className="relative border-b border-separator-border bg-background-secondary-default/25 px-0 py-3">
        {placements.length === 0 ? (
          <div className="flex items-center justify-between px-4 py-2 text-body-2-regular text-text-secondary">
            <span>No campaigns spanning this week window. Click any day column below to schedule.</span>
            {canQuickSchedule && (
              <Button
                size="small"
                variant="secondary"
                leadingIcon={RiAddLine}
                onClick={() => onQuickScheduleDay(weekStart)}
              >
                Book week slot
              </Button>
            )}
          </div>
        ) : (
          <div
            className="relative w-full"
            style={{ height: `${Math.max(40, trackCount * 38)}px` }}
          >
            {/* Subtle vertical guide lines */}
            <div className="pointer-events-none absolute inset-0 grid grid-cols-7">
              {weekDays.map((d) => (
                <div
                  key={dateKey(d)}
                  className={cx(
                    'border-e border-separator-border/40 last:border-e-0',
                    sameDay(d, today) && 'bg-accent-500/[0.03]',
                  )}
                />
              ))}
            </div>

            {placements.map((pl) => {
              const evt = pl.flight.event;
              const colSpan = pl.endCol - pl.startCol + 1;
              const leftPct = (pl.startCol / 7) * 100;
              const widthPct = (colSpan / 7) * 100;
              const vis = channelEventVisual(evt.channel);
              const range = formatFlightRange(pl.flight.startDay, pl.flight.endDay);
              const isCollision = conflictIds?.has(evt.schedule_id) ?? false;
              const isHighlighted = highlightedCampaignId === evt.campaign_id;

              return (
                <button
                  key={`${evt.schedule_id}-wk`}
                  type="button"
                  onClick={(e) => onFlightClick(pl.flight, e.currentTarget)}
                  style={{
                    left: `calc(${leftPct}% + ${pl.clippedLeft ? 0 : 6}px)`,
                    width: `calc(${widthPct}% - ${(pl.clippedLeft ? 0 : 6) + (pl.clippedRight ? 0 : 6)}px)`,
                    top: `${pl.track * 38}px`,
                    borderLeftColor: !pl.clippedLeft ? vis.accentHex : undefined,
                  }}
                  className={cx(
                    'absolute flex h-8 cursor-pointer items-center justify-between gap-2 px-2.5 text-start shadow-2xs transition-all hover:brightness-95 dark:hover:brightness-110',
                    !pl.clippedLeft ? 'rounded-s-lg border-s-[3px]' : 'ps-3',
                    !pl.clippedRight && 'rounded-e-lg',
                    vis.bg,
                    vis.title,
                    isCollision && 'ring-1 ring-status-rose-text/75',
                    isHighlighted && 'ring-2 ring-accent-500 shadow-card',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {isCollision && (
                      <RiAlertLine className="size-3.5 shrink-0 text-status-rose-text" aria-hidden />
                    )}
                    <span className="truncate text-caption-1-semibold">
                      {evt.channel} · {evt.title}
                    </span>
                  </span>
                  <span className="hidden shrink-0 items-center gap-1.5 text-[11px] font-semibold tabular-nums sm:inline-flex">
                    {pl.flight.budget > 0 && colSpan >= 2 && (
                      <span>{formatMoney(pl.flight.budget)}</span>
                    )}
                    <span className="opacity-75">v{evt.version_no} · {range.days}d</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 7-Day Launch / Wrap Milestones & Open Channel Slot Grid (Zero Card Duplication) */}
      <div className="grid min-h-[250px] grid-cols-1 divide-y divide-separator-border md:grid-cols-7 md:divide-x md:divide-y-0">
        {weekDays.map((day, colIdx) => {
          const isToday = sameDay(day, today);
          const isSelected = selectedDay ? sameDay(day, selectedDay) : false;
          const t = day.getTime();
          const dayFlights = allSpans.filter(
            (s) => t >= s.startDay.getTime() && t <= s.endDay.getTime(),
          );
          const launchesToday = dayFlights.filter((s) => sameDay(s.startDay, day));
          const wrapsToday = dayFlights.filter(
            (s) => sameDay(s.endDay, day) && !sameDay(s.startDay, day),
          );
          const occupiedChannels = new Set(
            dayFlights.map((s) => s.event.channel.toLowerCase()),
          );
          const openChannels = CALENDAR_CHANNELS.filter(
            (ch) => !occupiedChannels.has(ch.toLowerCase()),
          );
          const dayName = new Intl.DateTimeFormat('en-US', {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
          }).format(day);

          return (
            <div
              key={dateKey(day)}
              onClick={() => onSelectDay(day)}
              className={cx(
                'group flex cursor-pointer flex-col justify-between gap-2.5 p-2.5 transition-colors',
                isToday
                  ? 'bg-accent-500/[0.03]'
                  : isSelected
                    ? 'bg-accent-500/[0.02]'
                    : colIdx === 0 || colIdx === 6
                      ? 'bg-background-secondary-default/15'
                      : 'bg-background-primary-default hover:bg-background-secondary-default/35',
              )}
            >
              <div className="flex flex-col gap-2">
                {/* Mobile Day Header */}
                <div className="flex items-center justify-between md:hidden">
                  <span className="text-caption-1-semibold text-text-secondary">{dayName}</span>
                  {canQuickSchedule && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onQuickScheduleDay(day);
                      }}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-caption-1-medium text-accent-600"
                    >
                      <RiAddLine className="size-3.5" aria-hidden />
                      Book
                    </button>
                  )}
                </div>

                {/* Launch Milestones Starting Today */}
                {launchesToday.map((fl) => {
                  const vis = channelEventVisual(fl.event.channel);
                  return (
                    <button
                      key={`launch-${fl.event.schedule_id}`}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onFlightClick(fl, e.currentTarget);
                      }}
                      style={{ borderLeftColor: vis.accentHex }}
                      className={cx(
                        'flex cursor-pointer flex-col gap-0.5 rounded-xl border border-separator-border border-s-[3px] bg-background-inner-default p-2 text-start shadow-2xs transition-colors hover:bg-background-secondary-default',
                      )}
                    >
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold tracking-wide text-accent-600 uppercase dark:text-accent-400">
                        <RiFlashlightLine className="size-3" aria-hidden />
                        Launches · {fl.event.channel}
                      </span>
                      <span className="line-clamp-2 text-caption-1-semibold text-text-primary">
                        {fl.event.title}
                      </span>
                      {fl.dailyPace > 0 && (
                        <span className="text-[11px] text-text-tertiary tabular-nums">
                          {formatMoney(fl.dailyPace)}/day pace
                        </span>
                      )}
                    </button>
                  );
                })}

                {/* Wrap-up Milestones Ending Today */}
                {wrapsToday.map((fl) => (
                  <button
                    key={`wrap-${fl.event.schedule_id}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onFlightClick(fl, e.currentTarget);
                    }}
                    className="flex cursor-pointer flex-col gap-0.5 rounded-xl border border-dashed border-separator-border bg-background-secondary-default/45 p-2 text-start transition-colors hover:bg-background-secondary-default"
                  >
                    <span className="text-[10px] font-semibold tracking-wide text-text-tertiary uppercase">
                      Wraps · {fl.event.channel}
                    </span>
                    <span className="line-clamp-1 text-caption-1-medium text-text-secondary">
                      {fl.event.title}
                    </span>
                  </button>
                ))}

                {/* Active Carryover Summary Pill (instead of repeating whole cards) */}
                {dayFlights.length > 0 && launchesToday.length === 0 && wrapsToday.length === 0 && (
                  <div className="rounded-xl border border-separator-border/70 bg-background-secondary-default/35 px-2.5 py-2">
                    <span className="block text-[11px] font-semibold text-text-secondary tabular-nums">
                      {dayFlights.length} active {dayFlights.length === 1 ? 'flight' : 'flights'}
                    </span>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {dayFlights.map((fl) => (
                        <span
                          key={fl.event.schedule_id}
                          className="inline-flex items-center gap-1 rounded-md bg-background-primary-default px-1.5 py-0.5 text-[10px] font-medium text-text-secondary"
                        >
                          <span
                            className="size-1.5 rounded-full"
                            style={{ backgroundColor: channelEventVisual(fl.event.channel).accentHex }}
                          />
                          {fl.event.channel}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Open Channel Capacity Pills + Quick Book */}
              <div className="flex flex-col gap-1.5 border-t border-separator-border/50 pt-2">
                <span className="text-[10px] font-medium text-text-tertiary">
                  {openChannels.length} open {openChannels.length === 1 ? 'lane' : 'lanes'}
                </span>
                {canQuickSchedule && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onQuickScheduleDay(day, openChannels[0]);
                    }}
                    className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-lg border border-dashed border-border-button-default bg-background-secondary-default/55 px-2 py-1 text-[11px] font-medium text-text-secondary opacity-75 transition-all group-hover:opacity-100 hover:border-accent-500/60 hover:text-text-primary"
                  >
                    <RiAddLine className="size-3" aria-hidden />
                    Book slot
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CalendarTimelineGrid({
  windowStart,
  daysCount = 14,
  allSpans,
  visibleChannels,
  conflictIds,
  highlightedCampaignId,
  canQuickSchedule,
  onFlightClick,
  onQuickScheduleDay,
  onQuickScheduleRange,
  onChangeDaysCount,
}: {
  windowStart: Date;
  daysCount?: 14 | 21 | 30;
  allSpans: FlightSpan[];
  visibleChannels: Set<string>;
  conflictIds?: Set<string>;
  highlightedCampaignId?: string | null;
  canQuickSchedule: boolean;
  onFlightClick: (flight: FlightSpan, el: HTMLElement) => void;
  onQuickScheduleDay: (day: Date, channel: string) => void;
  onQuickScheduleRange?: (startDay: Date, endDay: Date, channel: string) => void;
  onChangeDaysCount?: (days: 14 | 21 | 30) => void;
}) {
  const days = Array.from({ length: daysCount }, (_, i) => addDays(windowStart, i));
  const today = dayOnly(new Date());
  const todayIdx = days.findIndex((d) => sameDay(d, today));
  const channelsToShow = CALENDAR_CHANNELS.filter((ch) => visibleChannels.has(ch));

  // Drag-to-book inside a specific channel lane
  const [dragLane, setDragLane] = useState<{
    channel: string;
    startIdx: number;
    endIdx: number;
  } | null>(null);

  useEffect(() => {
    if (!dragLane) return;
    const handleUp = () => {
      const { channel, startIdx, endIdx } = dragLane;
      setDragLane(null);
      const lo = Math.min(startIdx, endIdx);
      const hi = Math.max(startIdx, endIdx);
      const s = addDays(windowStart, lo);
      const e = addDays(windowStart, hi);
      if (canQuickSchedule) {
        if (lo !== hi && onQuickScheduleRange) onQuickScheduleRange(s, e, channel);
        else onQuickScheduleDay(s, channel);
      }
    };
    window.addEventListener('pointerup', handleUp);
    return () => window.removeEventListener('pointerup', handleUp);
  }, [dragLane, windowStart, canQuickSchedule, onQuickScheduleDay, onQuickScheduleRange]);

  const minGridWidth = daysCount >= 30 ? 1180 : daysCount >= 21 ? 960 : 780;

  return (
    <div className="flex flex-col select-none">
      {/* Timeline Horizon Zoom Subbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator-border bg-background-secondary-default/40 px-4 py-2">
        <span className="text-caption-1-medium text-text-secondary">
          {canQuickSchedule
            ? 'Drag across any open channel lane to book a flight window, or click a bar to nudge & inspect.'
            : 'Read-only swimlane matrix across active marketing channels.'}
        </span>

        {onChangeDaysCount && (
          <div className="inline-flex items-center gap-1 rounded-xl border border-border-button-default bg-background-primary-default p-0.5">
            {([14, 21, 30] as const).map((horizon) => (
              <button
                key={horizon}
                type="button"
                onClick={() => onChangeDaysCount(horizon)}
                className={cx(
                  'cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors tabular-nums',
                  daysCount === horizon
                    ? 'bg-accent-500 text-white shadow-2xs'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                {horizon}d
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <div style={{ minWidth: `${minGridWidth}px` }}>
          {/* Header Ruler Row */}
          <div className="grid grid-cols-[180px_minmax(0,1fr)] border-b border-separator-border bg-background-secondary-default/75">
            <div className="sticky left-0 z-30 flex items-center justify-between border-e border-separator-border bg-background-secondary-default px-4 py-2.5 text-[11px] font-semibold tracking-wide text-text-secondary uppercase">
              <span>Channel lane</span>
              <span>Spend</span>
            </div>
            <div
              className="grid"
              style={{ gridTemplateColumns: `repeat(${daysCount}, minmax(0, 1fr))` }}
            >
              {days.map((day) => {
                const isToday = sameDay(day, today);
                const wk = new Intl.DateTimeFormat('en-US', { weekday: 'narrow' }).format(day);
                const isMonthBoundary = day.getDate() === 1;
                return (
                  <div
                    key={dateKey(day)}
                    className={cx(
                      'flex flex-col items-center justify-center border-e border-separator-border/60 py-2 text-center last:border-e-0',
                      isToday && 'bg-accent-500/10',
                    )}
                  >
                    <span className="text-[10px] font-medium text-text-tertiary uppercase">
                      {isMonthBoundary
                        ? new Intl.DateTimeFormat('en-US', { month: 'short' }).format(day)
                        : wk}
                    </span>
                    <span
                      className={cx(
                        'mt-0.5 inline-flex size-6 items-center justify-center rounded-full text-caption-1-semibold tabular-nums',
                        isToday ? 'bg-accent-500 text-white' : 'text-text-primary',
                      )}
                    >
                      {day.getDate()}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Channel Swimlanes with Sub-Track Stacking */}
          <div className="relative divide-y divide-separator-border">
            {todayIdx >= 0 && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 left-[180px] right-0 z-10"
              >
                <div
                  className="absolute inset-y-0 w-0.5 bg-accent-500/70"
                  style={{ left: `${((todayIdx + 0.5) / daysCount) * 100}%` }}
                />
              </div>
            )}

            {channelsToShow.map((channel) => {
              const vis = channelEventVisual(channel);
              const laneAllSpans = allSpans.filter(
                (sp) => sp.event.channel.toLowerCase() === channel.toLowerCase(),
              );
              const { placements, subTrackCount } = computeTimelineLanePlacements(
                laneAllSpans,
                windowStart,
                daysCount,
              );
              const laneBudget = placements.reduce((sum, p) => sum + p.flight.budget, 0);
              const laneHeight = Math.max(76, 16 + subTrackCount * 46);

              return (
                <div
                  key={channel}
                  style={{ minHeight: `${laneHeight}px` }}
                  className="grid grid-cols-[180px_minmax(0,1fr)] items-stretch bg-background-primary-default"
                >
                  {/* Sticky Channel Label */}
                  <div className="sticky left-0 z-20 flex flex-col justify-center gap-1 border-e border-separator-border bg-background-primary-default px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: vis.accentHex }}
                          aria-hidden
                        />
                        <span className="text-body-2-semibold text-text-primary">{channel}</span>
                      </div>
                      <Badge color="neutral" className="tabular-nums">
                        {placements.length}
                      </Badge>
                    </div>
                    <span className="ps-4.5 text-[11px] text-text-tertiary tabular-nums">
                      {laneBudget > 0 ? `${formatMoney(laneBudget)} locked` : 'Open runway'}
                    </span>
                  </div>

                  {/* Multi-Day Swimlane Grid & Sub-Tracks */}
                  <div className="relative" style={{ minHeight: `${laneHeight}px` }}>
                    <div
                      className="grid h-full"
                      style={{ gridTemplateColumns: `repeat(${daysCount}, minmax(0, 1fr))` }}
                    >
                      {days.map((day, dayIdx) => {
                        const isToday = sameDay(day, today);
                        const isDraggingHere =
                          dragLane?.channel === channel &&
                          dayIdx >= Math.min(dragLane.startIdx, dragLane.endIdx) &&
                          dayIdx <= Math.max(dragLane.startIdx, dragLane.endIdx);
                        return (
                          <div
                            key={dateKey(day)}
                            onPointerDown={(e) => {
                              if (e.button !== 0 || !canQuickSchedule) return;
                              setDragLane({ channel, startIdx: dayIdx, endIdx: dayIdx });
                            }}
                            onPointerEnter={() => {
                              if (dragLane && dragLane.channel === channel) {
                                setDragLane((prev) =>
                                  prev ? { ...prev, endIdx: dayIdx } : null,
                                );
                              }
                            }}
                            className={cx(
                              'group relative flex h-full items-center justify-center border-e border-separator-border/45 transition-colors last:border-e-0',
                              canQuickSchedule && 'cursor-crosshair hover:bg-background-secondary-default/40',
                              isToday && !isDraggingHere && 'bg-accent-500/[0.03]',
                              isDraggingHere && 'bg-accent-500/15 ring-1 ring-inset ring-accent-500/50',
                            )}
                          >
                            {canQuickSchedule && placements.length === 0 && (
                              <RiAddLine
                                className="size-3.5 text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100"
                                aria-hidden
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Sub-Track Positioned Bars (Collisions Never Overlap Hiddenly) */}
                    {placements.map((pl) => {
                      const fl = pl.flight;
                      const leftPct = (pl.startOffset / daysCount) * 100;
                      const widthPct = ((pl.endOffset - pl.startOffset + 1) / daysCount) * 100;
                      const range = formatFlightRange(fl.startDay, fl.endDay);
                      const isCollision = conflictIds?.has(fl.event.schedule_id) ?? false;
                      const isHighlighted = highlightedCampaignId === fl.event.campaign_id;

                      return (
                        <button
                          key={fl.event.schedule_id}
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onFlightClick(fl, e.currentTarget);
                          }}
                          style={{
                            left: `calc(${leftPct}% + ${pl.clippedLeft ? 0 : 4}px)`,
                            width: `calc(${widthPct}% - ${(pl.clippedLeft ? 0 : 4) + (pl.clippedRight ? 0 : 4)}px)`,
                            top: `${12 + pl.subTrack * 44}px`,
                            borderLeftColor: !pl.clippedLeft ? vis.accentHex : undefined,
                          }}
                          className={cx(
                            'absolute z-20 flex h-9 cursor-pointer items-center justify-between gap-2 px-2.5 text-start shadow-card transition-all hover:brightness-95 dark:hover:brightness-110',
                            !pl.clippedLeft ? 'rounded-s-xl border-s-[4px]' : 'rounded-s-none',
                            !pl.clippedRight ? 'rounded-e-xl' : 'rounded-e-none',
                            vis.bg,
                            vis.title,
                            isCollision && 'ring-1 ring-status-rose-text/80',
                            isHighlighted && 'ring-2 ring-accent-500',
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            {isCollision && (
                              <RiAlertLine
                                className="size-3.5 shrink-0 text-status-rose-text"
                                aria-hidden
                              />
                            )}
                            <span className="truncate text-caption-1-semibold">{fl.event.title}</span>
                          </div>
                          <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
                            <span className="text-[10px] font-semibold opacity-80 tabular-nums">
                              {range.days}d
                            </span>
                            {fl.budget > 0 && (
                              <span className="rounded bg-background-inner-default/75 px-1.5 py-0.5 text-[10px] font-semibold text-text-primary tabular-nums">
                                {formatMoney(fl.budget)}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export function CalendarAgendaView({
  spans,
  conflictMap,
  canModify,
  emptyTitle,
  emptyDescription,
  onFlightClick,
  onShiftFlight,
  onInspectCampaign,
}: {
  spans: FlightSpan[];
  conflictMap?: Map<string, FlightSpan[]>;
  canModify?: boolean;
  emptyTitle: string;
  emptyDescription: string;
  onFlightClick: (flight: FlightSpan, el: HTMLElement) => void;
  onShiftFlight?: (flight: FlightSpan, deltaDays: number) => void;
  onInspectCampaign: (campaignId: string) => void;
}) {
  const monthGroups = useMemo(() => {
    const groups = new Map<string, { label: string; items: FlightSpan[] }>();
    for (const sp of spans) {
      const key = `${sp.startDay.getFullYear()}-${sp.startDay.getMonth()}`;
      const label = new Intl.DateTimeFormat('en-US', {
        month: 'long',
        year: 'numeric',
      }).format(sp.startDay);
      const bucket = groups.get(key) ?? { label, items: [] };
      bucket.items.push(sp);
      groups.set(key, bucket);
    }
    return Array.from(groups.values());
  }, [spans]);

  if (spans.length === 0) {
    return (
      <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-separator-border bg-background-secondary-default/50 p-6 text-center">
        <RiCalendarLine className="size-7 text-foreground-icon-tertiary" aria-hidden />
        <h3 className="text-headline-semibold text-text-primary">{emptyTitle}</h3>
        <p className="max-w-md text-body-regular text-text-secondary">{emptyDescription}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {monthGroups.map((group) => (
        <section key={group.label} className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-caption-1-semibold tracking-wider text-text-secondary uppercase">
              {group.label}
            </h3>
            <span className="text-caption-1-medium text-text-tertiary tabular-nums">
              {group.items.length} {group.items.length === 1 ? 'flight' : 'flights'}
            </span>
          </div>

          <div className="divide-y divide-separator-border overflow-hidden rounded-2xl border border-separator-border bg-background-primary-default shadow-card">
            {group.items.map((sp) => {
              const { event: evt, campaign, startDay, endDay, budget, dailyPace } = sp;
              const { label, days } = formatFlightRange(startDay, endDay);
              const vis = channelEventVisual(evt.channel);
              const monthAbbr = new Intl.DateTimeFormat('en-US', { month: 'short' })
                .format(startDay)
                .toUpperCase();
              const roi = campaign?.current_version?.kpi_projected?.roi;
              const collisions = conflictMap?.get(evt.schedule_id) ?? [];
              const hasCollision = collisions.length > 0;

              return (
                <article
                  key={evt.schedule_id}
                  onClick={(e) => onFlightClick(sp, e.currentTarget)}
                  className="flex cursor-pointer flex-col justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-background-secondary-default/45 sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-3.5">
                    {/* Apple Calendar Stacked Date Leaf */}
                    <div className="flex w-12 shrink-0 flex-col overflow-hidden rounded-xl border border-separator-border bg-background-secondary-default text-center">
                      <span
                        className="py-0.5 text-[9.5px] font-bold tracking-wider text-white"
                        style={{ backgroundColor: vis.accentHex }}
                      >
                        {monthAbbr}
                      </span>
                      <span className="py-1 text-headline-semibold text-text-primary tabular-nums">
                        {startDay.getDate()}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Chip variant="caption" color={channelChipColor(evt.channel)}>
                          {evt.channel}
                        </Chip>
                        <Badge color="neutral">v{evt.version_no}</Badge>
                        <span className="inline-flex items-center gap-1.5 text-caption-1-medium text-text-secondary">
                          <StatusDot color={hasCollision ? 'rose' : 'green'} />
                          {evt.status}
                        </span>
                      </div>
                      <h4 className="text-body-semibold text-text-primary">{evt.title}</h4>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption-1-regular text-text-secondary tabular-nums">
                        <span className="inline-flex items-center gap-1 font-medium text-text-primary">
                          <RiCalendarCheckLine className="size-3.5 text-foreground-icon-secondary" aria-hidden />
                          {label} ({days}d)
                        </span>
                        {budget > 0 && <span>{formatMoney(budget)} ({formatMoney(dailyPace)}/d)</span>}
                        {roi !== undefined && <span>{roi.toFixed(1)}x Proj ROI</span>}
                        {hasCollision ? (
                          <span className="inline-flex items-center gap-1 font-medium text-status-rose-text">
                            <RiAlertLine className="size-3.5" aria-hidden />
                            Overlaps {collisions[0].event.title}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-status-lime-text">
                            <RiShieldCheckLine className="size-3.5" aria-hidden />
                            Conflict-free
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                    {canModify && onShiftFlight && (
                      <div
                        className="flex items-center gap-1 rounded-xl border border-border-button-default bg-background-secondary-default p-0.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onShiftFlight(sp, -1)}
                          className="cursor-pointer rounded-lg px-2 py-1 text-[11px] font-semibold text-text-secondary hover:bg-background-primary-default hover:text-text-primary"
                        >
                          -1d
                        </button>
                        <button
                          type="button"
                          onClick={() => onShiftFlight(sp, 1)}
                          className="cursor-pointer rounded-lg px-2 py-1 text-[11px] font-semibold text-text-secondary hover:bg-background-primary-default hover:text-text-primary"
                        >
                          +1d
                        </button>
                      </div>
                    )}
                    <Button
                      size="small"
                      variant="secondary"
                      leadingIcon={RiEyeLine}
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectCampaign(evt.campaign_id);
                      }}
                    >
                      Inspect brief
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
