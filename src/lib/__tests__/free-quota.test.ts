import { beforeEach, describe, expect, test } from 'bun:test'
import {
  clearFreeQuotaBuckets,
  CLIENT_FP_HEADER,
  consumeFreeQuota,
} from '../free-quota'
import { clearSummaryCache, handleSummarizeRequest } from '../summarize'

describe('free-tier summarize quota (IP + device fingerprint + signed cookie)', () => {
  beforeEach(() => {
    clearFreeQuotaBuckets()
    clearSummaryCache()
  })

  test('enforces daily limit across cookie clear (IP/FP) AND serverless cold-start (signed cookie)', () => {
    const prevLimit = process.env.CHATDUMP_FREE_SUMMARY_DAILY_LIMIT
    process.env.CHATDUMP_FREE_SUMMARY_DAILY_LIMIT = '2'
    try {
      const makeReq = (opts?: { ip?: string; fp?: string; cookie?: string }) =>
        new Request('https://chatdump.khrees.com/api/summarize', {
          method: 'POST',
          headers: {
            'x-forwarded-for': opts?.ip ?? '203.0.113.10',
            [CLIENT_FP_HEADER]: opts?.fp ?? 'v1.devicehash123.install99',
            'user-agent': 'Mozilla/5.0 TestBrowser',
            ...(opts?.cookie ? { cookie: opts.cookie } : {}),
          },
        })

      // Call 1: allowed, 1 remaining
      const first = consumeFreeQuota(makeReq(), 1_000_000)
      expect(first.allowed).toBe(true)
      expect(first.remainingFree).toBe(1)
      expect(first.setCookieHeader).toContain('cd_sq=1.')

      // Simulate incognito / cleared cookie AND new install suffix on same hardware/IP -> still at count 1 -> becomes 2 (0 remaining)
      const second = consumeFreeQuota(
        makeReq({ fp: 'v1.devicehash123.newincognito' }),
        1_005_000,
      )
      expect(second.allowed).toBe(true)
      expect(second.remainingFree).toBe(0)

      // Call 3 on same IP or device -> blocked (daily limit 2)
      const blockedSameDevice = consumeFreeQuota(
        makeReq({ ip: '198.51.100.77', fp: 'v1.devicehash123.other' }),
        1_010_000,
      )
      expect(blockedSameDevice.allowed).toBe(false)
      expect(blockedSameDevice.reason).toBe('daily')

      // Simulate serverless cold start (in-memory maps wiped!) + new IP,
      // but browser carries the HMAC-signed cookie from call 2 -> STILL blocked!
      clearFreeQuotaBuckets()
      const cookiePair = second.setCookieHeader!.split(';')[0]!
      const blockedAfterColdStart = consumeFreeQuota(
        makeReq({ ip: '192.0.2.55', fp: 'v1.otherdevice.abc', cookie: cookiePair }),
        1_020_000,
      )
      expect(blockedAfterColdStart.allowed).toBe(false)
      expect(blockedAfterColdStart.reason).toBe('daily')
    } finally {
      if (prevLimit === undefined) delete process.env.CHATDUMP_FREE_SUMMARY_DAILY_LIMIT
      else process.env.CHATDUMP_FREE_SUMMARY_DAILY_LIMIT = prevLimit
    }
  })

  test('cache hits cost 0 quota, 429 triggers on uncached overflow, and BYOK bypasses quota', async () => {
    const prevKey = process.env.CHATDUMP_GEMINI_KEY
    const prevLimit = process.env.CHATDUMP_FREE_SUMMARY_DAILY_LIMIT
    process.env.CHATDUMP_GEMINI_KEY = 'AIza-server-free-key'
    process.env.CHATDUMP_FREE_SUMMARY_DAILY_LIMIT = '1'

    let upstreamCalls = 0
    const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      upstreamCalls += 1
      const parsed = JSON.parse(String(init?.body ?? '{}'))
      const hasInlineImage = parsed.contents?.[0]?.parts?.some(
        (p: Record<string, unknown>) => 'inlineData' in p,
      )
      return Response.json({
        candidates: [
          {
            content: {
              parts: [{ text: hasInlineImage ? 'Vision summary' : `Summary #${upstreamCalls}` }],
            },
          },
        ],
      })
    }) as unknown as typeof fetch

    try {
      const post = (body: Record<string, unknown>) =>
        handleSummarizeRequest(
          new Request('https://chatdump.khrees.com/api/summarize', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-forwarded-for': '203.0.113.42',
              [CLIENT_FP_HEADER]: 'v1.hw777.inst1',
            },
            body: JSON.stringify(body),
          }),
          mockFetch,
        )

      // 1st uncached free summary (with inline vision image) -> consumes the 1 daily unit
      const r1 = await post({
        markdown: '# Image share\n\n![Sunset](https://chatgpt.com/backend-api/estuary/public_content/enc/abc)',
        images: [{ mimeType: 'image/jpeg', data: 'dGVzdA==' }],
      })
      expect(r1.status).toBe(200)
      const j1 = (await r1.json()) as { summary: string; quota: { remainingFree: number } }
      expect(j1.summary).toBe('Vision summary')
      expect(j1.quota.remainingFree).toBe(0)
      expect(upstreamCalls).toBe(1)

      // Repeat identical summary -> cache hit -> STILL 200 OK even though remainingFree is 0!
      const rCached = await post({
        markdown: '# Image share\n\n![Sunset](https://chatgpt.com/backend-api/estuary/public_content/enc/abc)',
        images: [{ mimeType: 'image/jpeg', data: 'dGVzdA==' }],
      })
      expect(rCached.status).toBe(200)
      expect(upstreamCalls).toBe(1)

      // 2nd distinct uncached free summary -> 429 quotaExceeded
      const rBlocked = await post({ markdown: '# Another thread\n\n## User\n\nNew topic' })
      expect(rBlocked.status).toBe(429)
      const jBlocked = (await rBlocked.json()) as { quotaExceeded?: boolean }
      expect(jBlocked.quotaExceeded).toBe(true)

      // User supplies their own Gemini key -> bypasses free-tier limit completely!
      const rByok = await post({
        markdown: '# Another thread\n\n## User\n\nNew topic',
        apiKey: 'AIza-user-own-key',
      })
      expect(rByok.status).toBe(200)
      expect(upstreamCalls).toBe(2)
    } finally {
      if (prevKey === undefined) delete process.env.CHATDUMP_GEMINI_KEY
      else process.env.CHATDUMP_GEMINI_KEY = prevKey
      if (prevLimit === undefined) delete process.env.CHATDUMP_FREE_SUMMARY_DAILY_LIMIT
      else process.env.CHATDUMP_FREE_SUMMARY_DAILY_LIMIT = prevLimit
    }
  })
})
