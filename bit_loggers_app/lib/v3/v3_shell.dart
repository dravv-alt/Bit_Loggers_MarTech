import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/mobile_permission_manager.dart';
import '../models/models.dart';
import '../services/api_service.dart';
import '../services/in_app_notification_service.dart';
import '../state/campaign_state_machine.dart';
import '../widgets/animated_notification_banner.dart';
import 'v3_analytics_view.dart';
import 'v3_calendar_view.dart';
import 'v3_components.dart';
import 'v3_detail_drawer.dart';
import 'v3_governance_view.dart';
import 'v3_notifications_view.dart';
import 'v3_org_settings_sheet.dart';
import 'v3_pipeline_view.dart';
import 'v3_proposal_studio_modal.dart';
import 'v3_sidebar.dart';
import 'v3_tokens.dart';

class _SectionMeta {
  final String title;
  final String subtitle;
  final IconData icon;

  const _SectionMeta(this.title, this.subtitle, this.icon);
}

class V3Shell extends StatefulWidget {
  final ApiService api;
  final ValueChanged<String> onSwitchVersion;
  final bool isDark;
  final ValueChanged<bool> onToggleDark;
  final String initialSection;
  final String initialPipelineView;
  final String initialGovernanceTab;
  final VoidCallback? onSignedOut;
  final Future<void> Function()? onSessionUpdated;

  const V3Shell({
    super.key,
    required this.api,
    required this.onSwitchVersion,
    required this.isDark,
    required this.onToggleDark,
    this.initialSection = 'pipeline',
    this.initialPipelineView = 'board',
    this.initialGovernanceTab = 'audit',
    this.onSignedOut,
    this.onSessionUpdated,
  });

  @override
  State<V3Shell> createState() => _V3ShellState();
}

class _V3ShellState extends State<V3Shell> {
  static const Map<String, _SectionMeta> _meta = {
    'pipeline': _SectionMeta(
      'Pipeline',
      'Track versioned briefs across authoring, compliance review, and live flights.',
      Icons.view_kanban_outlined,
    ),
    'calendar': _SectionMeta(
      'Calendar',
      'Coordinate conflict-free channel windows bound to approved campaign versions.',
      Icons.calendar_today_outlined,
    ),
    'analytics': _SectionMeta(
      'Analytics',
      'Monitor projected vs actual ROI, conversion, and CPA performance across channels.',
      Icons.bar_chart_rounded,
    ),
    'notifications': _SectionMeta(
      'Notifications',
      'Real-time review decisions, revision requests, and scheduled flight alerts.',
      Icons.notifications_none_rounded,
    ),
    'governance': _SectionMeta(
      'Governance & QA',
      'Inspect audit transitions, transactional outbox retries, diagnostics, and verification checks.',
      Icons.verified_user_outlined,
    ),
  };

  late String _activeSection;
  bool _mobileDrawerOpen = false;
  bool _loading = true;
  int _searchFocusTrigger = 0;

  List<User> _users = [];
  List<Campaign> _campaigns = [];
  List<AppNotification> _notifications = [];
  int _unreadCount = 0;

  String? _inspectCampaignId;
  String _inspectInitialTab = 'overview';
  bool _studioOpen = false;
  Campaign? _editingCampaign;
  bool _deepLinkHandled = false;

  @override
  void initState() {
    super.initState();
    _activeSection = _meta.containsKey(widget.initialSection) ? widget.initialSection : 'pipeline';
    MobilePermissionManager.instance.refreshAll();
    _loadWorkspace();
  }

