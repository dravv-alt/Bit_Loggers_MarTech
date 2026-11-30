import { useMemo, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { Chip } from '@/components/base/badges/chip';
import { Select, SelectItem } from '@/components/base/select/select';
import { useCountUp } from '@/hooks/use-count-up';
import { cx } from '@/utils/cx';
import type { ChannelBreakdownItem } from '../types';
import { formatMoney } from '../workspaceApi';

type PeriodKey = '7d' | '30d' | '90d';

const PERIOD_LABELS: Record<PeriodKey, string> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
};

const PERIOD_SCALE: Record<PeriodKey, number> = {
  '7d': 0.25,
  '30d': 1,
  '90d': 2.8,
};

export const CHANNEL_COLORS = [
  'var(--color-chart-6)',
  'var(--color-chart-2)',
  'var(--color-chart-5)',
  'var(--color-chart-3)',
  'var(--color-chart-1)',
  'var(--color-chart-4)',
];

export const CHANNEL_COLOR_MAP: Record<string, string> = {
  search: CHANNEL_COLORS[0],
  social: CHANNEL_COLORS[1],
  email: CHANNEL_COLORS[2],
  display: CHANNEL_COLORS[3],
  video: CHANNEL_COLORS[4],
  influencer: CHANNEL_COLORS[5],
};

export function colorForChannel(channel: string, fallbackIdx = 0): string {
  const key = channel.trim().toLowerCase();
  return CHANNEL_COLOR_MAP[key] ?? CHANNEL_COLORS[fallbackIdx % CHANNEL_COLORS.length];
}

const DEFAULT_BREAKDOWN: ChannelBreakdownItem[] = [
  { channel: 'Search', count: 2, budget: 11400, roi: 5.2, conv: 4.8 },
  { channel: 'Social', count: 2, budget: 7620, roi: 4.7, conv: 4.3 },
  { channel: 'Email', count: 1, budget: 3180, roi: 5.4, conv: 5.1 },
  { channel: 'Display', count: 1, budget: 2680, roi: 2.9, conv: 2.3 },
];

