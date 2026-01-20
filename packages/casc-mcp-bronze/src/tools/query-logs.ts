/**
 * Query Logs Tool
 *
 * MCP tool handler for querying structured log entries.
 */

import type { SqliteBronzeStore } from '../storage/sqlite-store.js';
import type { LogQueryFilter } from '@casc/core';

interface QueryLogsArgs {
  level?: string;
  source?: string;
  messageContains?: string;
  correlationId?: string;
  fromTime?: string;
  toTime?: string;
  limit?: number;
}

export async function queryLogsTool(
  store: SqliteBronzeStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as QueryLogsArgs;

  const filter: LogQueryFilter = {};

  if (params.level) {
    filter.level = params.level as LogQueryFilter['level'];
  }

  if (params.source) {
    filter.source = params.source;
  }

  if (params.messageContains) {
    filter.messageContains = params.messageContains;
  }

  if (params.correlationId) {
    filter.correlationId = params.correlationId;
  }

  if (params.fromTime || params.toTime) {
    filter.timeRange = {
      from: params.fromTime,
      to: params.toTime,
    };
  }

  const result = await store.queryLogs(filter, {
    limit: params.limit || 50,
  });

  // Format output for token efficiency
  const summary = {
    total: result.total,
    returned: result.items.length,
    hasMore: result.hasMore,
  };

  // Compact log representation
  const logs = result.items.map((log) => ({
    id: log.id,
    time: log.timestamp,
    level: log.level,
    source: log.source,
    message: log.message.length > 200 ? log.message.substring(0, 200) + '...' : log.message,
    ...(log.correlationId && { correlationId: log.correlationId }),
    ...(log.context && Object.keys(log.context).length > 0 && { context: log.context }),
  }));

  return JSON.stringify({ summary, logs }, null, 2);
}
