import { Code, Eye, ListTree } from 'lucide-react'
import { cn } from '@/lib/utils'
import { snippet, type TranscriptMessage } from '@/lib/transcript'
import { Kbd } from '@/components/app/menu'

interface OutlineRailProps {
  messages: TranscriptMessage[]
  activeTurnIndex: number | null
  viewMode: 'preview' | 'source'
  onViewModeChange: (mode: 'preview' | 'source') => void
  onJumpToTurn: (index: number) => void
}

export function OutlineRail({
  messages,
  activeTurnIndex,
  viewMode,
  onViewModeChange,
  onJumpToTurn,
}: OutlineRailProps) {
  const prompts = messages.filter((m) => m.role === 'user')

  return (
    <aside
      aria-label="Conversation outline"
      className="hidden w-60 shrink-0 flex-col border-r border-line bg-paper-elevated/50 lg:flex"
    >
      <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
        <span className="inline-flex items-center gap-1.5 font-mono text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-ink-soft">
          <ListTree className="h-3.5 w-3.5" aria-hidden="true" />
          Outline
        </span>
        <span className="font-mono text-[0.65rem] text-ink-soft tabular-nums">
          {prompts.length}
        </span>
      </div>

      <nav className="flex-1 overflow-y-auto p-2">
        {prompts.length === 0 ? (
          <p className="px-2 py-4 text-xs text-ink-soft">No user turns detected.</p>
        ) : (
          <ul className="grid gap-0.5">
            {prompts.map((msg, i) => {
              // Highlight this prompt if activeTurnIndex is this prompt or the assistant reply right after it
              const nextPrompt = prompts[i + 1]
              const isActive =
                activeTurnIndex !== null &&
                activeTurnIndex >= msg.index &&
                (!nextPrompt || activeTurnIndex < nextPrompt.index)

              return (
                <li key={msg.index}>
                  <button
                    type="button"
                    onClick={() => onJumpToTurn(msg.index)}
                    className={cn(
                      'group flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-left text-[0.78rem] leading-snug transition-colors',
                      isActive
                        ? 'bg-accent/10 font-medium text-ink'
                        : 'text-ink-muted hover:bg-paper-inset hover:text-ink',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full transition-colors',
                        isActive ? 'bg-accent' : 'bg-ink-soft/40 group-hover:bg-ink-soft',
                      )}
                    />
                    <span className="line-clamp-2 min-w-0 flex-1">
                      {snippet(msg.content, 64) || `Turn ${i + 1}`}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </nav>

      {/* Preview / Source toggle */}
      <div className="border-t border-line p-2.5">
        <div
          role="group"
          aria-label="View mode"
          className="grid grid-cols-2 rounded-lg border border-line bg-paper-inset p-0.5"
        >
          <button
            type="button"
            onClick={() => onViewModeChange('preview')}
            aria-pressed={viewMode === 'preview'}
            className={cn(
              'inline-flex h-7 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-[background-color,color,box-shadow]',
              viewMode === 'preview'
                ? 'bg-paper-solid text-ink shadow-2xs'
                : 'text-ink-soft hover:text-ink',
            )}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Preview</span>
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('source')}
            aria-pressed={viewMode === 'source'}
            className={cn(
              'inline-flex h-7 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-[background-color,color,box-shadow]',
              viewMode === 'source'
                ? 'bg-paper-solid text-ink shadow-2xs'
                : 'text-ink-soft hover:text-ink',
            )}
          >
            <Code className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Source</span>
          </button>
        </div>
        <div className="mt-1.5 flex items-center justify-between px-1 text-[0.68rem] text-ink-soft">
          <span>Toggle view</span>
          <Kbd>S</Kbd>
        </div>
      </div>
    </aside>
  )
}
