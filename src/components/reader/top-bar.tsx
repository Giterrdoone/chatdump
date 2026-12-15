import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Code,
  Copy,
  Download,
  ExternalLink,
  FileEdit,
  FileText,
  Image as ImageIcon,
  Link2,
  ListChecks,
  Loader2,
  MessageSquare,
  PanelLeft,
  PanelRight,
  Settings,
  Sparkles,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { faviconFor, type PlatformInfo } from '@/lib/platform'
import { WEB_APP_TARGETS, type WebAppTarget } from '@/lib/transcript'
import {
  Kbd,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
} from '@/components/app/menu'

interface ReaderTopBarProps {
  title: string
  sourceUrl: string
  platform: PlatformInfo | null
  messageCount: number
  readMinutes: number
  hasContent: boolean
  viewMode: 'preview' | 'source'
  outlineOpen: boolean
  companionOpen: boolean
  selectedCount: number
  imageCount: number
  isImageOnly: boolean
  isDescribingImages: boolean
  onToggleOutline: () => void
  onToggleCompanion: () => void
  onOpenChatHere: () => void
  onOpenSummary: () => void
  onOpenWebApp: (target: WebAppTarget) => void
  onReviewContext: () => void
  onCopyMarkdown: () => Promise<boolean>
  onCopyWithImageDescriptions: () => void
  onCopyPrimaryImage: () => void
  onCopyPlainText: () => void
  onCopyPermalink: () => void
  onDownload: () => void
  onToggleViewMode: () => void
  onOpenSettings: () => void
}

