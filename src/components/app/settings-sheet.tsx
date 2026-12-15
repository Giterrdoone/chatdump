import { useEffect, useRef, useState } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { ExternalLink, Eye, EyeOff, Loader2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PROVIDER_LABELS, fetchLocalModels } from '@/lib/chat'
import {
  CLOUD_PROVIDERS,
  LOCAL_PROVIDERS,
  PROVIDER_KEY_LINKS,
  updateProvider,
  updateSettings,
  useSettings,
  type LocalProvider,
} from '@/lib/settings-store'

export type SettingsSection = 'summary' | 'cloud' | 'local'

const inputClass =
  'h-9 w-full min-w-0 rounded-lg border border-line-strong bg-paper-solid-inset px-3 font-mono text-[0.8rem] text-ink outline-none transition-[border-color,box-shadow] placeholder:text-ink-soft focus:border-accent focus:ring-3 focus:ring-accent/15'

function SecretInput({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  label: string
}) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="relative">
      <input
        type={visible ? 'text' : 'password'}
        autoComplete="off"
        spellCheck={false}
        aria-label={label}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={cn(inputClass, 'pr-9')}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? `Hide ${label}` : `Show ${label}`}
        className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-ink-soft hover:text-ink"
      >
        {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </button>
    </div>
  )
}

function StatusDot({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn('h-1.5 w-1.5 shrink-0 rounded-full', on ? 'bg-emerald-500' : 'bg-ink-soft/40')}
    />
  )
}

function Section({
  id,
  title,
  description,
  children,
  highlight,
}: {
  id: string
  title: string
  description: string
  children: React.ReactNode
  highlight: boolean
}) {
  return (
    <section
      id={id}
      className={cn(
        'scroll-mt-4 rounded-xl border p-4 transition-colors duration-700',
        highlight ? 'border-accent/50 bg-accent/[0.04]' : 'border-line bg-paper-solid',
      )}
    >
      <h3 className="text-[0.9rem] font-semibold text-ink">{title}</h3>
      <p className="mt-0.5 text-[0.78rem] leading-relaxed text-ink-soft">{description}</p>
      <div className="mt-4 grid gap-3">{children}</div>
    </section>
  )
}

