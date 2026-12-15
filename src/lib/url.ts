import { ChatdumpError } from './errors'

export type ShareProvider =
  | 'chatgpt'
  | 'claude'
  | 'gemini'
  | 'grok'
  | 'meta'

export interface ParsedShareUrl {
  provider: ShareProvider
  shareId: string
  url: URL
}

const DEFAULT_CONVERSATION_TITLE = 'Shared Conversation'

const PROVIDER_DETAILS: Record<
  ShareProvider,
  {
    canonicalHost: string
    pathPrefix: string
  }
> = {
  chatgpt: {
    canonicalHost: 'chatgpt.com',
    pathPrefix: 'share',
  },
  claude: {
    canonicalHost: 'claude.ai',
    pathPrefix: 'share',
  },
  gemini: {
    canonicalHost: 'gemini.google.com',
    pathPrefix: 'share',
  },
  grok: {
    canonicalHost: 'grok.com',
    pathPrefix: 'share',
  },
  meta: {
    canonicalHost: 'meta.ai',
    pathPrefix: 'share/c',
  },
}

export function normalizeShareUrl(rawUrl: string): ParsedShareUrl {
  let parsed: URL

  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new ChatdumpError('INVALID_URL', 'invalid URL syntax')
  }

  if (parsed.protocol !== 'https:') {
    throw new ChatdumpError(
      'UNSUPPORTED_URL',
      'unsupported share URL: expected an https public share link',
    )
  }

  const hostname = parsed.hostname.toLowerCase()
  const parts = parsed.pathname.split('/').filter(Boolean)
  const shareId = readShareId(hostname, parts)

  if (!shareId) {
    throw new ChatdumpError(
      'UNSUPPORTED_URL',
      'unsupported share URL: expected a public share link',
    )
  }

  const provider = getProviderForHost(hostname)

  parsed.hostname = PROVIDER_DETAILS[provider].canonicalHost
  parsed.hash = ''
  const pathPrefix =
    provider === 'chatgpt' && (parts[0] === 's' || /^[a-z]{1,4}_/i.test(shareId))
      ? 's'
      : PROVIDER_DETAILS[provider].pathPrefix
  parsed.pathname = `${pathPrefix}/${shareId}`
  parsed.search = ''

  return {
    provider,
    shareId,
    url: parsed,
  }
}

export function validateShareUrl(rawUrl: string): URL {
  return normalizeShareUrl(rawUrl).url
}

export function tryNormalizeShareUrl(rawUrl: string): ParsedShareUrl | null {
  try {
    return normalizeShareUrl(rawUrl)
  } catch {
    return null
  }
}

export function getDefaultConversationTitle(_rawUrl?: string | null): string {
  return DEFAULT_CONVERSATION_TITLE
}

function getProviderForHost(hostname: string): ShareProvider {
  switch (hostname) {
    case 'chat.openai.com':
    case 'chatgpt.com':
      return 'chatgpt'
    case 'claude.ai':
      return 'claude'
    case 'g.co':
    case 'gemini.google.com':
    case 'share.gemini.google':
      return 'gemini'
    case 'grok.com':
      return 'grok'
    case 'www.meta.ai':
    case 'meta.ai':
      return 'meta'
    default:
      throw new ChatdumpError(
        'UNSUPPORTED_URL',
        'unsupported share URL: expected a public share link',
      )
  }
}

function readShareId(
  hostname: string,
  pathParts: string[],
): string | null {
  if (
    (hostname === 'chat.openai.com' || hostname === 'chatgpt.com') &&
    pathParts.length === 2 &&
    (pathParts[0] === 'share' || pathParts[0] === 's') &&
    pathParts[1]
  ) {
    return pathParts[1]
  }

  if (
    hostname === 'claude.ai' &&
    pathParts.length === 2 &&
    pathParts[0] === 'share' &&
    pathParts[1]
  ) {
    return pathParts[1]
  }

  if (
    hostname === 'gemini.google.com' &&
    pathParts.length === 2 &&
    pathParts[0] === 'share' &&
    pathParts[1]
  ) {
    return pathParts[1]
  }

  if (
    hostname === 'share.gemini.google' &&
    pathParts.length === 1 &&
    pathParts[0]
  ) {
    return pathParts[0]
  }

  if (
    hostname === 'g.co' &&
    pathParts.length === 3 &&
    pathParts[0] === 'gemini' &&
    pathParts[1] === 'share' &&
    pathParts[2]
  ) {
    return pathParts[2]
  }

  if (
    hostname === 'grok.com' &&
    pathParts.length === 2 &&
    pathParts[0] === 'share' &&
    pathParts[1]
  ) {
    return pathParts[1]
  }

  if (
    (hostname === 'meta.ai' || hostname === 'www.meta.ai') &&
    pathParts.length === 3 &&
    pathParts[0] === 'share' &&
    pathParts[1] === 'c' &&
    pathParts[2]
  ) {
    return pathParts[2]
  }

  return null
}