  Future<void> _loadWorkspace() async {
    try {
      final results = await Future.wait([
        widget.api.getUsers(),
        widget.api.getCampaigns(),
        widget.api.getNotifications(),
      ]);
      if (!mounted) return;
      final notifsMap = results[2] as Map<String, dynamic>;
      setState(() {
        _users = results[0] as List<User>;
        _campaigns = results[1] as List<Campaign>;
        _notifications = (notifsMap['notifications'] as List<AppNotification>?) ?? [];
        _unreadCount = (notifsMap['unreadCount'] as int?) ?? 0;
        _loading = false;
      });
      _maybeHandleDeepLink();
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _maybeHandleDeepLink() {
    if (_deepLinkHandled) return;
    _deepLinkHandled = true;
    final screen = Uri.base.queryParameters['screen'];
    final id = Uri.base.queryParameters['id'];
    if (screen == 'detail' && id != null && id.isNotEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        setState(() {
          _inspectInitialTab = Uri.base.queryParameters['dtab'] ?? 'overview';
          _inspectCampaignId = id;
        });
      });
    } else if (screen == 'studio') {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        setState(() {
          _editingCampaign = null;
          _studioOpen = true;
        });
      });
    }
  }

  void _pushToast(String title, String description, [String status = 'information']) {
    InAppNotificationController.instance.show(
      title: title,
      message: description,
      type: status,
    );
  }

  Future<void> _selectUser(User u) async {
    if (widget.api.hasAuthenticatedJwt) {
      try {
        await widget.api.demoLogin(u.id);
      } catch (_) {
        await widget.api.activateOfflineDemoSession(u);
      }
    } else {
      widget.api.currentUser = u;
    }
    if (!mounted) return;
    setState(() {});
    await widget.onSessionUpdated?.call();
    await _loadWorkspace();
    _pushToast(
      'Operating as ${u.name}',
      'Active permissions switched to ${roleDisplayLabel(u.role)}.',
      'information',
    );
  }

  void _openOrgSettings(V3Palette p) {
    showDialog<void>(
      context: context,
      builder: (_) => V3OrgSettingsSheet(
        api: widget.api,
        palette: p,
        isDark: widget.isDark,
        onToggleDark: widget.onToggleDark,
        activeVersion: 'v3',
        onSwitchVersion: widget.onSwitchVersion,
        onWorkspaceUpdated: () async {
          if (mounted) setState(() {});
          await widget.onSessionUpdated?.call();
          await _loadWorkspace();
        },
        onSignedOut: () {
          widget.onSignedOut?.call();
        },
      ),
    );
  }

  Future<void> _markNotificationRead(String id) async {
    await widget.api.markNotificationRead(id);
    await _loadWorkspace();
  }

  Future<void> _markAllRead() async {
    await widget.api.markAllNotificationsRead();
    await _loadWorkspace();
    _pushToast('Notifications cleared', 'All workspace dispatches marked as read.', 'success');
  }

  Future<void> _submitCampaign(String campaignId) async {
    try {
      await widget.api.submitCampaign(campaignId);
      await _loadWorkspace();
      _pushToast(
        'Submitted for review',
        'Brief locked to current version for reviewer signoff.',
        'success',
      );
    } catch (e) {
      _pushToast('Submission failed', e.toString(), 'error');
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.isDark ? V3Palette.dark : V3Palette.light;
    final width = MediaQuery.of(context).size.width;
    final isDesktop = width >= 1024;
    final isCompact = width < 640;
    final meta = _meta[_activeSection] ?? _meta['pipeline']!;
    final user = widget.api.currentUser;

    return CallbackShortcuts(
      bindings: <ShortcutActivator, VoidCallback>{
        const SingleActivator(LogicalKeyboardKey.escape): () {
          if (_studioOpen) {
            setState(() {
              _studioOpen = false;
              _editingCampaign = null;
            });
          } else if (_inspectCampaignId != null) {
            setState(() => _inspectCampaignId = null);
          } else if (_mobileDrawerOpen) {
            setState(() => _mobileDrawerOpen = false);
          }
        },
        const SingleActivator(LogicalKeyboardKey.keyL, control: true): () {
          setState(() {
            if (!isDesktop) _mobileDrawerOpen = true;
            _searchFocusTrigger++;
          });
        },
        const SingleActivator(LogicalKeyboardKey.keyL, meta: true): () {
          setState(() {
            if (!isDesktop) _mobileDrawerOpen = true;
            _searchFocusTrigger++;
          });
        },
      },
      child: Focus(
        autofocus: true,
        child: Scaffold(
          backgroundColor: p.bgFull,
          body: SafeArea(
            child: Stack(
              children: [
                // Main Desktop Row or Mobile Body
                Padding(
                  padding: EdgeInsets.all(isDesktop ? 12 : 10),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (isDesktop) ...[
                        V3Sidebar(
                          palette: p,
                          selectedSection: _activeSection,
                          onSelectSection: (s) => setState(() => _activeSection = s),
                          users: _users,
                          currentUser: user,
                          onSelectUser: _selectUser,
                          pipelineCount: _campaigns.length,
                          unreadCount: _unreadCount,
                          isDark: widget.isDark,
                          onToggleDark: widget.onToggleDark,
                          activeVersion: 'v3',
                          onSwitchVersion: widget.onSwitchVersion,
                          searchFocusTrigger: _searchFocusTrigger,
                          organization: widget.api.currentOrganization,
                          onOpenOrgSettings: () => _openOrgSettings(p),
                          onSignOut: widget.onSignedOut == null
                              ? null
                              : () async {
                                  await widget.api.logout();
                                  widget.onSignedOut?.call();
                                },
                        ),
                        const SizedBox(width: 16),
                      ],

                      // 1300px Max Centered Canvas
                      Expanded(
                        child: Align(
                          alignment: Alignment.topCenter,
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 1300),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                _buildHeader(p, meta, user, isDesktop: isDesktop, isCompact: isCompact),
                                const SizedBox(height: 16),
                                Expanded(
                                  child: _loading
                                      ? Center(
                                          child: CircularProgressIndicator(
                                            strokeWidth: 2,
                                            color: p.accent500,
                                          ),
                                        )
                                      : SingleChildScrollView(
                                          padding: const EdgeInsets.only(bottom: 28),
                                          child: AnimatedSwitcher(
                                            duration: const Duration(milliseconds: 160),
                                            switchInCurve: Curves.easeOutCubic,
                                            switchOutCurve: Curves.easeInCubic,
                                            child: KeyedSubtree(
                                              key: ValueKey(_activeSection),
                                              child: _buildActiveSection(p, user),
                                            ),
                                          ),
                                        ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),

                // Mobile Drawer Sidebar Overlay
                if (!isDesktop && _mobileDrawerOpen)
                  Positioned.fill(
                    child: Stack(
                      children: [
                        GestureDetector(
                          onTap: () => setState(() => _mobileDrawerOpen = false),
                          child: Container(color: Colors.black.withOpacity(0.45)),
                        ),
                        Padding(
                          padding: const EdgeInsets.all(12),
                          child: V3Sidebar(
                            palette: p,
                            mobileDrawer: true,
                            onCloseDrawer: () => setState(() => _mobileDrawerOpen = false),
                            selectedSection: _activeSection,
                            onSelectSection: (s) => setState(() => _activeSection = s),
                            users: _users,
                            currentUser: user,
                            onSelectUser: _selectUser,
                            pipelineCount: _campaigns.length,
                            unreadCount: _unreadCount,
                            isDark: widget.isDark,
                            onToggleDark: widget.onToggleDark,
                            activeVersion: 'v3',
                            onSwitchVersion: widget.onSwitchVersion,
                            searchFocusTrigger: _searchFocusTrigger,
                            organization: widget.api.currentOrganization,
                            onOpenOrgSettings: () => _openOrgSettings(p),
                            onSignOut: widget.onSignedOut == null
                                ? null
                                : () async {
                                    await widget.api.logout();
                                    widget.onSignedOut?.call();
                                  },
                          ),
                        ),
                      ],
                    ),
                  ),

            // Detail Slide-Over Drawer
            if (_inspectCampaignId != null)
              Positioned.fill(
                child: Stack(
                  children: [
                    GestureDetector(
                      onTap: () => setState(() => _inspectCampaignId = null),
                      child: Container(color: Colors.black.withOpacity(0.42)),
                    ),
                    V3DetailDrawer(
                      key: ValueKey('drawer-$_inspectCampaignId-$_inspectInitialTab'),
                      api: widget.api,
                      palette: p,
                      campaignId: _inspectCampaignId!,
                      initialTab: _inspectInitialTab,
                      onClose: () => setState(() => _inspectCampaignId = null),
                      onEditCampaign: (c) => setState(() {
                        _editingCampaign = c;
                        _studioOpen = true;
                      }),
                      onMutated: _loadWorkspace,
                      onNotify: _pushToast,
                    ),
                  ],
                ),
              ),

            // Proposal Studio Modal
            if (_studioOpen)
              Positioned.fill(
                child: Stack(
                  children: [
                    GestureDetector(
                      onTap: () => setState(() {
                        _studioOpen = false;
                        _editingCampaign = null;
                      }),
                      child: Container(color: Colors.black.withOpacity(0.45)),
                    ),
                    V3ProposalStudioModal(
                      api: widget.api,
                      palette: p,
                      campaign: _editingCampaign,
                      onClose: () => setState(() {
                        _studioOpen = false;
                        _editingCampaign = null;
                      }),
                      onSaved: _loadWorkspace,
                      onNotify: _pushToast,
                    ),
                  ],
                ),
              ),

            // Animated In-App Notification Overlay with spring curves, swipe dismiss & haptics
            AnimatedNotificationBannerOverlay(
              palette: p,
              onInspectCampaign: (cid) => setState(() {
                _inspectInitialTab = 'overview';
                _inspectCampaignId = cid;
              }),
            ),
          ],
        ),
      ),
    ),
    ),
    );
  }

  Widget _buildHeader(
    V3Palette p,
    _SectionMeta meta,
    User user, {
    required bool isDesktop,
    required bool isCompact,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Breadcrumb Row
        Wrap(
          spacing: 6,
          runSpacing: 4,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Icon(Icons.dashboard_outlined, size: 14, color: p.iconSecondary),
            Text('CampaignGrid v3', style: V3Tokens.caption(p)),
            Icon(Icons.chevron_right_rounded, size: 14, color: p.textTertiary),
            Text(V3Tokens.cleanPersonName(user.name), style: V3Tokens.caption(p)),
            Icon(Icons.chevron_right_rounded, size: 14, color: p.textTertiary),
            Icon(meta.icon, size: 14, color: p.textPrimary),
            Text(meta.title, style: V3Tokens.caption(p, color: p.textPrimary, weight: FontWeight.w600)),
          ],
        ),
        const SizedBox(height: 8),

        // Title + Actions Row
        LayoutBuilder(
          builder: (context, constraints) {
            final leftTitle = Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (!isDesktop) ...[
                  InkWell(
                    onTap: () => setState(() => _mobileDrawerOpen = true),
                    borderRadius: BorderRadius.circular(10),
                    child: Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: p.bgSecondary,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: p.borderDefault),
                      ),
                      child: Icon(Icons.menu_rounded, size: 19, color: p.iconPrimary),
                    ),
                  ),
                  const SizedBox(width: 10),
                ],
                Flexible(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(meta.title, style: V3Tokens.title1(p)),
                          const SizedBox(width: 8),
                          V3Badge(label: 'v3', palette: p, primary: true),
                        ],
                      ),
                      const SizedBox(height: 2),
                      Text(
                        meta.subtitle,
                        style: V3Tokens.bodyRegular(p),
                      ),
                    ],
                  ),
                ),
              ],
            );

            final rightActions = Wrap(
              spacing: 8,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                V3VersionSwitcher(
                  activeVersion: 'v3',
                  onSelectVersion: widget.onSwitchVersion,
                  palette: p,
                  compact: isCompact,
                ),
                if (!isDesktop)
                  InkWell(
                    onTap: () => widget.onToggleDark(!widget.isDark),
                    borderRadius: BorderRadius.circular(10),
                    child: Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: p.bgPrimary,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: p.borderDefault),
                      ),
                      child: Icon(
                        widget.isDark ? Icons.wb_sunny_outlined : Icons.nightlight_round,
                        size: 17,
                        color: p.iconPrimary,
                      ),
                    ),
                  ),
                _buildBellButton(p),
                InkWell(
                  onTap: () => _openOrgSettings(p),
                  borderRadius: BorderRadius.circular(10),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(minHeight: 36),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                      decoration: BoxDecoration(
                        color: p.bgPrimary,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: p.borderDefault),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.apartment_outlined, size: 15, color: p.iconSecondary),
                          const SizedBox(width: 6),
                          Text(
                            roleDisplayLabel(user.role),
                            style: V3Tokens.caption(p, color: p.textPrimary),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                if (CampaignStateMachine.canCreateCampaign(user))
                  V3Button(
                    label: normalizeRole(user.role) == 'client_guest'
                        ? 'Request brief'
                        : 'New brief',
                    icon: Icons.add_rounded,
                    variant: V3ButtonVariant.primary,
                    small: isCompact,
                    palette: p,
                    onTap: () => setState(() {
                      _editingCampaign = null;
                      _studioOpen = true;
                    }),
                  ),
              ],
            );

            if (constraints.maxWidth >= 720) {
              return Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  Expanded(child: leftTitle),
                  const SizedBox(width: 12),
                  rightActions,
                ],
              );
            }
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                leftTitle,
                const SizedBox(height: 10),
                rightActions,
              ],
            );
          },
        ),
      ],
    );
  }

  Widget _buildBellButton(V3Palette p) {
    return PopupMenuButton<String>(
      tooltip: 'Workspace notifications',
      color: p.bgPrimary,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: p.borderDefault),
      ),
      onSelected: (val) {
        if (val == 'all') {
          setState(() => _activeSection = 'notifications');
        } else if (val == 'mark_all') {
          _markAllRead();
        } else {
          for (final n in _notifications) {
            if (n.notificationId == val) {
              if (!n.isRead) _markNotificationRead(n.notificationId);
              if (n.campaignId != null && n.campaignId!.isNotEmpty) {
                setState(() {
                  _inspectInitialTab = 'overview';
                  _inspectCampaignId = n.campaignId;
                });
              }
              break;
            }
          }
        }
      },
      itemBuilder: (_) => [
        ..._notifications.take(4).map((n) => PopupMenuItem<String>(
              value: n.notificationId,
              child: SizedBox(
                width: 260,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Row(
                      children: [
                        if (!n.isRead)
                          Container(
                            width: 6,
                            height: 6,
                            margin: const EdgeInsets.only(right: 6),
                            decoration: BoxDecoration(color: p.accent500, shape: BoxShape.circle),
                          ),
                        Expanded(
                          child: Text(
                            n.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: V3Tokens.bodyMedium(p),
                          ),
                        ),
                      ],
                    ),
                    Text(
                      n.message,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: V3Tokens.caption(p),
                    ),
                  ],
                ),
              ),
            )),
        const PopupMenuDivider(),
        PopupMenuItem<String>(
          value: 'all',
          child: Text('Open notification center', style: V3Tokens.bodyMedium(p, color: p.accentText)),
        ),
        if (_unreadCount > 0)
          PopupMenuItem<String>(
            value: 'mark_all',
            child: Text('Mark all read', style: V3Tokens.caption(p)),
          ),
      ],
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Container(
            width: 36,
            height: 36,
            decoration: BoxDecoration(
              color: p.bgPrimary,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: p.borderDefault),
            ),
            child: Icon(Icons.notifications_none_rounded, size: 18, color: p.iconPrimary),
          ),
          if (_unreadCount > 0)
            Positioned(
              top: -4,
              right: -4,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                decoration: BoxDecoration(
                  color: const Color(0xFFEF4444),
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  '$_unreadCount',
                  style: const TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                    color: Colors.white,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildActiveSection(V3Palette p, User user) {
    switch (_activeSection) {
      case 'calendar':
        return V3CalendarView(
          api: widget.api,
          palette: p,
          onInspectCampaign: (cid) => setState(() {
            _inspectInitialTab = 'overview';
            _inspectCampaignId = cid;
          }),
        );
      case 'analytics':
        return V3AnalyticsView(api: widget.api, palette: p);
      case 'notifications':
        return V3NotificationsView(
          notifications: _notifications,
          unreadCount: _unreadCount,
          palette: p,
          onMarkRead: _markNotificationRead,
          onMarkAllRead: _markAllRead,
          onInspectCampaign: (cid) => setState(() {
            _inspectInitialTab = 'overview';
            _inspectCampaignId = cid;
          }),
          onRefresh: _loadWorkspace,
        );
      case 'governance':
        return V3GovernanceView(
          api: widget.api,
          palette: p,
          initialTab: widget.initialGovernanceTab,
          onInspectCampaign: (cid) => setState(() {
            _inspectInitialTab = 'overview';
            _inspectCampaignId = cid;
          }),
          onNotify: _pushToast,
        );
      default:
        return V3PipelineView(
          campaigns: _campaigns,
          currentUser: user,
          palette: p,
          initialViewMode: widget.initialPipelineView,
          spendCeilingUsd: widget.api.currentOrganization?.spendCeilingUsd ?? 50000.0,
          onInspectCampaign: (cid, {initialTab = 'overview'}) => setState(() {
            _inspectInitialTab = initialTab;
            _inspectCampaignId = cid;
          }),
          onEditCampaign: (camp) => setState(() {
            _editingCampaign = camp;
            _studioOpen = true;
          }),
          onSubmitCampaign: _submitCampaign,
        );
    }
  }
}
