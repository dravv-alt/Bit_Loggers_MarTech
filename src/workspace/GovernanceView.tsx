import { useEffect, useMemo, useState } from 'react';
import {
  RiCheckboxCircleLine,
  RiDeleteBinLine,
  RiErrorWarningFill,
  RiFileCopyLine,
  RiGitBranchLine,
  RiMailSendLine,
  RiPlayFill,
  RiPlayListAddLine,
  RiRefreshLine,
  RiRestartLine,
  RiSearchLine,
  RiShieldCheckLine,
  RiTerminalBoxLine,
  RiWifiOffLine,
} from '@remixicon/react';
import { AgentThinking } from '@/components/application/agent-thinking/agent-thinking';
import { Badge } from '@/components/base/badges/badge';
import { Chip } from '@/components/base/badges/chip';
import { StatusDot } from '@/components/base/badges/status-dot';
import { Button } from '@/components/base/buttons/button';
import { CloseButton } from '@/components/base/buttons/close-button';
import { InputBase } from '@/components/base/input/input';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Select, SelectItem } from '@/components/base/select/select';
import { Switch } from '@/components/base/switch/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from '@/components/base/table/table';
import { Tab, TabList, TabPanel, Tabs } from '@/components/base/tabs/tabs';
import { cx } from '@/utils/cx';
import {
  diagnosticDotColor,
  normalizeDiagnosticOutcome,
  outboxChipColor,
} from './stateMachine';
import type {
  AuditEventItem,
  DiagnosticLogItem,
  OfflineSyncItem,
  OutboxEventItem,
  TestReport,
  WorkspaceUser,
} from './types';
import { formatRelativeTime, workspaceApi } from './workspaceApi';

const DIAGNOSTIC_EVENT_TYPES = [
  'ALL',
  'CAMPAIGN_SUBMITTED',
  'CAMPAIGN_APPROVED',
  'CHANGES_REQUESTED',
  'CAMPAIGN_REJECTED',
  'VERSION_CREATED',
  'VERSION_CONFLICT',
  'SCHEDULE_BLOCKED',
  'CAMPAIGN_SCHEDULED',
  'EDIT_LOCK_ACQUIRED',
  'EDIT_LOCK_EXPIRED',
  'NOTIFICATION_RETRY',
  'AI_REQUEST_FAILED',
];

