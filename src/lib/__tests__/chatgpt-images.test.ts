import { describe, expect, test } from 'bun:test'
import { convertShareUrlToMarkdown } from '../extract'
import {
  extractFileIdFromOaiUrl,
  handleChatGptImageProxyRequest,
} from '../chatgpt-images'
import { buildShareUrl, toReaderParams } from '../platform'

describe('ChatGPT public images and /s/m_ share links', () => {
  test('maps /s/m_ URLs to /chatgpt/m_<id> and back', () => {
    const target = toReaderParams('https://chatgpt.com/s/m_6b21a3ea44a081918684c95b59352fd9')
    expect(target).toMatchObject({
      tool: 'chatgpt',
      id: 'm_6b21a3ea44a081918684c95b59352fd9',
      url: 'https://chatgpt.com/s/m_6b21a3ea44a081918684c95b59352fd9',
    })
    expect(buildShareUrl('chatgpt', 'm_6b21a3ea44a081918684c95b59352fd9')).toBe(
      'https://chatgpt.com/s/m_6b21a3ea44a081918684c95b59352fd9',
    )
  })

  test('extracts file_<32hex> from oaiusercontent raw URLs', () => {
    expect(
      extractFileIdFromOaiUrl(
        'https://sdmntprpolandcentral.oaiusercontent.com/files/00000000-8850-620a-b266-cdb684de18c4/raw?se=2026-12-15T20%3A46%3A12Z',
      ),
    ).toBe('file_000000008850620ab266cdb684de18c4')
  })

  test('resolves publicGeneratedImages in conversation shares via backend-anon file API', async () => {
    const shareId = '6b21a43e-6f18-83ea-bd94-1a4ac96346b8'
    const fileId = 'file_000000008850620ab266cdb684de18c4'
    const signedUrl =
      'https://sdmntprpolandcentral.oaiusercontent.com/files/00000000-8850-620a-b266-cdb684de18c4/raw?se=2099-01-01T00%3A00%3A00Z'

    const payload = {
      conversation: {
        title: 'SPL Token Functions Docs',
        messages: [
          { id: 'u1', role: 'user', content: 'drawing? okay' },
          {
            id: 'a1',
            role: 'assistant',
            content: '',
            publicGeneratedImages: [
              {
                title: '',
                file: {
                  fileId,
                  messageId: 'a1',
                  publicShareId: shareId,
                },
              },
            ],
          },
        ],
      },
    }

    const html = `<!doctype html><html><head><title>SPL Token Functions Docs</title></head><body><script id="__WEB_MOBILE_DATA__" type="application/json">${JSON.stringify(payload)}</script></body></html>`

    const result = await convertShareUrlToMarkdown(
      `https://chatgpt.com/share/${shareId}`,
      {
        disableCache: true,
        enableBrowserFallback: false,
        fetchImpl: async (input) => {
          const u = String(input)
          if (u === `https://chatgpt.com/backend-anon/share/${shareId}/file/${fileId}`) {
            return new Response(JSON.stringify({ status: 'success', download_url: signedUrl }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            })
          }
          return new Response(html, {
            status: 200,
            headers: { 'content-type': 'text/html' },
          })
        },
      },
    )

    expect(result.markdown).toContain(`![Generated image](${signedUrl})`)
  })

  test('extracts /s/m_ shared image posts using estuary ogImageUrl and drops promo followups', async () => {
    const postId = 'm_6b21a3ea44a081918684c95b59352fd9'
    const estuaryUrl =
      'https://chatgpt.com/backend-api/estuary/public_content/enc/eyJpZCI6Im1fZXhhbXBsZSJ9'

    const payload = {
      conversation: {
        title: 'Melancholic Figure at Sunset',
        userMessageCount: 0,
        sharedContent: {
          ogImageUrl: estuaryUrl,
        },
        messages: [
          {
            id: 'img-1',
            role: 'assistant',
            content: '',
            publicGeneratedImages: [
              {
                title: 'Melancholic Figure at Sunset',
                file: {
                  fileId: 'file_00000000631881f48139bde5cb318974',
                  messageId: 'img-1',
                  publicPostId: postId,
                },
              },
            ],
          },
          {
            id: 'promo-1',
            role: 'assistant',
            content: 'Make it your own:\n\n- Create a phone wallpaper',
            source: {
              references: [
                {
                  type: 'followup_a',
                  data: { source: 'image_receiver_followups' },
                },
              ],
            },
          },
        ],
      },
    }

    const html = `<!doctype html><html><head><title>Melancholic Figure at Sunset</title></head><body><script id="__WEB_MOBILE_DATA__" type="application/json">${JSON.stringify(payload)}</script></body></html>`

    const result = await convertShareUrlToMarkdown(`https://chatgpt.com/s/${postId}`, {
      disableCache: true,
      enableBrowserFallback: false,
      fetchImpl: async () =>
        new Response(html, { status: 200, headers: { 'content-type': 'text/html' } }),
    })

    expect(result.markdown).toContain(`![Melancholic Figure at Sunset](${estuaryUrl})`)
    expect(result.markdown).not.toContain('Make it your own')
  })

  test('image proxy redirects valid requests to fresh oaiusercontent URLs', async () => {
    const signedUrl =
      'https://sdmntprnortheu.oaiusercontent.com/files/00000000-8850-620a-b266-cdb684de18c4/raw?se=2099-01-01T00%3A00%3A00Z'
    const req = new Request(
      'https://chatdump.khrees.com/api/chatgpt-image?shareId=6b21a43e-6f18-83ea-bd94-1a4ac96346b8&fileId=file_000000008850620ab266cdb684de18c4',
    )
    const res = await handleChatGptImageProxyRequest(req, async () =>
      new Response(JSON.stringify({ download_url: signedUrl }), { status: 200 }),
    )
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(signedUrl)
  })
})
