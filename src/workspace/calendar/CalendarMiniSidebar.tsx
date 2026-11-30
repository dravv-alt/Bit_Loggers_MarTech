import { useMemo, useState } from 'react';
import {
  RiAddLine,
  RiAlertLine,
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiCalendarCheckLine,
  RiCheckLine,
  RiCloseLine,
  RiShieldCheckLine,
} from '@remixicon/react';
import { Badge } from '@/components/base/badges/badge';
import { Button } from '@/components/base/buttons/button';
import { cx } from '@/utils/cx';
import { evaluateCampaignCapabilities } from '../stateMachine';
import type { Campaign, WorkspaceUser } from '../types';
import { formatMoney } from '../workspaceApi';
import {
  addDays,
  CALENDAR_CHANNELS,
  channelEventVisual,
  dateKey,
  dayOnly,
  sameDay,
  WEEKDAYS_SHORT,
  type FlightSpan,
} from './calendarTypes';

export function CalendarMiniSidebar({
  focusedMonth,
  selectedDay,
  allSpans,
  collisionCount = 0,
  visibleChannels,
  campaigns,
  currentUser,
  onSelectDay,
  onClearSelectedDay,
  onFlightClick,
  onToggleChannel,
  onResetChannels,
  onQuickSchedule,
  onQuickScheduleDay,
}: {
  focusedMonth: Date;
  selectedDay: Date | null;
  allSpans: FlightSpan[];
  collisionCount?: number;
  visibleChannels: Set<string>;
  campaigns: Campaign[];
  currentUser: WorkspaceUser;
  onSelectDay: (day: Date) => void;
  onClearSelectedDay?: () => void;
  onFlightClick?: (flight: FlightSpan, el: HTMLElement) => void;
  onToggleChannel: (channel: string) => void;
  onResetChannels: () => void;
  onQuickSchedule: (campaign: Campaign, startDay?: Date | null) => void;
  onQuickScheduleDay?: (day: Date) => void;
}) {
  const [miniMonthOffset, setMiniMonthOffset] = useState(0);

  const miniMonth = useMemo(() => {
    return new Date(focusedMonth.getFullYear(), focusedMonth.getMonth() + miniMonthOffset, 1);
  }, [focusedMonth, miniMonthOffset]);

  const focusedKey = `${focusedMonth.getFullYear()}-${focusedMonth.getMonth()}`;
  const [lastFocusedKey, setLastFocusedKey] = useState(focusedKey);
  if (focusedKey !== lastFocusedKey) {
    setLastFocusedKey(focusedKey);
    if (miniMonthOffset !== 0) setMiniMonthOffset(0);
  }

  const miniDays = useMemo(() => {
    const first = new Date(miniMonth.getFullYear(), miniMonth.getMonth(), 1);
    const gridStart = addDays(first, -first.getDay());
    return Array.from({ length: 42 }, (_, idx) => addDays(gridStart, idx));
  }, [miniMonth]);

  const today = dayOnly(new Date());
  const miniTitle = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: 'numeric',
  }).format(miniMonth);

  const channelStats = useMemo(() => {
    const map: Record<string, { count: number; budget: number }> = {};
    for (const sp of allSpans) {
      const ch = sp.event.channel;
      const cur = map[ch] ?? { count: 0, budget: 0 };
      map[ch] = { count: cur.count + 1, budget: cur.budget + sp.budget };
    }
    return map;
  }, [allSpans]);

  const selectedDayFlights = useMemo(() => {
    if (!selectedDay) return [];
    const t = selectedDay.getTime();
    return allSpans.filter((sp) => t >= sp.startDay.getTime() && t <= sp.endDay.getTime());
  }, [selectedDay, allSpans]);

  const schedulableQueue = useMemo(() => {
    return campaigns.filter((c) => {
      const caps = evaluateCampaignCapabilities(c, currentUser);
      return caps.canSchedule && caps.stage === 'Approved';
    });
  }, [campaigns, currentUser]);

  const allSelected = visibleChannels.size === CALENDAR_CHANNELS.length;

  return (
    <aside className="flex flex-col gap-3.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5 shadow-card">
      {/* Interactive Mini-Month Navigator */}
      <div className="flex flex-col gap-2 rounded-xl border border-separator-border bg-background-inner-default p-3">
        <div className="flex items-center justify-between">
          <span className="text-body-2-semibold text-text-primary tabular-nums">{miniTitle}</span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              aria-label="Previous mini month"
              onClick={() => setMiniMonthOffset((v) => v - 1)}
              className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-background-secondary-default hover:text-text-primary"
            >
              <RiArrowLeftSLine className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              aria-label="Next mini month"
              onClick={() => setMiniMonthOffset((v) => v + 1)}
              className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-background-secondary-default hover:text-text-primary"
            >
              <RiArrowRightSLine className="size-4" aria-hidden />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-0.5 text-center">
          {WEEKDAYS_SHORT.map((w) => (
            <span key={w} className="py-1 text-[10.5px] font-medium text-text-tertiary">
              {w.slice(0, 2)}
            </span>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-0.5">
          {miniDays.map((day) => {
            const inMiniMonth =
              day.getMonth() === miniMonth.getMonth() &&
              day.getFullYear() === miniMonth.getFullYear();
            const isToday = sameDay(day, today);
            const isSelected = selectedDay ? sameDay(day, selectedDay) : false;
            const t = day.getTime();
            const dayFlights = allSpans.filter(
              (sp) => t >= sp.startDay.getTime() && t <= sp.endDay.getTime(),
            );

            return (
              <button
                key={dateKey(day)}
                type="button"
                onClick={() => onSelectDay(day)}
                className={cx(
                  'relative flex h-8 cursor-pointer flex-col items-center justify-center rounded-lg text-[12px] transition-colors tabular-nums',
                  isToday && !isSelected && 'bg-accent-500 font-semibold text-white',
                  isSelected &&
                    'bg-accent-500/15 font-semibold text-accent-600 ring-1 ring-accent-500/60 dark:text-accent-300',
                  !isToday &&
                    !isSelected &&
                    inMiniMonth &&
                    'text-text-primary hover:bg-background-secondary-default',
                  !isToday &&
                    !isSelected &&
                    !inMiniMonth &&
                    'text-text-tertiary/60 hover:bg-background-secondary-default/50',
                )}
              >
                <span className="leading-none">{day.getDate()}</span>
                {dayFlights.length > 0 && (
                  <span className="mt-0.5 flex items-center gap-0.5" aria-hidden>
                    {dayFlights.slice(0, 3).map((fl) => (
                      <span
                        key={fl.event.schedule_id}
                        className="size-1 rounded-full"
                        style={{
                          backgroundColor:
                            isToday && !isSelected
                              ? 'white'
                              : channelEventVisual(fl.event.channel).accentHex,
                        }}
                      />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Day Drilldown Card (Replaces Repetitive Bottom Table) */}
      {selectedDay && (
        <div className="flex flex-col gap-2 rounded-xl border border-accent-500/30 bg-background-inner-default p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-caption-1-semibold text-text-primary">
              {new Intl.DateTimeFormat('en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
              }).format(selectedDay)}
            </span>
            {onClearSelectedDay && (
              <button
                type="button"
                aria-label="Clear selected date"
                onClick={onClearSelectedDay}
                className="flex size-5 cursor-pointer items-center justify-center rounded text-text-tertiary hover:bg-background-secondary-default hover:text-text-primary"
              >
                <RiCloseLine className="size-3.5" aria-hidden />
              </button>
            )}
          </div>

          {selectedDayFlights.length === 0 ? (
            <p className="text-[11.5px] text-text-tertiary">
              Channel runway is clear on this date.
            </p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {selectedDayFlights.map((fl) => {
                const vis = channelEventVisual(fl.event.channel);
                return (
                  <button
                    key={fl.event.schedule_id}
                    type="button"
                    onClick={(e) => onFlightClick?.(fl, e.currentTarget)}
                    style={{ borderLeftColor: vis.accentHex }}
                    className={cx(
                      'flex cursor-pointer items-center justify-between gap-2 rounded-lg border-s-[3px] px-2.5 py-1.5 text-start transition-all hover:brightness-95',
                      vis.bg,
                      vis.title,
                    )}
                  >
                    <span className="truncate text-[11.5px] font-semibold">
                      {fl.event.title}
                    </span>
                    <span className="shrink-0 text-[10px] font-semibold opacity-80">
                      {fl.event.channel}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {onQuickScheduleDay && (
            <Button
              size="xs"
              variant="secondary"
              leadingIcon={RiAddLine}
              className="w-full justify-center"
              onClick={() => onQuickScheduleDay(selectedDay)}
            >
              Schedule on{' '}
              {new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(
                selectedDay,
              )}
            </Button>
          )}
        </div>
      )}

      {/* Channel Lanes Filter List (Apple Calendar Sidebar Style) */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold tracking-wider text-text-tertiary uppercase">
            Channel lanes
          </span>
          {!allSelected && (
            <button
              type="button"
              onClick={onResetChannels}
              className="cursor-pointer text-caption-1-medium text-accent-600 hover:underline dark:text-accent-400"
            >
              Show all
            </button>
          )}
        </div>

        <div className="flex flex-col gap-1">
          {CALENDAR_CHANNELS.map((channel) => {
            const active = visibleChannels.has(channel);
            const vis = channelEventVisual(channel);
            const stat = channelStats[channel] ?? { count: 0, budget: 0 };
            return (
              <button
                key={channel}
                type="button"
                onClick={() => onToggleChannel(channel)}
                aria-pressed={active}
                className={cx(
                  'flex cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-start transition-colors',
                  active
                    ? 'bg-background-inner-default text-text-primary shadow-2xs'
                    : 'text-text-tertiary hover:bg-background-inner-default/60 hover:text-text-secondary',
                )}
              >
                <span className="flex items-center gap-2.5">
                  <span
                    className={cx(
                      'flex size-4 items-center justify-center rounded-md border transition-colors',
                      active
                        ? 'border-transparent text-white'
                        : 'border-border-button-default bg-transparent',
                    )}
                    style={active ? { backgroundColor: vis.accentHex } : undefined}
                    aria-hidden
                  >
                    {active && <RiCheckLine className="size-3" />}
                  </span>
                  <span className="text-body-2-medium">{channel}</span>
                </span>
                <span className="flex items-center gap-1.5 text-[11px] tabular-nums">
                  {stat.budget > 0 && (
                    <span className="text-text-tertiary">{formatMoney(stat.budget)}</span>
                  )}
                  <span className="rounded-md bg-background-secondary-default px-1.5 py-0.5 font-semibold text-text-secondary">
                    {stat.count}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Approved & Ready to Schedule Queue */}
      <div className="flex flex-col gap-2 border-t border-separator-border pt-3">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold tracking-wider text-text-tertiary uppercase">
            Ready to schedule
          </span>
          <Badge color="neutral" className="tabular-nums">
            {schedulableQueue.length}
          </Badge>
        </div>

        {schedulableQueue.length === 0 ? (
          <div className="rounded-xl border border-dashed border-separator-border px-3 py-2.5 text-caption-1-regular text-text-tertiary">
            Approved briefs awaiting a channel slot appear here.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {schedulableQueue.map((camp) => {
              const vis = channelEventVisual(camp.channel);
              return (
                <div
                  key={camp.campaign_id}
                  className="flex flex-col gap-2 rounded-xl border border-border-button-default bg-background-inner-default p-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: vis.accentHex }}
                        aria-hidden
                      />
                      <span className="text-[11px] font-semibold text-text-secondary">
                        {camp.channel} · v{camp.current_version?.version_no ?? 1}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-caption-1-semibold text-text-primary">
                      {camp.title}
                    </p>
                    <p className="text-[11px] text-text-tertiary tabular-nums">
                      {formatMoney(Number(camp.current_version?.budget ?? camp.budget ?? 0))} approved
                    </p>
                  </div>
                  <Button
                    size="xs"
                    variant="secondary"
                    leadingIcon={RiAddLine}
                    className="w-full justify-center"
                    onClick={() => onQuickSchedule(camp, selectedDay)}
                  >
                    {selectedDay
                      ? `Place ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(selectedDay)}`
                      : 'Place on calendar'}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Overlap Guard Footer Health Pill */}
      <div className="mt-auto flex items-center gap-2 rounded-xl border border-separator-border bg-background-inner-default px-3 py-2.5">
        {collisionCount > 0 ? (
          <RiAlertLine className="size-4 shrink-0 text-status-rose-text" aria-hidden />
        ) : (
          <RiCalendarCheckLine className="size-4 shrink-0 text-status-lime-text" aria-hidden />
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-1 text-caption-1-semibold text-text-primary">
            <span>{collisionCount > 0 ? 'Collision detected' : 'Overlap guard active'}</span>
            {collisionCount === 0 && (
              <RiShieldCheckLine className="size-3.5 text-status-lime-text" aria-hidden />
            )}
          </div>
          <p className="truncate text-[11px] text-text-tertiary tabular-nums">
            {collisionCount > 0
              ? `${collisionCount} overlapping slot${collisionCount === 1 ? '' : 's'}`
              : `${allSpans.length} conflict-free window${allSpans.length === 1 ? '' : 's'} locked`}
          </p>
        </div>
      </div>
    </aside>
  );
}
