import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, Popover } from 'react-aria-components';
import { RiAddLine, RiAlertLine } from '@remixicon/react';
import { cx } from '@/utils/cx';
import { formatMoney } from '../workspaceApi';
import {
  addDays,
  channelEventVisual,
  computeWeekPlacements,
  dateKey,
  dayOnly,
  formatFlightRange,
  MAX_MONTH_TRACKS,
  sameDay,
  startOfWeekSun,
  WEEKDAYS_SHORT,
  type FlightSpan,
  type WeekBarPlacement,
} from './calendarTypes';

export function CalendarMonthGrid({
  focusedMonth,
  selectedDay,
  allSpans,
  conflictIds,
  highlightedCampaignId,
  canQuickSchedule,
  onSelectDay,
  onFlightClick,
  onQuickScheduleDay,
  onQuickScheduleRange,
}: {
  focusedMonth: Date;
  selectedDay: Date | null;
  allSpans: FlightSpan[];
  conflictIds?: Set<string>;
  highlightedCampaignId?: string | null;
  canQuickSchedule: boolean;
  onSelectDay: (day: Date) => void;
  onFlightClick: (flight: FlightSpan, el: HTMLElement) => void;
  onQuickScheduleDay: (day: Date) => void;
  onQuickScheduleRange?: (startDay: Date, endDay: Date) => void;
}) {
  const [overflowDay, setOverflowDay] = useState<{
    day: Date;
    flights: FlightSpan[];
    anchor: HTMLElement;
  } | null>(null);
  const overflowTriggerRef = useRef<HTMLElement | null>(null);
  overflowTriggerRef.current = overflowDay?.anchor ?? null;

  // Interactive drag-to-book date range state
  const [dragAnchor, setDragAnchor] = useState<Date | null>(null);
  const [dragHover, setDragHover] = useState<Date | null>(null);

  useEffect(() => {
    if (!dragAnchor) return;
    const handlePointerUp = () => {
      const start = dragAnchor;
      const end = dragHover ?? dragAnchor;
      setDragAnchor(null);
      setDragHover(null);
      const [lo, hi] = start.getTime() <= end.getTime() ? [start, end] : [end, start];
      if (!sameDay(lo, hi) && onQuickScheduleRange && canQuickSchedule) {
        onQuickScheduleRange(lo, hi);
      }
    };
    window.addEventListener('pointerup', handlePointerUp);
    return () => window.removeEventListener('pointerup', handlePointerUp);
  }, [dragAnchor, dragHover, onQuickScheduleRange, canQuickSchedule]);

  const dragRangeBounds = useMemo(() => {
    if (!dragAnchor) return null;
    const end = dragHover ?? dragAnchor;
    const [lo, hi] =
      dragAnchor.getTime() <= end.getTime() ? [dragAnchor, end] : [end, dragAnchor];
    return { startMs: lo.getTime(), endMs: hi.getTime() };
  }, [dragAnchor, dragHover]);

  const today = dayOnly(new Date());

  const calendarWeeks = useMemo(() => {
    const monthStart = new Date(focusedMonth.getFullYear(), focusedMonth.getMonth(), 1);
    const gridStart = startOfWeekSun(monthStart);
    const monthEnd = new Date(focusedMonth.getFullYear(), focusedMonth.getMonth() + 1, 0);
    const count = Math.ceil((monthStart.getDay() + monthEnd.getDate()) / 7);

    const weeks: Array<{
      weekKey: string;
      days: Date[];
      placements: WeekBarPlacement[];
      colCounts: number[];
      visibleBars: WeekBarPlacement[];
      maxTrackCount: number;
    }> = [];

    for (let w = 0; w < count; w++) {
      const wkStart = addDays(gridStart, w * 7);
      const days = Array.from({ length: 7 }, (_, c) => addDays(wkStart, c));
      const { placements, colCounts } = computeWeekPlacements(allSpans, wkStart);
      const visibleBars = placements.filter((p) => p.track < MAX_MONTH_TRACKS);
      const maxTrackCount = visibleBars.reduce((acc, p) => Math.max(acc, p.track + 1), 0);

      weeks.push({
        weekKey: dateKey(wkStart),
        days,
        placements,
        colCounts,
        visibleBars,
        maxTrackCount,
      });
    }

    return weeks;
  }, [focusedMonth, allSpans]);

  return (
    <div className="flex flex-col select-none">
      {/* 7-Column Weekday Header */}
      <div className="grid grid-cols-7 border-b border-separator-border bg-background-secondary-default/75">
        {WEEKDAYS_SHORT.map((dayName, idx) => (
          <div
            key={dayName}
            className={cx(
              'py-2.5 text-center text-[11px] font-semibold tracking-wider uppercase',
              idx === 0 || idx === 6 ? 'text-text-tertiary' : 'text-text-secondary',
            )}
          >
            {dayName}
          </div>
        ))}
      </div>

      {/* Month Rows */}
      <div className="flex flex-col divide-y divide-separator-border">
        {calendarWeeks.map((week) => {
          const hasOverflowCol = week.colCounts.some((c) => c > MAX_MONTH_TRACKS);
          const desktopMinHeight = Math.max(
            124,
            46 + week.maxTrackCount * 28 + (hasOverflowCol ? 22 : 12),
          );

          return (
            <div key={week.weekKey} className="relative">
              {/* Day Cell Grid */}
              <div className="grid grid-cols-7 divide-x divide-separator-border">
                {week.days.map((day, colIdx) => {
                  const inMonth =
                    day.getMonth() === focusedMonth.getMonth() &&
                    day.getFullYear() === focusedMonth.getFullYear();
                  const isToday = sameDay(day, today);
                  const isSelected = selectedDay ? sameDay(day, selectedDay) : false;
                  const isWeekend = colIdx === 0 || colIdx === 6;
                  const dayMs = day.getTime();
                  const inDragRange =
                    dragRangeBounds !== null &&
                    dayMs >= dragRangeBounds.startMs &&
                    dayMs <= dragRangeBounds.endMs;

                  const dayLabel =
                    day.getDate() === 1
                      ? `${new Intl.DateTimeFormat('en-US', { month: 'short' }).format(day)} 1`
                      : String(day.getDate());

                  const activeTodaySpans = week.placements
                    .filter((p) => colIdx >= p.startCol && colIdx <= p.endCol)
                    .map((p) => p.flight);

                  const colOverflow = week.placements.filter(
                    (p) =>
                      colIdx >= p.startCol && colIdx <= p.endCol && p.track >= MAX_MONTH_TRACKS,
                  );

                  return (
                    <div
                      key={dateKey(day)}
                      onPointerDown={(e) => {
                        if (e.button !== 0 || !canQuickSchedule || !onQuickScheduleRange) return;
                        setDragAnchor(day);
                        setDragHover(day);
                      }}
                      onPointerEnter={() => {
                        if (dragAnchor) setDragHover(day);
                      }}
                      onClick={() => onSelectDay(day)}
                      style={{ minHeight: `${desktopMinHeight}px` }}
                      className={cx(
                        'group relative flex cursor-pointer flex-col justify-between p-1.5 transition-colors sm:p-2',
                        inDragRange
                          ? 'bg-accent-500/12 ring-1 ring-inset ring-accent-500/50'
                          : isSelected
                            ? 'bg-accent-500/[0.06] ring-1 ring-inset ring-accent-500/45'
                            : !inMonth
                              ? 'bg-background-secondary-default/40'
                              : isWeekend
                                ? 'bg-background-secondary-default/18 hover:bg-background-secondary-default/45'
                                : 'bg-background-primary-default hover:bg-background-secondary-default/40',
                      )}
                    >
                      <div className="flex items-center justify-between gap-1">
                        {canQuickSchedule ? (
                          <button
                            type="button"
                            title={`Book flight starting ${day.toLocaleDateString()}`}
                            aria-label={`Schedule campaign on ${dayLabel}`}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onQuickScheduleDay(day);
                            }}
                            className="hidden size-5 cursor-pointer items-center justify-center rounded-md text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100 hover:bg-background-inner-default hover:text-text-primary sm:inline-flex"
                          >
                            <RiAddLine className="size-3.5" aria-hidden />
                          </button>
                        ) : (
                          <span aria-hidden />
                        )}

                        <span
                          className={cx(
                            'inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-caption-1-medium whitespace-nowrap tabular-nums transition-colors',
                            isToday
                              ? 'bg-accent-500 font-semibold text-white shadow-xs'
                              : isSelected
                                ? 'bg-accent-500/15 font-semibold text-accent-600 dark:text-accent-300'
                                : inMonth
                                  ? 'text-text-primary'
                                  : 'text-text-tertiary/70',
                          )}
                        >
                          {dayLabel}
                        </span>
                      </div>

                      {/* Overflow "+N more" button */}
                      {colOverflow.length > 0 && (
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOverflowDay({
                              day,
                              flights: activeTodaySpans,
                              anchor: e.currentTarget,
                            });
                          }}
                          className="relative z-20 mt-auto hidden cursor-pointer rounded-md px-1.5 py-0.5 text-start text-[11px] font-semibold text-text-secondary transition-colors hover:bg-background-secondary-default hover:text-text-primary sm:inline-flex"
                        >
                          +{colOverflow.length} more
                        </button>
                      )}

                      {/* Compact color dots on narrow mobile (< sm) */}
                      <div className="mt-1 flex flex-wrap justify-center gap-0.5 sm:hidden">
                        {activeTodaySpans.slice(0, 3).map((s) => (
                          <span
                            key={s.event.schedule_id}
                            className="h-1.5 w-2.5 rounded-full"
                            style={{ backgroundColor: channelEventVisual(s.event.channel).accentHex }}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Continuous Multi-Day Spanning Flight Ribbons */}
              <div className="pointer-events-none absolute inset-x-0 top-9 hidden sm:block">
                {week.visibleBars.map((pl) => {
                  const evt = pl.flight.event;
                  const range = formatFlightRange(pl.flight.startDay, pl.flight.endDay);
                  const vis = channelEventVisual(evt.channel);
                  const colSpan = pl.endCol - pl.startCol + 1;
                  const leftPct = (pl.startCol / 7) * 100;
                  const widthPct = (colSpan / 7) * 100;
                  const isCollision = conflictIds?.has(evt.schedule_id) ?? false;
                  const isHighlighted = highlightedCampaignId === evt.campaign_id;

                  return (
                    <button
                      key={`${evt.schedule_id}-${pl.startCol}`}
                      type="button"
                      title={`${evt.title} (${evt.channel} v${evt.version_no}) · ${range.label}`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onFlightClick(pl.flight, e.currentTarget);
                      }}
                      style={{
                        left: `calc(${leftPct}% + ${pl.clippedLeft ? 0 : 4}px)`,
                        width: `calc(${widthPct}% - ${(pl.clippedLeft ? 0 : 4) + (pl.clippedRight ? 0 : 4)}px)`,
                        top: `${pl.track * 28}px`,
                        borderLeftColor: !pl.clippedLeft ? vis.accentHex : undefined,
                      }}
                      className={cx(
                        'pointer-events-auto absolute flex h-[24px] cursor-pointer items-center justify-between gap-2 px-2 text-start shadow-2xs transition-all hover:brightness-95 dark:hover:brightness-110',
                        !pl.clippedLeft ? 'rounded-s-lg border-s-[3px]' : 'ps-2.5',
                        !pl.clippedRight && 'rounded-e-lg',
                        vis.bg,
                        vis.title,
                        isCollision && 'ring-1 ring-status-rose-text/70',
                        isHighlighted && 'ring-2 ring-accent-500 shadow-card',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        {isCollision ? (
                          <RiAlertLine className="size-3 shrink-0 text-status-rose-text" aria-hidden />
                        ) : (
                          !pl.clippedLeft && (
                            <span
                              className="size-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: vis.accentHex }}
                              aria-hidden
                            />
                          )
                        )}
                        <span className="truncate text-[11.5px] font-semibold tracking-tight">
                          {colSpan >= 2 ? `${evt.channel} · ${evt.title}` : evt.title}
                        </span>
                      </span>

                      {colSpan >= 2 && (
                        <span
                          className={cx(
                            'hidden shrink-0 items-center gap-1 text-[10px] font-semibold tabular-nums md:inline-flex',
                            vis.time,
                          )}
                        >
                          {pl.flight.budget > 0 && colSpan >= 3
                            ? `${formatMoney(pl.flight.budget)} · `
                            : ''}
                          {range.days}d
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Day Overflow Popover */}
      {overflowDay && (
        <Popover
          triggerRef={overflowTriggerRef}
          isOpen
          onOpenChange={(open) => {
            if (!open) setOverflowDay(null);
          }}
          placement="bottom start"
          offset={6}
          className="z-50 w-72 rounded-2xl border border-separator-border bg-background-primary-default p-3 shadow-waitlist outline-none"
        >
          <Dialog aria-label="All flights on date" className="flex flex-col gap-2 outline-none">
            <div className="flex items-center justify-between border-b border-separator-border pb-1.5">
              <span className="text-body-2-semibold text-text-primary">
                {new Intl.DateTimeFormat('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                }).format(overflowDay.day)}
              </span>
              <span className="text-caption-1-medium text-text-tertiary tabular-nums">
                {overflowDay.flights.length} flights
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              {overflowDay.flights.map((fl) => {
                const vis = channelEventVisual(fl.event.channel);
                return (
                  <button
                    key={fl.event.schedule_id}
                    type="button"
                    onClick={(e) => {
                      const anchor = e.currentTarget;
                      setOverflowDay(null);
                      onFlightClick(fl, anchor);
                    }}
                    className={cx(
                      'flex cursor-pointer items-center justify-between gap-2 rounded-lg border-s-[3px] px-2.5 py-1.5 text-start transition-colors hover:brightness-95',
                      vis.bg,
                      vis.title,
                    )}
                    style={{ borderLeftColor: vis.accentHex }}
                  >
                    <span className="truncate text-caption-1-semibold">{fl.event.title}</span>
                    <span className="shrink-0 text-[11px] font-medium tabular-nums">
                      {fl.event.channel}
                    </span>
                  </button>
                );
              })}
            </div>
          </Dialog>
        </Popover>
      )}
    </div>
  );
}