export function GovernanceView({
  currentUser,
  initialTab = 'audit',
  onInspectCampaign,
  onWorkspaceChanged,
  onNotify,
}: {
  currentUser: WorkspaceUser;
  initialTab?: 'audit' | 'outbox' | 'sync' | 'diagnostics' | 'tests';
  onInspectCampaign: (campaignId: string) => void;
  onWorkspaceChanged?: () => Promise<void>;
  onNotify: (title: string, description: string, status?: 'success' | 'error' | 'information') => void;
}) {
  const [selectedTab, setSelectedTab] = useState<string>(initialTab);

  const [auditList, setAuditList] = useState<AuditEventItem[]>([]);
  const [auditRoleFilter, setAuditRoleFilter] = useState<'ALL' | 'marketer' | 'reviewer' | 'system'>('ALL');
  const [auditTypeFilter, setAuditTypeFilter] = useState<'ALL' | 'DECISIONS' | 'SCHEDULE' | 'SPEND'>('ALL');
  const [selectedAudit, setSelectedAudit] = useState<AuditEventItem | null>(null);

  const [outboxList, setOutboxList] = useState<OutboxEventItem[]>([]);
  const [isEmailFailing, setIsEmailFailing] = useState(false);
  const [isGeminiFailing, setIsGeminiFailing] = useState(false);
  const [autoPollOutbox, setAutoPollOutbox] = useState(false);
  const [selectedOutbox, setSelectedOutbox] = useState<OutboxEventItem | null>(null);

  const [syncQueue, setSyncQueue] = useState<OfflineSyncItem[]>([]);
  const [isOfflineSimulated, setIsOfflineSimulated] = useState(false);
  const [drainingSync, setDrainingSync] = useState(false);
  const [selectedSyncItem, setSelectedSyncItem] = useState<OfflineSyncItem | null>(null);

  const [diagList, setDiagList] = useState<DiagnosticLogItem[]>([]);
  const [diagFilter, setDiagFilter] = useState('ALL');
  const [diagEventType, setDiagEventType] = useState('ALL');
  const [diagSearch, setDiagSearch] = useState('');
  const [selectedDiag, setSelectedDiag] = useState<DiagnosticLogItem | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [sweeping, setSweeping] = useState(false);
  const [runningTests, setRunningTests] = useState(false);
  const [report, setReport] = useState<TestReport | null>(null);
  const [qaFilter, setQaFilter] = useState<'ALL' | 'QA-01' | 'QA-02' | 'QA-03'>('ALL');

  const loadAll = async () => {
    const [aud, obx, diag] = await Promise.all([
      workspaceApi.getAudit(currentUser),
      workspaceApi.getOutbox(currentUser),
      workspaceApi.getDiagnostics(
        currentUser,
        diagEventType !== 'ALL' ? { event_type: diagEventType } : {},
      ),
    ]);
    const simFlags = workspaceApi.getSimulationFlags();
    setAuditList(aud);
    setOutboxList(obx.events);
    setIsEmailFailing(obx.isEmailServiceFailing);
    setIsGeminiFailing(simFlags.isGeminiFailing);
    setIsOfflineSimulated(simFlags.isOfflineSimulated);
    setSyncQueue(workspaceApi.getSyncQueue());
    setDiagList(diag);
  };

  useEffect(() => {
    setSelectedTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    loadAll();
  }, [currentUser.id, diagEventType]);

  // Auto-run verification suite on first mount if no report yet (parity with TestRunnerView)
  useEffect(() => {
    if (!report) {
      handleRunTests(true);
    }
  }, []);

  // Optional 4-second live outbox polling (parity with OutboxMonitor)
  useEffect(() => {
    if (!autoPollOutbox) return;
    const t = window.setInterval(() => {
      loadAll();
    }, 4000);
    return () => window.clearInterval(t);
  }, [autoPollOutbox, currentUser.id]);

  const handleToggleEmailFailure = async (failing: boolean) => {
    const next = await workspaceApi.toggleEmailFailure(failing, currentUser);
    setIsEmailFailing(next);
    onNotify(
      next ? 'Email failure simulation active' : 'Email delivery restored',
      next
        ? 'Outbox dispatches will queue for retry with exponential backoff.'
        : 'Pending outbox messages can now deliver cleanly.',
      next ? 'information' : 'success',
    );
    await loadAll();
  };

  const handleToggleGeminiFailure = async (failing: boolean) => {
    const next = await workspaceApi.toggleGeminiFailure(failing, currentUser);
    setIsGeminiFailing(next);
    onNotify(
      next ? 'Gemini AI outage active' : 'Gemini AI restored',
      next
        ? 'AI draft & executive summary actions will log failures to Diagnostics.'
        : 'AI generation endpoints are healthy.',
      next ? 'information' : 'success',
    );
    await loadAll();
  };

  const handleSweep = async () => {
    setSweeping(true);
    try {
      const count = await workspaceApi.processOutbox(currentUser);
      onNotify('Outbox sweep finished', `${count} queued dispatch events processed.`, 'success');
      await loadAll();
    } finally {
      setSweeping(false);
    }
  };

  const handleTestOutboxEvent = async () => {
    await workspaceApi.createTestOutboxEvent(currentUser);
    onNotify('Test event queued', 'Inserted synthetic dispatch event into outbox.', 'information');
    await loadAll();
  };

  const handleResetOutbox = async () => {
    await workspaceApi.resetOutbox(currentUser);
    onNotify('Outbox cleared', 'Delivery queue reset to empty.', 'information');
    await loadAll();
  };

  const handleToggleOfflineMode = (enabled: boolean) => {
    const next = workspaceApi.setOfflineMode(enabled, currentUser);
    setIsOfflineSimulated(next);
    onNotify(
      next ? 'Offline mode enabled' : 'Online transport restored',
      next
        ? 'Campaign mutations will enqueue locally with idempotency keys.'
        : 'Mutations can drain to the server.',
      next ? 'information' : 'success',
    );
    loadAll();
  };

  const handleAddSampleSyncItem = () => {
    const idem = `sync-${Math.random().toString(16).slice(2, 8).toUpperCase()}`;
    workspaceApi.enqueueSyncAction({
      action_type: 'UPDATE_CAMPAIGN',
      title: 'Q4 Enterprise Search Offline Revision',
      campaign_id: 'camp-01',
      expected_version: 1,
      idempotency_key: idem,
      payload: {
        title: 'Q4 Enterprise Launch',
        channel: 'Search',
        budget: 29500,
        objective: 'Scale high-intent enterprise demos with capped CPA.',
        target_audience: 'VP Engineering & FinOps decision-makers',
        kpi_projected: { conversionRate: 4.8, ctr: 5.3, roi: 5.6, cpa: 21, aov: 155 },
      },
    });
    setSyncQueue(workspaceApi.getSyncQueue());
    onNotify('Offline mutation queued', `Enqueued edit under key ${idem}.`, 'information');
  };

  const handleDrainSyncQueue = async () => {
    setDrainingSync(true);
    try {
      const res = await workspaceApi.drainSyncQueue(currentUser);
      setSyncQueue(workspaceApi.getSyncQueue());
      if (onWorkspaceChanged) await onWorkspaceChanged();
      await loadAll();
      onNotify(
        'Offline sync replay complete',
        `Synced ${res.synced} mutation${res.synced === 1 ? '' : 's'}${res.conflicts > 0 ? `, ${res.conflicts} conflicted` : ''}.`,
        res.conflicts > 0 ? 'error' : 'success',
      );
    } finally {
      setDrainingSync(false);
    }
  };

  const handleRunTests = async (silent = false) => {
    setRunningTests(true);
    try {
      const res = await workspaceApi.runTests(currentUser);
      setReport(res);
      if (!silent) {
        onNotify(
          res.isSimulated ? 'Local invariant checks completed' : 'Verification suite completed',
          res.isSimulated
            ? `${res.passedCount}/${res.total} browser state-machine checks passed (backend offline).`
            : `${res.passedCount}/${res.total} governance invariants passed.`,
          res.allPassed ? (res.isSimulated ? 'information' : 'success') : 'error',
        );
      }
    } finally {
      setRunningTests(false);
    }
  };

  const handleCopyTrace = async (traceId: string) => {
    try {
      await navigator.clipboard.writeText(traceId);
      onNotify('Trace ID copied', `Copied ${traceId} to clipboard.`, 'information');
    } catch {
      onNotify('Trace ID ready', traceId, 'information');
    }
  };

  const filteredAudit = useMemo(() => {
    return auditList.filter((e) => {
      const actor = (e.actor_name || '').toLowerCase();
      if (auditRoleFilter === 'reviewer' && !actor.includes('marcus') && !actor.includes('elena') && !actor.includes('reviewer')) return false;
      if (
        auditRoleFilter === 'marketer' &&
        !actor.includes('alice') &&
        !actor.includes('sarah') &&
        !actor.includes('devon') &&
        !actor.includes('priya') &&
        !actor.includes('contributor') &&
        !actor.includes('manager')
      ) {
        return false;
      }
      if (auditRoleFilter === 'system' && e.actor_id && e.actor_id !== 'system') return false;

      if (auditTypeFilter === 'DECISIONS' && !e.event_type.includes('APPROVED') && !e.event_type.includes('CHANGES') && !e.event_type.includes('REJECTED')) return false;
      if (auditTypeFilter === 'SCHEDULE' && !e.event_type.includes('SCHEDUL') && !e.event_type.includes('CALENDAR')) return false;
      if (auditTypeFilter === 'SPEND' && !e.event_type.includes('DELIVERY') && !e.event_type.includes('CEILING')) return false;

      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        e.event_type.toLowerCase().includes(q) ||
        (e.actor_name || '').toLowerCase().includes(q) ||
        e.summary.toLowerCase().includes(q) ||
        (e.details || '').toLowerCase().includes(q) ||
        (e.campaign_id || '').toLowerCase().includes(q)
      );
    });
  }, [auditList, auditRoleFilter, auditTypeFilter, searchQuery]);

  const filteredDiag = useMemo(() => {
    const q = diagSearch.trim().toLowerCase();
    return diagList.filter((d) => {
      if (diagFilter !== 'ALL' && normalizeDiagnosticOutcome(d.outcome) !== diagFilter) return false;
      if (diagEventType !== 'ALL' && d.event_type !== diagEventType) return false;
      if (!q) return true;
      return (
        d.event_type.toLowerCase().includes(q) ||
        (d.correlation_id || '').toLowerCase().includes(q) ||
        (d.message || d.details || '').toLowerCase().includes(q)
      );
    });
  }, [diagEventType, diagFilter, diagList, diagSearch]);

  const diagReliabilityPct = useMemo(() => {
    if (diagList.length === 0) return 100;
    const healthy = diagList.filter((d) => normalizeDiagnosticOutcome(d.outcome) !== 'FAILURE').length;
    return Math.round((healthy / diagList.length) * 100);
  }, [diagList]);

  const filteredTestResults = useMemo(() => {
    const list = report?.results || [];
    if (qaFilter === 'ALL') return list;
    return list.filter((r) => (r.category || r.qa || '').toUpperCase().includes(qaFilter));
  }, [qaFilter, report?.results]);

  const pendingSyncCount = syncQueue.filter((s) => s.status === 'PENDING').length;

  return (
    <div className="flex flex-col gap-5">
      <Tabs selectedKey={selectedTab} onSelectionChange={(k) => setSelectedTab(String(k))}>
        <TabList aria-label="Governance sections" className="overflow-x-auto">
          <Tab id="audit" icon={RiGitBranchLine} count={auditList.length}>
            Audit ledger
          </Tab>
          <Tab id="outbox" icon={RiMailSendLine} count={outboxList.length}>
            Delivery outbox
          </Tab>
          <Tab id="sync" icon={RiWifiOffLine} count={pendingSyncCount}>
            Offline sync queue
          </Tab>
          <Tab id="diagnostics" icon={RiTerminalBoxLine} count={diagList.length}>
            Diagnostics
          </Tab>
          <Tab id="tests" icon={RiShieldCheckLine} count={report?.total ?? 8}>
            Verification suite
          </Tab>
        </TabList>

        {/* TAB 1: AUDIT TRAIL */}
        <TabPanel id="audit" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="w-full sm:w-64">
                <InputBase
                  leadingIcon={RiSearchLine}
                  placeholder="Search events, actors, campaign ID…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Filter audit events"
                />
              </div>

              <SegmentedControl
                aria-label="Filter audit role"
                selectedKeys={[auditRoleFilter]}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0] as typeof auditRoleFilter;
                  if (first) setAuditRoleFilter(first);
                }}
              >
                <SegmentedControlItem id="ALL">All actors</SegmentedControlItem>
                <SegmentedControlItem id="marketer">Marketers</SegmentedControlItem>
                <SegmentedControlItem id="reviewer">Reviewers</SegmentedControlItem>
              </SegmentedControl>

              <SegmentedControl
                aria-label="Filter audit category"
                selectedKeys={[auditTypeFilter]}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0] as typeof auditTypeFilter;
                  if (first) setAuditTypeFilter(first);
                }}
              >
                <SegmentedControlItem id="ALL">All types</SegmentedControlItem>
                <SegmentedControlItem id="DECISIONS">Decisions</SegmentedControlItem>
                <SegmentedControlItem id="SCHEDULE">Schedule</SegmentedControlItem>
                <SegmentedControlItem id="SPEND">Spend</SegmentedControlItem>
              </SegmentedControl>
            </div>

            <Button variant="secondary" size="small" leadingIcon={RiRefreshLine} onClick={loadAll}>
              Refresh ledger
            </Button>
          </div>

          <div className="rounded-2xl border border-border-table bg-background-primary-default p-4 shadow-card">
            <Table aria-label="Audit trail table" size="sm">
              <TableHeader>
                <TableColumn isRowHeader>Event</TableColumn>
                <TableColumn>Actor</TableColumn>
                <TableColumn>Campaign</TableColumn>
                <TableColumn>Transition</TableColumn>
                <TableColumn>Summary</TableColumn>
                <TableColumn>Time</TableColumn>
              </TableHeader>
              <TableBody>
                {filteredAudit.map((evt) => {
                  const chipColor = evt.event_type.includes('APPROVED')
                    ? 'lime'
                    : evt.event_type.includes('SCHEDULED')
                      ? 'cyan'
                      : evt.event_type.includes('CHANGES') || evt.event_type.includes('REJECTED')
                        ? 'rose'
                        : 'yellow';
                  return (
                    <TableRow
                      key={evt.event_id}
                      onAction={() => setSelectedAudit(evt)}
                      className="cursor-pointer"
                    >
                      <TableCell>
                        <Chip variant="caption" color={chipColor}>
                          {evt.event_type.replaceAll('_', ' ')}
                        </Chip>
                      </TableCell>
                      <TableCell className="text-text-primary">
                        {evt.actor_name || evt.actor_id || 'System'}
                      </TableCell>
                      <TableCell>
                        {evt.campaign_id ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onInspectCampaign(evt.campaign_id!);
                            }}
                            className="cursor-pointer font-mono text-caption-1-medium text-accent-600 hover:underline"
                          >
                            {evt.campaign_id}
                          </button>
                        ) : (
                          <span className="text-text-tertiary">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-text-secondary">
                        {evt.previous_state || '—'} → {evt.new_state || '—'}
                      </TableCell>
                      <TableCell className="max-w-md truncate text-text-secondary">
                        {evt.summary}
                      </TableCell>
                      <TableCell className="text-text-tertiary tabular-nums">
                        {formatRelativeTime(evt.occurred_at)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </TabPanel>

        {/* TAB 2: DELIVERY OUTBOX */}
        <TabPanel id="outbox" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
            <div className="flex flex-wrap items-center gap-4">
              <Switch
                isSelected={isEmailFailing}
                onChange={handleToggleEmailFailure}
                aria-label="Simulate email delivery outage"
              >
                Simulate SMTP failure
              </Switch>
              <Switch
                isSelected={isGeminiFailing}
                onChange={handleToggleGeminiFailure}
                aria-label="Simulate Gemini AI outage"
              >
                Simulate AI outage
              </Switch>
              <Switch
                isSelected={autoPollOutbox}
                onChange={setAutoPollOutbox}
                aria-label="Auto refresh outbox"
              >
                Live poll (4s)
              </Switch>
              {pendingSyncCount > 0 && (
                <Button size="xs" variant="secondary" onClick={handleDrainSyncQueue}>
                  Sync {pendingSyncCount} offline
                </Button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="small"
                leadingIcon={RiPlayListAddLine}
                onClick={handleTestOutboxEvent}
              >
                Queue test event
              </Button>
              <Button
                variant="ghost"
                size="small"
                leadingIcon={RiRestartLine}
                onClick={handleResetOutbox}
              >
                Reset
              </Button>
              <Button
                variant="primary"
                size="small"
                leadingIcon={RiRefreshLine}
                onClick={handleSweep}
                disabled={sweeping}
              >
                {sweeping ? 'Sweeping…' : 'Process queue'}
              </Button>
            </div>
          </div>

          <div className="rounded-2xl border border-border-table bg-background-primary-default p-4 shadow-card">
            <Table aria-label="Outbox events table" size="sm">
              <TableHeader>
                <TableColumn isRowHeader>Event ID</TableColumn>
                <TableColumn>Dispatch type</TableColumn>
                <TableColumn>Status</TableColumn>
                <TableColumn>Retry meter</TableColumn>
                <TableColumn>Last error / retry</TableColumn>
                <TableColumn>Queued</TableColumn>
              </TableHeader>
              <TableBody>
                {outboxList.map((evt) => {
                  const maxA = evt.max_attempts ?? 3;
                  return (
                    <TableRow
                      key={evt.event_id}
                      onAction={() => setSelectedOutbox(evt)}
                      className="cursor-pointer"
                    >
                      <TableCell className="font-mono text-text-secondary">{evt.event_id}</TableCell>
                      <TableCell className="text-text-primary">{evt.event_type}</TableCell>
                      <TableCell>
                        <Chip variant="bold" color={outboxChipColor(evt.status)}>
                          {evt.status}
                        </Chip>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="flex gap-1">
                            {Array.from({ length: maxA }, (_, i) => (
                              <span
                                key={i}
                                className={cx(
                                  'h-2 w-3 rounded-[2px]',
                                  i < evt.attempts
                                    ? evt.status === 'FAILED'
                                      ? 'bg-status-rose-text'
                                      : 'bg-status-lime-text'
                                    : 'bg-background-tertiary-default',
                                )}
                              />
                            ))}
                          </div>
                          <span className="text-caption-1-regular text-text-tertiary tabular-nums">
                            {evt.attempts}/{maxA}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="max-w-xs truncate text-text-secondary">
                        {evt.error_log ||
                          (evt.next_retry_at
                            ? `Retry ${formatRelativeTime(evt.next_retry_at)}`
                            : 'Delivered cleanly')}
                      </TableCell>
                      <TableCell className="text-text-tertiary tabular-nums">
                        {formatRelativeTime(evt.created_at)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </TabPanel>

        {/* TAB 3: OFFLINE SYNC QUEUE */}
        <TabPanel id="sync" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
            <div className="flex flex-wrap items-center gap-3">
              <Switch
                isSelected={isOfflineSimulated}
                onChange={handleToggleOfflineMode}
                aria-label="Simulate offline workspace"
              >
                Simulate offline mode
              </Switch>
              {isOfflineSimulated && (
                <Chip variant="caption" color="orange">
                  Writes enqueue locally
                </Chip>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="small"
                leadingIcon={RiPlayListAddLine}
                onClick={handleAddSampleSyncItem}
              >
                Queue sample edit
              </Button>
              <Button
                variant="ghost"
                size="small"
                onClick={() => {
                  workspaceApi.clearSyncedQueue();
                  setSyncQueue(workspaceApi.getSyncQueue());
                }}
              >
                Clear synced
              </Button>
              <Button
                variant="primary"
                size="small"
                leadingIcon={RiRefreshLine}
                disabled={drainingSync || pendingSyncCount === 0}
                onClick={handleDrainSyncQueue}
              >
                {drainingSync ? 'Replaying…' : `Drain & sync (${pendingSyncCount})`}
              </Button>
            </div>
          </div>

          {syncQueue.length === 0 ? (
            <div className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border-button-default bg-background-secondary-default p-6 text-center">
              <RiWifiOffLine className="size-7 text-foreground-icon-tertiary" aria-hidden />
              <p className="text-body-medium text-text-primary">Offline sync queue is clear</p>
              <p className="text-body-2-regular text-text-secondary">
                Enable “Simulate offline mode” and save a campaign revision, or click “Queue sample edit” to rehearse idempotent replay.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {syncQueue.map((item) => (
                <div
                  key={item.queue_id}
                  onClick={() => setSelectedSyncItem(item)}
                  className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-card transition-colors hover:border-border-button-hover"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip
                        variant="bold"
                        color={
                          item.status === 'SYNCED'
                            ? 'lime'
                            : item.status === 'CONFLICT'
                              ? 'rose'
                              : 'yellow'
                        }
                      >
                        {item.status}
                      </Chip>
                      <Badge color="neutral">{item.idempotency_key}</Badge>
                      <Badge color="neutral">Replay x{item.attempts}</Badge>
                    </div>
                    <div className="mt-1 text-body-medium text-text-primary">{item.title}</div>
                    <div className="text-caption-1-regular text-text-secondary">
                      {item.action_type} · Queued {formatRelativeTime(item.created_at)}
                      {item.error_message ? ` · ${item.error_message}` : ''}
                    </div>
                  </div>
                  <Button
                    size="xs"
                    variant="ghost"
                    leadingIcon={RiDeleteBinLine}
                    aria-label="Remove queued mutation"
                    onClick={(e) => {
                      e.stopPropagation();
                      workspaceApi.removeSyncItem(item.queue_id);
                      setSyncQueue(workspaceApi.getSyncQueue());
                    }}
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          )}
        </TabPanel>

        {/* TAB 4: DIAGNOSTICS */}
        <TabPanel id="diagnostics" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="w-full sm:w-56">
                <InputBase
                  leadingIcon={RiSearchLine}
                  placeholder="Trace ID or details…"
                  value={diagSearch}
                  onChange={(e) => setDiagSearch(e.target.value)}
                  aria-label="Search diagnostics logs"
                />
              </div>

              <Select
                aria-label="Filter by event type"
                size="sm"
                selectedKey={diagEventType}
                onSelectionChange={(k) => setDiagEventType(String(k))}
              >
                {DIAGNOSTIC_EVENT_TYPES.map((ev) => (
                  <SelectItem key={ev} id={ev} textValue={ev}>
                    {ev === 'ALL' ? 'All event types' : ev}
                  </SelectItem>
                ))}
              </Select>

              <SegmentedControl
                aria-label="Filter diagnostics outcome"
                selectedKeys={[diagFilter]}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0];
                  if (first) setDiagFilter(String(first));
                }}
              >
                <SegmentedControlItem id="ALL">All</SegmentedControlItem>
                <SegmentedControlItem id="INFO">Info</SegmentedControlItem>
                <SegmentedControlItem id="SUCCESS">Success</SegmentedControlItem>
                <SegmentedControlItem id="WARNING">Warning</SegmentedControlItem>
                <SegmentedControlItem id="FAILURE">Failure</SegmentedControlItem>
              </SegmentedControl>
            </div>

            <div className="flex items-center gap-2">
              <Chip variant="caption" color={diagReliabilityPct >= 90 ? 'lime' : 'yellow'}>
                {diagReliabilityPct}% reliability
              </Chip>
              <Button variant="secondary" size="small" leadingIcon={RiRefreshLine} onClick={loadAll}>
                Refresh logs
              </Button>
            </div>
          </div>

          <div className="rounded-2xl border border-border-table bg-background-primary-default p-4 shadow-card">
            <Table aria-label="System diagnostics logs" size="sm">
              <TableHeader>
                <TableColumn isRowHeader>Check</TableColumn>
                <TableColumn>Outcome</TableColumn>
                <TableColumn>Trace ID</TableColumn>
                <TableColumn>Details</TableColumn>
                <TableColumn>Time</TableColumn>
              </TableHeader>
              <TableBody>
                {filteredDiag.map((log) => (
                  <TableRow
                    key={log.log_id}
                    onAction={() => setSelectedDiag(log)}
                    className="cursor-pointer"
                  >
                    <TableCell className="text-text-primary">{log.event_type}</TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5">
                        <StatusDot color={diagnosticDotColor(log.outcome)} />
                        {normalizeDiagnosticOutcome(log.outcome)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopyTrace(log.correlation_id || log.log_id);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border-button-default bg-background-secondary-default px-2 py-0.5 font-mono text-[11px] text-text-secondary hover:text-text-primary"
                      >
                        {log.correlation_id || 'local'}
                        <RiFileCopyLine className="size-3" aria-hidden />
                      </button>
                    </TableCell>
                    <TableCell className="max-w-md truncate text-text-secondary">
                      {log.message || log.details || 'Recorded telemetry checkpoint'}
                    </TableCell>
                    <TableCell className="text-text-tertiary tabular-nums">
                      {formatRelativeTime(log.occurred_at || log.recorded_at || new Date().toISOString())}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabPanel>

        {/* TAB 5: VERIFICATION SUITE */}
        <TabPanel id="tests" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
            <div className="flex flex-col gap-0.5">
              <h3 className="text-headline-medium text-text-primary">
                Automated consistency & reliability scenarios
              </h3>
              <p className="text-body-regular text-text-secondary">
                Verifies approval lock isolation, idempotency, concurrency versions, and schedule collisions.
              </p>
            </div>

            <div className="flex items-center gap-3">
              {runningTests && <AgentThinking variant="wave" label="Running scenarios" showTimer />}
              {report?.isSimulated && (
                <Chip variant="caption" color="blue">
                  Local invariant mode
                </Chip>
              )}
              {report && (
                <Chip variant="bold" color={report.allPassed ? 'lime' : 'rose'}>
                  {report.passedCount}/{report.total} passed
                </Chip>
              )}
              <Button
                variant="primary"
                size="small"
                leadingIcon={RiPlayFill}
                onClick={() => handleRunTests(false)}
                disabled={runningTests}
              >
                {runningTests ? 'Running…' : 'Re-run suite'}
              </Button>
            </div>
          </div>

          {/* QA-01 / QA-02 / QA-03 Summary Strip */}
          {report?.qaSummary && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => setQaFilter((f) => (f === 'QA-01' ? 'ALL' : 'QA-01'))}
                className={cx(
                  'cursor-pointer rounded-2xl border p-3 text-left transition-colors',
                  qaFilter === 'QA-01'
                    ? 'border-accent-600 bg-background-secondary-default shadow-card'
                    : 'border-border-button-default bg-background-primary-default',
                )}
              >
                <span className="text-caption-1-semibold text-text-tertiary">
                  QA-01 Data consistency
                </span>
                <div className="mt-0.5 text-body-medium text-text-primary">
                  {report.qaSummary.qa01Consistency}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setQaFilter((f) => (f === 'QA-02' ? 'ALL' : 'QA-02'))}
                className={cx(
                  'cursor-pointer rounded-2xl border p-3 text-left transition-colors',
                  qaFilter === 'QA-02'
                    ? 'border-accent-600 bg-background-secondary-default shadow-card'
                    : 'border-border-button-default bg-background-primary-default',
                )}
              >
                <span className="text-caption-1-semibold text-text-tertiary">
                  QA-02 Reliability & recovery
                </span>
                <div className="mt-0.5 text-body-medium text-text-primary">
                  {report.qaSummary.qa02Reliability}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setQaFilter((f) => (f === 'QA-03' ? 'ALL' : 'QA-03'))}
                className={cx(
                  'cursor-pointer rounded-2xl border p-3 text-left transition-colors',
                  qaFilter === 'QA-03'
                    ? 'border-accent-600 bg-background-secondary-default shadow-card'
                    : 'border-border-button-default bg-background-primary-default',
                )}
              >
                <span className="text-caption-1-semibold text-text-tertiary">
                  QA-03 Security & privacy
                </span>
                <div className="mt-0.5 text-body-medium text-text-primary">
                  {report.qaSummary.qa03Security}
                </div>
              </button>
            </div>
          )}

          {filteredTestResults.length > 0 ? (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {filteredTestResults.map((item) => (
                <div
                  key={item.id}
                  className={cx(
                    'flex items-center justify-between gap-3 rounded-2xl border bg-background-primary-default p-3.5 shadow-card',
                    item.passed ? 'border-border-button-default' : 'border-status-rose-border',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {item.passed ? (
                      <RiCheckboxCircleLine
                        className="size-5 shrink-0 text-status-lime-text"
                        aria-hidden
                      />
                    ) : (
                      <RiErrorWarningFill
                        className="size-5 shrink-0 text-status-rose-text"
                        aria-hidden
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-body-medium text-text-primary">
                          {item.id} · {item.name}
                        </span>
                        {(item.category || item.qa) && (
                          <Badge color="neutral">{item.category || item.qa}</Badge>
                        )}
                      </div>
                      <div className="truncate text-caption-1-regular text-text-secondary">
                        {item.details || item.note || (item.passed ? 'Verified cleanly' : 'Failed assertion')}
                      </div>
                    </div>
                  </div>
                  <Chip variant="caption" color={item.passed ? 'neutral' : 'rose'}>
                    {item.durationMs !== undefined ? `${item.durationMs}ms` : item.passed ? 'PASS' : 'FAIL'}
                  </Chip>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex min-h-[160px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border-button-default bg-background-secondary-default p-8 text-center">
              <RiShieldCheckLine className="size-8 text-foreground-icon-tertiary" aria-hidden />
              <p className="text-body-medium text-text-primary">Running verification suite…</p>
            </div>
          )}
        </TabPanel>
      </Tabs>

      {/* Inspector Modal for Audit / Outbox / Sync / Diagnostics */}
      {(selectedAudit || selectedOutbox || selectedSyncItem || selectedDiag) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
          <div className="flex w-full max-w-lg flex-col gap-4 rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-waitlist">
            <div className="flex items-center justify-between gap-2 border-b border-separator-border pb-3">
              <h3 className="text-headline-semibold text-text-primary">
                {selectedAudit
                  ? `Audit · ${selectedAudit.event_type}`
                  : selectedOutbox
                    ? `Outbox · ${selectedOutbox.event_type}`
                    : selectedSyncItem
                      ? `Offline mutation · ${selectedSyncItem.idempotency_key}`
                      : `Diagnostic · ${selectedDiag?.event_type}`}
              </h3>
              <CloseButton
                aria-label="Close inspector"
                onClick={() => {
                  setSelectedAudit(null);
                  setSelectedOutbox(null);
                  setSelectedSyncItem(null);
                  setSelectedDiag(null);
                }}
              />
            </div>

            <pre className="max-h-72 overflow-auto rounded-2xl bg-background-secondary-default p-3.5 font-mono text-xs text-text-secondary">
              {JSON.stringify(
                selectedAudit || selectedOutbox || selectedSyncItem || selectedDiag,
                null,
                2,
              )}
            </pre>

            <div className="flex justify-end gap-2">
              {(selectedAudit?.campaign_id || selectedSyncItem?.campaign_id || selectedDiag?.campaign_id) && (
                <Button
                  size="small"
                  variant="primary"
                  onClick={() => {
                    const cid =
                      selectedAudit?.campaign_id ||
                      selectedSyncItem?.campaign_id ||
                      selectedDiag?.campaign_id;
                    setSelectedAudit(null);
                    setSelectedSyncItem(null);
                    setSelectedDiag(null);
                    if (cid) onInspectCampaign(cid);
                  }}
                >
                  Open campaign brief →
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
