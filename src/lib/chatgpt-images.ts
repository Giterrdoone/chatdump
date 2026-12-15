import type { FetchImpl, ImageBlock, NormalizedConversation } from './types'
import { tryNormalizeShareUrl } from './url'

const SHARE_ID_RE = /^[A-Za-z0-9_-]{8,120}$/
const FILE_ID_RE = /^file[-_][A-Za-z0-9]{8,120}$/
const SHARE_FILE_API_RE =
  /^https:\/\/chatgpt\.com\/backend-anon\/share\/([A-Za-z0-9_-]{8,120})\/file\/(file[-_][A-Za-z0-9]{8,120})$/
const OAI_UUID_PATH_RE =
  /\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/raw/i

const BROWSER_LIKE_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36'

export const CHATGPT_IMAGE_PROXY_PATH = '/api/chatgpt-image'

export function createChatGptShareFileApiUrl(shareId: string, fileId: string): string {
  return `https://chatgpt.com/backend-anon/share/${encodeURIComponent(shareId)}/file/${encodeURIComponent(fileId)}`
}

export function parseChatGptShareFileApiUrl(
  rawUrl: string | undefined,
): { shareId: string; fileId: string } | null {
  if (!rawUrl) return null
  const match = SHARE_FILE_API_RE.exec(rawUrl)
  if (!match) return null
  return { shareId: match[1]!, fileId: match[2]! }
}

export function isAllowedOaiDownloadUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false
  try {
    const parsed = new URL(rawUrl)
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase().endsWith('.oaiusercontent.com')
    )
  } catch {
    return false
  }
}

/**
 * Extract `file_<32hex>` from an `oaiusercontent.com/files/<uuid>/raw` URL.
 */
export function extractFileIdFromOaiUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl)
    if (!parsed.hostname.toLowerCase().endsWith('.oaiusercontent.com')) return null
    const match = OAI_UUID_PATH_RE.exec(parsed.pathname)
    if (!match) return null
    return `file_${match[1]!.replace(/-/g, '').toLowerCase()}`
  } catch {
    return null
  }
}

function isOaiUrlExpired(rawUrl: string, now = Date.now()): boolean {
  try {
    const parsed = new URL(rawUrl)
    const se = parsed.searchParams.get('se')
    if (!se) return false
    const expiresAt = Date.parse(se)
    return Number.isFinite(expiresAt) && expiresAt <= now + 60_000
  } catch {
    return false
  }
}

export async function fetchChatGptShareFileDownloadUrl(
  shareId: string,
  fileId: string,
  fetchImpl: FetchImpl = fetch,
): Promise<string | null> {
  if (!SHARE_ID_RE.test(shareId) || !FILE_ID_RE.test(fileId)) return null
  const endpoint = createChatGptShareFileApiUrl(shareId, fileId)
  try {
    const response = await fetchImpl(endpoint, {
      headers: {
        accept: 'application/json',
        'user-agent': BROWSER_LIKE_UA,
      },
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) return null
    const data = (await response.json()) as { download_url?: unknown }
    return isAllowedOaiDownloadUrl(data?.download_url) ? data.download_url : null
  } catch {
    return null
  }
}

/**
 * Resolves `backend-anon/share/<shareId>/file/<fileId>` image placeholders (and
 * refreshes expired `oaiusercontent.com` SAS URLs on cached conversations) into
 * fresh browser-loadable `oaiusercontent.com` image URLs.
 */
export async function resolveChatGptConversationImages(
  conversation: NormalizedConversation,
  fetchImpl: FetchImpl = fetch,
): Promise<void> {
  const normalizedSource = tryNormalizeShareUrl(conversation.sourceUrl)
  const fallbackShareId =
    normalizedSource?.provider === 'chatgpt' ? normalizedSource.shareId : null

  const tasks: Promise<void>[] = []

  for (const message of conversation.messages) {
    for (const block of message.blocks) {
      if (block.kind !== 'image' || !block.url) continue

      const apiTarget = parseChatGptShareFileApiUrl(block.url)
      if (apiTarget) {
        tasks.push(resolveBlock(block, apiTarget.shareId, apiTarget.fileId, fetchImpl, true))
        continue
      }

      if (fallbackShareId && isOaiUrlExpired(block.url)) {
        const fileId = extractFileIdFromOaiUrl(block.url)
        if (fileId) {
          tasks.push(resolveBlock(block, fallbackShareId, fileId, fetchImpl, false))
        }
      }
    }
  }

  if (tasks.length > 0) {
    await Promise.all(tasks)
  }
}

async function resolveBlock(
  block: ImageBlock,
  shareId: string,
  fileId: string,
  fetchImpl: FetchImpl,
  clearOnFailure: boolean,
): Promise<void> {
  const resolved = await fetchChatGptShareFileDownloadUrl(shareId, fileId, fetchImpl)
  if (resolved) {
    block.url = resolved
  } else if (clearOnFailure) {
    // Do not leak a raw JSON API endpoint as an <img src> if resolution failed.
    block.url = undefined
  }
}

export function isChatGptImageProxyRequest(request: Request): boolean {
  try {
    return new URL(request.url).pathname === CHATGPT_IMAGE_PROXY_PATH
  } catch {
    return false
  }
}

export async function handleChatGptImageProxyRequest(
  request: Request,
  fetchImpl: FetchImpl = fetch,
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 })
  }

  const url = new URL(request.url)
  const shareId = url.searchParams.get('shareId')?.trim() ?? ''
  const fileId = url.searchParams.get('fileId')?.trim() ?? ''

  if (!SHARE_ID_RE.test(shareId) || !FILE_ID_RE.test(fileId)) {
    return new Response('Bad Request', { status: 400 })
  }

  const downloadUrl = await fetchChatGptShareFileDownloadUrl(shareId, fileId, fetchImpl)
  if (!downloadUrl) {
    return new Response('Image Not Found', { status: 404 })
  }

  return new Response(null, {
    status: 302,
    headers: {
      location: downloadUrl,
      'cache-control': 'private, max-age=240',
    },
  })
}