export function SpendByChannelCard({
  breakdown,
  channelFilter = 'All',
  className,
}: {
  breakdown?: ChannelBreakdownItem[];
  channelFilter?: string;
  className?: string;
}) {
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const slices = useMemo(() => {
    const rawSource = breakdown && breakdown.length > 0 ? breakdown : DEFAULT_BREAKDOWN;
    const normalizedFilter = channelFilter.trim().toLowerCase();
    const isFiltered = normalizedFilter !== '' && normalizedFilter !== 'all';
    let source = isFiltered
      ? rawSource.filter((item) => item.channel.trim().toLowerCase() === normalizedFilter)
      : rawSource;

    if (isFiltered && source.length === 0) {
      const fromDefault = DEFAULT_BREAKDOWN.filter(
        (item) => item.channel.trim().toLowerCase() === normalizedFilter,
      );
      source =
        fromDefault.length > 0
          ? fromDefault
          : [{ channel: channelFilter, count: 0, budget: 0, roi: 0, conv: 0 }];
    }

    const scale = PERIOD_SCALE[period];
    const scaled = source.map((item, idx) => {
      const color = colorForChannel(item.channel, idx);
      return {
        channel: item.channel,
        spend: Math.max(100, Math.round(item.budget * scale)),
        roi: item.roi ?? 4.5,
        color,
        fill: color,
      };
    });
    const total = Math.max(1, scaled.reduce((s, x) => s + x.spend, 0));
    return scaled.map((item) => ({
      ...item,
      pct: Math.round((item.spend / total) * 100),
    }));
  }, [breakdown, channelFilter, period]);

  const totalSpend = slices.reduce((s, x) => s + x.spend, 0);
  const focused =
    activeIndex !== null && activeIndex >= 0 && activeIndex < slices.length
      ? slices[activeIndex]
      : slices[0];
  const headlineValue = activeIndex !== null ? focused.spend : totalSpend;
  const animatedHeadline = useCountUp(headlineValue);

  const centerPct = focused ? `${focused.pct}%` : '0%';
  const centerLabel = focused ? focused.channel : 'Channel';
  const deltaLabel =
    activeIndex !== null
      ? `${(focused.roi ?? 4.5).toFixed(1)}x ROI`
      : period === '7d'
        ? '+4.1%'
        : period === '30d'
          ? '+8.4%'
          : '+14.2%';

  return (
    <section
      className={cx(
        'flex min-h-[329px] min-w-0 flex-col justify-between gap-3 rounded-2xl bg-background-secondary-default p-4',
        className,
      )}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-body-medium text-text-secondary">
            {activeIndex !== null ? `${focused.channel} spend` : 'Spend by channel'}
          </p>
          <div className="flex items-center gap-2">
            <p className="text-title-1-medium text-text-primary tabular-nums">
              {formatMoney(animatedHeadline)}
            </p>
            <Chip variant="bold" color="lime">
              {deltaLabel}
            </Chip>
          </div>
        </div>

        <Select
          aria-label="Channel spend period"
          size="sm"
          selectedKey={period}
          onSelectionChange={(k) => k && setPeriod(String(k) as PeriodKey)}
          popoverClassName="min-w-36"
        >
          {(['7d', '30d', '90d'] as PeriodKey[]).map((key) => (
            <SelectItem key={key} id={key} textValue={PERIOD_LABELS[key]}>
              {PERIOD_LABELS[key]}
            </SelectItem>
          ))}
        </Select>
      </div>

      {/* 180-degree Rounded Semi-Donut Gauge with Inline Center Readout */}
      <div className="relative h-[148px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
            <Pie
              key={slices.map((s) => `${s.channel}:${s.color}`).join('|')}
              data={slices}
              dataKey="spend"
              nameKey="channel"
              cx="50%"
              cy={126}
              startAngle={180}
              endAngle={0}
              innerRadius={86}
              outerRadius={108}
              cornerRadius={5}
              paddingAngle={slices.length > 1 ? 3 : 0}
              stroke="none"
              isAnimationActive
              animationDuration={420}
              onMouseLeave={() => setActiveIndex(null)}
            >
              {slices.map((entry, idx) => {
                const isDimmed = activeIndex !== null && activeIndex !== idx;
                return (
                  <Cell
                    key={entry.channel}
                    fill={entry.color}
                    fillOpacity={isDimmed ? 0.25 : 1}
                    style={{ cursor: 'pointer', transition: 'fill-opacity 160ms ease' }}
                    onMouseEnter={() => setActiveIndex(idx)}
                  />
                );
              })}
            </Pie>

            {/* Centered Inline Readout in exact SVG coordinate space */}
            <text
              x="50%"
              y={91}
              textAnchor="middle"
              dominantBaseline="central"
              className="pointer-events-none select-none text-[26px] font-semibold tracking-tight text-text-primary"
              style={{ fill: 'currentColor', fontVariantNumeric: 'tabular-nums' }}
            >
              {centerPct}
            </text>
            <text
              x="50%"
              y={114}
              textAnchor="middle"
              dominantBaseline="central"
              className="pointer-events-none select-none text-[12px] font-medium text-text-secondary"
              style={{ fill: 'currentColor' }}
            >
              {centerLabel}
            </text>
          </PieChart>
        </ResponsiveContainer>
      </div>

      {/* 2-Col Channel Spend Tiles (supports up to 6 channels) */}
      <div className="grid grid-cols-2 gap-2">
        {slices.slice(0, 6).map((slice, idx) => {
          const isSelected = activeIndex === idx;
          return (
            <button
              key={slice.channel}
              type="button"
              onMouseEnter={() => setActiveIndex(idx)}
              onMouseLeave={() => setActiveIndex(null)}
              onFocus={() => setActiveIndex(idx)}
              onBlur={() => setActiveIndex(null)}
              className={cx(
                'flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-start outline-none transition-colors',
                'focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                isSelected
                  ? 'border-accent-500/60 bg-background-inner-default'
                  : 'border-border-button-default bg-background-inner-default',
              )}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: slice.color }}
                  aria-hidden
                />
                <span className="truncate text-caption-1-medium text-text-secondary">
                  {slice.channel}
                </span>
              </span>
              <span className="shrink-0 text-caption-1-semibold text-text-primary tabular-nums">
                {formatMoney(slice.spend)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

