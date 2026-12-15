import { useCallback, useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { Check, Copy, Image as ImageIcon, KeyRound, Loader2, RefreshCw, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  buildSummaryCacheKey,
  DEFAULT_SUMMARY_MODEL,
  GEMINI_SUMMARY_MODELS,
  type GeminiSummaryModel,
  type SummaryStyle,
} from '@/lib/summarize'
import { CLIENT_FP_HEADER } from '@/lib/free-quota-constants'
import { getClientDeviceFingerprint } from '@/lib/client-fp'
import { collectMarkdownVisionThumbnails, extractMarkdownImages } from '@/lib/image-tools'
import { useSettings } from '@/lib/settings-store'
import { copyText } from '@/lib/transcript'
import { useAppShell } from '@/components/app/app-shell'
import { buildImageCandidates } from './markdown-view'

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
    const parsed = raw ? JSON.parse(raw) : {}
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
  const entry = readClientSummaryCache()[buildSummaryCacheKey(markdown, model, style)]
  return entry && typeof entry.summary === 'string' && entry.summary.trim() ? entry : null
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

const STYLE_OPTIONS: { id: 'concise' | 'detailed' | 'action-items'; label: string }[] = [
  { id: 'concise', label: 'Concise' },
  { id: 'detailed', label: 'Detailed' },
  { id: 'action-items', label: 'Action items' },
]

export function SummaryTab({
  markdown,
  active,
}: {
  markdown: string
  active: boolean
}) {
  const settings = useSettings()
  const { openSettings, toast } = useAppShell()

  const [style, setStyle] = useState<'concise' | 'detailed' | 'action-items'>('concise')
  const [model, setModel] = useState<string>(DEFAULT_SUMMARY_MODEL)
  const [models, setModels] = useState<GeminiSummaryModel[]>(GEMINI_SUMMARY_MODELS)
  const [serverConfigured, setServerConfigured] = useState<boolean | null>(null)
  const [freeQuota, setFreeQuota] = useState<{ dailyLimit: number; remainingFree: number } | null>(
    null,
  )
  const [quotaExceeded, setQuotaExceeded] = useState(false)
  const [summary, setSummary] = useState('')
  const [summaryModelUsed, setSummaryModelUsed] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  const autoTriggeredForRef = useRef<string | null>(null)

  const imageCount = extractMarkdownImages(markdown).length
  const usingOwnKey = Boolean(settings.geminiKey.trim())

  useEffect(() => () => abortRef.current?.abort(), [])

  useEffect(() => {
    abortRef.current?.abort()
    autoTriggeredForRef.current = null
    setSummary('')
    setSummaryModelUsed(null)
    setError(null)
    setQuotaExceeded(false)
    setIsLoading(false)
  }, [markdown])

  useEffect(() => {
    if (!active || serverConfigured !== null) return
    let cancelled = false
    fetch('/api/summarize', {
      headers: { [CLIENT_FP_HEADER]: getClientDeviceFingerprint() },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            configured?: boolean
            models?: GeminiSummaryModel[]
            defaultModel?: string
            quota?: { dailyLimit: number; remainingFree: number }
          } | null,
        ) => {
          if (cancelled || !data) return
          setServerConfigured(Boolean(data.configured))
          if (Array.isArray(data.models) && data.models.length > 0) setModels(data.models)
          if (data.defaultModel) setModel(data.defaultModel)
          if (data.quota) setFreeQuota(data.quota)
        },
      )
      .catch(() => {
        if (!cancelled) setServerConfigured(false)
      })
    return () => {
      cancelled = true
    }
  }, [active, serverConfigured])

  const generateSummary = useCallback(
    async (
      nextStyle: 'concise' | 'detailed' | 'action-items',
      nextModel: string,
      options?: { forceRefresh?: boolean },
    ) => {
      if (!markdown.trim()) return

      if (!options?.forceRefresh) {
        const hit = getClientCachedSummary(markdown, nextModel, nextStyle)
        if (hit) {
          abortRef.current?.abort()
          setIsLoading(false)
          setError(null)
          setQuotaExceeded(false)
          setSummary(hit.summary)
          setSummaryModelUsed(hit.model)
          return
        }
      }

      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller

      setIsLoading(true)
      setError(null)
      setQuotaExceeded(false)

      try {
        // Downscale up to 3 images in the browser (~50 KB each) so Gemini sees visual content
        const thumbs = await collectMarkdownVisionThumbnails(markdown, buildImageCandidates, 3)
        if (controller.signal.aborted) return

        const keyToUse = settings.geminiKey.trim() || undefined
        const response = await fetch('/api/summarize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            [CLIENT_FP_HEADER]: getClientDeviceFingerprint(),
          },
          body: JSON.stringify({
            markdown,
            model: nextModel,
            style: nextStyle,
            images: thumbs.map((t) => ({ mimeType: t.mimeType, data: t.base64 })),
            apiKey: keyToUse,
            forceRefresh: options?.forceRefresh === true,
          }),
          signal: controller.signal,
        })

        const data = (await response.json()) as {
          summary?: string
          model?: string
          error?: string
          quotaExceeded?: boolean
          quota?: { dailyLimit: number; remainingFree: number }
          remainingFree?: number
          dailyLimit?: number
        }

        if (data.quota) {
          setFreeQuota(data.quota)
        } else if (
          typeof data.remainingFree === 'number' &&
          typeof data.dailyLimit === 'number'
        ) {
          setFreeQuota({
            dailyLimit: data.dailyLimit,
            remainingFree: data.remainingFree,
          })
        }

        if (!response.ok || !data.summary) {
          if (data.quotaExceeded || response.status === 429) {
            setQuotaExceeded(true)
          }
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
        if (err instanceof DOMException && err.name === 'AbortError') return
        setError(err instanceof Error ? err.message : 'Failed to generate summary.')
      } finally {
        if (!controller.signal.aborted) setIsLoading(false)
      }
    },
    [markdown, settings.geminiKey],
  )

  const hasKey = serverConfigured === true || usingOwnKey
  const needsKey = serverConfigured === false && !usingOwnKey

  useEffect(() => {
    if (!active || !markdown.trim() || !hasKey) return
    if (autoTriggeredForRef.current === markdown) return
    autoTriggeredForRef.current = markdown
    void generateSummary(style, model)
  }, [active, generateSummary, hasKey, markdown, model, style])

  function handleStyleSelect(nextStyle: 'concise' | 'detailed' | 'action-items') {
    setStyle(nextStyle)
    if (hasKey && nextStyle !== style) {
      autoTriggeredForRef.current = markdown
      void generateSummary(nextStyle, model)
    }
  }

  function handleModelSelect(nextModel: string) {
    setModel(nextModel)
    if (hasKey && nextModel !== model) {
      autoTriggeredForRef.current = markdown
      void generateSummary(style, nextModel)
    }
  }

  async function handleCopy() {
    if (!summary) return
    const ok = await copyText(summary)
    if (ok) {
      setCopied(true)
      toast('Summary copied')
      window.setTimeout(() => setCopied(false), 1600)
    }
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Controls */}
      <div className="grid gap-2.5 border-b border-line p-3.5">
        <div
          role="group"
          aria-label="Summary style"
          className="grid grid-cols-3 rounded-lg border border-line bg-paper-inset p-0.5"
        >
          {STYLE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleStyleSelect(opt.id)}
              aria-pressed={style === opt.id}
              className={cn(
                'h-7 rounded-md text-xs font-medium transition-[background-color,color,box-shadow]',
                style === opt.id
                  ? 'bg-paper-solid text-ink shadow-2xs'
                  : 'text-ink-soft hover:text-ink',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Gemini model"
            value={model}
            onChange={(e) => handleModelSelect(e.target.value)}
            className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-paper px-2.5 text-xs font-medium text-ink outline-none focus:border-accent"
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={isLoading || needsKey}
            onClick={() => {
              autoTriggeredForRef.current = markdown
              void generateSummary(style, model, { forceRefresh: Boolean(summary) })
            }}
            title={summary ? 'Regenerate summary' : 'Generate summary'}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-paper px-2.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-paper-raised disabled:opacity-45"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : summary ? (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            )}
            <span>{summary ? 'Refresh' : 'Summarize'}</span>
          </button>

          {summary ? (
            <button
              type="button"
              onClick={() => void handleCopy()}
              aria-label="Copy summary"
              title="Copy summary"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-paper text-ink-soft transition-colors hover:border-line-strong hover:text-ink"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          ) : null}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4">
        {needsKey ? (
          <div className="rounded-xl border border-line bg-paper-solid p-4 text-xs">
            <div className="flex items-start gap-2.5">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <div className="grid gap-1.5">
                <p className="font-semibold text-ink">Needs a Gemini key</p>
                <p className="leading-relaxed text-ink-soft">
                  Add a free Google AI Studio key in settings to summarize conversations.
                </p>
                <button
                  type="button"
                  onClick={() => openSettings('summary')}
                  className="mt-1 inline-flex w-fit items-center gap-1 font-medium text-accent hover:underline"
                >
                  Set up key →
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="mb-3 grid gap-2 rounded-xl border border-rose-500/30 bg-rose-500/8 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
          >
            <span>{error}</span>
            {quotaExceeded && !usingOwnKey ? (
              <button
                type="button"
                onClick={() => openSettings('summary')}
                className="w-fit font-semibold text-accent hover:underline"
              >
                Add your own free Gemini key →
              </button>
            ) : null}
          </div>
        ) : null}

        {isLoading && !summary ? (
          <div aria-live="polite" className="grid gap-2.5 animate-pulse py-2">
            <div className="flex items-center gap-2 text-xs text-ink-soft">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" aria-hidden="true" />
              <span>
                Summarizing{imageCount > 0 ? ` (with ${Math.min(3, imageCount)} image${imageCount === 1 ? '' : 's'})` : ''}…
              </span>
            </div>
            <div className="h-3 w-4/5 rounded bg-line" />
            <div className="h-3 w-full rounded bg-line" />
            <div className="h-3 w-2/3 rounded bg-line" />
            <div className="mt-2 h-3 w-5/6 rounded bg-line" />
            <div className="h-3 w-3/4 rounded bg-line" />
          </div>
        ) : null}

        {summary ? (
          <div className={cn('transition-opacity duration-150', isLoading && 'opacity-55')}>
            <div className="markdown-preview text-[0.88rem] leading-[1.65] text-ink">
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
                {summary}
              </ReactMarkdown>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5 text-[0.68rem] text-ink-soft">
              <span className="inline-flex items-center gap-1.5 font-mono uppercase tracking-wider">
                {summaryModelUsed ?? model}
                {imageCount > 0 ? (
                  <span className="inline-flex items-center gap-1 text-ink-soft/80 normal-case tracking-normal font-sans">
                    · <ImageIcon className="h-3 w-3" aria-hidden="true" /> vision
                  </span>
                ) : null}
              </span>
              {!usingOwnKey && freeQuota ? (
                <span>
                  {freeQuota.remainingFree}/{freeQuota.dailyLimit} free left ·{' '}
                  <button
                    type="button"
                    onClick={() => openSettings('summary')}
                    className="text-accent hover:underline"
                  >
                    Use own key
                  </button>
                </span>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
