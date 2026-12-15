import { useSyncExternalStore } from 'react'
import type { ChatProvider, ProviderSettings } from './chat'
import { CLOUD_MODELS } from './chat'

/**
 * Single source of truth for every key / endpoint / model preference.
 * Used by the Settings sheet, the Summary tab and the Chat tab.
 * Everything lives in the user's browser only.
 */

const CHAT_SETTINGS_KEY = 'chatdump.chat-settings.v1'
const GEMINI_KEY_STORAGE = 'chatdump.gemini-key.v1'
const LOCAL_MODELS_KEY = 'chatdump.local-models.v1'

export type CloudProvider = 'openai' | 'anthropic' | 'google' | 'grok' | 'mistral'
export type LocalProvider = 'ollama' | 'lmstudio' | 'custom'
export type ApiProvider = CloudProvider | LocalProvider

export const CLOUD_PROVIDERS: CloudProvider[] = ['openai', 'anthropic', 'google', 'grok', 'mistral']
export const LOCAL_PROVIDERS: LocalProvider[] = ['ollama', 'lmstudio', 'custom']

export const PROVIDER_KEY_LINKS: Record<CloudProvider, string> = {
  openai: 'https://platform.openai.com/api-keys',
  anthropic: 'https://console.anthropic.com/settings/keys',
  google: 'https://aistudio.google.com/apikey',
  grok: 'https://console.x.ai',
  mistral: 'https://console.mistral.ai/api-keys',
}

export interface LocalModel {
  id: string
  name: string
  provider: LocalProvider
}

export interface AppSettings {
  providers: Record<ApiProvider, ProviderSettings>
  selectedProvider: ApiProvider
  selectedModel: string
  geminiKey: string
  localModels: LocalModel[]
}

const DEFAULT_PROVIDERS: Record<ApiProvider, ProviderSettings> = {
  openai: { apiKey: '', baseUrl: 'https://api.openai.com', enabled: false },
  anthropic: { apiKey: '', baseUrl: 'https://api.anthropic.com', enabled: false },
  google: { apiKey: '', baseUrl: 'https://generativelanguage.googleapis.com', enabled: false },
  grok: { apiKey: '', baseUrl: 'https://api.x.ai', enabled: false },
  mistral: { apiKey: '', baseUrl: 'https://api.mistral.ai', enabled: false },
  ollama: { apiKey: '', baseUrl: 'http://localhost:11434', enabled: false },
  lmstudio: { apiKey: '', baseUrl: 'http://localhost:1234', enabled: false },
  custom: { apiKey: '', baseUrl: '', enabled: false },
}

const DEFAULT_SETTINGS: AppSettings = {
  providers: DEFAULT_PROVIDERS,
  selectedProvider: 'openai',
  selectedModel: CLOUD_MODELS.find((m) => m.provider === 'openai')?.id ?? '',
  geminiKey: '',
  localModels: [],
}

type Listener = () => void
const listeners = new Set<Listener>()
let state: AppSettings | null = null

function isApiProvider(p: unknown): p is ApiProvider {
  return typeof p === 'string' && p in DEFAULT_PROVIDERS
}

function load(): AppSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS
  if (state) return state
  const next: AppSettings = { ...DEFAULT_SETTINGS, providers: { ...DEFAULT_PROVIDERS } }
  try {
    const raw = window.localStorage.getItem(CHAT_SETTINGS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      for (const p of Object.keys(DEFAULT_PROVIDERS) as ApiProvider[]) {
        const v = parsed[p]
        if (v && typeof v === 'object') {
          next.providers[p] = { ...DEFAULT_PROVIDERS[p], ...(v as ProviderSettings) }
        }
      }
      // Legacy "webapp" route no longer lives in chat; fall back to a real model.
      if (isApiProvider(parsed.selectedProvider) && typeof parsed.selectedModel === 'string') {
        next.selectedProvider = parsed.selectedProvider
        next.selectedModel = parsed.selectedModel
      }
    }
    const legacyGemini = window.sessionStorage.getItem(GEMINI_KEY_STORAGE)
    next.geminiKey = window.localStorage.getItem(GEMINI_KEY_STORAGE) ?? legacyGemini ?? ''
    if (legacyGemini) {
      window.localStorage.setItem(GEMINI_KEY_STORAGE, legacyGemini)
      window.sessionStorage.removeItem(GEMINI_KEY_STORAGE)
    }
    const localRaw = window.localStorage.getItem(LOCAL_MODELS_KEY)
    if (localRaw) {
      const parsed = JSON.parse(localRaw)
      if (Array.isArray(parsed)) next.localModels = parsed
    }
  } catch {
    // ignore corrupt storage
  }
  state = next
  return state
}

function persist(s: AppSettings) {
  try {
    window.localStorage.setItem(
      CHAT_SETTINGS_KEY,
      JSON.stringify({
        ...s.providers,
        selectedProvider: s.selectedProvider,
        selectedModel: s.selectedModel,
      }),
    )
    if (s.geminiKey.trim()) window.localStorage.setItem(GEMINI_KEY_STORAGE, s.geminiKey.trim())
    else window.localStorage.removeItem(GEMINI_KEY_STORAGE)
    window.localStorage.setItem(LOCAL_MODELS_KEY, JSON.stringify(s.localModels))
  } catch {
    // ignore quota errors
  }
}

export function getSettings(): AppSettings {
  return load()
}

export function updateSettings(patch: Partial<AppSettings>) {
  state = { ...load(), ...patch }
  persist(state)
  listeners.forEach((l) => l())
}

export function updateProvider(provider: ApiProvider, patch: Partial<ProviderSettings>) {
  const current = load()
  updateSettings({
    providers: { ...current.providers, [provider]: { ...current.providers[provider], ...patch } },
  })
}

function subscribe(l: Listener) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useSettings(): AppSettings {
  return useSyncExternalStore(subscribe, load, () => DEFAULT_SETTINGS)
}

export function isLocalProvider(p: ChatProvider): p is LocalProvider {
  return p === 'ollama' || p === 'lmstudio' || p === 'custom'
}

/** True when the given provider can be used right now (key set / local endpoint). */
export function providerReady(s: AppSettings, p: ApiProvider): boolean {
  if (isLocalProvider(p)) return Boolean(s.providers[p].baseUrl.trim())
  return Boolean(s.providers[p].apiKey.trim())
}

export function anyChatProviderReady(s: AppSettings): boolean {
  return (
    CLOUD_PROVIDERS.some((p) => providerReady(s, p)) ||
    s.localModels.length > 0
  )
}
