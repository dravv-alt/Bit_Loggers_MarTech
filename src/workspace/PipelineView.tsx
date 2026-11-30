import { useEffect, useMemo, useState } from 'react';
import {
  RiArrowDownSLine,
  RiCalendarCheckLine,
  RiCalendarLine,
  RiCheckboxCircleLine,
  RiCheckDoubleLine,
  RiCoinsFill,
  RiDownload2Line,
  RiEditLine,
  RiEyeLine,
  RiFileCopyLine,
  RiHistoryLine,
  RiKanbanView2,
  RiLayoutGridLine,
  RiLockLine,
  RiMegaphoneFill,
  RiMore2Fill,
  RiSearchLine,
  RiSendPlaneLine,
  RiSparkling2Fill,
  RiTableLine,
  RiTimeLine,
} from '@remixicon/react';
import {
  StatCards,
  type Stat,
} from '@/components/application/dashboard/stat-cards';
import { Avatar } from '@/components/base/avatar/avatar';
import { Badge } from '@/components/base/badges/badge';
import { Chip } from '@/components/base/badges/chip';
import { StatusDot } from '@/components/base/badges/status-dot';
import { Button } from '@/components/base/buttons/button';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import {
  Dropdown,
  DropdownGroup,
  DropdownItem,
  DropdownPopover,
  DropdownTrigger,
} from '@/components/base/dropdown/dropdown';
import { InputBase } from '@/components/base/input/input';
import { Pagination } from '@/components/base/pagination/pagination';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Select, SelectItem } from '@/components/base/select/select';
import {
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from '@/components/base/table/table';
import { ChevronSortDown } from '@/components/foundations/icons/chevrons';
import { cx } from '@/utils/cx';
import {
  canCreateCampaign,
  evaluateCampaignCapabilities,
  normalizeCampaignStage,
} from './stateMachine';
import type { Campaign, WorkspaceUser } from './types';
import {
  channelChipColor,
  formatMoney,
  formatRelativeTime,
} from './workspaceApi';

const PIPELINE_COLUMNS = [
  { id: 'Draft', title: 'Drafts', dotColor: 'indigo' as const },
  { id: 'Submitted', title: 'Awaiting review', dotColor: 'yellow' as const },
  { id: 'ChangesRequested', title: 'Changes requested', dotColor: 'yellow' as const },
  { id: 'Approved', title: 'Approved', dotColor: 'green' as const },
  { id: 'Scheduled', title: 'Scheduled', dotColor: 'green' as const },
  { id: 'Rejected', title: 'Rejected', dotColor: 'rose' as const },
];

const CHANNELS = ['All', 'Social', 'Search', 'Email', 'Display', 'Video', 'Influencer'];
const SPEND_BUCKETS = [
  { id: 'All', label: 'All spend', test: () => true },
  { id: 'under-20k', label: 'Under $20K', test: (b: number) => b < 20000 },
  { id: '20k-50k', label: '$20K – $50K', test: (b: number) => b >= 20000 && b <= 50000 },
  { id: 'over-50k', label: 'Over $50K', test: (b: number) => b > 50000 },
];
const PAGE_SIZE = 6;

type SortField = 'updated' | 'title' | 'budget' | 'roi';

function stageDotColor(stage: string): 'green' | 'yellow' | 'indigo' | 'rose' {
  switch (stage) {
    case 'Approved':
    case 'Scheduled':
    case 'Completed':
      return 'green';
    case 'Submitted':
    case 'ChangesRequested':
      return 'yellow';
    case 'Rejected':
      return 'rose';
    default:
      return 'indigo';
  }
}

export function PipelineView({
  campaigns,
  currentUser,
  onInspectCampaign,
  onEditCampaign,
  onSubmitCampaign,
  onOpenSchedule,
  onDuplicateCampaign,
  onBatchSubmitCampaigns,
  onNotify,
}: {
  campaigns: Campaign[];
  currentUser: WorkspaceUser;
  onInspectCampaign: (campaignId: string, initialTab?: string) => void;
  onEditCampaign: (campaign: Campaign) => void;
  onSubmitCampaign: (campaignId: string) => void;
  onOpenSchedule: (campaignId: string) => void;
  onDuplicateCampaign?: (campaign: Campaign) => Promise<void> | void;
  onBatchSubmitCampaigns?: (campaignIds: string[]) => Promise<void> | void;
  onNotify?: (
    title: string,
    description: string,
    status?: 'success' | 'error' | 'information',
  ) => void;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [channelFilter, setChannelFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [spendFilter, setSpendFilter] = useState('All');
  const [viewMode, setViewMode] = useState<'board' | 'table'>('board');
  const [sortBy, setSortBy] = useState<SortField>('updated');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const bucket = SPEND_BUCKETS.find((b) => b.id === spendFilter) || SPEND_BUCKETS[0];
    const matching = campaigns.filter((c) => {
      const matchesQ =
        !q ||
        c.title.toLowerCase().includes(q) ||
        (c.objective || '').toLowerCase().includes(q) ||
        (c.owner_name || '').toLowerCase().includes(q);
      const matchesChannel = channelFilter === 'All' || c.channel === channelFilter;
      const matchesStatus =
        statusFilter === 'All' || normalizeCampaignStage(c.status) === statusFilter;
      const matchesSpend = bucket.test(Number(c.current_version?.budget ?? c.budget ?? 0));
      return matchesQ && matchesChannel && matchesStatus && matchesSpend;
    });

    matching.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'title':
          cmp = a.title.localeCompare(b.title);
          break;
        case 'budget':
          cmp =
            Number(a.current_version?.budget ?? a.budget ?? 0) -
            Number(b.current_version?.budget ?? b.budget ?? 0);
          break;
        case 'roi':
          cmp =
            (a.current_version?.kpi_projected?.roi ?? 0) -
            (b.current_version?.kpi_projected?.roi ?? 0);
          break;
        default:
          cmp = Date.parse(a.updated_at || '') - Date.parse(b.updated_at || '');
          break;
      }
      return sortAsc ? cmp : -cmp;
    });

    return matching;
  }, [campaigns, searchQuery, channelFilter, statusFilter, spendFilter, sortBy, sortAsc]);

  const toggleSort = (col: SortField) => {
    if (sortBy === col) {
      setSortAsc((prev) => !prev);
    } else {
      setSortBy(col);
      setSortAsc(col === 'title');
    }
    setPage(1);
  };

  const totalBudget = useMemo(
    () => campaigns.reduce((sum, c) => sum + Number(c.budget || 0), 0),
    [campaigns],
  );
  const reviewCount = useMemo(
    () => campaigns.filter((c) => normalizeCampaignStage(c.status) === 'Submitted').length,
    [campaigns],
  );
  const approvedOrLiveCount = useMemo(
    () =>
      campaigns.filter((c) => {
        const st = normalizeCampaignStage(c.status);
        return st === 'Approved' || st === 'Scheduled';
      }).length,
    [campaigns],
  );
  const avgProjectedRoi = useMemo(() => {
    const rois = campaigns
      .map((c) => c.current_version?.kpi_projected?.roi ?? 0)
      .filter((r) => r > 0);
    if (!rois.length) return 4.6;
    return rois.reduce((s, r) => s + r, 0) / rois.length;
  }, [campaigns]);

  const stats: Stat[] = [
    {
      icon: RiCoinsFill,
      label: 'Committed pipeline',
      value: formatMoney(totalBudget),
      delta: '+12.4%',
      deltaColor: 'lime',
      tone: 'blue',
      caption: `${campaigns.length} active proposals`,
      hint: 'Sum of current-version campaign budgets across all pipeline stages.',
    },
    {
      icon: RiTimeLine,
      label: 'Awaiting review',
      value: String(reviewCount),
      delta: reviewCount > 0 ? 'Needs signoff' : 'Clear',
      deltaColor: reviewCount > 0 ? 'neutral' : 'lime',
      tone: 'orange',
      caption: '24h review SLA',
      hint: 'Proposals locked to a submitted version waiting for reviewer signoff.',
    },
    {
      icon: RiCheckboxCircleLine,
      label: 'Approved & live',
      value: String(approvedOrLiveCount),
      delta: `${Math.round((approvedOrLiveCount / Math.max(1, campaigns.length)) * 100)}% ready`,
      deltaColor: 'lime',
      tone: 'emerald',
      caption: 'Flight ready',
      hint: 'Approved briefs ready for calendar scheduling or already live.',
    },
    {
      icon: RiSparkling2Fill,
      label: 'Blended ROI target',
      value: `${avgProjectedRoi.toFixed(1)}x`,
      delta: '+0.4x',
      deltaColor: 'lime',
      tone: 'purple',
      caption: 'Projected return',
      hint: 'Weighted projected return across current proposal versions.',
    },
  ];

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const pagedIds = pagedRows.map((c) => c.campaign_id);
  const selectedOnPage = pagedIds.filter((id) => selectedIds.has(id));
  const allPageSelected = pagedIds.length > 0 && selectedOnPage.length === pagedIds.length;
  const somePageSelected = selectedOnPage.length > 0 && !allPageSelected;

  const selectedCampaigns = campaigns.filter((c) => selectedIds.has(c.campaign_id));
  const submittableSelectedIds = selectedCampaigns
    .filter((c) => evaluateCampaignCapabilities(c, currentUser).canSubmit)
    .map((c) => c.campaign_id);

  const toggleRowSelection = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const toggleAllOnPage = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of pagedIds) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const handleExportCsv = (rowsToExport: Campaign[]) => {
    const header = ['Campaign ID', 'Title', 'Channel', 'Stage', 'Version', 'Budget', 'ROI', 'Owner'];
    const escape = (val: unknown) => `"${String(val ?? '').replaceAll('"', '""')}"`;
    const lines = [
      header.join(','),
      ...rowsToExport.map((c) =>
        [
          c.campaign_id,
          c.title,
          c.channel,
          normalizeCampaignStage(c.status),
          `v${c.current_version?.version_no ?? 1}`,
          Number(c.current_version?.budget ?? c.budget ?? 0),
          (c.current_version?.kpi_projected?.roi ?? 0).toFixed(1),
          c.owner_name || 'Alice Cooper',
        ]
          .map(escape)
          .join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `campaigngrid-export-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.(
      'CSV exported',
      `Downloaded ${rowsToExport.length} campaign row${rowsToExport.length === 1 ? '' : 's'}.`,
      'success',
    );
  };

  const reviewableCampaigns = useMemo(
    () =>
      campaigns.filter((c) => {
        const caps = evaluateCampaignCapabilities(c, currentUser);
        return caps.canReview;
      }),
    [campaigns, currentUser],
  );

  const hasActiveLocks = useMemo(
    () => campaigns.some((c) => Boolean(c.active_lock?.expires_at)),
    [campaigns],
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!hasActiveLocks) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveLocks]);

  return (
    <div className="flex flex-col gap-5">
      {/* KPI Overview Row (Genuine BoardUI Footer StatCards) */}
      <StatCards variant="footer" stats={stats} />

      {/* Actionable Reviewer Triage Banner */}
      {reviewableCampaigns.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-yellow-border bg-status-yellow-bg px-4 py-3 text-status-yellow-text">
          <div className="flex flex-col gap-0.5">
            <span className="text-body-medium">
              {reviewableCampaigns.length} brief
              {reviewableCampaigns.length === 1 ? '' : 's'} waiting for your compliance review
            </span>
            <span className="text-caption-1-regular opacity-90">
              Next up: “{reviewableCampaigns[0].title}” (v
              {reviewableCampaigns[0].current_version?.version_no ?? 1} ·{' '}
              {formatMoney(reviewableCampaigns[0].budget)})
            </span>
          </div>
          <Button
            size="small"
            variant="primary"
            leadingIcon={RiCheckboxCircleLine}
            onClick={() => onInspectCampaign(reviewableCampaigns[0].campaign_id, 'review')}
          >
            Review now →
          </Button>
        </div>
      )}

      {/* Tonal Borderless Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-background-secondary-default p-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
          <div className="w-full min-w-[200px] sm:w-64">
            <InputBase
              leadingIcon={RiSearchLine}
              placeholder="Search briefs, owners, objectives…"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              aria-label="Search campaigns"
            />
          </div>

          <Select
            aria-label="Filter by channel"
            size="sm"
            selectedKey={channelFilter}
            onSelectionChange={(k) => {
              setChannelFilter(String(k));
              setPage(1);
            }}
          >
            {CHANNELS.map((ch) => (
              <SelectItem key={ch} id={ch} textValue={ch === 'All' ? 'All channels' : ch}>
                {ch === 'All' ? 'All channels' : ch}
              </SelectItem>
            ))}
          </Select>

          <Select
            aria-label="Filter by stage"
            size="sm"
            selectedKey={statusFilter}
            onSelectionChange={(k) => {
              setStatusFilter(String(k));
              setPage(1);
            }}
          >
            <SelectItem id="All" textValue="All stages">
              All stages
            </SelectItem>
            {PIPELINE_COLUMNS.map((col) => (
              <SelectItem key={col.id} id={col.id} textValue={col.title}>
                <span className="flex items-center gap-2">
                  <StatusDot color={col.dotColor} />
                  {col.title}
                </span>
              </SelectItem>
            ))}
          </Select>

          <Select
            aria-label="Filter by spend tier"
            size="sm"
            selectedKey={spendFilter}
            onSelectionChange={(k) => {
              setSpendFilter(String(k));
              setPage(1);
            }}
          >
            {SPEND_BUCKETS.map((b) => (
              <SelectItem key={b.id} id={b.id} textValue={b.label}>
                {b.label}
              </SelectItem>
            ))}
          </Select>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden text-body-2-medium text-text-secondary tabular-nums md:inline">
            {filtered.length} matching
          </span>
          <SegmentedControl
            aria-label="View layout"
            selectedKeys={[viewMode]}
            onSelectionChange={(keys) => {
              const first = Array.from(keys)[0];
              if (first === 'board' || first === 'table') setViewMode(first);
            }}
          >
            <SegmentedControlItem id="board">
              <span className="inline-flex items-center gap-1.5">
                <RiKanbanView2 className="size-4" aria-hidden />
                Board
              </span>
            </SegmentedControlItem>
            <SegmentedControlItem id="table">
              <span className="inline-flex items-center gap-1.5">
                <RiTableLine className="size-4" aria-hidden />
                Table
              </span>
            </SegmentedControlItem>
          </SegmentedControl>
        </div>
      </div>

      {/* Pipeline Board or Table */}
      {viewMode === 'board' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {PIPELINE_COLUMNS.map((col) => {
            const colItems = filtered.filter(
              (c) => normalizeCampaignStage(c.status) === col.id,
            );
            return (
              <section
                key={col.id}
                className="flex flex-col gap-3 rounded-2-5xl border border-border-button-default bg-background-secondary-default p-3"
              >
                <div className="flex items-center justify-between px-1 pt-0.5">
                  <div className="flex items-center gap-2">
                    <StatusDot color={col.dotColor} />
                    <h2 className="text-body-medium text-text-primary">{col.title}</h2>
                  </div>
                  <Badge color="neutral">{colItems.length}</Badge>
                </div>

                {colItems.length === 0 ? (
                  <div className="flex min-h-[120px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-border-button-default bg-background-inner-default/60 p-4 text-center">
                    <RiLayoutGridLine className="size-5 text-foreground-icon-tertiary" aria-hidden />
                    <p className="text-body-2-medium text-text-tertiary">No proposals in {col.title.toLowerCase()}</p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {colItems.map((camp) => {
                      const ver = camp.current_version;
                      const roi = ver?.kpi_projected?.roi ?? 0;
                      const cvr = ver?.kpi_projected?.conversionRate ?? 4.2;
                      const cpa = ver?.kpi_projected?.cpa ?? 0;
                      const caps = evaluateCampaignCapabilities(camp, currentUser);
                      const isLocked =
                        caps.lockInfo.status === 'held_by_other' ||
                        caps.lockInfo.status === 'held_by_me';
                      const lockExpMs = camp.active_lock?.expires_at
                        ? Date.parse(camp.active_lock.expires_at)
                        : 0;
                      const remainingSec = Math.max(0, Math.floor((lockExpMs - nowMs) / 1000));
                      const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
                      const ss = String(remainingSec % 60).padStart(2, '0');
                      const latestDecision =
                        camp.decisions && camp.decisions.length > 0
                          ? camp.decisions[camp.decisions.length - 1]
                          : null;
                      const pacingPct = Math.min(
                        100,
                        Math.round((Number(ver?.budget ?? camp.budget ?? 0) / 80000) * 100),
                      );

                      return (
                        <article
                          key={camp.campaign_id}
                          onClick={() => onInspectCampaign(camp.campaign_id)}
                          className={cx(
                            'group flex cursor-pointer flex-col gap-3 rounded-2xl border border-border-button-default bg-background-inner-default p-4 shadow-card transition-colors',
                            'hover:border-border-button-hover',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <Chip variant="caption" color={channelChipColor(camp.channel)}>
                                {camp.channel}
                              </Chip>
                              <Badge color="neutral">v{ver?.version_no ?? 1}</Badge>
                            </div>
                            {isLocked && lockExpMs > nowMs ? (
                              <Chip
                                variant="caption"
                                color={caps.lockInfo.status === 'held_by_other' ? 'orange' : 'cyan'}
                              >
                                <span className="inline-flex items-center gap-1 tabular-nums">
                                  <RiLockLine className="size-3" aria-hidden />
                                  {(caps.lockInfo.holderName || 'Editor').split(' ')[0]} · {mm}:{ss}
                                </span>
                              </Chip>
                            ) : (
                              <span className="text-caption-1-medium text-text-tertiary">
                                {formatRelativeTime(camp.updated_at)}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col gap-1">
                            <h3 className="text-headline-medium text-text-primary transition-colors group-hover:text-accent-600">
                              {camp.title}
                            </h3>
                            <p className="line-clamp-2 text-body-2-regular text-text-secondary">
                              {camp.objective || ver?.objective || 'No objective recorded yet.'}
                            </p>
                          </div>

                          {/* Reviewer Feedback Callout when revision requested */}
                          {col.id === 'ChangesRequested' && latestDecision?.reason && (
                            <div className="rounded-xl border border-status-orange-border bg-status-orange-bg px-3 py-2 text-caption-1-regular text-status-orange-text">
                              <span className="font-medium">
                                {latestDecision.reviewer_name || 'Reviewer'}:{' '}
                              </span>
                              <span className="line-clamp-2">{latestDecision.reason}</span>
                            </div>
                          )}

                          {/* 4-Metric Mini Ribbon + 75% Ceiling Burn Meter */}
                          <div className="flex flex-col gap-2 rounded-xl bg-background-secondary-default px-3 py-2.5">
                            <div className="grid grid-cols-4 gap-1.5">
                              <div>
                                <span className="block text-[11px] text-text-tertiary">Budget</span>
                                <span className="text-body-2-semibold text-text-primary tabular-nums">
                                  {formatMoney(camp.budget)}
                                </span>
                              </div>
                              <div>
                                <span className="block text-[11px] text-text-tertiary">ROI</span>
                                <span className="text-body-2-semibold text-text-primary tabular-nums">
                                  {roi.toFixed(1)}x
                                </span>
                              </div>
                              <div>
                                <span className="block text-[11px] text-text-tertiary">CVR</span>
                                <span className="text-body-2-semibold text-text-primary tabular-nums">
                                  {cvr.toFixed(1)}%
                                </span>
                              </div>
                              <div>
                                <span className="block text-[11px] text-text-tertiary">CPA</span>
                                <span className="text-body-2-semibold text-text-primary tabular-nums">
                                  ${cpa.toFixed(0)}
                                </span>
                              </div>
                            </div>
                            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-background-tertiary-default">
                              <div
                                className={cx(
                                  'h-full rounded-full',
                                  pacingPct > 75 ? 'bg-status-orange-text' : 'bg-accent-600',
                                )}
                                style={{ width: `${Math.max(12, pacingPct)}%` }}
                              />
                              <span
                                title="75% tier cap mark"
                                className="absolute top-0 bottom-0 left-[75%] w-0.5 bg-text-primary/40"
                              />
                            </div>
                          </div>

                          <div
                            className="flex flex-wrap items-center justify-between gap-2 border-t border-separator-border pt-2.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <Avatar
                                size="xs"
                                color="blue"
                                initials={(camp.owner_name || 'A').slice(0, 1).toUpperCase()}
                              />
                              <span className="truncate text-caption-1-medium text-text-secondary">
                                {camp.owner_name || 'Alice Cooper'}
                              </span>
                            </div>

                            <div className="flex items-center gap-1">
                              <Button
                                size="xs"
                                variant="ghost"
                                aria-label="Duplicate brief as draft"
                                leadingIcon={RiFileCopyLine}
                                onClick={() => onDuplicateCampaign?.(camp)}
                              >
                                <span className="sr-only">Duplicate</span>
                              </Button>
                              <Button
                                size="xs"
                                variant="ghost"
                                aria-label="Compare versions"
                                leadingIcon={RiHistoryLine}
                                onClick={() => onInspectCampaign(camp.campaign_id, 'versions')}
                              >
                                <span className="sr-only">Versions</span>
                              </Button>
                              {caps.stage !== 'Approved' && caps.stage !== 'Scheduled' && caps.stage !== 'Completed' && caps.canEdit && (
                                <Button
                                  size="xs"
                                  variant="secondary"
                                  leadingIcon={RiEditLine}
                                  onClick={() => onEditCampaign(camp)}
                                >
                                  Edit
                                </Button>
                              )}

                              {caps.canSubmit && (
                                <Button
                                  size="xs"
                                  variant="primary"
                                  leadingIcon={RiSendPlaneLine}
                                  onClick={() => onSubmitCampaign(camp.campaign_id)}
                                >
                                  Submit
                                </Button>
                              )}

                              {caps.canReview && (
                                <Button
                                  size="xs"
                                  variant="primary"
                                  leadingIcon={RiCheckboxCircleLine}
                                  onClick={() => onInspectCampaign(camp.campaign_id, 'review')}
                                >
                                  Review
                                </Button>
                              )}

                              {caps.canSchedule && caps.stage === 'Approved' && (
                                <Button
                                  size="xs"
                                  variant="primary"
                                  leadingIcon={RiCalendarLine}
                                  onClick={() => onOpenSchedule(camp.campaign_id)}
                                >
                                  Schedule
                                </Button>
                              )}

                              {caps.stage === 'Scheduled' && (
                                <Button
                                  size="xs"
                                  variant="secondary"
                                  leadingIcon={RiCalendarCheckLine}
                                  onClick={() => onOpenSchedule(camp.campaign_id)}
                                >
                                  On calendar
                                </Button>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-2xl border border-border-table bg-background-primary-default p-4 shadow-card">
          {selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-button-default bg-background-secondary-default px-3 py-2">
              <span className="text-body-2-medium text-text-primary tabular-nums">
                {selectedIds.size} campaign{selectedIds.size === 1 ? '' : 's'} selected
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {onBatchSubmitCampaigns && (
                  <Button
                    size="xs"
                    variant="primary"
                    leadingIcon={RiSendPlaneLine}
                    disabled={submittableSelectedIds.length === 0}
                    onClick={() => {
                      onBatchSubmitCampaigns(submittableSelectedIds);
                      setSelectedIds(new Set());
                    }}
                  >
                    Submit drafts ({submittableSelectedIds.length})
                  </Button>
                )}
                <Button
                  size="xs"
                  variant="secondary"
                  leadingIcon={RiDownload2Line}
                  onClick={() => handleExportCsv(selectedCampaigns)}
                >
                  Export CSV
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setSelectedIds(new Set())}
                >
                  Clear
                </Button>
              </div>
            </div>
          )}

          <Table aria-label="Campaign governance table" size="md" selectionMode="none" className="min-w-[960px]">
            <TableHeader>
              <TableColumn isRowHeader>
                <div className="flex items-center gap-2.5">
                  <Checkbox
                    slot={null}
                    aria-label="Select all campaigns on this page"
                    isSelected={allPageSelected}
                    isIndeterminate={somePageSelected}
                    onChange={(v) => toggleAllOnPage(Boolean(v))}
                  />
                  <button
                    type="button"
                    onClick={() => toggleSort('title')}
                    className="inline-flex cursor-pointer items-center gap-1"
                  >
                    Campaign
                    <ChevronSortDown
                      className={cx(
                        'size-3.5 transition-transform',
                        sortBy === 'title' ? 'text-text-primary opacity-100' : 'opacity-40',
                        sortBy === 'title' && sortAsc && 'rotate-180',
                      )}
                    />
                  </button>
                </div>
              </TableColumn>
              <TableColumn>Channel</TableColumn>
              <TableColumn>Stage</TableColumn>
              <TableColumn>Version</TableColumn>
              <TableColumn>
                <button
                  type="button"
                  onClick={() => toggleSort('budget')}
                  className="inline-flex cursor-pointer items-center gap-1"
                >
                  Spend
                  <ChevronSortDown
                    className={cx(
                      'size-3.5 transition-transform',
                      sortBy === 'budget' ? 'text-text-primary opacity-100' : 'opacity-40',
                      sortBy === 'budget' && sortAsc && 'rotate-180',
                    )}
                  />
                </button>
              </TableColumn>
              <TableColumn>
                <button
                  type="button"
                  onClick={() => toggleSort('roi')}
                  className="inline-flex cursor-pointer items-center gap-1"
                >
                  ROI
                  <ChevronSortDown
                    className={cx(
                      'size-3.5 transition-transform',
                      sortBy === 'roi' ? 'text-text-primary opacity-100' : 'opacity-40',
                      sortBy === 'roi' && sortAsc && 'rotate-180',
                    )}
                  />
                </button>
              </TableColumn>
              <TableColumn>
                <button
                  type="button"
                  onClick={() => toggleSort('updated')}
                  className="inline-flex cursor-pointer items-center gap-1"
                >
                  Updated
                  <ChevronSortDown
                    className={cx(
                      'size-3.5 transition-transform',
                      sortBy === 'updated' ? 'text-text-primary opacity-100' : 'opacity-40',
                      sortBy === 'updated' && sortAsc && 'rotate-180',
                    )}
                  />
                </button>
              </TableColumn>
              <TableColumn>Actions</TableColumn>
            </TableHeader>
            <TableBody
              renderEmptyState={() => (
                <div className="flex h-36 items-center justify-center text-body-medium text-text-tertiary">
                  No campaigns match the active filters.
                </div>
              )}
            >
              {pagedRows.map((camp) => {
                const caps = evaluateCampaignCapabilities(camp, currentUser);
                const isSelected = selectedIds.has(camp.campaign_id);
                const budget = Number(camp.current_version?.budget ?? camp.budget ?? 0);

                return (
                  <TableRow
                    key={camp.campaign_id}
                    id={camp.campaign_id}
                    style={
                      isSelected
                        ? { backgroundColor: 'var(--color-background-secondary-default)' }
                        : undefined
                    }
                  >
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Checkbox
                          slot={null}
                          aria-label={`Select ${camp.title}`}
                          isSelected={isSelected}
                          onChange={(v) => toggleRowSelection(camp.campaign_id, Boolean(v))}
                        />
                        <button
                          type="button"
                          onClick={() => onInspectCampaign(camp.campaign_id)}
                          className="flex min-w-0 cursor-pointer items-center gap-2.5 text-start outline-none focus-visible:underline"
                        >
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background-secondary-default text-foreground-icon-secondary">
                            <RiMegaphoneFill className="size-4" aria-hidden />
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-body-medium text-text-primary">
                              {camp.title}
                            </div>
                            <div className="truncate text-caption-1-regular text-text-secondary">
                              {camp.owner_name || 'Alice Cooper'}
                            </div>
                          </div>
                        </button>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Chip variant="caption" color={channelChipColor(camp.channel)}>
                        {camp.channel}
                      </Chip>
                    </TableCell>
                    <TableCell>
                      <Dropdown>
                        <DropdownTrigger
                          aria-label={`Stage actions for ${camp.title}`}
                          className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-border-button-default bg-background-primary-default px-2 text-caption-1-medium text-text-primary shadow-card transition-colors hover:border-border-button-hover"
                        >
                          <StatusDot color={stageDotColor(caps.stage)} />
                          <span>{caps.stageLabel}</span>
                          <RiArrowDownSLine className="size-3.5 text-text-secondary" aria-hidden />
                        </DropdownTrigger>
                        <DropdownPopover
                          aria-label={`Allowed transitions for ${camp.title}`}
                          className="w-60"
                        >
                          <DropdownGroup label={`Stage · ${caps.stageLabel}`}>
                            {caps.canSubmit && (
                              <DropdownItem onSelect={() => onSubmitCampaign(camp.campaign_id)}>
                                <RiSendPlaneLine className="size-4 text-accent-600" aria-hidden />
                                Submit for review
                              </DropdownItem>
                            )}
                            {caps.canReview && (
                              <DropdownItem
                                onSelect={() => onInspectCampaign(camp.campaign_id, 'review')}
                              >
                                <RiCheckDoubleLine className="size-4 text-status-lime-text" aria-hidden />
                                Record review decision
                              </DropdownItem>
                            )}
                            {caps.canSchedule && (
                              <DropdownItem onSelect={() => onOpenSchedule(camp.campaign_id)}>
                                <RiCalendarLine className="size-4 text-accent-600" aria-hidden />
                                Schedule flight window
                              </DropdownItem>
                            )}
                            {caps.canEdit &&
                              caps.stage !== 'Approved' &&
                              caps.stage !== 'Scheduled' && (
                                <DropdownItem onSelect={() => onEditCampaign(camp)}>
                                  <RiEditLine className="size-4 text-foreground-icon-secondary" aria-hidden />
                                  Revise brief
                                </DropdownItem>
                              )}
                            <DropdownItem onSelect={() => onInspectCampaign(camp.campaign_id)}>
                              <RiEyeLine className="size-4 text-foreground-icon-secondary" aria-hidden />
                              Inspect full dossier
                            </DropdownItem>
                          </DropdownGroup>
                        </DropdownPopover>
                      </Dropdown>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Badge color="neutral">v{camp.current_version?.version_no ?? 1}</Badge>
                        {caps.lockInfo.status === 'held_by_other' && (
                          <RiLockLine
                            className="size-3.5 text-status-orange-text"
                            aria-label={`Locked by ${caps.lockInfo.holderName || 'another editor'}`}
                          />
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex rounded-lg bg-background-secondary-default px-2.5 py-1 text-body-2-medium text-text-primary tabular-nums">
                        {formatMoney(budget)}
                      </span>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {(camp.current_version?.kpi_projected?.roi ?? 0).toFixed(1)}x
                    </TableCell>
                    <TableCell className="text-text-secondary tabular-nums">
                      {formatRelativeTime(camp.updated_at)}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          size="xs"
                          variant="secondary"
                          leadingIcon={RiEyeLine}
                          onClick={() => onInspectCampaign(camp.campaign_id)}
                        >
                          Inspect
                        </Button>
                        <Dropdown>
                          <DropdownTrigger
                            aria-label={`More actions for ${camp.title}`}
                            className="inline-flex size-8 items-center justify-center rounded-lg border border-transparent text-foreground-icon-secondary transition-colors hover:border-border-button-default hover:bg-background-secondary-default hover:text-text-primary"
                          >
                            <RiMore2Fill className="size-4" aria-hidden />
                          </DropdownTrigger>
                          <DropdownPopover
                            aria-label={`Row actions for ${camp.title}`}
                            placement="bottom end"
                            className="w-56"
                          >
                            <DropdownGroup label="Brief actions">
                              <DropdownItem onSelect={() => onInspectCampaign(camp.campaign_id)}>
                                <RiEyeLine className="size-4" aria-hidden />
                                Inspect dossier
                              </DropdownItem>
                              {caps.canEdit && (
                                <DropdownItem onSelect={() => onEditCampaign(camp)}>
                                  <RiEditLine className="size-4" aria-hidden />
                                  Edit brief
                                </DropdownItem>
                              )}
                              {canCreateCampaign(currentUser) && onDuplicateCampaign && (
                                <DropdownItem onSelect={() => onDuplicateCampaign(camp)}>
                                  <RiFileCopyLine className="size-4" aria-hidden />
                                  Duplicate as draft
                                </DropdownItem>
                              )}
                              <DropdownItem onSelect={() => handleExportCsv([camp])}>
                                <RiDownload2Line className="size-4" aria-hidden />
                                Export row CSV
                              </DropdownItem>
                            </DropdownGroup>
                          </DropdownPopover>
                        </Dropdown>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator-border pt-3">
            <span className="text-body-2-medium text-text-secondary tabular-nums">
              Showing {pagedRows.length} of {filtered.length} proposals
            </span>
            <Pagination page={safePage} totalPages={totalPages} onChange={setPage} />
          </div>
        </div>
      )}
    </div>
  );
}

