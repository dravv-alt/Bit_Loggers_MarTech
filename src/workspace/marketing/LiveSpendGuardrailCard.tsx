import { useState } from 'react';
import {
  RiErrorWarningFill,
  RiPauseCircleLine,
  RiPlayCircleLine,
  RiShieldCheckLine,
} from '@remixicon/react';
import { Badge } from '@/components/base/badges/badge';
import { Chip } from '@/components/base/badges/chip';
import { Button } from '@/components/base/buttons/button';
import { Input } from '@/components/base/input/input';
import { cx } from '@/utils/cx';
import type { SpendGuardrailState, WorkspaceUser } from '../types';
import { workspaceApi } from '../workspaceApi';

const CHANNEL_CPA_ROWS = [
  { label: 'Social · Lookalike', cpa: 21.4, cellsActive: 8 },
  { label: 'Search · Brand Intent', cpa: 19.2, cellsActive: 7 },
  { label: 'Display · Retargeting', cpa: 26.8, cellsActive: 10 },
];

export function LiveSpendGuardrailCard({
  currentUser,
  onAuditRecorded,
  onNotify,
}: {
  currentUser: WorkspaceUser;
  onAuditRecorded: () => void;
  onNotify: (title: string, description: string, status?: 'success' | 'error' | 'information') => void;
}) {
  const [guardrail, setGuardrail] = useState<SpendGuardrailState>(() =>
    workspaceApi.getSpendGuardrail(),
  );
  const [overrideReason, setOverrideReason] = useState('');
  const [showOverrideInput, setShowOverrideInput] = useState(false);

  const ceilingRatio = Math.min(
    1,
    guardrail.activeCpa / Math.max(guardrail.cpaCeiling * 1.25, 1),
  );
  const filledCells = Math.round(ceilingRatio * 40);
  const thresholdCell = Math.min(39, Math.round((guardrail.cpaCeiling / (guardrail.cpaCeiling * 1.25)) * 40));

  const handleTogglePause = () => {
    if (!guardrail.isPaused) {
      const next = workspaceApi.updateSpendGuardrail(
        {
          isPaused: true,
          reason:
            overrideReason.trim() ||
            `Delivery manually paused at $${guardrail.cpaCeiling.toFixed(2)} CPA ceiling guard.`,
        },
        currentUser,
      );
      setGuardrail(next);
      setOverrideReason('');
      setShowOverrideInput(false);
      onAuditRecorded();
      onNotify(
        'Delivery paused at guardrail',
        'Spend pacing paused and logged to the Governance audit trail.',
        'information',
      );
      return;
    }

    if (!showOverrideInput) {
      setShowOverrideInput(true);
      return;
    }
    if (!overrideReason.trim()) {
      onNotify(
        'Override reason required',
        'Enter an explicit written justification before resuming paused spend delivery.',
        'error',
      );
      return;
    }
    const next = workspaceApi.updateSpendGuardrail(
      {
        isPaused: false,
        reason: overrideReason.trim(),
      },
      currentUser,
    );
    setGuardrail(next);
    setOverrideReason('');
    setShowOverrideInput(false);
    onAuditRecorded();
    onNotify(
      'Delivery resumed with audit trail',
      'Spend override justification committed to audit log.',
      'success',
    );
  };

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border-button-default bg-background-secondary-default p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {guardrail.isPaused ? (
            <RiErrorWarningFill className="size-5 text-status-rose-text" aria-hidden />
          ) : (
            <RiShieldCheckLine className="size-5 text-status-lime-text" aria-hidden />
          )}
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-headline-medium text-text-primary">
                Live spend meter & CPA ceiling guardrail
              </h3>
              <Chip variant="bold" color={guardrail.isPaused ? 'rose' : 'lime'}>
                {guardrail.isPaused ? 'Paused at ceiling' : 'Running'}
              </Chip>
            </div>
            <p className="text-caption-1-regular text-text-secondary tabular-nums">
              Current blended CPA ${guardrail.activeCpa.toFixed(2)} vs approved ceiling $
              {guardrail.cpaCeiling.toFixed(2)}.
            </p>
          </div>
        </div>

        <Button
          size="small"
          variant={guardrail.isPaused ? 'primary' : 'secondary'}
          leadingIcon={guardrail.isPaused ? RiPlayCircleLine : RiPauseCircleLine}
          onClick={handleTogglePause}
        >
          {guardrail.isPaused
            ? showOverrideInput
              ? 'Confirm & resume delivery'
              : 'Resume with override'
            : 'Pause delivery'}
        </Button>
      </div>

      {/* 40-cell (2x20) live spend matrix with ceiling tick marker */}
      <div className="flex flex-col gap-2 rounded-xl border border-border-button-default bg-background-primary-default p-3.5">
        <div className="flex items-center justify-between text-caption-1-medium text-text-tertiary">
          <span>Portfolio 40-cell burn cadence</span>
          <span className="tabular-nums">
            Ceiling tick @ cell {thresholdCell + 1} (${guardrail.cpaCeiling.toFixed(2)})
          </span>
        </div>
        <div
          className="grid gap-1"
          style={{ gridTemplateColumns: 'repeat(20, minmax(0, 1fr))' }}
        >
          {Array.from({ length: 40 }, (_, i) => {
            const isFilled = i < filledCells;
            const isCeilingCell = i === thresholdCell;
            const overCeiling = i > thresholdCell && isFilled;
            return (
              <div
                key={i}
                title={`Slot ${i + 1}${isCeilingCell ? ' (CPA ceiling threshold)' : ''}`}
                className={cx(
                  'h-4 rounded-[4px] transition-colors',
                  isCeilingCell && 'ring-2 ring-status-rose-text',
                  overCeiling
                    ? 'bg-status-rose-text'
                    : isFilled
                      ? guardrail.isPaused
                        ? 'bg-status-orange-text'
                        : 'bg-accent-600'
                      : 'bg-background-tertiary-default',
                )}
              />
            );
          })}
        </div>
      </div>

      {/* Mandatory written override reason gate */}
      {showOverrideInput && guardrail.isPaused && (
        <div className="flex flex-col gap-2 rounded-xl border border-status-orange-border bg-background-primary-default p-3.5">
          <Input
            label="Written override justification (logged to Governance Audit Trail)"
            placeholder="e.g. Verified enterprise conversions justify temporary $28 CPA window…"
            value={overrideReason}
            onChange={setOverrideReason}
            isRequired
          />
          <div className="flex justify-end gap-2">
            <Button size="xs" variant="ghost" onClick={() => setShowOverrideInput(false)}>
              Cancel
            </Button>
            <Button size="xs" variant="primary" onClick={handleTogglePause}>
              Confirm & resume delivery
            </Button>
          </div>
        </div>
      )}

      {/* Channel CPA 12-cell breakdown + latest override trail */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:col-span-8">
          {CHANNEL_CPA_ROWS.map((row) => (
            <div
              key={row.label}
              className="flex flex-col gap-1.5 rounded-xl border border-border-button-default bg-background-primary-default p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-caption-1-medium text-text-secondary">
                  {row.label}
                </span>
                <Chip
                  variant="caption"
                  color={row.cpa > guardrail.cpaCeiling ? 'yellow' : 'neutral'}
                >
                  ${row.cpa.toFixed(2)}
                </Chip>
              </div>
              <div className="grid grid-cols-12 gap-1">
                {Array.from({ length: 12 }, (_, idx) => (
                  <span
                    key={idx}
                    className={cx(
                      'h-2 rounded-[2px]',
                      idx < row.cellsActive
                        ? row.cpa > guardrail.cpaCeiling
                          ? 'bg-status-orange-text'
                          : 'bg-status-lime-text'
                        : 'bg-background-tertiary-default',
                    )}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-border-button-default bg-background-primary-default p-3 lg:col-span-4">
          <span className="text-caption-1-semibold text-text-tertiary">Latest guardrail event</span>
          {guardrail.overrideHistory[0] ? (
            <div className="mt-1">
              <div className="flex items-center gap-1.5 text-caption-1-medium text-text-primary">
                <span>{guardrail.overrideHistory[0].actorName}</span>
                <Badge color="neutral">{guardrail.overrideHistory[0].action}</Badge>
              </div>
              <p className="mt-0.5 line-clamp-2 text-caption-1-regular text-text-secondary">
                {guardrail.overrideHistory[0].reason}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
