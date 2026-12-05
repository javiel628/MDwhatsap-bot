import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import type { BotLogEntry, LogLevel, MePayload } from '../../server/types';
import { api } from '../lib/api';
import { DatabaseSvg, SmileyLogo, TypingSvg } from './SmileyBrand';

interface LiveLogsProps {
  me: MePayload | null;
  onGoPair: () => void;
}

export function LiveLogs({ me, onGoPair }: LiveLogsProps) {
  const [logs, setLogs] = useState<BotLogEntry[]>([]);
  const [levelFilter, setLevelFilter] = useState<'all' | LogLevel>('all');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(false);

  const fetchLogs = useCallback(async () => {
    if (!me) return;
    setLoading(true);
    try {
      const res = await api.logs();
      setLogs(res.logs);
    } catch {
      // ignore transient poll failure
    } finally {
      setLoading(false);
    }
  }, [me]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  useEffect(() => {
    if (!me || !autoRefresh) return;
    const timer = setInterval(() => {
      void fetchLogs();
    }, 4000);
    return () => clearInterval(timer);
  }, [me, autoRefresh, fetchLogs]);

  const visibleLogs = useMemo(() => {
    if (levelFilter === 'all') return logs;
    return logs.filter((l) => l.level === levelFilter);
  }, [logs, levelFilter]);

  if (!me) {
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
            Sign in to view session logs
          </h2>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Real-time WebSocket events, pairing attempts, executed commands, and moderation actions appear here once signed in.
          </p>
        </div>
        <div className="max-w-md mx-auto">
          <TypingSvg lines={['Live Socket Stream · Command Trace · Error Audit']} height={34} />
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

  async function handleClear() {
    await api.clearLogs().catch(() => {});
    await fetchLogs();
  }

  const levelColor = (level: LogLevel) => {
    switch (level) {
      case 'success':
        return 'text-emerald-600 dark:text-emerald-400';
      case 'warn':
        return 'text-amber-600 dark:text-amber-400';
      case 'error':
        return 'text-rose-600 dark:text-rose-400';
      default:
        return 'text-sky-600 dark:text-sky-400';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-white/10">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-lg studio-panel flex items-center justify-center shrink-0">
            <DatabaseSvg size={22} />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-zinc-950 dark:text-white">
              Session Activity Logs
            </h1>
            <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-400">
              Events recorded for <span className="font-mono text-emerald-600 dark:text-emerald-400">+{me.number}</span> and system lifecycle.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            role="switch"
            aria-checked={autoRefresh}
            onClick={() => setAutoRefresh((v) => !v)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:bg-zinc-100 dark:hover:bg-white/5 text-xs font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <span
              className={`inline-block w-2 h-2 rounded-full ${
                autoRefresh ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-zinc-600'
              }`}
            />
            Auto-refresh: {autoRefresh ? 'On' : 'Paused'}
          </button>
          <button
            type="button"
            onClick={() => void fetchLogs()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:bg-zinc-100 dark:hover:bg-white/5 text-xs font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-emerald-500' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-300 dark:border-rose-500/35 hover:border-rose-500 bg-white dark:bg-[#111318] text-xs font-semibold text-rose-600 dark:text-rose-300 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Session Logs
          </button>
        </div>
      </div>

      <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#0F1116] border border-zinc-200 dark:border-white/10">
        {(['all', 'success', 'info', 'warn', 'error'] as const).map((lvl) => (
          <button
            key={lvl}
            type="button"
            onClick={() => setLevelFilter(lvl)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              levelFilter === lvl
                ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
            }`}
          >
            {lvl}
          </button>
        ))}
      </div>

      <div className="rounded-xl studio-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse font-mono text-xs">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#0B0C10] text-zinc-500 dark:text-zinc-400 font-sans">
                <th className="py-3 px-5 font-semibold">Timestamp</th>
                <th className="py-3 px-4 font-semibold">Level</th>
                <th className="py-3 px-4 font-semibold">Scope</th>
                <th className="py-3 px-5 font-semibold">Event</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-white/10">
              {visibleLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-zinc-500 dark:text-zinc-400 font-sans text-sm">
                    No activity events recorded yet. Pair your device or run a command to see live output.
                  </td>
                </tr>
              ) : (
                visibleLogs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-zinc-50 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="py-3 px-5 text-zinc-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
                      {new Date(entry.ts).toLocaleTimeString()}
                    </td>
                    <td className={`py-3 px-4 uppercase font-semibold whitespace-nowrap ${levelColor(entry.level)}`}>
                      {entry.level}
                    </td>
                    <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                      {entry.scope}
                    </td>
                    <td className="py-3 px-5 text-zinc-950 dark:text-zinc-100">
                      {entry.message}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
