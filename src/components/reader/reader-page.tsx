import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  Code,
  Copy,
  Download,
  ExternalLink,
  FileEdit,
  FileText,
  Image as ImageIcon,
  Link2,
  MessageSquare,
  PanelLeft,
  PanelRight,
  RefreshCw,
  Settings,
  Sparkles,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  convertShare,
  getCachedResult,
  setCachedResult,
  type ConversionResult,
} from '@/lib/conversion'
import { renderConversationToMarkdown } from '@/lib/render'
import { CLIENT_FP_HEADER } from '@/lib/free-quota-constants'
import { getClientDeviceFingerprint } from '@/lib/client-fp'
import {
  analyzeImageShare,
  copyImagePixelsToClipboard,
  getCachedImageDescription,
  getClientVisionThumbnail,
  injectImageDescriptionsIntoMarkdown,
  readImageDescriptions,
  saveCachedImageDescription,
} from '@/lib/image-tools'
import { saveToLibrary, useLibrary } from '@/lib/library'
import { getSettings } from '@/lib/settings-store'
import {
  buildShareUrl,
  findShareLinkInText,
  PLATFORMS,
  toReaderParams,
  type PlatformId,
} from '@/lib/platform'
import {
  copyText,
  downloadMarkdown,
  markdownForSelection,
  markdownToPlainText,
  MAX_PROMPT_URL_CHARS,
  parseTranscript,
  snippet,
  transcriptStats,
  WEB_APP_TARGETS,
  webAppUrl,
  type TranscriptMessage,
  type WebAppTarget,
} from '@/lib/transcript'
import { isTypingTarget, useAppShell, useCommands } from '@/components/app/app-shell'
import { ReaderTopBar, SelectionBar } from '@/components/reader/top-bar'
import { OutlineRail } from '@/components/reader/outline-rail'
import { buildImageCandidates } from '@/components/reader/markdown-view'
import { Transcript, TranscriptSkeleton } from '@/components/reader/transcript'
import { CompanionPanel, type CompanionTab } from '@/components/reader/companion-panel'
import { ContextSheet } from '@/components/reader/context-sheet'
import type { ContinuationMessage } from '@/components/reader/chat-tab'

