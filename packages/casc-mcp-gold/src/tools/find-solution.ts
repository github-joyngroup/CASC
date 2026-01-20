/**
 * Find Solution Tool
 *
 * MCP tool for finding solutions to errors from the error catalog.
 */

import type { SqliteGoldStore } from '../storage/sqlite-store.js';

interface FindSolutionArgs {
  errorMessage: string;
}

export async function findSolutionTool(
  store: SqliteGoldStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as unknown as FindSolutionArgs;

  if (!params.errorMessage) {
    return JSON.stringify({ error: 'errorMessage is required' });
  }

  const solution = await store.findErrorSolution(params.errorMessage);

  if (!solution) {
    return JSON.stringify({
      found: false,
      message: 'No matching solution found in the error catalog',
      suggestion: 'Try searching documentation with search_docs tool',
    });
  }

  return JSON.stringify(
    {
      found: true,
      errorCode: solution.errorCode,
      title: solution.title,
      description: solution.description,
      causes: solution.causes,
      solutions: solution.solutions.map((s) => ({
        id: s.id,
        description: s.description,
        steps: s.steps,
      })),
    },
    null,
    2
  );
}

interface ListErrorsArgs {
  limit?: number;
}

export async function listErrorCatalogTool(
  store: SqliteGoldStore,
  args: Record<string, unknown>
): Promise<string> {
  const catalog = await store.listErrorCatalog();

  return JSON.stringify(
    {
      errors: catalog,
      total: catalog.length,
    },
    null,
    2
  );
}

interface AddErrorEntryArgs {
  id: string;
  errorCode: string;
  errorPattern: string;
  title: string;
  description: string;
  causes: string[];
  solutions: Array<{
    id: string;
    description: string;
    steps: string[];
    automated?: boolean;
    successRate?: number;
  }>;
  relatedErrors?: string[];
}

export async function addErrorEntryTool(
  store: SqliteGoldStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as unknown as AddErrorEntryArgs;

  if (!params.id || !params.errorCode || !params.title) {
    return JSON.stringify({
      error: 'id, errorCode, and title are required',
    });
  }

  await store.addErrorCatalogEntry({
    id: params.id,
    errorCode: params.errorCode,
    errorPattern: params.errorPattern || params.errorCode,
    title: params.title,
    description: params.description || '',
    causes: params.causes || [],
    solutions: params.solutions || [],
    relatedErrors: params.relatedErrors,
  });

  return JSON.stringify({ status: 'success', id: params.id });
}
