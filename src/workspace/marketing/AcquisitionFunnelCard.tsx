import { useMemo, useState } from 'react';
import { Chip } from '@/components/base/badges/chip';
import { Select, SelectItem } from '@/components/base/select/select';
import { useCountUp } from '@/hooks/use-count-up';
import { cx } from '@/utils/cx';
import type { Campaign } from '../types';
import { normalizeCampaignStage } from '../stateMachine';
import { CHANNEL_COLORS } from './SpendByChannelCard';

type PeriodKey = '7d' | '30d' | '90d';

interface FunnelStageDef {
  id: string;
  label: string;
  rateLabel: string;
  count: number;
  pct: number;
  colorVar: string;
}

const PERIOD_LABELS: Record<PeriodKey, string> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
};

const PERIOD_MULTIPLIER: Record<PeriodKey, number> = {
  '7d': 0.28,
  '30d': 1,
  '90d': 2.65,
};

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString('en-US');
}

export function AcquisitionFunnelCard({
  campaigns,
  channelFilter,
  className,
}: {
  campaigns: Campaign[];
  channelFilter: string;
  className?: string;
}) {
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const stages = useMemo<FunnelStageDef[]>(() => {
    const active = campaigns.filter((c) => {
      if (channelFilter !== 'All' && c.channel.toLowerCase() !== channelFilter.toLowerCase()) {
        return false;
      }
      return true;
    });
    const budgetTotal = active.reduce((sum, c) => sum + Number(c.budget || 0), 0);
    const liveCount = active.filter((c) => {
      const st = normalizeCampaignStage(c.status);
      return st === 'Approved' || st === 'Scheduled' || st === 'Completed';
    }).length;
    const avgCvr = active.length
      ? active.reduce((s, c) => s + (c.current_version?.kpi_projected?.conversionRate ?? 4.2), 0) /
        active.length
      : 4.4;

    const baseFactor = Math.max(0.45, budgetTotal > 0 ? budgetTotal / 89500 : 1) * PERIOD_MULTIPLIER[period];
    const visits = Math.round(96400 * baseFactor);
    const signupRate = Math.min(48, Math.max(32, Math.round(36 + liveCount * 1.4)));
    const trialRate = Math.min(22, Math.max(12, Math.round(14 + (avgCvr - 3.5) * 1.5)));
    const customerRate = Math.max(4, Math.min(10, Math.round(avgCvr + liveCount * 0.4)));

    return [
      {
        id: 'visits',
        label: 'Visits',
        rateLabel: '100%',
        count: visits,
        pct: 100,
        colorVar: CHANNEL_COLORS[0],
      },
      {
        id: 'signups',
        label: 'Sign-ups',
        rateLabel: `${signupRate}%`,
        count: Math.round((visits * signupRate) / 100),
        pct: signupRate,
        colorVar: CHANNEL_COLORS[1],
      },
      {
        id: 'trials',
        label: 'Trials',
        rateLabel: `${trialRate}%`,
        count: Math.round((visits * trialRate) / 100),
        pct: trialRate,
        colorVar: CHANNEL_COLORS[2],
      },
      {
        id: 'customers',
        label: 'Customers',
        rateLabel: `${customerRate}%`,
        count: Math.round((visits * customerRate) / 100),
        pct: customerRate,
        colorVar: CHANNEL_COLORS[3],
      },
    ];
  }, [campaigns, channelFilter, period]);

  const activeStage = hoveredIdx !== null ? stages[hoveredIdx] : stages[0];
  const displayHeadline = useCountUp(activeStage.count);
  const deltaStr = period === '7d' ? '+3.4%' : period === '30d' ? '+5.8%' : '+11.2%';

  // Build smooth Bezier stepped funnel polygon paths inside 400×126 SVG viewBox
  const W = 400;
  const H = 126;
  const colW = W / stages.length;

  const ribbonPaths = useMemo(() => {
    const heights = stages.map((s) => Math.max(14, (s.pct / 100) * (H - 18)));
    return stages.map((st, i) => {
      const x0 = i * colW;
      const x1 = (i + 1) * colW;
      const xc = (x0 + x1) / 2;
      const hLeft = heights[i];
      const hRight = i < stages.length - 1 ? heights[i + 1] : Math.max(10, heights[i] * 0.82);

      const topL = (H - hLeft) / 2;
      const botL = (H + hLeft) / 2;
      const topR = (H - hRight) / 2;
      const botR = (H + hRight) / 2;

      const outerTopL = Math.max(4, topL - 8);
      const outerBotL = Math.min(H - 4, botL + 8);
      const outerTopR = Math.max(4, topR - 8);
      const outerBotR = Math.min(H - 4, botR + 8);

      const innerD = `M ${x0},${topL} C ${xc},${topL} ${xc},${topR} ${x1},${topR} L ${x1},${botR} C ${xc},${botR} ${xc},${botL} ${x0},${botL} Z`;
      const outerD = `M ${x0},${outerTopL} C ${xc},${outerTopL} ${xc},${outerTopR} ${x1},${outerTopR} L ${x1},${outerBotR} C ${xc},${outerBotR} ${xc},${outerBotL} ${x0},${outerBotL} Z`;

      return { id: st.id, colorVar: st.colorVar, innerD, outerD, centerX: x0 + colW / 2 };
    });
  }, [stages, colW]);

  return (
    <section
      className={cx(
        'flex min-h-[329px] min-w-0 flex-col justify-between gap-4 rounded-2xl bg-background-secondary-default p-4',
        className,
      )}
    >
      {/* Card Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-body-medium text-text-secondary">
            {hoveredIdx !== null ? `${activeStage.label} volume` : 'Acquisition funnel'}
          </p>
          <div className="flex items-center gap-2">
            <p className="text-title-1-medium text-text-primary tabular-nums">
              {formatCompactCount(displayHeadline)}
            </p>
            <Chip variant="bold" color="lime">
              {hoveredIdx !== null ? activeStage.rateLabel : deltaStr}
            </Chip>
          </div>
        </div>

        <Select
          aria-label="Funnel date range"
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

      {/* Curved SVG Funnel Ribbons + Percentage Pills */}
      <div className="relative h-[126px] w-full select-none">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="size-full overflow-visible"
          aria-hidden="true"
        >
          <defs>
            {stages.map((s) => (
              <linearGradient key={s.id} id={`funnel-grad-${s.id}`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor={s.colorVar} stopOpacity={1} />
                <stop offset="100%" stopColor={s.colorVar} stopOpacity={0.85} />
              </linearGradient>
            ))}
          </defs>
          {ribbonPaths.map((seg, idx) => {
            const dimmed = hoveredIdx !== null && hoveredIdx !== idx;
            return (
              <g
                key={seg.id}
                style={{ opacity: dimmed ? 0.32 : 1, transition: 'opacity 180ms ease' }}
              >
                <path d={seg.outerD} fill={seg.colorVar} fillOpacity={0.2} />
                <path d={seg.innerD} fill={`url(#funnel-grad-${seg.id})`} fillOpacity={0.85} />
                {idx > 0 && (
                  <line
                    x1={idx * colW}
                    y1={4}
                    x2={idx * colW}
                    y2={H - 4}
                    stroke="var(--color-border-button-default)"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />
                )}
              </g>
            );
          })}
        </svg>

        {/* Interactive Overlay Hit Columns + Centered Conversion Pills */}
        <div className="absolute inset-0 grid grid-cols-4">
          {stages.map((st, idx) => {
            const isActive = hoveredIdx === idx;
            return (
              <button
                key={st.id}
                type="button"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx(null)}
                aria-label={`${st.label}: ${formatCompactCount(st.count)} (${st.rateLabel})`}
                className="flex cursor-pointer items-center justify-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                <span
                  className={cx(
                    'rounded-lg border px-2 py-0.5 text-caption-1-semibold tabular-nums shadow-card transition-transform duration-150',
                    isActive
                      ? 'scale-105 border-accent-500 bg-background-inner-default text-text-primary'
                      : 'border-border-button-default bg-background-inner-default text-text-primary',
                  )}
                >
                  {st.rateLabel}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom 4 Stage Summary Tiles */}
      <div className="grid grid-cols-2 gap-2 2xl:grid-cols-4">
        {stages.map((st, idx) => {
          const isActive = hoveredIdx === idx;
          return (
            <div
              key={st.id}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={cx(
                'flex flex-col gap-0.5 rounded-xl border px-2.5 py-2 transition-colors',
                isActive
                  ? 'border-accent-500/60 bg-background-inner-default'
                  : 'border-border-button-default bg-background-inner-default',
              )}
            >
              <div className="flex items-center gap-1.5">
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: st.colorVar }}
                  aria-hidden
                />
                <span className="truncate text-caption-1-medium text-text-secondary">
                  {st.label}
                </span>
              </div>
              <span className="text-body-medium font-semibold text-text-primary tabular-nums">
                {formatCompactCount(st.count)}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

