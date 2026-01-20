#!/usr/bin/env node
/**
 * CASC Bronze Layer MCP Server
 *
 * Provides MCP tools for querying structured data derived from raw logs and events.
 * This is the foundation layer that transforms raw data into queryable JSON structures.
 */

import { BaseMcpServer } from '@casc/core';
import { z } from 'zod';
import { SqliteBronzeStore } from './storage/sqlite-store.js';
import { queryLogsTool } from './tools/query-logs.js';
import { queryEventsTool } from './tools/query-events.js';
import { ingestLogsTool } from './tools/ingest-logs.js';
import { ingestDMMLogsTool } from './tools/ingest-dmm-logs.js';
import { ingestOutSystemsLogsTool } from './tools/ingest-outsystems-logs.js';
import { getStatsTool } from './tools/get-stats.js';

class BronzeMcpServer extends BaseMcpServer {
  private store: SqliteBronzeStore;

  constructor() {
    super({
      name: 'casc-bronze',
      version: '0.1.0',
      layer: 'bronze',
      description: 'CASC Bronze Layer - Structured data from raw logs and events',
    });

    // Initialize SQLite store (embedded mode)
    const dbPath = process.env.CASC_BRONZE_DB || './casc-bronze.db';
    this.store = new SqliteBronzeStore(dbPath);
  }

  protected async initialize(): Promise<void> {
    await this.store.initialize();
    console.error('[casc-bronze] Storage initialized');
  }

  protected async shutdown(): Promise<void> {
    await this.store.close();
    console.error('[casc-bronze] Storage closed');
  }

  protected registerTools(): void {
    // Query logs tool
    this.registerTool(
      {
        name: 'query_logs',
        description: `Query structured log entries from the Bronze layer.
Returns log entries matching the specified filters, ordered by timestamp.
Use this to find specific errors, trace issues, or analyze patterns.`,
        inputSchema: {
          type: 'object',
          properties: {
            level: {
              type: 'string',
              enum: ['debug', 'info', 'warn', 'error', 'fatal'],
              description: 'Filter by log level',
            },
            source: {
              type: 'string',
              description: 'Filter by source/component name',
            },
            messageContains: {
              type: 'string',
              description: 'Filter logs containing this text in the message',
            },
            correlationId: {
              type: 'string',
              description: 'Filter by correlation/trace ID',
            },
            fromTime: {
              type: 'string',
              description: 'Start time (ISO 8601)',
            },
            toTime: {
              type: 'string',
              description: 'End time (ISO 8601)',
            },
            limit: {
              type: 'number',
              description: 'Maximum number of results (default: 50)',
            },
          },
        },
      },
      async (args) => queryLogsTool(this.store, args as Record<string, unknown>)
    );

    // Query events tool
    this.registerTool(
      {
        name: 'query_events',
        description: `Query audit events from the Bronze layer.
Returns events matching the specified filters, ordered by timestamp.
Use this to track user actions, system events, and workflow state.`,
        inputSchema: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              description: 'Filter by action type (e.g., "migration.started")',
            },
            actorId: {
              type: 'string',
              description: 'Filter by actor/user ID',
            },
            targetType: {
              type: 'string',
              description: 'Filter by target type (e.g., "migration", "entity")',
            },
            targetId: {
              type: 'string',
              description: 'Filter by target ID',
            },
            result: {
              type: 'string',
              enum: ['success', 'failure'],
              description: 'Filter by result',
            },
            fromTime: {
              type: 'string',
              description: 'Start time (ISO 8601)',
            },
            toTime: {
              type: 'string',
              description: 'End time (ISO 8601)',
            },
            limit: {
              type: 'number',
              description: 'Maximum number of results (default: 50)',
            },
          },
        },
      },
      async (args) => queryEventsTool(this.store, args as Record<string, unknown>)
    );

    // Ingest logs tool
    this.registerTool(
      {
        name: 'ingest_logs',
        description: `Ingest raw log data into the Bronze layer.
Parses raw log lines and stores them as structured LogEntry objects.
Supports various log formats including JSON, common log format, and custom patterns.`,
        inputSchema: {
          type: 'object',
          properties: {
            logs: {
              type: 'array',
              items: { type: 'string' },
              description: 'Array of raw log lines to ingest',
            },
            source: {
              type: 'string',
              description: 'Source identifier for these logs',
            },
            format: {
              type: 'string',
              enum: ['auto', 'json', 'common', 'dmm'],
              description: 'Log format hint (default: auto)',
            },
          },
          required: ['logs'],
        },
      },
      async (args) => ingestLogsTool(this.store, args as Record<string, unknown>)
    );

    // Ingest DMM logs tool
    this.registerTool(
      {
        name: 'ingest_dmm_logs',
        description: `Ingest DMM application log files into the Bronze layer.
Parses DMM log files (.log) with format: HH:MM:SS.mmm : Message
Extracts instruction blocks, execution context, and error information.`,
        inputSchema: {
          type: 'object',
          properties: {
            filePath: {
              type: 'string',
              description: 'Path to the DMM log file',
            },
            logDate: {
              type: 'string',
              description: 'Date for the logs (YYYY-MM-DD). Auto-detected from filename if not provided.',
            },
          },
          required: ['filePath'],
        },
      },
      async (args) => ingestDMMLogsTool(this.store, args as Record<string, unknown>)
    );

    // Ingest OutSystems logs tool
    this.registerTool(
      {
        name: 'ingest_outsystems_logs',
        description: `Ingest OutSystems platform log files into the Bronze layer.
Parses OutSystems Excel log files (.xlsx) - both GeneralLog and ErrorLog formats.
Extracts structured data including session, user, module, and error information.`,
        inputSchema: {
          type: 'object',
          properties: {
            filePath: {
              type: 'string',
              description: 'Path to the OutSystems Excel log file (.xlsx)',
            },
            logType: {
              type: 'string',
              enum: ['general', 'error', 'auto'],
              description: 'Log type: general (GeneralLog), error (ErrorLog), or auto-detect from filename',
            },
          },
          required: ['filePath'],
        },
      },
      async (args) => ingestOutSystemsLogsTool(this.store, args as Record<string, unknown>)
    );

    // Get stats tool
    this.registerTool(
      {
        name: 'get_bronze_stats',
        description: `Get statistics about the Bronze layer data.
Returns counts, time ranges, and distribution of logs and events.
Useful for understanding the current state and data volume.`,
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      async () => getStatsTool(this.store)
    );
  }
}

// Start server
const server = new BronzeMcpServer();
server.start().catch((error) => {
  console.error('Failed to start Bronze MCP server:', error);
  process.exit(1);
});
