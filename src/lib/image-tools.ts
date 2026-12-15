import { IMAGE_BYTES_PROXY_PATH, isAllowedShareImageUrl } from './image-proxy'
import { slugify } from './transcript'

export interface MarkdownImageRef {
  alt: string
  url: string
}

export interface VisionThumbnail {
  mimeType: 'image/jpeg'
  base64: string
  dataUrl: string
}

const MAX_VISION_EDGE_PX = 768
const VISION_JPEG_QUALITY = 0.78
const MAX_MEMO_BLOBS = 12
const MAX_MEMO_THUMBS = 16

const blobMemo = new Map<string, Blob>()
const thumbMemo = new Map<string, VisionThumbnail>()
const DESCRIPTION_CACHE_KEY = 'chatdump.image-descriptions.v1'

/** Extract unique `![alt](url)` image references outside fenced code blocks. */
export function extractMarkdownImages(markdown: string): MarkdownImageRef[] {
  const withoutFences = markdown.replace(/```[\s\S]*?```/g, '')
  const seen = new Set<string>()
  const out: MarkdownImageRef[] = []
  const re = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(withoutFences)) !== null) {
    const url = match[2]!.trim()
    if (seen.has(url)) continue
    seen.add(url)
    out.push({ alt: match[1]?.trim() || 'Shared image', url })
  }
  return out
}

/**
 * Detect whether a transcript (or selection) is primarily an image share
 * (like ChatGPT `/s/m_…` or a single generated-image turn) with minimal text.
 */
export function analyzeImageShare(markdown: string): {
  images: MarkdownImageRef[]
  isImageOnly: boolean
} {
  const images = extractMarkdownImages(markdown)
  if (images.length === 0) return { images, isImageOnly: false }

  const bodyOnly = markdown
    .replace(/^#\s+.+$/m, '')
    .replace(/^(Source|Exported|Conversation Created):.+$/gm, '')
    .replace(/^##\s+.+$/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/^>\s*\*Image description:[\s\S]*?\*\s*$/gm, '')
    .trim()

  const wordCount = (bodyOnly.match(/\S+/g) ?? []).length
  return {
    images,
    isImageOnly: images.length === 1 && wordCount <= 35,
  }
}

function rememberBlob(key: string, blob: Blob) {
  blobMemo.delete(key)
  blobMemo.set(key, blob)
  while (blobMemo.size > MAX_MEMO_BLOBS) {
    const oldest = blobMemo.keys().next().value
    if (!oldest) break
    blobMemo.delete(oldest)
  }
}

/**
 * Fetch image bytes directly from the CDN first (0 server bandwidth when CORS
 * allows, e.g. `oaiusercontent.com`), falling back to our allowlisted stream
 * proxy only when CORS or SAS expiry blocks direct fetch.
 */
export async function fetchImageBlobClientFirst(
  urls: string[],
): Promise<Blob> {
  const primary = urls[0]
  if (!primary) throw new Error('Missing image URL')

  const hit = blobMemo.get(primary)
  if (hit) return hit

  // 1. Try direct browser CORS fetch on every candidate (zero server bandwidth!)
  for (const candidate of urls) {
    try {
      const resolvedUrl = candidate.startsWith('/')
        ? `${window.location.origin}${candidate}`
        : candidate
      const res = await fetch(resolvedUrl, { mode: 'cors' })
      if (res.ok) {
        const blob = await res.blob()
        if (blob.type.startsWith('image/') && blob.size > 0) {
          rememberBlob(primary, blob)
          return blob
        }
      }
    } catch {
      // Likely CORS-blocked (e.g. chatgpt.com/backend-api/estuary/...) — try proxy next
    }
  }

  // 2. Fallback to same-origin stream proxy for allowlisted non-CORS hosts
  for (const candidate of urls) {
    if (!candidate.startsWith('https://') || !isAllowedShareImageUrl(candidate)) continue
    const proxyUrl = `${IMAGE_BYTES_PROXY_PATH}?u=${encodeURIComponent(candidate)}`
    const res = await fetch(proxyUrl)
    if (res.ok) {
      const blob = await res.blob()
      if (blob.size > 0) {
        rememberBlob(primary, blob)
        return blob
      }
    }
  }

  throw new Error('Could not load image bytes.')
}

async function blobToPngBlob(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob
  const bitmap = await createImageBitmap(blob)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas unavailable')
    ctx.drawImage(bitmap, 0, 0)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (out) => (out ? resolve(out) : reject(new Error('PNG encode failed'))),
        'image/png',
      )
    })
  } finally {
    bitmap.close()
  }
}

