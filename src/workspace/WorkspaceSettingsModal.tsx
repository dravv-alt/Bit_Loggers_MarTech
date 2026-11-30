import { useEffect, useState } from 'react';
import {
  RiCloudOffLine,
  RiNotification3Line,
  RiPaletteLine,
  RiRefreshLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiUserLine,
  RiWifiOffLine,
} from '@remixicon/react';
import { Avatar } from '@/components/base/avatar/avatar';
import { Badge } from '@/components/base/badges/badge';
import { Button } from '@/components/base/buttons/button';
import { CloseButton } from '@/components/base/buttons/close-button';
import { Input } from '@/components/base/input/input';
import { Switch } from '@/components/base/switch/switch';
import { ThemeToggle } from '@/components/application/theme/theme-toggle';
import { cx } from '@/utils/cx';
import type { WorkspacePreferences, WorkspaceUser } from './types';
import { workspaceApi } from './workspaceApi';

type SettingsTab = 'profile' | 'appearance' | 'simulation' | 'notifications';

const THEME_PRESETS: Array<{
  id: WorkspacePreferences['themePreset'];
  label: string;
  description: string;
  swatch: string;
}> = [
  {
    id: 'default',
    label: 'BoardUI Default',
    description: 'Neutral slate surfaces with vibrant indigo & lime accents',
    swatch: '#2e6ef7',
  },
  {
    id: 'gesso',
    label: 'Gesso & Pigment',
    description: 'Editorial warm alabaster tones with cobalt contrast',
    swatch: '#1d4ed8',
  },
  {
    id: 'chiaroscuro',
    label: 'Chiaroscuro Ink',
    description: 'High-contrast graphite accents with crisp hairline dividers',
    swatch: '#475569',
  },
  {
    id: 'neoplastic',
    label: 'Neoplastic Primary',
    description: 'Primary red-amber studio emphasis for campaign metrics',
    swatch: '#d97706',
  },
];

