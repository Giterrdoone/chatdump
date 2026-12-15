import type { FetchImpl } from './types'

export const IMAGE_BYTES_PROXY_PATH = '/api/image-bytes'
const MAX_IMAGE_BYTES = 8 * 1024 * 1024 // 8 MB hard stream ceiling

const BROWSER_LIKE_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36'

/**
 * Strict allowlist of known AI-provider share image hosts so this endpoint can
 * never be abused as an open proxy or SSRF vector.
 */
export function isAllowedShareImageUrl(rawUrl: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }

  if (parsed.protocol !== 'https:') return false
  if (parsed.username || parsed.password || parsed.port) return false

  const host = parsed.hostname.toLowerCase()

  if (host === 'chatgpt.com' || host === 'chat.openai.com') {
    return parsed.pathname.startsWith('/backend-api/estuary/public_content/')
  }

  return (
    host.endsWith('.oaiusercontent.com') ||
    host === 'lh3.googleusercontent.com' ||
    host.endsWith('.googleusercontent.com') ||
    host === 'assets.grok.com' ||
    host === 'assets.grokusercontent.com' ||
    host.endsWith('.fbcdn.net')
  )
}

export function isImageBytesProxyRequest(request: Request): boolean {
  try {
    return new URL(request.url).pathname === IMAGE_BYTES_PROXY_PATH
  } catch {
    return false
  }
}

export async function handleImageBytesProxyRequest(
  request: Request,
  fetchImpl: FetchImpl = fetch,
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 })
  }

  const target = new URL(request.url).searchParams.get('u')?.trim() ?? ''
  if (!target || !isAllowedShareImageUrl(target)) {
    return new Response('Forbidden image host', { status: 403 })
  }

  let upstream: Response
  try {
    upstream = await fetchImpl(target, {
      headers: {
        accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        'user-agent': BROWSER_LIKE_UA,
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(12_000),
    })
  } catch {
    return new Response('Upstream fetch failed', { status: 502 })
  }

  if (!upstream.ok) {
    return new Response('Image unavailable', { status: upstream.status === 404 ? 404 : 502 })
  }

  // Re-validate final URL after any upstream redirect
  if (upstream.url && !isAllowedShareImageUrl(upstream.url)) {
    return new Response('Forbidden redirect target', { status: 403 })
  }

  const contentType = upstream.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.startsWith('image/')) {
    return new Response('Upstream response is not an image', { status: 415 })
  }

  const declaredLength = Number.parseInt(upstream.headers.get('content-length') ?? '', 10)
  if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) {
    return new Response('Image exceeds size limit', { status: 413 })
  }

  if (!upstream.body || request.method === 'HEAD') {
    return new Response(null, {
      status: 200,
      headers: {
        'content-type': contentType,
        'cache-control': 'private, max-age=3600',
      },
    })
  }

  // Stream bytes straight through with a hard byte cap — zero full-file RAM buffering
  const reader = upstream.body.getReader()
  let transferred = 0
  const cappedStream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read()
      if (done) {
        controller.close()
        return
      }
      transferred += value.byteLength
      if (transferred > MAX_IMAGE_BYTES) {
        await reader.cancel().catch(() => undefined)
        controller.error(new Error('Image exceeded byte ceiling'))
        return
      }
      controller.enqueue(value)
    },
    cancel() {
      void reader.cancel().catch(() => undefined)
    },
  })

  return new Response(cappedStream, {
    status: 200,
    headers: {
      'content-type': contentType,
      'cache-control': 'private, max-age=3600',
    },
  })
}
