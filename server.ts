import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import { toJSONAsync } from 'seroval'
import {
  handleChatProxyRequest,
  isChatProxyRequest,
} from './src/lib/chat-proxy'
import {
  handleChatGptImageProxyRequest,
  isChatGptImageProxyRequest,
} from './src/lib/chatgpt-images'
import {
  handleImageBytesProxyRequest,
  isImageBytesProxyRequest,
} from './src/lib/image-proxy'
import {
  handleClaudeSnapshotProxyRequest,
  isClaudeSnapshotProxyRequest,
} from './src/lib/claude-proxy'

// Imported so the TanStack Start compiler discovers and registers the
// `convertShare` server function in the server bundle.
import { convertShare } from './src/lib/conversion' // eslint-disable-line @typescript-eslint/no-unused-vars
import { convertShareHandler } from './src/lib/conversion'
import {
  handlePrivateProviderHealthRequest,
  isPrivateProviderHealthRequest,
} from './src/lib/provider-health'
import {
  handleSummarizeRequest,
  isSummarizeRequest,
} from './src/lib/summarize'
import {
  createRateLimiter,
  forbiddenResponse,
  getClientIp,
  isSameOriginRequest,
  rateLimitedResponse,
} from './src/lib/security'

// Per-endpoint flood guards (per server instance — see security.ts).
const chatProxyLimiter = createRateLimiter({ max: 30, windowMs: 60_000 })
const snapshotLimiter = createRateLimiter({ max: 30, windowMs: 60_000 })
const serverFnLimiter = createRateLimiter({ max: 120, windowMs: 60_000 })
const healthLimiter = createRateLimiter({ max: 60, windowMs: 60_000 })
const summarizeLimiter = createRateLimiter({ max: 30, windowMs: 60_000 })
const imageProxyLimiter = createRateLimiter({ max: 60, windowMs: 60_000 })

function guardEndpoint(
  request: Request,
  limiter: ReturnType<typeof createRateLimiter>,
  options: { checkOrigin: boolean; name: string },
): Response | null {
  const ip = getClientIp(request)

  if (options.checkOrigin && !isSameOriginRequest(request)) {
    console.warn('[chatdump] Rejected cross-origin API request', {
      name: options.name,
    })
    return forbiddenResponse()
  }

  const limit = limiter.check(`${options.name}:${ip}`)
  if (!limit.allowed) {
    console.warn('[chatdump] Rate-limited API request', {
      name: options.name,
      retryAfterMs: limit.retryAfterMs,
    })
    return rateLimitedResponse(limit.retryAfterMs)
  }

  return null
}

const X_TSS_SERIALIZED = 'x-tss-serialized'
const X_TSS_RAW_RESPONSE = 'x-tss-raw-response'

// Map of predictable function IDs (set via generateFunctionId in vite.config.ts)
// to the actual server function implementations.
const SERVER_FUNCTIONS: Record<string, (opts: { data: unknown; context: unknown; method: string }) => Promise<{ result?: unknown; error?: unknown }>> = {
  convertShare: convertShareHandler,
}

async function handleServerFunctionRequest(
  request: Request,
  serverFnId: string,
): Promise<Response> {
  const action = SERVER_FUNCTIONS[serverFnId]

  if (!action) {
    return new Response(
      JSON.stringify({ error: `Server function not found: ${serverFnId}` }),
      {
        status: 404,
        headers: {
          'content-type': 'application/json',
          [X_TSS_SERIALIZED]: 'true',
          [X_TSS_RAW_RESPONSE]: 'null',
        },
      },
    )
  }

  if (action.method && request.method.toUpperCase() !== action.method) {
    return new Response(`expected ${action.method} method. Got ${request.method}`, {
      status: 405,
      headers: { Allow: action.method },
    })
  }

  const contentType = request.headers.get('content-type') || ''
  let data: unknown = undefined

  if (contentType.includes('application/json')) {
    data = await request.json()
  } else if (contentType.includes('application/x-www-form-urlencoded')) {
    const formData = await request.formData()
    data = Object.fromEntries(formData.entries())
  }

  try {
    const result = await action({
      data,
      context: {},
      method: request.method,
    })

    if ('error' in result) {
      const serialized = JSON.stringify(
        await toJSONAsync({ error: result.error }, { plugins: [] }),
      )
      return new Response(serialized, {
        status: 500,
        headers: {
          'content-type': 'application/json',
          [X_TSS_SERIALIZED]: 'true',
          [X_TSS_RAW_RESPONSE]: 'null',
        },
      })
    }

    const serialized = JSON.stringify(
      await toJSONAsync({ result: result.result }, { plugins: [] }),
    )
    return new Response(serialized, {
      status: 200,
      headers: {
        'content-type': 'application/json',
        [X_TSS_SERIALIZED]: 'true',
        [X_TSS_RAW_RESPONSE]: 'null',
      },
    })
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    const serialized = JSON.stringify(
      await toJSONAsync({ error: message }, { plugins: [] }),
    )
    return new Response(serialized, {
      status: 500,
      headers: {
        'content-type': 'application/json',
        [X_TSS_SERIALIZED]: 'true',
        [X_TSS_RAW_RESPONSE]: 'null',
      },
    })
  }
}

export default createServerEntry({
  async fetch(request) {
    if (isChatProxyRequest(request)) {
      const blocked = guardEndpoint(request, chatProxyLimiter, {
        checkOrigin: true,
        name: 'chat-proxy',
      })
      if (blocked) return blocked
      return handleChatProxyRequest(request)
    }

    if (isChatGptImageProxyRequest(request)) {
      const blocked = guardEndpoint(request, imageProxyLimiter, {
        checkOrigin: true,
        name: 'chatgpt-image',
      })
      if (blocked) return blocked
      return handleChatGptImageProxyRequest(request)
    }

    if (isImageBytesProxyRequest(request)) {
      const blocked = guardEndpoint(request, imageProxyLimiter, {
        checkOrigin: true,
        name: 'image-bytes',
      })
      if (blocked) return blocked
      return handleImageBytesProxyRequest(request)
    }

    if (isClaudeSnapshotProxyRequest(request)) {
      const blocked = guardEndpoint(request, snapshotLimiter, {
        checkOrigin: true,
        name: 'claude-snapshot',
      })
      if (blocked) return blocked
      return handleClaudeSnapshotProxyRequest(request)
    }

    if (isPrivateProviderHealthRequest(request)) {
      const blocked = guardEndpoint(request, healthLimiter, {
        checkOrigin: false,
        name: 'provider-health',
      })
      if (blocked) return blocked
      return handlePrivateProviderHealthRequest(request)
    }

    if (isSummarizeRequest(request)) {
      const blocked = guardEndpoint(request, summarizeLimiter, {
        checkOrigin: true,
        name: 'summarize',
      })
      if (blocked) return blocked
      return handleSummarizeRequest(request)
    }

    const url = new URL(request.url)

    if (url.pathname.startsWith('/_serverFn/')) {
      const blocked = guardEndpoint(request, serverFnLimiter, {
        checkOrigin: true,
        name: 'server-fn',
      })
      if (blocked) return blocked

      const serverFnId = url.pathname.replace(/^\/_serverFn\//, '')
      return handleServerFunctionRequest(request, serverFnId)
    }

    return handler.fetch(request)
  },
})