export function ReaderView({ tool, id }: { tool: PlatformId; id: string }) {
  const navigate = useNavigate()
  const library = useLibrary()
  const { toast, openSettings } = useAppShell()

  const platform = PLATFORMS[tool]
  const normalizedUrl = useMemo(() => buildShareUrl(tool, id), [tool, id])

  const [result, setResult] = useState<ConversionResult | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadingStatus, setLoadingStatus] = useState('Fetching share page…')
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const [viewMode, setViewMode] = useState<'preview' | 'source'>('preview')
  const [outlineOpen, setOutlineOpen] = useState(true)
  const [companionOpen, setCompanionOpen] = useState(false)
  const [companionTab, setCompanionTab] = useState<CompanionTab>('summary')
  const [contextSheetOpen, setContextSheetOpen] = useState(false)
  const [warningsDismissed, setWarningsDismissed] = useState(false)

  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(() => new Set())
  const [activeTurnIndex, setActiveTurnIndex] = useState<number | null>(null)
  const [draftRequest, setDraftRequest] = useState<{ id: number; text: string } | null>(null)
  const [continuationMessages, setContinuationMessages] = useState<ContinuationMessage[]>([])
  const [imageDescVersion, setImageDescVersion] = useState(0)
  const [isDescribingImages, setIsDescribingImages] = useState(false)

  useEffect(() => {
    const onDescribed = () => setImageDescVersion((v) => v + 1)
    window.addEventListener('chatdump:image-described', onDescribed)
    return () => window.removeEventListener('chatdump:image-described', onDescribed)
  }, [])

  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const draftCounterRef = useRef(0)

  useEffect(() => {
    let cancelled = false
    setSelectedIndices(new Set())
    setActiveTurnIndex(null)
    setWarningsDismissed(false)
    setContinuationMessages([])
    setError(null)

    if (attempt === 0) {
      const cached = getCachedResult(normalizedUrl)
      if (cached) {
        setResult(cached)
        setIsLoading(false)
        const parsedCached = parseTranscript(cached.markdown)
        saveToLibrary({
          url: cached.conversation?.sourceUrl || normalizedUrl,
          title: cached.conversation?.title || parsedCached.title || '',
          platform: tool,
          messageCount: parsedCached.messages.length,
        })
        return
      }
    }

    setResult(null)
    setIsLoading(true)
    setLoadingStatus('Fetching share page…')

    const statusTimer = window.setTimeout(() => {
      if (!cancelled) setLoadingStatus('Extracting messages…')
    }, 1800)

    convertShare({ data: { url: normalizedUrl } })
      .then((res) => {
        if (cancelled) return
        setResult(res)
        const canonicalSource = res.conversation?.sourceUrl || normalizedUrl
        setCachedResult(normalizedUrl, res)
        if (canonicalSource !== normalizedUrl) {
          setCachedResult(canonicalSource, res)
        }
        const parsedRes = parseTranscript(res.markdown)
        saveToLibrary({
          url: canonicalSource,
          title: res.conversation?.title || parsedRes.title || '',
          platform: tool,
          messageCount: parsedRes.messages.length,
        })
        // If a shortlink (e.g. share.gemini.google/<token>) resolved to a canonical ID, update the URL bar cleanly
        const resolvedTarget = toReaderParams(canonicalSource)
        if (
          resolvedTarget &&
          (resolvedTarget.tool !== tool || resolvedTarget.id !== id)
        ) {
          void navigate({
            to: '/$tool/$id',
            params: { tool: resolvedTarget.tool, id: resolvedTarget.id },
            replace: true,
          })
        }
      })
      .catch((cause) => {
        if (cancelled) return
        setError(cause instanceof Error ? cause.message : 'Conversion failed.')
      })
      .finally(() => {
        window.clearTimeout(statusTimer)
        if (!cancelled) setIsLoading(false)
      })

    return () => {
      cancelled = true
      window.clearTimeout(statusTimer)
    }
  }, [normalizedUrl, tool, id, attempt, navigate])

  const markdown = useMemo(() => {
    if (!result) return ''
    if (result.conversation) {
      try {
        return renderConversationToMarkdown(result.conversation)
      } catch {
        return result.markdown
      }
    }
    return result.markdown
  }, [result])

  const parsed = useMemo(() => parseTranscript(markdown), [markdown])
  const stats = useMemo(() => transcriptStats(parsed), [parsed])
  const title =
    result?.conversation?.title || parsed.title || `${platform.name} conversation`
  const hasContent = markdown.length > 0
  const sourceUrl = result?.conversation?.sourceUrl || normalizedUrl

  const baseActiveMarkdown = useMemo(() => {
    if (selectedIndices.size === 0) return markdown
    return markdownForSelection(parsed, selectedIndices)
  }, [markdown, parsed, selectedIndices])

  // Automatically fold in any cached image descriptions so Copy / Continue-in carry visual context
  const activeMarkdown = useMemo(() => {
    void imageDescVersion
    return injectImageDescriptionsIntoMarkdown(baseActiveMarkdown, readImageDescriptions())
  }, [baseActiveMarkdown, imageDescVersion])

  const imageAnalysis = useMemo(
    () => analyzeImageShare(baseActiveMarkdown),
    [baseActiveMarkdown],
  )

  const handoffContext = useMemo(() => {
    if (continuationMessages.length === 0) return activeMarkdown
    const appended = continuationMessages
      .map((m) => `## ${m.role === 'user' ? 'User' : m.model || 'Assistant'}\n\n${m.content}`)
      .join('\n\n')
    return `${activeMarkdown}\n\n${appended}`
  }, [activeMarkdown, continuationMessages])

  useEffect(() => {
    const container = scrollContainerRef.current
    if (!container || !hasContent || viewMode !== 'preview') return

    const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-turn-index]'))
    if (nodes.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]) {
          const idx = Number(visible[0].target.getAttribute('data-turn-index'))
          if (!Number.isNaN(idx)) setActiveTurnIndex(idx)
        }
      },
      {
        root: container,
        rootMargin: '-10% 0px -70% 0px',
        threshold: 0,
      },
    )

    nodes.forEach((n) => observer.observe(n))
    return () => observer.disconnect()
  }, [hasContent, viewMode, parsed.messages.length])

  const jumpToTurn = useCallback((index: number) => {
    setViewMode('preview')
    setActiveTurnIndex(index)
    window.requestAnimationFrame(() => {
      document
        .getElementById(`turn-${index}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }, [])

  const handleCopyMarkdown = useCallback(async () => {
    if (!activeMarkdown) return false
    const ok = await copyText(activeMarkdown)
    if (ok) {
      toast(
        selectedIndices.size > 0
          ? `Copied ${selectedIndices.size} selected message${selectedIndices.size === 1 ? '' : 's'}`
          : 'Copied Markdown',
      )
    } else {
      toast('Could not copy to clipboard', { kind: 'error' })
    }
    return ok
  }, [activeMarkdown, selectedIndices.size, toast])

  const handleCopyPlainText = useCallback(async () => {
    if (!activeMarkdown) return
    const ok = await copyText(markdownToPlainText(activeMarkdown))
    if (ok) toast('Copied as plain text')
    else toast('Could not copy to clipboard', { kind: 'error' })
  }, [activeMarkdown, toast])

  const handleCopyPrimaryImage = useCallback(async () => {
    const primary = imageAnalysis.images[0]
    if (!primary) return
    const ok = await copyImagePixelsToClipboard(buildImageCandidates(primary.url))
    if (ok) toast('Image copied — press ⌘V in any AI chat to attach it')
    else toast('Could not copy image to clipboard', { kind: 'error' })
  }, [imageAnalysis.images, toast])

  const handleCopyWithImageDescriptions = useCallback(async () => {
    if (!baseActiveMarkdown || isDescribingImages) return
    const targets = imageAnalysis.images.slice(0, 3)
    const missing = targets.filter((img) => !getCachedImageDescription(img.url))

    if (missing.length > 0) {
      setIsDescribingImages(true)
      toast(`Describing ${missing.length} image${missing.length === 1 ? '' : 's'}…`, {
        kind: 'info',
      })
      try {
        const apiKey = getSettings().geminiKey.trim() || undefined
        for (const img of missing) {
          const thumb = await getClientVisionThumbnail(buildImageCandidates(img.url))
          if (!thumb) continue
          const res = await fetch('/api/summarize', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              [CLIENT_FP_HEADER]: getClientDeviceFingerprint(),
            },
            body: JSON.stringify({
              markdown: `Image title: ${img.alt || title}`,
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
          saveCachedImageDescription(img.url, data.summary)
        }
        window.dispatchEvent(new CustomEvent('chatdump:image-described'))
      } finally {
        setIsDescribingImages(false)
      }
    }

    const enriched = injectImageDescriptionsIntoMarkdown(
      baseActiveMarkdown,
      readImageDescriptions(),
    )
    const ok = await copyText(enriched)
    if (ok) toast('Copied Markdown with image descriptions')
    else toast('Could not copy to clipboard', { kind: 'error' })
  }, [baseActiveMarkdown, imageAnalysis.images, isDescribingImages, openSettings, title, toast])

  const handleCopyPermalink = useCallback(async () => {
    const permalink = `${window.location.origin}/${tool}/${id}`
    const ok = await copyText(permalink)
    if (ok) toast(`Copied ${tool}/${id} link`)
    else toast('Could not copy link', { kind: 'error' })
  }, [tool, id, toast])

  const handleDownload = useCallback(() => {
    if (!activeMarkdown) return
    downloadMarkdown(activeMarkdown, title)
    toast('Downloaded .md file')
  }, [activeMarkdown, title, toast])

  const handleOpenWebApp = useCallback(
    async (target: WebAppTarget) => {
      if (!handoffContext) return

      // For image-only shares (e.g. ChatGPT `/s/m_…`), copying an internal image URL
      // as text is unusable in Gemini/Claude/ChatGPT. Copy the actual image pixels
      // to the clipboard so ⌘V attaches the picture, and pass a clean text prompt via URL.
      if (imageAnalysis.isImageOnly && imageAnalysis.images[0]) {
        const img = imageAnalysis.images[0]
        const desc = getCachedImageDescription(img.url)
        const promptLines = [
          `Shared image: "${img.alt || title}" (from ${sourceUrl}).`,
          desc ? `Visual description: ${desc}` : '(I am pasting the image below.)',
        ]
        const cleanPrompt = promptLines.join('\n')
        const copiedPixels = await copyImagePixelsToClipboard(buildImageCandidates(img.url))
        window.open(webAppUrl(target, cleanPrompt), '_blank', 'noopener,noreferrer')
        if (copiedPixels) {
          toast(`Image copied — press ⌘V in ${target.name} to attach it`, { duration: 5500 })
        } else {
          await copyText(cleanPrompt)
          toast(`Opened ${target.name} — use Copy image to attach the picture`, {
            duration: 5000,
          })
        }
        return
      }

      await copyText(handoffContext)
      window.open(webAppUrl(target, handoffContext), '_blank', 'noopener,noreferrer')
      toast(
        handoffContext.length > MAX_PROMPT_URL_CHARS
          ? `Copied to clipboard — paste into ${target.name}`
          : `Copied & opened in ${target.name}`,
      )
    },
    [handoffContext, imageAnalysis, sourceUrl, title, toast],
  )

  const handleToggleSelect = useCallback((index: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }, [])

  const handleAskAbout = useCallback((msg: TranscriptMessage) => {
    const quoted = snippet(msg.content, 160)
    const draft = `Regarding ${msg.label}'s message ("${quoted}"):\n\n`
    setDraftRequest({ id: ++draftCounterRef.current, text: draft })
    setCompanionTab('chat')
    setCompanionOpen(true)
  }, [])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return
      const key = e.key.toLowerCase()

      if (key === '/') {
        e.preventDefault()
        void navigate({ to: '/' })
        return
      }
      if (key === 'l') {
        e.preventDefault()
        void handleCopyPermalink()
        return
      }
      if (!hasContent) return

      if (key === 'c') {
        e.preventDefault()
        void handleCopyMarkdown()
      } else if (key === 'd') {
        e.preventDefault()
        handleDownload()
      } else if (key === 's') {
        e.preventDefault()
        setViewMode((m) => (m === 'preview' ? 'source' : 'preview'))
      } else if (e.key === '.') {
        e.preventDefault()
        setCompanionOpen((o) => !o)
      } else if (key === 'j' || key === 'k') {
        if (parsed.messages.length === 0) return
        e.preventDefault()
        const current = activeTurnIndex ?? -1
        const nextIdx =
          key === 'j'
            ? Math.min(parsed.messages.length - 1, current + 1)
            : Math.max(0, current <= 0 ? 0 : current - 1)
        jumpToTurn(nextIdx)
      }
    }

    function onPaste(e: ClipboardEvent) {
      if (isTypingTarget(e.target)) return
      const text = e.clipboardData?.getData('text') ?? ''
      const found = findShareLinkInText(text)
      if (found && (found.tool !== tool || found.id !== id)) {
        e.preventDefault()
        void navigate({ to: '/$tool/$id', params: { tool: found.tool, id: found.id } })
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('paste', onPaste)
    }
  }, [
    activeTurnIndex,
    handleCopyMarkdown,
    handleCopyPermalink,
    handleDownload,
    hasContent,
    id,
    jumpToTurn,
    navigate,
    parsed.messages.length,
    tool,
  ])

  const readerCommands = useMemo(
    () => [
      ...(imageAnalysis.images.length === 1
        ? [
            {
              id: 'reader:copy-image',
              label: 'Copy image pixels to clipboard',
              group: 'Export',
              icon: <ImageIcon />,
              keywords: 'picture photo png paste',
              run: () => void handleCopyPrimaryImage(),
            },
          ]
        : []),
      ...(imageAnalysis.images.length > 0
        ? [
            {
              id: 'reader:copy-with-descriptions',
              label: 'Copy Markdown + AI image descriptions',
              group: 'Export',
              icon: <Sparkles />,
              keywords: 'describe vision caption alt',
              run: () => void handleCopyWithImageDescriptions(),
            },
          ]
        : []),
      {
        id: 'reader:copy',
        label:
          selectedIndices.size > 0
            ? `Copy ${selectedIndices.size} selected messages`
            : 'Copy Markdown',
        group: 'Export',
        icon: <Copy />,
        hint: 'C',
        run: () => void handleCopyMarkdown(),
      },
      {
        id: 'reader:copy-plain',
        label: 'Copy as plain text',
        group: 'Export',
        icon: <FileText />,
        run: () => void handleCopyPlainText(),
      },
      {
        id: 'reader:copy-permalink',
        label: `Copy chatdump link (/${tool}/${id})`,
        group: 'Export',
        icon: <Link2 />,
        hint: 'L',
        keywords: 'permalink share url',
        run: () => void handleCopyPermalink(),
      },
      {
        id: 'reader:download',
        label: 'Download .md file',
        group: 'Export',
        icon: <Download />,
        hint: 'D',
        run: handleDownload,
      },
      {
        id: 'reader:summary',
        label: 'Open AI Summary',
        group: 'Companion',
        icon: <Sparkles />,
        run: () => {
          setCompanionTab('summary')
          setCompanionOpen(true)
        },
      },
      {
        id: 'reader:chat',
        label: 'Chat with this conversation',
        group: 'Companion',
        icon: <MessageSquare />,
        hint: '.',
        run: () => {
          setCompanionTab('chat')
          setCompanionOpen(true)
        },
      },
      {
        id: 'reader:review-context',
        label: 'Review & edit context before continuing',
        group: 'Continue in',
        icon: <FileEdit />,
        run: () => setContextSheetOpen(true),
      },
      ...WEB_APP_TARGETS.map((target) => ({
        id: `reader:open:${target.id}`,
        label: `Continue in ${target.name}`,
        group: 'Continue in',
        icon: <ExternalLink />,
        keywords: `share open ${target.name}`,
        run: () => void handleOpenWebApp(target),
      })),
      {
        id: 'reader:toggle-view',
        label: viewMode === 'source' ? 'Show rendered preview' : 'View Markdown source',
        group: 'View',
        icon: <Code />,
        hint: 'S',
        run: () => setViewMode((m) => (m === 'preview' ? 'source' : 'preview')),
      },
      {
        id: 'reader:toggle-outline',
        label: outlineOpen ? 'Hide outline rail' : 'Show outline rail',
        group: 'View',
        icon: <PanelLeft />,
        run: () => setOutlineOpen((o) => !o),
      },
      {
        id: 'reader:toggle-companion',
        label: companionOpen ? 'Close companion panel' : 'Open companion panel',
        group: 'View',
        icon: <PanelRight />,
        hint: '.',
        run: () => setCompanionOpen((o) => !o),
      },
      {
        id: 'reader:new',
        label: 'Convert a new share link',
        group: 'Navigation',
        icon: <Link2 />,
        hint: '/',
        run: () => void navigate({ to: '/' }),
      },
      {
        id: 'reader:settings',
        label: 'Keys & models',
        group: 'Settings',
        icon: <Settings />,
        keywords: 'api key gemini openai anthropic ollama',
        run: () => openSettings('summary'),
      },
      ...library
        .filter((e) => e.url !== sourceUrl && e.url !== normalizedUrl)
        .slice(0, 6)
        .map((entry) => {
          const target = toReaderParams(entry.url)
          return {
            id: `reader:lib:${entry.url}`,
            label: entry.title.trim() || entry.url,
            group: 'Library',
            icon: <FileText />,
            run: () => {
              if (target) {
                void navigate({
                  to: '/$tool/$id',
                  params: { tool: target.tool, id: target.id },
                })
              } else {
                void navigate({ to: '/view', search: { u: entry.url } })
              }
            },
          }
        }),
    ],
    [
      companionOpen,
      handleCopyMarkdown,
      handleCopyPermalink,
      handleCopyPlainText,
      handleCopyPrimaryImage,
      handleCopyWithImageDescriptions,
      handleDownload,
      handleOpenWebApp,
      id,
      imageAnalysis.images.length,
      library,
      navigate,
      normalizedUrl,
      openSettings,
      outlineOpen,
      selectedIndices.size,
      sourceUrl,
      tool,
      viewMode,
    ],
  )
  useCommands('reader', readerCommands)

  const warnings = result?.warnings ?? []

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-paper">
      <ReaderTopBar
        title={isLoading ? 'Loading conversation…' : title}
        sourceUrl={sourceUrl}
        platform={platform}
        messageCount={stats.messages}
        readMinutes={stats.readMinutes}
        hasContent={hasContent}
        viewMode={viewMode}
        outlineOpen={outlineOpen}
        companionOpen={companionOpen}
        selectedCount={selectedIndices.size}
        imageCount={imageAnalysis.images.length}
        isImageOnly={imageAnalysis.isImageOnly}
        isDescribingImages={isDescribingImages}
        onToggleOutline={() => setOutlineOpen((o) => !o)}
        onToggleCompanion={() => setCompanionOpen((o) => !o)}
        onOpenChatHere={() => {
          setCompanionTab('chat')
          setCompanionOpen(true)
        }}
        onOpenSummary={() => {
          setCompanionTab('summary')
          setCompanionOpen(true)
        }}
        onOpenWebApp={(target) => void handleOpenWebApp(target)}
        onReviewContext={() => setContextSheetOpen(true)}
        onCopyMarkdown={handleCopyMarkdown}
        onCopyWithImageDescriptions={() => void handleCopyWithImageDescriptions()}
        onCopyPrimaryImage={() => void handleCopyPrimaryImage()}
        onCopyPlainText={() => void handleCopyPlainText()}
        onCopyPermalink={() => void handleCopyPermalink()}
        onDownload={handleDownload}
        onToggleViewMode={() => setViewMode((m) => (m === 'preview' ? 'source' : 'preview'))}
        onOpenSettings={() => openSettings('summary')}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {outlineOpen && hasContent ? (
          <OutlineRail
            messages={parsed.messages}
            activeTurnIndex={activeTurnIndex}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            onJumpToTurn={jumpToTurn}
          />
        ) : null}

        <div
          ref={scrollContainerRef}
          className="flex min-w-0 flex-1 flex-col overflow-y-auto"
        >
          <SelectionBar
            count={selectedIndices.size}
            total={parsed.messages.length}
            onSelectAll={() =>
              setSelectedIndices(new Set(parsed.messages.map((m) => m.index)))
            }
            onClear={() => setSelectedIndices(new Set())}
            onCopy={() => void handleCopyMarkdown()}
            onDownload={handleDownload}
            onChatWithSelected={() => {
              setCompanionTab('chat')
              setCompanionOpen(true)
            }}
          />

          <div className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
            {isLoading ? <TranscriptSkeleton status={loadingStatus} /> : null}

            {!isLoading && error ? (
              <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-rose-500/30 bg-paper-elevated p-6 shadow-soft">
                <div className="flex items-start gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
                    <AlertTriangle className="h-4.5 w-4.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-base font-semibold text-ink">
                      Couldn't load this conversation
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-ink-muted">{error}</p>
                    {platform.id === 'claude' ? (
                      <p className="mt-2 text-xs leading-relaxed text-ink-soft">
                        Claude occasionally blocks automated fetches from cloud hosts. Trying
                        again or opening the link directly usually works.
                      </p>
                    ) : null}
                    <p className="mt-3 truncate rounded-lg border border-line bg-paper-inset px-2.5 py-1.5 font-mono text-[0.72rem] text-ink-soft">
                      {sourceUrl}
                    </p>
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => setAttempt((n) => n + 1)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Retry
                      </Button>
                      <Link
                        to="/"
                        search={{ u: sourceUrl }}
                        className="inline-flex h-7 items-center rounded-lg border border-line bg-paper-solid px-3 text-xs font-medium text-ink transition-colors hover:bg-paper-solid-inset"
                      >
                        Edit link
                      </Link>
                      <a
                        href={sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-ink-soft hover:text-ink"
                      >
                        Open original
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {!isLoading && !error && hasContent ? (
              <div className="mx-auto w-full max-w-[72ch]">
                {warnings.length > 0 && !warningsDismissed ? (
                  <div
                    role="status"
                    className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200"
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <ul className="grid gap-0.5">
                        {warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    </div>
                    <button
                      type="button"
                      aria-label="Dismiss warnings"
                      onClick={() => setWarningsDismissed(true)}
                      className="grid h-5 w-5 shrink-0 place-items-center rounded text-amber-700/70 hover:bg-amber-500/15 hover:text-amber-900 dark:text-amber-300"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ) : null}

                <Transcript
                  markdown={markdown}
                  parsed={parsed}
                  viewMode={viewMode}
                  selectedIndices={selectedIndices}
                  activeTurnIndex={activeTurnIndex}
                  onToggleSelect={handleToggleSelect}
                  onAskAbout={handleAskAbout}
                  onCopiedMessage={() => toast('Copied message')}
                />
              </div>
            ) : null}
          </div>
        </div>

        {hasContent ? (
          <CompanionPanel
            open={companionOpen}
            tab={companionTab}
            onTabChange={setCompanionTab}
            onClose={() => setCompanionOpen(false)}
            markdown={activeMarkdown}
            selectionCount={selectedIndices.size}
            draftRequest={draftRequest}
            onClearDraft={() => setDraftRequest(null)}
            onMessagesChange={setContinuationMessages}
          />
        ) : null}
      </div>

      <ContextSheet
        open={contextSheetOpen}
        onOpenChange={setContextSheetOpen}
        initialContext={handoffContext}
      />
    </div>
  )
}