export function WorkspaceSettingsModal({
  isOpen,
  currentUser,
  users,
  onSelectUser,
  onClose,
  onWorkspaceReset,
  onPreferencesChange,
  onNotify,
}: {
  isOpen: boolean;
  currentUser: WorkspaceUser;
  users: WorkspaceUser[];
  onSelectUser: (userId: string) => void;
  onClose: () => void;
  onWorkspaceReset: () => Promise<void>;
  onPreferencesChange: (prefs: WorkspacePreferences) => void;
  onNotify: (title: string, description: string, status?: 'success' | 'error' | 'information') => void;
}) {
  const [tab, setTab] = useState<SettingsTab>('profile');
  const [prefs, setPrefs] = useState<WorkspacePreferences>(() => workspaceApi.getPreferences());
  const [flags, setFlags] = useState(() => workspaceApi.getSimulationFlags());
  const [ceilingInput, setCeilingInput] = useState(String(prefs.spendCeilingUsd || 25));
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const latestPrefs = workspaceApi.getPreferences();
    setPrefs(latestPrefs);
    setCeilingInput(String(latestPrefs.spendCeilingUsd || 25));
    setFlags(workspaceApi.getSimulationFlags());
  }, [isOpen]);

  if (!isOpen) return null;

  const updatePref = (patch: Partial<WorkspacePreferences>) => {
    const next = workspaceApi.updatePreferences(patch);
    setPrefs(next);
    onPreferencesChange(next);
  };

  const handleToggleOffline = (val: boolean) => {
    workspaceApi.setOfflineMode(val, currentUser);
    setFlags(workspaceApi.getSimulationFlags());
    onNotify(
      val ? 'Offline mode active' : 'Online transport restored',
      val
        ? 'Campaign edits will queue locally with idempotency keys until synced.'
        : 'Queued changes can now replay directly to the API.',
      val ? 'information' : 'success',
    );
  };

  const handleToggleGemini = async (val: boolean) => {
    await workspaceApi.toggleGeminiFailure(val, currentUser);
    setFlags(workspaceApi.getSimulationFlags());
    onNotify(
      val ? 'Gemini outage simulated' : 'Gemini AI restored',
      val
        ? 'AI draft & executive summary requests will fail gracefully and log diagnostics.'
        : 'AI Brief Assistant and executive summarization are active.',
      val ? 'information' : 'success',
    );
  };

  const handleToggleEmail = async (val: boolean) => {
    await workspaceApi.toggleEmailFailure(val, currentUser);
    setFlags(workspaceApi.getSimulationFlags());
    onNotify(
      val ? 'SMTP outage simulated' : 'Email delivery restored',
      val
        ? 'Outbox notifications will enter retry backoff until recovered.'
        : 'Queued notifications can now process cleanly.',
      val ? 'information' : 'success',
    );
  };

  const handleReseed = async () => {
    setSeeding(true);
    try {
      await workspaceApi.seedWorkspace(currentUser);
      await onWorkspaceReset();
      onNotify('Workspace reseeded', 'Demo briefs, schedules, and audit records restored cleanly.', 'success');
    } finally {
      setSeeding(false);
    }
  };

  const navButtons: Array<{ id: SettingsTab; label: string; icon: typeof RiUserLine }> = [
    { id: 'profile', label: 'Account & roles', icon: RiUserLine },
    { id: 'appearance', label: 'Appearance & theme', icon: RiPaletteLine },
    { id: 'simulation', label: 'Guardrails & simulation', icon: RiShieldCheckLine },
    { id: 'notifications', label: 'Notification lanes', icon: RiNotification3Line },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Workspace settings"
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default shadow-waitlist"
      >
        <header className="flex items-center justify-between border-b border-separator-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-title-2-semibold text-text-primary">Workspace settings</h2>
            <Badge color="neutral">CampaignGrid v3</Badge>
          </div>
          <CloseButton aria-label="Close settings" onClick={onClose} />
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-12">
          <aside className="flex flex-row gap-1 overflow-x-auto border-b border-separator-border bg-background-secondary-default p-3 md:col-span-4 md:flex-col md:border-r md:border-b-0">
            {navButtons.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cx(
                    'flex shrink-0 cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-body-2-medium transition-colors',
                    active
                      ? 'bg-background-primary-default text-text-primary shadow-card'
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </aside>

          <div className="min-h-0 overflow-y-auto p-6 md:col-span-8">
            {tab === 'profile' && (
              <div className="flex flex-col gap-5">
                <div className="flex items-center gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <Avatar size="lg" color="blue" initials={currentUser.name.slice(0, 1).toUpperCase()} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-headline-medium text-text-primary">
                        {currentUser.name}
                      </span>
                      <Badge color="primary">{currentUser.role}</Badge>
                    </div>
                    <p className="truncate text-body-2-regular text-text-secondary">
                      {currentUser.email}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <span className="text-caption-1-semibold text-text-tertiary">
                    Switch active workspace persona
                  </span>
                  <div className="divide-y divide-separator-border overflow-hidden rounded-2xl border border-border-button-default bg-background-secondary-default">
                    {users.map((u) => (
                      <div key={u.id} className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <div className="text-body-medium text-text-primary">{u.name}</div>
                          <div className="text-caption-1-regular text-text-secondary">
                            {u.role} · {u.email}
                          </div>
                        </div>
                        <Button
                          size="xs"
                          variant={u.id === currentUser.id ? 'primary' : 'secondary'}
                          onClick={() => onSelectUser(u.id)}
                          disabled={u.id === currentUser.id}
                        >
                          {u.id === currentUser.id ? 'Active' : 'Switch'}
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <div>
                    <div className="text-body-medium text-text-primary">Reset enterprise dataset</div>
                    <div className="text-caption-1-regular text-text-secondary">
                      Restores clean seed briefs, flight schedule windows, and baseline diagnostics.
                    </div>
                  </div>
                  <Button
                    size="small"
                    variant="secondary"
                    leadingIcon={RiRefreshLine}
                    disabled={seeding}
                    onClick={handleReseed}
                  >
                    {seeding ? 'Reseeding…' : 'Reseed data'}
                  </Button>
                </div>
              </div>
            )}

            {tab === 'appearance' && (
              <div className="flex flex-col gap-5">
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <div>
                    <div className="text-body-medium text-text-primary">Surface mode</div>
                    <div className="text-caption-1-regular text-text-secondary">
                      Switch seamlessly between Apple Light and Dark workspace elevation.
                    </div>
                  </div>
                  <ThemeToggle appearance="segmented" />
                </div>

                <div className="flex flex-col gap-2">
                  <span className="text-caption-1-semibold text-text-tertiary">
                    Editorial palette preset
                  </span>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {THEME_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => updatePref({ themePreset: preset.id })}
                        className={cx(
                          'flex cursor-pointer items-start gap-2.5 rounded-2xl border p-3 text-left transition-colors',
                          prefs.themePreset === preset.id
                            ? 'border-accent-600 bg-background-secondary-default shadow-card'
                            : 'border-border-button-default hover:bg-background-secondary-default',
                        )}
                      >
                        <span
                          className="mt-1 size-3.5 shrink-0 rounded-full"
                          style={{ backgroundColor: preset.swatch }}
                        />
                        <div className="min-w-0">
                          <div className="text-body-2-medium text-text-primary">{preset.label}</div>
                          <div className="text-caption-1-regular text-text-secondary">
                            {preset.description}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <div>
                    <div className="text-body-medium text-text-primary">Compact pipeline rows</div>
                    <div className="text-caption-1-regular text-text-secondary">
                      Reduces vertical padding in table views for high-density triage.
                    </div>
                  </div>
                  <Switch
                    aria-label="Compact pipeline rows"
                    isSelected={prefs.compactDensity}
                    onChange={(val) => updatePref({ compactDensity: val })}
                  />
                </div>
              </div>
            )}

            {tab === 'simulation' && (
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <div className="flex items-start gap-2.5">
                    <RiWifiOffLine className="mt-0.5 size-4 text-status-orange-text" aria-hidden />
                    <div>
                      <div className="text-body-medium text-text-primary">
                        Simulate offline workspace
                      </div>
                      <div className="text-caption-1-regular text-text-secondary">
                        Routes campaign edits into the local Idempotent Sync Queue ({flags.pendingSyncCount} pending).
                      </div>
                    </div>
                  </div>
                  <Switch
                    aria-label="Simulate offline workspace"
                    isSelected={flags.isOfflineSimulated}
                    onChange={handleToggleOffline}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <div className="flex items-start gap-2.5">
                    <RiSparkling2Line className="mt-0.5 size-4 text-status-purple-text" aria-hidden />
                    <div>
                      <div className="text-body-medium text-text-primary">
                        Simulate Gemini AI outage
                      </div>
                      <div className="text-caption-1-regular text-text-secondary">
                        Tests graceful fallback and diagnostic trace logging in Proposal Studio.
                      </div>
                    </div>
                  </div>
                  <Switch
                    aria-label="Simulate Gemini AI outage"
                    isSelected={flags.isGeminiFailing}
                    onChange={handleToggleGemini}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <div className="flex items-start gap-2.5">
                    <RiCloudOffLine className="mt-0.5 size-4 text-status-rose-text" aria-hidden />
                    <div>
                      <div className="text-body-medium text-text-primary">
                        Simulate email gateway failure
                      </div>
                      <div className="text-caption-1-regular text-text-secondary">
                        Holds outbox dispatches in exponential retry backoff until recovered.
                      </div>
                    </div>
                  </div>
                  <Switch
                    aria-label="Simulate email gateway failure"
                    isSelected={flags.isEmailFailing}
                    onChange={handleToggleEmail}
                  />
                </div>

                <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <div className="min-w-0 flex-1">
                    <Input
                      label="Portfolio CPA ceiling (USD)"
                      type="number"
                      size="small"
                      value={ceilingInput}
                      onChange={setCeilingInput}
                    />
                  </div>
                  <Button
                    size="small"
                    variant="secondary"
                    onClick={() => {
                      const val = Math.max(5, Number(ceilingInput) || 25);
                      updatePref({ spendCeilingUsd: val });
                      onNotify('CPA ceiling saved', `Spend guardrail updated to $${val.toFixed(2)}.`, 'success');
                    }}
                  >
                    Save ceiling
                  </Button>
                </div>
              </div>
            )}

            {tab === 'notifications' && (
              <div className="divide-y divide-separator-border overflow-hidden rounded-2xl border border-border-button-default bg-background-secondary-default">
                <div className="flex items-center justify-between gap-3 p-4">
                  <div>
                    <div className="text-body-medium text-text-primary">Daily executive digest</div>
                    <div className="text-caption-1-regular text-text-secondary">
                      Email roll-up of newly submitted versions and spend guardrail alerts.
                    </div>
                  </div>
                  <Switch
                    aria-label="Daily executive digest"
                    isSelected={prefs.emailDigest}
                    onChange={(val) => updatePref({ emailDigest: val })}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 p-4">
                  <div>
                    <div className="text-body-medium text-text-primary">Review decision alerts</div>
                    <div className="text-caption-1-regular text-text-secondary">
                      Immediate notification when reviewers approve or request revisions.
                    </div>
                  </div>
                  <Switch
                    aria-label="Review decision alerts"
                    isSelected={prefs.decisionAlerts}
                    onChange={(val) => updatePref({ decisionAlerts: val })}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 p-4">
                  <div>
                    <div className="text-body-medium text-text-primary">
                      Schedule collision warnings
                    </div>
                    <div className="text-caption-1-regular text-text-secondary">
                      Alerts when channel dates overlap existing approved flight windows.
                    </div>
                  </div>
                  <Switch
                    aria-label="Schedule collision warnings"
                    isSelected={prefs.collisionAlerts}
                    onChange={(val) => updatePref({ collisionAlerts: val })}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

