import { consumeFreeQuota, peekFreeQuota } from './free-quota'

export type SummaryStyle = 'concise' | 'detailed' | 'action-items' | 'describe-image'

export interface SummaryInlineImage {
  mimeType: string
  data: string
}

export interface GeminiSummaryModel {
  id: string
  label: string
  description: string
}

export const GEMINI_SUMMARY_MODELS: GeminiSummaryModel[] = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    description: 'Fast & lightweight (Recommended)',
  },
  {
    id: 'gemini-3.5-flash',
    label: 'Gemini 3.5 Flash',
    description: 'Balanced speed & detail',
  },
  {
    id: 'gemini-3.1-pro-preview',
    label: 'Gemini 3.1 Pro Preview',
    description: 'Deep reasoning for long threads',
  },
]

export const DEFAULT_SUMMARY_MODEL = 'gemini-3.5-flash-lite'
export const SUMMARY_CACHE_TTL_MS = 24 * 60 * 60 * 1000
const MAX_SUMMARY_CACHE_ENTRIES = 250
const MAX_MARKDOWN_CHARS = 400_000
const MAX_INLINE_IMAGES = 3
const MAX_INLINE_IMAGE_BASE64_CHARS = 360_000 // ~270 KB binary ceiling per client-downscaled thumbnail
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp'])

interface CachedSummaryEntry {
  summary: string
  model: string
  expiresAt: number
}

const summaryCache = new Map<string, CachedSummaryEntry>()
const inFlightSummaryRequests = new Map<
  string,
  Promise<{ summary: string; model: string }>
>()

