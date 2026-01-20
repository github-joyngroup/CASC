/**
 * Search Docs Tool
 *
 * MCP tool for searching documentation in the Gold layer.
 */

import type { SqliteGoldStore } from '../storage/sqlite-store.js';

interface SearchDocsArgs {
  query: string;
  limit?: number;
}

export async function searchDocsTool(
  store: SqliteGoldStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as unknown as SearchDocsArgs;

  if (!params.query) {
    return JSON.stringify({ error: 'query is required' });
  }

  try {
    const results = await store.searchDocuments(params.query, {
      topK: params.limit || 10,
    });

    return JSON.stringify(
      {
        query: params.query,
        results: results.map((r) => ({
          id: r.item.id,
          content: r.item.content.substring(0, 500) + (r.item.content.length > 500 ? '...' : ''),
          score: r.score,
          metadata: r.item.metadata,
        })),
        total: results.length,
      },
      null,
      2
    );
  } catch (error) {
    return JSON.stringify({
      error: error instanceof Error ? error.message : 'Search failed',
    });
  }
}

interface GetDocArgs {
  id: string;
}

export async function getDocTool(
  store: SqliteGoldStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as unknown as GetDocArgs;

  if (!params.id) {
    return JSON.stringify({ error: 'id is required' });
  }

  const doc = await store.getDocument(params.id);

  if (!doc) {
    return JSON.stringify({ error: `Document not found: ${params.id}` });
  }

  return JSON.stringify(doc, null, 2);
}

interface IndexDocArgs {
  id: string;
  content: string;
  metadata?: Record<string, unknown>;
}

export async function indexDocTool(
  store: SqliteGoldStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as unknown as IndexDocArgs;

  if (!params.id || !params.content) {
    return JSON.stringify({ error: 'id and content are required' });
  }

  await store.indexDocument({
    id: params.id,
    content: params.content,
    metadata: params.metadata || {},
  });

  return JSON.stringify({ status: 'success', id: params.id });
}
