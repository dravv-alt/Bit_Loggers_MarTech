import { useMemo, useState } from 'react';
import {
  RiArrowDownSLine,
  RiArrowUpSLine,
  RiGlobalLine,
  RiMailSendLine,
  RiMegaphoneLine,
  RiPagesLine,
  RiSearchLine,
  RiShareForwardLine,
} from '@remixicon/react';
import { Tab, TabList, Tabs } from '@/components/base/tabs/tabs';
import { cx } from '@/utils/cx';
import type { Campaign, ChannelBreakdownItem } from '../types';

type SourceTab = 'channels' | 'campaigns' | 'landing';

interface SourceRow {
  id: string;
  label: string;
  subLabel?: string;
  sessions: number;
  icon: typeof RiGlobalLine;
}

const CHANNEL_ICONS: Record<string, typeof RiGlobalLine> = {
  Search: RiSearchLine,
  Social: RiShareForwardLine,
  Email: RiMailSendLine,
  Display: RiMegaphoneLine,
  Video: RiMegaphoneLine,
  Influencer: RiShareForwardLine,
};

const LANDING_ROWS: SourceRow[] = [
  { id: 'lp-1', label: '/spring-launch', subLabel: 'Hero bundle LP', sessions: 31420, icon: RiPagesLine },
  { id: 'lp-2', label: '/pricing', subLabel: 'Comparison matrix', sessions: 24890, icon: RiPagesLine },
  { id: 'lp-3', label: '/enterprise-demo', subLabel: 'Lead capture', sessions: 18640, icon: RiPagesLine },
  { id: 'lp-4', label: '/holiday-lookbook', subLabel: 'Editorial hub', sessions: 14210, icon: RiPagesLine },
  { id: 'lp-5', label: '/case-studies/fintech', subLabel: 'ROI proof', sessions: 11380, icon: RiPagesLine },
  { id: 'lp-6', label: '/partners/referral', subLabel: 'Partner flow', sessions: 8920, icon: RiPagesLine },
  { id: 'lp-7', label: '/changelog', subLabel: 'Product updates', sessions: 6410, icon: RiPagesLine },
];

