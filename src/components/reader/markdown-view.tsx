import { useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Sparkles,
} from 'lucide-react'
import { splitMarkdownForPreview } from '@/lib/markdown-preview'
import { CHATGPT_IMAGE_PROXY_PATH, extractFileIdFromOaiUrl } from '@/lib/chatgpt-images'
import { CLIENT_FP_HEADER } from '@/lib/free-quota-constants'
import { getClientDeviceFingerprint } from '@/lib/client-fp'
import {
  copyImagePixelsToClipboard,
  downloadImageFromUrls,
  getCachedImageDescription,
  getClientVisionThumbnail,
  saveCachedImageDescription,
} from '@/lib/image-tools'
import { getSettings } from '@/lib/settings-store'
import { copyText } from '@/lib/transcript'
import { useAppShell } from '@/components/app/app-shell'

function readCurrentChatGptShareId(): string | null {
  if (typeof window === 'undefined') return null
  const match = /^\/(?:chatgpt|gpt)\/([A-Za-z0-9_-]{8,120})\/?$/.exec(
    window.location.pathname,
  )
  return match ? match[1]! : null
}

export function buildImageCandidates(src: string | undefined): string[] {
  if (!src) return []
  const candidates = new Set<string>()
  const trimmed = src.trim()
  if (!trimmed) return []
  candidates.add(trimmed)

  try {
    const url = new URL(trimmed)
    if (url.hostname === 'grok.com' && /^\/users\/.+/u.test(url.pathname)) {
      candidates.add(`https://assets.grok.com${url.pathname}`)
      candidates.add(`https://assets.grokusercontent.com${url.pathname}`)
    } else if (url.hostname === 'assets.grok.com' && /^\/users\/.+/u.test(url.pathname)) {
      candidates.add(`https://assets.grokusercontent.com${url.pathname}`)
    } else if (url.hostname.toLowerCase().endsWith('.oaiusercontent.com')) {
      const fileId = extractFileIdFromOaiUrl(trimmed)
      const shareId = readCurrentChatGptShareId()
      if (fileId && shareId) {
        candidates.add(
          `${CHATGPT_IMAGE_PROXY_PATH}?shareId=${encodeURIComponent(shareId)}&fileId=${encodeURIComponent(fileId)}`,
        )
      }
    }
  } catch {
    if (/^users\/.+/u.test(trimmed)) {
      candidates.add(`https://assets.grok.com/${trimmed}`)
      candidates.add(`https://assets.grokusercontent.com/${trimmed}`)
    }
  }

  return [...candidates]
}

function getImageReferrerPolicy(
  src: string | undefined,
): React.ImgHTMLAttributes<HTMLImageElement>['referrerPolicy'] | undefined {
  if (!src) return undefined
  try {
    const url = new URL(src)
    if (
      url.hostname.endsWith('googleusercontent.com') ||
      url.hostname === 'lh3.googleusercontent.com' ||
      url.hostname.endsWith('oaiusercontent.com') ||
      url.hostname === 'chatgpt.com'
    ) {
      return 'no-referrer'
    }
  } catch {
    return undefined
  }
  return undefined
}

