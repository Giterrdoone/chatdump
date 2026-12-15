import { useEffect, useRef, useState } from 'react'
import { MessageSquare, Sparkles, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SummaryTab } from './summary-tab'
import { ChatTab, type ContinuationMessage } from './chat-tab'

export type CompanionTab = 'summary' | 'chat'

const MIN_WIDTH = 320
const MAX_WIDTH = 620
const DEFAULT_WIDTH = 380

export function CompanionPanel({
  open,
  tab,
  onTabChange,
  onClose,
  markdown,
  selectionCount,
  draftRequest,
  onClearDraft,
  onMessagesChange,
}: {
  open: boolean
  tab: CompanionTab
  onTabChange: (tab: CompanionTab) => void
  onClose: () => void
  markdown: string
  selectionCount: number
  draftRequest: { id: number; text: string } | null
  onClearDraft: () => void
  onMessagesChange?: (messages: ContinuationMessage[]) => void
}) {
  const [width, setWidth] = useState(DEFAULT_WIDTH)
  const dragging = useRef(false)

  useEffect(() => {
    function onMove(e: MouseEvent) {
      if (!dragging.current) return
      const next = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - e.clientX))
      setWidth(next)
    }
    function onUp() {
      if (dragging.current) {
        dragging.current = false
        document.body.style.userSelect = ''
        document.body.style.cursor = ''
      }
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  // Close mobile sheet on Escape.
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && window.innerWidth < 1024) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const header = (
    <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
      <div
        role="tablist"
        aria-label="Companion panel"
        className="grid grid-cols-2 rounded-lg border border-line bg-paper-inset p-0.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'summary'}
          onClick={() => onTabChange('summary')}
          className={cn(
            'inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium transition-[background-color,color,box-shadow]',
            tab === 'summary'
              ? 'bg-paper-solid text-ink shadow-2xs'
              : 'text-ink-soft hover:text-ink',
          )}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Summary</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'chat'}
          onClick={() => onTabChange('chat')}
          className={cn(
            'inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium transition-[background-color,color,box-shadow]',
            tab === 'chat'
              ? 'bg-paper-solid text-ink shadow-2xs'
              : 'text-ink-soft hover:text-ink',
          )}
        >
          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Chat</span>
        </button>
      </div>

      <button
        type="button"
        onClick={onClose}
        aria-label="Close companion panel"
        className="grid h-7 w-7 place-items-center rounded-lg text-ink-soft transition-colors hover:bg-paper-solid-inset hover:text-ink"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  )

  const body = (
    <>
      <div className={cn('flex flex-1 flex-col overflow-hidden', tab !== 'summary' && 'hidden')}>
        <SummaryTab markdown={markdown} active={open && tab === 'summary'} />
      </div>
      <div className={cn('flex flex-1 flex-col overflow-hidden', tab !== 'chat' && 'hidden')}>
        <ChatTab
          markdown={markdown}
          selectionCount={selectionCount}
          draftRequest={draftRequest}
          onClearDraft={onClearDraft}
          onMessagesChange={onMessagesChange}
        />
      </div>
    </>
  )

  return (
    <>
      {/* Desktop resizable right rail */}
      <aside
        aria-label="Summary and Chat"
        style={{ width }}
        className="relative hidden shrink-0 flex-col border-l border-line bg-paper-solid-elevated lg:flex"
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize companion panel"
          onMouseDown={() => {
            dragging.current = true
            document.body.style.userSelect = 'none'
            document.body.style.cursor = 'col-resize'
          }}
          className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize hover:bg-accent/25"
        />
        {header}
        {body}
      </aside>

      {/* Mobile / tablet bottom sheet */}
      <div className="fixed inset-0 z-50 flex flex-col justify-end lg:hidden">
        <div
          aria-hidden="true"
          onClick={onClose}
          className="absolute inset-0 bg-neutral-950/35 backdrop-blur-[2px]"
        />
        <section
          role="dialog"
          aria-modal="true"
          aria-label="Summary and Chat"
          className="relative flex h-[78dvh] flex-col overflow-hidden rounded-t-2xl border-t border-line bg-paper-solid-elevated shadow-[0_-16px_48px_-16px_rgba(15,17,30,0.45)] animate-slide-up"
        >
          <div className="flex justify-center pt-2">
            <span className="h-1 w-10 rounded-full bg-line-strong" />
          </div>
          {header}
          {body}
        </section>
      </div>
    </>
  )
}