function fnvPair(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x811c9dc5 ^ 0xdeadbeef
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= code ^ (i & 0xff)
    h2 = Math.imul(h2, 0x01000193)
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`
}

/** Pure-JS dual-32-bit FNV-1a hash safe for both browser and server bundles. */
export function buildSummaryCacheKey(
  markdown: string,
  model: string,
  style: SummaryStyle,
  images?: SummaryInlineImage[],
): string {
  const imgSig =
    images && images.length > 0
      ? images.map((img) => `${img.data.length}:${img.data.slice(0, 64)}${img.data.slice(-64)}`).join('|')
      : ''
  const input = imgSig
    ? `${model}\0${style}\0${markdown.trim()}\0${imgSig}`
    : `${model}\0${style}\0${markdown.trim()}`
  return `${model}:${style}:${input.length}:${fnvPair(input)}`
}

export function clearSummaryCache() {
  summaryCache.clear()
  inFlightSummaryRequests.clear()
}

function getCachedSummary(cacheKey: string, now: number): CachedSummaryEntry | null {
  for (const [key, entry] of summaryCache) {
    if (entry.expiresAt <= now) {
      summaryCache.delete(key)
    }
  }
  return summaryCache.get(cacheKey) ?? null
}

function setCachedSummary(
  cacheKey: string,
  value: { summary: string; model: string },
  now: number,
) {
  summaryCache.delete(cacheKey)
  summaryCache.set(cacheKey, {
    ...value,
    expiresAt: now + SUMMARY_CACHE_TTL_MS,
  })
  while (summaryCache.size > MAX_SUMMARY_CACHE_ENTRIES) {
    const oldestKey = summaryCache.keys().next().value
    if (!oldestKey) break
    summaryCache.delete(oldestKey)
  }
}

function sanitizeInlineImages(raw: unknown): SummaryInlineImage[] {
  if (!Array.isArray(raw)) return []
  const out: SummaryInlineImage[] = []
  for (const item of raw.slice(0, MAX_INLINE_IMAGES)) {
    if (!item || typeof item !== 'object') continue
    const rec = item as { mimeType?: unknown; data?: unknown }
    if (typeof rec.mimeType !== 'string' || typeof rec.data !== 'string') continue
    const mimeType = rec.mimeType.toLowerCase()
    const data = rec.data.trim()
    if (!ALLOWED_IMAGE_MIMES.has(mimeType)) continue
    if (!data || data.length > MAX_INLINE_IMAGE_BASE64_CHARS) continue
    out.push({ mimeType, data })
  }
  return out
}

const STYLE_INSTRUCTIONS: Record<SummaryStyle, string> = {
  concise: [
    'Summarize this shared AI content concisely in Markdown.',
    'If images are attached, incorporate what is visually shown in them (subject, style, diagrams, or visible text).',
    'Include:',
    '1. A 1-2 sentence **TL;DR**.',
    '2. **Key Takeaways** (3-6 bullet points capturing the core insights, visual details, answers, or conclusions).',
    'Be direct, accurate, and avoid filler.',
  ].join('\n'),
  detailed: [
    'Provide a structured, thorough summary of this shared AI content in Markdown.',
    'If images are attached, describe their visual content, text/code, or diagrams accurately.',
    'Include:',
    '1. **Overview** (main goal and context).',
    '2. **Main Topics & Findings** (organized with clear sub-bullets, preserving important technical or visual details).',
    '3. **Outcome / Final Answer**.',
    'Be accurate and avoid inventing details.',
  ].join('\n'),
  'action-items': [
    'Extract actionable next steps, reusable prompts, or decisions from this shared AI content in Markdown.',
    'If an image is attached with little text, also include a ready-to-reuse **Recreation Prompt**.',
    'Include:',
    '1. **Decisions / Key Outputs** (bullet list, or "None explicitly stated" if none).',
    '2. **Action Items** (checklist `- [ ] ...` of concrete next steps, commands, or follow-ups).',
    '3. **Open Questions / Blockers** (if any).',
  ].join('\n'),
  'describe-image': [
    'Describe the attached image accurately in 2-4 concise sentences so another AI or reader who cannot see the pixels gets full context.',
    'Cover subject, visual style, composition, colors/mood, and transcribe any important visible text or code verbatim.',
    'Output plain prose only — no headings, no bullet lists, and no intro filler.',
  ].join('\n'),
}

export function getServerGeminiApiKey(): string | null {
  const key =
    process.env.CHATDUMP_GEMINI_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_AI_API_KEY?.trim() ||
    process.env.AISTUDIO_API_KEY?.trim() ||
    ''
  return key || null
}

export function isSummarizeRequest(request: Request): boolean {
  return new URL(request.url).pathname === '/api/summarize'
}

export function hasSummaryCacheOrInFlight(options: {
  markdown: string
  model?: string
  style?: SummaryStyle
  images?: SummaryInlineImage[]
  now?: number
}): boolean {
  const model = options.model?.trim() || DEFAULT_SUMMARY_MODEL
  const style: SummaryStyle =
    options.style && options.style in STYLE_INSTRUCTIONS ? options.style : 'concise'
  const key = buildSummaryCacheKey(options.markdown, model, style, options.images)
  return (
    Boolean(getCachedSummary(key, options.now ?? Date.now())) ||
    inFlightSummaryRequests.has(key)
  )
}

export async function summarizeConversationWithGemini(options: {
  markdown: string
  model?: string
  style?: SummaryStyle
  images?: SummaryInlineImage[]
  apiKey?: string
  forceRefresh?: boolean
  now?: () => number
  fetchImpl?: typeof fetch
}): Promise<{ summary: string; model: string; cached: boolean }> {
  const markdown = options.markdown.trim()
  if (!markdown) {
    throw new Error('Cannot summarize an empty conversation.')
  }

  const usingServerKey = !options.apiKey?.trim()
  const resolvedKey = options.apiKey?.trim() || getServerGeminiApiKey()
  if (!resolvedKey) {
    throw new Error(
      'Missing Gemini API key. Add GEMINI_API_KEY to .env.local or enter your Google AI Studio key.',
    )
  }

  const model = options.model?.trim() || DEFAULT_SUMMARY_MODEL
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) {
    throw new Error('Invalid Gemini model identifier.')
  }
  if (
    usingServerKey &&
    !GEMINI_SUMMARY_MODELS.some((allowed) => allowed.id === model)
  ) {
    throw new Error('Unsupported Gemini model for server-side summaries.')
  }

  const style: SummaryStyle =
    options.style && options.style in STYLE_INSTRUCTIONS
      ? options.style
      : 'concise'

  const images = sanitizeInlineImages(options.images)
  const now = options.now ?? Date.now
  const cacheKey = buildSummaryCacheKey(markdown, model, style, images)

  if (!options.forceRefresh) {
    const cached = getCachedSummary(cacheKey, now())
    if (cached) {
      return { summary: cached.summary, model: cached.model, cached: true }
    }

    const inFlight = inFlightSummaryRequests.get(cacheKey)
    if (inFlight) {
      const result = await inFlight
      return { ...result, cached: true }
    }
  }

  const clippedMarkdown =
    markdown.length > MAX_MARKDOWN_CHARS
      ? `${markdown.slice(0, MAX_MARKDOWN_CHARS)}\n\n[Transcript truncated for length]`
      : markdown

  const fetchImpl = options.fetchImpl ?? fetch
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`

  const userParts: Array<Record<string, unknown>> = [
    { text: `${STYLE_INSTRUCTIONS[style]}\n\n---\n\n${clippedMarkdown}` },
    ...images.map((img) => ({
      inlineData: { mimeType: img.mimeType, data: img.data },
    })),
  ]

  const requestPromise = (async () => {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': resolvedKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: 'You are an expert technical and visual editor analyzing exported AI chat transcripts and shared AI images. Only state facts present in the transcript or attached images.',
            },
          ],
        },
        contents: [
          {
            role: 'user',
            parts: userParts,
          },
        ],
        generationConfig: {
          temperature: 0.2,
        },
      }),
    })

    if (!response.ok) {
      let detail = `Google AI Studio error (${response.status})`
      try {
        const errJson = (await response.json()) as {
          error?: { message?: string }
        }
        if (errJson?.error?.message) {
          detail = errJson.error.message
        }
      } catch {
        // keep generic status message
      }
      throw new Error(detail)
    }

    const data = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> }
        finishReason?: string
      }>
    }

    const summary =
      data.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? '')
        .join('')
        .trim() ?? ''

    if (!summary) {
      throw new Error('Gemini returned an empty summary.')
    }

    setCachedSummary(cacheKey, { summary, model }, now())
    return { summary, model }
  })()

  inFlightSummaryRequests.set(cacheKey, requestPromise)
  try {
    const result = await requestPromise
    return { ...result, cached: false }
  } finally {
    if (inFlightSummaryRequests.get(cacheKey) === requestPromise) {
      inFlightSummaryRequests.delete(cacheKey)
    }
  }
}

