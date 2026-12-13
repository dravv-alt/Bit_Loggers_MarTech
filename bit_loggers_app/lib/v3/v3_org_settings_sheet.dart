import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/mobile_permission_manager.dart';
import '../models/models.dart';
import '../services/api_service.dart';
import '../state/campaign_state_machine.dart';
import 'v3_components.dart';
import 'v3_tokens.dart';

class V3OrgSettingsSheet extends StatefulWidget {
  final ApiService api;
  final V3Palette palette;
  final bool isDark;
  final ValueChanged<bool> onToggleDark;
  final String activeVersion;
  final ValueChanged<String> onSwitchVersion;
  final Future<void> Function() onWorkspaceUpdated;
  final VoidCallback onSignedOut;

  const V3OrgSettingsSheet({
    super.key,
    required this.api,
    required this.palette,
    required this.isDark,
    required this.onToggleDark,
    required this.activeVersion,
    required this.onSwitchVersion,
    required this.onWorkspaceUpdated,
    required this.onSignedOut,
  });

  @override
  State<V3OrgSettingsSheet> createState() => _V3OrgSettingsSheetState();
}

class _V3OrgSettingsSheetState extends State<V3OrgSettingsSheet> {
  String _tab = 'workspace'; // 'workspace' | 'team' | 'device'
  bool _loading = false;
  bool _saving = false;
  String? _statusMsg;
  String? _errorMsg;

  WorkspaceOrganization? _org;
  List<WorkspaceTeam> _teams = [];
  List<OrgMemberRecord> _members = [];
  List<TeamInvitationRecord> _invitations = [];

  late final TextEditingController _orgNameCtrl;
  late final TextEditingController _industryCtrl;
  late final TextEditingController _ceilingCtrl;
  late final TextEditingController _teamNameCtrl;
  late final TextEditingController _teamDeptCtrl;
  late final TextEditingController _inviteEmailCtrl;
  String _inviteRole = 'contributor';
  String? _inviteTeamId;

  @override
  void initState() {
    super.initState();
    final org = widget.api.currentOrganization;
    _org = org;
    _orgNameCtrl = TextEditingController(text: org?.name ?? 'Bit Loggers Studio');
    _industryCtrl = TextEditingController(text: org?.industry ?? 'Marketing');
    _ceilingCtrl = TextEditingController(
      text: (org?.spendCeilingUsd ?? 50000).round().toString(),
    );
    _teamNameCtrl = TextEditingController();
    _teamDeptCtrl = TextEditingController(text: 'Growth');
    _inviteEmailCtrl = TextEditingController();
    _loadGovernanceData();
  }

