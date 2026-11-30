import { useCallback, useEffect, useState } from 'react';
import {
  RiBuilding4Line,
  RiCheckLine,
  RiCloudOffLine,
  RiDeleteBinLine,
  RiFileCopyLine,
  RiGroupLine,
  RiLogoutBoxRLine,
  RiMailAddLine,
  RiMailCheckLine,
  RiNotification3Line,
  RiPaletteLine,
  RiRefreshLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiTeamLine,
  RiUserLine,
  RiWifiOffLine,
} from '@remixicon/react';
import { Avatar } from '@/components/base/avatar/avatar';
import { Badge } from '@/components/base/badges/badge';
import { Chip } from '@/components/base/badges/chip';
import { Button } from '@/components/base/buttons/button';
import { CloseButton } from '@/components/base/buttons/close-button';
import { Input } from '@/components/base/input/input';
import { Select, SelectItem } from '@/components/base/select/select';
import { Switch } from '@/components/base/switch/switch';
import { ThemeToggle } from '@/components/application/theme/theme-toggle';
import { cx } from '@/utils/cx';
import {
  ORG_ROLE_META,
  evaluateOrgCapabilities,
  normalizeRole,
  roleDisplayLabel,
} from './stateMachine';
import type {
  AuthSessionBundle,
  OrgMemberRecord,
  OrgMembershipSummary,
  OrgRole,
  TeamInvitationRecord,
  WorkspaceOrganization,
  WorkspacePreferences,
  WorkspaceTeam,
  WorkspaceUser,
} from './types';
import { workspaceApi } from './workspaceApi';

type SettingsTab = 'profile' | 'organization' | 'appearance' | 'simulation' | 'notifications';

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

const ALL_ROLE_OPTIONS: OrgRole[] = [
  'org_owner',
  'org_admin',
  'workspace_manager',
  'contributor',
  'reviewer',
  'client_guest',
  'stakeholder',
];

const INVITE_ROLE_OPTIONS: OrgRole[] = [
  'org_admin',
  'workspace_manager',
  'contributor',
  'reviewer',
  'client_guest',
  'stakeholder',
];

