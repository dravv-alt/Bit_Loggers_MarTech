import { useMemo, useState } from 'react';
import {
  Bar,
  Cell,
  ComposedChart,
  Line,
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
import { formatMoney } from '../workspaceApi';

type RangeKey = 'year' | '6m' | 'last_year';

const RANGE_LABELS: Record<RangeKey, string> = {
  year: 'This year',
  '6m': 'Last 6 months',
  last_year: 'Last year',
};

interface SpendRoasPoint {
  label: string;
  spend: number;
  roas: number;
}

function ActiveRoasDot({ cx: x, cy: y }: { cx?: number; cy?: number }) {
  if (x === undefined || y === undefined) return null;
  return (
    <g>
      <circle cx={x} cy={y} r={6} fill="var(--color-chart-6)" opacity={0.22} />
      <circle
        cx={x}
        cy={y}
        r={3.5}
        fill="var(--color-chart-6)"
        stroke="var(--color-background-secondary-default)"
        strokeWidth={2}
      />
    </g>
  );
}

export function AdSpendRoasCard({
  trends,
  className,
}: {
  trends?: AnalyticsPayload['trends'];
  className?: string;
}) {
  const [range, setRange] = useState<RangeKey>('year');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const series = useMemo<SpendRoasPoint[]>(() => {
    const base = (trends && trends.length > 0
      ? trends
      : [
          { date: 'Jan', projectedRevenue: 14200, actualRevenue: 48200 },
          { date: 'Feb', projectedRevenue: 15100, actualRevenue: 52600 },
          { date: 'Mar', projectedRevenue: 16800, actualRevenue: 59400 },
          { date: 'Apr', projectedRevenue: 15900, actualRevenue: 56200 },
          { date: 'May', projectedRevenue: 18400, actualRevenue: 67800 },
          { date: 'Jun', projectedRevenue: 19600, actualRevenue: 74500 },
          { date: 'Jul', projectedRevenue: 21100, actualRevenue: 81400 },
          { date: 'Aug', projectedRevenue: 19800, actualRevenue: 73100 },
          { date: 'Sep', projectedRevenue: 21600, actualRevenue: 83900 },
          { date: 'Oct', projectedRevenue: 22900, actualRevenue: 90100 },
          { date: 'Nov', projectedRevenue: 24100, actualRevenue: 96400 },
          { date: 'Dec', projectedRevenue: 25200, actualRevenue: 102800 },
        ]
    ).map((t, idx) => {
      const spendBase = Math.max(4000, Math.round(t.projectedRevenue * (range === 'last_year' ? 0.84 : 1)));
      const rev = Math.max(spendBase * 2.1, Math.round(t.actualRevenue * (range === 'last_year' ? 0.8 : 1)));
      const roasVal = Number(Math.min(5.9, Math.max(1.8, rev / spendBase + (idx % 3) * 0.12)).toFixed(2));
      return { label: t.date, spend: spendBase, roas: roasVal };
    });

    if (range === '6m') return base.slice(-6);
    return base;
  }, [trends, range]);

  const totalSpend = series.reduce((s, p) => s + p.spend, 0);
  const avgRoas = series.length
    ? series.reduce((s, p) => s + p.roas, 0) / series.length
    : 3.6;

  const focused =
    activeIndex !== null && activeIndex >= 0 && activeIndex < series.length
      ? series[activeIndex]
      : null;

  const displaySpend = useCountUp(focused ? focused.spend : totalSpend);
  const currentRoas = focused ? focused.roas : avgRoas;
  const maxSpend = Math.max(1000, ...series.map((d) => d.spend));

  return (
    <section
      className={cx(
        'flex min-h-[364px] min-w-0 flex-col justify-between gap-4 rounded-2xl bg-background-secondary-default p-4',
        className,
      )}
    >
      {/* Header with Inline Scrub Readout */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-body-medium text-text-secondary">
            {focused ? `${focused.label} · ROAS ${focused.roas.toFixed(1)}x` : `Ad spend · ROAS ${avgRoas.toFixed(1)}x`}
          </p>
          <div className="flex items-center gap-2">
            <p className="text-title-1-medium text-text-primary tabular-nums">
              {formatMoney(displaySpend)}
            </p>
            <Chip variant="bold" color={currentRoas >= 3.2 ? 'lime' : 'yellow'}>
              {range === 'last_year' ? '+6.1%' : '+9.4%'}
            </Chip>
          </div>
        </div>

        <Select
          aria-label="Ad spend and ROAS date range"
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

      {/* Twin-Axis Recharts Combo (Spend bars + ROAS smooth line) */}
      <div className="h-[196px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={series}
            margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
            onMouseMove={(state) => {
              const index = Number(state?.activeTooltipIndex);
              if (state?.isTooltipActive && Number.isFinite(index)) setActiveIndex(index);
            }}
            onMouseLeave={() => setActiveIndex(null)}
          >
            <YAxis
              yAxisId="spend"
              width={44}
              domain={[0, maxSpend * 1.18]}
              tickCount={4}
              tickFormatter={(v: number) => `$${Math.round(v / 1000)}k`}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 12, fill: 'var(--color-text-tertiary)' }}
            />
            <YAxis
              yAxisId="roas"
              orientation="right"
              width={36}
              domain={[0, 6]}
              tickCount={4}
              tickFormatter={(v: number) => `${v.toFixed(1)}x`}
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
              cursor={{ fill: 'var(--color-chart-track)', opacity: 0.45 }}
            />
            <Bar
              yAxisId="spend"
              dataKey="spend"
              radius={[6, 6, 6, 6]}
              maxBarSize={24}
              isAnimationActive
              animationDuration={420}
            >
              {series.map((item, idx) => (
                <Cell
                  key={item.label}
                  fill="var(--color-chart-2)"
                  fillOpacity={activeIndex === null || activeIndex === idx ? 0.92 : 0.35}
                />
              ))}
            </Bar>
            <Line
              yAxisId="roas"
              type="monotone"
              dataKey="roas"
              stroke="var(--color-chart-6)"
              strokeWidth={2.5}
              dot={false}
              activeDot={<ActiveRoasDot />}
              isAnimationActive
              animationDuration={420}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* 2 White Footer Mini-Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="flex items-center justify-between rounded-xl border border-border-button-default bg-background-inner-default px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="size-2.5 rounded-full bg-chart-2" aria-hidden />
            <span className="text-caption-1-medium text-text-secondary">
              Ad spend · {focused ? focused.label : 'total'}
            </span>
          </div>
          <span className="text-body-2-medium font-semibold text-text-primary tabular-nums">
            {formatMoney(focused ? focused.spend : totalSpend)}
          </span>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-border-button-default bg-background-inner-default px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="size-2.5 rounded-full bg-chart-6" aria-hidden />
            <span className="text-caption-1-medium text-text-secondary">
              ROAS · {focused ? focused.label : 'blended'}
            </span>
          </div>
          <span className="text-body-2-medium font-semibold text-text-primary tabular-nums">
            {currentRoas.toFixed(1)}x
          </span>
        </div>
      </div>
    </section>
  );
}

