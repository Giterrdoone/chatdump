import { CLIENT_FP_HEADER } from './free-quota-constants'
import { getClientIp } from './security'

export { CLIENT_FP_HEADER } from './free-quota-constants'

/**
 * Lightweight, zero-DB, runtime-agnostic free-tier quota guard for server-paid
 * Gemini calls (summaries + image descriptions without a user API key).
 *
 * Uses pure JS (no `node:crypto` or `Buffer`) so shared modules stay safe for
 * Vite client, SSR, and serverless bundles.
 *
 * Combines three signals:
 *   1. Client IP bucket (in-memory bounded LRU)
 *   2. Salted device-fingerprint bucket (X-Chatdump-FP + UA + Accept-Language + CH)
 *   3. Stateless keyed-MAC HttpOnly cookie (`cd_sq`) surviving serverless cold starts
 */

export const DEFAULT_FREE_DAILY_LIMIT = 15
export const FREE_BURST_PER_MINUTE = 4
const DAY_MS = 24 * 60 * 60 * 1000
const MINUTE_MS = 60 * 1000
const MAX_BUCKETS = 5_000
const COOKIE_NAME = 'cd_sq'

interface WindowBucket {
  count: number
  resetAt: number
}

const ipDailyBuckets = new Map<string, WindowBucket>()
const fpDailyBuckets = new Map<string, WindowBucket>()
const burstBuckets = new Map<string, WindowBucket>()

export function clearFreeQuotaBuckets(): void {
  ipDailyBuckets.clear()
  fpDailyBuckets.clear()
  burstBuckets.clear()
}

export function getFreeDailyLimit(): number {
  const env = typeof process !== 'undefined' ? process.env : undefined
  const raw = env?.CHATDUMP_FREE_SUMMARY_DAILY_LIMIT?.trim()
  if (!raw) return DEFAULT_FREE_DAILY_LIMIT
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_FREE_DAILY_LIMIT
}

function getSigningSecret(): string {
  const env = typeof process !== 'undefined' ? process.env : undefined
  return (
    env?.CHATDUMP_QUOTA_SECRET?.trim() ||
    env?.CHATDUMP_GEMINI_KEY?.trim() ||
    env?.GEMINI_API_KEY?.trim() ||
    env?.GOOGLE_AI_API_KEY?.trim() ||
    'chatdump-local-quota-secret'
  )
}

/**
 * Pure-JS 128-bit keyed MAC (4 independent 32-bit SipHash/Murmur-style lanes
 * mixed over `secret \0 message \0 secret`). Fast, deterministic, and Node-free.
 */
function signHex(payload: string, secret: string): string {
  const msg = `${secret}\0${payload}\0${secret.length}:${payload.length}`
  let a = 0x811c9dc5
  let b = 0x9e3779b9
  let c = 0x85ebca6b
  let d = 0xc2b2ae35
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < msg.length; i++) {
      const ch = msg.charCodeAt(i)
      a = Math.imul(a ^ ch, 0x01000193)
      b = Math.imul(b ^ (ch + i), 0x85ebca6b)
      c = Math.imul(c ^ ((ch << 5) | (ch >>> 3)), 0xc2b2ae35)
      d = Math.imul(d ^ (ch ^ (a >>> 13)), 0x27d4eb2f)
      a ^= b >>> 16
      b ^= c >>> 13
      c ^= d >>> 15
      d ^= a >>> 11
    }
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0')
  return `${hex(a)}${hex(b)}${hex(c)}${hex(d)}`
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i++) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i)
  }
  return diff === 0
}

function computeDeviceFingerprint(request: Request, secret: string): string {
  const rawClientFp = (request.headers.get(CLIENT_FP_HEADER) ?? '').trim().slice(0, 128)
  const clientFp = rawClientFp.startsWith('v1.')
    ? rawClientFp.split('.').slice(0, 2).join('.')
    : rawClientFp
  const ua = (request.headers.get('user-agent') ?? '').trim().slice(0, 256)
  const lang = (request.headers.get('accept-language') ?? '').trim().slice(0, 64)
  const chUa = (request.headers.get('sec-ch-ua') ?? '').trim().slice(0, 128)
  const chPlat = (request.headers.get('sec-ch-ua-platform') ?? '').trim().slice(0, 64)
  return signHex(`fp:${clientFp}|${ua}|${lang}|${chUa}|${chPlat}`, secret)
}

function readBucket(
  map: Map<string, WindowBucket>,
  key: string,
  windowMs: number,
  now: number,
): WindowBucket {
  const existing = map.get(key)
  if (existing && existing.resetAt > now) {
    map.delete(key)
    map.set(key, existing)
    return existing
  }
  const fresh: WindowBucket = { count: 0, resetAt: now + windowMs }
  map.set(key, fresh)
  if (map.size > MAX_BUCKETS) {
    const oldestKey = map.keys().next().value
    if (oldestKey) map.delete(oldestKey)
  }
  return fresh
}

