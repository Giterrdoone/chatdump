import { useSyncExternalStore } from 'react'
import { detectPlatform, type PlatformId } from './platform'

const LIBRARY_KEY = 'chatdump.library.v2'
const LEGACY_RECENTS_KEY = 'chatdump.recent-urls.v1'
const MAX_ENTRIES = 30

export interface LibraryEntry {
  url: string
  title: string
  platform: PlatformId | null
  messageCount: number
  savedAt: number
}

type Listener = () => void
const listeners = new Set<Listener>()
let cache: LibraryEntry[] | null = null
const EMPTY: LibraryEntry[] = []

function read(): LibraryEntry[] {
  if (typeof window === 'undefined') return EMPTY
  if (cache) return cache
  try {
    const raw = window.localStorage.getItem(LIBRARY_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      cache = Array.isArray(parsed)
        ? parsed.filter(
            (e): e is LibraryEntry =>
              e && typeof e.url === 'string' && typeof e.title === 'string',
          )
        : []
      return cache
    }
    // Migrate v1 (plain URL list)
    const legacy = window.localStorage.getItem(LEGACY_RECENTS_KEY)
    const urls: unknown = legacy ? JSON.parse(legacy) : []
    cache = Array.isArray(urls)
      ? urls
          .filter((u): u is string => typeof u === 'string')
          .map((url, i) => ({
            url,
            title: '',
            platform: detectPlatform(url)?.id ?? null,
            messageCount: 0,
            savedAt: Date.now() - i * 1000,
          }))
      : []
    write(cache)
    window.localStorage.removeItem(LEGACY_RECENTS_KEY)
    return cache
  } catch {
    cache = []
    return cache
  }
}

function write(entries: LibraryEntry[]) {
  cache = entries
  try {
    window.localStorage.setItem(LIBRARY_KEY, JSON.stringify(entries))
  } catch {
    // ignore quota errors
  }
  listeners.forEach((l) => l())
}

export function getLibrary(): LibraryEntry[] {
  return read()
}

export function saveToLibrary(entry: Omit<LibraryEntry, 'savedAt'>) {
  const rest = read().filter((e) => e.url !== entry.url)
  write([{ ...entry, savedAt: Date.now() }, ...rest].slice(0, MAX_ENTRIES))
}

export function removeFromLibrary(url: string): LibraryEntry | undefined {
  const all = read()
  const removed = all.find((e) => e.url === url)
  write(all.filter((e) => e.url !== url))
  return removed
}

export function clearLibrary(): LibraryEntry[] {
  const previous = read()
  write([])
  return previous
}

export function restoreLibrary(entries: LibraryEntry[]) {
  const existing = read()
  const urls = new Set(entries.map((e) => e.url))
  write(
    [...entries, ...existing.filter((e) => !urls.has(e.url))]
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(0, MAX_ENTRIES),
  )
}

function subscribe(listener: Listener) {
  listeners.add(listener)
  const onStorage = (e: StorageEvent) => {
    if (e.key === LIBRARY_KEY) {
      cache = null
      listener()
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function useLibrary(): LibraryEntry[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY)
}

export function relativeTime(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.round(h / 24)
  if (d < 7) return `${d}d ago`
  const w = Math.round(d / 7)
  if (w < 5) return `${w}w ago`
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
