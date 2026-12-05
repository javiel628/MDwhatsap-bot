import { useEffect, useState } from 'react';
import { RotateCcw, Save, Send, Trash2 } from 'lucide-react';
import type {
  AntiCallMode,
  AntiDeleteMode,
  AutoChatMode,
  MePayload,
  SessionSettings,
  WorkMode,
} from '../../server/types';
import { api } from '../lib/api';
import { ServerRackSvg, SmileyLogo, TerminalSvg, TypingSvg } from './SmileyBrand';

interface BotControlsProps {
  me: MePayload | null;
  onSettingsUpdated: (next: SessionSettings) => void;
  onGoPair: () => void;
}

export function BotControls({ me, onSettingsUpdated, onGoPair }: BotControlsProps) {
  const [form, setForm] = useState<SessionSettings | null>(me?.settings ?? null);
  const [emojiInput, setEmojiInput] = useState(me?.settings.statusEmojis.join(' ') ?? '❤️ 🔥');
  const [triggerInput, setTriggerInput] = useState(me?.settings.chatTriggers.join(', ') ?? '');
  const [newSudo, setNewSudo] = useState('');
  const [newBanned, setNewBanned] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const [sandboxPrompt, setSandboxPrompt] = useState('');
  const [sandboxMessages, setSandboxMessages] = useState<Array<{ role: 'user' | 'bot'; text: string }>>([]);
  const [sandboxBusy, setSandboxBusy] = useState(false);

  useEffect(() => {
    if (me?.settings) {
      setForm(me.settings);
      setEmojiInput(me.settings.statusEmojis.join(' '));
      setTriggerInput(me.settings.chatTriggers.join(', '));
    }
  }, [me]);

  if (!me || !form) {
    return (
      <div className="rounded-xl studio-panel p-8 sm:p-10 text-center max-w-xl mx-auto space-y-5">
        <div className="flex justify-center">
          <SmileyLogo size={50} />
        </div>
        <div>
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 mb-1">
            亗 SMILEY HOST 亗 · HOST BEYOND LIMITS.
          </p>
          <h2 className="font-display text-xl font-bold text-zinc-950 dark:text-white">
            Sign in to configure your bot
          </h2>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Bot prefix, Gemini auto-chat persona, anti-delete, and privacy controls are stored per WhatsApp session.
          </p>
        </div>
        <div className="max-w-md mx-auto">
          <TypingSvg lines={['Custom Prefix · Gemini AI · Anti-Delete · Privacy Guard']} height={34} />
        </div>
        <button
          type="button"
          onClick={onGoPair}
          className="px-6 py-2.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Open Pairing &amp; Sign In
        </button>
      </div>
    );
  }

  async function savePatch(patch: Partial<SessionSettings>) {
    setSaving(true);
    setErrorMessage('');
    setSaveMessage('');
    try {
      const res = await api.updateSettings(patch);
      setForm(res.settings);
      onSettingsUpdated(res.settings);
      setSaveMessage('Configuration saved.');
      setTimeout(() => setSaveMessage(''), 2400);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save configuration.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAll(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    const statusEmojis = emojiInput
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const chatTriggers = triggerInput
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    await savePatch({
      botName: form.botName,
      prefix: form.prefix,
      public: form.public,
      workMode: form.workMode,
      autoStatusView: form.autoStatusView,
      autoStatusLike: form.autoStatusLike,
      statusEmojis,
      antidelete: form.antidelete,
      antiCall: form.antiCall,
      alwaysOnline: form.alwaysOnline,
      autoType: form.autoType,
      autoRecord: form.autoRecord,
      autoReply: form.autoReply,
      chatPersona: form.chatPersona,
      chatTriggers,
      sudo: form.sudo,
      banned: form.banned,
    });
  }

  async function handleResetDefaults() {
    setSaving(true);
    setErrorMessage('');
    try {
      const res = await api.updateSettings({ reset: true });
      setForm(res.settings);
      setEmojiInput(res.settings.statusEmojis.join(' '));
      setTriggerInput(res.settings.chatTriggers.join(', '));
      onSettingsUpdated(res.settings);
      setSaveMessage('Settings restored to defaults.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSandboxSend(e: React.FormEvent) {
    e.preventDefault();
    const prompt = sandboxPrompt.trim();
    if (!prompt || sandboxBusy) return;
    setSandboxPrompt('');
    setSandboxMessages((prev) => [...prev, { role: 'user', text: prompt }]);
    setSandboxBusy(true);
    try {
      const res = await api.testChat({ message: prompt });
      setSandboxMessages((prev) => [...prev, { role: 'bot', text: res.reply || 'No reply.' }]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini request failed.';
      setSandboxMessages((prev) => [...prev, { role: 'bot', text: `Error: ${msg}` }]);
    } finally {
      setSandboxBusy(false);
    }
  }

  async function handleSandboxReset() {
    await api.testChat({ reset: true }).catch(() => {});
    setSandboxMessages([]);
  }

  function addNumberToList(field: 'sudo' | 'banned', raw: string) {
    if (!form) return;
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 7) return;
    const next = [...new Set([...form[field], digits])];
    setForm({ ...form, [field]: next });
    if (field === 'sudo') setNewSudo('');
    else setNewBanned('');
  }

  function removeNumberFromList(field: 'sudo' | 'banned', target: string) {
    if (!form) return;
    setForm({ ...form, [field]: form[field].filter((n) => n !== target) });
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-white/10">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-lg studio-panel flex items-center justify-center shrink-0">
            <ServerRackSvg size={22} />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-zinc-950 dark:text-white">Bot Controls</h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Tune session rules, privacy guards, and Gemini AI behavior for{' '}
              <span className="font-mono text-emerald-600 dark:text-emerald-400">+{me.number}</span>.
            </p>
          </div>
        </div>
        <div className="w-full lg:w-[440px]">
          <TypingSvg
            width={440}
            height={36}
            lines={[
              `Active Prefix: ${form.prefix || '.'} · Mode: ${form.public ? 'Public' : 'Self Only'}`,
              `Auto-Chat: ${form.autoReply} · Scope: ${form.workMode.toUpperCase()}`,
              `Status Auto-View: ${form.autoStatusView ? 'On' : 'Off'} · Anti-Call: ${form.antiCall}`,
            ]}
          />
        </div>
      </div>

      <form onSubmit={handleSaveAll} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-6">
          {/* Identity & Access */}
          <section className="rounded-xl studio-panel p-6 space-y-5">
            <div className="pb-3.5 border-b border-zinc-200 dark:border-white/10">
              <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                Identity &amp; Command Routing
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Configure how your bot identifies itself and who can run commands.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="bot-name" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  Bot Display Name
                </label>
                <input
                  id="bot-name"
                  type="text"
                  maxLength={48}
                  value={form.botName}
                  onChange={(e) => setForm({ ...form, botName: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-emerald-500 transition-colors"
                />
              </div>

              <div>
                <label htmlFor="bot-prefix" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  Prefix
                </label>
                <input
                  id="bot-prefix"
                  type="text"
                  maxLength={3}
                  value={form.prefix}
                  onChange={(e) => setForm({ ...form, prefix: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 font-mono text-sm text-emerald-600 dark:text-emerald-400 focus:outline-none focus:border-emerald-500 transition-colors"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  Access Mode
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#0A0B0E] border border-zinc-200 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, public: true })}
                    className={`py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      form.public
                        ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                    }`}
                  >
                    Public
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, public: false })}
                    className={`py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      !form.public
                        ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                    }`}
                  >
                    Self Only
                  </button>
                </div>
              </div>

              <div>
                <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  Chat Scope
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#0A0B0E] border border-zinc-200 dark:border-white/10">
                  {(['all', 'gc', 'dm'] as WorkMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setForm({ ...form, workMode: mode })}
                      className={`py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        form.workMode === mode
                          ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                      }`}
                    >
                      {mode === 'all' ? 'All' : mode === 'gc' ? 'Groups' : 'DMs'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Automation & Privacy */}
          <section className="rounded-xl studio-panel p-6 space-y-5">
            <div className="pb-3.5 border-b border-zinc-200 dark:border-white/10">
              <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                Automation &amp; Privacy Guard
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Status view/like automation, deleted message recovery, and incoming call filtering.
              </p>
            </div>

            <div className="divide-y divide-zinc-200 dark:divide-white/10">
              {[
                { key: 'autoStatusView', label: 'Auto Status View', desc: 'Automatically mark incoming WhatsApp statuses as seen.' },
                { key: 'autoStatusLike', label: 'Auto Status Like', desc: 'React to viewed statuses with one of your configured emojis.' },
                { key: 'alwaysOnline', label: 'Always Online Presence', desc: 'Keep your WhatsApp presence active while linked.' },
                { key: 'autoType', label: 'Auto Typing Indicator', desc: 'Show typing indicator briefly before sending replies.' },
                { key: 'autoRecord', label: 'Auto Recording Indicator', desc: 'Show voice-recording indicator before sending replies.' },
              ].map((item) => {
                const k = item.key as 'autoStatusView' | 'autoStatusLike' | 'alwaysOnline' | 'autoType' | 'autoRecord';
                const checked = form[k];
                return (
                  <div key={k} className="py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <span className="block text-sm font-medium text-zinc-950 dark:text-white">{item.label}</span>
                      <span className="block text-xs text-zinc-500 dark:text-zinc-400">{item.desc}</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      aria-label={item.label}
                      onClick={() => setForm({ ...form, [k]: !checked })}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                        checked
                          ? 'bg-emerald-600 border-emerald-600'
                          : 'bg-zinc-200 dark:bg-zinc-800 border-zinc-300 dark:border-white/15'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-full bg-white transition-transform duration-200 ${
                          checked ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div>
                <label htmlFor="status-emojis" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  Status Reaction Emojis
                </label>
                <input
                  id="status-emojis"
                  type="text"
                  value={emojiInput}
                  onChange={(e) => setEmojiInput(e.target.value)}
                  placeholder="❤️ 🔥 💯"
                  className="w-full px-3 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label htmlFor="antidelete-mode" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  Anti-Delete Recovery
                </label>
                <select
                  id="antidelete-mode"
                  value={form.antidelete.enabled ? form.antidelete.mode : 'off'}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === 'off') {
                      setForm({ ...form, antidelete: { ...form.antidelete, enabled: false } });
                    } else {
                      setForm({ ...form, antidelete: { enabled: true, mode: v as AntiDeleteMode } });
                    }
                  }}
                  className="w-full px-3 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="off">Off</option>
                  <option value="chat">Recover in Same Chat</option>
                  <option value="dm">Send to Owner DM</option>
                </select>
              </div>

              <div>
                <label htmlFor="anticall-mode" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  Anti-Call Defense
                </label>
                <select
                  id="anticall-mode"
                  value={form.antiCall}
                  onChange={(e) => setForm({ ...form, antiCall: e.target.value as AntiCallMode })}
                  className="w-full px-3 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="off">Off</option>
                  <option value="hang">Reject Calls</option>
                  <option value="block">Reject &amp; Block Caller</option>
                </select>
              </div>
            </div>
          </section>

          {/* Sudo & Banned Lists */}
          <section className="rounded-xl studio-panel p-6 space-y-5">
            <div className="pb-3.5 border-b border-zinc-200 dark:border-white/10">
              <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                Sudo &amp; Banned Numbers
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Grant owner privileges to trusted numbers or block spammers from using commands.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <label htmlFor="add-sudo" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  Sudo Numbers ({form.sudo.length})
                </label>
                <div className="flex gap-2">
                  <input
                    id="add-sudo"
                    type="tel"
                    placeholder="2547..."
                    value={newSudo}
                    onChange={(e) => setNewSudo(e.target.value.replace(/\D/g, ''))}
                    className="flex-1 px-3 py-2 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 font-mono text-xs text-zinc-950 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => addNumberToList('sudo', newSudo)}
                    className="px-3.5 py-2 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:bg-zinc-100 dark:hover:bg-white/10 text-xs font-semibold text-zinc-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
                <div className="mt-2.5 space-y-1.5">
                  {form.sudo.length === 0 ? (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">No sudo numbers added.</p>
                  ) : (
                    form.sudo.map((n) => (
                      <div key={n} className="flex items-center justify-between text-xs font-mono text-zinc-900 dark:text-zinc-100 py-1.5 border-b border-zinc-200 dark:border-white/10">
                        <span>+{n}</span>
                        <button
                          type="button"
                          onClick={() => removeNumberFromList('sudo', n)}
                          className="text-zinc-400 hover:text-rose-500 transition-colors cursor-pointer"
                          aria-label={`Remove ${n}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="add-banned" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  Banned Numbers ({form.banned.length})
                </label>
                <div className="flex gap-2">
                  <input
                    id="add-banned"
                    type="tel"
                    placeholder="2547..."
                    value={newBanned}
                    onChange={(e) => setNewBanned(e.target.value.replace(/\D/g, ''))}
                    className="flex-1 px-3 py-2 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 font-mono text-xs text-zinc-950 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => addNumberToList('banned', newBanned)}
                    className="px-3.5 py-2 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:bg-zinc-100 dark:hover:bg-white/10 text-xs font-semibold text-zinc-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
                <div className="mt-2.5 space-y-1.5">
                  {form.banned.length === 0 ? (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">No banned numbers.</p>
                  ) : (
                    form.banned.map((n) => (
                      <div key={n} className="flex items-center justify-between text-xs font-mono text-zinc-900 dark:text-zinc-100 py-1.5 border-b border-zinc-200 dark:border-white/10">
                        <span>+{n}</span>
                        <button
                          type="button"
                          onClick={() => removeNumberFromList('banned', n)}
                          className="text-zinc-400 hover:text-rose-500 transition-colors cursor-pointer"
                          aria-label={`Remove ${n}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white disabled:opacity-50 text-white dark:text-zinc-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save Configuration'}
              </button>
              <button
                type="button"
                onClick={handleResetDefaults}
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-zinc-300 dark:border-white/15 hover:bg-zinc-100 dark:hover:bg-white/10 text-zinc-800 dark:text-zinc-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Defaults
              </button>
            </div>
            {saveMessage && <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{saveMessage}</span>}
            {errorMessage && <span className="text-xs font-medium text-rose-600 dark:text-rose-400">{errorMessage}</span>}
          </div>
        </div>

        {/* Right column: Gemini AI Auto-Chat & Live Persona Sandbox */}
        <div className="lg:col-span-5 space-y-6">
          <section className="rounded-xl studio-panel p-6 space-y-4">
            <div className="pb-3.5 border-b border-zinc-200 dark:border-white/10">
              <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                Gemini AI Auto-Chat
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Configure automatic replies and the custom persona used by{' '}
                <span className="font-mono text-emerald-600 dark:text-emerald-400">{form.prefix}ai</span> and auto-chat.
              </p>
            </div>

            <div>
              <label htmlFor="autochat-mode" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                Auto-Reply Trigger Mode
              </label>
              <select
                id="autochat-mode"
                value={form.autoReply}
                onChange={(e) => setForm({ ...form, autoReply: e.target.value as AutoChatMode })}
                className="w-full px-3 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-emerald-500"
              >
                <option value="off">Off (only manual .ai command)</option>
                <option value="dm">DMs Only</option>
                <option value="mention">When @Mentioned in Groups + DMs</option>
                <option value="reply">When Replying to Bot + DMs</option>
                <option value="trigger">Keyword Trigger</option>
                <option value="all">Every Incoming Message</option>
              </select>
            </div>

            <div>
              <label htmlFor="chat-triggers" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                Keyword Triggers (comma-separated)
              </label>
              <input
                id="chat-triggers"
                type="text"
                value={triggerInput}
                onChange={(e) => setTriggerInput(e.target.value)}
                placeholder="bot, smile, ai"
                className="w-full px-3 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label htmlFor="chat-persona" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                System Persona
              </label>
              <textarea
                id="chat-persona"
                rows={4}
                maxLength={350}
                value={form.chatPersona}
                onChange={(e) => setForm({ ...form, chatPersona: e.target.value })}
                className="w-full px-3 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 text-sm text-zinc-950 dark:text-white leading-relaxed focus:outline-none focus:border-emerald-500"
              />
            </div>
          </section>

          <section className="rounded-xl studio-panel p-6 space-y-4">
            <div className="flex items-center justify-between gap-4 pb-3.5 border-b border-zinc-200 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <TerminalSvg size={20} />
                <div>
                  <h3 className="font-display text-sm font-bold text-zinc-950 dark:text-white">
                    Persona Test Bench
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Preview replies before saving or going live.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSandboxReset}
                className="text-xs font-medium text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                Clear History
              </button>
            </div>

            <div className="h-56 overflow-y-auto rounded-lg studio-subpanel p-3.5 space-y-3 arch-grid">
              {sandboxMessages.length === 0 ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400 text-center mt-16">
                  Send a test message to preview your Gemini bot persona.
                </p>
              ) : (
                sandboxMessages.map((msg, i) => (
                  <div
                    key={i}
                    className={`text-xs leading-relaxed px-3.5 py-2.5 rounded-lg max-w-[88%] ${
                      msg.role === 'user'
                        ? 'ml-auto bg-zinc-900 text-white dark:bg-white/10 dark:text-white'
                        : 'mr-auto bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 text-zinc-900 dark:text-zinc-100'
                    }`}
                  >
                    {msg.text}
                  </div>
                ))
              )}
              {sandboxBusy && <p className="text-xs text-emerald-600 dark:text-emerald-400">Generating reply...</p>}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Type a sample WhatsApp message..."
                value={sandboxPrompt}
                onChange={(e) => setSandboxPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSandboxSend(e);
                  }
                }}
                className="flex-1 px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={handleSandboxSend}
                disabled={sandboxBusy || !sandboxPrompt.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white disabled:opacity-40 text-white dark:text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Test
              </button>
            </div>
          </section>
        </div>
      </form>
    </div>
  );
}
