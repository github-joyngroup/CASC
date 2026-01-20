/**
 * LLM Provider Interfaces
 *
 * Abstract interfaces for multi-provider LLM support.
 * Allows swapping between Claude, OpenAI, Azure, and local models.
 */

/**
 * Message role in a conversation.
 */
export type MessageRole = 'system' | 'user' | 'assistant';

/**
 * A message in a conversation.
 */
export interface LLMMessage {
  role: MessageRole;
  content: string;
}

/**
 * Options for LLM chat completion.
 */
export interface ChatOptions {
  model?: string;
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  stopSequences?: string[];
  systemPrompt?: string;
}

/**
 * Token usage information.
 */
export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

/**
 * Response from LLM chat completion.
 */
export interface LLMResponse {
  content: string;
  role: 'assistant';
  finishReason: 'stop' | 'length' | 'content_filter' | 'error';
  usage?: TokenUsage;
  model?: string;
}

/**
 * Streaming chunk from LLM.
 */
export interface StreamChunk {
  content: string;
  done: boolean;
}

/**
 * LLM Provider interface.
 * Implement this for each provider (Claude, OpenAI, etc).
 */
export interface LLMProvider {
  /**
   * Provider identifier.
   */
  readonly id: string;

  /**
   * Human-readable provider name.
   */
  readonly name: string;

  /**
   * Check if the provider is available/configured.
   */
  isAvailable(): Promise<boolean>;

  /**
   * Send a chat completion request.
   */
  chat(messages: LLMMessage[], options?: ChatOptions): Promise<LLMResponse>;

  /**
   * Stream a chat completion request.
   */
  chatStream?(
    messages: LLMMessage[],
    options?: ChatOptions
  ): AsyncGenerator<StreamChunk, void, unknown>;

  /**
   * Generate embeddings for text.
   * Returns null if provider doesn't support embeddings.
   */
  embed?(text: string | string[]): Promise<number[][] | null>;

  /**
   * Get available models for this provider.
   */
  listModels?(): Promise<string[]>;

  /**
   * Estimate token count for text.
   */
  estimateTokens?(text: string): number;
}

/**
 * Configuration for multi-provider LLM client.
 */
export interface LLMClientConfig {
  defaultProvider: string;
  providers: Record<string, ProviderConfig>;
  fallbackOrder?: string[];
}

export interface ProviderConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  maxRetries?: number;
  timeout?: number;
  customHeaders?: Record<string, string>;
}

/**
 * Multi-provider LLM client interface.
 */
export interface LLMClient {
  /**
   * Get a specific provider.
   */
  getProvider(id: string): LLMProvider | undefined;

  /**
   * Get the default provider.
   */
  getDefaultProvider(): LLMProvider;

  /**
   * Chat with automatic fallback.
   */
  chat(messages: LLMMessage[], options?: ChatOptions & { provider?: string }): Promise<LLMResponse>;

  /**
   * Generate embeddings with the best available provider.
   */
  embed(text: string | string[]): Promise<number[][]>;
}