/**
 * Copy actual image pixels (`image/png` ClipboardItem) to the system clipboard
 * so pressing ⌘V in Gemini, Claude, ChatGPT, or Slack attaches the picture.
 */
export async function copyImagePixelsToClipboard(urls: string[]): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false
  }
  try {
    // Pass a Promise<Blob> inside ClipboardItem so Safari preserves user activation.
    const pngPromise = fetchImageBlobClientFirst(urls).then(blobToPngBlob)
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngPromise })])
    return true
  } catch {
    return false
  }
}

export async function downloadImageFromUrls(urls: string[], label: string): Promise<boolean> {
  try {
    const blob = await fetchImageBlobClientFirst(urls)
    const ext =
      blob.type === 'image/png'
        ? 'png'
        : blob.type === 'image/webp'
          ? 'webp'
          : 'jpg'
    const href = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = href
    a.download = `${slugify(label || 'shared-image')}.${ext}`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(href)
    return true
  } catch {
    return false
  }
}

/**
 * Downscale an image in the user's browser to <=768px JPEG (~50 KB) for vision
 * requests — zero server image decoding or multi-megabyte uploads.
 */
export async function getClientVisionThumbnail(
  urls: string[],
): Promise<VisionThumbnail | null> {
  const primary = urls[0]
  if (!primary) return null
  const cached = thumbMemo.get(primary)
  if (cached) return cached

  try {
    const blob = await fetchImageBlobClientFirst(urls)
    const bitmap = await createImageBitmap(blob)
    try {
      const scale = Math.min(1, MAX_VISION_EDGE_PX / Math.max(bitmap.width, bitmap.height, 1))
      const width = Math.max(1, Math.round(bitmap.width * scale))
      const height = Math.max(1, Math.round(bitmap.height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      // Fill white behind transparent PNGs before JPEG encoding
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(bitmap, 0, 0, width, height)
      const dataUrl = canvas.toDataURL('image/jpeg', VISION_JPEG_QUALITY)
      const commaIdx = dataUrl.indexOf(',')
      if (commaIdx === -1) return null
      const thumb: VisionThumbnail = {
        mimeType: 'image/jpeg',
        base64: dataUrl.slice(commaIdx + 1),
        dataUrl,
      }
      thumbMemo.delete(primary)
      thumbMemo.set(primary, thumb)
      while (thumbMemo.size > MAX_MEMO_THUMBS) {
        const oldest = thumbMemo.keys().next().value
        if (!oldest) break
        thumbMemo.delete(oldest)
      }
      return thumb
    } finally {
      bitmap.close()
    }
  } catch {
    return null
  }
}

/** Collect up to `limit` compressed vision thumbnails for a Markdown string. */
export async function collectMarkdownVisionThumbnails(
  markdown: string,
  buildCandidates?: (url: string) => string[],
  limit = 3,
): Promise<VisionThumbnail[]> {
  const refs = extractMarkdownImages(markdown).slice(0, limit)
  if (refs.length === 0) return []
  const results = await Promise.all(
    refs.map((ref) =>
      getClientVisionThumbnail(buildCandidates ? buildCandidates(ref.url) : [ref.url]),
    ),
  )
  return results.filter((t): t is VisionThumbnail => Boolean(t))
}

// ── Cached per-image text descriptions (sessionStorage) ───────────────────

export function readImageDescriptions(): Record<string, string> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.sessionStorage.getItem(DESCRIPTION_CACHE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function getCachedImageDescription(url: string): string | null {
  return readImageDescriptions()[url] ?? null
}

export function saveCachedImageDescription(url: string, description: string) {
  if (typeof window === 'undefined') return
  try {
    const all = readImageDescriptions()
    all[url] = description
    const entries = Object.entries(all).slice(-40)
    window.sessionStorage.setItem(
      DESCRIPTION_CACHE_KEY,
      JSON.stringify(Object.fromEntries(entries)),
    )
  } catch {
    // ignore quota errors
  }
}

/**
 * Inject available `> *Image description: …*` lines underneath matching
 * `![alt](url)` lines so text-only pastes into LLMs carry full visual context.
 */
export function injectImageDescriptionsIntoMarkdown(
  markdown: string,
  descriptions: Record<string, string>,
): string {
  if (Object.keys(descriptions).length === 0) return markdown
  return markdown.replace(
    /(!\[[^\]]*\]\((https?:\/\/[^)\s]+)\))/g,
    (full, imgTag: string, url: string) => {
      const desc = descriptions[url.trim()]
      if (!desc) return full
      const singleLine = desc.replace(/\s+/g, ' ').trim()
      return `${imgTag}\n\n> *Image description: ${singleLine}*`
    },
  )
}
