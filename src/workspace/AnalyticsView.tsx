import { useEffect, useState } from 'react';
import {
  RiAwardFill,
  RiBarChartBoxLine,
  RiCoinsFill,
  RiCursorFill,
  RiLineChartFill,
  RiPercentFill,
  RiPriceTag3Fill,
  RiRefreshLine,
} from '@remixicon/react';
import { RiLockLine } from '@remixicon/react';
import { StatCards, type Stat } from '@/components/application/dashboard/stat-cards';
import { Badge } from '@/components/base/badges/badge';
import { Chip } from '@/components/base/badges/chip';
import { Button } from '@/components/base/buttons/button';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import {
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from '@/components/base/table/table';
import { evaluateOrgCapabilities, roleDisplayLabel } from './stateMachine';
import type { AnalyticsPayload, Campaign, WorkspaceUser } from './types';
import { channelChipColor, formatMoney, workspaceApi } from './workspaceApi';
import { AcquisitionFunnelCard } from './marketing/AcquisitionFunnelCard';
import { AdSpendRoasCard } from './marketing/AdSpendRoasCard';
import { LiveSpendGuardrailCard } from './marketing/LiveSpendGuardrailCard';
import { SpendByChannelCard } from './marketing/SpendByChannelCard';
import { TrafficSourcesCard } from './marketing/TrafficSourcesCard';
import { TrendScrubberCard } from './marketing/TrendScrubberCard';
import { VisitorsAreaCard } from './marketing/VisitorsAreaCard';

const CHANNELS = ['All', 'Search', 'Social', 'Email', 'Display', 'Video', 'Influencer'];
const DATE_RANGES: Array<{ id: '7d' | '30d' | '90d' | 'ytd'; label: string }> = [
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
  { id: 'ytd', label: 'YTD' },
];

export function AnalyticsView({
  currentUser,
  campaigns = [],
  onInspectCampaign,
  onNotify,
  onAuditRecorded,
}: {
  currentUser: WorkspaceUser;
  campaigns?: Campaign[];
  onInspectCampaign?: (campaignId: string) => void;
  onNotify?: (title: string, description: string, status?: 'success' | 'error' | 'information') => void;
  onAuditRecorded?: () => void;
}) {
  const orgCaps = evaluateOrgCapabilities(currentUser);
  const [channelFilter, setChannelFilter] = useState('All');
  const [dateRange, setDateRange] = useState<'7d' | '30d' | '90d' | 'ytd'>('30d');
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);

  const load = async (ch = channelFilter) => {
    if (!orgCaps.can_view_cross_client_analytics) {
      setAccessError(
        'Cross-client performance and margin analytics are restricted for your role. Contact a Workspace Manager or Organization Admin for access.',
      );
      setLoading(false);
      return;
    }
    setLoading(true);
    setAccessError(null);
    try {
      const payload = await workspaceApi.getAnalytics(ch, currentUser);
      setData(payload);
    } catch (err: unknown) {
      setAccessError((err as Error).message || 'Could not load portfolio analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(channelFilter);
  }, [channelFilter, currentUser.id, currentUser.role]);

  if (accessError) {
    return (
      <section className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-border-button-default bg-background-secondary-default px-6 py-14 text-center shadow-card">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-background-primary-default text-text-secondary shadow-card">
          <RiLockLine className="size-6" aria-hidden />
        </div>
        <h2 className="text-title-2-semibold text-text-primary">Analytics access restricted</h2>
        <p className="max-w-md text-body-regular text-text-secondary">{accessError}</p>
        <Badge color="neutral">{roleDisplayLabel(currentUser.role)}</Badge>
      </section>
    );
  }

  const rangeFactor = dateRange === '7d' ? 0.96 : dateRange === '30d' ? 1 : dateRange === '90d' ? 1.04 : 1.07;
  const kpis = data?.summary?.kpis;
  const totalBudget = (data?.channelBreakdown || []).reduce((sum, r) => sum + Number(r.budget || 0), 0);

  const kpiStats: Stat[] = kpis
    ? [
        {
          icon: RiPercentFill,
          label: `Conversion rate (target ${kpis.conversionRate.projected.toFixed(1)}%)`,
          value: `${(kpis.conversionRate.actual * rangeFactor).toFixed(1)}%`,
          delta: `${(((kpis.conversionRate.actual * rangeFactor - kpis.conversionRate.projected) / Math.max(0.1, kpis.conversionRate.projected)) * 100) >= 0 ? '+' : ''}${(((kpis.conversionRate.actual * rangeFactor - kpis.conversionRate.projected) / Math.max(0.1, kpis.conversionRate.projected)) * 100).toFixed(1)}%`,
          deltaColor:
            kpis.conversionRate.actual * rangeFactor >= kpis.conversionRate.projected ? 'lime' : 'rose',
        },
        {
          icon: RiCursorFill,
          label: `Click-through (target ${kpis.ctr.projected.toFixed(1)}%)`,
          value: `${(kpis.ctr.actual * rangeFactor).toFixed(1)}%`,
          delta: `${(((kpis.ctr.actual * rangeFactor - kpis.ctr.projected) / Math.max(0.1, kpis.ctr.projected)) * 100) >= 0 ? '+' : ''}${(((kpis.ctr.actual * rangeFactor - kpis.ctr.projected) / Math.max(0.1, kpis.ctr.projected)) * 100).toFixed(1)}%`,
          deltaColor: kpis.ctr.actual * rangeFactor >= kpis.ctr.projected ? 'lime' : 'rose',
        },
        {
          icon: RiAwardFill,
          label: `Blended ROI (target ${kpis.roi.projected.toFixed(1)}x)`,
          value: `${(kpis.roi.actual * rangeFactor).toFixed(1)}x`,
          delta: `${(((kpis.roi.actual * rangeFactor - kpis.roi.projected) / Math.max(0.1, kpis.roi.projected)) * 100) >= 0 ? '+' : ''}${(((kpis.roi.actual * rangeFactor - kpis.roi.projected) / Math.max(0.1, kpis.roi.projected)) * 100).toFixed(1)}%`,
          deltaColor: kpis.roi.actual * rangeFactor >= kpis.roi.projected ? 'lime' : 'rose',
        },
        {
          icon: RiCoinsFill,
          label: `Actual CPA (cap $${kpis.cpa.projected.toFixed(0)})`,
          value: `$${kpis.cpa.actual.toFixed(1)}`,
          delta: `${(((kpis.cpa.actual - kpis.cpa.projected) / Math.max(0.1, kpis.cpa.projected)) * 100).toFixed(1)}%`,
          deltaColor: kpis.cpa.actual <= kpis.cpa.projected ? 'lime' : 'rose',
        },
        {
          icon: RiPriceTag3Fill,
          label: `Avg order value (target $${kpis.aov.projected.toFixed(0)})`,
          value: `$${(kpis.aov.actual * rangeFactor).toFixed(0)}`,
          delta: `+${Math.max(0, ((kpis.aov.actual * rangeFactor - kpis.aov.projected) / Math.max(1, kpis.aov.projected)) * 100).toFixed(1)}%`,
          deltaColor: kpis.aov.actual * rangeFactor >= kpis.aov.projected ? 'lime' : 'rose',
        },
      ]
    : [];

  return (
    <div className="flex flex-col gap-5">
      {/* Tonal Borderless Marketing Filter Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-background-secondary-default p-3">
        <div className="flex flex-wrap items-center gap-2 overflow-x-auto">
          <SegmentedControl
            aria-label="Filter analytics channel"
            selectedKeys={[channelFilter]}
            onSelectionChange={(keys) => {
              const first = Array.from(keys)[0];
              if (first) setChannelFilter(String(first));
            }}
          >
            {CHANNELS.map((ch) => (
              <SegmentedControlItem key={ch} id={ch}>
                {ch === 'All' ? 'All channels' : ch}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedControl
            aria-label="Date range filter"
            selectedKeys={[dateRange]}
            onSelectionChange={(keys) => {
              const first = Array.from(keys)[0] as '7d' | '30d' | '90d' | 'ytd';
              if (first) setDateRange(first);
            }}
          >
            {DATE_RANGES.map((r) => (
              <SegmentedControlItem key={r.id} id={r.id}>
                {r.label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          <Button
            variant="secondary"
            size="small"
            leadingIcon={RiRefreshLine}
            onClick={() => load(channelFilter)}
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </div>

      {/* Row 1: 5 Projected vs Actual Marketing KPIs */}
      {kpiStats.length > 0 && (
        <StatCards
          variant="plain"
          stats={kpiStats}
          className="xl:!grid-cols-5"
        />
      )}

      {/* Row 2: 3-Card BoardUI Marketing Bento (Funnel · Spend Semi-Donut · Traffic Sources) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <AcquisitionFunnelCard campaigns={campaigns} channelFilter={channelFilter} />
        <SpendByChannelCard
          breakdown={data?.channelBreakdown}
          channelFilter={channelFilter}
        />
        <TrafficSourcesCard
          campaigns={campaigns}
          breakdown={data?.channelBreakdown}
          channelFilter={channelFilter}
          onInspectCampaign={onInspectCampaign}
          className="md:col-span-2 xl:col-span-1"
        />
      </div>

      {/* Row 3: Dual Marketing Performance Charts (Ad Spend + ROAS · Visitors Area) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <AdSpendRoasCard trends={data?.trends} />
        <VisitorsAreaCard trends={data?.trends} />
      </div>

      {/* Row 4: Projected vs Actual 5-Metric Scrubber + Live Spend Guardrail Meter */}
      <TrendScrubberCard data={data} dateRange={dateRange} />
      <LiveSpendGuardrailCard
        currentUser={currentUser}
        onAuditRecorded={() => onAuditRecorded?.()}
        onNotify={(t, d, s) => onNotify?.(t, d, s)}
      />

      {/* Row 5: Channel Efficiency Ledger */}
      <section className="flex flex-col gap-3 rounded-2xl border border-border-table bg-background-primary-default p-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <RiBarChartBoxLine className="size-5 text-foreground-icon-secondary" aria-hidden />
            <h2 className="text-headline-medium text-text-primary">Channel performance breakdown</h2>
          </div>
          <div className="flex items-center gap-2.5">
            <Badge color="neutral" className="tabular-nums">
              Total budget: {formatMoney(totalBudget)}
            </Badge>
            <span className="text-body-2-medium text-text-secondary">
              {data?.channelBreakdown.length || 0} active lanes
            </span>
          </div>
        </div>

        <Table aria-label="Channel breakdown table" size="sm">
          <TableHeader>
            <TableColumn isRowHeader>Channel</TableColumn>
            <TableColumn>Flights</TableColumn>
            <TableColumn>Allocated spend</TableColumn>
            <TableColumn>Conversion rate</TableColumn>
            <TableColumn>Projected ROI</TableColumn>
            <TableColumn>Yield efficiency</TableColumn>
          </TableHeader>
          <TableBody>
            {(data?.channelBreakdown || []).map((row) => {
              const rowCount = row.count ?? (row as { campaigns?: number }).campaigns ?? 1;
              const rowConv = Number(row.conv ?? 4.2);
              const rowRoi = Number(row.roi ?? 4.5);
              return (
                <TableRow key={row.channel}>
                  <TableCell>
                    <Chip variant="caption" color={channelChipColor(row.channel)}>
                      {row.channel}
                    </Chip>
                  </TableCell>
                  <TableCell className="tabular-nums">{rowCount}</TableCell>
                  <TableCell className="tabular-nums">{formatMoney(row.budget)}</TableCell>
                  <TableCell className="tabular-nums">{rowConv.toFixed(1)}%</TableCell>
                  <TableCell className="tabular-nums">{rowRoi.toFixed(1)}x</TableCell>
                  <TableCell>
                    <Chip variant="bold" color={rowRoi >= 4 ? 'lime' : 'yellow'}>
                      <span className="inline-flex items-center gap-1">
                        <RiLineChartFill className="size-3.5" aria-hidden />
                        {rowRoi >= 4.5 ? 'High yield' : rowRoi >= 3.5 ? 'On target' : 'Monitor CPA'}
                      </span>
                    </Chip>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}