export function SettingsSheet({
  open,
  onOpenChange,
  section,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  section: SettingsSection
}) {
  const settings = useSettings()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [highlight, setHighlight] = useState<SettingsSection | null>(null)
  const [localStatus, setLocalStatus] = useState<
    Partial<Record<LocalProvider, 'loading' | 'ok' | 'fail'>>
  >({})

  useEffect(() => {
    if (!open) return
    const t = window.setTimeout(() => {
      document.getElementById(`settings-${section}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      setHighlight(section)
    }, 60)
    const clear = window.setTimeout(() => setHighlight(null), 1400)
    return () => {
      window.clearTimeout(t)
      window.clearTimeout(clear)
    }
  }, [open, section])

  async function handleFetchLocal(provider: LocalProvider) {
    setLocalStatus((s) => ({ ...s, [provider]: 'loading' }))
    try {
      const models = await fetchLocalModels(provider, settings.providers[provider].baseUrl)
      const others = settings.localModels.filter((m) => m.provider !== provider)
      updateSettings({
        localModels: [...others, ...models.map((m) => ({ id: m.id, name: m.name, provider }))],
      })
      setLocalStatus((s) => ({ ...s, [provider]: models.length > 0 ? 'ok' : 'fail' }))
    } catch {
      setLocalStatus((s) => ({ ...s, [provider]: 'fail' }))
    }
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-[80] bg-neutral-950/25 backdrop-blur-[2px] transition-opacity duration-200 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0" />
        <DialogPrimitive.Popup className="fixed inset-y-0 right-0 z-[81] flex w-[min(30rem,100vw)] flex-col border-l border-line bg-paper-solid-elevated shadow-[-24px_0_64px_-24px_rgba(15,17,30,0.35)] outline-none transition-transform duration-250 ease-snappy data-[starting-style]:translate-x-full data-[ending-style]:translate-x-full">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <div>
              <DialogPrimitive.Title className="text-[1rem] font-semibold text-ink">
                Keys & models
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-[0.75rem] text-ink-soft">
                Stored in this browser only. Nothing is saved on our server.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              aria-label="Close settings"
              className="grid h-8 w-8 place-items-center rounded-lg text-ink-soft hover:bg-paper-solid-inset hover:text-ink"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          <div ref={scrollRef} className="grid flex-1 content-start gap-4 overflow-y-auto p-5">
            <Section
              id="settings-summary"
              title="Summaries"
              description="Summaries use Google Gemini. If the server has no key configured, add your own free AI Studio key."
              highlight={highlight === 'summary'}
            >
              <div className="flex items-center gap-2">
                <StatusDot on={Boolean(settings.geminiKey.trim())} />
                <span className="text-[0.8rem] font-medium text-ink">Gemini API key</span>
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="ml-auto inline-flex items-center gap-1 text-[0.75rem] text-accent hover:underline"
                >
                  Get a key <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <SecretInput
                label="Gemini API key"
                placeholder="AIza…"
                value={settings.geminiKey}
                onChange={(v) => updateSettings({ geminiKey: v })}
              />
            </Section>

            <Section
              id="settings-cloud"
              title="Chat providers"
              description="Add a key for any provider to chat with this conversation right here."
              highlight={highlight === 'cloud'}
            >
              {CLOUD_PROVIDERS.map((p) => (
                <div key={p} className="grid gap-1.5">
                  <div className="flex items-center gap-2">
                    <StatusDot on={Boolean(settings.providers[p].apiKey.trim())} />
                    <span className="text-[0.8rem] font-medium text-ink">{PROVIDER_LABELS[p]}</span>
                    <a
                      href={PROVIDER_KEY_LINKS[p]}
                      target="_blank"
                      rel="noreferrer"
                      className="ml-auto inline-flex items-center gap-1 text-[0.72rem] text-ink-soft hover:text-accent"
                    >
                      Get key <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <SecretInput
                    label={`${PROVIDER_LABELS[p]} API key`}
                    placeholder="API key"
                    value={settings.providers[p].apiKey}
                    onChange={(v) => updateProvider(p, { apiKey: v })}
                  />
                </div>
              ))}
            </Section>

            <Section
              id="settings-local"
              title="Local models"
              description="Point at Ollama, LM Studio or any OpenAI-compatible endpoint, then load its models."
              highlight={highlight === 'local'}
            >
              {LOCAL_PROVIDERS.map((p) => {
                const count = settings.localModels.filter((m) => m.provider === p).length
                const status = localStatus[p]
                return (
                  <div key={p} className="grid gap-1.5">
                    <div className="flex items-center gap-2">
                      <StatusDot on={count > 0} />
                      <span className="text-[0.8rem] font-medium text-ink">{PROVIDER_LABELS[p]}</span>
                      <span className="ml-auto text-[0.72rem] text-ink-soft">
                        {status === 'fail'
                          ? "Couldn't reach it"
                          : count > 0
                            ? `${count} model${count === 1 ? '' : 's'}`
                            : ''}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        aria-label={`${PROVIDER_LABELS[p]} endpoint`}
                        className={inputClass}
                        placeholder="http://localhost:…"
                        value={settings.providers[p].baseUrl}
                        onChange={(e) => updateProvider(p, { baseUrl: e.target.value })}
                      />
                      <button
                        type="button"
                        onClick={() => handleFetchLocal(p)}
                        disabled={status === 'loading' || !settings.providers[p].baseUrl.trim()}
                        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-line-strong bg-paper-solid px-3 text-[0.78rem] font-medium text-ink hover:bg-paper-solid-inset disabled:opacity-50"
                      >
                        {status === 'loading' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        Load models
                      </button>
                    </div>
                    {p === 'custom' ? (
                      <SecretInput
                        label="Custom endpoint API key"
                        placeholder="API key (optional)"
                        value={settings.providers.custom.apiKey}
                        onChange={(v) => updateProvider('custom', { apiKey: v })}
                      />
                    ) : null}
                  </div>
                )
              })}
            </Section>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
