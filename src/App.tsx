import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpCircle,
  Menu,
  Moon,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import type { CommandCategory, MePayload, SessionSettings } from '../server/types';
import { AdminDashboard } from './components/AdminDashboard';
import { BotControls } from './components/BotControls';
import { CommandCatalog } from './components/CommandCatalog';
import { LiveLogs } from './components/LiveLogs';
import { PairingWorkspace } from './components/PairingWorkspace';
import { SmileyLogo } from './components/SmileyBrand';
import { api, type HealthPayload } from './lib/api';

type TabId = 'pair' | 'controls' | 'commands' | 'logs' | 'admin';

export default function App() {
  const [tab, setTab] = useState<TabId>('pair');
  const [me, setMe] = useState<MePayload | null>(null);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [categories, setCategories] = useState<CommandCategory[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const [updatingBot, setUpdatingBot] = useState(false);
  const [updateMessage, setUpdateMessage] = useState('');
  const [updateError, setUpdateError] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window === 'undefined') return 'dark';
    return window.localStorage.getItem('smiley-host-theme') === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('smiley-host-theme', theme);
  }, [theme]);

  const refreshMe = useCallback(async () => {
    try {
      const payload = await api.me();
      setMe(payload);
    } catch {
      setMe(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const h = await api.health();
      setHealth(h);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void refreshMe();
    void refreshHealth();
    api
      .commands()
      .then((res) => setCategories(res.categories))
      .catch(() => {});
  }, [refreshMe, refreshHealth]);

  useEffect(() => {
    if (!me) return;
    const intervalMs = !me.connected || me.waiting ? 4000 : 12000;
    const timer = setInterval(() => {
      void refreshMe();
      void refreshHealth();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [me, refreshMe, refreshHealth]);

  async function handleSignOut() {
    await api.logout().catch(() => {});
    setMe(null);
    setTab('pair');
    setMobileNavOpen(false);
  }

  function handleSettingsUpdated(next: SessionSettings) {
    setMe((prev) => (prev ? { ...prev, settings: next } : prev));
  }

  async function handleApplyUpdate() {
    setUpdatingBot(true);
    setUpdateError('');
    setUpdateMessage('');
    try {
      const res = await api.applyUpdate();
      setMe(res.me);
      setCategories(res.categories);
      setUpdateMessage(`Bot updated to v${res.release.version}.`);
      if (res.websiteUpdated) {
        setTimeout(() => {
          window.location.reload();
        }, 350);
      } else {
        setTimeout(() => setUpdateMessage(''), 4000);
      }
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setUpdatingBot(false);
    }
  }

  const navItems: Array<{ id: TabId; label: string; icon: typeof Smartphone }> = [
    { id: 'pair', label: 'Pair & Status', icon: Smartphone },
    { id: 'controls', label: 'Bot Controls', icon: SlidersHorizontal },
    { id: 'commands', label: 'Commands', icon: Terminal },
    { id: 'logs', label: 'Live Logs', icon: Activity },
    ...(me?.isAdmin ? [{ id: 'admin' as TabId, label: 'Admin', icon: Shield }] : []),
  ];

  const activeNav = navItems.find((item) => item.id === tab) ?? navItems[0];

  function selectTab(next: TabId) {
    setTab(next);
    setMobileNavOpen(false);
  }

  return (
    <div className="relative min-h-screen bg-[#F8F9FA] dark:bg-[#0A0B0E] text-zinc-900 dark:text-zinc-100 flex">
      {/* Subtle Full-Viewport Background Video */}
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <video
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          className="w-full h-full object-cover opacity-45 dark:opacity-45 scale-[1.02]"
        >
          <source src="/src/assets/images/smiley_bg_loop.mp4" type="video/mp4" />
          <source src="https://files.catbox.moe/3cx6nm.mp4" type="video/mp4" />
        </video>
        <div className="absolute inset-0 bg-[#F8F9FA]/45 dark:bg-[#0A0B0E]/45" />
      </div>

      {/* Desktop Architectural Sidebar */}
      <aside className="relative z-10 hidden md:flex md:w-64 lg:w-[264px] shrink-0 flex-col border-r border-zinc-200/80 dark:border-white/10 bg-white/80 dark:bg-[#0F1116]/80 backdrop-blur-md sticky top-0 h-screen">
        {/* Sidebar Brand Header */}
        <div className="px-5 py-5 border-b border-zinc-200/80 dark:border-white/10">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              selectTab('pair');
            }}
            className="flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-lg"
          >
            <SmileyLogo size={36} className="shrink-0" />
            <div className="min-w-0">
              <div className="font-display text-sm font-extrabold tracking-tight text-zinc-950 dark:text-white truncate">
                亗 SMILEY HOST 亗
              </div>
              <div className="text-[11px] font-medium tracking-wider text-emerald-600 dark:text-emerald-400">
                HOST BEYOND LIMITS.
              </div>
            </div>
          </a>
        </div>

        {/* Vertical Navigation */}
        <nav aria-label="Workspace navigation" className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-zinc-900 text-white dark:bg-white/10 dark:text-white'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100/80 dark:hover:bg-white/5 hover:text-zinc-950 dark:hover:text-zinc-100'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active
                        ? 'text-emerald-400'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'commands' && categories.length > 0 && (
                  <span className="font-mono text-[11px] tabular-nums opacity-70">
                    {categories.reduce((acc, c) => acc + c.commands.length, 0)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Theme & Session Dock */}
        <div className="p-4 border-t border-zinc-200/80 dark:border-white/10 space-y-3">
          {/* Theme Switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-100/80 dark:bg-[#0A0B0E]/80 border border-zinc-200 dark:border-white/10">
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                theme === 'dark'
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              Carbon
            </button>
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                theme === 'light'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              Alabaster
            </button>
          </div>

          {me ? (
            <div className="p-3 rounded-lg bg-zinc-50/85 dark:bg-[#0A0B0E]/85 border border-zinc-200 dark:border-white/10 space-y-2.5">
              <div className="min-w-0">
                <div className="font-mono text-xs font-semibold text-zinc-950 dark:text-white truncate tabular-nums">
                  +{me.number}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                  {me.settings.botName || '𝐒𝚳𝚰𝐋𝚵 𝚳𝐃'} ·{' '}
                  <span className={me.connected ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                    {me.connected ? 'Online' : me.linked ? 'Linked' : 'Unpaired'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full py-1.5 px-3 rounded-md border border-zinc-300 dark:border-white/15 hover:bg-zinc-200/70 dark:hover:bg-white/10 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-zinc-50/85 dark:bg-[#0A0B0E]/85 border border-zinc-200 dark:border-white/10 space-y-2">
              <div className="text-xs text-zinc-600 dark:text-zinc-400">
                {health ? `${health.online} online · ${health.linked} linked` : 'Ready to pair device'}
              </div>
              <button
                type="button"
                onClick={() => selectTab('pair')}
                className="w-full py-2 px-3 rounded-md bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 text-xs font-semibold transition-opacity cursor-pointer"
              >
                Pair Number
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white dark:bg-[#0F1116] border-r border-zinc-200 dark:border-white/10 flex flex-col h-full">
            <div className="px-4 py-4 border-b border-zinc-200 dark:border-white/10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <SmileyLogo size={28} className="shrink-0" />
                <span className="font-display text-sm font-extrabold text-zinc-950 dark:text-white truncate">
                  亗 SMILEY HOST 亗
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-950 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? 'bg-zinc-900 text-white dark:bg-white/10 dark:text-white'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/5'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-emerald-400' : ''}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="p-4 border-t border-zinc-200 dark:border-white/10 space-y-3">
              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-zinc-200 dark:border-white/10 text-xs font-medium text-zinc-700 dark:text-zinc-200"
              >
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                Switch to {theme === 'dark' ? 'Alabaster Light' : 'Carbon Dark'}
              </button>
              {me && (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full py-2 px-3 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold"
                >
                  Sign Out (+{me.number})
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Minimal Contextual Workspace Top Bar (h-14, well within 15% mobile height cap) */}
        <header className="sticky top-0 z-30 h-14 border-b border-zinc-200/80 dark:border-white/10 bg-[#F8F9FA]/75 dark:bg-[#0A0B0E]/75 backdrop-blur-md px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="md:hidden p-1.5 -ml-1.5 rounded-md text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-white/10"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="font-display font-bold text-zinc-950 dark:text-white whitespace-nowrap md:hidden">
                亗 SMILEY HOST 亗
              </span>
              <span className="text-zinc-400 md:hidden" aria-hidden="true">/</span>
              <span className="hidden md:inline text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                Workspace
              </span>
              <span className="hidden md:inline text-zinc-400 dark:text-zinc-600" aria-hidden="true">/</span>
              <span className="font-display font-semibold text-zinc-950 dark:text-white truncate">
                {activeNav.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label="Toggle color theme"
              className="md:hidden p-2 rounded-md border border-zinc-200 dark:border-white/15 text-zinc-700 dark:text-zinc-200"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {me ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-zinc-300 dark:border-white/15 hover:bg-zinc-200/70 dark:hover:bg-white/10 text-zinc-900 dark:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => selectTab('pair')}
                className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                Pair Number
              </button>
            )}
          </div>
        </header>

        {/* Release Update Notification Strip */}
        {me && (me.updateStatus?.updateAvailable || updateMessage || updateError) && (
          <div className="border-b border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111318] arch-reveal">
            <div className="max-w-6xl mx-auto px-4 sm:px-8 py-3 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <ArrowUpCircle
                  className={`w-4 h-4 shrink-0 ${
                    updateError ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                />
                <div className="min-w-0 text-xs">
                  {updateError ? (
                    <span className="text-rose-600 dark:text-rose-300">{updateError}</span>
                  ) : updateMessage && !me.updateStatus?.updateAvailable ? (
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">{updateMessage}</span>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-semibold text-zinc-950 dark:text-white">
                        New bot update available (v{me.updateStatus.latest.version})
                      </span>
                      <span className="text-zinc-500 dark:text-zinc-400">
                        Tap Update Bot to apply the latest release.
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {me.updateStatus?.updateAvailable && (
                <button
                  type="button"
                  onClick={handleApplyUpdate}
                  disabled={updatingBot}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowUpCircle className="w-3.5 h-3.5" />
                  {updatingBot ? 'Updating...' : 'Update Bot'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Main Workspace Container */}
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-8">
          {tab === 'pair' && (
            <div className="arch-reveal">
              <PairingWorkspace
                me={me}
                health={health}
                authLoading={authLoading}
                onAuthenticated={(nextMe) => {
                  setMe(nextMe);
                  void refreshHealth();
                }}
                onRefreshMe={refreshMe}
                onNavigateControls={() => selectTab('controls')}
              />
            </div>
          )}

          {tab === 'controls' && (
            <div className="arch-reveal">
              <BotControls
                me={me}
                onSettingsUpdated={handleSettingsUpdated}
                onGoPair={() => selectTab('pair')}
              />
            </div>
          )}

          {tab === 'commands' && (
            <div className="arch-reveal">
              <CommandCatalog
                categories={categories}
                prefix={me?.settings.prefix || '.'}
              />
            </div>
          )}

          {tab === 'logs' && (
            <div className="arch-reveal">
              <LiveLogs
                me={me}
                onGoPair={() => selectTab('pair')}
              />
            </div>
          )}

          {tab === 'admin' && (
            <div className="arch-reveal">
              <AdminDashboard
                me={me}
                onRefreshMe={refreshMe}
                onGoPair={() => selectTab('pair')}
              />
            </div>
          )}
        </main>

        {/* Quiet Architectural Footer */}
        <footer className="border-t border-zinc-200 dark:border-white/10 py-4 px-4 sm:px-8">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-500 dark:text-zinc-400">
            <div className="flex items-center gap-2">
              <span className="font-display font-bold text-zinc-900 dark:text-zinc-100">
                亗 SMILEY HOST 亗
              </span>
              <span aria-hidden="true">·</span>
              <span>HOST BEYOND LIMITS.</span>
            </div>
            <div className="flex items-center gap-2">
              <span>Baileys Multi-Device</span>
              <span aria-hidden="true">·</span>
              <span>Gemini AI Auto-Chat</span>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
