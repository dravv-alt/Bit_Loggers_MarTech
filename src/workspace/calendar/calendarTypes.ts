import { CalendarDate, getLocalTimeZone } from '@internationalized/date';
import { isScheduleActive } from '../stateMachine';
import type { Campaign, ScheduleEvent } from '../types';

export type CalendarViewMode = 'month' | 'week' | 'timeline' | 'agenda';

export const CALENDAR_CHANNELS = [
  'Search',
  'Social',
  'Email',
  'Display',
  'Video',
  'Influencer',
] as const;

export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const MAX_MONTH_TRACKS = 3;

export interface FlightSpan {
  event: ScheduleEvent;
  campaign?: Campaign;
  startDay: Date;
  endDay: Date;
  spanDays: number;
  budget: number;
  dailyPace: number;
}

export interface WeekBarPlacement {
  flight: FlightSpan;
  startCol: number;
  endCol: number;
  track: number;
  clippedLeft: boolean;
  clippedRight: boolean;
}

export interface TimelineBarPlacement {
  flight: FlightSpan;
  startOffset: number;
  endOffset: number;
  subTrack: number;
  clippedLeft: boolean;
  clippedRight: boolean;
}

export interface ChannelEventVisual {
  bg: string;
  title: string;
  time: string;
  accentHex: string;
  ring: string;
}

/**
 * Uses BoardUI theme `--color-calendar-event-*` tokens paired with the
 * Analytics card channel colors (`--color-chart-6` Search Blue, `chart-2`
 * Social Lime, `chart-5` Email Purple, `chart-3` Display Pink, emerald Video).
 */
export function channelEventVisual(channel: string): ChannelEventVisual {
  switch (channel.trim().toLowerCase()) {
    case 'search':
      return {
        bg: 'bg-[var(--color-calendar-event-blue-background)]',
        title: 'text-[var(--color-calendar-event-blue-title)]',
        time: 'text-[var(--color-calendar-event-blue-time)]',
        accentHex: 'var(--color-chart-6)',
        ring: 'border-[var(--color-chart-6)]/35',
      };
    case 'social':
      return {
        bg: 'bg-[var(--color-calendar-event-lime-background)]',
        title: 'text-[var(--color-calendar-event-lime-title)]',
        time: 'text-[var(--color-calendar-event-lime-time)]',
        accentHex: 'var(--color-chart-2)',
        ring: 'border-[var(--color-chart-2)]/40',
      };
    case 'email':
      return {
        bg: 'bg-[var(--color-calendar-event-purple-background)]',
        title: 'text-[var(--color-calendar-event-purple-title)]',
        time: 'text-[var(--color-calendar-event-purple-time)]',
        accentHex: 'var(--color-chart-5)',
        ring: 'border-[var(--color-chart-5)]/35',
      };
    case 'display':
      return {
        bg: 'bg-[var(--color-calendar-event-pink-background)]',
        title: 'text-[var(--color-calendar-event-pink-title)]',
        time: 'text-[var(--color-calendar-event-pink-time)]',
        accentHex: 'var(--color-chart-3)',
        ring: 'border-[var(--color-chart-3)]/35',
      };
    case 'influencer':
      return {
        bg: 'bg-[var(--color-calendar-event-purple-background)]',
        title: 'text-[var(--color-calendar-event-purple-title)]',
        time: 'text-[var(--color-calendar-event-purple-time)]',
        accentHex: 'var(--color-chart-4)',
        ring: 'border-[var(--color-chart-4)]/35',
      };
    default:
      return {
        bg: 'bg-[var(--color-calendar-event-emerald-background)]',
        title: 'text-[var(--color-calendar-event-emerald-title)]',
        time: 'text-[var(--color-calendar-event-emerald-time)]',
        accentHex: 'var(--color-emerald-500)',
        ring: 'border-[var(--color-emerald-500)]/35',
      };
  }
}

