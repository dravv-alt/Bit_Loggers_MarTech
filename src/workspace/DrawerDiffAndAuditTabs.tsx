import { useMemo, useState } from 'react';
import {
  RiGitBranchLine,
  RiHistoryLine,
  RiShieldCheckLine,
} from '@remixicon/react';
import { Badge } from '@/components/base/badges/badge';
import { Chip } from '@/components/base/badges/chip';
import { cx } from '@/utils/cx';
import type { ApprovalDecision, AuditEventItem, CampaignVersion } from './types';
import { channelChipColor, formatMoney, formatRelativeTime } from './workspaceApi';

type ClauseFilter = 'all' | 'budget' | 'audience' | 'channel' | 'kpi';

export function VersionsDiffPanel({
  versions,
  decisions,
  currentVersionId,
}: {
  versions: CampaignVersion[];
  decisions: ApprovalDecision[];
  currentVersionId?: string;
}) {
  const sorted = useMemo(
    () => [...versions].sort((a, b) => a.version_no - b.version_no),
    [versions],
  );
  const [baseId, setBaseId] = useState<string>(() =>
    sorted.length > 1 ? sorted[sorted.length - 2].version_id : sorted[0]?.version_id || '',
  );
  const [targetId, setTargetId] = useState<string>(
    () => sorted[sorted.length - 1]?.version_id || '',
  );
  const [clauseFilter, setClauseFilter] = useState<ClauseFilter>('all');

  const baseVer = sorted.find((v) => v.version_id === baseId) || (sorted.length > 1 ? sorted[0] : null);
  const targetVer = sorted.find((v) => v.version_id === targetId) || sorted[sorted.length - 1];

  const budgetDelta =
    baseVer && targetVer ? Number(targetVer.budget) - Number(baseVer.budget) : 0;
  const pctDelta =
    baseVer && baseVer.budget > 0 ? (budgetDelta / Number(baseVer.budget)) * 100 : 0;

  return (
    <div className="flex flex-col gap-4 pt-2">
      {/* Side-by-Side Diff Comparator */}
      {sorted.length >= 2 && baseVer && targetVer && (
        <section className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RiGitBranchLine className="size-4 text-accent-600" aria-hidden />
              <h4 className="text-body-medium text-text-primary">Version diff comparator</h4>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'budget', 'audience', 'channel', 'kpi'] as ClauseFilter[]).map((clause) => (
                <button
                  key={clause}
                  type="button"
                  onClick={() => setClauseFilter(clause)}
                  className={cx(
                    'cursor-pointer rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize transition-colors',
                    clauseFilter === clause
                      ? 'border-accent-600 bg-accent-600 text-white'
                      : 'border-border-button-default bg-background-primary-default text-text-secondary hover:text-text-primary',
                  )}
                >
                  {clause}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1 text-caption-1-medium text-text-secondary">
              Base version
              <select
                value={baseVer.version_id}
                onChange={(e) => setBaseId(e.target.value)}
                className="rounded-xl border border-border-button-default bg-background-primary-default px-2.5 py-1.5 text-body-2-medium text-text-primary"
              >
                {sorted.map((v) => (
                  <option key={v.version_id} value={v.version_id}>
                    v{v.version_no} · {formatMoney(v.budget)}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-caption-1-medium text-text-secondary">
              Compare against
              <select
                value={targetVer.version_id}
                onChange={(e) => setTargetId(e.target.value)}
                className="rounded-xl border border-border-button-default bg-background-primary-default px-2.5 py-1.5 text-body-2-medium text-text-primary"
              >
                {sorted.map((v) => (
                  <option key={v.version_id} value={v.version_id}>
                    v{v.version_no} · {formatMoney(v.budget)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(clauseFilter === 'all' || clauseFilter === 'budget') && (
              <div className="rounded-xl border border-border-button-default bg-background-primary-default p-3">
                <div className="flex items-center justify-between">
                  <span className="text-caption-1-semibold text-text-tertiary">Budget change</span>
                  <Chip
                    variant="caption"
                    color={budgetDelta > 0 ? 'yellow' : budgetDelta < 0 ? 'lime' : 'neutral'}
                  >
                    {budgetDelta >= 0 ? '+' : ''}
                    {formatMoney(budgetDelta)} ({pctDelta >= 0 ? '+' : ''}
                    {pctDelta.toFixed(1)}%)
                  </Chip>
                </div>
                <div className="mt-1.5 flex items-center gap-2 text-body-2-medium tabular-nums">
                  <span className="text-text-tertiary line-through">
                    {formatMoney(baseVer.budget)}
                  </span>
                  <span className="text-text-primary">→ {formatMoney(targetVer.budget)}</span>
                </div>
              </div>
            )}

            {(clauseFilter === 'all' || clauseFilter === 'channel') && (
              <div className="rounded-xl border border-border-button-default bg-background-primary-default p-3">
                <span className="text-caption-1-semibold text-text-tertiary">Channel lane</span>
                <div className="mt-1.5 flex items-center gap-2 text-body-2-medium">
                  <span
                    className={
                      baseVer.channel !== targetVer.channel
                        ? 'text-text-tertiary line-through'
                        : 'text-text-secondary'
                    }
                  >
                    {baseVer.channel}
                  </span>
                  <span className="text-text-primary">→ {targetVer.channel}</span>
                </div>
              </div>
            )}

            {(clauseFilter === 'all' || clauseFilter === 'audience') && (
              <div className="rounded-xl border border-border-button-default bg-background-primary-default p-3 sm:col-span-2">
                <span className="text-caption-1-semibold text-text-tertiary">Target audience</span>
                <div className="mt-1 grid grid-cols-1 gap-2 text-caption-1-regular sm:grid-cols-2">
                  <div className="rounded-lg bg-background-secondary-default p-2 text-text-secondary">
                    v{baseVer.version_no}: {baseVer.target_audience}
                  </div>
                  <div className="rounded-lg bg-background-secondary-default p-2 text-text-primary">
                    v{targetVer.version_no}: {targetVer.target_audience}
                  </div>
                </div>
              </div>
            )}

            {(clauseFilter === 'all' || clauseFilter === 'kpi') && (
              <div className="rounded-xl border border-border-button-default bg-background-primary-default p-3 sm:col-span-2">
                <span className="text-caption-1-semibold text-text-tertiary">KPI shifts</span>
                <div className="mt-1.5 grid grid-cols-2 gap-2 text-caption-1-medium tabular-nums sm:grid-cols-4">
                  <div>
                    <span className="text-text-tertiary">CVR: </span>
                    {baseVer.kpi_projected?.conversionRate.toFixed(1)}% →{' '}
                    {targetVer.kpi_projected?.conversionRate.toFixed(1)}%
                  </div>
                  <div>
                    <span className="text-text-tertiary">ROI: </span>
                    {baseVer.kpi_projected?.roi.toFixed(1)}x →{' '}
                    {targetVer.kpi_projected?.roi.toFixed(1)}x
                  </div>
                  <div>
                    <span className="text-text-tertiary">CPA: </span>$
                    {baseVer.kpi_projected?.cpa.toFixed(0)} → $
                    {targetVer.kpi_projected?.cpa.toFixed(0)}
                  </div>
                  <div>
                    <span className="text-text-tertiary">AOV: </span>$
                    {baseVer.kpi_projected?.aov.toFixed(0)} → $
                    {targetVer.kpi_projected?.aov.toFixed(0)}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Immutable Version Lineage Cards with Per-Version Budget Delta */}
      <div className="flex flex-col gap-3">
        {sorted.map((v, idx) => {
          const prev = idx > 0 ? sorted[idx - 1] : null;
          const delta = prev ? Number(v.budget) - Number(prev.budget) : null;
          const decision = decisions.find((d) => d.version_id === v.version_id);
          const isHead = v.version_id === currentVersionId;

          return (
            <div
              key={v.version_id}
              className={cx(
                'flex flex-col gap-2.5 rounded-2xl border p-4',
                isHead
                  ? 'border-accent-500/60 bg-background-secondary-default shadow-card'
                  : 'border-border-button-default bg-background-secondary-default',
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge color={isHead ? 'primary' : 'neutral'}>
                    v{v.version_no} {isHead ? '· Head' : ''}
                  </Badge>
                  <Chip variant="caption" color={channelChipColor(v.channel)}>
                    {v.channel}
                  </Chip>
                  <span className="text-body-medium text-text-primary tabular-nums">
                    {formatMoney(v.budget)}
                  </span>
                  {delta !== null && delta !== 0 && (
                    <Chip variant="caption" color={delta > 0 ? 'yellow' : 'lime'}>
                      {delta > 0 ? '+' : ''}
                      {formatMoney(delta)} vs v{prev!.version_no}
                    </Chip>
                  )}
                </div>
                <span className="text-caption-1-medium text-text-tertiary">
                  {formatRelativeTime(v.created_at)}
                </span>
              </div>

              <p className="text-body-regular text-text-primary">{v.objective}</p>
              <p className="text-body-2-regular text-text-secondary">
                Audience: {v.target_audience}
              </p>

              {decision && (
                <div className="flex items-start gap-2 rounded-xl border border-separator-border bg-background-inner-default px-3 py-2">
                  <Chip
                    variant="caption"
                    color={
                      decision.decision === 'APPROVED'
                        ? 'lime'
                        : decision.decision === 'CHANGES_REQUESTED'
                          ? 'orange'
                          : 'rose'
                    }
                  >
                    {decision.decision.replaceAll('_', ' ')}
                  </Chip>
                  <span className="text-body-2-regular text-text-secondary">
                    {decision.reviewer_name || 'Reviewer'}: {decision.reason}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CampaignAuditTimeline({ items }: { items: AuditEventItem[] }) {
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border-button-default bg-background-secondary-default p-6 text-center">
        <RiHistoryLine className="size-6 text-foreground-icon-tertiary" aria-hidden />
        <p className="text-body-medium text-text-primary">No immutable audit events yet</p>
      </div>
    );
  }

  return (
    <div className="divide-y divide-separator-border overflow-hidden rounded-2xl border border-border-button-default bg-background-secondary-default">
      {items.map((ev) => (
        <div key={ev.event_id} className="flex flex-col gap-1 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RiShieldCheckLine className="size-4 text-accent-600" aria-hidden />
              <span className="text-body-2-semibold text-text-primary">{ev.event_type}</span>
              {ev.new_state && <Badge color="neutral">{ev.new_state}</Badge>}
            </div>
            <span className="text-caption-1-regular text-text-tertiary tabular-nums">
              {ev.actor_name || 'System'} · {formatRelativeTime(ev.occurred_at)}
            </span>
          </div>
          <p className="text-body-2-regular text-text-secondary">{ev.summary}</p>
          {ev.details && (
            <p className="rounded-lg bg-background-primary-default px-2.5 py-1.5 text-caption-1-regular text-text-tertiary">
              {ev.details}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

