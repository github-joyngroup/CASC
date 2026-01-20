/**
 * Get Session Tool
 *
 * MCP tool to retrieve session artifacts.
 */

import type { SqliteSilverStore } from '../storage/sqlite-store.js';
import type { SessionArtifact } from '@casc/core';

interface GetSessionArgs {
  id?: string;
  userId?: string;
}

export async function getSessionTool(
  store: SqliteSilverStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as unknown as GetSessionArgs;

  if (!params.id && !params.userId) {
    return JSON.stringify({ error: 'Either id or userId is required' });
  }

  let session: SessionArtifact | null = null;

  if (params.id) {
    session = await store.getSession(params.id);
  } else if (params.userId) {
    session = await store.getActiveSession(params.userId);
  }

  if (!session) {
    return JSON.stringify({
      error: params.id
        ? `Session not found: ${params.id}`
        : `No active session for user: ${params.userId}`,
    });
  }

  return JSON.stringify(session, null, 2);
}

interface ListSessionsArgs {
  userId?: string;
  status?: string;
  activeAfter?: string;
  limit?: number;
}

export async function listSessionsTool(
  store: SqliteSilverStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as unknown as ListSessionsArgs;

  const result = await store.queryArtifacts<SessionArtifact>(
    {
      type: 'session',
      status: params.status,
      updatedAfter: params.activeAfter,
    },
    { limit: params.limit || 50 }
  );

  // Additional filtering for userId if provided
  let sessions = result.items;
  if (params.userId) {
    sessions = sessions.filter((s) => s.userId === params.userId);
  }

  return JSON.stringify(
    {
      sessions,
      total: sessions.length,
      hasMore: result.hasMore,
    },
    null,
    2
  );
}
