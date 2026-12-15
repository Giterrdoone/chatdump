import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Check, Info, TriangleAlert, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CommandPalette, type Command } from './command-palette'
import { SettingsSheet, type SettingsSection } from './settings-sheet'

// ── Toasts ──────────────────────────────────────────────────────────────

type ToastKind = 'success' | 'info' | 'error'

interface ToastOptions {
  kind?: ToastKind
  action?: { label: string; run: () => void }
  duration?: number
}

interface ToastItem extends ToastOptions {
  id: number
  message: string
}

// ── Context ─────────────────────────────────────────────────────────────

interface AppShellApi {
  toast: (message: string, options?: ToastOptions) => void
  openSettings: (section?: SettingsSection) => void
  openPalette: () => void
  registerCommands: (owner: string, commands: Command[]) => () => void
}

const AppShellContext = createContext<AppShellApi | null>(null)

export function useAppShell(): AppShellApi {
  const ctx = useContext(AppShellContext)
  if (!ctx) throw new Error('useAppShell must be used inside <AppShell>')
  return ctx
}

/** Register palette commands for as long as the calling component is mounted. */
export function useCommands(owner: string, commands: Command[]) {
  const { registerCommands } = useAppShell()
  useEffect(() => registerCommands(owner, commands), [owner, commands, registerCommands])
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable ||
    Boolean(target.closest('[role="dialog"],[role="menu"]'))
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('summary')
  const [registry, setRegistry] = useState<Record<string, Command[]>>({})
  const nextId = useRef(0)
  const timers = useRef(new Map<number, number>())

  const dismiss = useCallback((id: number) => {
    window.clearTimeout(timers.current.get(id))
    timers.current.delete(id)
    setToasts((t) => t.filter((x) => x.id !== id))
  }, [])

  const toast = useCallback(
    (message: string, options: ToastOptions = {}) => {
      const id = ++nextId.current
      setToasts((t) => [...t.slice(-2), { id, message, ...options }])
      const duration = options.duration ?? (options.action ? 6000 : options.kind === 'error' ? 6000 : 2600)
      timers.current.set(id, window.setTimeout(() => dismiss(id), duration))
    },
    [dismiss],
  )

  const openSettings = useCallback((section: SettingsSection = 'summary') => {
    setPaletteOpen(false)
    setSettingsSection(section)
    setSettingsOpen(true)
  }, [])

  const openPalette = useCallback(() => setPaletteOpen(true), [])

  const registerCommands = useCallback((owner: string, commands: Command[]) => {
    setRegistry((r) => ({ ...r, [owner]: commands }))
    return () =>
      setRegistry((r) => {
        const next = { ...r }
        delete next[owner]
        return next
      })
  }, [])

  // ⌘K / Ctrl+K opens the palette everywhere.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const map = timers.current
    return () => map.forEach((t) => window.clearTimeout(t))
  }, [])

  const api = useMemo<AppShellApi>(
    () => ({ toast, openSettings, openPalette, registerCommands }),
    [toast, openSettings, openPalette, registerCommands],
  )

  const commands = useMemo(() => Object.values(registry).flat(), [registry])

  return (
    <AppShellContext.Provider value={api}>
      {children}
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} commands={commands} />
      <SettingsSheet open={settingsOpen} onOpenChange={setSettingsOpen} section={settingsSection} />

      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-5 z-[70] flex flex-col items-center gap-2 px-4"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex max-w-[min(28rem,100%)] items-center gap-2.5 rounded-xl border border-white/10 bg-neutral-900/95 py-2 pl-3 pr-2 text-[0.82rem] font-medium text-white shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)] backdrop-blur-md animate-slide-up dark:bg-neutral-800/95"
          >
            <span
              className={cn(
                'grid h-5 w-5 shrink-0 place-items-center rounded-full',
                t.kind === 'error' ? 'bg-rose-500/20 text-rose-300' : t.kind === 'info' ? 'bg-white/10 text-white/80' : 'bg-emerald-500/20 text-emerald-300',
              )}
            >
              {t.kind === 'error' ? (
                <TriangleAlert className="h-3 w-3" aria-hidden="true" />
              ) : t.kind === 'info' ? (
                <Info className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Check className="h-3 w-3" aria-hidden="true" />
              )}
            </span>
            <span className="min-w-0 flex-1">{t.message}</span>
            {t.action ? (
              <button
                type="button"
                onClick={() => {
                  t.action?.run()
                  dismiss(t.id)
                }}
                className="rounded-md px-2 py-1 text-[0.78rem] font-semibold text-indigo-300 hover:bg-white/10"
              >
                {t.action.label}
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => dismiss(t.id)}
              className="grid h-6 w-6 place-items-center rounded-md text-white/50 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </AppShellContext.Provider>
  )
}
