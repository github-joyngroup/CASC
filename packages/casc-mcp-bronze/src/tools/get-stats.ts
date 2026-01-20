/**
 * Get Stats Tool
 *
 * MCP tool handler for retrieving Bronze layer statistics.
 */

import type { SqliteBronzeStore } from '../storage/sqlite-store.js';

export async function getStatsTool(store: SqliteBronzeStore): Promise<string> {
  const stats = store.getStats();

  const summary = {
    layer: 'bronze',
    status: 'healthy',
    counts: {
      logs: stats.logs,
      events: stats.events,
      errors: stats.errors,
      metrics: stats.metrics,
      total: stats.logs + stats.events + stats.errors + stats.metrics,
    },
    storage: {
      type: 'sqlite',
      mode: 'embedded',
    },
  };

  return JSON.stringify(summary, null, 2);
}
