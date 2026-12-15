const INSTALL_ID_KEY = 'chatdump.device-id.v1'

let cachedFp: string | null = null

function fnv1a(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x811c9dc5 ^ 0x9e3779b9
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i)
    h1 ^= c
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= c ^ (i & 0xff)
    h2 = Math.imul(h2, 0x01000193)
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`
}

/**
 * Lightweight, privacy-safe device fingerprint for free-tier rate limiting.
 * Combines stable hardware/screen/locale traits so incognito tabs on the same
 * device share the hardware hash, plus a persistent browser install token.
 */
export function getClientDeviceFingerprint(): string {
  if (typeof window === 'undefined') return 'ssr'
  if (cachedFp) return cachedFp

  const nav = window.navigator
  const scr = window.screen
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  const hardwareTraits = [
    scr?.width ?? 0,
    scr?.height ?? 0,
    scr?.colorDepth ?? 0,
    Math.round((window.devicePixelRatio || 1) * 100),
    nav?.hardwareConcurrency ?? 0,
    (nav as Navigator & { deviceMemory?: number })?.deviceMemory ?? 0,
    nav?.language ?? '',
    nav?.platform ?? '',
    tz,
  ].join('|')

  const hwHash = fnv1a(hardwareTraits)

  let installId = ''
  try {
    installId = window.localStorage.getItem(INSTALL_ID_KEY) ?? ''
    if (!installId) {
      installId = fnv1a(`${hwHash}:${Date.now()}:${Math.random()}`)
      window.localStorage.setItem(INSTALL_ID_KEY, installId)
    }
  } catch {
    installId = hwHash
  }

  // Server buckets primarily on hwHash (survives clearing localStorage/incognito) + UA/IP
  cachedFp = `v1.${hwHash}.${installId.slice(0, 10)}`
  return cachedFp
}
