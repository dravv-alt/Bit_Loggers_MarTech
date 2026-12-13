import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:flutter/material.dart';
import '../models/models.dart';
import '../services/api_service.dart';
import '../state/campaign_state_machine.dart';
import 'v3_components.dart';
import 'v3_tokens.dart';

enum _AuthMode { signIn, signUp, recovery }

enum _SignupPath { createOrg, joinInvite }

class V3AuthOnboardingScreen extends StatefulWidget {
  final ApiService api;
  final V3Palette palette;
  final bool isDark;
  final ValueChanged<bool> onToggleDark;
  final ValueChanged<AuthSessionBundle> onAuthenticated;
  final String? initialInviteToken;
  final String? initialResetToken;
  final String? initialVerifyToken;
  final bool forceShowDevPreview;

  const V3AuthOnboardingScreen({
    super.key,
    required this.api,
    required this.palette,
    required this.isDark,
    required this.onToggleDark,
    required this.onAuthenticated,
    this.initialInviteToken,
    this.initialResetToken,
    this.initialVerifyToken,
    this.forceShowDevPreview = false,
  });

  @override
  State<V3AuthOnboardingScreen> createState() => _V3AuthOnboardingScreenState();
}

class _V3AuthOnboardingScreenState extends State<V3AuthOnboardingScreen> {
  late _AuthMode _mode;
  late _SignupPath _signupPath;

  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _nameCtrl = TextEditingController();
  final _orgNameCtrl = TextEditingController();
  final _industryCtrl = TextEditingController(text: 'Marketing & Growth');
  String _currency = 'USD';
  late final TextEditingController _inviteTokenCtrl;
  late final TextEditingController _resetTokenCtrl;
  final _newPasswordCtrl = TextEditingController();
  late final TextEditingController _verifyTokenCtrl;

  bool _submitting = false;
  bool _obscurePassword = true;
  bool _showDevRoster = false;
  String? _errorMessage;
  String? _statusMessage;

