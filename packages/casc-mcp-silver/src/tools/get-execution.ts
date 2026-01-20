/**
 * Get Execution Tool
 *
 * MCP tool to retrieve execution artifacts.
 */

import type { SqliteSilverStore } from '../storage/sqlite-store.js';
import type { ExecutionArtifact } from '@casc/core';

interface GetExecutionArgs {
  id: string;
  includeHistory?: boolean;
}

export async function getExecutionTool(
  store: SqliteSilverStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as unknown as GetExecutionArgs;

  if (!params.id) {
    return JSON.stringify({ error: 'id is required' });
  }

  const execution = await store.getExecution(params.id);

  if (!execution) {
    return JSON.stringify({ error: `Execution not found: ${params.id}` });
  }

  if (params.includeHistory) {
    const history = await store.getArtifactHistory<ExecutionArtifact>(params.id);
    return JSON.stringify(
      {
        current: execution,
        history: history.slice(1), // Exclude current from history
      },
      null,
      2
    );
  }

  return JSON.stringify(execution, null, 2);
}

interface ListExecutionsArgs {
  status?: string;
  startedAfter?: string;
  parentId?: string;
  limit?: number;
}

export async function listExecutionsTool(
  store: SqliteSilverStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as unknown as ListExecutionsArgs;

  const result = await store.queryArtifacts<ExecutionArtifact>(
    {
      type: 'execution',
      status: params.status,
      parentId: params.parentId,
      createdAfter: params.startedAfter,
    },
    { limit: params.limit || 50 }
  );

  return JSON.stringify(
    {
      executions: result.items,
      total: result.total,
      hasMore: result.hasMore,
    },
    null,
    2
  );
}
