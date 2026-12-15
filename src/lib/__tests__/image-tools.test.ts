import { describe, expect, test } from 'bun:test'
import {
  handleImageBytesProxyRequest,
  isAllowedShareImageUrl,
} from '../image-proxy'
import {
  analyzeImageShare,
  extractMarkdownImages,
  injectImageDescriptionsIntoMarkdown,
} from '../image-tools'

describe('image tools and frugal image byte proxy', () => {
  test('allowlists only known AI share image hosts and blocks arbitrary/internal hosts', () => {
    expect(
      isAllowedShareImageUrl(
        'https://chatgpt.com/backend-api/estuary/public_content/enc/eyJpZCI6ImFiYyJ9',
      ),
    ).toBe(true)
    expect(
      isAllowedShareImageUrl(
        'https://sdmntprnortheu.oaiusercontent.com/files/00000000-6318-81f4-8139-bde5cb318974/raw?se=2099',
      ),
    ).toBe(true)
    expect(isAllowedShareImageUrl('https://lh3.googleusercontent.com/gg/example')).toBe(true)
    expect(isAllowedShareImageUrl('https://assets.grok.com/users/u1/image.jpg')).toBe(true)

    // Disallowed paths/hosts (SSRF / open-proxy protection)
    expect(isAllowedShareImageUrl('https://chatgpt.com/backend-api/accounts/check')).toBe(false)
    expect(isAllowedShareImageUrl('https://evil.example.com/image.png')).toBe(false)
    expect(isAllowedShareImageUrl('http://127.0.0.1:3000/secret.png')).toBe(false)
  })

  test('streams allowlisted images with 1h private cache header and rejects non-images', async () => {
    const estuary =
      'https://chatgpt.com/backend-api/estuary/public_content/enc/eyJpZCI6ImFiYyJ9'
    const okRes = await handleImageBytesProxyRequest(
      new Request(`https://chatdump.khrees.com/api/image-bytes?u=${encodeURIComponent(estuary)}`),
      async () =>
        new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        }),
    )
    expect(okRes.status).toBe(200)
    expect(okRes.headers.get('content-type')).toBe('image/jpeg')
    expect(okRes.headers.get('cache-control')).toContain('max-age=3600')
    expect((await okRes.arrayBuffer()).byteLength).toBe(3)

    const forbiddenRes = await handleImageBytesProxyRequest(
      new Request('https://chatdump.khrees.com/api/image-bytes?u=https%3A%2F%2Fexample.com%2Fa.png'),
    )
    expect(forbiddenRes.status).toBe(403)
  })

  test('detects image-only shares vs mixed text+image conversations and injects descriptions', () => {
    const imageOnlyMd = [
      '# ChatGPT - Melancholic Figure at Sunset',
      '',
      'Source: https://chatgpt.com/s/m_6b21a3ea44a081918684c95b59352fd9',
      'Exported: December 15, 2026 at 8:57 PM UTC',
      '',
      '## Assistant',
      '',
      '![Melancholic Figure at Sunset](https://chatgpt.com/backend-api/estuary/public_content/enc/abc)',
    ].join('\n')

    const analysis = analyzeImageShare(imageOnlyMd)
    expect(analysis.images).toHaveLength(1)
    expect(analysis.isImageOnly).toBe(true)

    const enriched = injectImageDescriptionsIntoMarkdown(imageOnlyMd, {
      'https://chatgpt.com/backend-api/estuary/public_content/enc/abc':
        'Cartoon figure seated at sunset covering its face.',
    })
    expect(enriched).toContain(
      '> *Image description: Cartoon figure seated at sunset covering its face.*',
    )

    const longMixedMd = `${imageOnlyMd}\n\n## User\n\n${'word '.repeat(60)}`
    expect(analyzeImageShare(longMixedMd).isImageOnly).toBe(false)
    expect(extractMarkdownImages('```md\n![ignored](https://a.com/x.png)\n```')).toHaveLength(0)
  })
})