export function ReaderTopBar({
  title,
  sourceUrl,
  platform,
  messageCount,
  readMinutes,
  hasContent,
  viewMode,
  outlineOpen,
  companionOpen,
  selectedCount,
  imageCount,
  isImageOnly,
  isDescribingImages,
  onToggleOutline,
  onToggleCompanion,
  onOpenChatHere,
  onOpenSummary,
  onOpenWebApp,
  onReviewContext,
  onCopyMarkdown,
  onCopyWithImageDescriptions,
  onCopyPrimaryImage,
  onCopyPlainText,
  onCopyPermalink,
  onDownload,
  onToggleViewMode,
  onOpenSettings,
}: ReaderTopBarProps) {
  const [copied, setCopied] = useState(false)

  async function handlePrimaryCopy() {
    const ok = await onCopyMarkdown()
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    }
  }

  const selectionSuffix = selectedCount > 0 ? ` (${selectedCount})` : ''

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-paper/85 backdrop-blur-xl">
      <div className="flex h-14 items-center justify-between gap-2 px-3 sm:px-4">
        {/* Left: Back + Outline toggle + Title + Meta */}
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Link
            to="/"
            aria-label="Back to home"
            title="Back to home"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-paper-elevated text-ink-soft transition-colors hover:border-line-strong hover:bg-paper-raised hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>

          <button
            type="button"
            onClick={onToggleOutline}
            aria-label={outlineOpen ? 'Hide outline' : 'Show outline'}
            aria-pressed={outlineOpen}
            title={outlineOpen ? 'Hide outline' : 'Show outline'}
            className={cn(
              'hidden h-8 w-8 shrink-0 place-items-center rounded-lg border transition-colors lg:grid',
              outlineOpen
                ? 'border-line-strong bg-paper-raised text-ink'
                : 'border-line bg-paper-elevated text-ink-soft hover:border-line-strong hover:text-ink',
            )}
          >
            <PanelLeft className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="flex min-w-0 items-center gap-2.5 pl-0.5">
            <h1 className="truncate text-[0.92rem] font-semibold text-ink">
              {title || 'Loading conversation…'}
            </h1>

            {platform ? (
              <span
                className={cn(
                  'hidden shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[0.62rem] font-semibold uppercase sm:inline-flex',
                  platform.chip,
                )}
              >
                {platform.name}
              </span>
            ) : null}

            {hasContent && messageCount > 0 ? (
              <span className="hidden shrink-0 text-xs text-ink-soft tabular-nums md:inline">
                {messageCount} msg{messageCount === 1 ? '' : 's'} · {readMinutes} min
              </span>
            ) : null}
          </div>
        </div>

        {/* Right: Continue in ▾ + Copy ▾ + Companion toggle + Settings */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Continue in ▾ */}
          <Menu>
            <MenuTrigger
              disabled={!hasContent}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-paper-elevated px-2.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-paper-raised disabled:pointer-events-none disabled:opacity-45"
            >
              <MessageSquare className="h-3.5 w-3.5 text-ink-soft" aria-hidden="true" />
              <span className="hidden sm:inline">Continue in</span>
              <ChevronDown className="h-3 w-3 text-ink-soft" aria-hidden="true" />
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem
                icon={<MessageSquare className="text-accent" />}
                description="Stream a follow-up right beside the transcript"
                hint={<Kbd>.</Kbd>}
                onClick={onOpenChatHere}
              >
                Chat here{selectionSuffix}
              </MenuItem>
              <MenuItem
                icon={<Sparkles className="text-accent" />}
                description="Key takeaways, detailed, or action items"
                onClick={onOpenSummary}
              >
                Summarize
              </MenuItem>

              <MenuSeparator />
              <MenuLabel>
                {isImageOnly ? 'Copy image & open in' : 'Copy context & open in'}
              </MenuLabel>

              {WEB_APP_TARGETS.map((target) => (
                <MenuItem
                  key={target.id}
                  icon={
                    <img
                      src={faviconFor(target.domain)}
                      alt=""
                      className="h-3.5 w-3.5 rounded-xs"
                    />
                  }
                  hint={<ExternalLink className="h-3 w-3" />}
                  onClick={() => onOpenWebApp(target)}
                >
                  {target.name}
                </MenuItem>
              ))}

              <MenuSeparator />
              <MenuItem
                icon={<FileEdit />}
                description="Inspect or trim the prompt before sending"
                onClick={onReviewContext}
              >
                Review context first…
              </MenuItem>
            </MenuContent>
          </Menu>

          {/* Copy ▾ split button */}
          <div className="inline-flex h-8 items-stretch overflow-hidden rounded-lg bg-accent text-white shadow-2xs">
            <button
              type="button"
              disabled={!hasContent}
              onClick={() => void handlePrimaryCopy()}
              className="inline-flex items-center gap-1.5 px-3 text-xs font-semibold transition-colors hover:bg-accent-hover disabled:pointer-events-none disabled:opacity-50"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy{selectionSuffix}</span>
                </>
              )}
            </button>
            <Menu>
              <MenuTrigger
                disabled={!hasContent}
                aria-label="More export options"
                className="inline-flex items-center border-l border-white/20 px-1.5 transition-colors hover:bg-accent-hover disabled:pointer-events-none disabled:opacity-50"
              >
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </MenuTrigger>
              <MenuContent align="end">
                {imageCount === 1 ? (
                  <MenuItem
                    icon={<ImageIcon className="text-accent" />}
                    description="Paste with ⌘V in Gemini, Claude, or ChatGPT"
                    onClick={onCopyPrimaryImage}
                  >
                    Copy image pixels
                  </MenuItem>
                ) : null}
                <MenuItem icon={<Copy />} hint={<Kbd>C</Kbd>} onClick={() => void handlePrimaryCopy()}>
                  Copy Markdown{selectionSuffix}
                </MenuItem>
                {imageCount > 0 ? (
                  <MenuItem
                    icon={
                      isDescribingImages ? (
                        <Loader2 className="animate-spin text-accent" />
                      ) : (
                        <Sparkles className="text-accent" />
                      )
                    }
                    description="Adds AI visual captions for text-only LLM pastes"
                    onClick={onCopyWithImageDescriptions}
                  >
                    {isDescribingImages
                      ? 'Describing images…'
                      : `Copy Markdown + image description${imageCount === 1 ? '' : 's'}`}
                  </MenuItem>
                ) : null}
                <MenuItem icon={<FileText />} onClick={onCopyPlainText}>
                  Copy as plain text{selectionSuffix}
                </MenuItem>
                <MenuItem icon={<Download />} hint={<Kbd>D</Kbd>} onClick={onDownload}>
                  Download .md{selectionSuffix}
                </MenuItem>

                <MenuSeparator />

                <MenuItem icon={<Code />} hint={<Kbd>S</Kbd>} onClick={onToggleViewMode}>
                  {viewMode === 'source' ? 'Show rendered preview' : 'View Markdown source'}
                </MenuItem>
                <MenuItem icon={<Link2 />} hint={<Kbd>L</Kbd>} onClick={onCopyPermalink}>
                  Copy chatdump link
                </MenuItem>
                {sourceUrl ? (
                  <MenuItem
                    icon={<ExternalLink />}
                    onClick={() => window.open(sourceUrl, '_blank', 'noopener,noreferrer')}
                  >
                    Open original link
                  </MenuItem>
                ) : null}
              </MenuContent>
            </Menu>
          </div>

          {/* Companion panel toggle */}
          <button
            type="button"
            disabled={!hasContent}
            onClick={onToggleCompanion}
            aria-label={companionOpen ? 'Close companion panel' : 'Open Summary & Chat panel'}
            aria-pressed={companionOpen}
            title="Summary & Chat (.)"
            className={cn(
              'grid h-8 w-8 place-items-center rounded-lg border transition-colors disabled:pointer-events-none disabled:opacity-45',
              companionOpen
                ? 'border-accent/50 bg-accent/10 text-accent'
                : 'border-line bg-paper-elevated text-ink-soft hover:border-line-strong hover:text-ink',
            )}
          >
            <PanelRight className="h-4 w-4" aria-hidden="true" />
          </button>

          {/* Settings */}
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Keys and models settings"
            title="Keys & models"
            className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-paper-elevated text-ink-soft transition-colors hover:border-line-strong hover:text-ink"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Selection bar when messages are ticked */}
      {selectedCount > 0 ? null : null}
    </header>
  )
}