  @override
  void initState() {
    super.initState();
    _inviteTokenCtrl = TextEditingController(text: widget.initialInviteToken ?? '');
    _resetTokenCtrl = TextEditingController(text: widget.initialResetToken ?? '');
    _verifyTokenCtrl = TextEditingController(text: widget.initialVerifyToken ?? '');

    if ((widget.initialResetToken ?? '').isNotEmpty ||
        (widget.initialVerifyToken ?? '').isNotEmpty) {
      _mode = _AuthMode.recovery;
      _signupPath = _SignupPath.createOrg;
      if ((widget.initialVerifyToken ?? '').isNotEmpty) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _verifyEmailToken();
        });
      }
    } else if ((widget.initialInviteToken ?? '').isNotEmpty) {
      _mode = _AuthMode.signUp;
      _signupPath = _SignupPath.joinInvite;
    } else {
      _mode = _AuthMode.signIn;
      _signupPath = _SignupPath.createOrg;
    }
  }

  @override
  void didUpdateWidget(covariant V3AuthOnboardingScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialInviteToken != null &&
        widget.initialInviteToken!.isNotEmpty &&
        widget.initialInviteToken != oldWidget.initialInviteToken) {
      _inviteTokenCtrl.text = widget.initialInviteToken!;
      setState(() {
        _mode = _AuthMode.signUp;
        _signupPath = _SignupPath.joinInvite;
        _statusMessage = 'Workspace invitation loaded cleanly from deep link.';
      });
    }
    if (widget.initialResetToken != null &&
        widget.initialResetToken!.isNotEmpty &&
        widget.initialResetToken != oldWidget.initialResetToken) {
      _resetTokenCtrl.text = widget.initialResetToken!;
      setState(() {
        _mode = _AuthMode.recovery;
        _statusMessage = 'Password reset token ready. Enter your new password below.';
      });
    }
    if (widget.initialVerifyToken != null &&
        widget.initialVerifyToken!.isNotEmpty &&
        widget.initialVerifyToken != oldWidget.initialVerifyToken) {
      _verifyTokenCtrl.text = widget.initialVerifyToken!;
      setState(() => _mode = _AuthMode.recovery);
      _verifyEmailToken();
    }
  }

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    _nameCtrl.dispose();
    _orgNameCtrl.dispose();
    _industryCtrl.dispose();
    _inviteTokenCtrl.dispose();
    _resetTokenCtrl.dispose();
    _newPasswordCtrl.dispose();
    _verifyTokenCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitSignIn() async {
    final email = _emailCtrl.text.trim();
    final password = _passwordCtrl.text;
    if (email.isEmpty || !email.contains('@')) {
      setState(() => _errorMessage = 'Please enter a valid work email address.');
      return;
    }
    if (password.isEmpty) {
      setState(() => _errorMessage = 'Please enter your password.');
      return;
    }
    setState(() {
      _submitting = true;
      _errorMessage = null;
      _statusMessage = null;
    });
    try {
      final session = await widget.api.login(email: email, password: password);
      if (mounted) widget.onAuthenticated(session);
    } catch (e) {
      if (mounted) setState(() => _errorMessage = e.toString());
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _submitSignUp() async {
    final name = _nameCtrl.text.trim();
    final email = _emailCtrl.text.trim();
    final password = _passwordCtrl.text;
    final orgName = _orgNameCtrl.text.trim();
    final invite = _inviteTokenCtrl.text.trim();

    if (name.length < 2) {
      setState(() => _errorMessage = 'Enter your full name to continue.');
      return;
    }
    if (!email.contains('@')) {
      setState(() => _errorMessage = 'Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setState(() => _errorMessage = 'Use at least 8 characters for your password.');
      return;
    }
    if (_signupPath == _SignupPath.createOrg && orgName.length < 2) {
      setState(() => _errorMessage = 'Enter your workspace or agency name.');
      return;
    }
    if (_signupPath == _SignupPath.joinInvite && invite.isEmpty) {
      setState(() => _errorMessage = 'Paste the invitation token shared by your admin.');
      return;
    }

    setState(() {
      _submitting = true;
      _errorMessage = null;
      _statusMessage = null;
    });
    try {
      final session = await widget.api.signup(
        name: name,
        email: email,
        password: password,
        orgName: _signupPath == _SignupPath.createOrg ? orgName : null,
        inviteToken: _signupPath == _SignupPath.joinInvite ? invite : null,
        industry: _industryCtrl.text.trim().isEmpty
            ? 'General'
            : _industryCtrl.text.trim(),
        currency: _currency,
      );
      if (mounted) widget.onAuthenticated(session);
    } catch (e) {
      if (mounted) setState(() => _errorMessage = e.toString());
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _requestPasswordReset() async {
    final email = _emailCtrl.text.trim();
    if (!email.contains('@')) {
      setState(() => _errorMessage = 'Enter your account email to receive a reset link.');
      return;
    }
    setState(() {
      _submitting = true;
      _errorMessage = null;
      _statusMessage = null;
    });
    try {
      final res = await widget.api.forgotPassword(email);
      final devToken = res['dev_reset_token']?.toString();
      if (mounted) {
        if (devToken != null && devToken.isNotEmpty) {
          _resetTokenCtrl.text = devToken;
        }
        setState(() {
          _statusMessage = devToken != null && devToken.isNotEmpty
              ? 'Reset token issued for local verification. Choose a new password below.'
              : 'If an account matches $email, recovery instructions are queued cleanly.';
        });
      }
    } catch (e) {
      if (mounted) setState(() => _errorMessage = e.toString());
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _confirmPasswordReset() async {
    final tok = _resetTokenCtrl.text.trim();
    final nextPw = _newPasswordCtrl.text;
    if (tok.isEmpty) {
      setState(() => _errorMessage = 'Enter the password reset token.');
      return;
    }
    if (nextPw.length < 8) {
      setState(() => _errorMessage = 'New password must be at least 8 characters.');
      return;
    }
    setState(() {
      _submitting = true;
      _errorMessage = null;
      _statusMessage = null;
    });
    try {
      await widget.api.resetPassword(tok, nextPw);
      if (mounted) {
        setState(() {
          _mode = _AuthMode.signIn;
          _passwordCtrl.text = nextPw;
          _newPasswordCtrl.clear();
          _statusMessage = 'Password updated cleanly. You can sign in now.';
        });
      }
    } catch (e) {
      if (mounted) setState(() => _errorMessage = e.toString());
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _verifyEmailToken() async {
    final tok = _verifyTokenCtrl.text.trim();
    if (tok.isEmpty) {
      setState(() => _errorMessage = 'Enter your email verification token.');
      return;
    }
    setState(() {
      _submitting = true;
      _errorMessage = null;
      _statusMessage = null;
    });
    try {
      await widget.api.verifyEmail(tok);
      if (mounted) {
        setState(() {
          _statusMessage = 'Email address confirmed. Sign in with your workspace credentials.';
        });
      }
    } catch (e) {
      if (mounted) setState(() => _errorMessage = e.toString());
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _openGoogleSignInSheet() async {
    final tokenCtrl = TextEditingController();
    final orgCtrl = TextEditingController();
    final p = widget.palette;
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: p.bgPrimary,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: BorderSide(color: p.borderDefault),
        ),
        title: Text('Continue with Google', style: V3Tokens.title2(p)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Paste a verified Google ID token to sign in or provision your organization.',
              style: V3Tokens.bodyRegular(p),
            ),
            const SizedBox(height: 12),
            _field(
              p: p,
              controller: tokenCtrl,
              label: 'Google ID token',
              hint: 'eyJhbGciOiJSUzI1NiIs…',
            ),
            const SizedBox(height: 10),
            _field(
              p: p,
              controller: orgCtrl,
              label: 'Organization name (optional)',
              hint: 'Acme Growth Agency',
            ),
          ],
        ),
        actions: [
          V3Button(
            label: 'Cancel',
            palette: p,
            onTap: () => Navigator.pop(ctx),
          ),
          V3Button(
            label: 'Continue',
            variant: V3ButtonVariant.primary,
            palette: p,
            onTap: () async {
              final raw = tokenCtrl.text.trim();
              if (raw.isEmpty) return;
              Navigator.pop(ctx);
              setState(() {
                _submitting = true;
                _errorMessage = null;
              });
              try {
                final session = await widget.api.googleSignIn(
                  idToken: raw,
                  orgName: orgCtrl.text.trim(),
                );
                if (mounted) widget.onAuthenticated(session);
              } catch (e) {
                if (mounted) setState(() => _errorMessage = e.toString());
              } finally {
                if (mounted) setState(() => _submitting = false);
              }
            },
          ),
        ],
      ),
    );
    tokenCtrl.dispose();
    orgCtrl.dispose();
  }

  Future<void> _activatePersona(User persona) async {
    setState(() {
      _submitting = true;
      _errorMessage = null;
    });
    try {
      final session = await widget.api.demoLogin(persona.id);
      if (mounted) widget.onAuthenticated(session);
    } catch (_) {
      await widget.api.activateOfflineDemoSession(persona);
      final org = widget.api.currentOrganization ??
          const WorkspaceOrganization(
            orgId: 'org-demo-bitloggers',
            name: 'Bit Loggers Studio',
            slug: 'bit-loggers',
          );
      if (mounted) {
        widget.onAuthenticated(
          AuthSessionBundle(
            user: persona,
            organization: org,
            memberships: [
              OrgMembershipSummary(
                membershipId: 'mem-${persona.id}',
                orgId: org.orgId,
                orgName: org.name,
                orgSlug: org.slug,
                role: normalizeRole(persona.role),
              ),
            ],
            capabilities: CampaignStateMachine.evaluateOrgCapabilities(persona),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.palette;
    final showDevSection = kDebugMode || widget.forceShowDevPreview;
    final personas = <User>[
      User(
        id: 'usr-owner-1',
        name: 'Devon Brooks',
        email: 'devon.owner@bitloggers.com',
        role: 'org_owner',
        orgId: 'org-demo-bitloggers',
      ),
      User(
        id: 'usr-admin-1',
        name: 'Sarah Jenkins',
        email: 'sarah.admin@bitloggers.com',
        role: 'org_admin',
        orgId: 'org-demo-bitloggers',
      ),
      User(
        id: 'usr-manager-1',
        name: 'Nadia Patel',
        email: 'nadia.manager@bitloggers.com',
        role: 'workspace_manager',
        orgId: 'org-demo-bitloggers',
      ),
      User(
        id: 'usr-marketer-1',
        name: 'Alice Cooper',
        email: 'alice.marketer@bitloggers.com',
        role: 'contributor',
        orgId: 'org-demo-bitloggers',
      ),
      User(
        id: 'usr-reviewer-1',
        name: 'Marcus Vance',
        email: 'marcus.reviewer@bitloggers.com',
        role: 'reviewer',
        orgId: 'org-demo-bitloggers',
      ),
      User(
        id: 'usr-client-1',
        name: 'Claire Bennett',
        email: 'claire.client@acme-brand.com',
        role: 'client_guest',
        orgId: 'org-demo-bitloggers',
        assignedClientIds: const ['client-acme'],
      ),
      User(
        id: 'usr-stakeholder-1',
        name: 'Owen Cho',
        email: 'owen.stakeholder@bitloggers.com',
        role: 'stakeholder',
        orgId: 'org-demo-bitloggers',
        assignedClientIds: const ['client-acme'],
      ),
    ];

    return Scaffold(
      backgroundColor: p.bgFull,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Row(
                          children: [
                            Container(
                              width: 40,
                              height: 40,
                              decoration: BoxDecoration(
                                gradient: LinearGradient(
                                  begin: Alignment.topCenter,
                                  end: Alignment.bottomCenter,
                                  colors: [p.accent500, p.accent600],
                                ),
                                borderRadius: BorderRadius.circular(11),
                              ),
                              child: const Icon(
                                Icons.layers_rounded,
                                color: Colors.white,
                                size: 20,
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'CampaignGrid',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: V3Tokens.title2(p),
                                  ),
                                  Text(
                                    'Secure marketing operations',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: V3Tokens.caption(p),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      Semantics(
                        button: true,
                        label: 'Toggle color appearance',
                        child: InkWell(
                          onTap: () => widget.onToggleDark(!widget.isDark),
                          borderRadius: BorderRadius.circular(10),
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(
                              minWidth: 44,
                              minHeight: 44,
                            ),
                            child: Container(
                              decoration: BoxDecoration(
                                color: p.bgPrimary,
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(color: p.borderDefault),
                              ),
                              child: Icon(
                                widget.isDark
                                    ? Icons.wb_sunny_outlined
                                    : Icons.nightlight_round,
                                size: 18,
                                color: p.iconPrimary,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 24),

                  // Main Apple HIG Elevated Surface Card
                  Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      color: p.bgPrimary,
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(color: p.borderDefault),
                      boxShadow: p.isDark
                          ? const []
                          : const [
                              BoxShadow(
                                color: Color(0x06000000),
                                blurRadius: 16,
                                offset: Offset(0, 6),
                              ),
                              BoxShadow(
                                color: Color(0x0A000000),
                                blurRadius: 4,
                                offset: Offset(0, 1),
                              ),
                            ],
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        V3SegmentedControl<_AuthMode>(
                          palette: p,
                          selected: _mode,
                          options: const [
                            V3SegmentedOption(
                              id: _AuthMode.signIn,
                              label: 'Sign in',
                            ),
                            V3SegmentedOption(
                              id: _AuthMode.signUp,
                              label: 'Create account',
                            ),
                            V3SegmentedOption(
                              id: _AuthMode.recovery,
                              label: 'Recovery',
                            ),
                          ],
                          onSelect: (m) => setState(() {
                            _mode = m;
                            _errorMessage = null;
                            _statusMessage = null;
                          }),
                        ),
                        const SizedBox(height: 16),

                        if (_errorMessage != null) ...[
                          _banner(
                            p: p,
                            tone: 'rose',
                            icon: Icons.error_outline_rounded,
                            message: _errorMessage!,
                          ),
                          const SizedBox(height: 12),
                        ],
                        if (_statusMessage != null) ...[
                          _banner(
                            p: p,
                            tone: 'lime',
                            icon: Icons.check_circle_outline_rounded,
                            message: _statusMessage!,
                          ),
                          const SizedBox(height: 12),
                        ],

                        if (_mode == _AuthMode.signIn) ...[
                          _field(
                            p: p,
                            controller: _emailCtrl,
                            label: 'Work email',
                            hint: 'you@company.com',
                            keyboardType: TextInputType.emailAddress,
                          ),
                          const SizedBox(height: 12),
                          _field(
                            p: p,
                            controller: _passwordCtrl,
                            label: 'Password',
                            hint: 'Enter your password',
                            obscureText: _obscurePassword,
                            suffix: IconButton(
                              constraints: const BoxConstraints(
                                minWidth: 44,
                                minHeight: 44,
                              ),
                              onPressed: () => setState(
                                  () => _obscurePassword = !_obscurePassword),
                              icon: Icon(
                                _obscurePassword
                                    ? Icons.visibility_outlined
                                    : Icons.visibility_off_outlined,
                                size: 18,
                                color: p.iconSecondary,
                              ),
                            ),
                          ),
                          const SizedBox(height: 8),
                          Align(
                            alignment: AlignmentDirectional.centerEnd,
                            child: TextButton(
                              onPressed: () => setState(() {
                                _mode = _AuthMode.recovery;
                                _errorMessage = null;
                              }),
                              child: Text(
                                'Forgot password?',
                                style: V3Tokens.caption(p, color: p.accentText),
                              ),
                            ),
                          ),
                          const SizedBox(height: 8),
                          SizedBox(
                            height: 46,
                            child: V3Button(
                              label: _submitting ? 'Signing in…' : 'Sign in',
                              icon: Icons.lock_open_rounded,
                              variant: V3ButtonVariant.primary,
                              palette: p,
                              onTap: _submitting ? null : _submitSignIn,
                            ),
                          ),
                          const SizedBox(height: 12),
                          SizedBox(
                            height: 44,
                            child: V3Button(
                              label: 'Continue with Google SSO',
                              icon: Icons.verified_user_outlined,
                              variant: V3ButtonVariant.secondary,
                              palette: p,
                              onTap: _submitting ? null : _openGoogleSignInSheet,
                            ),
                          ),
                        ] else if (_mode == _AuthMode.signUp) ...[
                          V3SegmentedControl<_SignupPath>(
                            palette: p,
                            selected: _signupPath,
                            options: const [
                              V3SegmentedOption(
                                id: _SignupPath.createOrg,
                                label: 'New organization',
                              ),
                              V3SegmentedOption(
                                id: _SignupPath.joinInvite,
                                label: 'Join via invite',
                              ),
                            ],
                            onSelect: (path) => setState(() {
                              _signupPath = path;
                              _errorMessage = null;
                            }),
                          ),
                          const SizedBox(height: 14),
                          _field(
                            p: p,
                            controller: _nameCtrl,
                            label: 'Full name',
                            hint: 'Alex Rivera',
                          ),
                          const SizedBox(height: 10),
                          _field(
                            p: p,
                            controller: _emailCtrl,
                            label: 'Work email',
                            hint: 'alex@agency.com',
                            keyboardType: TextInputType.emailAddress,
                          ),
                          const SizedBox(height: 10),
                          _field(
                            p: p,
                            controller: _passwordCtrl,
                            label: 'Password',
                            hint: 'At least 8 characters',
                            obscureText: _obscurePassword,
                          ),
                          const SizedBox(height: 10),
                          if (_signupPath == _SignupPath.createOrg) ...[
                            _field(
                              p: p,
                              controller: _orgNameCtrl,
                              label: 'Organization name',
                              hint: 'Northstar Digital Agency',
                            ),
                            const SizedBox(height: 10),
                            Row(
                              children: [
                                Expanded(
                                  child: _field(
                                    p: p,
                                    controller: _industryCtrl,
                                    label: 'Industry',
                                    hint: 'SaaS, Retail…',
                                  ),
                                ),
                                const SizedBox(width: 10),
                                SizedBox(
                                  width: 104,
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text('Currency', style: V3Tokens.caption(p)),
                                      const SizedBox(height: 4),
                                      PopupMenuButton<String>(
                                        color: p.bgPrimary,
                                        onSelected: (c) =>
                                            setState(() => _currency = c),
                                        itemBuilder: (_) => ['USD', 'EUR', 'GBP', 'INR']
                                            .map((c) => PopupMenuItem(
                                                  value: c,
                                                  child: Text(
                                                    c,
                                                    style: V3Tokens.bodyMedium(p),
                                                  ),
                                                ))
                                            .toList(),
                                        child: Container(
                                          height: 44,
                                          padding: const EdgeInsets.symmetric(
                                              horizontal: 12),
                                          decoration: BoxDecoration(
                                            color: p.bgSecondary,
                                            borderRadius: BorderRadius.circular(10),
                                            border: Border.all(color: p.borderDefault),
                                          ),
                                          child: Row(
                                            mainAxisAlignment:
                                                MainAxisAlignment.spaceBetween,
                                            children: [
                                              Text(
                                                _currency,
                                                style: V3Tokens.bodyMedium(p),
                                              ),
                                              Icon(
                                                Icons.keyboard_arrow_down_rounded,
                                                size: 16,
                                                color: p.iconSecondary,
                                              ),
                                            ],
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ] else ...[
                            _field(
                              p: p,
                              controller: _inviteTokenCtrl,
                              label: 'Invitation token',
                              hint: 'Paste token from your email invite',
                            ),
                          ],
                          const SizedBox(height: 16),
                          SizedBox(
                            height: 46,
                            child: V3Button(
                              label: _submitting
                                  ? 'Creating workspace…'
                                  : (_signupPath == _SignupPath.createOrg
                                      ? 'Create organization & account'
                                      : 'Accept invite & join workspace'),
                              icon: Icons.arrow_forward_rounded,
                              variant: V3ButtonVariant.primary,
                              palette: p,
                              onTap: _submitting ? null : _submitSignUp,
                            ),
                          ),
                        ] else ...[
                          Text('Password recovery', style: V3Tokens.headline(p)),
                          const SizedBox(height: 6),
                          _field(
                            p: p,
                            controller: _emailCtrl,
                            label: 'Account email',
                            hint: 'you@company.com',
                            keyboardType: TextInputType.emailAddress,
                          ),
                          const SizedBox(height: 10),
                          SizedBox(
                            height: 44,
                            child: V3Button(
                              label: 'Send password reset link',
                              variant: V3ButtonVariant.secondary,
                              palette: p,
                              onTap: _submitting ? null : _requestPasswordReset,
                            ),
                          ),
                          const SizedBox(height: 14),
                          _field(
                            p: p,
                            controller: _resetTokenCtrl,
                            label: 'Reset token',
                            hint: 'Paste token from email link',
                          ),
                          const SizedBox(height: 10),
                          _field(
                            p: p,
                            controller: _newPasswordCtrl,
                            label: 'New password',
                            hint: 'At least 8 characters',
                            obscureText: true,
                          ),
                          const SizedBox(height: 12),
                          SizedBox(
                            height: 46,
                            child: V3Button(
                              label: _submitting ? 'Updating…' : 'Update password',
                              variant: V3ButtonVariant.primary,
                              palette: p,
                              onTap: _submitting ? null : _confirmPasswordReset,
                            ),
                          ),
                          const SizedBox(height: 16),
                          Divider(height: 1, thickness: 0.5, color: p.separator),
                          const SizedBox(height: 12),
                          Text('Confirm email token', style: V3Tokens.headline(p)),
                          const SizedBox(height: 8),
                          _field(
                            p: p,
                            controller: _verifyTokenCtrl,
                            label: 'Verification token',
                            hint: 'Paste verification code',
                          ),
                          const SizedBox(height: 10),
                          SizedBox(
                            height: 44,
                            child: V3Button(
                              label: 'Verify email',
                              variant: V3ButtonVariant.secondary,
                              palette: p,
                              onTap: _submitting ? null : _verifyEmailToken,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),

                  if (showDevSection) ...[
                    const SizedBox(height: 16),
                    Container(
                      decoration: BoxDecoration(
                        color: p.bgPrimary,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: p.borderDefault),
                      ),
                      child: Column(
                        children: [
                          InkWell(
                            borderRadius: BorderRadius.circular(16),
                            onTap: () =>
                                setState(() => _showDevRoster = !_showDevRoster),
                            child: ConstrainedBox(
                              constraints: const BoxConstraints(minHeight: 48),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 16, vertical: 12),
                                child: Row(
                                  mainAxisAlignment:
                                      MainAxisAlignment.spaceBetween,
                                  children: [
                                    Expanded(
                                      child: Text(
                                        'Developer workspace preview (7 roles)',
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: V3Tokens.bodyMedium(p),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Icon(
                                      _showDevRoster
                                          ? Icons.expand_less_rounded
                                          : Icons.expand_more_rounded,
                                      color: p.iconSecondary,
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                          if (_showDevRoster) ...[
                            Divider(height: 1, thickness: 0.5, color: p.separator),
                            for (int i = 0; i < personas.length; i++) ...[
                              if (i > 0)
                                Divider(
                                    height: 1,
                                    thickness: 0.5,
                                    color: p.separator),
                              InkWell(
                                onTap: _submitting
                                    ? null
                                    : () => _activatePersona(personas[i]),
                                child: ConstrainedBox(
                                  constraints:
                                      const BoxConstraints(minHeight: 48),
                                  child: Padding(
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 16, vertical: 10),
                                    child: Row(
                                      children: [
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                personas[i].name,
                                                style: V3Tokens.bodyMedium(p),
                                              ),
                                              Text(
                                                roleDisplayLabel(
                                                    personas[i].role),
                                                style: V3Tokens.caption(p),
                                              ),
                                            ],
                                          ),
                                        ),
                                        Icon(
                                          Icons.chevron_right_rounded,
                                          size: 18,
                                          color: p.textTertiary,
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _banner({
    required V3Palette p,
    required String tone,
    required IconData icon,
    required String message,
  }) {
    final c = p.chipColors(tone);
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: c.bg,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 17, color: c.fg),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: V3Tokens.caption(p, color: c.fg, weight: FontWeight.w500),
            ),
          ),
        ],
      ),
    );
  }

  Widget _field({
    required V3Palette p,
    required TextEditingController controller,
    required String label,
    required String hint,
    bool obscureText = false,
    TextInputType keyboardType = TextInputType.text,
    Widget? suffix,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: V3Tokens.caption(p)),
        const SizedBox(height: 4),
        TextField(
          controller: controller,
          obscureText: obscureText,
          keyboardType: keyboardType,
          style: V3Tokens.bodyMedium(p),
          decoration: InputDecoration(
            hintText: hint,
            hintStyle: V3Tokens.bodyRegular(p, color: p.textTertiary),
            filled: true,
            fillColor: p.bgSecondary,
            suffixIcon: suffix,
            contentPadding:
                const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
              borderSide: BorderSide(color: p.borderDefault),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
              borderSide: BorderSide(color: p.borderDefault),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
              borderSide: BorderSide(color: p.accent500, width: 1.5),
            ),
          ),
        ),
      ],
    );
  }
}
