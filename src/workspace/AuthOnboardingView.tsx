import { useMemo, useState } from 'react';
import {
  RiArrowLeftLine,
  RiBuilding4Line,
  RiCheckLine,
  RiEyeLine,
  RiEyeOffLine,
  RiGoogleFill,
  RiKey2Line,
  RiLockPasswordLine,
  RiMailCheckLine,
  RiShieldCheckLine,
  RiTeamLine,
  RiUserAddLine,
} from '@remixicon/react';
import { Avatar } from '@/components/base/avatar/avatar';
import { Badge } from '@/components/base/badges/badge';
import { Button } from '@/components/base/buttons/button';
import { Input } from '@/components/base/input/input';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Select, SelectItem } from '@/components/base/select/select';
import { cx } from '@/utils/cx';
import { roleDisplayLabel } from './stateMachine';
import type { AuthSessionBundle, WorkspaceUser } from './types';
import { workspaceApi } from './workspaceApi';

type AuthScreenMode = 'signin' | 'signup' | 'forgot' | 'reset' | 'verify';
type OnboardingTrack = 'create_org' | 'join_invite';

interface AuthOnboardingViewProps {
  initialInviteToken?: string;
  initialVerifyToken?: string;
  initialResetToken?: string;
  onAuthenticated: (session: AuthSessionBundle) => void;
  onBackToOverview?: () => void;
  onNotify: (title: string, description: string, status?: 'success' | 'error' | 'information') => void;
}

const INDUSTRY_OPTIONS = [
  { id: 'MarTech & Agencies', label: 'MarTech & Agencies' },
  { id: 'Retail & E-Commerce', label: 'Retail & E-Commerce' },
  { id: 'Enterprise SaaS', label: 'Enterprise SaaS' },
  { id: 'Consumer Media', label: 'Consumer Media' },
  { id: 'Financial Services', label: 'Financial Services' },
];

const CURRENCY_OPTIONS = [
  { id: 'USD', label: 'USD — US Dollar' },
  { id: 'EUR', label: 'EUR — Euro' },
  { id: 'GBP', label: 'GBP — British Pound' },
  { id: 'INR', label: 'INR — Indian Rupee' },
];

