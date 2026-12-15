import { tryNormalizeShareUrl } from './url'

export type PlatformId = 'chatgpt' | 'claude' | 'gemini' | 'grok' | 'meta'

export interface PlatformInfo {
  id: PlatformId
  name: string
  /** Tailwind classes for a small tinted chip. */
  chip: string
  domain: string
}

export const PLATFORMS: Record<PlatformId, PlatformInfo> = {
  chatgpt: {
    id: 'chatgpt',
    name: 'ChatGPT',
    chip: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
    domain: 'chatgpt.com',
  },
  claude: {
    id: 'claude',
    name: 'Claude',
    chip: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
    domain: 'claude.ai',
  },
  gemini: {
    id: 'gemini',
    name: 'Gemini',
    chip: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
    domain: 'gemini.google.com',
  },
  grok: {
    id: 'grok',
    name: 'Grok',
    chip: 'border-neutral-500/30 bg-neutral-500/10 text-neutral-800 dark:text-neutral-200',
    domain: 'grok.com',
  },
  meta: {
    id: 'meta',
    name: 'Meta AI',
    chip: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400',
    domain: 'meta.ai',
  },
}

export const PLATFORM_LIST: PlatformInfo[] = Object.values(PLATFORMS)

const TOOL_ALIASES: Record<string, PlatformId> = {
  chatgpt: 'chatgpt',
  gpt: 'chatgpt',
  openai: 'chatgpt',
  claude: 'claude',
  gemini: 'gemini',
  grok: 'grok',
  meta: 'meta',
  metaai: 'meta',
}

export function parseToolAlias(raw: string): PlatformId | null {
  return TOOL_ALIASES[raw.trim().toLowerCase()] ?? null
}

/** Expand a canonical `(tool, id)` pair back into its upstream share URL. */
export function buildShareUrl(tool: PlatformId, rawId: string): string {
  const id = rawId.trim()
  switch (tool) {
    case 'chatgpt':
      return /^[a-z]{1,4}_/i.test(id)
        ? `https://chatgpt.com/s/${id}`
        : `https://chatgpt.com/share/${id}`
    case 'claude':
      return `https://claude.ai/share/${id}`
    case 'gemini':
      // Mixed-case tokens come from share.gemini.google/<token>, which redirects
      // to a lowercase hex id on gemini.google.com/share/<hex>.
      return /[A-Z]/.test(id)
        ? `https://share.gemini.google/${id}`
        : `https://gemini.google.com/share/${id}`
    case 'grok':
      return `https://grok.com/share/${id}`
    case 'meta':
      return `https://meta.ai/share/c/${id}`
  }
}

export function faviconFor(domain: string): string {
  return `https://www.google.com/s2/favicons?domain=${domain}&sz=64`
}

/** Detect a supported share platform from a URL or `{tool}/{id}` string. */
export function detectPlatform(raw: string): PlatformInfo | null {
  if (!raw) return null
  const trimmed = raw.trim()

  // Shorthand `{tool}/{id}` while typing
  const slashMatch = /^\/?([a-z]+)\/([A-Za-z0-9_-]+)\/?$/.exec(trimmed)
  if (slashMatch) {
    const tool = parseToolAlias(slashMatch[1]!)
    if (tool) return PLATFORMS[tool]
  }

  const candidate =
    !/^https?:\/\//i.test(trimmed) && /^[\w.-]+\.[a-z]{2,}\//i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed

  try {
    const parsed = new URL(candidate)
    const host = parsed.hostname.toLowerCase()
    if (host.endsWith('chatgpt.com') || host.endsWith('openai.com')) return PLATFORMS.chatgpt
    if (host.endsWith('claude.ai')) return PLATFORMS.claude
    if (
      host.endsWith('gemini.google.com') ||
      host === 'share.gemini.google' ||
      (host === 'g.co' && parsed.pathname.startsWith('/gemini/share'))
    )
      return PLATFORMS.gemini
    if (host.endsWith('grok.com') || host.endsWith('x.ai')) return PLATFORMS.grok
    if (host.endsWith('meta.ai')) return PLATFORMS.meta
  } catch {
    // not a URL
  }
  return null
}

export interface ReaderTarget {
  tool: PlatformId
  id: string
  url: string
  platform: PlatformInfo
}

const VALID_SHARE_ID = /^[A-Za-z0-9_-]{3,200}$/

