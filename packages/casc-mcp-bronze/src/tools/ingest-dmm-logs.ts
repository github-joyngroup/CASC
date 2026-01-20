/**
 * Ingest DMM Logs Tool
 *
 * MCP tool handler for ingesting DMM application log files.
 */

import * as fs from 'fs';
import type { SqliteBronzeStore } from '../storage/sqlite-store.js';
import type { LogEntry } from '@casc/core';
import {
  parseDMMLog,
  extractDateFromFilename,
} from '@casc/adapter-dmm';

interface IngestDMMLogsArgs {
  filePath: string;
  logDate?: string;
}

export async function ingestDMMLogsTool(
  store: SqliteBronzeStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as unknown as IngestDMMLogsArgs;

  if (!params.filePath) {
    return JSON.stringify({ error: 'filePath is required' });
  }

  // Check file exists
  if (!fs.existsSync(params.filePath)) {
    return JSON.stringify({ error: `File not found: ${params.filePath}` });
  }

  // Extract date from filename if not provided
  const filename = params.filePath.split(/[/\\]/).pop() || '';
  const logDate = params.logDate || extractDateFromFilename(filename) || undefined;

  // Read and parse the file
  const content = fs.readFileSync(params.filePath, 'utf-8');
  const parsed = parseDMMLog(content, logDate);

  // Convert DMMLogEntry to LogEntry for storage
  const entries: LogEntry[] = parsed.entries.map((entry) => ({
    id: entry.id,
    timestamp: entry.timestamp,
    level: entry.level,
    source: entry.source,
    message: entry.message,
    context: entry.context,
    correlationId: entry.correlationId,
    raw: entry.raw,
  }));

  // Batch insert
  if (entries.length > 0) {
    await store.insertLogs(entries);
  }

  return JSON.stringify(
    {
      status: 'success',
      file: filename,
      stats: parsed.stats,
      executions: parsed.executions.length,
      errors: parsed.errors.slice(0, 10), // Only first 10 parse errors
    },
    null,
    2
  );
}
