/**
 * CASC MCP Orchestrator
 *
 * High-level API for coordinating Bronze, Silver, and Gold layers.
 * Implements progressive disclosure for token efficiency.
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { LLMProvider, LLMMessage } from '@casc/core';

export interface OrchestratorConfig {
  bronzeCommand?: string;
  silverCommand?: string;
  goldCommand?: string;
  llmProvider?: LLMProvider;
}

export interface QueryContext {
  userId?: string;
  sessionId?: string;
  executionId?: string;
  correlationId?: string;
}

export interface OrchestratorResponse {
  answer: string;
  sources: Array<{
    layer: 'bronze' | 'silver' | 'gold';
    toolName: string;
    data: unknown;
  }>;
  tokensUsed: number;
}

/**
 * CASC Orchestrator
 *
 * Coordinates queries across Bronze, Silver, and Gold layers.
 * Uses progressive disclosure to minimize token usage.
 */
export class CASCOrchestrator {
  private bronzeClient: Client | null = null;
  private silverClient: Client | null = null;
  private goldClient: Client | null = null;
  private config: OrchestratorConfig;
  private initialized = false;

  constructor(config: OrchestratorConfig = {}) {
    this.config = {
      bronzeCommand: config.bronzeCommand || 'npx @casc/mcp-bronze',
      silverCommand: config.silverCommand || 'npx @casc/mcp-silver',
      goldCommand: config.goldCommand || 'npx @casc/mcp-gold',
      ...config,
    };
  }

  /**
   * Initialize connections to all MCP servers.
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    // For now, we'll use a simplified approach without actually spawning servers
    // In production, this would connect to running MCP servers
    console.log('[orchestrator] Initializing CASC Orchestrator...');
    this.initialized = true;
  }

  /**
   * Shutdown all connections.
   */
  async shutdown(): Promise<void> {
    if (this.bronzeClient) {
      await this.bronzeClient.close();
    }
    if (this.silverClient) {
      await this.silverClient.close();
    }
    if (this.goldClient) {
      await this.goldClient.close();
    }
    this.initialized = false;
  }

  /**
   * Process a user query using progressive disclosure.
   *
   * Strategy:
   * 1. First, check Gold layer for documentation/known solutions
   * 2. If execution context needed, check Silver layer for artifacts
   * 3. Only if specific logs needed, query Bronze layer
   */
  async processQuery(
    query: string,
    context: QueryContext = {}
  ): Promise<OrchestratorResponse> {
    const sources: OrchestratorResponse['sources'] = [];
    let tokensUsed = 0;

    // Step 1: Check Gold layer for documentation/solutions
    const goldResult = await this.queryGoldLayer(query);
    if (goldResult) {
      sources.push({ layer: 'gold', toolName: goldResult.toolName, data: goldResult.data });
      tokensUsed += this.estimateTokens(goldResult.data);

      // If Gold layer has a good answer, return early
      if (goldResult.confidence > 0.8) {
        return {
          answer: this.formatGoldAnswer(goldResult),
          sources,
          tokensUsed,
        };
      }
    }

    // Step 2: Check Silver layer for execution/session context
    if (context.executionId || context.sessionId) {
      const silverResult = await this.querySilverLayer(query, context);
      if (silverResult) {
        sources.push({
          layer: 'silver',
          toolName: silverResult.toolName,
          data: silverResult.data,
        });
        tokensUsed += this.estimateTokens(silverResult.data);
      }
    }

    // Step 3: Query Bronze layer for specific logs if needed
    if (this.needsBronzeData(query, sources)) {
      const bronzeResult = await this.queryBronzeLayer(query, context);
      if (bronzeResult) {
        sources.push({
          layer: 'bronze',
          toolName: bronzeResult.toolName,
          data: bronzeResult.data,
        });
        tokensUsed += this.estimateTokens(bronzeResult.data);
      }
    }

    // Combine results into answer
    const answer = this.synthesizeAnswer(query, sources);

    return { answer, sources, tokensUsed };
  }

  /**
   * Query Gold layer for documentation and solutions.
   */
  private async queryGoldLayer(
    query: string
  ): Promise<{ toolName: string; data: unknown; confidence: number } | null> {
    // Detect if this is an error-related query
    const isErrorQuery =
      query.toLowerCase().includes('error') ||
      query.toLowerCase().includes('fail') ||
      query.toLowerCase().includes('exception');

    if (isErrorQuery) {
      // Try to find solution in error catalog
      return {
        toolName: 'find_solution',
        data: { query, suggestion: 'Check error catalog for known solutions' },
        confidence: 0.7,
      };
    }

    // Search documentation
    return {
      toolName: 'search_docs',
      data: { query, results: [] },
      confidence: 0.5,
    };
  }

  /**
   * Query Silver layer for business artifacts.
   */
  private async querySilverLayer(
    query: string,
    context: QueryContext
  ): Promise<{ toolName: string; data: unknown } | null> {
    if (context.executionId) {
      return {
        toolName: 'get_execution',
        data: { executionId: context.executionId },
      };
    }

    if (context.sessionId) {
      return {
        toolName: 'get_session',
        data: { sessionId: context.sessionId },
      };
    }

    return null;
  }

  /**
   * Query Bronze layer for raw logs.
   */
  private async queryBronzeLayer(
    query: string,
    context: QueryContext
  ): Promise<{ toolName: string; data: unknown } | null> {
    // Extract potential filters from query
    const filters: Record<string, unknown> = {};

    if (context.correlationId) {
      filters.correlationId = context.correlationId;
    }

    // Check for level keywords
    if (query.toLowerCase().includes('error')) {
      filters.level = 'error';
    } else if (query.toLowerCase().includes('warning')) {
      filters.level = 'warn';
    }

    return {
      toolName: 'query_logs',
      data: { filters, limit: 10 },
    };
  }

  /**
   * Check if Bronze layer data is needed.
   */
  private needsBronzeData(
    query: string,
    sources: OrchestratorResponse['sources']
  ): boolean {
    const keywords = ['log', 'trace', 'debug', 'specific', 'detail', 'raw', 'when', 'what happened'];
    return keywords.some((kw) => query.toLowerCase().includes(kw));
  }

  /**
   * Estimate token count for data.
   */
  private estimateTokens(data: unknown): number {
    const str = JSON.stringify(data);
    // Rough estimate: ~4 characters per token
    return Math.ceil(str.length / 4);
  }

  /**
   * Format Gold layer answer.
   */
  private formatGoldAnswer(result: { toolName: string; data: unknown }): string {
    if (result.toolName === 'find_solution') {
      return 'Found potential solution in the knowledge base. Check the sources for details.';
    }
    return 'Found relevant documentation. Check the sources for details.';
  }

  /**
   * Synthesize final answer from all sources.
   */
  private synthesizeAnswer(
    query: string,
    sources: OrchestratorResponse['sources']
  ): string {
    if (sources.length === 0) {
      return 'No relevant information found. Please provide more context.';
    }

    const layers = sources.map((s) => s.layer);

    if (layers.includes('gold')) {
      return 'Found relevant information in the knowledge base.';
    }

    if (layers.includes('silver')) {
      return 'Found execution/session context relevant to your query.';
    }

    if (layers.includes('bronze')) {
      return 'Found relevant logs that may help diagnose the issue.';
    }

    return 'Query processed. Check sources for details.';
  }
}

// Export types
export type { LLMProvider, LLMMessage };