export async function handleSummarizeRequest(
  request: Request,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  if (request.method === 'GET') {
    const configured = Boolean(getServerGeminiApiKey())
    const quota = configured ? peekFreeQuota(request) : null
    return Response.json({
      configured,
      models: GEMINI_SUMMARY_MODELS,
      defaultModel: DEFAULT_SUMMARY_MODEL,
      ...(quota ? { quota } : {}),
    })
  }

  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 })
  }

  let body: {
    markdown?: unknown
    model?: unknown
    style?: unknown
    images?: unknown
    apiKey?: unknown
    forceRefresh?: unknown
  }

  try {
    body = (await request.json()) as typeof body
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  if (typeof body.markdown !== 'string' || !body.markdown.trim()) {
    return Response.json(
      { error: 'Missing markdown content to summarize.' },
      { status: 400 },
    )
  }

  const userApiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : ''
  const usingServerKey = !userApiKey && Boolean(getServerGeminiApiKey())
  const style: SummaryStyle | undefined =
    body.style === 'concise' ||
    body.style === 'detailed' ||
    body.style === 'action-items' ||
    body.style === 'describe-image'
      ? body.style
      : undefined
  const model = typeof body.model === 'string' ? body.model : undefined
  const images = sanitizeInlineImages(body.images)
  const forceRefresh = body.forceRefresh === true

  let setCookieHeader: string | undefined
  let quotaMeta: { dailyLimit: number; remainingFree: number } | undefined

  if (usingServerKey) {
    const isHit =
      !forceRefresh &&
      hasSummaryCacheOrInFlight({
        markdown: body.markdown,
        model,
        style,
        images,
      })

    if (isHit) {
      quotaMeta = peekFreeQuota(request)
    } else {
      const quota = consumeFreeQuota(request)
      if (!quota.allowed) {
        const errorMessage =
          quota.reason === 'burst'
            ? 'Too many free requests at once. Wait a minute, or add your own free Gemini key in Settings.'
            : `Daily free limit reached (${quota.dailyLimit}/day). Add your own free Google AI Studio key in Settings for unlimited use.`
        return Response.json(
          {
            error: errorMessage,
            quotaExceeded: true,
            remainingFree: quota.remainingFree,
            dailyLimit: quota.dailyLimit,
          },
          {
            status: 429,
            headers: { 'Retry-After': String(quota.retryAfterSeconds) },
          },
        )
      }
      setCookieHeader = quota.setCookieHeader
      quotaMeta = {
        dailyLimit: quota.dailyLimit,
        remainingFree: quota.remainingFree,
      }
    }
  }

  try {
    const result = await summarizeConversationWithGemini({
      markdown: body.markdown,
      model,
      style,
      images,
      apiKey: userApiKey || undefined,
      forceRefresh,
      fetchImpl,
    })

    const headers = new Headers({ 'Content-Type': 'application/json' })
    if (setCookieHeader) {
      headers.set('Set-Cookie', setCookieHeader)
    }
    return new Response(
      JSON.stringify({
        ...result,
        ...(quotaMeta ? { quota: quotaMeta } : {}),
      }),
      { status: 200, headers },
    )
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to generate summary.'
    const status = message.startsWith('Missing Gemini API key') ? 400 : 502
    return Response.json({ error: message }, { status })
  }
}
