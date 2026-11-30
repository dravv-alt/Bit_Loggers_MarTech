import { useEffect, useRef } from 'react';
import { Dialog, Popover } from 'react-aria-components';
import {
  RiAlertLine,
  RiArrowRightUpLine,
  RiCalendarCheckLine,
  RiCloseLine,
  RiDeleteBinLine,
  RiEditLine,
  RiLayoutRowLine,
  RiShieldCheckLine,
} from '@remixicon/react';
import { Badge } from '@/components/base/badges/badge';
import { Chip } from '@/components/base/badges/chip';
import { StatusDot } from '@/components/base/badges/status-dot';
import { Button } from '@/components/base/buttons/button';
import { channelChipColor, formatMoney } from '../workspaceApi';
import { channelEventVisual, formatFlightRange, type FlightSpan } from './calendarTypes';

export function FlightPopoverCard({
  flight,
  anchorEl,
  conflictsWith = [],
  canModify = false,
  onClose,
  onInspectCampaign,
  onViewTimeline,
  onEditFlight,
  onShiftFlight,
  onResolveConflict,
  onUnscheduleFlight,
}: {
  flight: FlightSpan | null;
  anchorEl: HTMLElement | null;
  conflictsWith?: FlightSpan[];
  canModify?: boolean;
  onClose: () => void;
  onInspectCampaign: (campaignId: string) => void;
  onViewTimeline: () => void;
  onEditFlight?: (flight: FlightSpan) => void;
  onShiftFlight?: (flight: FlightSpan, deltaDays: number) => void;
  onResolveConflict?: (blocker: FlightSpan, target: FlightSpan) => void;
  onUnscheduleFlight?: (flight: FlightSpan) => void;
}) {
  const triggerRef = useRef<HTMLElement | null>(anchorEl);
  triggerRef.current = anchorEl;

  useEffect(() => {
    if (!flight) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flight, onClose]);

  if (!flight || !anchorEl) return null;

  const { event, campaign, budget, dailyPace } = flight;
  const visual = channelEventVisual(event.channel);
  const { label, days } = formatFlightRange(flight.startDay, flight.endDay);
  const roi = campaign?.current_version?.kpi_projected?.roi;
  const cvr = campaign?.current_version?.kpi_projected?.conversionRate;
  const hasCollision = conflictsWith.length > 0;

  return (
    <Popover
      triggerRef={triggerRef}
      isOpen={Boolean(flight && anchorEl)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      placement="bottom start"
      offset={8}
      className="z-50 w-[352px] max-w-[calc(100vw-24px)] rounded-2xl border border-separator-border bg-background-primary-default p-4 shadow-waitlist outline-none"
    >
      <Dialog aria-label={`${event.title} flight details`} className="flex flex-col gap-3.5 outline-none">
        {/* Top Accent Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="h-5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: visual.accentHex }}
              aria-hidden
            />
            <Chip variant="caption" color={channelChipColor(event.channel)}>
              {event.channel}
            </Chip>
            <Badge color="neutral">v{event.version_no} locked</Badge>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close popover"
            className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-text-tertiary transition-colors hover:bg-background-secondary-default hover:text-text-primary"
          >
            <RiCloseLine className="size-4" aria-hidden />
          </button>
        </div>

        {/* Title & Dates */}
        <div className="flex flex-col gap-1">
          <h3 className="text-headline-semibold text-text-primary">{event.title}</h3>
          <div className="flex flex-wrap items-center gap-2 text-body-2-medium text-text-secondary tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <RiCalendarCheckLine className="size-3.5 text-foreground-icon-secondary" aria-hidden />
              {label}
            </span>
            <span className="rounded-md bg-background-secondary-default px-1.5 py-0.5 text-caption-1-semibold text-text-secondary">
              {days}d flight
            </span>
            <span className="inline-flex items-center gap-1 text-caption-1-medium text-text-secondary">
              <StatusDot color={hasCollision ? 'rose' : 'green'} />
              {event.status}
            </span>
          </div>
        </div>

        {/* Projected Brief Metrics & Daily Pace */}
        {(budget > 0 || roi !== undefined) && (
          <div className="grid grid-cols-4 gap-2 rounded-xl bg-background-secondary-default p-2.5">
            <div>
              <span className="block text-[11px] text-text-tertiary">Budget</span>
              <span className="text-body-2-semibold text-text-primary tabular-nums">
                {budget > 0 ? formatMoney(budget) : '—'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-text-tertiary">Daily</span>
              <span className="text-body-2-semibold text-text-primary tabular-nums">
                {dailyPace > 0 ? formatMoney(dailyPace) : '—'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-text-tertiary">Proj ROI</span>
              <span className="text-body-2-semibold text-text-primary tabular-nums">
                {roi !== undefined ? `${roi.toFixed(1)}x` : '—'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-text-tertiary">Proj CVR</span>
              <span className="text-body-2-semibold text-text-primary tabular-nums">
                {cvr !== undefined ? `${cvr.toFixed(1)}%` : '—'}
              </span>
            </div>
          </div>
        )}

        {/* Conflict Verification / Shift Bar */}
        <div
          className={`flex flex-col gap-2 rounded-xl border px-3 py-2.5 text-caption-1-medium ${
            hasCollision
              ? 'border-status-rose-text/30 bg-status-rose-background/50 text-status-rose-text'
              : 'border-separator-border bg-background-secondary-default/60 text-text-secondary'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {hasCollision ? (
                <RiAlertLine className="size-4 shrink-0 text-status-rose-text" aria-hidden />
              ) : (
                <RiShieldCheckLine className="size-4 shrink-0 text-status-lime-text" aria-hidden />
              )}
              <span>
                {hasCollision
                  ? `Overlaps "${conflictsWith[0].event.title}"`
                  : `0 overlaps on ${event.channel} lane`}
              </span>
            </div>

            {canModify && onShiftFlight && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Shift window 1 day earlier"
                  onClick={() => {
                    onClose();
                    onShiftFlight(flight, -1);
                  }}
                  className="cursor-pointer rounded border border-border-button-default bg-background-primary-default px-1.5 py-0.5 text-[11px] font-semibold text-text-primary hover:bg-background-tertiary-default"
                >
                  -1d
                </button>
                <button
                  type="button"
                  title="Shift window 1 day later"
                  onClick={() => {
                    onClose();
                    onShiftFlight(flight, 1);
                  }}
                  className="cursor-pointer rounded border border-border-button-default bg-background-primary-default px-1.5 py-0.5 text-[11px] font-semibold text-text-primary hover:bg-background-tertiary-default"
                >
                  +1d
                </button>
              </div>
            )}
          </div>

          {hasCollision && canModify && onResolveConflict && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onResolveConflict(conflictsWith[0], flight);
              }}
              className="self-start cursor-pointer text-[11px] font-semibold underline underline-offset-2 hover:opacity-80"
            >
              Auto-shift past &ldquo;{conflictsWith[0].event.title}&rdquo; →
            </button>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator-border pt-2.5">
          <div className="flex items-center gap-1.5">
            {canModify && onEditFlight && (
              <Button
                size="small"
                variant="secondary"
                leadingIcon={RiEditLine}
                onClick={() => {
                  onClose();
                  onEditFlight(flight);
                }}
              >
                Edit window
              </Button>
            )}
            {canModify && onUnscheduleFlight && (
              <Button
                size="small"
                variant="ghost"
                aria-label="Release flight window"
                title="Release window back to Approved"
                leadingIcon={RiDeleteBinLine}
                onClick={() => {
                  onClose();
                  onUnscheduleFlight(flight);
                }}
              >
                Release
              </Button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              size="small"
              variant="secondary"
              leadingIcon={RiLayoutRowLine}
              onClick={() => {
                onClose();
                onViewTimeline();
              }}
            >
              Timeline
            </Button>
            <Button
              size="small"
              variant="primary"
              trailingIcon={RiArrowRightUpLine}
              onClick={() => {
                onClose();
                onInspectCampaign(event.campaign_id);
              }}
            >
              Brief
            </Button>
          </div>
        </div>
      </Dialog>
    </Popover>
  );
}