export function PreviewImage(props: React.ImgHTMLAttributes<HTMLImageElement>) {
  const { toast, openSettings } = useAppShell()
  const candidates = useMemo(() => buildImageCandidates(props.src), [props.src])
  const [candidateIndex, setCandidateIndex] = useState(0)
  const [imgCopied, setImgCopied] = useState(false)
  const [isCopying, setIsCopying] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [isDescribing, setIsDescribing] = useState(false)
  const [description, setDescription] = useState<string | null>(() =>
    props.src ? getCachedImageDescription(props.src) : null,
  )
  const [descCopied, setDescCopied] = useState(false)

  useEffect(() => {
    setDescription(props.src ? getCachedImageDescription(props.src) : null)
  }, [props.src])

  // Sync if described externally (e.g. "Copy Markdown + image descriptions" in top bar)
  useEffect(() => {
    function onDescribed() {
      if (props.src) {
        const next = getCachedImageDescription(props.src)
        if (next) setDescription(next)
      }
    }
    window.addEventListener('chatdump:image-described', onDescribed)
    return () => window.removeEventListener('chatdump:image-described', onDescribed)
  }, [props.src])

  const currentSrc = candidates[candidateIndex] ?? props.src
  const openHref = candidates[0] ?? props.src
  const referrerPolicy = getImageReferrerPolicy(currentSrc)

  async function handleCopyPixels() {
    if (candidates.length === 0 || isCopying) return
    setIsCopying(true)
    try {
      const ok = await copyImagePixelsToClipboard(candidates)
      if (ok) {
        setImgCopied(true)
        toast('Image copied — press ⌘V in any AI chat to attach it')
        window.setTimeout(() => setImgCopied(false), 1800)
      } else {
        toast('Could not copy image to clipboard', { kind: 'error' })
      }
    } finally {
      setIsCopying(false)
    }
  }

  async function handleDownload() {
    if (candidates.length === 0 || isDownloading) return
    setIsDownloading(true)
    try {
      const ok = await downloadImageFromUrls(candidates, props.alt || 'shared-image')
      if (ok) toast('Downloaded image')
      else toast('Could not download image', { kind: 'error' })
    } finally {
      setIsDownloading(false)
    }
  }

  async function handleDescribe() {
    if (!props.src || isDescribing) return
    if (description) return

    setIsDescribing(true)
    try {
      const thumb = await getClientVisionThumbnail(candidates)
      if (!thumb) {
        toast('Could not read image pixels to describe', { kind: 'error' })
        return
      }
      const apiKey = getSettings().geminiKey.trim() || undefined
      const res = await fetch('/api/summarize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [CLIENT_FP_HEADER]: getClientDeviceFingerprint(),
        },
        body: JSON.stringify({
          markdown: `Image title: ${props.alt || 'Shared image'}`,
          style: 'describe-image',
          images: [{ mimeType: thumb.mimeType, data: thumb.base64 }],
          apiKey,
        }),
      })
      const data = (await res.json()) as {
        summary?: string
        error?: string
        quotaExceeded?: boolean
      }
      if (!res.ok || !data.summary) {
        if (data.quotaExceeded || data.error?.includes('Missing Gemini API key')) {
          toast(data.error || 'Needs a Gemini key', {
            kind: 'error',
            action: { label: 'Set up key', run: () => openSettings('summary') },
          })
        } else {
          toast(data.error || 'Could not describe image', { kind: 'error' })
        }
        return
      }

      saveCachedImageDescription(props.src, data.summary)
      setDescription(data.summary)
      window.dispatchEvent(new CustomEvent('chatdump:image-described'))
    } catch {
      toast('Could not describe image', { kind: 'error' })
    } finally {
      setIsDescribing(false)
    }
  }

  async function handleCopyDescription() {
    if (!description) return
    const ok = await copyText(description)
    if (ok) {
      setDescCopied(true)
      toast('Copied image description')
      window.setTimeout(() => setDescCopied(false), 1600)
    }
  }

  const actionBtnClass =
    'inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-paper-solid px-2.5 font-sans text-[0.72rem] font-medium text-ink-muted transition-colors hover:border-line-strong hover:bg-paper-solid-inset hover:text-ink disabled:opacity-50'

  return (
    <span className="preview-image-wrapper">
      <img
        {...props}
        decoding="async"
        loading="lazy"
        referrerPolicy={referrerPolicy}
        src={currentSrc}
        onError={() => {
          if (candidateIndex < candidates.length - 1) {
            setCandidateIndex(candidateIndex + 1)
          }
        }}
      />

      <span className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleCopyPixels()}
          disabled={isCopying}
          className={actionBtnClass}
          title="Copy actual image pixels so ⌘V attaches it in Gemini, Claude, or ChatGPT"
        >
          {isCopying ? (
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          ) : imgCopied ? (
            <Check className="h-3 w-3 text-emerald-500" aria-hidden="true" />
          ) : (
            <ImageIcon className="h-3 w-3" aria-hidden="true" />
          )}
          <span>{imgCopied ? 'Copied image' : 'Copy image'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={isDownloading}
          className={actionBtnClass}
        >
          {isDownloading ? (
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-3 w-3" aria-hidden="true" />
          )}
          <span>Download</span>
        </button>

        {!description ? (
          <button
            type="button"
            onClick={() => void handleDescribe()}
            disabled={isDescribing}
            className={actionBtnClass}
            title="Generate a text description so Markdown exports carry visual context"
          >
            {isDescribing ? (
              <Loader2 className="h-3 w-3 animate-spin text-accent" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3 w-3 text-accent" aria-hidden="true" />
            )}
            <span>{isDescribing ? 'Describing…' : 'Describe'}</span>
          </button>
        ) : null}

        {openHref ? (
          <a
            href={openHref}
            rel="noreferrer"
            target="_blank"
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 font-sans text-[0.72rem] font-medium text-ink-soft no-underline transition-colors hover:bg-paper-inset hover:text-ink"
          >
            <span>Open</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        ) : null}
      </span>

      {description ? (
        <span className="flex items-start justify-between gap-2 rounded-lg border border-line bg-paper-inset px-3 py-2 font-sans text-[0.8rem] leading-relaxed text-ink-muted">
          <span>
            <strong className="font-semibold text-ink">Image description: </strong>
            {description}
          </span>
          <button
            type="button"
            onClick={() => void handleCopyDescription()}
            title="Copy description"
            aria-label="Copy image description"
            className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded text-ink-soft hover:bg-paper-solid hover:text-ink"
          >
            {descCopied ? (
              <Check className="h-3 w-3 text-emerald-500" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
        </span>
      ) : null}
    </span>
  )
}

export function CodeBlock({
  children,
  lang,
  rawCode,
  ...props
}: {
  children: React.ReactNode
  lang?: string
  rawCode: string
} & React.HTMLAttributes<HTMLPreElement>) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timerRef.current), [])

  async function handleCopy(e: React.MouseEvent) {
    e.stopPropagation()
    const ok = await copyText(rawCode)
    if (ok) {
      setCopied(true)
      window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1600)
    }
  }

  return (
    <div className="code-block-wrapper group/code">
      <div className="code-block-lang flex items-center justify-between">
        <span className="select-none font-mono text-[0.68rem] uppercase tracking-wider text-slate-400">
          {lang || 'Code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? 'Code copied to clipboard' : 'Copy code'}
          className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 font-sans text-[0.68rem] font-medium text-slate-400 transition-[transform,background-color,color] duration-150 ease-snappy hover:bg-white/10 hover:text-slate-100 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent active:scale-[0.97]"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              <span className="font-medium text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre {...props}>{children}</pre>
    </div>
  )
}

