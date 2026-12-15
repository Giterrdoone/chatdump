import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowRight,
  Command as CommandIcon,
  FileText,
  Link2,
  Settings,
  TriangleAlert,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  checkShareLink,
  detectPlatform,
  faviconFor,
  findShareLinkInText,
  PLATFORM_LIST,
  toReaderParams,
} from '@/lib/platform'
import { useLibrary } from '@/lib/library'
import { isTypingTarget, useAppShell, useCommands } from '@/components/app/app-shell'
import { Kbd } from '@/components/app/menu'
import { LibraryGrid } from '@/components/home/library-grid'

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): { err?: string; u?: string } => {
    const out: { err?: string; u?: string } = {}
    if (typeof search.err === 'string') out.err = search.err
    if (typeof search.u === 'string') out.u = search.u
    return out
  },
  component: HomePage,
})

function HomePage() {
  const navigate = useNavigate()
  const search = Route.useSearch()
  const library = useLibrary()
  const { openSettings, openPalette } = useAppShell()

  const [input, setInput] = useState(search.u ?? '')
  const [error, setError] = useState<string | null>(search.err ?? null)
  const [isDragging, setIsDragging] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (search.u) setInput(search.u)
    if (search.err) setError(search.err)
  }, [search.u, search.err])

  const detected = useMemo(() => detectPlatform(input), [input])

  const openUrl = useCallback(
    (raw: string) => {
      const check = checkShareLink(raw)
      if (!check.ok) {
        if (check.reason === 'empty') {
          setError('Paste a public share link to get started.')
        } else if (check.reason === 'invalid') {
          setError("That doesn't look like a valid URL.")
        } else {
          setError(
            "That link isn't supported yet. Try a ChatGPT, Claude, Gemini, Grok, or Meta AI share link.",
          )
        }
        return
      }
      setError(null)
      void navigate({
        to: '/$tool/$id',
        params: { tool: check.tool, id: check.id },
      })
    },
    [navigate],
  )

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    openUrl(input)
  }

  function handleInputPaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData('text')
    const found = findShareLinkInText(text)
    if (found) {
      e.preventDefault()
      setInput(found.url)
      void navigate({ to: '/$tool/$id', params: { tool: found.tool, id: found.id } })
    }
  }

  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      if (isTypingTarget(e.target)) return
      const text = e.clipboardData?.getData('text') ?? ''
      const found = findShareLinkInText(text)
      if (found) {
        e.preventDefault()
        setInput(found.url)
        void navigate({ to: '/$tool/$id', params: { tool: found.tool, id: found.id } })
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingTarget(e.target)) {
        e.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
      }
    }
    window.addEventListener('paste', onPaste)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('paste', onPaste)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [navigate])

  const homeCommands = useMemo(
    () => [
      {
        id: 'home:focus',
        label: 'Paste a new share link',
        group: 'Actions',
        icon: <Link2 />,
        hint: '/',
        run: () => {
          inputRef.current?.focus()
          inputRef.current?.select()
        },
      },
      {
        id: 'home:settings',
        label: 'Keys & models',
        group: 'Settings',
        icon: <Settings />,
        keywords: 'api key gemini openai anthropic ollama',
        run: () => openSettings('summary'),
      },
      ...library.slice(0, 8).map((entry) => {
        const target = toReaderParams(entry.url)
        return {
          id: `library:${entry.url}`,
          label: entry.title.trim() || entry.url,
          group: 'Library',
          icon: <FileText />,
          keywords: `${entry.platform ?? ''} ${entry.url}`,
          run: () => {
            if (target) {
              void navigate({ to: '/$tool/$id', params: { tool: target.tool, id: target.id } })
            } else {
              void navigate({ to: '/view', search: { u: entry.url } })
            }
          },
        }
      }),
    ],
    [library, navigate, openSettings],
  )
  useCommands('home', homeCommands)

  return (
    <div
      className="flex min-h-[100dvh] flex-col"
      onDragOver={(e) => {
        e.preventDefault()
        setIsDragging(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
        setIsDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setIsDragging(false)
        const text =
          e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')
        const found = findShareLinkInText(text)
        if (found) {
          setInput(found.url)
          void navigate({ to: '/$tool/$id', params: { tool: found.tool, id: found.id } })
        } else if (text.trim()) {
          setInput(text.trim())
          setError("That dropped link isn't a supported AI share link.")
        }
      }}
    >
      {/* Top bar */}
      <header className="sticky top-0 z-30 border-b border-line bg-paper/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link
            to="/"
            className="flex items-center gap-2.5 rounded-lg py-1 pr-2 transition-opacity hover:opacity-80"
          >
            <span className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-paper-elevated shadow-2xs">
              <img src="/logo-mark.svg" alt="" className="h-4.5 w-4.5 object-contain" />
            </span>
            <span className="font-mono text-[0.82rem] font-bold uppercase tracking-[0.12em] text-ink">
              chatdump
            </span>
          </Link>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={openPalette}
              aria-label="Open command palette"
              className="inline-flex h-8 items-center gap-2 rounded-lg border border-line bg-paper-elevated px-2.5 text-xs font-medium text-ink-soft transition-colors hover:border-line-strong hover:bg-paper-raised hover:text-ink"
            >
              <CommandIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Commands</span>
              <Kbd>⌘K</Kbd>
            </button>
            <button
              type="button"
              onClick={() => openSettings('summary')}
              aria-label="Keys and models settings"
              title="Keys & models"
              className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-paper-elevated text-ink-soft transition-colors hover:border-line-strong hover:bg-paper-raised hover:text-ink"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-12 px-4 py-12 sm:px-6 sm:py-16">
        <section className="mx-auto flex w-full max-w-2xl flex-col items-center text-center">
          <h1 className="text-[clamp(2rem,5vw,3.1rem)] font-extrabold leading-[1.08] tracking-tight text-ink">
            Read any AI chat as clean{' '}
            <span className="text-accent">Markdown</span>.
          </h1>
          <p className="mt-3 max-w-lg text-[0.95rem] leading-relaxed text-ink-muted">
            Paste a public share link anywhere on this page to read, summarize,
            export, or continue it in another model.
          </p>

          <form onSubmit={handleSubmit} className="mt-7 w-full">
            <div
              className={cn(
                'flex items-center gap-2.5 rounded-2xl border bg-paper-inset p-2 pl-4 shadow-2xs transition-[border-color,box-shadow,background-color] duration-150 ease-snappy focus-within:border-accent focus-within:bg-paper-raised focus-within:ring-4 focus-within:ring-accent/15 focus-within:shadow-[0_16px_40px_-20px_rgba(79,70,229,0.4)]',
                isDragging
                  ? 'border-accent bg-accent/[0.04] ring-4 ring-accent/15'
                  : error
                    ? 'border-rose-500/50'
                    : 'border-line-strong',
              )}
            >
              <Link2 className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
              <input
                ref={inputRef}
                autoFocus
                autoComplete="off"
                inputMode="url"
                name="url"
                type="text"
                value={input}
                onPaste={handleInputPaste}
                onChange={(e) => {
                  setInput(e.target.value)
                  if (error) setError(null)
                }}
                placeholder="Paste a share link…"
                aria-label="Public AI share link"
                className="min-w-0 flex-1 bg-transparent py-2 font-mono text-[0.88rem] text-ink outline-none placeholder:text-ink-soft"
              />

              {detected ? (
                <span
                  className={cn(
                    'hidden shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[0.65rem] font-semibold uppercase sm:inline-flex',
                    detected.chip,
                  )}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  {detected.name}
                </span>
              ) : null}

              <Button
                type="submit"
                variant="primary"
                disabled={!input.trim()}
                className="h-10 rounded-xl px-4 text-xs"
              >
                <span>Open</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>

            {error ? (
              <div
                role="alert"
                className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/8 px-3.5 py-2.5 text-left text-xs text-rose-700 dark:text-rose-300"
              >
                <div className="flex items-start gap-2">
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="leading-relaxed">{error}</span>
                </div>
                {input.trim() && checkShareLink(input).ok ? (
                  <button
                    type="button"
                    onClick={() => openUrl(input)}
                    className="shrink-0 rounded-md border border-rose-500/30 bg-paper-solid px-2.5 py-1 font-medium text-ink transition-colors hover:bg-paper-solid-inset"
                  >
                    Retry
                  </button>
                ) : null}
              </div>
            ) : null}
          </form>

          {/* Supported platform strip */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
            {PLATFORM_LIST.map((p) => (
              <span
                key={p.id}
                className="inline-flex items-center gap-1.5 text-xs text-ink-soft"
              >
                <img
                  src={faviconFor(p.domain)}
                  alt=""
                  className="h-3.5 w-3.5 rounded-xs opacity-80"
                  loading="lazy"
                />
                <span>{p.name}</span>
              </span>
            ))}
          </div>
        </section>

        <LibraryGrid entries={library} />
      </main>

      <footer className="border-t border-line py-4 text-center text-[0.75rem] text-ink-soft">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4">
          <span>No accounts</span>
          <span aria-hidden="true">·</span>
          <span>Keys stay in your browser</span>
          <span aria-hidden="true">·</span>
          <span>
            Shortcuts:{' '}
            <code className="font-mono text-[0.7rem] text-ink-muted">
              /{'{tool}'}/{'{id}'}
            </code>{' '}
            or{' '}
            <code className="font-mono text-[0.7rem] text-ink-muted">
              /&lt;share-url&gt;
            </code>
          </span>
        </div>
      </footer>
    </div>
  )
}
