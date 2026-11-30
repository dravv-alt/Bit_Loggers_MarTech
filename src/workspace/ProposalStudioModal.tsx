import { useEffect, useMemo, useState } from 'react';
import {
  RiAlertLine,
  RiEyeLine,
  RiGitBranchLine,
  RiLockLine,
  RiSaveLine,
  RiSendPlaneLine,
  RiSparkling2Line,
  RiWifiOffLine,
} from '@remixicon/react';
import { AgentThinking } from '@/components/application/agent-thinking/agent-thinking';
import { Badge } from '@/components/base/badges/badge';
import { Chip } from '@/components/base/badges/chip';
import { Button } from '@/components/base/buttons/button';
import { CloseButton } from '@/components/base/buttons/close-button';
import { Input } from '@/components/base/input/input';
import { Textarea } from '@/components/base/textarea/textarea';
import { cx } from '@/utils/cx';
import { AdMockupPreview } from './AdMockupPreview';
import { colorForChannel } from './marketing/SpendByChannelCard';
import type { Campaign, KpiMetrics, WorkspaceUser } from './types';
import { formatMoney, workspaceApi } from './workspaceApi';

const CHANNELS = ['Social', 'Search', 'Email', 'Display', 'Video', 'Influencer'];
const BUDGET_PRESETS = [10000, 18000, 25000, 50000, 75000];
const QUICK_STARTERS = [
  {
    label: 'Summer Solar Flash Sale (Social)',
    channel: 'Social',
    budget: 24000,
    prompt: 'Summer Solar Flash Sale on Social targeting homeowners with zero-down financing incentives',
  },
  {
    label: 'Black Friday VIP Early Access (Email)',
    channel: 'Email',
    budget: 18500,
    prompt: 'Black Friday VIP Early Access email retention campaign for repeat enterprise customers',
  },
  {
    label: 'Enterprise AI Copilot Rollout (Search)',
    channel: 'Search',
    budget: 42000,
    prompt: 'Enterprise AI Copilot Launch on Search capturing high-intent B2B engineering leads',
  },
];

interface ConflictDraft {
  serverVersionNo: number;
  serverBudget: number;
  serverChannel: string;
  serverAudience: string;
  serverObjective: string;
  pickBudget: 'mine' | 'theirs';
  pickChannel: 'mine' | 'theirs';
  pickAudience: 'mine' | 'theirs';
  pickObjective: 'mine' | 'theirs';
}