function parseSignedQuotaCookie(
  cookieHeader: string | null,
  secret: string,
  now: number,
): WindowBucket | null {
  if (!cookieHeader) return null
  const parts = cookieHeader.split(';')
  for (const rawPart of parts) {
    const [name, ...rest] = rawPart.trim().split('=')
    if (name !== COOKIE_NAME) continue
    const value = rest.join('=')
    const [countStr, resetStr, sig] = value.split('.')
    if (!countStr || !resetStr || !sig) return null
    const expected = signHex(`cookie:${countStr}.${resetStr}`, secret)
    if (!constantTimeEqual(sig, expected)) return null
    const count = Number.parseInt(countStr, 10)
    const resetAt = Number.parseInt(resetStr, 10)
    if (!Number.isFinite(count) || !Number.isFinite(resetAt) || count < 0) return null
    if (resetAt <= now) return null
    return { count, resetAt }
  }
  return null
}

function serializeSignedQuotaCookie(bucket: WindowBucket, secret: string, now: number): string {
  const payload = `${bucket.count}.${Math.floor(bucket.resetAt)}`
  const sig = signHex(`cookie:${payload}`, secret)
  const maxAge = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
  const isProd = typeof process !== 'undefined' && process.env?.NODE_ENV === 'production'
  const secure = isProd ? '; Secure' : ''
  return `${COOKIE_NAME}=${payload}.${sig}; HttpOnly; SameSite=Lax; Path=/api; Max-Age=${maxAge}${secure}`
}

export interface FreeQuotaCheckResult {
  allowed: boolean
  dailyLimit: number
  remainingFree: number
  retryAfterSeconds: number
  reason?: 'burst' | 'daily'
  setCookieHeader?: string
}

export function peekFreeQuota(
  request: Request,
  now = Date.now(),
): { dailyLimit: number; remainingFree: number } {
  const dailyLimit = getFreeDailyLimit()
  const secret = getSigningSecret()
  const ip = getClientIp(request)
  const fp = computeDeviceFingerprint(request, secret)

  const ipEntry = ip !== 'unknown' ? ipDailyBuckets.get(ip) : undefined
  const ipUsed = ipEntry && ipEntry.resetAt > now ? ipEntry.count : 0
  const fpEntry = fpDailyBuckets.get(fp)
  const fpUsed = fpEntry && fpEntry.resetAt > now ? fpEntry.count : 0
  const cookieUsed =
    parseSignedQuotaCookie(request.headers.get('cookie'), secret, now)?.count ?? 0

  const used = Math.max(ipUsed, fpUsed, cookieUsed)
  return {
    dailyLimit,
    remainingFree: Math.max(0, dailyLimit - used),
  }
}

export function consumeFreeQuota(
  request: Request,
  now = Date.now(),
): FreeQuotaCheckResult {
  const dailyLimit = getFreeDailyLimit()
  const secret = getSigningSecret()
  const ip = getClientIp(request)
  const fp = computeDeviceFingerprint(request, secret)

  const burstKey = ip !== 'unknown' ? `ip:${ip}` : `fp:${fp}`
  const burst = readBucket(burstBuckets, burstKey, MINUTE_MS, now)
  if (burst.count >= FREE_BURST_PER_MINUTE) {
    const peek = peekFreeQuota(request, now)
    return {
      allowed: false,
      dailyLimit,
      remainingFree: peek.remainingFree,
      retryAfterSeconds: Math.max(1, Math.ceil((burst.resetAt - now) / 1000)),
      reason: 'burst',
    }
  }

  const ipBucket = ip !== 'unknown' ? readBucket(ipDailyBuckets, ip, DAY_MS, now) : null
  const fpBucket = readBucket(fpDailyBuckets, fp, DAY_MS, now)
  const cookieBucket = parseSignedQuotaCookie(request.headers.get('cookie'), secret, now)

  const effectiveUsed = Math.max(
    ipBucket?.count ?? 0,
    fpBucket.count,
    cookieBucket?.count ?? 0,
  )
  const effectiveResetAt = Math.max(
    ipBucket?.resetAt ?? 0,
    fpBucket.resetAt,
    cookieBucket?.resetAt ?? now + DAY_MS,
  )

  if (effectiveUsed >= dailyLimit) {
    return {
      allowed: false,
      dailyLimit,
      remainingFree: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((effectiveResetAt - now) / 1000)),
      reason: 'daily',
    }
  }

  const nextCount = effectiveUsed + 1
  burst.count += 1
  if (ipBucket) {
    ipBucket.count = nextCount
    ipBucket.resetAt = effectiveResetAt
  }
  fpBucket.count = nextCount
  fpBucket.resetAt = effectiveResetAt

  const setCookieHeader = serializeSignedQuotaCookie(
    { count: nextCount, resetAt: effectiveResetAt },
    secret,
    now,
  )

  return {
    allowed: true,
    dailyLimit,
    remainingFree: Math.max(0, dailyLimit - nextCount),
    retryAfterSeconds: 0,
    setCookieHeader,
  }
}
