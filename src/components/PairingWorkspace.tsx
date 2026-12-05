import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Lock,
  Phone,
  RefreshCw,
  Send,
  Smartphone,
  Unlink,
} from 'lucide-react';
import type { MePayload } from '../../server/types';
import { api, type HealthPayload } from '../lib/api';
import { ObsidianInfraSvg, PairingLinkSvg, SmileyLogo, TypingSvg } from './SmileyBrand';

const BANNER_URL = '/src/assets/images/smiley_host_banner_1796425979405.jpg';

interface PairingWorkspaceProps {
  me: MePayload | null;
  health: HealthPayload | null;
  authLoading: boolean;
  onAuthenticated: (me: MePayload) => void;
  onRefreshMe: () => Promise<void>;
  onNavigateControls: () => void;
}

function formatDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function PairingWorkspace({
  me,
  health,
  authLoading,
  onAuthenticated,
  onRefreshMe,
  onNavigateControls,
}: PairingWorkspaceProps) {
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [verifyCode, setVerifyCode] = useState('');
  const [needsVerify, setNeedsVerify] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');

  const [pairingCode, setPairingCode] = useState('');
  const [pairCountdown, setPairCountdown] = useState(0);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [bannerError, setBannerError] = useState(false);

  useEffect(() => {
    if (pairCountdown <= 0) return;
    const timer = setInterval(() => {
      setPairCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [pairCountdown]);

  useEffect(() => {
    if (me?.connected) {
      setPairingCode('');
      setPairCountdown(0);
    }
  }, [me?.connected]);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthSubmitting(true);
    setAuthError('');
    try {
      if (authMode === 'register') {
        const res = await api.register({ number: phone, password, code: verifyCode });
        if (res.status === 'verify') {
          setNeedsVerify(true);
          setAuthError('We sent a 6-digit ownership code to your WhatsApp chat. Enter it below.');
        } else if (res.me) {
          onAuthenticated(res.me);
        }
      } else {
        const res = await api.login({ number: phone, password });
        onAuthenticated(res.me);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleGenerateCode() {
    setPairingBusy(true);
    setActionError('');
    setActionNotice('');
    try {
      const res = await api.link();
      if (res.status === 'already_linked') {
        await onRefreshMe();
        setActionNotice('Your WhatsApp number is already linked.');
      } else if (res.code) {
        setPairingCode(res.code);
        setPairCountdown(60);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to request pairing code.');
    } finally {
      setPairingBusy(false);
    }
  }

  async function handleCopyCode() {
    if (!pairingCode) return;
    await navigator.clipboard.writeText(pairingCode).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handlePingSelf() {
    setActionError('');
    setActionNotice('');
    try {
      await api.pingSelf();
      setActionNotice('Confirmation message sent to your own WhatsApp chat.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to send test message.');
    }
  }

  async function handleReconnect() {
    setActionError('');
    setActionNotice('');
    try {
      await api.reconnect();
      await onRefreshMe();
      setActionNotice('Session reconnect triggered.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Reconnect failed.');
    }
  }

  async function handleUnlink() {
    setActionError('');
    setActionNotice('');
    try {
      await api.unlink();
      setConfirmUnlink(false);
      setPairingCode('');
      setPairCountdown(0);
      await onRefreshMe();
      setActionNotice('Device unlinked and credentials cleared.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unlink failed.');
    }
  }

  if (authLoading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-xl studio-panel p-8 flex flex-col items-center justify-center min-h-[460px] space-y-3">
          <SmileyLogo size={50} />
          <p className="font-display text-sm font-bold text-zinc-950 dark:text-white">亗 SMILEY HOST 亗</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Loading console session...</p>
        </div>
        <div className="lg:col-span-5 min-h-[460px] rounded-xl studio-panel animate-pulse" />
      </div>
    );
  }

  if (!me) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl studio-panel overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          {/* Left: Auth & Onboarding Form */}
          <section className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-zinc-200 dark:border-white/10">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-600 dark:text-emerald-400 mb-3">
                <span>亗 SMILEY HOST 亗</span>
                <span aria-hidden="true">·</span>
                <span>HOST BEYOND LIMITS.</span>
              </div>

              <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-zinc-950 dark:text-white leading-[1.12] text-balance max-w-xl">
                {authMode === 'register'
                  ? 'Launch your WhatsApp host session in seconds'
                  : 'Sign in to your SMILEY HOST console'}
              </h1>

              <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-xl">
                {authMode === 'register'
                  ? 'Create an account with your WhatsApp number to pair an isolated Baileys multi-device session with Gemini AI and full command controls.'
                  : 'Access your linked WhatsApp socket, live session telemetry, automation rules, and Gemini AI configuration.'}
              </p>

              <div className="mt-5 max-w-xl">
                <TypingSvg
                  lines={[
                    '亗 SMILEY HOST 亗 · HOST BEYOND LIMITS.',
                    '8-Digit Pairing Code · Zero QR Scanning',
                    'Isolated Multi-Device Sessions · 24/7 Watchdog',
                    'Gemini AI Auto-Chat · 73 Built-in Commands',
                  ]}
                />
              </div>

              {/* Auth Mode Segmented Switcher */}
              <div className="mt-6 inline-grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#0A0B0E] border border-zinc-200 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setAuthError('');
                  }}
                  className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    authMode === 'register'
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                  }`}
                >
                  Create Account
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setNeedsVerify(false);
                    setAuthError('');
                  }}
                  className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    authMode === 'login'
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                  }`}
                >
                  Sign In
                </button>
              </div>

              <form onSubmit={handleAuthSubmit} className="mt-6 space-y-4 max-w-lg">
                <div>
                  <label htmlFor="wa-number" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                    WhatsApp Number (country code + digits, no +)
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="wa-number"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="username"
                      placeholder="e.g. 254712345678 or 14155550199"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                      required
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 text-zinc-950 dark:text-white font-mono text-sm tabular-nums placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="wa-password" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                    Console Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="wa-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                      placeholder="Minimum 6 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={6}
                      className="w-full pl-10 pr-10 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 text-zinc-950 dark:text-white text-sm placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900 dark:hover:text-white p-1"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {needsVerify && (
                  <div>
                    <label htmlFor="wa-verify" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                      6-Digit WhatsApp Verification Code
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-emerald-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="wa-verify"
                        type="text"
                        inputMode="numeric"
                        placeholder="123456"
                        value={verifyCode}
                        onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ''))}
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-emerald-500/50 text-zinc-950 dark:text-white font-mono text-sm tabular-nums placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>
                )}

                {authError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-200 leading-relaxed"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                    <span>{authError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="w-full px-6 py-3 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white disabled:opacity-50 text-white dark:text-zinc-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {authSubmitting
                    ? 'Authenticating...'
                    : authMode === 'register'
                    ? 'Create Session Account'
                    : 'Sign In to Console'}
                </button>
              </form>
            </div>

            <div className="mt-8 pt-5 border-t border-zinc-200 dark:border-white/10 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
              <span>Baileys Multi-Device</span>
              <span aria-hidden="true">·</span>
              <span>8-Digit Pairing Code</span>
              <span aria-hidden="true">·</span>
              <span>Isolated Per-Number Sessions</span>
            </div>
          </section>

          {/* Right: Architectural System Schematic & Live Telemetry */}
          <section className="lg:col-span-5 bg-zinc-50/70 dark:bg-[#0B0C10] flex flex-col justify-between">
            <div className="relative h-56 bg-zinc-100 dark:bg-[#0A0B0E] border-b border-zinc-200 dark:border-white/10 overflow-hidden arch-grid">
              {!bannerError ? (
                <img
                  src={BANNER_URL}
                  alt="SMILEY HOST architectural showcase"
                  referrerPolicy="no-referrer"
                  onError={() => setBannerError(true)}
                  className="w-full h-full object-cover opacity-20 dark:opacity-30"
                />
              ) : null}
              <div className="absolute inset-0 bg-gradient-to-t from-zinc-100/95 via-zinc-100/50 to-transparent dark:from-[#0B0C10] dark:via-[#0B0C10]/60 dark:to-transparent" />
              <div className="absolute inset-0 flex items-center justify-center p-4">
                <ObsidianInfraSvg className="max-w-[420px]" />
              </div>
              <div className="absolute bottom-3.5 left-6 right-6">
                <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  Multi-Session WhatsApp Runtime
                </p>
                <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                  24/7 Watchdog &amp; Encrypted Session Host
                </h2>
              </div>
            </div>

            <div className="p-6 sm:p-8 flex-1 flex flex-col justify-between space-y-6">
              <div className="grid grid-cols-3 gap-4 pb-6 border-b border-zinc-200 dark:border-white/10">
                <div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Linked</p>
                  <p className="mt-1 text-2xl font-bold text-zinc-950 dark:text-white font-mono tabular-nums">
                    {health?.linked ?? 0}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Online</p>
                  <p className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                    {health?.online ?? 0}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Uptime</p>
                  <p className="mt-1 text-2xl font-bold text-zinc-950 dark:text-white font-mono tabular-nums">
                    {health ? formatDuration(health.uptimeSeconds) : '0s'}
                  </p>
                </div>
              </div>

              <div className="space-y-3.5">
                <h3 className="font-display text-sm font-bold text-zinc-950 dark:text-white">
                  How device pairing works
                </h3>
                <ol className="space-y-3 text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 pt-0.5 tabular-nums">
                      01.
                    </span>
                    <span>Create an account using the exact WhatsApp number you want to automate.</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 pt-0.5 tabular-nums">
                      02.
                    </span>
                    <span>Request an 8-character pairing code directly from your pairing console.</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 pt-0.5 tabular-nums">
                      03.
                    </span>
                    <span>Open WhatsApp → Linked Devices → Link with phone number instead, and enter the code.</span>
                  </li>
                </ol>
              </div>
            </div>
          </section>
        </div>
      </div>
    );
  }

  const statusText = me.connected
    ? 'Online · Connected'
    : me.linked
    ? 'Linked · Reconnecting'
    : pairingCode
    ? 'Waiting for phone confirmation'
    : 'Not linked yet';

  const statusColor = me.connected
    ? 'text-emerald-600 dark:text-emerald-400'
    : me.linked || pairingCode
    ? 'text-amber-600 dark:text-amber-400'
    : 'text-zinc-500 dark:text-zinc-400';

  const typingLines = me.connected
    ? [
        `Session +${me.number} connected · Prefix ${me.settings.prefix}`,
        `${me.stats.commandsHandled} commands handled · ${me.stats.aiReplies} AI replies`,
        `Auto-Chat: ${me.settings.autoReply} · Scope: ${me.settings.workMode.toUpperCase()}`,
      ]
    : pairingCode
    ? [
        `Pairing code active for +${me.number}`,
        'Open WhatsApp → Linked Devices → Link with phone number',
      ]
    : [
        `Ready to link +${me.number} on 亗 SMILEY HOST 亗`,
        'Generate an 8-character pairing code below',
      ];

  const firstHalf = pairingCode.slice(0, 4);
  const secondHalf = pairingCode.slice(4, 8);
  const countdownPct = Math.max(0, Math.min(100, (pairCountdown / 60) * 100));

  return (
    <div className="space-y-6">
      {/* Top Session Overview Bar */}
      <div className="rounded-xl studio-panel px-6 py-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        <div className="md:col-span-5 flex items-center gap-3.5 min-w-0">
          <SmileyLogo size={42} className="shrink-0" />
          <div className="min-w-0">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Active Console Account</div>
            <h1 className="font-mono text-xl sm:text-2xl font-bold text-zinc-950 dark:text-white tabular-nums truncate">
              +{me.number}
            </h1>
          </div>
        </div>

        <div className="md:col-span-3">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Connection State</div>
          <div className={`mt-1 inline-flex items-center gap-2 text-sm font-semibold ${statusColor}`}>
            {me.connected ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <Smartphone className="w-4 h-4 shrink-0" />
            )}
            <span>{statusText}</span>
          </div>
        </div>

        <div className="md:col-span-4 grid grid-cols-3 gap-4 pt-4 md:pt-0 border-t md:border-t-0 md:border-l border-zinc-200 dark:border-white/10 md:pl-6">
          <div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Commands</div>
            <div className="mt-0.5 font-mono text-lg font-bold text-zinc-950 dark:text-white tabular-nums">
              {me.stats.commandsHandled}
            </div>
          </div>
          <div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Messages</div>
            <div className="mt-0.5 font-mono text-lg font-bold text-zinc-950 dark:text-white tabular-nums">
              {me.stats.messagesSeen}
            </div>
          </div>
          <div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">AI Replies</div>
            <div className="mt-0.5 font-mono text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {me.stats.aiReplies}
            </div>
          </div>
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Pairing Bridge & Controls */}
        <section className="lg:col-span-7 rounded-xl studio-panel p-6 sm:p-7 space-y-6">
          <div className="rounded-lg studio-subpanel p-4 sm:p-5 space-y-4 arch-grid">
            <PairingLinkSvg
              connected={me.connected}
              waiting={Boolean(pairingCode) || me.waiting}
            />
            <TypingSvg lines={typingLines} height={36} />
          </div>

          {!me.linked && !pairingCode && (
            <div className="space-y-5">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-lg studio-subpanel flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-white">
                    Pair WhatsApp via Phone Number
                  </h2>
                  <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    Generate an 8-character WhatsApp pairing code for{' '}
                    <span className="font-mono text-zinc-950 dark:text-white">+{me.number}</span>. No QR scanner needed.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGenerateCode}
                disabled={pairingBusy}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white disabled:opacity-50 text-white dark:text-zinc-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Link2 className="w-4 h-4" />
                {pairingBusy ? 'Requesting code from WhatsApp...' : 'Generate Pairing Code'}
              </button>
            </div>
          )}

          {!me.linked && pairingCode && (
            <div className="space-y-6">
              <div>
                <div className="flex items-center justify-between gap-4 mb-3">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    8-Character Pairing Code
                  </span>
                  <span className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    {pairCountdown > 0 ? `Expires in ${pairCountdown}s` : 'Code expired — generate a new one'}
                  </span>
                </div>

                <div className="p-5 rounded-lg studio-subpanel space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      <span className="px-3.5 py-2 rounded-md bg-white dark:bg-[#111318] border border-zinc-200 dark:border-white/10 text-2xl sm:text-3xl font-bold tracking-[0.2em] text-zinc-950 dark:text-white">
                        {firstHalf}
                      </span>
                      <span className="text-zinc-400 text-xl font-bold">—</span>
                      <span className="px-3.5 py-2 rounded-md bg-white dark:bg-[#111318] border border-emerald-500/40 text-2xl sm:text-3xl font-bold tracking-[0.2em] text-emerald-600 dark:text-emerald-400">
                        {secondHalf}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:bg-zinc-100 dark:hover:bg-white/10 text-zinc-900 dark:text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? 'Copied' : 'Copy Code'}
                    </button>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-700"
                      style={{ width: `${countdownPct}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 text-sm text-zinc-600 dark:text-zinc-400">
                <p className="font-semibold text-zinc-950 dark:text-white">Enter this code on your phone:</p>
                <p>1. Open WhatsApp on +{me.number} and go to Settings → Linked Devices.</p>
                <p>2. Tap Link a Device, then choose Link with phone number instead.</p>
                <p>3. Type the 8 characters above. This console updates automatically once linked.</p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleGenerateCode}
                  disabled={pairingBusy}
                  className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-white/15 hover:border-emerald-500 text-zinc-900 dark:text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {pairingBusy ? 'Requesting...' : 'Request New Code'}
                </button>
                <button
                  type="button"
                  onClick={() => setPairingCode('')}
                  className="px-4 py-2 rounded-lg text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {me.linked && (
            <div className="space-y-5">
              <div>
                <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                  Session Socket Controls
                </h2>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Verify outbound delivery or refresh your active Baileys multi-device connection.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handlePingSelf}
                  disabled={!me.connected}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white disabled:opacity-40 text-white dark:text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send Test Ping to Self
                </button>
                <button
                  type="button"
                  onClick={handleReconnect}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-zinc-300 dark:border-white/15 hover:bg-zinc-100 dark:hover:bg-white/10 text-zinc-900 dark:text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reconnect Socket
                </button>

                {!confirmUnlink ? (
                  <button
                    type="button"
                    onClick={() => setConfirmUnlink(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-rose-300 dark:border-rose-500/35 hover:border-rose-500 text-rose-600 dark:text-rose-300 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    Unlink Device
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleUnlink}
                      className="px-3.5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Confirm Unlink
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmUnlink(false)}
                      className="px-3 py-2 text-xs text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {actionError && (
            <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
              {actionError}
            </p>
          )}
          {actionNotice && (
            <p className="text-xs text-emerald-600 dark:text-emerald-400">
              {actionNotice}
            </p>
          )}
        </section>

        {/* Right: Active Bot Profile */}
        <aside className="lg:col-span-5 rounded-xl studio-panel p-6 sm:p-7">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-white/10">
            <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-white">
              Active Bot Profile
            </h2>
            <button
              type="button"
              onClick={onNavigateControls}
              className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Edit Controls
            </button>
          </div>

          <dl className="divide-y divide-zinc-200 dark:divide-white/10 text-sm">
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-zinc-500 dark:text-zinc-400">Bot Display Name</dt>
              <dd className="text-zinc-950 dark:text-white font-semibold truncate max-w-[200px]">
                {me.settings.botName || '𝐒𝚳𝚰𝐋𝚵 𝚳𝐃'}
              </dd>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-zinc-500 dark:text-zinc-400">Command Prefix</dt>
              <dd className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                {me.settings.prefix}
              </dd>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-zinc-500 dark:text-zinc-400">Access Policy</dt>
              <dd className="text-zinc-950 dark:text-white">
                {me.settings.public ? 'Public' : 'Self Only'} · {me.settings.workMode.toUpperCase()}
              </dd>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-zinc-500 dark:text-zinc-400">Gemini Auto-Chat</dt>
              <dd className="text-zinc-950 dark:text-white capitalize">{me.settings.autoReply}</dd>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-zinc-500 dark:text-zinc-400">Status Automation</dt>
              <dd className="text-zinc-950 dark:text-white">
                View {me.settings.autoStatusView ? 'On' : 'Off'} · Like {me.settings.autoStatusLike ? 'On' : 'Off'}
              </dd>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-zinc-500 dark:text-zinc-400">Anti-Delete / Anti-Call</dt>
              <dd className="text-zinc-950 dark:text-white">
                {me.settings.antidelete.enabled ? me.settings.antidelete.mode : 'Off'} · {me.settings.antiCall}
              </dd>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-zinc-500 dark:text-zinc-400">Sudo / Banned</dt>
              <dd className="font-mono tabular-nums text-zinc-950 dark:text-white">
                {me.settings.sudo.length} / {me.settings.banned.length}
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
}
