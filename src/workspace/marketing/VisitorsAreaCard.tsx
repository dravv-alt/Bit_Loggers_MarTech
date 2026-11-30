import { useId, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Chip } from '@/components/base/badges/chip';
import { Select, SelectItem } from '@/components/base/select/select';
import { useCountUp } from '@/hooks/use-count-up';
import { cx } from '@/utils/cx';
import type { AnalyticsPayload } from '../types';

type RangeKey = 'year' | '6m' | 'last_year';

const RANGE_LABELS: Record<RangeKey, string> = {
  year: 'This year',
  '6m': 'Last 6 months',
  last_year: 'Last year',
};

interface VisitorPoint {
  label: string;
  organic: number;
  paid: number;
  social: number;
  total: number;
}

export function VisitorsAreaCard({
  trends,
  className,
}: {
  trends?: AnalyticsPayload['trends'];
  className?: string;
}) {
  const [range, setRange] = useState<RangeKey>('year');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const organicGradId = useId();
  const paidGradId = useId();
  const socialGradId = useId();

  const series = useMemo<VisitorPoint[]>(() => {
    const scaleFactor = range === 'last_year' ? 0.85 : 1;
    const raw = (trends && trends.length > 0
      ? trends
      : [
          { date: 'Jan', actualConversions: 340 },
          { date: 'Feb', actualConversions: 365 },
          { date: 'Mar', actualConversions: 410 },
          { date: 'Apr', actualConversions: 392 },
          { date: 'May', actualConversions: 448 },
          { date: 'Jun', actualConversions: 486 },
          { date: 'Jul', actualConversions: 512 },
          { date: 'Aug', actualConversions: 494 },
          { date: 'Sep', actualConversions: 530 },
          { date: 'Oct', actualConversions: 558 },
          { date: 'Nov', actualConversions: 584 },
          { date: 'Dec', actualConversions: 615 },
        ]
    ).map((t, idx) => {
      const conv = Math.max(240, t.actualConversions || 380);
      const organic = Math.round(conv * 13.8 * scaleFactor);
      const paid = Math.round(conv * 7.2 * scaleFactor);
      const social = Math.round((conv * 3.9 + idx * 90) * scaleFactor);
      return {
        label: t.date,
        organic,
        paid,
        social,
        total: organic + paid + social,
      };
    });

    if (range === '6m') return raw.slice(-6);
    return raw;
  }, [trends, range]);

  const totalAll = series.reduce((s, p) => s + p.total, 0);
  const totalOrganic = series.reduce((s, p) => s + p.organic, 0);
  const totalPaid = series.reduce((s, p) => s + p.paid, 0);
  const totalSocial = series.reduce((s, p) => s + p.social, 0);

  const focused =
    activeIndex !== null && activeIndex >= 0 && activeIndex < series.length
      ? series[activeIndex]
      : null;

  const displayHeadline = useCountUp(focused ? focused.total : totalAll);

  return (
    <section
      className={cx(
        'flex min-h-[364px] min-w-0 flex-col justify-between gap-4 rounded-2xl bg-background-secondary-default p-4',
        className,
      )}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-body-medium text-text-secondary">
            {focused ? `${focused.label} visitors` : 'Visitors'}
          </p>
          <div className="flex items-center gap-2">
            <p className="text-title-1-medium text-text-primary tabular-nums">
              {displayHeadline.toLocaleString('en-US')}
            </p>
            <Chip variant="bold" color="lime">
              {range === 'last_year' ? '+5.4%' : '+8.8%'}
            </Chip>
          </div>
        </div>

        <Select
          aria-label="Visitors date range"
          size="sm"
          selectedKey={range}
          onSelectionChange={(k) => k && setRange(String(k) as RangeKey)}
          popoverClassName="min-w-40"
        >
          {(['year', '6m', 'last_year'] as RangeKey[]).map((key) => (
            <SelectItem key={key} id={key} textValue={RANGE_LABELS[key]}>
              {RANGE_LABELS[key]}
            </SelectItem>
          ))}
        </Select>
      </div>

      {/* 3-Series Smooth Gradient Area Chart */}
      <div className="h-[196px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={series}
            margin={{ top: 8, right: 6, bottom: 0, left: 0 }}
            onMouseMove={(state) => {
              const index = Number(state?.activeTooltipIndex);
              if (state?.isTooltipActive && Number.isFinite(index)) setActiveIndex(index);
            }}
            onMouseLeave={() => setActiveIndex(null)}
          >
            <defs>
              <linearGradient id={organicGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-chart-2)" stopOpacity={0.3} />
                <stop offset="100%" stopColor="var(--color-chart-2)" stopOpacity={0} />
              </linearGradient>
              <linearGradient id={paidGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-chart-6)" stopOpacity={0.26} />
                <stop offset="100%" stopColor="var(--color-chart-6)" stopOpacity={0} />
              </linearGradient>
              <linearGradient id={socialGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-chart-5)" stopOpacity={0.22} />
                <stop offset="100%" stopColor="var(--color-chart-5)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <YAxis
              width={42}
              tickCount={4}
              tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`)}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 12, fill: 'var(--color-text-tertiary)' }}
            />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tickMargin={10}
              tick={{ fontSize: 12, fill: 'var(--color-text-tertiary)' }}
            />
            <Tooltip
              content={() => null}
              cursor={{ stroke: 'var(--color-chart-cursor)', strokeWidth: 1, strokeDasharray: '4 4' }}
            />
            <Area
              type="monotone"
              dataKey="organic"
              stroke="var(--color-chart-2-active)"
              strokeWidth={2}
              fill={`url(#${organicGradId})`}
              isAnimationActive
              animationDuration={420}
            />
            <Area
              type="monotone"
              dataKey="paid"
              stroke="var(--color-chart-6)"
              strokeWidth={2}
              fill={`url(#${paidGradId})`}
              isAnimationActive
              animationDuration={420}
            />
            <Area
              type="monotone"
              dataKey="social"
              stroke="var(--color-chart-5)"
              strokeWidth={2}
              fill={`url(#${socialGradId})`}
              isAnimationActive
              animationDuration={420}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* 3 White Channel Legend Mini-Cards */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: 'Organic', val: focused ? focused.organic : totalOrganic, dot: 'var(--color-chart-2)' },
          { label: 'Paid', val: focused ? focused.paid : totalPaid, dot: 'var(--color-chart-6)' },
          { label: 'Social', val: focused ? focused.social : totalSocial, dot: 'var(--color-chart-5)' },
        ].map((item) => (
          <div
            key={item.label}
            className="flex flex-col gap-0.5 rounded-xl border border-border-button-default bg-background-inner-default px-2.5 py-2"
          >
            <div className="flex items-center gap-1.5">
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: item.dot }}
                aria-hidden
              />
              <span className="truncate text-caption-1-medium text-text-secondary">
                {item.label}
              </span>
            </div>
            <span className="text-body-2-medium font-semibold text-text-primary tabular-nums">
              {item.val.toLocaleString('en-US')}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

