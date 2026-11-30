import { useEffect, useMemo, useState } from 'react';
import { getLocalTimeZone } from '@internationalized/date';
import {
  RiAlertLine,
  RiCalendarCheckLine,
  RiCalendarEventLine,
  RiShieldCheckLine,
  RiSparkling2Fill,
} from '@remixicon/react';
import { Badge } from '@/components/base/badges/badge';
import { Button } from '@/components/base/buttons/button';
import { CloseButton } from '@/components/base/buttons/close-button';
import { DateRangePicker, type DateRangeValue } from '@/components/base/date-picker/date-range-picker';
import { Select, SelectItem } from '@/components/base/select/select';
import { evaluateCampaignCapabilities, isScheduleActive } from '../stateMachine';
import type { Campaign, ScheduleEvent, WorkspaceUser } from '../types';
import { formatMoney, workspaceApi } from '../workspaceApi';
import {
  addDays,
  CALENDAR_CHANNELS,
  channelEventVisual,
  dayOnly,
  diffDays,
  findNextOpenWindow,
  formatFlightRange,
  fromCalendarDate,
  toCalendarDate,
} from './calendarTypes';

export function ScheduleFlightModal({
  isOpen,
  initialCampaign,
  initialStartDay,
  initialEndDay,
  initialChannel,
  campaigns,
  existingEvents,
  currentUser,
  onClose,
  onScheduled,
  onNotify,
}: {
  isOpen: boolean;
  initialCampaign: Campaign | null;
  initialStartDay: Date | null;
  initialEndDay?: Date | null;
  initialChannel?: string | null;
  campaigns: Campaign[];
  existingEvents: ScheduleEvent[];
  currentUser: WorkspaceUser;
  onClose: () => void;
  onScheduled: () => Promise<void>;
  onNotify: (title: string, description: string, status?: 'success' | 'error' | 'information') => void;
}) {
  const schedulableCampaigns = useMemo(
    () =>
      campaigns.filter((c) => {
        const caps = evaluateCampaignCapabilities(c, currentUser);
        return caps.canSchedule;
      }),
    [campaigns, currentUser],
  );

  const [campaignId, setCampaignId] = useState<string>('');
  const [channel, setChannel] = useState<string>('Display');
  const [range, setRange] = useState<DateRangeValue | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const prioritized =
      initialCampaign ??
      schedulableCampaigns.find((c) => c.status === 'Approved') ??
      schedulableCampaigns[0] ??
      null;
    const chosenId = prioritized?.campaign_id ?? '';
    const chosenChannel = initialChannel || prioritized?.channel || 'Display';
    setCampaignId(chosenId);
    setChannel(chosenChannel);

    const existingBooking = prioritized
      ? existingEvents.find((ev) => ev.campaign_id === prioritized.campaign_id && isScheduleActive(ev))
      : null;

    if (initialStartDay) {
      const s = dayOnly(initialStartDay);
      const e = initialEndDay && initialEndDay.getTime() >= s.getTime() ? dayOnly(initialEndDay) : addDays(s, 6);
      setRange({ start: toCalendarDate(s), end: toCalendarDate(e) });
    } else if (existingBooking) {
      const s = dayOnly(new Date(existingBooking.starts_at));
      const e = dayOnly(new Date(existingBooking.ends_at));
      setRange({
        start: toCalendarDate(s),
        end: toCalendarDate(e.getTime() >= s.getTime() ? e : addDays(s, 6)),
      });
    } else {
      const open = findNextOpenWindow(existingEvents, chosenChannel, 7, chosenId);
      setRange({ start: toCalendarDate(open.startDay), end: toCalendarDate(open.endDay) });
    }
  }, [isOpen, initialCampaign, initialStartDay, initialEndDay, initialChannel, schedulableCampaigns, existingEvents]);

  const selectedCampaign = schedulableCampaigns.find((c) => c.campaign_id === campaignId) ?? null;
  const isRescheduling = selectedCampaign?.status === 'Scheduled';

  const startDateObj = range ? fromCalendarDate(range.start) : null;
  const endDateObj = range ? fromCalendarDate(range.end) : null;
  const spanDays =
    startDateObj && endDateObj ? Math.max(1, diffDays(endDateObj, startDateObj) + 1) : 7;

  const startIso = range
    ? new Date(
        range.start.toDate(getLocalTimeZone()).setHours(9, 0, 0, 0),
      ).toISOString()
    : '';
  const endIso = range
    ? new Date(
        range.end.toDate(getLocalTimeZone()).setHours(18, 0, 0, 0),
      ).toISOString()
    : '';

  const laneBookings = useMemo(() => {
    return existingEvents
      .filter(
        (ev) =>
          isScheduleActive(ev) &&
          ev.channel.toLowerCase() === channel.toLowerCase() &&
          ev.campaign_id !== campaignId,
      )
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  }, [existingEvents, channel, campaignId]);

  const conflictingEvent = useMemo(() => {
    if (!isOpen || !startDateObj || !endDateObj || !channel) return null;
    const startMs = startDateObj.getTime();
    const endMs = endDateObj.getTime();
    return laneBookings.find((ev) => {
      const evStart = dayOnly(new Date(ev.starts_at)).getTime();
      const evEnd = dayOnly(new Date(ev.ends_at)).getTime();
      return evStart <= endMs && evEnd >= startMs;
    });
  }, [isOpen, startDateObj, endDateObj, channel, laneBookings]);

  if (!isOpen) return null;

  const budget = Number(selectedCampaign?.current_version?.budget ?? selectedCampaign?.budget ?? 0);
  const dailyPace = budget > 0 ? budget / spanDays : 0;
  const vis = channelEventVisual(channel);

  const handleSnapOpenSlot = () => {
    const open = findNextOpenWindow(
      existingEvents,
      channel,
      spanDays,
      campaignId,
      startDateObj ?? addDays(new Date(), 1),
    );
    setRange({ start: toCalendarDate(open.startDay), end: toCalendarDate(open.endDay) });
  };

  const handleSubmit = async () => {
    if (!selectedCampaign || !range || !selectedCampaign.current_version_id) return;
    setSubmitting(true);
    try {
      await workspaceApi.scheduleCampaign(
        selectedCampaign.campaign_id,
        {
          version_id: selectedCampaign.current_version_id,
          channel,
          starts_at: startIso,
          ends_at: endIso,
        },
        currentUser,
      );
      onNotify(
        isRescheduling ? 'Flight window updated' : 'Flight window locked',
        `${selectedCampaign.title} placed on ${channel} (${spanDays} days).`,
        'success',
      );
      await onScheduled();
      onClose();
    } catch (err: unknown) {
      onNotify('Schedule blocked', (err as Error).message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isRescheduling ? 'Reschedule campaign flight' : 'Schedule channel flight'}
        className="flex w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default shadow-waitlist"
      >
        <div className="flex items-center justify-between border-b border-separator-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: vis.accentHex }}
              aria-hidden
            />
            <h2 className="text-title-3-semibold text-text-primary">
              {isRescheduling ? 'Adjust flight window' : 'Schedule channel flight'}
            </h2>
            {selectedCampaign && (
              <Badge color="neutral">v{selectedCampaign.current_version?.version_no ?? 1}</Badge>
            )}
          </div>
          <CloseButton aria-label="Close scheduler" onClick={onClose} />
        </div>

        <div className="flex flex-col gap-4 px-6 py-5">
          {schedulableCampaigns.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-separator-border bg-background-secondary-default p-4 text-body-2-regular text-text-secondary">
              No approved campaigns currently qualify for scheduling under your role. Approve a brief in Pipeline or switch to the owner or admin workspace persona.
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <span className="text-body-2-medium text-text-secondary">Campaign brief</span>
                <Select
                  aria-label="Select campaign to schedule"
                  selectedKey={campaignId}
                  onSelectionChange={(k) => {
                    const id = String(k);
                    setCampaignId(id);
                    const hit = schedulableCampaigns.find((c) => c.campaign_id === id);
                    if (hit) {
                      setChannel(hit.channel);
                      if (!initialStartDay) {
                        const existing = existingEvents.find(
                          (ev) => ev.campaign_id === hit.campaign_id && isScheduleActive(ev),
                        );
                        if (existing) {
                          const s = dayOnly(new Date(existing.starts_at));
                          const e = dayOnly(new Date(existing.ends_at));
                          setRange({ start: toCalendarDate(s), end: toCalendarDate(e) });
                        } else {
                          const open = findNextOpenWindow(existingEvents, hit.channel, 7, hit.campaign_id);
                          setRange({ start: toCalendarDate(open.startDay), end: toCalendarDate(open.endDay) });
                        }
                      }
                    }
                  }}
                >
                  {schedulableCampaigns.map((c) => (
                    <SelectItem key={c.campaign_id} id={c.campaign_id} textValue={c.title}>
                      {c.title} · {c.status === 'Scheduled' ? 'Booked' : 'Ready'} ({c.channel} ·{' '}
                      {formatMoney(Number(c.current_version?.budget ?? c.budget ?? 0))})
                    </SelectItem>
                  ))}
                </Select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <span className="text-body-2-medium text-text-secondary">Channel lane</span>
                  <Select
                    aria-label="Target channel lane"
                    selectedKey={channel}
                    onSelectionChange={(k) => k && setChannel(String(k))}
                  >
                    {CALENDAR_CHANNELS.map((ch) => (
                      <SelectItem key={ch} id={ch} textValue={ch}>
                        {ch}
                      </SelectItem>
                    ))}
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-body-2-medium text-text-secondary">Flight window</span>
                  <DateRangePicker
                    aria-label="Flight window range"
                    value={range}
                    onChange={setRange}
                    className="w-full justify-between"
                    popoverClassName="z-[70]"
                  />
                </div>
              </div>

              {/* Duration & Daily Budget Pacing Preview */}
              {selectedCampaign && (
                <div className="grid grid-cols-3 gap-2 rounded-2xl border border-separator-border bg-background-secondary-default/70 px-3.5 py-2.5">
                  <div>
                    <span className="block text-[11px] text-text-tertiary">Duration</span>
                    <span className="text-body-2-semibold text-text-primary tabular-nums">
                      {spanDays} {spanDays === 1 ? 'day' : 'days'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-text-tertiary">Total budget</span>
                    <span className="text-body-2-semibold text-text-primary tabular-nums">
                      {formatMoney(budget)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-text-tertiary">Daily pace</span>
                    <span className="text-body-2-semibold text-text-primary tabular-nums">
                      {formatMoney(dailyPace)}/d
                    </span>
                  </div>
                </div>
              )}

              {/* Existing Runway Preview for Selected Channel */}
              {laneBookings.length > 0 && (
                <div className="flex flex-col gap-1.5 rounded-2xl border border-separator-border bg-background-secondary-default/40 px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-caption-1-semibold text-text-secondary">
                      <RiCalendarEventLine className="size-3.5" aria-hidden />
                      {channel} lane occupancy ({laneBookings.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleSnapOpenSlot}
                      className="inline-flex cursor-pointer items-center gap-1 text-caption-1-semibold text-accent-600 hover:underline dark:text-accent-400"
                    >
                      <RiSparkling2Fill className="size-3.5" aria-hidden />
                      Find next open slot
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {laneBookings.slice(0, 4).map((ev) => {
                      const r = formatFlightRange(
                        dayOnly(new Date(ev.starts_at)),
                        dayOnly(new Date(ev.ends_at)),
                      );
                      return (
                        <span
                          key={ev.schedule_id}
                          className="inline-flex items-center gap-1 rounded-lg border border-separator-border bg-background-primary-default px-2 py-0.5 text-[11px] text-text-secondary tabular-nums"
                        >
                          <span className="max-w-[140px] truncate font-medium text-text-primary">
                            {ev.title}
                          </span>
                          <span className="text-text-tertiary">{r.label}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Live Overlap Guard Feedback */}
              {conflictingEvent ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-status-rose-text/30 bg-status-rose-background/60 p-3 text-body-2-medium text-status-rose-text">
                  <div className="flex items-start gap-2">
                    <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                      Overlaps &ldquo;{conflictingEvent.title}&rdquo; on {channel}. Shift dates or snap to the next clear slot.
                    </span>
                  </div>
                  <Button size="xs" variant="secondary" onClick={handleSnapOpenSlot}>
                    Snap clear
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-2.5 rounded-2xl border border-status-lime-text/25 bg-status-lime-background/50 p-3 text-body-2-medium text-status-lime-text">
                  <RiShieldCheckLine className="size-4 shrink-0" aria-hidden />
                  <span>
                    {channel} lane is conflict-free across this {spanDays}-day window.
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-separator-border px-6 py-3.5">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            leadingIcon={RiCalendarCheckLine}
            disabled={
              schedulableCampaigns.length === 0 ||
              !selectedCampaign ||
              !range ||
              Boolean(conflictingEvent) ||
              submitting
            }
            onClick={handleSubmit}
          >
            {submitting
              ? 'Locking slot…'
              : isRescheduling
                ? 'Update flight window'
                : 'Confirm flight window'}
          </Button>
        </div>
      </div>
    </div>
  );
}
