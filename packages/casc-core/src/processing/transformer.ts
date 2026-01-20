/**
 * Base Transformer
 *
 * Abstract base class for data transformers.
 * Subclass this for product-specific log/event parsers.
 */

import type { LogEntry, AuditEvent, ErrorTrace, Metric } from '../types/common.js';

/**
 * Result of a transformation attempt.
 */
export interface TransformResult<T> {
  success: boolean;
  data?: T;
  error?: string;
  raw?: string;
}

/**
 * Base transformer interface.
 */
export interface Transformer<TInput, TOutput> {
  /**
   * Transform input to output.
   */
  transform(input: TInput): TransformResult<TOutput>;

  /**
   * Check if this transformer can handle the input.
   */
  canHandle?(input: TInput): boolean;
}

/**
 * Base class for log transformers.
 */
export abstract class BaseLogTransformer implements Transformer<string, LogEntry> {
  protected readonly source: string;

  constructor(source: string) {
    this.source = source;
  }

  /**
   * Parse a raw log line into a structured LogEntry.
   */
  abstract transform(line: string): TransformResult<LogEntry>;

  /**
   * Check if this transformer can handle the log line.
   */
  canHandle(line: string): boolean {
    return line.length > 0;
  }

  /**
   * Generate a unique ID for a log entry.
   */
  protected generateId(): string {
    return `log_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Parse common timestamp formats.
   */
  protected parseTimestamp(timestamp: string): string | null {
    try {
      // Try ISO 8601 first
      const date = new Date(timestamp);
      if (!isNaN(date.getTime())) {
        return date.toISOString();
      }
    } catch {
      // Fall through to other formats
    }

    // Common formats
    const formats = [
      // 2024-01-20 15:30:45
      /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/,
      // 20/Jan/2024:15:30:45
      /^(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2})/,
      // Jan 20 15:30:45
      /^(\w{3})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})/,
    ];

    for (const format of formats) {
      const match = timestamp.match(format);
      if (match) {
        try {
          const date = new Date(timestamp);
          if (!isNaN(date.getTime())) {
            return date.toISOString();
          }
        } catch {
          continue;
        }
      }
    }

    return null;
  }

  /**
   * Parse log level from string.
   */
  protected parseLevel(level: string): LogEntry['level'] {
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
}

/**
 * Base class for event transformers.
 */
export abstract class BaseEventTransformer implements Transformer<unknown, AuditEvent> {
  /**
   * Transform raw event data into a structured AuditEvent.
   */
  abstract transform(data: unknown): TransformResult<AuditEvent>;

  /**
   * Generate a unique ID for an event.
   */
  protected generateId(): string {
    return `evt_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}

/**
 * Generic JSON log transformer.
 * Handles logs that are already in JSON format.
 */
export class JsonLogTransformer extends BaseLogTransformer {
  constructor(source: string = 'json') {
    super(source);
  }

  transform(line: string): TransformResult<LogEntry> {
    try {
      const parsed = JSON.parse(line);

      // Extract common fields
      const entry: LogEntry = {
        id: parsed.id || this.generateId(),
        timestamp: this.parseTimestamp(
          parsed.timestamp || parsed.time || parsed['@timestamp'] || new Date().toISOString()
        ) || new Date().toISOString(),
        level: this.parseLevel(parsed.level || parsed.severity || 'info'),
        source: parsed.source || parsed.logger || parsed.component || this.source,
        message: parsed.message || parsed.msg || JSON.stringify(parsed),
        context: this.extractContext(parsed),
        correlationId: parsed.correlationId || parsed.traceId || parsed.requestId,
        raw: line,
      };

      return { success: true, data: entry, raw: line };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Invalid JSON',
        raw: line,
      };
    }
  }

  canHandle(line: string): boolean {
    return line.trim().startsWith('{');
  }

  private extractContext(parsed: Record<string, unknown>): Record<string, unknown> {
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

    return Object.keys(context).length > 0 ? context : {};
  }
}

/**
 * Composite transformer that tries multiple transformers.
 */
export class CompositeLogTransformer extends BaseLogTransformer {
  private transformers: BaseLogTransformer[];

  constructor(transformers: BaseLogTransformer[]) {
    super('composite');
    this.transformers = transformers;
  }

  transform(line: string): TransformResult<LogEntry> {
    for (const transformer of this.transformers) {
      if (transformer.canHandle(line)) {
        const result = transformer.transform(line);
        if (result.success) {
          return result;
        }
      }
    }

    // Fallback: create a basic entry
    return {
      success: true,
      data: {
        id: this.generateId(),
        timestamp: new Date().toISOString(),
        level: 'info',
        source: 'unknown',
        message: line,
        raw: line,
      },
      raw: line,
    };
  }
}
