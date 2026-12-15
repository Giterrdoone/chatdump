import { describe, expect, test } from 'bun:test'
import {
  buildShareUrl,
  checkShareLink,
  findShareLinkInText,
  parseToolAlias,
  toReaderParams,
} from '../platform'

describe('platform tool/id shortcuts', () => {
  test('parses canonical tool names and aliases', () => {
    expect(parseToolAlias('chatgpt')).toBe('chatgpt')
    expect(parseToolAlias('gpt')).toBe('chatgpt')
    expect(parseToolAlias('openai')).toBe('chatgpt')
    expect(parseToolAlias('claude')).toBe('claude')
    expect(parseToolAlias('gemini')).toBe('gemini')
    expect(parseToolAlias('grok')).toBe('grok')
    expect(parseToolAlias('meta')).toBe('meta')
    expect(parseToolAlias('metaai')).toBe('meta')
    expect(parseToolAlias('unknown')).toBeNull()
  })

  test('expands (tool, id) pairs to upstream share URLs', () => {
    expect(buildShareUrl('meta', 'ZFb2Mi2dZI')).toBe('https://meta.ai/share/c/ZFb2Mi2dZI')
    expect(buildShareUrl('chatgpt', '68a1b2c3')).toBe('https://chatgpt.com/share/68a1b2c3')
    expect(buildShareUrl('claude', '51c6593c-c94b')).toBe('https://claude.ai/share/51c6593c-c94b')
    expect(buildShareUrl('gemini', 'ee5bab956b9f')).toBe('https://gemini.google.com/share/ee5bab956b9f')
    expect(buildShareUrl('gemini', 'P31DmQU0QsFI')).toBe('https://share.gemini.google/P31DmQU0QsFI')
    expect(buildShareUrl('grok', 'c2hhcmQtNQ_123')).toBe('https://grok.com/share/c2hhcmQtNQ_123')
  })

  test('converts full share URLs into canonical { tool, id } reader params', () => {
    expect(toReaderParams('https://www.meta.ai/share/c/ZFb2Mi2dZI')).toMatchObject({
      tool: 'meta',
      id: 'ZFb2Mi2dZI',
      url: 'https://meta.ai/share/c/ZFb2Mi2dZI',
    })
    expect(toReaderParams('https://g.co/gemini/share/ee5bab956b9f?utm=1')).toMatchObject({
      tool: 'gemini',
      id: 'ee5bab956b9f',
      url: 'https://gemini.google.com/share/ee5bab956b9f',
    })
    expect(toReaderParams('https://share.gemini.google/P31DmQU0QsFI')).toMatchObject({
      tool: 'gemini',
      id: 'P31DmQU0QsFI',
      url: 'https://share.gemini.google/P31DmQU0QsFI',
    })
  })

  test('accepts {tool}/{id} shorthands and chatdump permalinks', () => {
    expect(toReaderParams('meta/ZFb2Mi2dZI')).toMatchObject({
      tool: 'meta',
      id: 'ZFb2Mi2dZI',
      url: 'https://meta.ai/share/c/ZFb2Mi2dZI',
    })
    expect(toReaderParams('/gpt/12345678-1234-1234-1234-1234567890ab')).toMatchObject({
      tool: 'chatgpt',
      id: '12345678-1234-1234-1234-1234567890ab',
      url: 'https://chatgpt.com/share/12345678-1234-1234-1234-1234567890ab',
    })
    expect(toReaderParams('https://chatdump.khrees.com/meta/ZFb2Mi2dZI')).toMatchObject({
      tool: 'meta',
      id: 'ZFb2Mi2dZI',
      url: 'https://meta.ai/share/c/ZFb2Mi2dZI',
    })
  })

  test('rejects non-share URLs on supported domains', () => {
    expect(checkShareLink('https://chatgpt.com/pricing')).toEqual({
      ok: false,
      reason: 'unsupported',
    })
    expect(findShareLinkInText('Check out https://claude.ai/share/abc-123-def!')).toMatchObject({
      tool: 'claude',
      id: 'abc-123-def',
    })
  })
})
