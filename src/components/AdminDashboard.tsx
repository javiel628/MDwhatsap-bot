import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  FileCode2,
  FilePlus2,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import type {
  AdminDeletedFileBackup,
  AdminFileBackupMeta,
  AdminFileEntry,
  BotReleaseInfo,
  MePayload,
} from '../../server/types';
import { api, type AdminOverviewPayload, type DiagnosticsPayload } from '../lib/api';
import { SecuritySvg, SmileyLogo } from './SmileyBrand';

interface AdminDashboardProps {
  me: MePayload | null;
  onRefreshMe: () => Promise<void>;
  onGoPair: () => void;
}

type AdminSection = 'files' | 'sessions' | 'diagnostics';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function AdminDashboard({ me, onRefreshMe, onGoPair }: AdminDashboardProps) {
  const [section, setSection] = useState<AdminSection>('files');
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [overviewError, setOverviewError] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState<string | null>(null);

  // Bot Files vs Website Files state
  const [files, setFiles] = useState<AdminFileEntry[]>([]);
  const [protectedFiles, setProtectedFiles] = useState<string[]>([]);
  const [deletedBackups, setDeletedBackups] = useState<AdminDeletedFileBackup[]>([]);
  const [fileGroup, setFileGroup] = useState<'bot' | 'website'>('bot');
  const [fileFilter, setFileFilter] = useState('');
  const [selectedPath, setSelectedPath] = useState<string>('server/botHandler.ts');
  const [editorContent, setEditorContent] = useState('');
  const [originalContent, setOriginalContent] = useState('');
  const [fileMeta, setFileMeta] = useState<{ size: number; updatedAt: string } | null>(null);
  const [backups, setBackups] = useState<AdminFileBackupMeta[]>([]);
  const [selectedBackupId, setSelectedBackupId] = useState<string>('');
  const [fileLoading, setFileLoading] = useState(false);
  const [fileSaving, setFileSaving] = useState(false);
  const [restoringFile, setRestoringFile] = useState(false);
  const [fileNotice, setFileNotice] = useState('');
  const [fileError, setFileError] = useState('');
  const [confirmDeleteFile, setConfirmDeleteFile] = useState(false);

  // New file creation
  const [showNewFile, setShowNewFile] = useState(false);
  const [newFilePath, setNewFilePath] = useState('server/');
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  // TypeCheck & Release state
  const [typecheckBusy, setTypecheckBusy] = useState(false);
  const [typecheckResult, setTypecheckResult] = useState<{ ok: boolean; output: string } | null>(null);
  const [releaseInfo, setReleaseInfo] = useState<BotReleaseInfo | null>(me?.updateStatus.latest ?? null);
  const [pendingFiles, setPendingFiles] = useState<string[]>([]);
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishNotice, setPublishNotice] = useState('');
  const [publishError, setPublishError] = useState('');

  // Diagnostics state
  const [testAi, setTestAi] = useState(false);
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsPayload | null>(null);
  const [diagError, setDiagError] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      const data = await api.adminOverview();
      setOverview(data);
      setOverviewError('');
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Failed to load admin overview.');
    }
  }, []);

  const loadFiles = useCallback(async () => {
    try {
      const res = await api.adminFiles();
      setFiles(res.files);
      setProtectedFiles(res.protectedFiles);
      setDeletedBackups(res.deletedBackups ?? []);
      return res.files;
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Failed to list bot files.');
      return [];
    }
  }, []);

  const openFile = useCallback(async (targetPath: string) => {
    setFileLoading(true);
    setFileError('');
    setFileNotice('');
    setConfirmDeleteFile(false);
    try {
      const res = await api.adminReadFile(targetPath);
      setSelectedPath(res.path);
      setEditorContent(res.content);
      setOriginalContent(res.content);
      setFileMeta({ size: res.size, updatedAt: res.updatedAt });
      const list = res.backups ?? [];
      setBackups(list);
      setSelectedBackupId(list[0]?.id ?? '');
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Failed to read file.');
    } finally {
      setFileLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!me?.isAdmin) return;
    void loadOverview();
    void api
      .adminRelease()
      .then((res) => {
        setReleaseInfo(res.latest);
        setPendingFiles(res.pendingFiles);
      })
      .catch(() => {});
    void loadFiles().then((list) => {
      if (list.length > 0) {
        const preferred = list.find((f) => f.path === 'server/botHandler.ts') ?? list[0];
        void openFile(preferred.path);
      }
    });
  }, [me?.isAdmin, loadOverview, loadFiles, openFile]);

  const botFiles = useMemo(() => files.filter((f) => f.group === 'bot'), [files]);
  const websiteFiles = useMemo(() => files.filter((f) => f.group === 'website'), [files]);

  const filteredFiles = useMemo(() => {
    const base = fileGroup === 'bot' ? botFiles : websiteFiles;
    const q = fileFilter.trim().toLowerCase();
    if (!q) return base;
    return base.filter((f) => f.path.toLowerCase().includes(q));
  }, [botFiles, websiteFiles, fileGroup, fileFilter]);

  const filteredDeletedBackups = useMemo(
    () => deletedBackups.filter((d) => d.group === fileGroup),
    [deletedBackups, fileGroup]
  );

  function handleSwitchFileGroup(nextGroup: 'bot' | 'website') {
    setFileGroup(nextGroup);
    setNewFilePath(nextGroup === 'bot' ? 'server/' : 'src/');
    const pool = nextGroup === 'bot' ? botFiles : websiteFiles;
    if (pool.length > 0 && !pool.some((f) => f.path === selectedPath)) {
      const preferred =
        nextGroup === 'bot'
          ? pool.find((f) => f.path === 'server/botHandler.ts') ?? pool[0]
          : pool.find((f) => f.path === 'src/App.tsx') ?? pool[0];
      void openFile(preferred.path);
    }
  }

  const dirty = editorContent !== originalContent;
  const isProtected = protectedFiles.includes(selectedPath);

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
            Administrator sign-in required
          </h2>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            Sign in with an administrator phone number to manage bot files, inspect sessions, and run diagnostics.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoPair}
          className="px-6 py-2.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Sign In
        </button>
      </div>
    );
  }

  if (!me.isAdmin) {
    return (
      <div className="rounded-xl studio-panel p-8 text-center max-w-xl mx-auto">
        <h2 className="font-display text-xl font-bold text-zinc-950 dark:text-white">
          Administrator access restricted
        </h2>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          This workspace is restricted to the designated administrator account. Current account: +{me.number}.
        </p>
      </div>
    );
  }

  async function handleSaveFile() {
    if (!selectedPath) return;
    setFileSaving(true);
    setFileError('');
    setFileNotice('');
    setPublishError('');
    try {
      const res = await api.adminWriteFile(selectedPath, editorContent);
      setOriginalContent(editorContent);
      setFileMeta({ size: res.size, updatedAt: res.updatedAt });
      setPendingFiles(res.pendingFiles);
      const list = res.backups ?? [];
      setBackups(list);
      setSelectedBackupId(list[0]?.id ?? '');
      if (res.reloadWarning) {
        setFileError(`Saved, but runtime reload reported an issue: ${res.reloadWarning}`);
      } else if (res.changed) {
        setFileNotice(`Saved ${res.path} (previous version backed up). Click Push Update when ready to notify users.`);
      } else {
        setFileNotice(`No changes detected in ${res.path}.`);
      }
      await loadFiles();
      setTimeout(() => setFileNotice(''), 3600);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not save file.');
    } finally {
      setFileSaving(false);
    }
  }

  async function handleRestoreFile(targetPath = selectedPath, backupId?: string) {
    if (!targetPath) return;
    setRestoringFile(true);
    setFileError('');
    setFileNotice('');
    setPublishError('');
    try {
      const res = await api.adminRestoreFile(targetPath, backupId);
      setSelectedPath(res.path);
      setEditorContent(res.content);
      setOriginalContent(res.content);
      setFileMeta({ size: res.size, updatedAt: res.updatedAt });
      setPendingFiles(res.pendingFiles);
      const list = res.backups ?? [];
      setBackups(list);
      setSelectedBackupId(list[0]?.id ?? '');
      await loadFiles();
      if (res.reloadWarning) {
        setFileError(`Restored ${res.path}, but runtime reload reported an issue: ${res.reloadWarning}`);
      } else {
        setFileNotice(
          `Restored ${res.path} to saved backup from ${new Date(res.restoredFrom).toLocaleString()}.`
        );
      }
      setTimeout(() => setFileNotice(''), 4200);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not restore previous file version.');
    } finally {
      setRestoringFile(false);
    }
  }

  async function handleCreateFile(e: React.FormEvent) {
    e.preventDefault();
    const target = newFilePath.trim();
    if (!target || target.endsWith('/')) {
      setFileError('Enter a full file path such as server/customCommands.ts');
      return;
    }
    setFileSaving(true);
    setFileError('');
    setPublishError('');
    try {
      const starter = target.endsWith('.json') ? '{\n  \n}\n' : '// Bot module\nexport {};\n';
      const res = await api.adminWriteFile(target, starter);
      setPendingFiles(res.pendingFiles);
      setShowNewFile(false);
      setNewFilePath(fileGroup === 'bot' ? 'server/' : 'src/');
      await loadFiles();
      await openFile(target);
      setFileNotice(`Created ${target}. Click Push Update when ready.`);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not create file.');
    } finally {
      setFileSaving(false);
    }
  }

  async function handleUploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 512 * 1024) {
      setFileError('Uploaded file exceeds 512 KB limit.');
      return;
    }
    const text = await file.text();
    const targetFolder = fileGroup === 'website' ? 'src/' : 'server/';
    const destPath = `${targetFolder}${file.name}`;
    setFileSaving(true);
    setFileError('');
    setPublishError('');
    try {
      const res = await api.adminWriteFile(destPath, text);
      setPendingFiles(res.pendingFiles);
      await loadFiles();
      await openFile(destPath);
      setFileNotice(`Uploaded ${destPath}. Click Push Update when ready.`);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setFileSaving(false);
    }
  }

  async function handleDeleteCurrentFile() {
    if (!confirmDeleteFile) {
      setConfirmDeleteFile(true);
      return;
    }
    setFileSaving(true);
    setFileError('');
    setPublishError('');
    try {
      const res = await api.adminDeleteFile(selectedPath);
      setPendingFiles(res.pendingFiles);
      setConfirmDeleteFile(false);
      const updated = await loadFiles();
      if (updated.length > 0) {
        await openFile(updated[0].path);
      } else {
        setSelectedPath('');
        setEditorContent('');
        setOriginalContent('');
      }
      setFileNotice(`Deleted ${selectedPath}. Click Push Update when ready.`);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setFileSaving(false);
    }
  }

  async function handleTypecheck() {
    setTypecheckBusy(true);
    try {
      const res = await api.adminTypecheck();
      setTypecheckResult(res);
    } catch (err) {
      setTypecheckResult({
        ok: false,
        output: err instanceof Error ? err.message : 'TypeScript check failed.',
      });
    } finally {
      setTypecheckBusy(false);
    }
  }

  async function handleSessionAction(number: string, action: 'reconnect' | 'unlink' | 'promote' | 'demote') {
    if (action === 'unlink' && confirmUnlink !== number) {
      setConfirmUnlink(number);
      return;
    }
    setConfirmUnlink(null);
    setBusyAction(`${action}:${number}`);
    setOverviewError('');
    try {
      await api.adminSessionAction({ number, action });
      await loadOverview();
      await onRefreshMe();
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReconnectAll() {
    setBusyAction('reconnect-all');
    setOverviewError('');
    try {
      await api.adminReconnectAll();
      await loadOverview();
      await onRefreshMe();
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Reconnect all failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePublishUpdate(e: React.FormEvent) {
    e.preventDefault();
    setPublishError('');
    setPublishNotice('');
    if (pendingFiles.length === 0) {
      setPublishError('No updates made to any file yet. Add, edit, upload, or delete a file before pushing an update.');
      return;
    }
    setPublishBusy(true);
    try {
      const res = await api.adminPublishUpdate();
      setReleaseInfo(res.latest);
      setPendingFiles(res.pendingFiles);
      setPublishNotice(`Published update v${res.latest.version}. Users will now see the Update Bot button.`);
      await onRefreshMe();
      setTimeout(() => setPublishNotice(''), 4000);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Could not publish update.');
    } finally {
      setPublishBusy(false);
    }
  }

  async function handleRunDiagnostics() {
    setDiagBusy(true);
    setDiagError('');
    try {
      const res = await api.adminDiagnostics(testAi);
      setDiagnostics(res);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : 'Diagnostics failed.');
    } finally {
      setDiagBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Section Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-white/10">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-lg studio-panel flex items-center justify-center shrink-0">
            <SecuritySvg size={22} />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-zinc-950 dark:text-white tracking-tight">
              Admin Workspace
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-0.5">
              Update bot source files, verify TypeScript builds, manage WhatsApp sessions, and audit all 73 commands.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#0F1116] border border-zinc-200 dark:border-white/10 self-start">
          {(
            [
              { id: 'files', label: 'Bot Files & Updates' },
              { id: 'sessions', label: 'Sessions & Accounts' },
              { id: 'diagnostics', label: 'Command Diagnostics' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                section === tab.id
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Unified Metrics Strip (single elevation, hairline columns) */}
      <div className="rounded-xl studio-panel grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x-0 sm:divide-x divide-zinc-200 dark:divide-white/10">
        <div className="px-5 py-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Online Sockets</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {overview?.connectedCount ?? 0}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Paired Sessions</div>
          <div className="mt-1 font-mono text-2xl font-bold text-zinc-950 dark:text-white tabular-nums">
            {overview?.savedCount ?? 0}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Bot Source Files</div>
          <div className="mt-1 font-mono text-2xl font-bold text-zinc-950 dark:text-white tabular-nums">
            {files.length}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Live Release</div>
          <div className="mt-1 font-mono text-2xl font-bold text-zinc-950 dark:text-white tabular-nums">
            {releaseInfo ? `v${releaseInfo.version}` : 'v1'}
          </div>
        </div>
      </div>

      {/* Push / Broadcast Update Bar */}
      <form
        onSubmit={handlePublishUpdate}
        className="rounded-xl studio-panel px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
      >
        <div className="min-w-0">
          <div className="text-xs font-semibold text-zinc-950 dark:text-white">
            User Rollout · Current <span className="font-mono text-emerald-600 dark:text-emerald-400">v{releaseInfo?.version ?? 1}</span>
          </div>
          <div
            className={`text-xs mt-0.5 ${
              publishError
                ? 'text-amber-600 dark:text-amber-400'
                : publishNotice || pendingFiles.length > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            {publishError ||
              publishNotice ||
              (pendingFiles.length > 0
                ? `${pendingFiles.length} file change(s) ready to push to users.`
                : 'No pending file updates. Add, edit, upload, or delete a file to push a new update.')}
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="submit"
            disabled={publishBusy}
            className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              pendingFiles.length > 0
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:bg-zinc-100 dark:hover:bg-white/10 text-zinc-900 dark:text-zinc-100'
            }`}
          >
            <ArrowUpCircle className="w-3.5 h-3.5" />
            {publishBusy ? 'Publishing...' : 'Push Update'}
          </button>
        </div>
      </form>

      {/* ─── SECTION 1: BOT FILES & UPDATES ──────────────────────────────────── */}
      {section === 'files' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left File Browser */}
          <div className="lg:col-span-4 rounded-xl studio-panel overflow-hidden">
            <div className="p-4 border-b border-zinc-200 dark:border-white/10 space-y-3">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#0A0B0E] border border-zinc-200 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => handleSwitchFileGroup('bot')}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                    fileGroup === 'bot'
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                  }`}
                >
                  Bot Files ({botFiles.length})
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchFileGroup('website')}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                    fileGroup === 'website'
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                  }`}
                >
                  Website Files ({websiteFiles.length})
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                  {fileGroup === 'bot' ? 'Bot Engine' : 'Web Frontend'}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowNewFile((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:bg-zinc-100 dark:hover:bg-white/10 text-xs font-medium text-zinc-900 dark:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    New
                  </button>
                  <button
                    type="button"
                    onClick={() => uploadInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:bg-zinc-100 dark:hover:bg-white/10 text-xs font-medium text-zinc-900 dark:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload
                  </button>
                  <input
                    ref={uploadInputRef}
                    type="file"
                    accept=".ts,.tsx,.js,.jsx,.json,.css,.html"
                    onChange={handleUploadFile}
                    className="hidden"
                  />
                </div>
              </div>

              {showNewFile && (
                <form onSubmit={handleCreateFile} className="flex gap-2">
                  <input
                    type="text"
                    value={newFilePath}
                    onChange={(e) => setNewFilePath(e.target.value)}
                    placeholder={fileGroup === 'bot' ? 'server/customModule.ts' : 'src/components/CustomPanel.tsx'}
                    className="flex-1 px-2.5 py-1.5 rounded-md bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 font-mono text-xs text-zinc-950 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={fileSaving}
                    className="px-3 py-1.5 rounded-md bg-zinc-900 dark:bg-zinc-100 text-xs font-semibold text-white dark:text-zinc-950 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Create
                  </button>
                </form>
              )}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={fileFilter}
                  onChange={(e) => setFileFilter(e.target.value)}
                  placeholder="Filter files..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-md bg-zinc-50 dark:bg-[#0A0B0E] border border-zinc-300 dark:border-white/15 text-xs text-zinc-950 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500 transition-colors"
                />
              </div>
            </div>

            <div className="max-h-[540px] overflow-y-auto divide-y divide-zinc-200 dark:divide-white/10">
              {filteredFiles.map((file) => {
                const active = file.path === selectedPath;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => void openFile(file.path)}
                    className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-zinc-900 text-white dark:bg-white/10 dark:text-white'
                        : 'hover:bg-zinc-100 dark:hover:bg-white/5 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0 font-mono text-xs truncate">
                      <FileCode2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? 'text-emerald-400' : 'text-zinc-400'
                        }`}
                      />
                      <span className="truncate">{file.path}</span>
                    </span>
                    <span
                      className={`font-mono text-[11px] tabular-nums shrink-0 ${
                        active ? 'text-zinc-300' : 'text-zinc-400'
                      }`}
                    >
                      {formatBytes(file.size)}
                    </span>
                  </button>
                );
              })}
              {filteredFiles.length === 0 && (
                <div className="p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  No matching files found.
                </div>
              )}
            </div>

            {filteredDeletedBackups.length > 0 && (
              <div className="border-t border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#0B0C10] p-3 space-y-2">
                <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                  Deleted Files (Recoverable)
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {filteredDeletedBackups.map((item) => (
                    <div
                      key={item.path}
                      className="flex items-center justify-between gap-2 text-xs text-zinc-800 dark:text-zinc-200"
                    >
                      <span className="font-mono truncate">{item.path}</span>
                      <button
                        type="button"
                        disabled={restoringFile}
                        onClick={() => void handleRestoreFile(item.path)}
                        className="px-2 py-1 rounded border border-emerald-500/40 hover:border-emerald-500 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Restore
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Code Editor */}
          <div className="lg:col-span-8 rounded-xl studio-panel overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#0B0C10] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-sm font-semibold text-zinc-950 dark:text-white truncate">
                    {selectedPath || 'Select a file'}
                  </span>
                  {dirty && <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">Unsaved</span>}
                </div>
                {fileMeta && (
                  <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums mt-0.5">
                    {formatBytes(fileMeta.size)} · Updated {new Date(fileMeta.updatedAt).toLocaleString()}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {backups.length > 0 && (
                  <div className="inline-flex items-center gap-1.5">
                    {backups.length > 1 && (
                      <select
                        value={selectedBackupId || backups[0].id}
                        onChange={(e) => setSelectedBackupId(e.target.value)}
                        aria-label="Select backup version"
                        className="px-2 py-1.5 rounded-md bg-white dark:bg-[#111318] border border-zinc-300 dark:border-white/15 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                      >
                        {backups.map((b, idx) => (
                          <option key={b.id} value={b.id}>
                            {idx === 0 ? 'Latest: ' : ''}
                            {new Date(b.savedAt).toLocaleTimeString()} ({formatBytes(b.size)})
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleRestoreFile(selectedPath, selectedBackupId || backups[0]?.id)}
                      disabled={!selectedPath || fileSaving || restoringFile}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-amber-400/50 bg-amber-50 dark:bg-amber-500/10 hover:border-amber-500 disabled:opacity-40 text-xs font-medium text-amber-700 dark:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {restoringFile ? 'Restoring...' : 'Restore Previous'}
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void openFile(selectedPath)}
                  disabled={!selectedPath || fileLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-40 text-xs font-medium text-zinc-900 dark:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reload
                </button>
                <button
                  type="button"
                  onClick={handleTypecheck}
                  disabled={typecheckBusy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-40 text-xs font-medium text-zinc-900 dark:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  {typecheckBusy ? 'Checking...' : 'TypeCheck'}
                </button>
                {!isProtected && selectedPath && (
                  <button
                    type="button"
                    onClick={handleDeleteCurrentFile}
                    disabled={fileSaving}
                    onMouseLeave={() => setConfirmDeleteFile(false)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      confirmDeleteFile
                        ? 'border-rose-500 bg-rose-600 text-white'
                        : 'border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:border-rose-500 text-zinc-600 dark:text-zinc-300 hover:text-rose-600 dark:hover:text-rose-300'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {confirmDeleteFile ? 'Confirm Delete' : 'Delete'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveFile}
                  disabled={!selectedPath || fileSaving || !dirty}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white disabled:opacity-40 text-white dark:text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {fileSaving ? 'Saving...' : 'Save File'}
                </button>
              </div>
            </div>

            {(fileError || fileNotice) && (
              <div
                className={`px-5 py-2 text-xs border-b border-zinc-200 dark:border-white/10 ${
                  fileError
                    ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                    : 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {fileError || fileNotice}
              </div>
            )}

            <textarea
              value={editorContent}
              onChange={(e) => setEditorContent(e.target.value)}
              spellCheck={false}
              disabled={fileLoading || !selectedPath}
              className="w-full h-[460px] p-4 bg-zinc-50 dark:bg-[#0A0B0E] text-zinc-950 dark:text-zinc-100 font-mono text-xs leading-relaxed resize-y focus:outline-none"
            />

            {typecheckResult && (
              <div
                className={`px-5 py-3 border-t border-zinc-200 dark:border-white/10 font-mono text-xs whitespace-pre-wrap max-h-40 overflow-y-auto ${
                  typecheckResult.ok
                    ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                }`}
              >
                {typecheckResult.output}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ─── SECTION 2: SESSIONS & ACCOUNTS ──────────────────────────────────── */}
      {section === 'sessions' && (
        <div className="rounded-xl studio-panel overflow-hidden">
          <div className="px-6 py-4 border-b border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#0B0C10] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                Registered Accounts &amp; WhatsApp Sessions
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Reconnect dropped sockets, unlink devices, or promote trusted operators to Admin.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadOverview()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:bg-zinc-100 dark:hover:bg-white/10 text-xs font-medium text-zinc-900 dark:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
              <button
                type="button"
                onClick={handleReconnectAll}
                disabled={busyAction === 'reconnect-all'}
                className="px-4 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white disabled:opacity-40 text-xs font-semibold text-white dark:text-zinc-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {busyAction === 'reconnect-all' ? 'Reconnecting...' : 'Reconnect All Paired'}
              </button>
            </div>
          </div>

          {overviewError && (
            <div className="px-6 py-2.5 text-xs bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-b border-zinc-200 dark:border-white/10">
              {overviewError}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-white/10 text-xs text-zinc-500 dark:text-zinc-400 bg-zinc-50 dark:bg-[#0B0C10]">
                  <th className="py-3 px-5 font-semibold">WhatsApp Number</th>
                  <th className="py-3 px-4 font-semibold">Role</th>
                  <th className="py-3 px-4 font-semibold">Connection</th>
                  <th className="py-3 px-4 font-semibold">Bot &amp; Prefix</th>
                  <th className="py-3 px-4 font-semibold text-right">Cmds / AI</th>
                  <th className="py-3 px-5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-white/10">
                {(overview?.sessions ?? []).map((row) => {
                  const statusText = row.connected
                    ? 'Connected'
                    : row.linked
                    ? 'Paired · Offline'
                    : 'Unpaired';
                  const statusClass = row.connected
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : row.linked
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-zinc-400 dark:text-zinc-500';
                  const isSelf = row.number === me.number;
                  return (
                    <tr key={row.number} className="hover:bg-zinc-50 dark:hover:bg-white/[0.03] transition-colors">
                      <td className="py-3.5 px-5 font-mono text-xs text-zinc-950 dark:text-white tabular-nums">
                        +{row.number}
                        {isSelf && <span className="ml-2 text-emerald-600 dark:text-emerald-400 font-sans">(you)</span>}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium text-zinc-900 dark:text-zinc-200 capitalize">
                        {row.role}
                      </td>
                      <td className={`py-3.5 px-4 text-xs font-semibold ${statusClass}`}>{statusText}</td>
                      <td className="py-3.5 px-4 text-xs text-zinc-900 dark:text-zinc-200">
                        {row.botName}{' '}
                        <span className="font-mono text-zinc-500 dark:text-zinc-400">({row.prefix || '.'})</span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-zinc-600 dark:text-zinc-400 text-right tabular-nums">
                        {row.commandsHandled} / {row.aiReplies}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-2">
                          {row.linked && (
                            <button
                              type="button"
                              onClick={() => void handleSessionAction(row.number, 'reconnect')}
                              disabled={busyAction !== null}
                              className="px-2.5 py-1 rounded-md border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:bg-zinc-100 dark:hover:bg-white/10 text-xs text-zinc-900 dark:text-zinc-100 transition-colors whitespace-nowrap cursor-pointer"
                            >
                              Reconnect
                            </button>
                          )}
                          {row.linked && (
                            <button
                              type="button"
                              onClick={() => void handleSessionAction(row.number, 'unlink')}
                              disabled={busyAction !== null}
                              onMouseLeave={() => setConfirmUnlink(null)}
                              className={`px-2.5 py-1 rounded-md border text-xs transition-colors whitespace-nowrap cursor-pointer ${
                                confirmUnlink === row.number
                                  ? 'border-rose-500 bg-rose-600 text-white'
                                  : 'border-zinc-300 dark:border-white/15 bg-white dark:bg-[#111318] hover:border-rose-500 text-zinc-600 dark:text-zinc-300 hover:text-rose-600 dark:hover:text-rose-300'
                              }`}
                            >
                              {confirmUnlink === row.number ? 'Confirm Unlink' : 'Unlink'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {(overview?.sessions.length ?? 0) === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                      No accounts or paired sessions found yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ─── SECTION 3: COMMAND & SYSTEM DIAGNOSTICS ─────────────────────────── */}
      {section === 'diagnostics' && (
        <div className="rounded-xl studio-panel overflow-hidden">
          <div className="px-6 py-4 border-b border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#0B0C10] flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                Bot Command &amp; Function Verification
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Verify all catalog commands, menu assets, utilities, DNS stack, session store, and Gemini AI readiness.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={testAi}
                  onChange={(e) => setTestAi(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600 rounded"
                />
                Include live Gemini AI test
              </label>
              <button
                type="button"
                onClick={handleRunDiagnostics}
                disabled={diagBusy}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white disabled:opacity-40 text-xs font-semibold text-white dark:text-zinc-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {diagBusy ? 'Running Checks...' : 'Run Full Diagnostics'}
              </button>
            </div>
          </div>

          {diagError && (
            <div className="px-6 py-2.5 text-xs bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-b border-zinc-200 dark:border-white/10">
              {diagError}
            </div>
          )}

          {!diagnostics ? (
            <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Click <span className="text-zinc-950 dark:text-white font-semibold">Run Full Diagnostics</span> to confirm every command handler and bot function is operational.
            </div>
          ) : (
            <div>
              <div className="px-6 py-3 bg-zinc-50 dark:bg-[#0B0C10] border-b border-zinc-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={diagnostics.ok ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-amber-600 dark:text-amber-400 font-semibold'}>
                  {diagnostics.ok ? 'All diagnostic checks passed' : 'One or more checks reported a warning'}
                </span>
                <span className="font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
                  {diagnostics.totalCommands} commands + {diagnostics.totalAliases} aliases · Checked{' '}
                  {new Date(diagnostics.checkedAt).toLocaleTimeString()}
                </span>
              </div>
              <div className="divide-y divide-zinc-200 dark:divide-white/10">
                {diagnostics.checks.map((check) => (
                  <div key={check.name} className="px-6 py-4 flex items-start gap-3 hover:bg-zinc-50 dark:hover:bg-white/[0.02] transition-colors">
                    {check.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-500 mt-0.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-950 dark:text-white">{check.name}</div>
                      <div className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 leading-relaxed">{check.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
