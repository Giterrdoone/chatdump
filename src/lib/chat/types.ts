export interface ChatMessageImage {
  mimeType: string
  base64: string
  dataUrl: string
}

export interface ChatMessage {
  content: string
  role: 'assistant' | 'system' | 'user'
  images?: ChatMessageImage[]
}

export type ChatProvider =
  | 'anthropic'
  | 'custom'
  | 'google'
  | 'grok'
  | 'lmstudio'
  | 'mistral'
  | 'ollama'
  | 'openai'

export type ModelTier = 'best' | 'cheap'

export interface ModelInfo {
  id: string
  name: string
  provider: ChatProvider
  tier: ModelTier
}

export interface ProviderConfig {
  apiKey?: string
  baseUrl?: string
  enabled: boolean
}

export interface ChatCompletionOptions {
  messages: ChatMessage[]
  model: string
  provider: ChatProvider
  providerConfig: ProviderConfig
  signal?: AbortSignal
}

export interface ProviderSettings {
  apiKey: string
  baseUrl: string
  enabled: boolean
}