export function WorkspaceSettingsModal({
  isOpen,
  initialTab = 'profile',
  currentUser,
  users,
  organization,
  memberships = [],
  onSelectUser,
  onSessionUpdated,
  onSignedOut,
  onClose,
  onWorkspaceReset,
  onPreferencesChange,
  onNotify,
}: {
  isOpen: boolean;
  initialTab?: SettingsTab;
  currentUser: WorkspaceUser;
  users: WorkspaceUser[];
  organization?: WorkspaceOrganization | null;
  memberships?: OrgMembershipSummary[];
  onSelectUser: (userId: string) => void;
  onSessionUpdated?: (session: AuthSessionBundle) => void;
  onSignedOut?: () => void;
  onClose: () => void;
  onWorkspaceReset: () => Promise<void>;
  onPreferencesChange: (prefs: WorkspacePreferences) => void;
  onNotify: (title: string, description: string, status?: 'success' | 'error' | 'information') => void;
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [prefs, setPrefs] = useState<WorkspacePreferences>(() => workspaceApi.getPreferences());
  const [flags, setFlags] = useState(() => workspaceApi.getSimulationFlags());
  const [ceilingInput, setCeilingInput] = useState(String(prefs.spendCeilingUsd || 25));
  const [seeding, setSeeding] = useState(false);

  // Account verification, workspace join, and account deletion state
  const [verifyTokenInput, setVerifyTokenInput] = useState('');
  const [verifyingEmail, setVerifyingEmail] = useState(false);
  const [acceptInviteInput, setAcceptInviteInput] = useState('');
  const [acceptingInvite, setAcceptingInvite] = useState(false);
  const [switchingOrgId, setSwitchingOrgId] = useState<string | null>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Organization & Team Hierarchy state
  const [orgLoading, setOrgLoading] = useState(false);
  const [orgRecord, setOrgRecord] = useState<WorkspaceOrganization | null>(organization || null);
  const [orgNameInput, setOrgNameInput] = useState(organization?.name || '');
  const [orgIndustryInput, setOrgIndustryInput] = useState(organization?.industry || 'MarTech');
  const [orgCurrencyInput, setOrgCurrencyInput] = useState(organization?.default_currency || 'USD');
  const [orgCeilingInput, setOrgCeilingInput] = useState(String(organization?.spend_ceiling_usd || 50000));
  const [savingOrg, setSavingOrg] = useState(false);

  const [teams, setTeams] = useState<WorkspaceTeam[]>([]);
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamDept, setNewTeamDept] = useState('Marketing');
  const [creatingTeam, setCreatingTeam] = useState(false);

  const [members, setMembers] = useState<OrgMemberRecord[]>([]);
  const [savingMemberId, setSavingMemberId] = useState<string | null>(null);
  const [clientEditBuffer, setClientEditBuffer] = useState<Record<string, string>>({});

  const [invitations, setInvitations] = useState<TeamInvitationRecord[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<OrgRole>('contributor');
  const [inviteTeamId, setInviteTeamId] = useState('');
  const [sendingInvite, setSendingInvite] = useState(false);
  const [lastInviteToken, setLastInviteToken] = useState<string | null>(null);

  const [deleteOrgConfirmName, setDeleteOrgConfirmName] = useState('');
  const [deletingOrg, setDeletingOrg] = useState(false);

  const orgCaps = evaluateOrgCapabilities(
    currentUser,
    Number(orgRecord?.spend_ceiling_usd ?? organization?.spend_ceiling_usd ?? 50000),
  );
  const canEditOrgGovernance = orgCaps.can_manage_billing_sso;
  const canManageTeams = orgCaps.team_management_scope !== 'none';
  const myRole = normalizeRole(currentUser.role);

  const assignableRoles = ALL_ROLE_OPTIONS.filter((candidate) => {
    if (myRole === 'org_owner') return true;
    if (myRole === 'org_admin') return candidate !== 'org_owner';
    if (myRole === 'workspace_manager') {
      return ['contributor', 'reviewer', 'client_guest', 'stakeholder'].includes(candidate);
    }
    return false;
  });

  const invitableRoles = INVITE_ROLE_OPTIONS.filter((candidate) => assignableRoles.includes(candidate));

  const loadOrganizationConsole = useCallback(async () => {
    setOrgLoading(true);
    try {
      const [orgRes, teamList, memberList] = await Promise.all([
        workspaceApi.getCurrentOrganization(),
        workspaceApi.listTeams(),
        workspaceApi.listMembers(),
      ]);
      if (orgRes?.organization) {
        setOrgRecord(orgRes.organization);
        setOrgNameInput(orgRes.organization.name || '');
        setOrgIndustryInput(orgRes.organization.industry || 'MarTech');
        setOrgCurrencyInput(orgRes.organization.default_currency || 'USD');
        setOrgCeilingInput(String(Number(orgRes.organization.spend_ceiling_usd || 50000)));
      }
      setTeams(teamList);
      setMembers(memberList);
      const nextClients: Record<string, string> = {};
      for (const m of memberList) {
        nextClients[m.user_id] = Array.isArray(m.assigned_client_ids)
          ? m.assigned_client_ids.join(', ')
          : '';
      }
      setClientEditBuffer(nextClients);

      if (canManageTeams) {
        try {
          const inviteList = await workspaceApi.listInvitations();
          setInvitations(inviteList);
        } catch {
          setInvitations([]);
        }
      } else {
        setInvitations([]);
      }
    } catch {
      // Offline / unauthenticated fallback keeps displayed cached organization cleanly
      if (organization) {
        setOrgRecord(organization);
        setOrgNameInput(organization.name || '');
      }
    } finally {
      setOrgLoading(false);
    }
  }, [canManageTeams, organization]);

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab);
    const latestPrefs = workspaceApi.getPreferences();
    setPrefs(latestPrefs);
    setCeilingInput(String(latestPrefs.spendCeilingUsd || 25));
    setFlags(workspaceApi.getSimulationFlags());
    setConfirmDeleteAccount(false);
    setDeleteOrgConfirmName('');
    setLastInviteToken(null);
  }, [initialTab, isOpen]);

  useEffect(() => {
    if (isOpen && tab === 'organization') {
      loadOrganizationConsole();
    }
  }, [isOpen, loadOrganizationConsole, tab]);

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
        ? 'AI draft & executive summary requests will fail cleanly and log telemetry.'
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

  const handleSwitchWorkspace = async (orgId: string) => {
    setSwitchingOrgId(orgId);
    try {
      const nextSession = await workspaceApi.switchOrganization(orgId);
      onSessionUpdated?.(nextSession);
      onNotify(
        'Workspace switched',
        `Now operating inside ${nextSession.organization?.name || orgId}.`,
        'success',
      );
      await onWorkspaceReset();
    } catch (err: unknown) {
      onNotify('Switch failed', (err as Error).message, 'error');
    } finally {
      setSwitchingOrgId(null);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptInviteInput.trim()) return;
    setAcceptingInvite(true);
    try {
      const res = await workspaceApi.acceptInvitation(acceptInviteInput.trim());
      setAcceptInviteInput('');
      const refreshed = await workspaceApi.switchOrganization(res.org_id);
      onSessionUpdated?.(refreshed);
      await onWorkspaceReset();
      onNotify(
        'Joined team workspace',
        `Added to workspace as ${roleDisplayLabel(res.role)}.`,
        'success',
      );
    } catch (err: unknown) {
      onNotify('Invite failed', (err as Error).message, 'error');
    } finally {
      setAcceptingInvite(false);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyTokenInput.trim()) return;
    setVerifyingEmail(true);
    try {
      await workspaceApi.verifyEmail(verifyTokenInput.trim());
      setVerifyTokenInput('');
      const restored = await workspaceApi.restoreAuthSession();
      if (restored) onSessionUpdated?.(restored);
      onNotify('Email verified', 'Your work email address is now verified.', 'success');
    } catch (err: unknown) {
      onNotify('Verification failed', (err as Error).message, 'error');
    } finally {
      setVerifyingEmail(false);
    }
  };

  const handleLogoutAllDevices = async () => {
    await workspaceApi.logoutAll();
    onNotify('Sessions signed out', 'All active refresh tokens across devices were revoked.', 'information');
    onSignedOut?.();
    onClose();
  };

  const handleDeleteAccount = async () => {
    setDeletingAccount(true);
    try {
      await workspaceApi.deleteAccount();
      onNotify('Account deleted', 'Your personal account and sessions were permanently removed.', 'information');
      onSignedOut?.();
      onClose();
    } catch (err: unknown) {
      onNotify('Deletion blocked', (err as Error).message, 'error');
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleSaveOrgSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingOrg(true);
    try {
      const updated = await workspaceApi.updateOrganization({
        name: orgNameInput.trim(),
        industry: orgIndustryInput.trim(),
        default_currency: orgCurrencyInput.trim().toUpperCase(),
        spend_ceiling_usd: Math.max(1000, Number(orgCeilingInput) || 50000),
      });
      setOrgRecord(updated.organization);
      const stored = workspaceApi.getStoredAuthSession();
      if (stored && updated.organization) {
        onSessionUpdated?.({
          ...stored,
          organization: updated.organization,
          capabilities: updated.capabilities || stored.capabilities,
        });
      }
      await onWorkspaceReset();
      onNotify('Organization updated', 'Workspace governance and approval thresholds saved.', 'success');
    } catch (err: unknown) {
      onNotify('Save blocked', (err as Error).message, 'error');
    } finally {
      setSavingOrg(false);
    }
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim()) return;
    setCreatingTeam(true);
    try {
      await workspaceApi.createTeam({ name: newTeamName.trim(), department: newTeamDept.trim() || 'Marketing' });
      setNewTeamName('');
      await loadOrganizationConsole();
      onNotify('Team created', 'Department added to your organization directory.', 'success');
    } catch (err: unknown) {
      onNotify('Team creation blocked', (err as Error).message, 'error');
    } finally {
      setCreatingTeam(false);
    }
  };

  const handleUpdateMember = async (
    targetUserId: string,
    patch: { role?: string; team_id?: string | null; assigned_client_ids?: string[]; status?: string },
  ) => {
    setSavingMemberId(targetUserId);
    try {
      await workspaceApi.updateMember(targetUserId, patch);
      await loadOrganizationConsole();
      await onWorkspaceReset();
      onNotify('Member updated', 'Role and workspace hierarchy assignments saved.', 'success');
    } catch (err: unknown) {
      onNotify('Update blocked', (err as Error).message, 'error');
    } finally {
      setSavingMemberId(null);
    }
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setSendingInvite(true);
    try {
      const created = await workspaceApi.createInvitation({
        email: inviteEmail.trim(),
        target_role: inviteRole,
        team_id: inviteTeamId || null,
      });
      setInviteEmail('');
      setLastInviteToken(created.invite_token || null);
      await loadOrganizationConsole();
      onNotify('Invitation created', `Invite queued for ${created.email}.`, 'success');
    } catch (err: unknown) {
      onNotify('Invite failed', (err as Error).message, 'error');
    } finally {
      setSendingInvite(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    try {
      await workspaceApi.revokeInvitation(inviteId);
      await loadOrganizationConsole();
      onNotify('Invitation revoked', 'Pending team invitation cancelled.', 'information');
    } catch (err: unknown) {
      onNotify('Revoke failed', (err as Error).message, 'error');
    }
  };

  const handleCopyInviteLink = async (token: string) => {
    const url = `${window.location.origin}/?view=workspace&invite=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
      onNotify('Invite link copied', 'Share this link cleanly with your teammate.', 'success');
    } catch {
      onNotify('Invite token ready', token, 'information');
    }
  };

  const handleDeleteOrganization = async () => {
    if (!orgRecord || deleteOrgConfirmName.trim() !== orgRecord.name) return;
    setDeletingOrg(true);
    try {
      await workspaceApi.deleteOrganization();
      onNotify('Organization deleted', `"${orgRecord.name}" and its workspace data were deleted.`, 'information');
      onSignedOut?.();
      onClose();
    } catch (err: unknown) {
      onNotify('Organization deletion blocked', (err as Error).message, 'error');
    } finally {
      setDeletingOrg(false);
    }
  };

  const navButtons: Array<{ id: SettingsTab; label: string; icon: typeof RiUserLine }> = [
    { id: 'profile', label: 'Account & workspaces', icon: RiUserLine },
    { id: 'organization', label: 'Organization & team', icon: RiBuilding4Line },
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
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default shadow-waitlist"
      >
        <header className="flex items-center justify-between border-b border-separator-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-title-2-semibold text-text-primary">Workspace settings</h2>
            <Badge color="neutral">{orgRecord?.name || organization?.name || 'CampaignGrid'}</Badge>
          </div>
          <CloseButton aria-label="Close settings" onClick={onClose} />
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-12">
          <aside className="flex flex-row gap-1 overflow-x-auto border-b border-separator-border bg-background-secondary-default p-3 md:col-span-4 md:flex-col md:border-r md:border-b-0 lg:col-span-3">
            {navButtons.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cx(
                    'flex min-h-11 shrink-0 cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-body-2-medium transition-colors',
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

          <div className="min-h-0 overflow-y-auto p-6 md:col-span-8 lg:col-span-9">
            {/* TAB 1: ACCOUNT & WORKSPACES */}
            {tab === 'profile' && (
              <div className="flex flex-col gap-5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar size="lg" color="blue" initials={currentUser.name.slice(0, 1).toUpperCase()} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-headline-medium text-text-primary">
                          {currentUser.name}
                        </span>
                        <Badge color="primary">{roleDisplayLabel(currentUser.role)}</Badge>
                        {currentUser.email_verified ? (
                          <Chip variant="caption" color="lime">Verified</Chip>
                        ) : (
                          <Chip variant="caption" color="orange">Unverified email</Chip>
                        )}
                      </div>
                      <p className="truncate text-body-2-regular text-text-secondary">
                        {currentUser.email}
                      </p>
                    </div>
                  </div>
                  {onSignedOut && (
                    <Button
                      size="small"
                      variant="secondary"
                      leadingIcon={RiLogoutBoxRLine}
                      onClick={async () => {
                        await workspaceApi.logout();
                        onSignedOut();
                        onClose();
                      }}
                    >
                      Sign out
                    </Button>
                  )}
                </div>

                {/* Email verification if pending */}
                {currentUser.email_verified === false && (
                  <form
                    onSubmit={handleVerifyEmail}
                    className="flex flex-wrap items-end gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4"
                  >
                    <div className="min-w-[200px] flex-1">
                      <Input
                        label="Verify email token"
                        placeholder="Paste token from verification email"
                        value={verifyTokenInput}
                        onChange={setVerifyTokenInput}
                      />
                    </div>
                    <Button
                      type="submit"
                      size="small"
                      variant="primary"
                      leadingIcon={RiMailCheckLine}
                      disabled={verifyingEmail || !verifyTokenInput.trim()}
                    >
                      {verifyingEmail ? 'Verifying…' : 'Verify email'}
                    </Button>
                  </form>
                )}

                {/* Multi-Workspace Switcher */}
                <div className="flex flex-col gap-2">
                  <span className="text-caption-1-semibold text-text-tertiary">
                    Your workspaces ({Math.max(1, memberships.length)})
                  </span>
                  <div className="divide-y divide-separator-border overflow-hidden rounded-2xl border border-border-button-default bg-background-secondary-default">
                    {memberships.length > 0 ? (
                      memberships.map((m) => {
                        const isActiveOrg = m.org_id === currentUser.org_id;
                        return (
                          <div key={m.membership_id || m.org_id} className="flex items-center justify-between gap-3 px-4 py-3">
                            <div className="min-w-0">
                              <div className="truncate text-body-medium text-text-primary">
                                {m.org_name || m.org_id}
                              </div>
                              <div className="text-caption-1-regular text-text-secondary">
                                {roleDisplayLabel(m.role)}
                              </div>
                            </div>
                            <Button
                              size="xs"
                              variant={isActiveOrg ? 'primary' : 'secondary'}
                              disabled={isActiveOrg || switchingOrgId === m.org_id}
                              onClick={() => handleSwitchWorkspace(m.org_id)}
                            >
                              {isActiveOrg ? 'Active' : switchingOrgId === m.org_id ? 'Switching…' : 'Switch'}
                            </Button>
                          </div>
                        );
                      })
                    ) : (
                      <div className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <div className="text-body-medium text-text-primary">
                            {organization?.name || 'Bit Loggers Studio'}
                          </div>
                          <div className="text-caption-1-regular text-text-secondary">
                            {roleDisplayLabel(currentUser.role)}
                          </div>
                        </div>
                        <Badge color="primary">Active</Badge>
                      </div>
                    )}
                  </div>
                </div>

                {/* Join another organization via invite token */}
                <form
                  onSubmit={handleAcceptInvite}
                  className="flex flex-wrap items-end gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4"
                >
                  <div className="min-w-[220px] flex-1">
                    <Input
                      label="Join another organization"
                      placeholder="Paste team invitation token"
                      value={acceptInviteInput}
                      onChange={setAcceptInviteInput}
                    />
                  </div>
                  <Button
                    type="submit"
                    size="small"
                    variant="secondary"
                    leadingIcon={RiTeamLine}
                    disabled={acceptingInvite || !acceptInviteInput.trim()}
                  >
                    {acceptingInvite ? 'Joining…' : 'Join workspace'}
                  </Button>
                </form>

                {/* Dev-only quick persona switcher */}
                {workspaceApi.isDevBuild() && users.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className="text-caption-1-semibold text-text-tertiary">
                      Development role switcher
                    </span>
                    <div className="divide-y divide-separator-border overflow-hidden rounded-2xl border border-border-button-default bg-background-secondary-default">
                      {users.map((u) => (
                        <div key={u.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                          <div className="min-w-0">
                            <div className="truncate text-body-2-medium text-text-primary">{u.name}</div>
                            <div className="truncate text-caption-1-regular text-text-secondary">
                              {roleDisplayLabel(u.role)} · {u.email}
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
                )}

                {/* Session & Account Removal */}
                <div className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-body-medium text-text-primary">Revoke all active sessions</div>
                      <div className="text-caption-1-regular text-text-secondary">
                        Sign out from all browsers and mobile devices using your account.
                      </div>
                    </div>
                    <Button size="small" variant="secondary" onClick={handleLogoutAllDevices}>
                      Sign out everywhere
                    </Button>
                  </div>

                  <div className="h-px bg-separator-border" />

                  {!confirmDeleteAccount ? (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-body-medium text-status-rose-text">Delete personal account</div>
                        <div className="text-caption-1-regular text-text-secondary">
                          Permanently removes credentials and active memberships. Sole organization owners must transfer ownership first.
                        </div>
                      </div>
                      <Button
                        size="small"
                        variant="secondary"
                        leadingIcon={RiDeleteBinLine}
                        onClick={() => setConfirmDeleteAccount(true)}
                      >
                        Delete account
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-status-rose-background p-3">
                      <span className="text-body-2-medium text-status-rose-text">
                        Confirm permanent account deletion?
                      </span>
                      <div className="flex items-center gap-2">
                        <Button size="xs" variant="secondary" onClick={() => setConfirmDeleteAccount(false)}>
                          Cancel
                        </Button>
                        <Button
                          size="xs"
                          variant="danger"
                          disabled={deletingAccount}
                          onClick={handleDeleteAccount}
                        >
                          {deletingAccount ? 'Deleting…' : 'Confirm delete'}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: ORGANIZATION & TEAM HIERARCHY */}
            {tab === 'organization' && (
              <div className="flex flex-col gap-5">
                {orgLoading && (
                  <p className="text-body-2-regular text-text-secondary">Loading organization directory…</p>
                )}

                {/* Organization Profile & Governance Ceiling */}
                <form
                  onSubmit={handleSaveOrgSettings}
                  className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <RiBuilding4Line className="size-4 text-accent-600" aria-hidden />
                      <h3 className="text-headline-medium text-text-primary">Organization governance</h3>
                    </div>
                    <Badge color={canEditOrgGovernance ? 'primary' : 'neutral'}>
                      {canEditOrgGovernance ? 'Billing & security admin' : 'Read only'}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input
                      label="Organization name"
                      value={orgNameInput}
                      onChange={setOrgNameInput}
                      isDisabled={!canEditOrgGovernance}
                    />
                    <Input
                      label="Industry"
                      value={orgIndustryInput}
                      onChange={setOrgIndustryInput}
                      isDisabled={!canEditOrgGovernance}
                    />
                    <Input
                      label="Default currency"
                      value={orgCurrencyInput}
                      onChange={setOrgCurrencyInput}
                      isDisabled={!canEditOrgGovernance}
                    />
                    <Input
                      label="Tier-1 manager approval cap (USD)"
                      type="number"
                      value={orgCeilingInput}
                      onChange={setOrgCeilingInput}
                      isDisabled={!canEditOrgGovernance}
                    />
                  </div>

                  {canEditOrgGovernance && (
                    <div className="flex justify-end pt-1">
                      <Button
                        type="submit"
                        size="small"
                        variant="primary"
                        leadingIcon={RiCheckLine}
                        disabled={savingOrg}
                      >
                        {savingOrg ? 'Saving…' : 'Save organization'}
                      </Button>
                    </div>
                  )}
                </form>

                {/* Teams / Departments */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <RiTeamLine className="size-4 text-text-secondary" aria-hidden />
                    <span className="text-caption-1-semibold text-text-tertiary">
                      Departments & teams ({teams.length})
                    </span>
                  </div>
                  <div className="divide-y divide-separator-border overflow-hidden rounded-2xl border border-border-button-default bg-background-secondary-default">
                    {teams.map((t) => (
                      <div key={t.team_id} className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <div className="text-body-medium text-text-primary">{t.name}</div>
                          <div className="text-caption-1-regular text-text-secondary">
                            {t.department || 'Marketing'} · {Number(t.member_count || 0)} members
                          </div>
                        </div>
                        <Badge color="neutral">{t.team_id}</Badge>
                      </div>
                    ))}
                    {teams.length === 0 && (
                      <div className="px-4 py-3 text-body-2-regular text-text-secondary">
                        No teams configured yet.
                      </div>
                    )}
                  </div>

                  {canManageTeams && (
                    <form
                      onSubmit={handleCreateTeam}
                      className="grid grid-cols-1 items-end gap-2 pt-1 sm:grid-cols-12"
                    >
                      <div className="sm:col-span-5">
                        <Input
                          label="New team name"
                          placeholder="Paid Acquisition"
                          size="small"
                          value={newTeamName}
                          onChange={setNewTeamName}
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <Input
                          label="Department"
                          placeholder="Growth"
                          size="small"
                          value={newTeamDept}
                          onChange={setNewTeamDept}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Button
                          type="submit"
                          size="small"
                          variant="secondary"
                          disabled={creatingTeam || !newTeamName.trim()}
                          className="w-full justify-center"
                        >
                          {creatingTeam ? 'Adding…' : 'Create team'}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>

                {/* Member Roster & 7-Role Hierarchy Controls */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <RiGroupLine className="size-4 text-text-secondary" aria-hidden />
                      <span className="text-caption-1-semibold text-text-tertiary">
                        Team hierarchy & role assignments ({members.length})
                      </span>
                    </div>
                  </div>
                  <div className="divide-y divide-separator-border overflow-hidden rounded-2xl border border-border-button-default bg-background-secondary-default">
                    {members.map((m) => {
                      const memberRole = normalizeRole(m.role);
                      const isSelf = m.user_id === currentUser.id;
                      const canEditThisMember =
                        canManageTeams &&
                        !isSelf &&
                        ORG_ROLE_META[myRole].rank > ORG_ROLE_META[memberRole].rank;

                      return (
                        <div key={m.user_id} className="flex flex-col gap-2.5 px-4 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Avatar size="sm" color="blue" initials={m.name.slice(0, 1).toUpperCase()} />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="truncate text-body-medium text-text-primary">
                                    {m.name}
                                  </span>
                                  <Badge color={memberRole === 'org_owner' ? 'primary' : 'neutral'}>
                                    {roleDisplayLabel(m.role)}
                                  </Badge>
                                  {isSelf && <Chip variant="caption" color="lime">You</Chip>}
                                </div>
                                <div className="truncate text-caption-1-regular text-text-secondary">
                                  {m.email}
                                  {m.team_name ? ` · ${m.team_name}` : ''}
                                  {m.title ? ` · ${m.title}` : ''}
                                </div>
                              </div>
                            </div>

                            {canEditThisMember && assignableRoles.length > 0 && (
                              <div className="flex flex-wrap items-center gap-2">
                                <div className="w-48">
                                  <Select
                                    size="sm"
                                    aria-label={`Change role for ${m.name}`}
                                    selectedKey={memberRole}
                                    isDisabled={savingMemberId === m.user_id}
                                    onSelectionChange={(k) => {
                                      if (k && k !== memberRole) {
                                        handleUpdateMember(m.user_id, { role: String(k) });
                                      }
                                    }}
                                  >
                                    {assignableRoles.map((r) => (
                                      <SelectItem key={r} id={r}>
                                        {ORG_ROLE_META[r].label}
                                      </SelectItem>
                                    ))}
                                  </Select>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Assigned Client IDs for Client Guest / Manager / Stakeholder scoping */}
                          {canEditThisMember && (
                            <div className="flex flex-wrap items-center gap-2 ps-9">
                              <div className="min-w-[180px] flex-1">
                                <Input
                                  size="small"
                                  aria-label={`Assigned client IDs for ${m.name}`}
                                  placeholder="Assigned client IDs (e.g. cli-acme, cli-nordic)"
                                  value={clientEditBuffer[m.user_id] ?? ''}
                                  onChange={(val) =>
                                    setClientEditBuffer((prev) => ({ ...prev, [m.user_id]: val }))
                                  }
                                />
                              </div>
                              <Button
                                size="xs"
                                variant="secondary"
                                disabled={savingMemberId === m.user_id}
                                onClick={() => {
                                  const parsed = (clientEditBuffer[m.user_id] || '')
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean);
                                  handleUpdateMember(m.user_id, { assigned_client_ids: parsed });
                                }}
                              >
                                Save clients
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Invite Teammates & Pending Invitations */}
                {canManageTeams && (
                  <div className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                    <div className="flex items-center gap-2">
                      <RiMailAddLine className="size-4 text-accent-600" aria-hidden />
                      <h3 className="text-headline-medium text-text-primary">Invite team member</h3>
                    </div>

                    <form onSubmit={handleSendInvite} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-12">
                      <div className="sm:col-span-5">
                        <Input
                          label="Work email"
                          type="email"
                          size="small"
                          placeholder="teammate@company.com"
                          value={inviteEmail}
                          onChange={setInviteEmail}
                        />
                      </div>
                      <div className="flex flex-col gap-1 sm:col-span-4">
                        <span className="text-body-2-medium text-text-primary">Role</span>
                        <Select
                          size="sm"
                          aria-label="Invited role"
                          selectedKey={inviteRole}
                          onSelectionChange={(k) => k && setInviteRole(String(k) as OrgRole)}
                        >
                          {invitableRoles.map((r) => (
                            <SelectItem key={r} id={r}>
                              {ORG_ROLE_META[r].label}
                            </SelectItem>
                          ))}
                        </Select>
                      </div>
                      <div className="sm:col-span-3">
                        <Button
                          type="submit"
                          size="small"
                          variant="primary"
                          disabled={sendingInvite || !inviteEmail.trim()}
                          className="w-full justify-center"
                        >
                          {sendingInvite ? 'Sending…' : 'Send invite'}
                        </Button>
                      </div>
                    </form>

                    {teams.length > 0 && (
                      <div className="flex items-center gap-2">
                        <span className="text-caption-1-regular text-text-secondary">Assign to team:</span>
                        <div className="w-56">
                          <Select
                            size="sm"
                            aria-label="Team assignment"
                            selectedKey={inviteTeamId || '__none__'}
                            onSelectionChange={(k) =>
                              setInviteTeamId(k === '__none__' ? '' : String(k || ''))
                            }
                          >
                            <SelectItem id="__none__">Organization-wide</SelectItem>
                            {teams.map((t) => (
                              <SelectItem key={t.team_id} id={t.team_id}>
                                {t.name}
                              </SelectItem>
                            ))}
                          </Select>
                        </div>
                      </div>
                    )}

                    {lastInviteToken && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-background-primary-default px-3.5 py-2.5 text-caption-1-regular">
                        <span className="truncate font-mono text-text-primary">
                          Invite token: {lastInviteToken}
                        </span>
                        <Button
                          size="xs"
                          variant="secondary"
                          leadingIcon={RiFileCopyLine}
                          onClick={() => handleCopyInviteLink(lastInviteToken)}
                        >
                          Copy link
                        </Button>
                      </div>
                    )}

                    {invitations.length > 0 && (
                      <div className="divide-y divide-separator-border overflow-hidden rounded-xl border border-border-button-default bg-background-primary-default">
                        {invitations.map((inv) => (
                          <div key={inv.invite_id} className="flex items-center justify-between gap-2 px-3 py-2">
                            <div className="min-w-0">
                              <div className="truncate text-body-2-medium text-text-primary">{inv.email}</div>
                              <div className="text-caption-1-regular text-text-secondary">
                                {roleDisplayLabel(inv.target_role)} · {inv.status}
                              </div>
                            </div>
                            {inv.status === 'PENDING' && (
                              <Button
                                size="xs"
                                variant="secondary"
                                onClick={() => handleRevokeInvite(inv.invite_id)}
                              >
                                Revoke
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Org Owner Exclusive Deletion Danger Zone */}
                {orgRecord && (
                  <div className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-body-medium text-status-rose-text">Delete organization</div>
                        <div className="text-caption-1-regular text-text-secondary">
                          {orgCaps.can_delete_org
                            ? `Permanently deletes "${orgRecord.name}" and all memberships. Type the exact organization name to confirm.`
                            : 'Restricted strictly to the Organization Owner. Billing & Security admins cannot delete the organization.'}
                        </div>
                      </div>
                    </div>

                    {orgCaps.can_delete_org && (
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-[220px] flex-1">
                          <Input
                            size="small"
                            placeholder={`Type "${orgRecord.name}"`}
                            value={deleteOrgConfirmName}
                            onChange={setDeleteOrgConfirmName}
                          />
                        </div>
                        <Button
                          size="small"
                          variant="danger"
                          leadingIcon={RiDeleteBinLine}
                          disabled={deletingOrg || deleteOrgConfirmName.trim() !== orgRecord.name}
                          onClick={handleDeleteOrganization}
                        >
                          {deletingOrg ? 'Deleting…' : 'Delete organization'}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: APPEARANCE */}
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

            {/* TAB 4: GUARDRAILS & SIMULATION */}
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

                {workspaceApi.isDevBuild() && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                    <div>
                      <div className="text-body-medium text-text-primary">Reset demo dataset</div>
                      <div className="text-caption-1-regular text-text-secondary">
                        Restores sample briefs, schedule windows, and baseline telemetry in dev mode.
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
                )}
              </div>
            )}

            {/* TAB 5: NOTIFICATION LANES */}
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
