/**
 * Query Events Tool
 *
 * MCP tool handler for querying audit events.
 */

import type { SqliteBronzeStore } from '../storage/sqlite-store.js';
import type { EventQueryFilter } from '@casc/core';

interface QueryEventsArgs {
  action?: string;
  actorId?: string;
  targetType?: string;
  targetId?: string;
  result?: 'success' | 'failure';
  fromTime?: string;
  toTime?: string;
  limit?: number;
}

export async function queryEventsTool(
  store: SqliteBronzeStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as QueryEventsArgs;

  const filter: EventQueryFilter = {};

  if (params.action) {
    filter.action = params.action;
  }

  if (params.actorId) {
    filter.actorId = params.actorId;
  }

  if (params.targetType) {
    filter.targetType = params.targetType;
  }

  if (params.targetId) {
    filter.targetId = params.targetId;
  }

  if (params.result) {
    filter.result = params.result;
  }

  if (params.fromTime || params.toTime) {
    filter.timeRange = {
      from: params.fromTime,
      to: params.toTime,
    };
  }

  const result = await store.queryEvents(filter, {
    limit: params.limit || 50,
  });

  // Format output for token efficiency
  const summary = {
    total: result.total,
    returned: result.items.length,
    hasMore: result.hasMore,
  };

  // Compact event representation
  const events = result.items.map((event) => ({
    id: event.id,
    time: event.timestamp,
    action: event.action,
    actor: `${event.actor.type}:${event.actor.id}${event.actor.name ? ` (${event.actor.name})` : ''}`,
    target: `${event.target.type}:${event.target.id}${event.target.name ? ` (${event.target.name})` : ''}`,
    result: event.result,
    ...(event.correlationId && { correlationId: event.correlationId }),
    ...(event.metadata && Object.keys(event.metadata).length > 0 && { metadata: event.metadata }),
  }));

  return JSON.stringify({ summary, events }, null, 2);
}
