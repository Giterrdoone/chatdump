import { beforeEach, describe, expect, it } from 'bun:test'
import { clearFreeQuotaBuckets } from '../free-quota'
import {
  clearSummaryCache,
  DEFAULT_SUMMARY_MODEL,
  GEMINI_SUMMARY_MODELS,
  handleSummarizeRequest,
  isSummarizeRequest,
  SUMMARY_CACHE_TTL_MS,
  summarizeConversationWithGemini,
} from '../summarize'

describe('summarize', () => {
  beforeEach(() => {
    clearSummaryCache()
    clearFreeQuotaBuckets()
  })
  it('recognizes /api/summarize requests', () => {
    expect(isSummarizeRequest(new Request('https://chatdump.test/api/summarize'))).toBe(true)
    expect(isSummarizeRequest(new Request('https://chatdump.test/api/chat-proxy'))).toBe(false)
  })

  it('calls Google AI Studio generateContent with x-goog-api-key header', async () => {
    let capturedUrl = ''
    let capturedHeaders: Record<string, string> = {}
    let capturedBody: Record<string, unknown> = {}

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input)
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>
      capturedBody = JSON.parse(String(init?.body ?? '{}'))
      return Response.json({
        candidates: [
          {
            content: {
              parts: [{ text: '## TL;DR\n\nSorted array with `Array.prototype.sort`.' }],
            },
          },
        ],
      })
    }) as unknown as typeof fetch

    const result = await summarizeConversationWithGemini({
      markdown: '# Chat\n\n## User\n\nHow to sort?\n\n## Assistant\n\nUse sort().',
      model: 'gemini-3.5-flash-lite',
      style: 'concise',
      apiKey: 'AIza-test-key',
      fetchImpl: mockFetch,
    })

    expect(capturedUrl).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    )
    expect(capturedHeaders['x-goog-api-key']).toBe('AIza-test-key')
    expect(capturedBody.contents).toBeDefined()
    expect(result.model).toBe('gemini-3.5-flash-lite')
    expect(result.summary).toContain('TL;DR')
  })

  it('rejects empty markdown', async () => {
    await expect(
      summarizeConversationWithGemini({
        markdown: '   ',
        apiKey: 'AIza-test-key',
      }),
    ).rejects.toThrow('Cannot summarize an empty conversation.')
  })

  it('rejects invalid model names', async () => {
    await expect(
      summarizeConversationWithGemini({
        markdown: '# Chat\n\nHello',
        model: 'gemini/../../bad',
        apiKey: 'AIza-test-key',
      }),
    ).rejects.toThrow('Invalid Gemini model identifier.')
  })

  it('rejects non-allowlisted models when using server key', async () => {
    const prevKey = process.env.CHATDUMP_GEMINI_KEY
    process.env.CHATDUMP_GEMINI_KEY = 'AIza-server-test'
    try {
      await expect(
        summarizeConversationWithGemini({
          markdown: '# Chat\n\nHello',
          model: 'gemini-3-pro-image',
        }),
      ).rejects.toThrow('Unsupported Gemini model for server-side summaries.')
    } finally {
      if (prevKey === undefined) {
        delete process.env.CHATDUMP_GEMINI_KEY
      } else {
        process.env.CHATDUMP_GEMINI_KEY = prevKey
      }
    }
  })

  it('handles GET /api/summarize metadata without leaking keys', async () => {
    const res = await handleSummarizeRequest(
      new Request('https://chatdump.test/api/summarize', { method: 'GET' }),
    )
    expect(res.status).toBe(200)
    const json = (await res.json()) as {
      configured: boolean
      defaultModel: string
      models: typeof GEMINI_SUMMARY_MODELS
    }
    expect(typeof json.configured).toBe('boolean')
    expect(json.defaultModel).toBe(DEFAULT_SUMMARY_MODEL)
    expect(json.models.length).toBeGreaterThan(0)
  })

  it('returns 400 when POST body is missing markdown', async () => {
    const res = await handleSummarizeRequest(
      new Request('https://chatdump.test/api/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markdown: '' }),
      }),
    )
    expect(res.status).toBe(400)
  })

  it('caches identical summaries and supports forceRefresh and TTL expiry', async () => {
    let calls = 0
    let currentTime = 1_000_000
    const mockFetch = (async () => {
      calls += 1
      return Response.json({
        candidates: [
          { content: { parts: [{ text: `Summary #${calls}` }] } },
        ],
      })
    }) as unknown as typeof fetch

    const base = {
      markdown: '# Chat\n\n## User\n\nHi',
      model: 'gemini-3.5-flash-lite',
      style: 'concise' as const,
      apiKey: 'AIza-test-key',
      now: () => currentTime,
      fetchImpl: mockFetch,
    }

    const first = await summarizeConversationWithGemini(base)
    expect(first.cached).toBe(false)
    expect(first.summary).toBe('Summary #1')
    expect(calls).toBe(1)

    const second = await summarizeConversationWithGemini(base)
    expect(second.cached).toBe(true)
    expect(second.summary).toBe('Summary #1')
    expect(calls).toBe(1)

    // Different style misses cache
    const detailed = await summarizeConversationWithGemini({
      ...base,
      style: 'detailed',
    })
    expect(detailed.cached).toBe(false)
    expect(detailed.summary).toBe('Summary #2')
    expect(calls).toBe(2)

    // forceRefresh bypasses and updates cache
    const refreshed = await summarizeConversationWithGemini({
      ...base,
      forceRefresh: true,
    })
    expect(refreshed.cached).toBe(false)
    expect(refreshed.summary).toBe('Summary #3')
    expect(calls).toBe(3)

    // TTL expiration triggers a new fetch
    currentTime += SUMMARY_CACHE_TTL_MS + 1
    const expired = await summarizeConversationWithGemini(base)
    expect(expired.cached).toBe(false)
    expect(expired.summary).toBe('Summary #4')
    expect(calls).toBe(4)
  })

  it('deduplicates concurrent identical summary requests', async () => {
    let calls = 0
    const mockFetch = (async () => {
      calls += 1
      await new Promise((r) => setTimeout(r, 10))
      return Response.json({
        candidates: [{ content: { parts: [{ text: 'Shared summary' }] } }],
      })
    }) as unknown as typeof fetch

    const opts = {
      markdown: '# Concurrent\n\nHello',
      model: 'gemini-3.5-flash-lite',
      style: 'concise' as const,
      apiKey: 'AIza-test-key',
      fetchImpl: mockFetch,
    }

    const [a, b] = await Promise.all([
      summarizeConversationWithGemini(opts),
      summarizeConversationWithGemini(opts),
    ])

    expect(calls).toBe(1)
    expect(a.summary).toBe('Shared summary')
    expect(b.summary).toBe('Shared summary')
  })
})
