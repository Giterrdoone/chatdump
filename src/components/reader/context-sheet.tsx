import { useEffect, useState } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { Check, Copy, ExternalLink, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { faviconFor } from '@/lib/platform'
import {
  copyText,
  MAX_PROMPT_URL_CHARS,
  WEB_APP_TARGETS,
  webAppUrl,
  type WebAppTarget,
} from '@/lib/transcript'
import { useAppShell } from '@/components/app/app-shell'

export function ContextSheet({
  open,
  onOpenChange,
  initialContext,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialContext: string
}) {
  const { toast } = useAppShell()
  const [text, setText] = useState(initialContext)
  const [edited, setEdited] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (open) {
      setText(initialContext)
      setEdited(false)
    }
  }, [open, initialContext])

  async function handleCopyOnly() {
    const ok = await copyText(text)
    if (ok) {
      setCopied(true)
      toast('Context copied to clipboard')
      window.setTimeout(() => setCopied(false), 1600)
    }
  }

  async function handleLaunch(target: WebAppTarget) {
    await copyText(text)
    const url = webAppUrl(target, text)
    window.open(url, '_blank', 'noopener,noreferrer')
    toast(
      text.length > MAX_PROMPT_URL_CHARS
        ? `Copied to clipboard — paste into ${target.name}`
        : `Copied & opened in ${target.name}`,
    )
    onOpenChange(false)
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-[80] bg-neutral-950/30 backdrop-blur-[2px] transition-opacity duration-150 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0" />
        <DialogPrimitive.Popup className="fixed left-1/2 top-1/2 z-[81] flex max-h-[85vh] w-[min(40rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-paper-solid shadow-[0_24px_64px_-16px_rgba(15,17,30,0.45)] outline-none transition-[opacity,transform] duration-150 ease-snappy data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0 data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <div>
              <DialogPrimitive.Title className="text-[0.95rem] font-semibold text-ink">
                Review context before continuing
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-xs text-ink-soft">
                Edit or trim the Markdown below, then launch any AI chat.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              aria-label="Close context review"
              className="grid h-8 w-8 place-items-center rounded-lg text-ink-soft hover:bg-paper-solid-inset hover:text-ink"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-5">
            <div className="flex items-center justify-between text-xs text-ink-soft">
              <span className="font-mono tabular-nums">
                {text.length.toLocaleString()} chars
                {text.length > MAX_PROMPT_URL_CHARS
                  ? ' · copied to clipboard (too long for URL prefill)'
                  : ''}
              </span>
              {edited ? (
                <button
                  type="button"
                  onClick={() => {
                    setText(initialContext)
                    setEdited(false)
                  }}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-ink-soft hover:bg-paper-solid-inset hover:text-ink"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reset
                </button>
              ) : null}
            </div>

            <textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setEdited(true)
              }}
              rows={12}
              spellCheck={false}
              aria-label="Conversation context Markdown"
              className="min-h-[14rem] w-full flex-1 resize-y rounded-xl border border-line-strong bg-paper-solid-inset p-3.5 font-mono text-[0.76rem] leading-relaxed text-ink outline-none focus:border-accent focus:ring-3 focus:ring-accent/15"
            />

            <div>
              <p className="mb-2 font-mono text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-ink-soft">
                Copy & open in
              </p>
              <div className="flex flex-wrap gap-2">
                {WEB_APP_TARGETS.map((target) => (
                  <button
                    key={target.id}
                    type="button"
                    onClick={() => void handleLaunch(target)}
                    className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-paper-solid px-3 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-paper-solid-inset"
                  >
                    <img
                      src={faviconFor(target.domain)}
                      alt=""
                      className="h-3.5 w-3.5 rounded-xs"
                    />
                    <span>{target.name}</span>
                    <ExternalLink className="h-3 w-3 text-ink-soft" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-line bg-paper-solid-elevated px-5 py-3">
            <Button variant="secondary-outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={() => void handleCopyOnly()}>
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy context
                </>
              )}
            </Button>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