  @override
  void dispose() {
    _orgNameCtrl.dispose();
    _industryCtrl.dispose();
    _ceilingCtrl.dispose();
    _teamNameCtrl.dispose();
    _teamDeptCtrl.dispose();
    _inviteEmailCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadGovernanceData() async {
    setState(() => _loading = true);
    try {
      final caps = widget.api.currentCapabilities;
      WorkspaceOrganization? freshOrg;
      if (widget.api.hasAuthenticatedJwt) {
        try {
          freshOrg = await widget.api.getCurrentOrganization();
        } catch (_) {}
      }
      final results = await Future.wait([
        widget.api.getTeams(),
        widget.api.getOrgMembers(),
        if (caps.teamManagementScope != 'none' && widget.api.hasAuthenticatedJwt)
          widget.api.getInvitations()
        else
          Future.value(const <TeamInvitationRecord>[]),
      ]);
      if (!mounted) return;
      setState(() {
        if (freshOrg != null) {
          _org = freshOrg;
          _orgNameCtrl.text = freshOrg.name;
          _industryCtrl.text = freshOrg.industry;
          _ceilingCtrl.text = freshOrg.spendCeilingUsd.round().toString();
        }
        _teams = results[0] as List<WorkspaceTeam>;
        _members = (results[1] as List<OrgMemberRecord>)
          ..sort((a, b) => b.rank.compareTo(a.rank));
        _invitations = results[2] as List<TeamInvitationRecord>;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _saveOrgPolicy() async {
    final ceiling = double.tryParse(_ceilingCtrl.text.trim()) ?? 50000;
    setState(() {
      _saving = true;
      _errorMsg = null;
      _statusMsg = null;
    });
    try {
      final updated = await widget.api.updateOrganizationGovernance({
        'name': _orgNameCtrl.text.trim(),
        'industry': _industryCtrl.text.trim(),
        'spend_ceiling_usd': ceiling,
      });
      await widget.onWorkspaceUpdated();
      if (mounted) {
        setState(() {
          _org = updated;
          _statusMsg = 'Organization governance saved cleanly.';
        });
      }
    } catch (e) {
      if (mounted) setState(() => _errorMsg = e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _createTeam() async {
    final name = _teamNameCtrl.text.trim();
    if (name.length < 2) {
      setState(() => _errorMsg = 'Team name must be at least 2 characters.');
      return;
    }
    setState(() {
      _saving = true;
      _errorMsg = null;
      _statusMsg = null;
    });
    try {
      await widget.api.createTeam(
        name: name,
        department: _teamDeptCtrl.text.trim().isEmpty
            ? 'Marketing'
            : _teamDeptCtrl.text.trim(),
      );
      _teamNameCtrl.clear();
      await _loadGovernanceData();
      if (mounted) setState(() => _statusMsg = 'Created team "$name".');
    } catch (e) {
      if (mounted) setState(() => _errorMsg = e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _sendInvitation() async {
    final email = _inviteEmailCtrl.text.trim();
    if (!email.contains('@')) {
      setState(() => _errorMsg = 'Enter a valid teammate email address.');
      return;
    }
    setState(() {
      _saving = true;
      _errorMsg = null;
      _statusMsg = null;
    });
    try {
      final inv = await widget.api.createInvitation(
        email: email,
        targetRole: _inviteRole,
        teamId: _inviteTeamId,
      );
      _inviteEmailCtrl.clear();
      await _loadGovernanceData();
      if (mounted) {
        final tokNote = (inv.inviteToken != null && inv.inviteToken!.isNotEmpty)
            ? ' Invite token copied: ${inv.inviteToken}'
            : '';
        if (inv.inviteToken != null && inv.inviteToken!.isNotEmpty) {
          Clipboard.setData(ClipboardData(text: inv.inviteToken!));
        }
        setState(() => _statusMsg = 'Invitation queued for $email.$tokNote');
      }
    } catch (e) {
      if (mounted) setState(() => _errorMsg = e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _changeMemberRole(OrgMemberRecord member, String newRole) async {
    setState(() {
      _saving = true;
      _errorMsg = null;
      _statusMsg = null;
    });
    try {
      await widget.api.updateOrgMember(member.userId, {'role': newRole});
      await _loadGovernanceData();
      await widget.onWorkspaceUpdated();
      if (mounted) {
        setState(() => _statusMsg =
            'Updated ${member.name} to ${roleDisplayLabel(newRole)}.');
      }
    } catch (e) {
      if (mounted) setState(() => _errorMsg = e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  List<String> _assignableRolesFor(OrgCapabilities actorCaps) {
    if (actorCaps.role == 'org_owner') {
      return kOrgRoles.keys.toList();
    }
    if (actorCaps.role == 'org_admin') {
      return kOrgRoles.keys.where((r) => r != 'org_owner').toList();
    }
    if (actorCaps.role == 'workspace_manager') {
      return const ['contributor', 'reviewer', 'client_guest', 'stakeholder'];
    }
    return const [];
  }

  Future<void> _confirmDeleteOrg() async {
    final p = widget.palette;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: p.bgPrimary,
        surfaceTintColor: Colors.transparent,
        title: Text('Delete organization?', style: V3Tokens.title2(p)),
        content: Text(
          'This permanently deletes ${_org?.name ?? 'this workspace'} and revokes all active member sessions.',
          style: V3Tokens.bodyRegular(p),
        ),
        actions: [
          V3Button(
            label: 'Cancel',
            palette: p,
            onTap: () => Navigator.pop(ctx, false),
          ),
          V3Button(
            label: 'Delete organization',
            variant: V3ButtonVariant.danger,
            palette: p,
            onTap: () => Navigator.pop(ctx, true),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await widget.api.deleteOrganization();
      await widget.api.logout();
      if (mounted) {
        Navigator.pop(context);
        widget.onSignedOut();
      }
    } catch (e) {
      if (mounted) setState(() => _errorMsg = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.palette;
    final caps = widget.api.currentCapabilities;
    final screenWidth = MediaQuery.of(context).size.width;
    final dialogWidth = screenWidth > 680 ? 640.0 : screenWidth - 24;

    return Dialog(
      backgroundColor: p.bgPrimary,
      surfaceTintColor: Colors.transparent,
      insetPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 20),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: BorderSide(color: p.borderDefault),
      ),
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: dialogWidth,
          maxHeight: MediaQuery.of(context).size.height * 0.88,
        ),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Workspace & Governance', style: V3Tokens.title2(p)),
                        Text(
                          '${_org?.name ?? 'CampaignGrid'} • ${caps.roleLabel}',
                          style: V3Tokens.caption(p),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    constraints:
                        const BoxConstraints(minWidth: 44, minHeight: 44),
                    onPressed: () => Navigator.pop(context),
                    icon: Icon(Icons.close_rounded, color: p.iconSecondary),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              V3SegmentedControl<String>(
                palette: p,
                selected: _tab,
                options: const [
                  V3SegmentedOption(
                    id: 'workspace',
                    label: 'Workspace',
                    icon: Icons.apartment_outlined,
                  ),
                  V3SegmentedOption(
                    id: 'team',
                    label: 'Team & Roles',
                    icon: Icons.groups_outlined,
                  ),
                  V3SegmentedOption(
                    id: 'device',
                    label: 'App & Account',
                    icon: Icons.tune_rounded,
                  ),
                ],
                onSelect: (t) => setState(() => _tab = t),
              ),
              const SizedBox(height: 14),
              if (_errorMsg != null) ...[
                _alertCard(p, 'rose', _errorMsg!),
                const SizedBox(height: 10),
              ],
              if (_statusMsg != null) ...[
                _alertCard(p, 'lime', _statusMsg!),
                const SizedBox(height: 10),
              ],
              Expanded(
                child: _loading
                    ? Center(
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: p.accent500,
                        ),
                      )
                    : SingleChildScrollView(
                        child: _tab == 'workspace'
                            ? _buildWorkspaceTab(p, caps)
                            : _tab == 'team'
                                ? _buildTeamTab(p, caps)
                                : _buildDeviceAccountTab(p),
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildWorkspaceTab(V3Palette p, OrgCapabilities caps) {
    final memberships = widget.api.memberships;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (memberships.isNotEmpty) ...[
          Text('Organizations', style: V3Tokens.caption(p)),
          const SizedBox(height: 8),
          _groupedContainer(
            p,
            children: [
              for (int i = 0; i < memberships.length; i++) ...[
                if (i > 0) Divider(height: 1, thickness: 0.5, color: p.separator),
                InkWell(
                  onTap: memberships[i].orgId == _org?.orgId
                      ? null
                      : () async {
                          try {
                            await widget.api
                                .switchOrganization(memberships[i].orgId);
                            await _loadGovernanceData();
                            await widget.onWorkspaceUpdated();
                            if (mounted) {
                              setState(() => _statusMsg =
                                  'Switched workspace to ${memberships[i].orgName}.');
                            }
                          } catch (e) {
                            if (mounted) setState(() => _errorMsg = e.toString());
                          }
                        },
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(minHeight: 48),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 14, vertical: 10),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(memberships[i].orgName,
                                    style: V3Tokens.bodyMedium(p)),
                                Text(
                                  '${roleDisplayLabel(memberships[i].role)} • Tier-1 cap ${V3Tokens.formatMoney(memberships[i].spendCeilingUsd)}',
                                  style: V3Tokens.caption(p),
                                ),
                              ],
                            ),
                          ),
                          if (memberships[i].orgId == _org?.orgId)
                            V3Chip(label: 'Active', tone: 'lime', palette: p)
                          else
                            Text(
                              'Switch',
                              style: V3Tokens.caption(p, color: p.accentText),
                            ),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 16),
        ],

        Text('Governance & Spend Policy', style: V3Tokens.caption(p)),
        const SizedBox(height: 8),
        _groupedContainer(
          p,
          padding: const EdgeInsets.all(14),
          children: [
            _labeledInput(p, 'Organization name', _orgNameCtrl,
                readOnly: !caps.canManageBillingSso),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: _labeledInput(p, 'Industry', _industryCtrl,
                      readOnly: !caps.canManageBillingSso),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _labeledInput(
                    p,
                    'Tier-1 approval ceiling (USD)',
                    _ceilingCtrl,
                    readOnly: !caps.canManageBillingSso,
                    keyboardType: TextInputType.number,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            if (caps.canManageBillingSso)
              Align(
                alignment: AlignmentDirectional.centerEnd,
                child: V3Button(
                  label: _saving ? 'Saving…' : 'Save organization policy',
                  variant: V3ButtonVariant.primary,
                  palette: p,
                  onTap: _saving ? null : _saveOrgPolicy,
                ),
              )
            else
              Text(
                'Only Org Owners and Org Admins can update organization billing and ceiling policies.',
                style: V3Tokens.caption(p),
              ),
          ],
        ),

        if (caps.canDeleteOrg) ...[
          const SizedBox(height: 20),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: V3Button(
              label: 'Delete organization',
              icon: Icons.delete_outline_rounded,
              variant: V3ButtonVariant.danger,
              palette: p,
              onTap: _confirmDeleteOrg,
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildTeamTab(V3Palette p, OrgCapabilities caps) {
    final canManageTeam = caps.teamManagementScope != 'none';
    final assignable = _assignableRolesFor(caps);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Teams (${_teams.length})', style: V3Tokens.caption(p)),
        const SizedBox(height: 8),
        _groupedContainer(
          p,
          children: [
            for (int i = 0; i < _teams.length; i++) ...[
              if (i > 0) Divider(height: 1, thickness: 0.5, color: p.separator),
              Padding(
                padding:
                    const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(_teams[i].name, style: V3Tokens.bodyMedium(p)),
                        Text(_teams[i].department, style: V3Tokens.caption(p)),
                      ],
                    ),
                    V3Badge(
                      label: '${_teams[i].memberCount} members',
                      palette: p,
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
        if (canManageTeam && widget.api.hasAuthenticatedJwt) ...[
          const SizedBox(height: 12),
          _groupedContainer(
            p,
            padding: const EdgeInsets.all(14),
            children: [
              Text('Create team', style: V3Tokens.bodyMedium(p)),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: _labeledInput(p, 'Team name', _teamNameCtrl),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _labeledInput(p, 'Department', _teamDeptCtrl),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Align(
                alignment: AlignmentDirectional.centerEnd,
                child: V3Button(
                  label: 'Add team',
                  variant: V3ButtonVariant.primary,
                  small: true,
                  palette: p,
                  onTap: _saving ? null : _createTeam,
                ),
              ),
            ],
          ),
        ],

        const SizedBox(height: 16),
        Text('Member Hierarchy (${_members.length})', style: V3Tokens.caption(p)),
        const SizedBox(height: 8),
        _groupedContainer(
          p,
          children: [
            for (int i = 0; i < _members.length; i++) ...[
              if (i > 0) Divider(height: 1, thickness: 0.5, color: p.separator),
              Padding(
                padding:
                    const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _members[i].name,
                            style: V3Tokens.bodyMedium(p),
                          ),
                          Text(
                            '${_members[i].email} • Rank ${_members[i].rank}',
                            style: V3Tokens.caption(p),
                          ),
                        ],
                      ),
                    ),
                    if (canManageTeam &&
                        widget.api.hasAuthenticatedJwt &&
                        _members[i].userId != widget.api.currentUser.id &&
                        assignable.isNotEmpty)
                      PopupMenuButton<String>(
                        color: p.bgPrimary,
                        onSelected: (r) => _changeMemberRole(_members[i], r),
                        itemBuilder: (_) => assignable
                            .map((r) => PopupMenuItem(
                                  value: r,
                                  child: Text(
                                    roleDisplayLabel(r),
                                    style: V3Tokens.bodyMedium(p),
                                  ),
                                ))
                            .toList(),
                        child: Container(
                          constraints: const BoxConstraints(minHeight: 36),
                          padding: const EdgeInsets.symmetric(
                              horizontal: 10, vertical: 6),
                          decoration: BoxDecoration(
                            color: p.bgPrimary,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: p.borderDefault),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                _members[i].roleLabel,
                                style: V3Tokens.caption(p, color: p.textPrimary),
                              ),
                              const SizedBox(width: 4),
                              Icon(Icons.unfold_more_rounded,
                                  size: 14, color: p.iconSecondary),
                            ],
                          ),
                        ),
                      )
                    else
                      V3Badge(label: _members[i].roleLabel, palette: p),
                  ],
                ),
              ),
            ],
          ],
        ),

        if (canManageTeam && widget.api.hasAuthenticatedJwt) ...[
          const SizedBox(height: 16),
          Text('Invite teammate', style: V3Tokens.caption(p)),
          const SizedBox(height: 8),
          _groupedContainer(
            p,
            padding: const EdgeInsets.all(14),
            children: [
              _labeledInput(p, 'Work email', _inviteEmailCtrl,
                  keyboardType: TextInputType.emailAddress),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: PopupMenuButton<String>(
                      color: p.bgPrimary,
                      onSelected: (r) => setState(() => _inviteRole = r),
                      itemBuilder: (_) => assignable
                          .where((r) => r != 'org_owner')
                          .map((r) => PopupMenuItem(
                                value: r,
                                child: Text(roleDisplayLabel(r),
                                    style: V3Tokens.bodyMedium(p)),
                              ))
                          .toList(),
                      child: Container(
                        height: 44,
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        decoration: BoxDecoration(
                          color: p.bgPrimary,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: p.borderDefault),
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(
                                roleDisplayLabel(_inviteRole),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: V3Tokens.bodyMedium(p),
                              ),
                            ),
                            Icon(Icons.keyboard_arrow_down_rounded,
                                size: 16, color: p.iconSecondary),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  V3Button(
                    label: 'Send invite',
                    variant: V3ButtonVariant.primary,
                    palette: p,
                    onTap: _saving ? null : _sendInvitation,
                  ),
                ],
              ),
              if (_invitations.isNotEmpty) ...[
                const SizedBox(height: 12),
                for (final inv in _invitations.take(5))
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            '${inv.email} • ${inv.targetRoleLabel} (${inv.status})',
                            style: V3Tokens.caption(p),
                          ),
                        ),
                        if (inv.status == 'PENDING')
                          TextButton(
                            onPressed: () async {
                              await widget.api.revokeInvitation(inv.inviteId);
                              await _loadGovernanceData();
                            },
                            child: Text('Revoke',
                                style: V3Tokens.caption(p,
                                    color: p.chipColors('rose').fg)),
                          ),
                      ],
                    ),
                  ),
              ],
            ],
          ),
        ],
      ],
    );
  }

  Widget _buildDeviceAccountTab(V3Palette p) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Application edition', style: V3Tokens.caption(p)),
        const SizedBox(height: 8),
        V3VersionSwitcher(
          activeVersion: widget.activeVersion,
          onSelectVersion: (v) {
            Navigator.pop(context);
            widget.onSwitchVersion(v);
          },
          palette: p,
        ),
        const SizedBox(height: 16),
        Text('Appearance', style: V3Tokens.caption(p)),
        const SizedBox(height: 8),
        V3SegmentedControl<bool>(
          palette: p,
          selected: widget.isDark,
          options: const [
            V3SegmentedOption(
              id: false,
              label: 'Light mode',
              icon: Icons.wb_sunny_outlined,
            ),
            V3SegmentedOption(
              id: true,
              label: 'Dark mode',
              icon: Icons.nightlight_round,
            ),
          ],
          onSelect: (dark) => widget.onToggleDark(dark),
        ),
        const SizedBox(height: 16),
        Text('Device permissions', style: V3Tokens.caption(p)),
        const SizedBox(height: 8),
        AnimatedBuilder(
          animation: MobilePermissionManager.instance,
          builder: (_, __) {
            final pm = MobilePermissionManager.instance;
            return _groupedContainer(
              p,
              children: [
                for (int i = 0; i < MobileCapability.values.length; i++) ...[
                  if (i > 0)
                    Divider(height: 1, thickness: 0.5, color: p.separator),
                  InkWell(
                    onTap: () => pm.ensureCapability(
                        context, MobileCapability.values[i], p),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(minHeight: 44),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 14, vertical: 8),
                        child: Row(
                          children: [
                            Expanded(
                              child: Text(
                                MobileCapability.values[i].title,
                                style: V3Tokens.bodyMedium(p),
                              ),
                            ),
                            V3Chip(
                              label: pm.statusOf(MobileCapability.values[i]).label,
                              tone: pm.statusOf(MobileCapability.values[i]) ==
                                      PermissionGrantState.granted
                                  ? 'lime'
                                  : pm.statusOf(MobileCapability.values[i]) ==
                                          PermissionGrantState.limited
                                      ? 'cyan'
                                      : 'neutral',
                              palette: p,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ],
            );
          },
        ),
        const SizedBox(height: 20),
        Text('Account security', style: V3Tokens.caption(p)),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            V3Button(
              label: 'Sign out',
              icon: Icons.logout_rounded,
              palette: p,
              onTap: () async {
                await widget.api.logout();
                if (mounted) {
                  Navigator.pop(context);
                  widget.onSignedOut();
                }
              },
            ),
            if (widget.api.hasAuthenticatedJwt)
              V3Button(
                label: 'Sign out all devices',
                icon: Icons.devices_other_rounded,
                palette: p,
                onTap: () async {
                  await widget.api.logout(allDevices: true);
                  if (mounted) {
                    Navigator.pop(context);
                    widget.onSignedOut();
                  }
                },
              ),
          ],
        ),
      ],
    );
  }

  Widget _groupedContainer(
    V3Palette p, {
    required List<Widget> children,
    EdgeInsetsGeometry padding = EdgeInsets.zero,
  }) {
    return Container(
      padding: padding,
      decoration: BoxDecoration(
        color: p.bgSecondary,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: p.borderDefault),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: children,
      ),
    );
  }

  Widget _alertCard(V3Palette p, String tone, String msg) {
    final c = p.chipColors(tone);
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: c.bg,
        borderRadius: BorderRadius.circular(10),
      ),
      child: Text(msg, style: V3Tokens.caption(p, color: c.fg)),
    );
  }

  Widget _labeledInput(
    V3Palette p,
    String label,
    TextEditingController ctrl, {
    bool readOnly = false,
    TextInputType keyboardType = TextInputType.text,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: V3Tokens.caption(p)),
        const SizedBox(height: 4),
        TextField(
          controller: ctrl,
          readOnly: readOnly,
          keyboardType: keyboardType,
          style: V3Tokens.bodyMedium(p),
          decoration: InputDecoration(
            isDense: true,
            filled: true,
            fillColor: p.bgPrimary,
            contentPadding:
                const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
              borderSide: BorderSide(color: p.borderDefault),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
              borderSide: BorderSide(color: p.borderDefault),
            ),
          ),
        ),
      ],
    );
  }
}
