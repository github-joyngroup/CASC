/**
 * Ingest Logs Tool
 *
 * MCP tool handler for ingesting raw logs into the Bronze layer.
 */

import type { SqliteBronzeStore } from '../storage/sqlite-store.js';
import type { LogEntry } from '@casc/core';

interface IngestLogsArgs {
  logs: string[];
  source?: string;
  format?: 'auto' | 'json' | 'common' | 'dmm';
}

// Simple ID generator
function generateId(): string {
  return `log_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// Parse timestamp from various formats
function parseTimestamp(timestamp: string): string {
  try {
    const date = new Date(timestamp);
    if (!isNaN(date.getTime())) {
      return date.toISOString();
    }
  } catch {
    // Fall through
  }
  return new Date().toISOString();
}

// Parse log level
function parseLevel(level: string): LogEntry['level'] {
  const normalized = level.toLowerCase().trim();
  switch (normalized) {
    case 'debug':
    case 'trace':
    case 'verbose':
      return 'debug';
    case 'info':
    case 'information':
      return 'info';
    case 'warn':
    case 'warning':
      return 'warn';
    case 'error':
    case 'err':
      return 'error';
    case 'fatal':
    case 'critical':
    case 'emergency':
      return 'fatal';
    default:
      return 'info';
  }
}

interface TransformResult {
  success: boolean;
  data?: LogEntry;
  error?: string;
}

// JSON log transformer
function transformJsonLog(line: string, source: string): TransformResult {
  try {
    const parsed = JSON.parse(line);

    const entry: LogEntry = {
      id: parsed.id || generateId(),
      timestamp: parseTimestamp(
        parsed.timestamp || parsed.time || parsed['@timestamp'] || new Date().toISOString()
      ),
      level: parseLevel(parsed.level || parsed.severity || 'info'),
      source: parsed.source || parsed.logger || parsed.component || source,
      message: parsed.message || parsed.msg || JSON.stringify(parsed),
      context: extractContext(parsed),
      correlationId: parsed.correlationId || parsed.traceId || parsed.requestId,
      raw: line,
    };

    return { success: true, data: entry };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Invalid JSON',
    };
  }
}

function extractContext(parsed: Record<string, unknown>): Record<string, unknown> | undefined {
  const reserved = [
    'id', 'timestamp', 'time', '@timestamp', 'level', 'severity',
    'source', 'logger', 'component', 'message', 'msg',
    'correlationId', 'traceId', 'requestId',
  ];

  const context: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!reserved.includes(key)) {
      context[key] = value;
    }
  }

  return Object.keys(context).length > 0 ? context : undefined;
}

// Common Log Format transformer (Apache/Nginx style)
const COMMON_LOG_PATTERN = /^(\S+)\s+(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+"([^"]+)"\s+(\d+)\s+(\d+)/;

function transformCommonLog(line: string): TransformResult {
  const match = line.match(COMMON_LOG_PATTERN);
  if (!match) {
    return { success: false, error: 'Does not match common log format' };
  }

  const [, ip, , user, timestamp, request, status, size] = match;
  const statusCode = parseInt(status, 10);

  return {
    success: true,
    data: {
      id: generateId(),
      timestamp: parseTimestamp(timestamp),
      level: statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info',
      source: 'http',
      message: `${request} - ${status}`,
      context: {
        ip,
        user: user !== '-' ? user : undefined,
        request,
        statusCode,
        responseSize: parseInt(size, 10),
      },
      raw: line,
    },
  };
}

// Simple text log transformer
// Pattern: 2024-01-20 15:30:45 [INFO] [component] Message
const SIMPLE_LOG_PATTERN = /^(\d{4}-\d{2}-\d{2}[\sT]\d{2}:\d{2}:\d{2}[^\s]*)\s*\[?(\w+)\]?\s*\[?([^\]]*)\]?\s*(.*)$/;

function transformSimpleLog(line: string, source: string): TransformResult {
  const match = line.match(SIMPLE_LOG_PATTERN);
  if (!match) {
    // Fallback: treat as info message
    return {
      success: true,
      data: {
        id: generateId(),
        timestamp: new Date().toISOString(),
        level: 'info',
        source: source,
        message: line,
        raw: line,
      },
    };
  }

  const [, timestamp, level, component, message] = match;

  return {
    success: true,
    data: {
      id: generateId(),
      timestamp: parseTimestamp(timestamp),
      level: parseLevel(level),
      source: component || source,
      message: message.trim(),
      raw: line,
    },
  };
}

// DMM log transformer
// Pattern: HH:MM:SS.mmm : Message
const DMM_LOG_PATTERN = /^(\d{2}:\d{2}:\d{2}\.\d{3})\s*:\s*(.*)$/;

function transformDMMLog(line: string, date: string): TransformResult {
  const match = line.match(DMM_LOG_PATTERN);
  if (!match) {
    return { success: false, error: 'Does not match DMM log format' };
  }

  const [, timeStr, message] = match;
  const timestamp = `${date}T${timeStr}`;

  // Determine level from message content
  let level: LogEntry['level'] = 'info';
  const lowerMsg = message.toLowerCase();
  if (lowerMsg.includes('error') || lowerMsg.includes('exception') || lowerMsg.includes('failed')) {
    level = 'error';
  } else if (lowerMsg.includes('warning') || lowerMsg.includes('not found')) {
    level = 'warn';
  } else if (lowerMsg.includes('started') || lowerMsg.includes('completed')) {
    level = 'info';
  } else {
    level = 'debug';
  }

  return {
    success: true,
    data: {
      id: generateId(),
      timestamp,
      level,
      source: 'dmm',
      message,
      raw: line,
    },
  };
}

// Auto-detect and transform
function autoTransform(line: string, source: string): TransformResult {
  // Try JSON first
  if (line.trim().startsWith('{')) {
    const result = transformJsonLog(line, source);
    if (result.success) return result;
  }

  // Try DMM format
  if (DMM_LOG_PATTERN.test(line)) {
    const result = transformDMMLog(line, new Date().toISOString().split('T')[0]);
    if (result.success) return result;
  }

  // Try common log format
  if (COMMON_LOG_PATTERN.test(line)) {
    const result = transformCommonLog(line);
    if (result.success) return result;
  }

  // Fallback to simple transform
  return transformSimpleLog(line, source);
}

export async function ingestLogsTool(
  store: SqliteBronzeStore,
  args: Record<string, unknown>
): Promise<string> {
  const params = args as unknown as IngestLogsArgs;

  if (!params.logs || !Array.isArray(params.logs)) {
    return JSON.stringify({ error: 'logs array is required' });
  }

  const source = params.source || 'ingested';
  const format = params.format || 'auto';

  const results = {
    total: params.logs.length,
    success: 0,
    failed: 0,
    errors: [] as Array<{ line: number; error: string }>,
  };

  const entries: LogEntry[] = [];

  for (let i = 0; i < params.logs.length; i++) {
    const line = params.logs[i];
    if (!line || line.trim() === '') continue;

    let result: TransformResult;

    switch (format) {
      case 'json':
        result = transformJsonLog(line, source);
        break;
      case 'common':
        result = transformCommonLog(line);
        break;
      case 'dmm':
        result = transformDMMLog(line, new Date().toISOString().split('T')[0]);
        break;
      case 'auto':
      default:
        result = autoTransform(line, source);
    }

    if (result.success && result.data) {
      entries.push(result.data);
      results.success++;
    } else {
      results.failed++;
      if (results.errors.length < 10) {
        results.errors.push({ line: i + 1, error: result.error || 'Unknown error' });
      }
    }
  }

  // Batch insert
  if (entries.length > 0) {
    await store.insertLogs(entries);
  }

  return JSON.stringify({
    status: results.failed === 0 ? 'success' : 'partial',
    ...results,
  }, null, 2);
}