export function SelectionBar({
  count,
  total,
  onSelectAll,
  onClear,
  onCopy,
  onDownload,
  onChatWithSelected,
}: {
  count: number
  total: number
  onSelectAll: () => void
  onClear: () => void
  onCopy: () => void
  onDownload: () => void
  onChatWithSelected: () => void
}) {
  if (count === 0) return null
  return (
    <div className="sticky top-14 z-20 border-b border-accent/25 bg-accent/[0.07] backdrop-blur-md">
      <div className="mx-auto flex max-w-[72ch] flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs">
        <div className="flex items-center gap-2 font-medium text-ink">
          <ListChecks className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          <span className="tabular-nums">
            {count} of {total} selected
          </span>
          {count < total ? (
            <button
              type="button"
              onClick={onSelectAll}
              className="text-accent hover:underline"
            >
              Select all
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClear}
            className="text-ink-soft hover:text-ink"
          >
            Clear
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-paper-solid px-2.5 font-medium text-ink hover:bg-paper-solid-inset"
          >
            <Copy className="h-3 w-3" aria-hidden="true" />
            Copy
          </button>
          <button
            type="button"
            onClick={onDownload}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-paper-solid px-2.5 font-medium text-ink hover:bg-paper-solid-inset"
          >
            <Download className="h-3 w-3" aria-hidden="true" />
            .md
          </button>
          <button
            type="button"
            onClick={onChatWithSelected}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-accent px-2.5 font-medium text-white hover:bg-accent-hover"
          >
            <MessageSquare className="h-3 w-3" aria-hidden="true" />
            Chat with selected
          </button>
        </div>
      </div>
    </div>
  )
}
