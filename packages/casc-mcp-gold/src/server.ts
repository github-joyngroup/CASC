#!/usr/bin/env node
/**
 * CASC Gold Layer MCP Server
 *
 * Provides MCP tools for knowledge base access and semantic search.
 * Contains documentation, error catalogs, and best practices.
 */

import { BaseMcpServer } from '@casc/core';
import { SqliteGoldStore } from './storage/sqlite-store.js';
import { searchDocsTool, getDocTool, indexDocTool } from './tools/search-docs.js';
import { findSolutionTool, listErrorCatalogTool, addErrorEntryTool } from './tools/find-solution.js';

class GoldMcpServer extends BaseMcpServer {
  private store: SqliteGoldStore;

  constructor() {
    super({
      name: 'casc-gold',
      version: '0.1.0',
      layer: 'gold',
      description: 'CASC Gold Layer - Knowledge base and semantic search',
    });

    // Initialize SQLite store (embedded mode)
    const dbPath = process.env.CASC_GOLD_DB || './casc-gold.db';
    this.store = new SqliteGoldStore(dbPath);
  }

  protected async initialize(): Promise<void> {
    await this.store.initialize();
    console.error('[casc-gold] Storage initialized');
  }

  protected async shutdown(): Promise<void> {
    await this.store.close();
    console.error('[casc-gold] Storage closed');
  }

  protected registerTools(): void {
    // Search documents tool
    this.registerTool(
      {
        name: 'search_docs',
        description: `Search documentation in the knowledge base.
Uses full-text search with BM25 ranking to find relevant documents.
Returns matching documents with content snippets and relevance scores.`,
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Search query',
            },
            limit: {
              type: 'number',
              description: 'Maximum number of results (default: 10)',
            },
          },
          required: ['query'],
        },
      },
      async (args) => searchDocsTool(this.store, args as Record<string, unknown>)
    );

    // Get document tool
    this.registerTool(
      {
        name: 'get_doc',
        description: `Get a specific document by ID.
Returns the full document content and metadata.`,
        inputSchema: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              description: 'Document ID',
            },
          },
          required: ['id'],
        },
      },
      async (args) => getDocTool(this.store, args as Record<string, unknown>)
    );

    // Index document tool
    this.registerTool(
      {
        name: 'index_doc',
        description: `Index a document in the knowledge base.
Adds or updates a document for full-text search.`,
        inputSchema: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              description: 'Document ID',
            },
            content: {
              type: 'string',
              description: 'Document content',
            },
            metadata: {
              type: 'object',
              description: 'Optional metadata (title, category, tags, etc.)',
            },
          },
          required: ['id', 'content'],
        },
      },
      async (args) => indexDocTool(this.store, args as Record<string, unknown>)
    );

    // Find solution tool
    this.registerTool(
      {
        name: 'find_solution',
        description: `Find a solution for an error message.
Searches the error catalog for matching errors and returns known solutions.
Use this when encountering errors to find quick resolutions.`,
        inputSchema: {
          type: 'object',
          properties: {
            errorMessage: {
              type: 'string',
              description: 'The error message to find a solution for',
            },
          },
          required: ['errorMessage'],
        },
      },
      async (args) => findSolutionTool(this.store, args as Record<string, unknown>)
    );

    // List error catalog tool
    this.registerTool(
      {
        name: 'list_error_catalog',
        description: `List all errors in the error catalog.
Returns a summary of all known errors with their codes and titles.`,
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      async (args) => listErrorCatalogTool(this.store, args as Record<string, unknown>)
    );

    // Add error catalog entry tool
    this.registerTool(
      {
        name: 'add_error_entry',
        description: `Add an entry to the error catalog.
Documents a known error with its causes and solutions.`,
        inputSchema: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              description: 'Unique error entry ID',
            },
            errorCode: {
              type: 'string',
              description: 'Error code (e.g., "DMM001")',
            },
            errorPattern: {
              type: 'string',
              description: 'Pattern to match in error messages',
            },
            title: {
              type: 'string',
              description: 'Short title describing the error',
            },
            description: {
              type: 'string',
              description: 'Detailed description of the error',
            },
            causes: {
              type: 'array',
              items: { type: 'string' },
              description: 'Possible causes of the error',
            },
            solutions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  description: { type: 'string' },
                  steps: { type: 'array', items: { type: 'string' } },
                },
              },
              description: 'Solutions for the error',
            },
          },
          required: ['id', 'errorCode', 'title'],
        },
      },
      async (args) => addErrorEntryTool(this.store, args as Record<string, unknown>)
    );

    // Get stats tool
    this.registerTool(
      {
        name: 'get_gold_stats',
        description: `Get statistics about the Gold layer knowledge base.
Returns document count, index size, and last update time.`,
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      async () => {
        const stats = await this.store.getIndexStats();
        const errors = await this.store.listErrorCatalog();
        return JSON.stringify(
          {
            ...stats,
            errorCatalogCount: errors.length,
          },
          null,
          2
        );
      }
    );
  }
}

// Start server
const server = new GoldMcpServer();
server.start().catch((error) => {
  console.error('Failed to start Gold MCP server:', error);
  process.exit(1);
});
