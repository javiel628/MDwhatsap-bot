import { useMemo, useState } from 'react';
import { Check, Copy, Search } from 'lucide-react';
import type { CommandCategory } from '../../server/types';
import { TerminalSvg, TypingSvg } from './SmileyBrand';

interface CommandCatalogProps {
  categories: CommandCategory[];
  prefix: string;
}

export function CommandCatalog({ categories, prefix }: CommandCatalogProps) {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [copiedCmd, setCopiedCmd] = useState('');

  const allCommands = useMemo(
    () =>
      categories.flatMap((cat) =>
        cat.commands.map((cmd) => ({
          ...cmd,
          categoryId: cat.id,
          categoryTitle: cat.title,
        }))
      ),
    [categories]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allCommands.filter((cmd) => {
      if (selectedCategory !== 'all' && cmd.categoryId !== selectedCategory) return false;
      if (!q) return true;
      return (
        cmd.name.toLowerCase().includes(q) ||
        cmd.description.toLowerCase().includes(q) ||
        (cmd.aliases ?? []).some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [allCommands, query, selectedCategory]);

  async function copyUsage(usage: string, name: string) {
    const formatted = usage.startsWith('.') ? `${prefix}${usage.slice(1)}` : usage;
    await navigator.clipboard.writeText(formatted).catch(() => {});
    setCopiedCmd(name);
    setTimeout(() => setCopiedCmd(''), 1500);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-white/10">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-lg studio-panel flex items-center justify-center shrink-0">
            <TerminalSvg size={22} />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-zinc-950 dark:text-white">Command Catalog</h1>
            <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-400">
              <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {allCommands.length}
              </span>{' '}
              built-in WhatsApp commands across {categories.length} modules.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
          <div className="w-full sm:w-80">
            <TypingSvg
              width={360}
              height={36}
              lines={[
                `${prefix}menu · Interactive category menu`,
                `${prefix}ai Explain multi-device sync`,
                `${prefix}vv · Reveal view-once media`,
                `${prefix}dns cloudflare.com`,
              ]}
            />
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search command or description..."
              className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-white dark:bg-[#111318] border border-zinc-300 dark:border-white/15 text-sm text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#0F1116] border border-zinc-200 dark:border-white/10 w-fit">
        <button
          type="button"
          onClick={() => setSelectedCategory('all')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
            selectedCategory === 'all'
              ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
          }`}
        >
          All ({allCommands.length})
        </button>
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setSelectedCategory(cat.id)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
              selectedCategory === cat.id
                ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
            }`}
          >
            {cat.title} ({cat.commands.length})
          </button>
        ))}
      </div>

      <div className="rounded-xl studio-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#0B0C10] text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                <th className="py-3 px-5">Command</th>
                <th className="py-3 px-4">Usage</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Access</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-white/10 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                    No commands matched "{query}".
                  </td>
                </tr>
              ) : (
                filtered.map((cmd) => {
                  const formattedUsage = cmd.usage.startsWith('.')
                    ? `${prefix}${cmd.usage.slice(1)}`
                    : cmd.usage;
                  return (
                    <tr key={cmd.name} className="hover:bg-zinc-50 dark:hover:bg-white/[0.03] transition-colors">
                      <td className="py-3 px-5 font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        {prefix}{cmd.name}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-zinc-950 dark:text-white whitespace-nowrap">
                        {formattedUsage}
                      </td>
                      <td className="py-3 px-4 text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                        {cmd.categoryTitle}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                        {cmd.access}
                      </td>
                      <td className="py-3 px-4 text-xs text-zinc-600 dark:text-zinc-400 min-w-[240px]">
                        {cmd.description}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => copyUsage(cmd.usage, cmd.name)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-zinc-300 dark:border-white/15 hover:bg-zinc-100 dark:hover:bg-white/10 text-xs font-medium text-zinc-900 dark:text-zinc-100 transition-colors cursor-pointer"
                        >
                          {copiedCmd === cmd.name ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Copy
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