export function ProposalStudioModal({
  isOpen,
  campaign,
  currentUser,
  onClose,
  onSaved,
  onNotify,
}: {
  isOpen: boolean;
  campaign: Campaign | null;
  currentUser: WorkspaceUser;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onNotify: (title: string, description: string, status?: 'success' | 'error' | 'information') => void;
}) {
  const isEditing = Boolean(campaign);
  const curVer = campaign?.current_version;

  const [title, setTitle] = useState('');
  const [channel, setChannel] = useState('Social');
  const [budget, setBudget] = useState('18000');
  const [objective, setObjective] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiSummary, setAiSummary] = useState('');
  const [kpi, setKpi] = useState<KpiMetrics>({
    conversionRate: 4.2,
    ctr: 4.8,
    roi: 4.6,
    cpa: 22.0,
    aov: 135.0,
  });
  const [generatingAi, setGeneratingAi] = useState(false);
  const [summarizingAi, setSummarizingAi] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(true);
  const [leaseExpiresAt, setLeaseExpiresAt] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [conflict, setConflict] = useState<ConflictDraft | null>(null);
  const [offlineKey, setOfflineKey] = useState('');

  const flags = isOpen ? workspaceApi.getSimulationFlags() : null;

  useEffect(() => {
    if (!isOpen) return;
    setTitle(campaign?.title || '');
    setChannel(curVer?.channel || campaign?.channel || 'Social');
    setBudget(String(curVer?.budget ?? campaign?.budget ?? 18000));
    setObjective(curVer?.objective || campaign?.objective || '');
    setTargetAudience(curVer?.target_audience || campaign?.target_audience || '');
    setAiSummary(curVer?.ai_summary || '');
    setAiPrompt('');
    setConflict(null);
    setOfflineKey(`#K-${Math.random().toString(16).slice(2, 6).toUpperCase()}`);
    setKpi(
      curVer?.kpi_projected || {
        conversionRate: 4.2,
        ctr: 4.8,
        roi: 4.6,
        cpa: 22.0,
        aov: 135.0,
      },
    );

    let acquiredByModal = false;
    if (campaign) {
      workspaceApi.acquireLock(campaign.campaign_id, currentUser).then((res) => {
        if (res?.expires_at) setLeaseExpiresAt(String(res.expires_at));
        if (res?.granted) acquiredByModal = true;
      });
    } else {
      setLeaseExpiresAt(null);
    }

    return () => {
      if (campaign && acquiredByModal) {
        workspaceApi.releaseLock(campaign.campaign_id, currentUser);
      }
    };
  }, [isOpen, campaign?.campaign_id]);

  useEffect(() => {
    if (!isOpen || !leaseExpiresAt) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [isOpen, leaseExpiresAt]);

  const numericBudget = Math.max(500, Number(budget) || 18000);
  const dailyPace = numericBudget / 14;
  const ceilingPct = Math.min(100, Math.round((numericBudget / 80000) * 100));

  const budgetChanged = isEditing && Number(curVer?.budget ?? campaign?.budget ?? 0) !== numericBudget;
  const audienceChanged =
    isEditing &&
    (curVer?.target_audience || campaign?.target_audience || '').trim() !== targetAudience.trim();

  const leaseRemaining = useMemo(() => {
    if (!leaseExpiresAt) return null;
    const sec = Math.max(0, Math.floor((Date.parse(leaseExpiresAt) - nowMs) / 1000));
    return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  }, [leaseExpiresAt, nowMs]);

  if (!isOpen) return null;

  const recalcForecastForBudget = (nextBudget: number) => {
    setBudget(String(nextBudget));
    const efficiencyBoost = nextBudget > 45000 ? 0.94 : nextBudget < 15000 ? 1.06 : 1.0;
    const lookalike = targetAudience.toLowerCase().includes('lookalike') ? 1.08 : 1.0;
    setKpi((prev) => ({
      ...prev,
      conversionRate: Number((4.1 * lookalike * efficiencyBoost).toFixed(1)),
      roi: Number((4.4 * lookalike * efficiencyBoost).toFixed(1)),
      cpa: Number((23.5 / (lookalike * efficiencyBoost)).toFixed(1)),
    }));
  };

  const handleGenerateAi = async (customPrompt?: string, customChannel?: string, customBudget?: number) => {
    setGeneratingAi(true);
    try {
      const draft = await workspaceApi.draftWithAI(
        {
          prompt: customPrompt ?? (aiPrompt || title || 'Q4 Customer Acquisition Sprint'),
          title,
          channel: customChannel ?? channel,
          budget: customBudget ?? numericBudget,
        },
        currentUser,
      );
      if (draft.title) setTitle(draft.title);
      if (draft.objective) setObjective(draft.objective);
      if (draft.target_audience) setTargetAudience(draft.target_audience);
      if (draft.channel) setChannel(draft.channel);
      if (draft.budget) setBudget(String(draft.budget));
      if (draft.kpi_projected) setKpi(draft.kpi_projected);
      if (draft.ai_summary) setAiSummary(draft.ai_summary);
      onNotify('Proposal brief synthesized', 'Review generated targets and submit when ready.', 'success');
    } catch (err: unknown) {
      onNotify('AI assist failed', (err as Error).message, 'error');
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleSummarize = async () => {
    setSummarizingAi(true);
    try {
      const summary = await workspaceApi.summarizeWithAI(
        {
          title: title || 'Untitled campaign',
          channel,
          budget: numericBudget,
          objective: objective || 'Conversion growth',
          target_audience: targetAudience || 'Qualified buyers',
        },
        currentUser,
      );
      setAiSummary(summary);
      onNotify('Executive summary updated', 'Governance note refreshed from current brief inputs.', 'success');
    } catch (err: unknown) {
      onNotify('Summarization blocked', (err as Error).message, 'error');
    } finally {
      setSummarizingAi(false);
    }
  };

  const handleSimulateConflict = () => {
    const serverBud = numericBudget + 4500;
    setConflict({
      serverVersionNo: (curVer?.version_no ?? 1) + 1,
      serverBudget: serverBud,
      serverChannel: channel === 'Search' ? 'Social' : 'Search',
      serverAudience: 'High-intent Enterprise RevOps cohort (Q4 suppressed list applied)',
      serverObjective: `${objective || 'Acquisition surge'} + strict regional CPA ceiling compliance.`,
      pickBudget: 'mine',
      pickChannel: 'mine',
      pickAudience: 'theirs',
      pickObjective: 'mine',
    });
  };

  const handleApplyMergedConflict = () => {
    if (!conflict) return;
    if (conflict.pickBudget === 'theirs') setBudget(String(conflict.serverBudget));
    if (conflict.pickChannel === 'theirs') setChannel(conflict.serverChannel);
    if (conflict.pickAudience === 'theirs') setTargetAudience(conflict.serverAudience);
    if (conflict.pickObjective === 'theirs') setObjective(conflict.serverObjective);
    setConflict(null);
    onNotify(
      'Conflict fields merged',
      'Resolved edits cleanly against server HEAD. Save when ready.',
      'success',
    );
  };

  const handleCommit = async (submitDirectly: boolean) => {
    if (!title.trim() || !objective.trim() || !targetAudience.trim()) {
      onNotify(
        'Missing required fields',
        'Title, objective, and target audience must all be filled out.',
        'error',
      );
      return;
    }

    const payload = {
      title: title.trim(),
      channel,
      budget: numericBudget,
      objective: objective.trim(),
      target_audience: targetAudience.trim(),
      kpi_projected: kpi,
      ai_summary: aiSummary || undefined,
    };

    // If offline simulation mode is enabled, queue cleanly in the Idempotent Sync Queue!
    if (workspaceApi.getSimulationFlags().isOfflineSimulated) {
      workspaceApi.enqueueSyncAction({
        action_type: isEditing ? 'UPDATE_CAMPAIGN' : 'CREATE_CAMPAIGN',
        title: payload.title,
        campaign_id: campaign?.campaign_id,
        expected_version: curVer?.version_no,
        idempotency_key: offlineKey || `idem-${Date.now().toString(16)}`,
        payload,
      });
      onNotify(
        'Queued offline mutation',
        `Saved ${payload.title} under key ${offlineKey}. Replay in Governance → Sync Queue.`,
        'information',
      );
      await onSaved();
      onClose();
      return;
    }

    setSaving(true);
    try {
      const saved =
        isEditing && campaign
          ? await workspaceApi.updateCampaign(
              campaign.campaign_id,
              payload,
              currentUser,
              curVer?.version_no,
            )
          : await workspaceApi.createCampaign(payload, currentUser);

      if (submitDirectly) {
        await workspaceApi.submitCampaign(saved.campaign_id, currentUser);
      }

      onNotify(
        submitDirectly ? 'Submitted for reviewer signoff' : 'Draft version saved',
        `${saved.title} · version v${saved.current_version?.version_no ?? 1}`,
        'success',
      );
      await onSaved();
      onClose();
    } catch (err: unknown) {
      const errObj = err as { status?: number; message?: string };
      if (errObj?.status === 409) {
        handleSimulateConflict();
        onNotify('Version conflict (409)', 'Someone updated this brief on the server. Resolve fields below.', 'error');
      } else {
        onNotify('Could not save brief', errObj.message || 'Save failed', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? 'Revise campaign brief' : 'Author campaign proposal'}
        className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default shadow-waitlist"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator-border px-6 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-title-2-semibold text-text-primary">
              {isEditing ? `Revise ${campaign?.title}` : 'New campaign proposal'}
            </h2>
            <Badge color="neutral">
              {isEditing ? `Creates v${(curVer?.version_no ?? 1) + 1}` : 'Creates v1'}
            </Badge>
            {leaseRemaining && (
              <Chip variant="caption" color="cyan">
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <RiLockLine className="size-3" aria-hidden />
                  Lease {leaseRemaining}
                </span>
              </Chip>
            )}
            {flags?.isOfflineSimulated && (
              <Chip variant="caption" color="orange">
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <RiWifiOffLine className="size-3" aria-hidden />
                  Offline {offlineKey}
                </span>
              </Chip>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="xs"
              variant="ghost"
              leadingIcon={RiEyeLine}
              onClick={() => setShowPreview((v) => !v)}
            >
              {showPreview ? 'Hide ad preview' : 'Show ad preview'}
            </Button>
            <CloseButton aria-label="Close proposal studio" onClick={onClose} />
          </div>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
          {/* Stale Save 409 Conflict Merge Resolver */}
          {conflict && (
            <div className="flex flex-col gap-3 rounded-2xl border border-status-rose-border bg-status-rose-bg/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-status-rose-text">
                  <RiAlertLine className="size-4" aria-hidden />
                  <span className="text-body-medium">
                    Version conflict vs server HEAD v{conflict.serverVersionNo}
                  </span>
                </div>
                <div className="flex gap-2">
                  <Button size="xs" variant="ghost" onClick={() => setConflict(null)}>
                    Discard
                  </Button>
                  <Button size="xs" variant="primary" onClick={handleApplyMergedConflict}>
                    Merge & continue
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-xl border border-border-button-default bg-background-primary-default p-2.5">
                  <div className="min-w-0">
                    <div className="text-[11px] text-text-tertiary">Budget</div>
                    <div className="text-caption-1-medium text-text-primary tabular-nums">
                      Mine: {formatMoney(numericBudget)} vs Server: {formatMoney(conflict.serverBudget)}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      size="xs"
                      variant={conflict.pickBudget === 'mine' ? 'primary' : 'secondary'}
                      onClick={() => setConflict({ ...conflict, pickBudget: 'mine' })}
                    >
                      Mine
                    </Button>
                    <Button
                      size="xs"
                      variant={conflict.pickBudget === 'theirs' ? 'primary' : 'secondary'}
                      onClick={() => setConflict({ ...conflict, pickBudget: 'theirs' })}
                    >
                      Theirs
                    </Button>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-border-button-default bg-background-primary-default p-2.5">
                  <div className="min-w-0">
                    <div className="text-[11px] text-text-tertiary">Channel</div>
                    <div className="text-caption-1-medium text-text-primary">
                      Mine: {channel} vs Server: {conflict.serverChannel}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      size="xs"
                      variant={conflict.pickChannel === 'mine' ? 'primary' : 'secondary'}
                      onClick={() => setConflict({ ...conflict, pickChannel: 'mine' })}
                    >
                      Mine
                    </Button>
                    <Button
                      size="xs"
                      variant={conflict.pickChannel === 'theirs' ? 'primary' : 'secondary'}
                      onClick={() => setConflict({ ...conflict, pickChannel: 'theirs' })}
                    >
                      Theirs
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Agentic AI Brief Assistant + Quick Starters */}
          <div className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RiSparkling2Line className="size-4 text-accent-600" aria-hidden />
                <span className="text-body-medium text-text-primary">AI brief assistant</span>
                {flags?.isGeminiFailing && <Chip variant="caption" color="rose">Outage simulated</Chip>}
              </div>
              {generatingAi && (
                <AgentThinking variant="stars" label="Synthesizing KPI targets" showTimer />
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_STARTERS.map((starter) => (
                <button
                  key={starter.label}
                  type="button"
                  onClick={() => {
                    setAiPrompt(starter.prompt);
                    setChannel(starter.channel);
                    setBudget(String(starter.budget));
                    handleGenerateAi(starter.prompt, starter.channel, starter.budget);
                  }}
                  className="cursor-pointer rounded-full border border-border-button-default bg-background-primary-default px-2.5 py-1 text-caption-1-medium text-text-secondary transition-colors hover:border-accent-500 hover:text-text-primary"
                >
                  {starter.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="flex-1">
                <Input
                  placeholder="Describe launch goal, offer, or audience segment…"
                  value={aiPrompt}
                  onChange={setAiPrompt}
                  aria-label="AI brief prompt"
                />
              </div>
              <Button
                variant="secondary"
                size="medium"
                leadingIcon={RiSparkling2Line}
                onClick={() => handleGenerateAi()}
                disabled={generatingAi}
              >
                {generatingAi ? 'Generating…' : 'Draft brief'}
              </Button>
            </div>
          </div>

          <Input
            label="Campaign title"
            placeholder="e.g. Q4 Enterprise Launch"
            value={title}
            onChange={setTitle}
            isRequired
          />

          {/* Visual Channel Selector Cards */}
          <div className="flex flex-col gap-2">
            <span className="text-body-2-medium text-text-primary">Primary channel</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
              {CHANNELS.map((ch) => {
                const selected = channel === ch;
                return (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setChannel(ch)}
                    className={cx(
                      'flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-caption-1-medium transition-colors',
                      selected
                        ? 'border-accent-600 bg-background-secondary-default text-text-primary shadow-card'
                        : 'border-border-button-default bg-background-primary-default text-text-secondary hover:text-text-primary',
                    )}
                  >
                    <span
                      className="size-2 rounded-full"
                      style={{ backgroundColor: colorForChannel(ch) }}
                      aria-hidden
                    />
                    <span>{ch}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mechanical Scale Budget Slider + Quick Presets + Daily Pacing */}
          <div className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-body-2-medium text-text-primary">Total budget allocation</span>
                {budgetChanged && (
                  <Chip variant="caption" color="yellow">
                    <span className="inline-flex items-center gap-1">
                      <RiGitBranchLine className="size-3" aria-hidden />
                      Creates immutable v{(curVer?.version_no ?? 1) + 1}
                    </span>
                  </Chip>
                )}
              </div>
              <span className="text-body-2-medium text-text-secondary tabular-nums">
                {formatMoney(dailyPace)} / day (14d window)
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-center">
              <div className="sm:col-span-4">
                <Input
                  label="Amount (USD)"
                  type="number"
                  size="small"
                  value={budget}
                  onChange={setBudget}
                  isRequired
                />
              </div>
              <div className="flex flex-col gap-1.5 sm:col-span-8">
                <input
                  type="range"
                  min={5000}
                  max={100000}
                  step={500}
                  value={Math.min(100000, Math.max(5000, numericBudget))}
                  onChange={(e) => recalcForecastForBudget(Number(e.target.value))}
                  aria-label="Budget mechanical scale slider"
                  className="h-2 w-full cursor-pointer accent-accent-600"
                />
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap gap-1">
                    {BUDGET_PRESETS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => recalcForecastForBudget(amt)}
                        className={cx(
                          'cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium tabular-nums transition-colors',
                          numericBudget === amt
                            ? 'border-accent-600 bg-accent-600 text-white'
                            : 'border-border-button-default bg-background-primary-default text-text-secondary hover:text-text-primary',
                        )}
                      >
                        ${amt / 1000}K
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] text-text-tertiary tabular-nums">
                    {ceilingPct}% of tier limit ($80K)
                  </span>
                </div>
              </div>
            </div>
          </div>

          <Textarea
            label="Campaign objective"
            placeholder="State measurable conversion goals, offer positioning, and guardrails…"
            rows={3}
            value={objective}
            onChange={setObjective}
            isRequired
          />

          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-body-2-medium text-text-primary">Target audience segment</span>
              {audienceChanged && (
                <Chip variant="caption" color="orange">
                  Modifying audience triggers mandatory compliance re-review
                </Chip>
              )}
            </div>
            <Textarea
              aria-label="Target audience segment"
              placeholder="Specify buyer cohort, exclusions, and regional constraints…"
              rows={2}
              value={targetAudience}
              onChange={setTargetAudience}
              isRequired
            />
          </div>

          {/* 5 Mandatory Projected KPIs + AI Executive Governance Summary */}
          <div className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-body-medium text-text-primary">Projected KPI targets</span>
              <Button
                size="xs"
                variant="secondary"
                leadingIcon={RiSparkling2Line}
                disabled={summarizingAi}
                onClick={handleSummarize}
              >
                {summarizingAi ? 'Summarizing…' : 'Summarize brief'}
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <Input
                label="CVR (%)"
                size="small"
                type="number"
                value={String(kpi.conversionRate)}
                onChange={(v) => setKpi({ ...kpi, conversionRate: Number(v) || 0 })}
              />
              <Input
                label="CTR (%)"
                size="small"
                type="number"
                value={String(kpi.ctr)}
                onChange={(v) => setKpi({ ...kpi, ctr: Number(v) || 0 })}
              />
              <Input
                label="ROI (x)"
                size="small"
                type="number"
                value={String(kpi.roi)}
                onChange={(v) => setKpi({ ...kpi, roi: Number(v) || 0 })}
              />
              <Input
                label="CPA ($)"
                size="small"
                type="number"
                value={String(kpi.cpa)}
                onChange={(v) => setKpi({ ...kpi, cpa: Number(v) || 0 })}
              />
              <Input
                label="AOV ($)"
                size="small"
                type="number"
                value={String(kpi.aov)}
                onChange={(v) => setKpi({ ...kpi, aov: Number(v) || 0 })}
              />
            </div>
            {aiSummary && (
              <div className="rounded-xl border border-border-button-default bg-background-primary-default p-3 text-caption-1-regular text-text-secondary">
                <span className="font-medium text-text-primary">Executive summary: </span>
                {aiSummary}
              </div>
            )}
          </div>

          {/* Live Creative Placement Preview */}
          {showPreview && (
            <AdMockupPreview
              title={title}
              channel={channel}
              budget={numericBudget}
              objective={objective}
              targetAudience={targetAudience}
              ctr={kpi.ctr}
              conversionRate={kpi.conversionRate}
              compact
            />
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-separator-border px-6 py-4">
          {isEditing ? (
            <Button size="small" variant="ghost" onClick={handleSimulateConflict}>
              Test 409 conflict
            </Button>
          ) : (
            <span className="text-caption-1-regular text-text-tertiary">
              Creates immutable v1 record with idempotent guard
            </span>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              leadingIcon={RiSaveLine}
              onClick={() => handleCommit(false)}
              disabled={saving || generatingAi}
            >
              {flags?.isOfflineSimulated ? 'Queue offline draft' : 'Save draft'}
            </Button>
            <Button
              variant="primary"
              leadingIcon={RiSendPlaneLine}
              onClick={() => handleCommit(true)}
              disabled={saving || generatingAi}
            >
              {saving ? 'Submitting…' : generatingAi ? 'Drafting with AI…' : 'Save & submit for review'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
