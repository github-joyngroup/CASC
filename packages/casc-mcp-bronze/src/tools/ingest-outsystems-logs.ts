/**
 * Ingest OutSystems Logs Tool
 *
 * MCP tool handler for ingesting OutSystems platform log files (Excel format).
 */

import * as fs from 'fs';
import type { SqliteBronzeStore } from '../storage/sqlite-store.js';
import type { LogEntry, ErrorTrace } from '@casc/core';
import {
  parseOutSystemsGeneralLog,
  parseOutSystemsErrorLog,
  detectOutSystemsLogType,
  type OutSystemsGeneralLog,
  type OutSystemsErrorLog,
} from '@casc/adapter-dmm';

interface IngestOutSystemsLogsArgs {
  filePath: string;
  logType?: 'general' | 'error' | 'auto';
}

export async function ingestOutSystemsLogsTool(
  store: SqliteBronzeStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as unknown as IngestOutSystemsLogsArgs;

  if (!params.filePath) {
    return JSON.stringify({ error: 'filePath is required' });
  }

  // Check file exists
  if (!fs.existsSync(params.filePath)) {
    return JSON.stringify({ error: `File not found: ${params.filePath}` });
  }

  // Detect log type from filename if not specified
  const filename = params.filePath.split(/[/\\]/).pop() || '';
  let logType = params.logType || 'auto';

  if (logType === 'auto') {
    const detected = detectOutSystemsLogType(filename);
    if (detected === 'unknown') {
      return JSON.stringify({
        error: 'Could not detect log type from filename. Please specify logType as "general" or "error".',
      });
    }
    logType = detected;
  }

  try {
    if (logType === 'general') {
      const parsed = parseOutSystemsGeneralLog(params.filePath);
      const generalEntries = parsed.entries as OutSystemsGeneralLog[];

      // Convert to LogEntry for storage
      const entries: LogEntry[] = generalEntries.map((entry) => ({
        id: entry.id,
        timestamp: entry.timestamp,
        level: entry.level,
        source: entry.source,
        message: entry.message,
        context: entry.context,
        correlationId: entry.correlationId,
      }));

      if (entries.length > 0) {
        await store.insertLogs(entries);
      }

      return JSON.stringify(
        {
          status: 'success',
          file: filename,
          type: 'general',
          stats: parsed.stats,
          parseErrors: parsed.errors.slice(0, 10),
        },
        null,
        2
      );
    } else {
      const parsed = parseOutSystemsErrorLog(params.filePath);
      const errorLogEntries = parsed.entries as OutSystemsErrorLog[];

      // Convert to ErrorTrace for storage
      const errorEntries: ErrorTrace[] = errorLogEntries.map((entry) => ({
        id: entry.id,
        timestamp: entry.timestamp,
        errorType: entry.errorType,
        message: entry.message,
        stack: entry.stack,
        correlationId: entry.correlationId,
        context: entry.context,
      }));

      for (const error of errorEntries) {
        await store.insertError(error);
      }

      return JSON.stringify(
        {
          status: 'success',
          file: filename,
          type: 'error',
          stats: parsed.stats,
          parseErrors: parsed.errors.slice(0, 10),
        },
        null,
        2
      );
    }
  } catch (error) {
    return JSON.stringify({
      error: error instanceof Error ? error.message : 'Unknown error parsing file',
    });
  }
}