export function AuthOnboardingView({
  initialInviteToken = '',
  initialVerifyToken = '',
  initialResetToken = '',
  onAuthenticated,
  onBackToOverview,
  onNotify,
}: AuthOnboardingViewProps) {
  const initialMode: AuthScreenMode = initialResetToken
    ? 'reset'
    : initialVerifyToken
      ? 'verify'
      : initialInviteToken
        ? 'signup'
        : 'signin';

  const [mode, setMode] = useState<AuthScreenMode>(initialMode);
  const [onboardingTrack, setOnboardingTrack] = useState<OnboardingTrack>(
    initialInviteToken ? 'join_invite' : 'create_org',
  );

  // Sign-In fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Sign-Up fields
  const [fullName, setFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [orgName, setOrgName] = useState('');
  const [industry, setIndustry] = useState('MarTech & Agencies');
  const [currency, setCurrency] = useState('USD');
  const [inviteToken, setInviteToken] = useState(initialInviteToken);

  // Recovery / Verification fields
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken);
  const [resetPassword, setResetPassword] = useState('');
  const [verifyToken, setVerifyToken] = useState(initialVerifyToken);

  const [submitting, setSubmitting] = useState(false);
  const [demoLoadingId, setDemoLoadingId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);
  const [showDemoPersonas, setShowDemoPersonas] = useState(() => workspaceApi.isDevBuild());

  const demoUsers: WorkspaceUser[] = useMemo(() => workspaceApi.getDefaultDemoUsers(), []);
  const googleClientId = workspaceApi.getPublicEnv('VITE_GOOGLE_CLIENT_ID');

  const clearAlerts = () => {
    setErrorBanner(null);
    setInfoBanner(null);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setSubmitting(true);
    try {
      const session = await workspaceApi.login({
        email: loginEmail.trim(),
        password: loginPassword,
      });
      onNotify('Signed in', `Welcome back, ${session.user.name}.`, 'success');
      onAuthenticated(session);
    } catch (err: unknown) {
      setErrorBanner((err as Error).message || 'Could not verify your email or password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    if (signupPassword.length < 8) {
      setErrorBanner('Choose a password with at least 8 characters.');
      return;
    }
    if (onboardingTrack === 'join_invite' && !inviteToken.trim()) {
      setErrorBanner('Enter the team invite token shared by your organization administrator.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await workspaceApi.signup({
        name: fullName.trim(),
        email: signupEmail.trim(),
        password: signupPassword,
        ...(onboardingTrack === 'create_org'
          ? {
              org_name: orgName.trim() || `${fullName.trim().split(' ')[0]}'s Workspace`,
              industry,
              currency,
            }
          : { invite_token: inviteToken.trim() }),
      });
      onNotify(
        onboardingTrack === 'create_org' ? 'Workspace created' : 'Joined workspace',
        `Signed in to ${session.organization?.name || 'your team workspace'}.`,
        'success',
      );
      onAuthenticated(session);
    } catch (err: unknown) {
      setErrorBanner((err as Error).message || 'Unable to complete account setup.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setSubmitting(true);
    try {
      const res = await workspaceApi.requestPasswordReset(forgotEmail.trim());
      if (res.dev_reset_token) {
        setResetToken(res.dev_reset_token);
        setInfoBanner(
          `Development reset token generated automatically (${res.dev_reset_token}). Choose your new password below.`,
        );
      } else {
        setInfoBanner('If an active account exists for that email, reset instructions have been queued.');
      }
      setMode('reset');
    } catch (err: unknown) {
      setErrorBanner((err as Error).message || 'Could not request a password reset.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    if (resetPassword.length < 8) {
      setErrorBanner('Choose a new password with at least 8 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await workspaceApi.resetPassword(resetToken.trim(), resetPassword);
      setLoginEmail(forgotEmail || loginEmail);
      setInfoBanner('Your password was updated. Sign in with your new credentials.');
      setMode('signin');
    } catch (err: unknown) {
      setErrorBanner((err as Error).message || 'Reset token could not be verified.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setSubmitting(true);
    try {
      await workspaceApi.verifyEmail(verifyToken.trim());
      setInfoBanner('Email address verified. Sign in to access your workspace.');
      setMode('signin');
    } catch (err: unknown) {
      setErrorBanner((err as Error).message || 'Verification token invalid or expired.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = () => {
    clearAlerts();
    const gsi = (
      window as unknown as {
        google?: {
          accounts?: {
            id?: {
              initialize: (cfg: {
                client_id: string;
                callback: (resp: { credential?: string }) => void;
              }) => void;
              prompt: () => void;
            };
          };
        };
      }
    ).google;

    if (!googleClientId || !gsi?.accounts?.id) {
      setInfoBanner(
        'Google Sign-In requires a configured OAuth client ID (VITE_GOOGLE_CLIENT_ID). Use email & password or invite onboarding below.',
      );
      return;
    }

    gsi.accounts.id.initialize({
      client_id: googleClientId,
      callback: async ({ credential }) => {
        if (!credential) return;
        setSubmitting(true);
        try {
          const session = await workspaceApi.loginWithGoogle({
            id_token: credential,
            ...(mode === 'signup' && onboardingTrack === 'create_org' && orgName.trim()
              ? { org_name: orgName.trim() }
              : {}),
            ...(inviteToken.trim() ? { invite_token: inviteToken.trim() } : {}),
          });
          onAuthenticated(session);
        } catch (err: unknown) {
          setErrorBanner((err as Error).message || 'Google Sign-In did not succeed.');
        } finally {
          setSubmitting(false);
        }
      },
    });
    gsi.accounts.id.prompt();
  };

  const handleDemoQuickLogin = async (userId: string) => {
    clearAlerts();
    setDemoLoadingId(userId);
    try {
      const session = await workspaceApi.demoLogin(userId);
      onNotify(
        `Signed in as ${session.user.name}`,
        `${roleDisplayLabel(session.user.role)} · ${session.organization?.name || 'Bit Loggers Studio'}`,
        'success',
      );
      onAuthenticated(session);
    } catch (err: unknown) {
      setErrorBanner((err as Error).message || 'Development quick sign-in unavailable.');
    } finally {
      setDemoLoadingId(null);
    }
  };

  return (
    <div className="flex min-h-dvh w-full flex-col items-center justify-center bg-background-full px-4 py-8 text-text-primary">
      <div className="flex w-full max-w-[464px] flex-col gap-6">
        {/* Top Context Header — No nav bar logo takeover */}
        <header className="flex flex-col items-center gap-2 text-center">
          {onBackToOverview && (
            <button
              type="button"
              onClick={onBackToOverview}
              className="mb-1 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-body-2-medium text-text-secondary transition-colors hover:bg-background-secondary-hover hover:text-text-primary"
            >
              <RiArrowLeftLine className="size-4" aria-hidden />
              <span>Product overview</span>
            </button>
          )}
          <div className="flex size-12 items-center justify-center rounded-2xl bg-linear-to-b from-accent-500 to-accent-600 text-white shadow-card">
            <RiShieldCheckLine className="size-6" aria-hidden />
          </div>
          <h1 className="text-title-1-semibold tracking-[-0.025em] text-text-primary">
            {mode === 'signin'
              ? 'Sign in to CampaignGrid'
              : mode === 'signup'
                ? 'Set up your team workspace'
                : mode === 'forgot'
                  ? 'Reset your password'
                  : mode === 'reset'
                    ? 'Choose a new password'
                    : 'Verify your email'}
          </h1>
          <p className="max-w-sm text-body-regular text-text-secondary">
            {mode === 'signin'
              ? 'Manage campaign approvals, review gates, and live schedules across your workspaces.'
              : mode === 'signup'
                ? 'Create a new organization workspace or accept an invitation from your team.'
                : 'Recover access cleanly without losing your pending reviews or schedule history.'}
          </p>
        </header>

        {/* Main Apple HIG Surface Container */}
        <section className="flex flex-col gap-5 rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-waitlist">
          {(mode === 'signin' || mode === 'signup') && (
            <SegmentedControl
              aria-label="Authentication mode"
              selectedKeys={[mode]}
              onSelectionChange={(keys) => {
                const next = Array.from(keys)[0] as AuthScreenMode | undefined;
                if (next) {
                  clearAlerts();
                  setMode(next);
                }
              }}
              className="w-full"
            >
              <SegmentedControlItem id="signin" className="min-h-9 flex-1 justify-center">
                Sign in
              </SegmentedControlItem>
              <SegmentedControlItem id="signup" className="min-h-9 flex-1 justify-center">
                Create workspace
              </SegmentedControlItem>
            </SegmentedControl>
          )}

          {errorBanner && (
            <div
              role="alert"
              className="rounded-xl border border-status-rose-text/30 bg-status-rose-background px-3.5 py-2.5 text-body-2-regular text-status-rose-text"
            >
              {errorBanner}
            </div>
          )}

          {infoBanner && (
            <div
              role="status"
              className="rounded-xl border border-status-lime-text/25 bg-background-secondary-default px-3.5 py-2.5 text-body-2-regular text-text-primary"
            >
              {infoBanner}
            </div>
          )}

          {/* SIGN IN FORM */}
          {mode === 'signin' && (
            <form onSubmit={handleSignIn} className="flex flex-col gap-4">
              <Input
                label="Work email"
                type="email"
                placeholder="name@company.com"
                value={loginEmail}
                onChange={setLoginEmail}
                isRequired
                inputClassName="min-h-11"
              />

              <div className="flex flex-col gap-1.5">
                <div className="relative">
                  <Input
                    label="Password"
                    type={showLoginPassword ? 'text' : 'password'}
                    placeholder="Enter your password"
                    value={loginPassword}
                    onChange={setLoginPassword}
                    isRequired
                    inputClassName="min-h-11 pe-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((v) => !v)}
                    aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                    className="absolute end-1.5 top-[30px] flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-lg text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary"
                  >
                    {showLoginPassword ? (
                      <RiEyeOffLine className="size-4" aria-hidden />
                    ) : (
                      <RiEyeLine className="size-4" aria-hidden />
                    )}
                  </button>
                </div>
                <div className="flex items-center justify-between pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      clearAlerts();
                      setVerifyToken('');
                      setMode('verify');
                    }}
                    className="cursor-pointer text-caption-1-medium text-text-secondary hover:text-text-primary"
                  >
                    Have a verification code?
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearAlerts();
                      setForgotEmail(loginEmail);
                      setMode('forgot');
                    }}
                    className="cursor-pointer text-caption-1-medium text-accent-600 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                variant="primary"
                size="medium"
                disabled={submitting || !loginEmail.trim() || !loginPassword}
                className="min-h-11 w-full justify-center"
              >
                {submitting ? 'Signing in…' : 'Sign in'}
              </Button>

              <div className="flex items-center gap-3 py-1">
                <span className="h-px flex-1 bg-separator-border" />
                <span className="text-caption-1-regular text-text-tertiary">or</span>
                <span className="h-px flex-1 bg-separator-border" />
              </div>

              <Button
                type="button"
                variant="secondary"
                size="medium"
                leadingIcon={RiGoogleFill}
                onClick={handleGoogleSignIn}
                disabled={submitting}
                className="min-h-11 w-full justify-center"
              >
                Continue with Google
              </Button>
            </form>
          )}

          {/* SIGN UP + ORGANIZATION / TEAM SETUP */}
          {mode === 'signup' && (
            <form onSubmit={handleSignUp} className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <span className="text-caption-1-semibold text-text-secondary">Workspace setup</span>
                <SegmentedControl
                  aria-label="Onboarding setup path"
                  selectedKeys={[onboardingTrack]}
                  onSelectionChange={(keys) => {
                    const next = Array.from(keys)[0] as OnboardingTrack | undefined;
                    if (next) {
                      clearAlerts();
                      setOnboardingTrack(next);
                    }
                  }}
                  className="w-full"
                >
                  <SegmentedControlItem id="create_org" className="min-h-9 flex-1 justify-center">
                    New organization
                  </SegmentedControlItem>
                  <SegmentedControlItem id="join_invite" className="min-h-9 flex-1 justify-center">
                    Join via invite
                  </SegmentedControlItem>
                </SegmentedControl>
              </div>

              <Input
                label="Full name"
                placeholder="Jordan Patel"
                value={fullName}
                onChange={setFullName}
                isRequired
                inputClassName="min-h-11"
              />

              <Input
                label="Work email"
                type="email"
                placeholder="jordan@company.com"
                value={signupEmail}
                onChange={setSignupEmail}
                isRequired
                inputClassName="min-h-11"
              />

              <div className="relative">
                <Input
                  label="Password"
                  type={showSignupPassword ? 'text' : 'password'}
                  placeholder="Minimum 8 characters"
                  hint="Use at least 8 characters across letters and numbers."
                  value={signupPassword}
                  onChange={setSignupPassword}
                  isRequired
                  inputClassName="min-h-11 pe-11"
                />
                <button
                  type="button"
                  onClick={() => setShowSignupPassword((v) => !v)}
                  aria-label={showSignupPassword ? 'Hide password' : 'Show password'}
                  className="absolute end-1.5 top-[30px] flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-lg text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary"
                >
                  {showSignupPassword ? (
                    <RiEyeOffLine className="size-4" aria-hidden />
                  ) : (
                    <RiEyeLine className="size-4" aria-hidden />
                  )}
                </button>
              </div>

              {onboardingTrack === 'create_org' ? (
                <div className="flex flex-col gap-3 rounded-2xl bg-background-secondary-default p-4">
                  <div className="flex items-center gap-2 text-body-2-medium text-text-primary">
                    <RiBuilding4Line className="size-4 text-accent-600" aria-hidden />
                    <span>Organization workspace</span>
                  </div>
                  <Input
                    label="Workspace name"
                    placeholder="Northwind Marketing Studio"
                    value={orgName}
                    onChange={setOrgName}
                    inputClassName="min-h-11"
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <span className="text-body-2-medium text-text-primary">Industry</span>
                      <Select
                        aria-label="Organization industry"
                        selectedKey={industry}
                        onSelectionChange={(k) => k && setIndustry(String(k))}
                        triggerClassName="min-h-11"
                      >
                        {INDUSTRY_OPTIONS.map((opt) => (
                          <SelectItem key={opt.id} id={opt.id}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-body-2-medium text-text-primary">Default currency</span>
                      <Select
                        aria-label="Default currency"
                        selectedKey={currency}
                        onSelectionChange={(k) => k && setCurrency(String(k))}
                        triggerClassName="min-h-11"
                      >
                        {CURRENCY_OPTIONS.map((opt) => (
                          <SelectItem key={opt.id} id={opt.id}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </Select>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2 rounded-2xl bg-background-secondary-default p-4">
                  <div className="flex items-center gap-2 text-body-2-medium text-text-primary">
                    <RiTeamLine className="size-4 text-accent-600" aria-hidden />
                    <span>Accept team invitation</span>
                  </div>
                  <Input
                    label="Invite token"
                    placeholder="Paste token from your invitation email"
                    value={inviteToken}
                    onChange={setInviteToken}
                    isRequired
                    inputClassName="min-h-11"
                  />
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="medium"
                leadingIcon={RiUserAddLine}
                disabled={submitting || !fullName.trim() || !signupEmail.trim() || !signupPassword}
                className="min-h-11 w-full justify-center"
              >
                {submitting
                  ? 'Creating account…'
                  : onboardingTrack === 'create_org'
                    ? 'Create organization'
                    : 'Join workspace'}
              </Button>
            </form>
          )}

          {/* FORGOT PASSWORD */}
          {mode === 'forgot' && (
            <form onSubmit={handleForgotRequest} className="flex flex-col gap-4">
              <Input
                label="Account email"
                type="email"
                placeholder="name@company.com"
                value={forgotEmail}
                onChange={setForgotEmail}
                isRequired
                inputClassName="min-h-11"
              />
              <Button
                type="submit"
                variant="primary"
                size="medium"
                leadingIcon={RiLockPasswordLine}
                disabled={submitting || !forgotEmail.trim()}
                className="min-h-11 w-full justify-center"
              >
                {submitting ? 'Sending instructions…' : 'Send reset instructions'}
              </Button>
              <button
                type="button"
                onClick={() => {
                  clearAlerts();
                  setMode('signin');
                }}
                className="min-h-11 cursor-pointer text-center text-body-2-medium text-text-secondary hover:text-text-primary"
              >
                Back to sign in
              </button>
            </form>
          )}

          {/* RESET PASSWORD */}
          {mode === 'reset' && (
            <form onSubmit={handleResetPassword} className="flex flex-col gap-4">
              <Input
                label="Reset token"
                placeholder="Paste your reset token"
                value={resetToken}
                onChange={setResetToken}
                isRequired
                inputClassName="min-h-11"
              />
              <Input
                label="New password"
                type="password"
                placeholder="Minimum 8 characters"
                value={resetPassword}
                onChange={setResetPassword}
                isRequired
                inputClassName="min-h-11"
              />
              <Button
                type="submit"
                variant="primary"
                size="medium"
                leadingIcon={RiCheckLine}
                disabled={submitting || !resetToken.trim() || !resetPassword}
                className="min-h-11 w-full justify-center"
              >
                {submitting ? 'Updating password…' : 'Update password'}
              </Button>
              <button
                type="button"
                onClick={() => {
                  clearAlerts();
                  setMode('signin');
                }}
                className="min-h-11 cursor-pointer text-center text-body-2-medium text-text-secondary hover:text-text-primary"
              >
                Return to sign in
              </button>
            </form>
          )}

          {/* VERIFY EMAIL */}
          {mode === 'verify' && (
            <form onSubmit={handleVerifyEmail} className="flex flex-col gap-4">
              <Input
                label="Verification token"
                placeholder="Paste email verification token"
                value={verifyToken}
                onChange={setVerifyToken}
                isRequired
                inputClassName="min-h-11"
              />
              <Button
                type="submit"
                variant="primary"
                size="medium"
                leadingIcon={RiMailCheckLine}
                disabled={submitting || !verifyToken.trim()}
                className="min-h-11 w-full justify-center"
              >
                {submitting ? 'Verifying…' : 'Confirm email'}
              </Button>
              <button
                type="button"
                onClick={() => {
                  clearAlerts();
                  setMode('signin');
                }}
                className="min-h-11 cursor-pointer text-center text-body-2-medium text-text-secondary hover:text-text-primary"
              >
                Back to sign in
              </button>
            </form>
          )}
        </section>

        {/* Development Sandbox Hierarchy Personas (DEV builds only) */}
        {workspaceApi.isDevBuild() && (
          <section className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => setShowDemoPersonas((v) => !v)}
              className="flex min-h-11 w-full cursor-pointer items-center justify-between rounded-2xl border border-border-button-default bg-background-secondary-default px-4 py-2.5 text-left text-body-2-medium text-text-secondary transition-colors hover:text-text-primary"
            >
              <span className="flex items-center gap-2">
                <RiKey2Line className="size-4 text-accent-600" aria-hidden />
                <span>Development sandbox accounts (7-role hierarchy)</span>
              </span>
              <Badge color="neutral">{demoUsers.length}</Badge>
            </button>

            {showDemoPersonas && (
              <div className="divide-y divide-separator-border overflow-hidden rounded-2xl border border-border-button-default bg-background-primary-default shadow-card">
                {demoUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    disabled={demoLoadingId !== null}
                    onClick={() => handleDemoQuickLogin(u.id)}
                    className={cx(
                      'flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors',
                      'hover:bg-background-secondary-default disabled:cursor-not-allowed disabled:opacity-60',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar size="sm" color="blue" initials={u.name.slice(0, 1).toUpperCase()} />
                      <div className="min-w-0">
                        <div className="truncate text-body-2-medium text-text-primary">{u.name}</div>
                        <div className="truncate text-caption-1-regular text-text-secondary">
                          {roleDisplayLabel(u.role)} · {u.email}
                        </div>
                      </div>
                    </div>
                    <Badge color="neutral" className="shrink-0">
                      {demoLoadingId === u.id ? 'Opening…' : 'Sign in'}
                    </Badge>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
