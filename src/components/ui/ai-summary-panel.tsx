import { useCallback, useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { Check, Copy, Loader2, RefreshCw, Sparkles, X } from 'lucide-react'
import { Button } from './button'
import { cn } from '../../lib/cn'
import {
  buildSummaryCacheKey,
  DEFAULT_SUMMARY_MODEL,
  GEMINI_SUMMARY_MODELS,
  type GeminiSummaryModel,
  type SummaryStyle,
} from '../../lib/summarize'

const GEMINI_KEY_STORAGE = 'chatdump.gemini-key.v1'
const SUMMARY_CACHE_STORAGE = 'chatdump.ai-summaries.v1'
const MAX_CLIENT_CACHED_SUMMARIES = 30

interface ClientCachedSummary {
  summary: string
  model: string
}

function readClientSummaryCache(): Record<string, ClientCachedSummary> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.sessionStorage.getItem(SUMMARY_CACHE_STORAGE)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function getClientCachedSummary(
  markdown: string,
  model: string,
  style: SummaryStyle,
): ClientCachedSummary | null {
  const cache = readClientSummaryCache()
  const entry = cache[buildSummaryCacheKey(markdown, model, style)]
  if (entry && typeof entry.summary === 'string' && entry.summary.trim()) {
    return entry
  }
  return null
}

function setClientCachedSummary(
  markdown: string,
  model: string,
  style: SummaryStyle,
  value: ClientCachedSummary,
) {
  if (typeof window === 'undefined') return
  try {
    const cache = readClientSummaryCache()
    const key = buildSummaryCacheKey(markdown, model, style)
    delete cache[key]
    cache[key] = value
    const keys = Object.keys(cache)
    while (keys.length > MAX_CLIENT_CACHED_SUMMARIES) {
      const oldest = keys.shift()
      if (oldest) delete cache[oldest]
    }
    window.sessionStorage.setItem(SUMMARY_CACHE_STORAGE, JSON.stringify(cache))
  } catch {
    // ignore storage quota errors
  }
}

const STYLE_OPTIONS: { id: SummaryStyle; label: string }[] = [
  { id: 'concise', label: 'Key Takeaways' },
  { id: 'detailed', label: 'Detailed' },
  { id: 'action-items', label: 'Action Items' },
]

interface AiSummaryPanelProps {
  markdown: string
  isOpen: boolean
  onClose: () => void
}

export function AiSummaryPanel({
  markdown,
  isOpen,
  onClose,
}: AiSummaryPanelProps) {
  const [style, setStyle] = useState<SummaryStyle>('concise')
  const [model, setModel] = useState<string>(DEFAULT_SUMMARY_MODEL)
  const [models, setModels] = useState<GeminiSummaryModel[]>(GEMINI_SUMMARY_MODELS)
  const [serverConfigured, setServerConfigured] = useState<boolean | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [summary, setSummary] = useState('')
  const [summaryModelUsed, setSummaryModelUsed] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  const copyTimerRef = useRef<number | undefined>(undefined)
  const autoTriggeredForMarkdownRef = useRef<string | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const savedKey = window.sessionStorage.getItem(GEMINI_KEY_STORAGE)
      if (savedKey) setApiKey(savedKey)
    } catch {
      // ignore storage errors
    }
  }, [])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      window.clearTimeout(copyTimerRef.current)
    }
  }, [])

  useEffect(() => {
    abortRef.current?.abort()
    autoTriggeredForMarkdownRef.current = null
    setSummary('')
    setSummaryModelUsed(null)
    setError(null)
    setIsLoading(false)
  }, [markdown])

  useEffect(() => {
    if (!isOpen || serverConfigured !== null) return
    let cancelled = false

    fetch('/api/summarize')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            configured?: boolean
            models?: GeminiSummaryModel[]
            defaultModel?: string
          } | null,
        ) => {
          if (cancelled || !data) return
          setServerConfigured(Boolean(data.configured))
          if (Array.isArray(data.models) && data.models.length > 0) {
            setModels(data.models)
          }
          if (data.defaultModel) {
            setModel(data.defaultModel)
          }
        },
      )
      .catch(() => {
        if (!cancelled) setServerConfigured(false)
      })

    return () => {
      cancelled = true
    }
  }, [isOpen, serverConfigured])

  const generateSummary = useCallback(
    async (
      nextStyle: SummaryStyle,
      nextModel: string,
      options?: { forceRefresh?: boolean; overrideKey?: string },
    ) => {
      if (!markdown.trim()) return

      if (!options?.forceRefresh) {
        const localHit = getClientCachedSummary(markdown, nextModel, nextStyle)
        if (localHit) {
          abortRef.current?.abort()
          setIsLoading(false)
          setError(null)
          setSummary(localHit.summary)
          setSummaryModelUsed(localHit.model)
          return
        }
      }

      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller

      setIsLoading(true)
      setError(null)

      try {
        const keyToUse = (options?.overrideKey ?? apiKey).trim() || undefined
        const response = await fetch('/api/summarize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            markdown,
            model: nextModel,
            style: nextStyle,
            apiKey: keyToUse,
            forceRefresh: options?.forceRefresh === true,
          }),
          signal: controller.signal,
        })

        const data = (await response.json()) as {
          summary?: string
          model?: string
          error?: string
        }

        if (!response.ok || !data.summary) {
          throw new Error(data.error || `Failed to summarize (${response.status})`)
        }

        if (controller.signal.aborted) return
        const resolvedModel = data.model ?? nextModel
        setClientCachedSummary(markdown, nextModel, nextStyle, {
          summary: data.summary,
          model: resolvedModel,
        })
        setSummary(data.summary)
        setSummaryModelUsed(resolvedModel)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return
        }
        setError(err instanceof Error ? err.message : 'Failed to generate summary.')
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false)
        }
      }
    },
    [apiKey, markdown],
  )

  // Immediately summarize when opened if a key is available and not yet summarized for this transcript
  useEffect(() => {
    if (!isOpen || !markdown.trim()) return
    const hasKey = serverConfigured === true || Boolean(apiKey.trim())
    if (!hasKey) return
    if (autoTriggeredForMarkdownRef.current === markdown) return

    autoTriggeredForMarkdownRef.current = markdown
    void generateSummary(style, model)
  }, [apiKey, generateSummary, isOpen, markdown, model, serverConfigured, style])

  function handleApiKeyChange(value: string) {
    setApiKey(value)
    if (typeof window === 'undefined') return
    try {
      if (value.trim()) {
        window.sessionStorage.setItem(GEMINI_KEY_STORAGE, value.trim())
      } else {
        window.sessionStorage.removeItem(GEMINI_KEY_STORAGE)
      }
    } catch {
      // ignore storage errors
    }
  }

  function handleStyleSelect(nextStyle: SummaryStyle) {
    setStyle(nextStyle)
    const hasKey = serverConfigured === true || Boolean(apiKey.trim())
    if (hasKey && nextStyle !== style) {
      autoTriggeredForMarkdownRef.current = markdown
      void generateSummary(nextStyle, model)
    }
  }

  function handleModelSelect(nextModel: string) {
    setModel(nextModel)
    const hasKey = serverConfigured === true || Boolean(apiKey.trim())
    if (hasKey && nextModel !== model) {
      autoTriggeredForMarkdownRef.current = markdown
      void generateSummary(style, nextModel)
    }
  }

  async function handleCopySummary() {
    if (!summary) return
    try {
      await navigator.clipboard.writeText(summary)
      setCopied(true)
      window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // ignore clipboard error
    }
  }

  if (!isOpen) return null

  const needsKey = serverConfigured === false && !apiKey.trim()

  return (
    <section
      aria-label="AI Summary"
      className="panel-shell p-4 sm:p-5 grid gap-4 animate-fade-in"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-md bg-accent/10 text-accent">
            <Sparkles aria-hidden="true" className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-ink">AI Summary</h2>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {summary ? (
            <button
              type="button"
              onClick={handleCopySummary}
              aria-label="Copy summary"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-paper px-2.5 text-xs font-medium text-ink-soft hover:bg-paper-raised hover:text-ink active:scale-[0.97] transition-[transform,background-color,color] duration-150 ease-out"
            >
              {copied ? (
                <>
                  <Check aria-hidden="true" className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
          ) : null}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI summary"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-line bg-paper text-ink-soft hover:bg-paper-raised hover:text-ink active:scale-[0.97] transition-[transform,background-color,color] duration-150 ease-out"
          >
            <X aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Summary style"
        >
          {STYLE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleStyleSelect(opt.id)}
              aria-pressed={style === opt.id}
              className={cn(
                'h-8 rounded-md border px-2.5 text-xs font-medium active:scale-[0.97] transition-[transform,background-color,border-color,color] duration-150 ease-out',
                style === opt.id
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-line bg-paper text-ink-soft hover:bg-paper-raised hover:text-ink',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Gemini model"
            value={model}
            onChange={(e) => handleModelSelect(e.target.value)}
            className="h-8 rounded-md border border-line bg-paper px-2.5 text-xs font-medium text-ink outline-none focus:border-accent"
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>

          <Button
            type="button"
            variant="primary"
            disabled={isLoading || needsKey}
            onClick={() => {
              autoTriggeredForMarkdownRef.current = markdown
              void generateSummary(style, model, { forceRefresh: Boolean(summary) })
            }}
            className="min-h-8 h-8 px-3 rounded-md gap-1.5 text-xs font-medium"
          >
            {isLoading ? (
              <>
                <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                <span>Summarizing...</span>
              </>
            ) : summary ? (
              <>
                <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Regenerate</span>
              </>
            ) : (
              <>
                <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Summarize</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Optional API key input when server key is not configured */}
      {serverConfigured === false ? (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-line bg-paper-inset p-2.5 text-xs">
          <label
            htmlFor="gemini-summary-key"
            className="font-medium text-ink-soft shrink-0"
          >
            AI Studio Key:
          </label>
          <input
            id="gemini-summary-key"
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => handleApiKeyChange(e.target.value)}
            placeholder="AIza..."
            className="flex-1 bg-transparent font-mono text-xs text-ink outline-none placeholder:text-ink-soft"
          />
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noreferrer"
            className="text-[0.72rem] text-accent hover:underline shrink-0"
          >
            Get key ↗
          </a>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50/90 dark:border-rose-900/50 dark:bg-rose-950/70 px-3 py-2 text-xs text-rose-700 dark:text-rose-200"
        >
          {error}
        </div>
      ) : null}

      {isLoading && !summary ? (
        <div
          aria-live="polite"
          className="rounded-lg border border-line bg-paper-elevated p-4 grid gap-2.5 animate-pulse"
        >
          <div className="flex items-center gap-2 text-xs font-medium text-ink-soft">
            <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin text-accent" />
            <span>Summarizing conversation with {model}...</span>
          </div>
          <div className="h-3 w-3/4 rounded bg-line" />
          <div className="h-3 w-full rounded bg-line" />
          <div className="h-3 w-5/6 rounded bg-line" />
        </div>
      ) : null}

      {summary ? (
        <div
          className={cn(
            'rounded-lg border border-line bg-paper-elevated p-4 transition-opacity duration-150',
            isLoading && 'opacity-60',
          )}
        >
          <div className="markdown-preview text-sm leading-relaxed text-ink">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight]}
            >
              {summary}
            </ReactMarkdown>
          </div>
          {summaryModelUsed ? (
            <p className="mt-3 pt-2 border-t border-line font-mono text-[0.65rem] text-ink-soft uppercase tracking-wider">
              Generated with {summaryModelUsed}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