function getTextContent(child: React.ReactNode): string {
  if (typeof child === 'string') return child
  if (typeof child === 'number') return String(child)
  if (!child) return ''
  if (Array.isArray(child)) return child.map(getTextContent).join('')
  if (typeof child === 'object' && child !== null && 'props' in child) {
    const el = child as unknown as { props: { children?: React.ReactNode } }
    return getTextContent(el.props.children)
  }
  return ''
}

const mdComponents: React.ComponentProps<typeof ReactMarkdown>['components'] = {
  a: ({ node: _node, ...props }) => <a {...props} rel="noreferrer" target="_blank" />,
  img: ({ node: _node, ...props }) => <PreviewImage {...props} />,
  pre: ({ node: _node, children, ...props }) => {
    const textContent = getTextContent(children)
    if (!textContent.trim()) return null
    let lang: string | undefined
    const firstChild = Array.isArray(children) ? children[0] : children
    if (firstChild && typeof firstChild === 'object' && 'props' in firstChild) {
      const el = firstChild as unknown as { props: { className?: string } }
      const cls = el.props.className
      if (typeof cls === 'string') {
        const match = cls.match(/language-(\S+)/)
        if (match) lang = match[1]
      }
    }
    return (
      <CodeBlock lang={lang} rawCode={textContent} {...props}>
        {children}
      </CodeBlock>
    )
  },
  hr: ({ node: _node, ...props }) => <hr {...props} />,
}

export function MarkdownBlocks({ content }: { content: string }) {
  const segments = useMemo(() => splitMarkdownForPreview(content), [content])

  return (
    <>
      {segments.map((segment, segIdx) => {
        if (segment.kind === 'table') {
          const tableMd = [
            `| ${segment.headers.join(' | ')} |`,
            `| ${segment.headers.map(() => '---').join(' | ')} |`,
            ...segment.rows.map((row) => `| ${row.join(' | ')} |`),
          ].join('\n')
          return (
            <div className="table-scroll-wrapper" key={`seg-table-${segIdx}`}>
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  table: ({ node: _node, ...props }) => <table {...props} />,
                }}
              >
                {tableMd}
              </ReactMarkdown>
            </div>
          )
        }
        return (
          <ReactMarkdown
            key={`seg-md-${segIdx}`}
            remarkPlugins={[remarkGfm]}
            rehypePlugins={[rehypeHighlight]}
            components={mdComponents}
          >
            {segment.content}
          </ReactMarkdown>
        )
      })}
    </>
  )
}
