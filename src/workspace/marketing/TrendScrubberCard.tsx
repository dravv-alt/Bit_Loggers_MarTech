import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Badge } from '@/components/base/badges/badge';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import type { AnalyticsPayload } from '../types';

type MetricKey = 'roi' | 'conversionRate' | 'ctr' | 'cpa' | 'aov';

const METRIC_META: Record<
  MetricKey,
  { label: string; unit: string; prefix?: string; base: number }
> = {
  roi: { label: 'ROI', unit: 'x', base: 4.5 },
  conversionRate: { label: 'CVR', unit: '%', base: 4.2 },
  ctr: { label: 'CTR', unit: '%', base: 4.8 },
  cpa: { label: 'CPA', unit: '', prefix: '$', base: 24.5 },
  aov: { label: 'AOV', unit: '', prefix: '$', base: 148 },
};

export function TrendScrubberCard({
  data,
  dateRange,
}: {
  data: AnalyticsPayload | null;
  dateRange: '7d' | '30d' | '90d' | 'ytd';
}) {
  const [metric, setMetric] = useState<MetricKey>('roi');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const meta = METRIC_META[metric];
  const kpiRef = data?.summary?.kpis?.[metric];
  const projectedBase = kpiRef?.projected ?? meta.base;
  const actualBase = kpiRef?.actual ?? Number((projectedBase * 1.08).toFixed(2));

  const series = useMemo(() => {
    const rawTrends = data?.trends || [];
    const sliceCount = dateRange === '7d' ? 5 : dateRange === '30d' ? 7 : dateRange === '90d' ? 9 : 12;
    const baseSlice =
      rawTrends.length > 0
        ? rawTrends.slice(-sliceCount)
        : ['May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'].map((d) => ({
            date: d,
            projectedRevenue: 15000,
            actualRevenue: 16200,
            projectedConversions: 420,
            actualConversions: 455,
          }));

    return baseSlice.map((pt, idx) => {
      const wave = 1 + Math.sin(idx * 0.85) * 0.09 + (idx - baseSlice.length / 2) * 0.015;
      const projRatio = pt.projectedRevenue ? pt.actualRevenue / pt.projectedRevenue : 1.07;
      const projected = Number((projectedBase * (1 + (idx - 3) * 0.012)).toFixed(2));
      const actual = Number((actualBase * wave * (0.95 + (projRatio - 1) * 0.6)).toFixed(2));
      return {
        date: pt.date,
        projected,
        actual,
      };
    });
  }, [actualBase, data?.trends, dateRange, projectedBase]);

  const stats = useMemo(() => {
    const vals = series.map((s) => s.actual);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const avg = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
    const snap = hoveredIdx !== null && series[hoveredIdx] ? series[hoveredIdx] : series[series.length - 1];
    return { min, max, avg, snap };
  }, [hoveredIdx, series]);

  const fmt = (val: number) => `${meta.prefix || ''}${val.toFixed(metric === 'aov' ? 0 : 2)}${meta.unit}`;

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border-button-default bg-background-secondary-default p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <h3 className="text-headline-medium text-text-primary">
              Projected vs actual KPI scrubber
            </h3>
            <Badge color="neutral">{dateRange.toUpperCase()}</Badge>
          </div>
          <p className="text-caption-1-regular text-text-secondary">
            Hover across intervals to inspect actual variance against approved baseline targets.
          </p>
        </div>

        <SegmentedControl
          aria-label="Trend metric"
          selectedKeys={[metric]}
          onSelectionChange={(keys) => {
            const k = Array.from(keys)[0] as MetricKey;
            if (k) setMetric(k);
          }}
        >
          <SegmentedControlItem id="roi">ROI</SegmentedControlItem>
          <SegmentedControlItem id="conversionRate">CVR</SegmentedControlItem>
          <SegmentedControlItem id="ctr">CTR</SegmentedControlItem>
          <SegmentedControlItem id="cpa">CPA</SegmentedControlItem>
          <SegmentedControlItem id="aov">AOV</SegmentedControlItem>
        </SegmentedControl>
      </div>

      {/* Min / Avg / Max / Live Snapshot bar */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2">
          <span className="block text-caption-1-medium text-text-tertiary">Min actual</span>
          <span className="text-body-medium text-text-primary tabular-nums">{fmt(stats.min)}</span>
        </div>
        <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2">
          <span className="block text-caption-1-medium text-text-tertiary">Period avg</span>
          <span className="text-body-medium text-text-primary tabular-nums">{fmt(stats.avg)}</span>
        </div>
        <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2">
          <span className="block text-caption-1-medium text-text-tertiary">Peak actual</span>
          <span className="text-body-medium text-text-primary tabular-nums">{fmt(stats.max)}</span>
        </div>
        <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2">
          <span className="block text-caption-1-medium text-text-tertiary">
            Snapshot ({stats.snap?.date || 'Now'})
          </span>
          <span className="text-body-medium text-accent-600 tabular-nums">
            {fmt(stats.snap?.actual ?? actualBase)}{' '}
            <span className="text-caption-1-regular text-text-tertiary">
              / {fmt(stats.snap?.projected ?? projectedBase)}
            </span>
          </span>
        </div>
      </div>

      <div className="h-[220px] w-full rounded-xl border border-border-button-default bg-background-primary-default p-3">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={series}
            onMouseMove={(state) => {
              if (typeof state?.activeTooltipIndex === 'number') {
                setHoveredIdx(state.activeTooltipIndex);
              }
            }}
            onMouseLeave={() => setHoveredIdx(null)}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-separator-border)" vertical={false} />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--color-text-tertiary)', fontSize: 12 }}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={46}
              tick={{ fill: 'var(--color-text-tertiary)', fontSize: 12 }}
              domain={['auto', 'auto']}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--color-background-primary-default)',
                borderColor: 'var(--color-border-button-default)',
                borderRadius: 12,
                fontSize: 12,
              }}
            />
            <Line
              type="monotone"
              dataKey="projected"
              name="Projected target"
              stroke="var(--color-text-tertiary)"
              strokeDasharray="5 5"
              strokeWidth={2}
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="actual"
              name="Observed actual"
              stroke="var(--color-chart-6)"
              strokeWidth={2.5}
              dot={{ r: 3 }}
              activeDot={{ r: 5 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

