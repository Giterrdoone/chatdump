import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Kbd } from './menu'

export interface Command {
  id: string
  label: string
  group: string
  icon?: ReactNode
  hint?: string
  keywords?: string
  run: () => void
}

function matches(cmd: Command, query: string): boolean {
  if (!query) return true
  const hay = `${cmd.label} ${cmd.group} ${cmd.keywords ?? ''}`.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((tok) => hay.includes(tok))
}

export function CommandPalette({
  open,
  onOpenChange,
  commands,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  commands: Command[]
}) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
    }
  }, [open])

  const filtered = useMemo(() => commands.filter((c) => matches(c, query)), [commands, query])

  const groups = useMemo(() => {
    const out: { name: string; items: { cmd: Command; flatIndex: number }[] }[] = []
    filtered.forEach((cmd, flatIndex) => {
      let g = out.find((x) => x.name === cmd.group)
      if (!g) {
        g = { name: cmd.group, items: [] }
        out.push(g)
      }
      g.items.push({ cmd, flatIndex })
    })
    return out
  }, [filtered])

  // Groups are re-ordered for display, so map display order → flat index.
  const displayOrder = useMemo(() => groups.flatMap((g) => g.items.map((i) => i.flatIndex)), [groups])

  useEffect(() => setActive(0), [query])

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-cmd-index="${displayOrder[active]}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [active, displayOrder])

  function run(cmd: Command | undefined) {
    if (!cmd) return
    onOpenChange(false)
    // Let the dialog close (and restore focus) before running.
    window.setTimeout(() => cmd.run(), 0)
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(displayOrder.length - 1, a + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(0, a - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(filtered[displayOrder[active]!])
    }
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-[80] bg-neutral-950/30 backdrop-blur-[2px] transition-opacity duration-150 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0" />
        <DialogPrimitive.Popup
          aria-label="Command palette"
          className="fixed left-1/2 top-[12vh] z-[81] w-[min(36rem,calc(100vw-1.5rem))] -translate-x-1/2 overflow-hidden rounded-2xl border border-line bg-paper-solid shadow-[0_24px_64px_-16px_rgba(15,17,30,0.45)] outline-none transition-[opacity,transform] duration-150 ease-snappy data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0 data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0"
        >
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Type a command or search…"
              aria-label="Search commands"
              className="h-13 min-w-0 flex-1 bg-transparent py-4 text-[0.95rem] text-ink outline-none placeholder:text-ink-soft"
            />
            <Kbd>esc</Kbd>
          </div>
          <div ref={listRef} role="listbox" className="max-h-[min(60vh,26rem)] overflow-y-auto p-2">
            {groups.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-ink-soft">No matching commands.</p>
            ) : (
              groups.map((g) => (
                <div key={g.name} className="pb-1">
                  <div className="px-2.5 pb-1 pt-2 font-mono text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-ink-soft">
                    {g.name}
                  </div>
                  {g.items.map(({ cmd, flatIndex }) => {
                    const isActive = displayOrder[active] === flatIndex
                    return (
                      <div
                        key={cmd.id}
                        role="option"
                        aria-selected={isActive}
                        data-cmd-index={flatIndex}
                        onMouseMove={() => setActive(displayOrder.indexOf(flatIndex))}
                        onClick={() => run(cmd)}
                        className={cn(
                          'flex cursor-default items-center gap-3 rounded-lg px-2.5 py-2 text-sm',
                          isActive ? 'bg-accent/10 text-ink' : 'text-ink-muted',
                        )}
                      >
                        <span className="grid h-5 w-5 shrink-0 place-items-center text-ink-soft [&_svg]:h-4 [&_svg]:w-4">
                          {cmd.icon}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium">{cmd.label}</span>
                        {cmd.hint ? <Kbd>{cmd.hint}</Kbd> : null}
                      </div>
                    )
                  })}
                </div>
              ))
            )}
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
