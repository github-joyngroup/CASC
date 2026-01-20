/**
 * CASC Chat Widget
 *
 * Framework-agnostic chat interface for AI support.
 * Can be integrated with React, Vue, or vanilla JavaScript.
 */

import {
  CASCOrchestrator,
  type OrchestratorConfig,
  type QueryContext,
  type OrchestratorResponse,
} from '@casc/orchestrator';

/**
 * Chat message structure.
 */
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  sources?: OrchestratorResponse['sources'];
  tokensUsed?: number;
}

/**
 * Chat session state.
 */
export interface ChatSession {
  id: string;
  userId?: string;
  messages: ChatMessage[];
  context: QueryContext;
  createdAt: string;
  lastActivityAt: string;
}

/**
 * Chat widget configuration.
 */
export interface ChatWidgetConfig extends OrchestratorConfig {
  welcomeMessage?: string;
  placeholderText?: string;
  userId?: string;
  sessionId?: string;
  executionId?: string;
  onMessage?: (message: ChatMessage) => void;
  onError?: (error: Error) => void;
}

/**
 * Generate unique ID.
 */
function generateId(): string {
  return `${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * CASC Chat Widget
 *
 * Core chat functionality that can be used with any UI framework.
 */
export class CASCChat {
  private orchestrator: CASCOrchestrator;
  private session: ChatSession;
  private config: ChatWidgetConfig;
  private initialized = false;

  constructor(config: ChatWidgetConfig = {}) {
    this.config = {
      welcomeMessage: 'Hello! I\'m your AI support assistant. How can I help you today?',
      placeholderText: 'Type your message...',
      ...config,
    };

    this.orchestrator = new CASCOrchestrator(config);

    // Initialize session
    const now = new Date().toISOString();
    this.session = {
      id: config.sessionId || generateId(),
      userId: config.userId,
      messages: [],
      context: {
        userId: config.userId,
        sessionId: config.sessionId,
        executionId: config.executionId,
      },
      createdAt: now,
      lastActivityAt: now,
    };
  }

  /**
   * Initialize the chat widget.
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    await this.orchestrator.initialize();

    // Add welcome message
    if (this.config.welcomeMessage) {
      const welcomeMsg: ChatMessage = {
        id: generateId(),
        role: 'assistant',
        content: this.config.welcomeMessage,
        timestamp: new Date().toISOString(),
      };
      this.session.messages.push(welcomeMsg);
      this.config.onMessage?.(welcomeMsg);
    }

    this.initialized = true;
  }

  /**
   * Send a message and get a response.
   */
  async sendMessage(content: string): Promise<ChatMessage> {
    if (!this.initialized) {
      await this.initialize();
    }

    // Add user message
    const userMessage: ChatMessage = {
      id: generateId(),
      role: 'user',
      content,
      timestamp: new Date().toISOString(),
    };
    this.session.messages.push(userMessage);
    this.session.lastActivityAt = userMessage.timestamp;
    this.config.onMessage?.(userMessage);

    try {
      // Process through orchestrator
      const response = await this.orchestrator.processQuery(content, this.session.context);

      // Create assistant message
      const assistantMessage: ChatMessage = {
        id: generateId(),
        role: 'assistant',
        content: response.answer,
        timestamp: new Date().toISOString(),
        sources: response.sources,
        tokensUsed: response.tokensUsed,
      };

      this.session.messages.push(assistantMessage);
      this.session.lastActivityAt = assistantMessage.timestamp;
      this.config.onMessage?.(assistantMessage);

      return assistantMessage;
    } catch (error) {
      const err = error instanceof Error ? error : new Error('Unknown error');
      this.config.onError?.(err);

      // Create error message
      const errorMessage: ChatMessage = {
        id: generateId(),
        role: 'assistant',
        content: `I encountered an error processing your request: ${err.message}. Please try again.`,
        timestamp: new Date().toISOString(),
      };

      this.session.messages.push(errorMessage);
      this.config.onMessage?.(errorMessage);

      return errorMessage;
    }
  }

  /**
   * Get all messages in the session.
   */
  getMessages(): ChatMessage[] {
    return [...this.session.messages];
  }

  /**
   * Get the current session.
   */
  getSession(): ChatSession {
    return { ...this.session };
  }

  /**
   * Update context (e.g., when user switches to a different execution).
   */
  updateContext(context: Partial<QueryContext>): void {
    this.session.context = { ...this.session.context, ...context };
  }

  /**
   * Clear chat history.
   */
  clearHistory(): void {
    this.session.messages = [];

    // Re-add welcome message
    if (this.config.welcomeMessage) {
      const welcomeMsg: ChatMessage = {
        id: generateId(),
        role: 'assistant',
        content: this.config.welcomeMessage,
        timestamp: new Date().toISOString(),
      };
      this.session.messages.push(welcomeMsg);
    }
  }

  /**
   * Shutdown the chat widget.
   */
  async shutdown(): Promise<void> {
    await this.orchestrator.shutdown();
    this.initialized = false;
  }

  /**
   * Get token usage statistics.
   */
  getTokenStats(): { totalTokens: number; messageCount: number; avgTokensPerMessage: number } {
    const assistantMessages = this.session.messages.filter(
      (m) => m.role === 'assistant' && m.tokensUsed
    );

    const totalTokens = assistantMessages.reduce((sum, m) => sum + (m.tokensUsed || 0), 0);
    const messageCount = assistantMessages.length;
    const avgTokensPerMessage = messageCount > 0 ? totalTokens / messageCount : 0;

    return { totalTokens, messageCount, avgTokensPerMessage };
  }
}

// Export types
export type {
  OrchestratorConfig,
  QueryContext,
  OrchestratorResponse,
};