export function isValidShareId(id: string): boolean {
  return VALID_SHARE_ID.test(id)
}

/**
 * Parse any accepted representation into canonical `{ tool, id, url }`:
 * - Full share URLs (`https://meta.ai/share/c/ZFb2Mi2dZI`, `share.gemini.google/…`)
 * - Scheme-less share URLs (`chatgpt.com/share/…`)
 * - Shorthand paths (`meta/ZFb2Mi2dZI`, `/gpt/68a1…`)
 * - Existing chatdump links (`https://chatdump.khrees.com/meta/ZFb2Mi2dZI`)
 */
export function toReaderParams(input: string): ReaderTarget | null {
  const value = input.trim()
  if (!value) return null

  // 1. Shorthand `{tool}/{id}` or `/{tool}/{id}`
  const shorthand = /^\/?([a-z]+)\/([^/?#\s]+)\/?$/.exec(value)
  if (shorthand) {
    const tool = parseToolAlias(shorthand[1]!)
    const id = shorthand[2]!
    if (tool && VALID_SHARE_ID.test(id)) {
      return {
        tool,
        id,
        url: buildShareUrl(tool, id),
        platform: PLATFORMS[tool],
      }
    }
  }

  // 2. Full URL (or scheme-less `domain.tld/...`)
  const withScheme =
    !/^https?:\/\//i.test(value) && /^[\w.-]+\.[a-z]{2,}\//i.test(value)
      ? `https://${value.replace(/^https?:\/+/i, '')}`
      : value.replace(/^(https?):\/+/i, '$1://')

  let parsedUrl: URL
  try {
    parsedUrl = new URL(withScheme)
  } catch {
    return null
  }

  // Preserve share.gemini.google/<token> before normalizeShareUrl rewrites its host
  if (parsedUrl.hostname.toLowerCase() === 'share.gemini.google') {
    const parts = parsedUrl.pathname.split('/').filter(Boolean)
    if (parts.length === 1 && VALID_SHARE_ID.test(parts[0]!)) {
      const id = parts[0]!
      return {
        tool: 'gemini',
        id,
        url: `https://share.gemini.google/${id}`,
        platform: PLATFORMS.gemini,
      }
    }
  }

  const normalized = tryNormalizeShareUrl(withScheme)
  if (normalized && VALID_SHARE_ID.test(normalized.shareId)) {
    return {
      tool: normalized.provider,
      id: normalized.shareId,
      url: normalized.url.toString(),
      platform: PLATFORMS[normalized.provider],
    }
  }

  // 3. A chatdump permalink itself (e.g. https://chatdump.khrees.com/meta/ZFb2Mi2dZI)
  const pathParts = parsedUrl.pathname.split('/').filter(Boolean)
  if (pathParts.length === 2) {
    const tool = parseToolAlias(pathParts[0]!)
    const id = pathParts[1]!
    if (tool && VALID_SHARE_ID.test(id)) {
      return {
        tool,
        id,
        url: buildShareUrl(tool, id),
        platform: PLATFORMS[tool],
      }
    }
  }

  return null
}

export type LinkCheck =
  | ({ ok: true } & ReaderTarget)
  | { ok: false; reason: 'empty' | 'invalid' | 'unsupported' }

/** Normalise user input and validate it as a supported share link or `{tool}/{id}`. */
export function checkShareLink(input: string): LinkCheck {
  const value = input.trim()
  if (!value) return { ok: false, reason: 'empty' }

  const target = toReaderParams(value)
  if (target) return { ok: true, ...target }

  const withScheme =
    !/^https?:\/\//i.test(value) && /^[\w.-]+\.[a-z]{2,}\//i.test(value)
      ? `https://${value}`
      : value
  try {
    new URL(withScheme)
    return { ok: false, reason: 'unsupported' }
  } catch {
    return { ok: false, reason: 'invalid' }
  }
}

/** Pull the first supported share URL or `{tool}/{id}` out of arbitrary pasted text. */
export function findShareLinkInText(text: string): ReaderTarget | null {
  const matches = text.match(/https?:\/\/[^\s<>"')]+/gi) ?? []
  for (const candidate of matches) {
    const cleaned = candidate.replace(/[.,!?;:)\]]+$/, '')
    const target = toReaderParams(cleaned)
    if (target) return target
  }
  return toReaderParams(text.replace(/[.,!?;:)\]]+$/, ''))
}
