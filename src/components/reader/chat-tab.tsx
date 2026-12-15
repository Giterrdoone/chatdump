import { useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { Bot, Image as ImageIcon, KeyRound, RotateCcw, Send, Square, User } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Textarea } from '@/components/ui/textarea'
import {
  CLOUD_MODELS,
  PROVIDER_LABELS,
  streamChatCompletion,
  type ChatMessage,
  type ChatProvider,
} from '@/lib/chat'
import { collectMarkdownVisionThumbnails, extractMarkdownImages } from '@/lib/image-tools'
import {
  isLocalProvider,
  providerReady,
  updateSettings,
  useSettings,
  type ApiProvider,
} from '@/lib/settings-store'
import { transcriptToChatMessages } from '@/lib/transcript'
import { useAppShell } from '@/components/app/app-shell'
import { buildImageCandidates } from './markdown-view'

export interface ContinuationMessage {
  role: 'user' | 'assistant'
  content: string
  model?: string
  provider?: ChatProvider
}

export function ChatTab({
  markdown,
  selectionCount,
  draftRequest,
  onClearDraft,
  onMessagesChange,
}: {
  markdown: string
  selectionCount: number
  draftRequest: { id: number; text: string } | null
  onClearDraft: () => void
  onMessagesChange?: (messages: ContinuationMessage[]) => void
}) {
  const settings = useSettings()
  const { openSettings } = useAppShell()

  const [messages, setMessages] = useState<ContinuationMessage[]>([])
  const [inputValue, setInputValue] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [streamingContent, setStreamingContent] = useState('')
  const [error, setError] = useState<string | null>(null)

  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const imageCount = useMemo(() => extractMarkdownImages(markdown).length, [markdown])

  const storageKey = useMemo(() => {
    if (!markdown) return null
    let hash = 0
    for (let i = 0; i < Math.min(markdown.length, 1000); i++) {
      hash = (hash << 5) - hash + markdown.charCodeAt(i)
      hash |= 0
    }
    return `chatdump.continuation.${hash}`
  }, [markdown])

  useEffect(() => {
    if (!storageKey) {
      setMessages([])
      return
    }
    try {
      const saved = window.localStorage.getItem(storageKey)
      setMessages(saved ? JSON.parse(saved) : [])
    } catch {
      setMessages([])
    }
  }, [storageKey])

  useEffect(() => {
    onMessagesChange?.(messages)
    if (!storageKey) return
    try {
      if (messages.length > 0) window.localStorage.setItem(storageKey, JSON.stringify(messages))
      else window.localStorage.removeItem(storageKey)
    } catch {
      // ignore
    }
  }, [messages, storageKey, onMessagesChange])

  useEffect(() => {
    if (!draftRequest) return
    setInputValue(draftRequest.text)
    onClearDraft()
    window.requestAnimationFrame(() => {
      const el = inputRef.current
      if (el) {
        el.focus()
        el.setSelectionRange(el.value.length, el.value.length)
      }
    })
  }, [draftRequest, onClearDraft])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streamingContent])

  useEffect(() => () => abortRef.current?.abort(), [])

  const selectedProvider = settings.selectedProvider
  const selectedModel = settings.selectedModel
  const ready = providerReady(settings, selectedProvider)

  const selectedModelName = useMemo(() => {
    const cloud = CLOUD_MODELS.find(
      (m) => m.provider === selectedProvider && m.id === selectedModel,
    )
    if (cloud) return cloud.name
    const local = settings.localModels.find(
      (m) => m.provider === selectedProvider && m.id === selectedModel,
    )
    return local?.name ?? selectedModel ?? 'Model'
  }, [selectedModel, selectedProvider, settings.localModels])

  function handleRouteSelect(value: string) {
    const [provider, ...modelParts] = value.split(':')
    const model = modelParts.join(':')
    updateSettings({
      selectedProvider: provider as ApiProvider,
      selectedModel: model,
    })
    setError(null)
  }

  async function handleSend() {
    const trimmed = inputValue.trim()
    if (!trimmed || isStreaming) return

    if (!ready) {
      setError(`Needs a ${PROVIDER_LABELS[selectedProvider]} key or endpoint.`)
      return
    }

    setError(null)
    setInputValue('')
    setMessages((prev) => [...prev, { role: 'user', content: trimmed }])

    setIsStreaming(true)
    setStreamingContent('')

    const controller = new AbortController()
    abortRef.current = controller

    try {
      // Downscale up to 3 images in the browser (~50 KB each) for multimodal context
      const thumbs =
        imageCount > 0
          ? await collectMarkdownVisionThumbnails(markdown, buildImageCandidates, 3)
          : []

      const baseHistory: ChatMessage[] = transcriptToChatMessages(markdown)

      // Ensure history begins with a user turn (required by Anthropic & Google APIs,
      // e.g. on `/s/m_…` image shares that only have an assistant image message)
      // and attach any vision thumbnails onto a user turn.
      let historyMessages: ChatMessage[] = [...baseHistory]
      if (historyMessages.length === 0 || historyMessages[0]?.role === 'assistant') {
        historyMessages = [
          {
            role: 'user',
            content: 'Shared content from the link:',
            ...(thumbs.length > 0 ? { images: thumbs } : {}),
          },
          ...historyMessages,
        ]
      } else if (thumbs.length > 0) {
        const firstUserIdx = historyMessages.findIndex((m) => m.role === 'user')
        if (firstUserIdx >= 0) {
          historyMessages[firstUserIdx] = {
            ...historyMessages[firstUserIdx]!,
            images: thumbs,
          }
        }
      }

      const allMessages: ChatMessage[] = [
        ...historyMessages,
        ...messages.map((m) => ({ role: m.role, content: m.content })),
        { role: 'user', content: trimmed },
      ]

      let fullContent = ''
      const providerConfig = settings.providers[selectedProvider]
      const stream = streamChatCompletion({
        provider: selectedProvider,
        model: selectedModel,
        messages: allMessages,
        providerConfig,
        signal: controller.signal,
      })

      for await (const token of stream) {
        fullContent += token
        setStreamingContent(fullContent)
      }

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: fullContent,
          model: selectedModel,
          provider: selectedProvider,
        },
      ])
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setError(err instanceof Error ? err.message : 'Something went wrong')
      }
    } finally {
      setIsStreaming(false)
      setStreamingContent('')
      abortRef.current = null
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void handleSend()
    }
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Model bar */}
      <div className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
        <span
          aria-hidden="true"
          className={cn(
            'h-2 w-2 shrink-0 rounded-full',
            ready ? 'bg-emerald-500' : 'bg-amber-500',
          )}
          title={ready ? 'Ready' : 'Needs key'}
        />
        <select
          aria-label="Chat model"
          value={`${selectedProvider}:${selectedModel}`}
          onChange={(e) => handleRouteSelect(e.target.value)}
          className="h-8 min-w-0 flex-1 truncate rounded-lg border border-line bg-paper px-2.5 text-xs font-medium text-ink outline-none focus:border-accent"
        >
          <optgroup label="Cloud">
            {CLOUD_MODELS.map((m) => (
              <option key={`${m.provider}:${m.id}`} value={`${m.provider}:${m.id}`}>
                {m.name}
              </option>
            ))}
          </optgroup>
          {settings.localModels.length > 0 ? (
            <optgroup label="Local">
              {settings.localModels.map((m) => (
                <option key={`${m.provider}:${m.id}`} value={`${m.provider}:${m.id}`}>
                  {m.name}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>

        {messages.length > 0 ? (
          <button
            type="button"
            onClick={() => setMessages([])}
            title="Clear chat messages"
            aria-label="Clear chat messages"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-paper text-ink-soft transition-colors hover:border-line-strong hover:text-ink"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Missing key nudge */}
      {!ready ? (
        <div className="flex items-center justify-between gap-2 border-b border-line bg-amber-500/[0.06] px-3.5 py-2 text-xs">
          <span className="inline-flex items-center gap-1.5 text-ink-muted">
            <KeyRound className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            Needs a {PROVIDER_LABELS[selectedProvider]} key
          </span>
          <button
            type="button"
            onClick={() =>
              openSettings(isLocalProvider(selectedProvider) ? 'local' : 'cloud')
            }
            className="shrink-0 font-medium text-accent hover:underline"
          >
            Set up →
          </button>
        </div>
      ) : null}

      {/* Messages */}
      <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto overscroll-contain p-3.5">
        {messages.length === 0 && !isStreaming ? (
          <div className="my-auto flex flex-col items-center gap-1.5 py-8 text-center">
            <p className="text-sm font-semibold text-ink">
              Ask about this conversation
            </p>
            <p className="max-w-[16rem] text-xs leading-relaxed text-ink-soft">
              {selectionCount > 0
                ? `${selectionCount} selected message${selectionCount === 1 ? '' : 's'} loaded as context.`
                : 'The full transcript is loaded as context. Click Ask on any message to quote it.'}
            </p>
            {imageCount > 0 ? (
              <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-line bg-paper-solid px-2.5 py-0.5 text-[0.68rem] font-medium text-ink-soft">
                <ImageIcon className="h-3 w-3 text-accent" aria-hidden="true" />
                {Math.min(3, imageCount)} image{imageCount === 1 ? '' : 's'} attached for vision
              </span>
            ) : null}
          </div>
        ) : null}

        {messages.map((msg, i) => (
          <div
            key={i}
            className={cn(
              'flex flex-col',
              msg.role === 'user' ? 'items-end' : 'items-start',
            )}
          >
            {msg.role === 'user' ? (
              <div className="max-w-[90%] rounded-2xl rounded-tr-sm border border-amber-500/25 bg-amber-500/[0.08] px-3.5 py-2 text-[0.84rem] leading-relaxed text-ink">
                <div className="mb-1 flex items-center gap-1 font-mono text-[0.62rem] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                  <User className="h-3 w-3" aria-hidden="true" />
                  <span>You</span>
                </div>
                <div className="whitespace-pre-wrap">{msg.content}</div>
              </div>
            ) : (
              <div className="w-full rounded-xl rounded-tl-sm border border-line border-l-2 border-l-accent/60 bg-paper-solid px-3.5 py-2.5 text-[0.84rem]">
                <div className="mb-1 flex items-center gap-1 font-mono text-[0.62rem] font-semibold uppercase tracking-wider text-accent">
                  <Bot className="h-3 w-3" aria-hidden="true" />
                  <span>{msg.model ?? 'Assistant'}</span>
                </div>
                <div className="markdown-preview text-[0.84rem] leading-[1.6]">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    rehypePlugins={[rehypeHighlight]}
                    components={{
                      a: ({ node: _node, ...props }) => (
                        <a {...props} rel="noreferrer" target="_blank" />
                      ),
                    }}
                  >
                    {msg.content}
                  </ReactMarkdown>
                </div>
              </div>
            )}
          </div>
        ))}

        {isStreaming && streamingContent ? (
          <div className="w-full rounded-xl rounded-tl-sm border border-line border-l-2 border-l-accent/60 bg-paper-solid px-3.5 py-2.5 text-[0.84rem]">
            <div className="mb-1 flex items-center gap-1.5 font-mono text-[0.62rem] font-semibold uppercase tracking-wider text-accent">
              <Bot className="h-3 w-3" aria-hidden="true" />
              <span className="animate-pulse">Streaming…</span>
            </div>
            <div className="markdown-preview text-[0.84rem] leading-[1.6]">
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
                {streamingContent}
              </ReactMarkdown>
            </div>
          </div>
        ) : null}

        {isStreaming && !streamingContent ? (
          <div className="inline-flex items-center gap-2 rounded-xl border border-line bg-paper-solid px-3.5 py-2.5 text-xs text-ink-soft">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
            <span>Thinking…</span>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/8 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
          >
            {error}
          </div>
        ) : null}

        <div ref={messagesEndRef} />
      </div>

      {/* Composer */}
      <div className="border-t border-line bg-paper-solid-elevated p-3">
        <div className="flex items-end gap-2">
          <Textarea
            ref={inputRef}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`Ask ${selectedModelName}…`}
            rows={1}
            className="min-h-10 max-h-32 flex-1 resize-none rounded-xl border-line-strong bg-paper-solid-inset text-[0.84rem] text-ink placeholder:text-ink-soft focus-visible:border-accent focus-visible:ring-accent/20"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              title="Stop generation"
              aria-label="Stop generation"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 transition-colors hover:bg-rose-500/20 dark:text-rose-400"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={!inputValue.trim()}
              title="Send message"
              aria-label="Send message"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