export function dayOnly(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function startOfWeekSun(d: Date): Date {
  const clean = dayOnly(d);
  return addDays(clean, -clean.getDay());
}

export function diffDays(later: Date, earlier: Date): number {
  const ms = dayOnly(later).getTime() - dayOnly(earlier).getTime();
  return Math.round(ms / 86400000);
}

export function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function toCalendarDate(d: Date): CalendarDate {
  return new CalendarDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

export function fromCalendarDate(cd: CalendarDate): Date {
  return dayOnly(cd.toDate(getLocalTimeZone()));
}

export function monthOverlaps(monthFirst: Date, startDay: Date, endDay: Date): boolean {
  const monthEnd = new Date(monthFirst.getFullYear(), monthFirst.getMonth() + 1, 0);
  return endDay.getTime() >= monthFirst.getTime() && startDay.getTime() <= monthEnd.getTime();
}

export function formatFlightRange(startDay: Date, endDay: Date): { label: string; days: number } {
  const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
  const days = Math.max(1, diffDays(endDay, startDay) + 1);
  return {
    label: sameDay(startDay, endDay)
      ? fmt.format(startDay)
      : `${fmt.format(startDay)} – ${fmt.format(endDay)}`,
    days,
  };
}

export function parseFlightSpans(
  events: ScheduleEvent[],
  campaigns: Campaign[],
): FlightSpan[] {
  const campaignMap = new Map(campaigns.map((c) => [c.campaign_id, c]));
  const fallbackNow = dayOnly(new Date());

  const activeEvents = events.filter((ev) => isScheduleActive(ev));

  const spans = activeEvents.map((event) => {
    const sRaw = new Date(event.starts_at);
    const eRaw = new Date(event.ends_at);
    const startDay = Number.isNaN(sRaw.getTime()) ? fallbackNow : dayOnly(sRaw);
    const rawEnd = Number.isNaN(eRaw.getTime()) ? addDays(startDay, 4) : dayOnly(eRaw);
    const endDay = rawEnd.getTime() < startDay.getTime() ? startDay : rawEnd;
    const spanDays = Math.max(1, diffDays(endDay, startDay) + 1);
    const campaign = campaignMap.get(event.campaign_id);
    const budget = Number(campaign?.current_version?.budget ?? campaign?.budget ?? 0);

    return {
      event,
      campaign,
      startDay,
      endDay,
      spanDays,
      budget,
      dailyPace: budget > 0 ? budget / spanDays : 0,
    };
  });

  spans.sort((a, b) => {
    const cmp = a.startDay.getTime() - b.startDay.getTime();
    return cmp !== 0 ? cmp : b.spanDays - a.spanDays;
  });

  return spans;
}

export function findFlightCollisions(spans: FlightSpan[]): {
  pairs: Array<{ a: FlightSpan; b: FlightSpan }>;
  byScheduleId: Map<string, FlightSpan[]>;
} {
  const pairs: Array<{ a: FlightSpan; b: FlightSpan }> = [];
  const byScheduleId = new Map<string, FlightSpan[]>();

  for (let i = 0; i < spans.length; i++) {
    for (let j = i + 1; j < spans.length; j++) {
      const a = spans[i];
      const b = spans[j];
      if (
        a.event.channel.toLowerCase() === b.event.channel.toLowerCase() &&
        a.startDay.getTime() <= b.endDay.getTime() &&
        b.startDay.getTime() <= a.endDay.getTime()
      ) {
        pairs.push({ a, b });
        byScheduleId.set(a.event.schedule_id, [...(byScheduleId.get(a.event.schedule_id) ?? []), b]);
        byScheduleId.set(b.event.schedule_id, [...(byScheduleId.get(b.event.schedule_id) ?? []), a]);
      }
    }
  }

  return { pairs, byScheduleId };
}

/**
 * Finds the earliest conflict-free [startDay, endDay] slot for a given channel & duration.
 */
export function findNextOpenWindow(
  events: ScheduleEvent[],
  channel: string,
  durationDays: number,
  excludeCampaignId?: string,
  anchorDay?: Date,
): { startDay: Date; endDay: Date } {
  const safeDays = Math.max(1, durationDays);
  const startBase = dayOnly(anchorDay ?? addDays(new Date(), 1));
  const laneEvents = events
    .filter(
      (ev) =>
        isScheduleActive(ev) &&
        ev.channel.toLowerCase() === channel.toLowerCase() &&
        ev.campaign_id !== excludeCampaignId,
    )
    .map((ev) => ({
      start: dayOnly(new Date(ev.starts_at)).getTime(),
      end: dayOnly(new Date(ev.ends_at)).getTime(),
    }))
    .sort((a, b) => a.start - b.start);

  let candidate = startBase;
  for (let guard = 0; guard < 120; guard++) {
    const candidateStartMs = candidate.getTime();
    const candidateEnd = addDays(candidate, safeDays - 1);
    const candidateEndMs = candidateEnd.getTime();
    const hit = laneEvents.find((b) => b.start <= candidateEndMs && b.end >= candidateStartMs);
    if (!hit) {
      return { startDay: candidate, endDay: candidateEnd };
    }
    candidate = addDays(new Date(hit.end), 1);
  }
  return { startDay: startBase, endDay: addDays(startBase, safeDays - 1) };
}

/**
 * Interval-packs overlapping multi-day spans into horizontal tracks across a 7-day week.
 */
export function computeWeekPlacements(
  allSpans: FlightSpan[],
  weekStart: Date,
): { placements: WeekBarPlacement[]; colCounts: number[] } {
  const weekEnd = addDays(weekStart, 6);
  const weekStartMs = weekStart.getTime();
  const weekEndMs = weekEnd.getTime();
  const colCounts = [0, 0, 0, 0, 0, 0, 0];

  const intersecting = allSpans
    .filter((f) => f.endDay.getTime() >= weekStartMs && f.startDay.getTime() <= weekEndMs)
    .map((f) => {
      const startCol = Math.max(0, Math.min(6, diffDays(f.startDay, weekStart)));
      const endCol = Math.max(0, Math.min(6, diffDays(f.endDay, weekStart)));
      for (let c = startCol; c <= endCol; c++) colCounts[c]++;
      return {
        flight: f,
        startCol,
        endCol,
        clippedLeft: f.startDay.getTime() < weekStartMs,
        clippedRight: f.endDay.getTime() > weekEndMs,
      };
    })
    .sort((a, b) => {
      const sc = a.startCol - b.startCol;
      return sc !== 0 ? sc : b.endCol - b.startCol - (a.endCol - a.startCol);
    });

  const trackEndCols: number[] = [];
  const placements: WeekBarPlacement[] = [];

  for (const seg of intersecting) {
    let track = trackEndCols.findIndex((lastCol) => lastCol < seg.startCol);
    if (track === -1) {
      track = trackEndCols.length;
      trackEndCols.push(seg.endCol);
    } else {
      trackEndCols[track] = seg.endCol;
    }
    placements.push({ ...seg, track });
  }

  return { placements, colCounts };
}

/**
 * Stacks overlapping or colliding flights inside a single timeline channel swimlane.
 */
export function computeTimelineLanePlacements(
  laneSpans: FlightSpan[],
  windowStart: Date,
  daysCount: number,
): { placements: TimelineBarPlacement[]; subTrackCount: number } {
  const windowEnd = addDays(windowStart, daysCount - 1);
  const sorted = [...laneSpans]
    .filter(
      (f) =>
        f.endDay.getTime() >= windowStart.getTime() &&
        f.startDay.getTime() <= windowEnd.getTime(),
    )
    .map((f) => {
      const startOffset = Math.max(0, diffDays(f.startDay, windowStart));
      const endOffset = Math.min(daysCount - 1, diffDays(f.endDay, windowStart));
      return {
        flight: f,
        startOffset,
        endOffset,
        clippedLeft: f.startDay.getTime() < windowStart.getTime(),
        clippedRight: f.endDay.getTime() > windowEnd.getTime(),
      };
    })
    .sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);

  const trackEnd: number[] = [];
  const placements: TimelineBarPlacement[] = [];

  for (const item of sorted) {
    let subTrack = trackEnd.findIndex((last) => last < item.startOffset);
    if (subTrack === -1) {
      subTrack = trackEnd.length;
      trackEnd.push(item.endOffset);
    } else {
      trackEnd[subTrack] = item.endOffset;
    }
    placements.push({ ...item, subTrack });
  }

  return { placements, subTrackCount: Math.max(1, trackEnd.length) };
}