export function TrafficSourcesCard({
  campaigns,
  breakdown,
  channelFilter = 'All',
  onInspectCampaign,
  className,
}: {
  campaigns: Campaign[];
  breakdown?: ChannelBreakdownItem[];
  channelFilter?: string;
  onInspectCampaign?: (campaignId: string) => void;
  className?: string;
}) {
  const [activeTab, setActiveTab] = useState<SourceTab>('channels');
  const [expanded, setExpanded] = useState(false);

  const rows = useMemo<SourceRow[]>(() => {
    if (activeTab === 'landing') return LANDING_ROWS;

    if (activeTab === 'campaigns') {
      const filteredCampaigns =
        channelFilter && channelFilter !== 'All'
          ? campaigns.filter((c) => c.channel.toLowerCase() === channelFilter.toLowerCase())
          : campaigns;
      const fromLive = filteredCampaigns
        .map((c) => {
          const roi = c.current_version?.kpi_projected?.roi ?? 4.2;
          const budget = Number(c.current_version?.budget ?? c.budget ?? 15000);
          return {
            id: c.campaign_id,
            label: c.title,
            subLabel: c.channel,
            sessions: Math.round((budget * roi) / 2.2),
            icon: CHANNEL_ICONS[c.channel] || RiMegaphoneLine,
          };
        })
        .sort((a, b) => b.sessions - a.sessions);
      if (fromLive.length > 0) return fromLive;
    }

    const base =
      breakdown && breakdown.length > 0
        ? breakdown.map((b) => {
            const count = b.count ?? (b as { campaigns?: number }).campaigns ?? 1;
            return {
              id: b.channel,
              label: `${b.channel} acquisition`,
              subLabel: `${count} campaign${count === 1 ? '' : 's'}`,
              sessions: Math.round(b.budget * 1.45),
              icon: CHANNEL_ICONS[b.channel] || RiGlobalLine,
            };
          })
        : [];

    const extras: SourceRow[] = [
      { id: 'organic-direct', label: 'Organic & direct', subLabel: 'Brand search', sessions: 19400, icon: RiGlobalLine },
      { id: 'affiliate-net', label: 'Partner referrals', subLabel: 'Creator links', sessions: 12150, icon: RiShareForwardLine },
      { id: 'newsletter', label: 'Lifecycle newsletters', subLabel: 'Weekly digest', sessions: 9840, icon: RiMailSendLine },
    ];

    const merged: SourceRow[] = [...base];
    for (const extra of extras) {
      if (merged.length < 7) merged.push(extra);
    }
    return merged.sort((a, b) => b.sessions - a.sessions);
  }, [activeTab, campaigns, breakdown, channelFilter]);

  const maxSessions = Math.max(1, ...rows.map((r) => r.sessions));
  const hasOverflow = rows.length > 5;
  const visibleRows = expanded || !hasOverflow ? rows : rows.slice(0, 5);
  const hiddenCount = Math.max(0, rows.length - 5);

  return (
    <section
      className={cx(
        'flex min-h-[329px] min-w-0 flex-col justify-between gap-3 rounded-2xl bg-background-secondary-default p-4',
        className,
      )}
    >
      {/* Top Tabs + Right Sessions Label */}
      <div className="flex min-w-0 items-center justify-between gap-2 border-b border-separator-border pb-1">
        <Tabs
          className="min-w-0 flex-1"
          selectedKey={activeTab}
          onSelectionChange={(k) => {
            setActiveTab(String(k) as SourceTab);
            setExpanded(false);
          }}
        >
          <TabList aria-label="Traffic attribution views" className="gap-3 border-b-0">
            <Tab id="channels">Channels</Tab>
            <Tab id="campaigns">Campaigns</Tab>
            <Tab id="landing">
              Landing<span className="hidden 2xl:inline"> pages</span>
            </Tab>
          </TabList>
        </Tabs>

        <span className="hidden shrink-0 pl-2 text-[11px] font-semibold tracking-wider text-text-tertiary uppercase xl:inline">
          Sessions
        </span>
      </div>

      {/* Horizontal Proportion Bar Rows */}
      <div className="relative flex flex-1 flex-col gap-1.5">
        <div
          className="flex flex-col gap-1.5"
          style={
            !expanded && hasOverflow
              ? {
                  WebkitMaskImage:
                    'linear-gradient(to bottom, black calc(100% - 44px), transparent)',
                  maskImage: 'linear-gradient(to bottom, black calc(100% - 44px), transparent)',
                }
              : undefined
          }
        >
          {visibleRows.map((row) => {
            const Icon = row.icon;
            const widthPct = Math.max(12, Math.round((row.sessions / maxSessions) * 100));
            const clickable = activeTab === 'campaigns' && Boolean(onInspectCampaign);
            return (
              <button
                key={row.id}
                type="button"
                disabled={!clickable}
                onClick={() => clickable && onInspectCampaign?.(row.id)}
                className={cx(
                  'relative flex h-9 w-full items-center justify-between gap-3 overflow-hidden rounded-lg px-2.5 text-start transition-colors',
                  clickable ? 'cursor-pointer hover:bg-background-inner-default/60' : 'cursor-default',
                )}
              >
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 left-0 rounded-lg transition-[width] duration-300"
                  style={{
                    width: `${widthPct}%`,
                    backgroundColor: 'color-mix(in srgb, var(--color-chart-6) 14%, transparent)',
                  }}
                />
                <span className="relative z-10 flex min-w-0 items-center gap-2">
                  <Icon className="size-4 shrink-0 text-foreground-icon-secondary" aria-hidden />
                  <span className="truncate text-body-2-medium text-text-primary">
                    {row.label}
                  </span>
                </span>
                <span className="relative z-10 shrink-0 text-body-2-medium text-text-primary tabular-nums">
                  {row.sessions.toLocaleString('en-US')}
                </span>
              </button>
            );
          })}
        </div>

        {hasOverflow && (
          <div className={cx('flex justify-center', !expanded && '-mt-3 z-20')}>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-border-button-default bg-background-inner-default px-3 text-caption-1-medium text-text-secondary shadow-card transition-colors hover:border-border-button-hover hover:text-text-primary"
            >
              {expanded ? (
                <>
                  Show less
                  <RiArrowUpSLine className="size-4" aria-hidden />
                </>
              ) : (
                <>
                  Show {hiddenCount} more
                  <RiArrowDownSLine className="size-4" aria-hidden />
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

