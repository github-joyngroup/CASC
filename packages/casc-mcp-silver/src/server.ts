#!/usr/bin/env node
/**
 * CASC Silver Layer MCP Server
 *
 * Provides MCP tools for querying and managing business artifacts.
 * Artifacts are higher-level business objects built from Bronze layer data.
 */

import { BaseMcpServer } from '@casc/core';
import { SqliteSilverStore } from './storage/sqlite-store.js';
import { getExecutionTool, listExecutionsTool } from './tools/get-execution.js';
import { getSessionTool, listSessionsTool } from './tools/get-session.js';

class SilverMcpServer extends BaseMcpServer {
  private store: SqliteSilverStore;

  constructor() {
    super({
      name: 'casc-silver',
      version: '0.1.0',
      layer: 'silver',
      description: 'CASC Silver Layer - Business artifacts from structured data',
    });

    // Initialize SQLite store (embedded mode)
    const dbPath = process.env.CASC_SILVER_DB || './casc-silver.db';
    this.store = new SqliteSilverStore(dbPath);
  }

  protected async initialize(): Promise<void> {
    await this.store.initialize();
    console.error('[casc-silver] Storage initialized');
  }

  protected async shutdown(): Promise<void> {
    await this.store.close();
    console.error('[casc-silver] Storage closed');
  }

  protected registerTools(): void {
    // Get execution tool
    this.registerTool(
      {
        name: 'get_execution',
        description: `Get an execution artifact by ID.
Returns detailed information about a specific execution including status,
summary stats, errors, and current phase. Use includeHistory to see version history.`,
        inputSchema: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              description: 'The execution ID',
            },
            includeHistory: {
              type: 'boolean',
              description: 'Include version history (default: false)',
            },
          },
          required: ['id'],
        },
      },
      async (args) => getExecutionTool(this.store, args as Record<string, unknown>)
    );

    // List executions tool
    this.registerTool(
      {
        name: 'list_executions',
        description: `List execution artifacts with optional filters.
Returns a paginated list of executions. Filter by status, start time, or parent execution.`,
        inputSchema: {
          type: 'object',
          properties: {
            status: {
              type: 'string',
              enum: ['pending', 'running', 'completed', 'failed', 'paused', 'cancelled'],
              description: 'Filter by execution status',
            },
            startedAfter: {
              type: 'string',
              description: 'Filter executions started after this time (ISO 8601)',
            },
            parentId: {
              type: 'string',
              description: 'Filter by parent execution ID',
            },
            limit: {
              type: 'number',
              description: 'Maximum number of results (default: 50)',
            },
          },
        },
      },
      async (args) => listExecutionsTool(this.store, args as Record<string, unknown>)
    );

    // Get session tool
    this.registerTool(
      {
        name: 'get_session',
        description: `Get a session artifact.
Retrieve by session ID or get the active session for a user.
Sessions contain current context and recent activity.`,
        inputSchema: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              description: 'The session ID',
            },
            userId: {
              type: 'string',
              description: 'Get active session for this user ID',
            },
          },
        },
      },
      async (args) => getSessionTool(this.store, args as Record<string, unknown>)
    );

    // List sessions tool
    this.registerTool(
      {
        name: 'list_sessions',
        description: `List session artifacts with optional filters.
Returns sessions filtered by user, status, or activity time.`,
        inputSchema: {
          type: 'object',
          properties: {
            userId: {
              type: 'string',
              description: 'Filter by user ID',
            },
            status: {
              type: 'string',
              enum: ['active', 'idle', 'ended'],
              description: 'Filter by session status',
            },
            activeAfter: {
              type: 'string',
              description: 'Filter sessions active after this time (ISO 8601)',
            },
            limit: {
              type: 'number',
              description: 'Maximum number of results (default: 50)',
            },
          },
        },
      },
      async (args) => listSessionsTool(this.store, args as Record<string, unknown>)
    );

    // Get stats tool
    this.registerTool(
      {
        name: 'get_silver_stats',
        description: `Get statistics about the Silver layer data.
Returns counts of artifacts, executions, and sessions.`,
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      async () => {
        const stats = this.store.getStats();
        return JSON.stringify(stats, null, 2);
      }
    );

    // Save artifact tool (for creating/updating executions and sessions)
    this.registerTool(
      {
        name: 'save_artifact',
        description: `Save an artifact to the Silver layer.
Creates or updates an execution or session artifact.`,
        inputSchema: {
          type: 'object',
          properties: {
            artifact: {
              type: 'object',
              description: 'The artifact object to save (must include id and type)',
            },
          },
          required: ['artifact'],
        },
      },
      async (args) => {
        const params = args as { artifact: Record<string, unknown> };
        if (!params.artifact?.id || !params.artifact?.type) {
          return JSON.stringify({ error: 'Artifact must have id and type' });
        }

        // Add required fields if missing
        const now = new Date().toISOString();
        const artifactId = params.artifact.id as string;
        const artifact = {
          ...params.artifact,
          createdAt: params.artifact.createdAt || now,
          updatedAt: now,
          version: 1,
        };

        await this.store.saveArtifact(artifact as any);
        return JSON.stringify({ status: 'success', id: artifactId });
      }
    );
  }
}

// Start server
const server = new SilverMcpServer();
server.start().catch((error) => {
  console.error('Failed to start Silver MCP server:', error);
  process.exit(1);
});
