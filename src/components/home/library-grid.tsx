import { Link } from '@tanstack/react-router'
import { MessageSquare, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  clearLibrary,
  relativeTime,
  removeFromLibrary,
  restoreLibrary,
  type LibraryEntry,
} from '@/lib/library'
import { faviconFor, PLATFORMS, toReaderParams } from '@/lib/platform'
import { dropCachedResult } from '@/lib/conversion'
import { deleteShareConversationCacheEntry } from '@/lib/share-cache'
import { useAppShell } from '@/components/app/app-shell'

function displayUrl(url: string): string {
  try {
    const parsed = new URL(url)
    return `${parsed.hostname.replace(/^www\./, '')}${parsed.pathname}`
  } catch {
    return url
  }
}

export function LibraryGrid({ entries }: { entries: LibraryEntry[] }) {
  const { toast } = useAppShell()

  function handleRemove(e: React.MouseEvent, url: string) {
    e.preventDefault()
    e.stopPropagation()
    const removed = removeFromLibrary(url)
    dropCachedResult(url)
    deleteShareConversationCacheEntry(url)
    if (removed) {
      toast('Removed from library', {
        kind: 'info',
        action: {
          label: 'Undo',
          run: () => restoreLibrary([removed]),
        },
      })
    }
  }

  function handleClearAll() {
    const previous = clearLibrary()
    previous.forEach((entry) => {
      dropCachedResult(entry.url)
      deleteShareConversationCacheEntry(entry.url)
    })
    if (previous.length > 0) {
      toast(`Cleared ${previous.length} item${previous.length === 1 ? '' : 's'}`, {
        kind: 'info',
        action: {
          label: 'Undo',
          run: () => restoreLibrary(previous),
        },
      })
    }
  }

  const entriesWithTargets = entries.flatMap((entry) => {
    const target = toReaderParams(entry.url)
    return target ? [{ entry, target }] : []
  })

  if (entriesWithTargets.length === 0) {
    return null
  }

  return (
    <section aria-label="Library" className="mx-auto w-full max-w-4xl">
      <div className="mb-3 flex items-center justify-between px-0.5">
        <div className="flex items-center gap-2">
          <h2 className="font-mono text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-ink-soft">
            Library
          </h2>
          <span className="font-mono text-[0.65rem] text-ink-soft/70 tabular-nums">
            {entriesWithTargets.length}
          </span>
        </div>
        <button
          type="button"
          onClick={handleClearAll}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-ink-soft transition-colors hover:bg-paper-inset hover:text-ink"
        >
          <Trash2 className="h-3 w-3" aria-hidden="true" />
          <span>Clear all</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {entriesWithTargets.map(({ entry, target }) => {
          const platform = entry.platform ? PLATFORMS[entry.platform] : target.platform
          const title = entry.title.trim() || displayUrl(entry.url)
          const shortPath = `/${target.tool}/${target.id}`

          return (
            <Link
              key={entry.url}
              to="/$tool/$id"
              params={{ tool: target.tool, id: target.id }}
              className="group relative flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-line bg-paper-elevated p-4 text-left shadow-2xs transition-[transform,border-color,box-shadow,background-color] duration-150 ease-snappy hover:-translate-y-0.5 hover:border-line-strong hover:bg-paper-raised hover:shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <div className="flex items-center justify-between gap-2">
                {platform ? (
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[0.62rem] font-semibold uppercase tracking-wider',
                      platform.chip,
                    )}
                  >
                    <img
                      src={faviconFor(platform.domain)}
                      alt=""
                      className="h-3 w-3 rounded-xs"
                      loading="lazy"
                    />
                    {platform.name}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-md border border-line bg-paper-inset px-2 py-0.5 font-mono text-[0.62rem] font-semibold uppercase tracking-wider text-ink-soft">
                    Share link
                  </span>
                )}

                <button
                  type="button"
                  aria-label={`Remove ${title} from library`}
                  onClick={(e) => handleRemove(e, entry.url)}
                  className="grid h-6 w-6 place-items-center rounded-md text-ink-soft opacity-70 transition-[opacity,background-color,color] hover:bg-paper-inset hover:text-ink sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="min-w-0">
                <p className="line-clamp-2 text-[0.9rem] font-semibold leading-snug text-ink">
                  {title}
                </p>
                {entry.title.trim() ? (
                  <p className="mt-1 truncate font-mono text-[0.68rem] text-ink-soft">
                    {shortPath}
                  </p>
                ) : null}
              </div>

              <div className="flex items-center gap-2 text-[0.72rem] text-ink-soft">
                {entry.messageCount > 0 ? (
                  <>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <MessageSquare className="h-3 w-3" aria-hidden="true" />
                      {entry.messageCount} msg{entry.messageCount === 1 ? '' : 's'}
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                ) : null}
                <span>{relativeTime(entry.savedAt)}</span>
              </div>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
