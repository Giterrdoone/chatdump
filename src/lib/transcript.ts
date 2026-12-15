import { PLATFORMS, type PlatformId } from './platform'

export type MessageRole = 'user' | 'assistant' | 'system'

export interface TranscriptMessage {
  index: number
  role: MessageRole
  /** Raw heading text, e.g. "Assistant (GPT-4o)" */
  heading: string
  /** Display label: "You", model name, "System" */
  label: string
  content: string
}

export interface ParsedTranscript {
  /** Content before the first `## ` heading (title + metadata). */
  header: string
  title: string
  messages: TranscriptMessage[]
}

/** Split the conversation markdown on `## ` speaker headings. */
export function parseTranscript(markdown: string): ParsedTranscript {
  const parts = markdown.split(/^## /m)
  const header = (parts[0] ?? '').trim()
  const titleMatch = header.match(/^#\s+(.+)$/m)
  const messages: TranscriptMessage[] = []

  for (let i = 1; i < parts.length; i++) {
    const part = parts[i]!
    const nl = part.indexOf('\n')
    if (nl === -1) continue
    const heading = part.slice(0, nl).trim()
    const content = part.slice(nl + 1).trim()
    if (!content) continue
    const lower = heading.toLowerCase()
    let role: MessageRole | null = null
    if (lower.startsWith('assistant') || lower.startsWith('model')) role = 'assistant'
    else if (lower.startsWith('system')) role = 'system'
    else if (lower.startsWith('user') || lower.startsWith('you')) role = 'user'

    if (!role) {
      // Unknown `## ` heading inside a message: glue it back onto the previous one.
      const prev = messages.at(-1)
      if (prev) prev.content += `\n\n## ${heading}\n\n${content}`
      continue
    }

    const model = role === 'assistant' ? heading.match(/\(([^)]+)\)/)?.[1] : undefined
    messages.push({
      index: messages.length,
      role,
      heading,
      label: role === 'user' ? 'You' : role === 'system' ? 'System' : (model ?? 'Assistant'),
      content,
    })
  }

  return { header, title: titleMatch?.[1]?.trim() ?? '', messages }
}

export function countWords(text: string): number {
  const m = text.match(/\S+/g)
  return m ? m.length : 0
}

export function transcriptStats(parsed: ParsedTranscript) {
  const words = parsed.messages.reduce((n, m) => n + countWords(m.content), 0)
  return {
    messages: parsed.messages.length,
    words,
    readMinutes: Math.max(1, Math.round(words / 230)),
  }
}

/** First line of a message, stripped of markdown, for outline labels. */
export function snippet(text: string, max = 80): string {
  const line =
    text
      .replace(/```[\s\S]*?```/g, ' [code] ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '[image]')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[`*_>#]/g, '')
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) ?? ''
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}

/** Rebuild markdown from a subset of messages (keeps header). */
export function markdownForSelection(parsed: ParsedTranscript, indices: Iterable<number>): string {
  const set = new Set(indices)
  const body = parsed.messages
    .filter((m) => set.has(m.index))
    .map((m) => `## ${m.heading}\n\n${m.content}`)
    .join('\n\n')
  return parsed.header ? `${parsed.header}\n\n${body}` : body
}

export function messageMarkdown(m: TranscriptMessage): string {
  return `## ${m.heading}\n\n${m.content}`
}

/** Very small markdown → plain text conversion for "Copy as plain text". */
export function markdownToPlainText(markdown: string): string {
  return markdown
    .replace(/^```[^\n]*\n([\s\S]*?)```/gm, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]*)\)/g, '$1 ($2)')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(^|[^*])\*(?!\s)([^*\n]+)\*/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^>\s?/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // fall through
    }
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

export function slugify(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'conversation'
}

export function downloadMarkdown(markdown: string, title: string) {
  const blob = new Blob([markdown], { type: 'text/markdown' })
  const href = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = href
  a.download = `${slugify(title)}.md`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(href)
}

// ── Continue in a web app ─────────────────────────────────────────────────

export interface WebAppTarget {
  id: PlatformId
  name: string
  domain: string
  base: string
  promptUrl: (encoded: string) => string
}

function webAppTarget(
  id: PlatformId,
  base: string,
  promptUrl: (encoded: string) => string,
): WebAppTarget {
  return {
    id,
    name: PLATFORMS[id].name,
    domain: PLATFORMS[id].domain,
    base,
    promptUrl,
  }
}

export const WEB_APP_TARGETS: WebAppTarget[] = [
  webAppTarget('chatgpt', 'https://chatgpt.com/', (e) => `https://chatgpt.com/?prompt=${e}`),
  webAppTarget('claude', 'https://claude.ai/new', (e) => `https://claude.ai/new?q=${e}`),
  webAppTarget('gemini', 'https://gemini.google.com/', (e) => `https://gemini.google.com/?prompt=${e}`),
  webAppTarget('grok', 'https://grok.com/', (e) => `https://grok.com/?prompt=${e}`),
  webAppTarget('meta', 'https://www.meta.ai/', (e) => `https://www.meta.ai/?prompt=${e}`),
]

/** Prompts longer than this are copied only (URLs would be too long). */
export const MAX_PROMPT_URL_CHARS = 8000

export function webAppUrl(target: WebAppTarget, context: string): string {
  return context.length > MAX_PROMPT_URL_CHARS
    ? target.base
    : target.promptUrl(encodeURIComponent(context))
}

/** Convert transcript markdown to chat-API messages. */
export function transcriptToChatMessages(
  markdown: string,
): { role: 'system' | 'user' | 'assistant'; content: string }[] {
  return parseTranscript(markdown).messages.map((m) => ({ role: m.role, content: m.content }))
}
