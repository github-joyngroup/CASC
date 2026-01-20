/**
 * OutSystems Log Parser
 *
 * Parses OutSystems platform logs from Excel files (.xlsx).
 * Handles both GeneralLog and ErrorLog formats.
 */

import * as XLSX from 'xlsx';
import type { LogEntry, ErrorTrace, StackFrame } from '@casc/core';
import type {
  OutSystemsGeneralLog,
  OutSystemsGeneralContext,
  OutSystemsErrorLog,
  OutSystemsErrorContext,
  OutSystemsMessageType,
  ParsedOutSystemsLog,
} from '../types.js';

// Column mappings for OutSystems logs
const GENERAL_LOG_COLUMNS = {
  tenantId: 'Tenant_Id',
  instant: 'INSTANT',
  sessionId: 'Session_Id',
  userId: 'User_Id',
  espaceId: 'Espace_Id',
  errorId: 'Error_Id',
  message: 'MESSAGE',
  messageType: 'Message_Type',
  moduleName: 'Module_Name',
  requestKey: 'Request_Key',
  entrypointName: 'Entrypoint_Name',
  actionName: 'Action_Name',
  clientIp: 'Client_IP',
  espaceName: 'Espace_Name',
  applicationName: 'Application_Name',
  applicationKey: 'Application_Key',
  username: 'USERNAME',
};

const ERROR_LOG_COLUMNS = {
  tenantId: 'Tenant_Id',
  id: 'ID',
  instant: 'INSTANT',
  sessionId: 'Session_Id',
  userId: 'User_Id',
  espaceId: 'Espace_Id',
  message: 'MESSAGE',
  stack: 'STACK',
  moduleName: 'Module_Name',
  server: 'SERVER',
  environmentInfo: 'EnvironmentInformation',
  entrypointName: 'Entrypoint_Name',
  actionName: 'Action_Name',
  requestKey: 'Request_Key',
  espaceName: 'Espace_Name',
  applicationName: 'Application_Name',
  applicationKey: 'Application_Key',
};

export class OutSystemsLogParser {
  private idCounter = 0;

  /**
   * Parse an OutSystems General Log Excel file.
   */
  parseGeneralLog(filePath: string): ParsedOutSystemsLog {
    const workbook = XLSX.readFile(filePath);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

    const entries: OutSystemsGeneralLog[] = [];
    const errors: Array<{ row: number; message: string }> = [];
    let errorEntries = 0;

    for (let i = 0; i < data.length; i++) {
      try {
        const row = data[i];
        const entry = this.parseGeneralLogRow(row, i + 2); // +2 for 1-indexed + header
        entries.push(entry);

        if (entry.level === 'error' || entry.level === 'warn') {
          errorEntries++;
        }
      } catch (error) {
        errors.push({
          row: i + 2,
          message: error instanceof Error ? error.message : 'Parse error',
        });
      }
    }

    return {
      entries,
      errors,
      stats: {
        totalRows: data.length,
        parsedEntries: entries.length,
        errorEntries,
      },
    };
  }

  /**
   * Parse an OutSystems Error Log Excel file.
   */
  parseErrorLog(filePath: string): ParsedOutSystemsLog {
    const workbook = XLSX.readFile(filePath);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

    const entries: OutSystemsErrorLog[] = [];
    const errors: Array<{ row: number; message: string }> = [];

    for (let i = 0; i < data.length; i++) {
      try {
        const row = data[i];
        const entry = this.parseErrorLogRow(row, i + 2);
        entries.push(entry);
      } catch (error) {
        errors.push({
          row: i + 2,
          message: error instanceof Error ? error.message : 'Parse error',
        });
      }
    }

    return {
      entries,
      errors,
      stats: {
        totalRows: data.length,
        parsedEntries: entries.length,
        errorEntries: entries.length, // All entries in ErrorLog are errors
      },
    };
  }

  /**
   * Parse General Log from buffer (for streaming).
   */
  parseGeneralLogFromBuffer(buffer: Buffer): ParsedOutSystemsLog {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

    const entries: OutSystemsGeneralLog[] = [];
    const errors: Array<{ row: number; message: string }> = [];
    let errorEntries = 0;

    for (let i = 0; i < data.length; i++) {
      try {
        const entry = this.parseGeneralLogRow(data[i], i + 2);
        entries.push(entry);
        if (entry.level === 'error' || entry.level === 'warn') {
          errorEntries++;
        }
      } catch (error) {
        errors.push({
          row: i + 2,
          message: error instanceof Error ? error.message : 'Parse error',
        });
      }
    }

    return { entries, errors, stats: { totalRows: data.length, parsedEntries: entries.length, errorEntries } };
  }

  /**
   * Parse Error Log from buffer.
   */
  parseErrorLogFromBuffer(buffer: Buffer): ParsedOutSystemsLog {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

    const entries: OutSystemsErrorLog[] = [];
    const errors: Array<{ row: number; message: string }> = [];

    for (let i = 0; i < data.length; i++) {
      try {
        entries.push(this.parseErrorLogRow(data[i], i + 2));
      } catch (error) {
        errors.push({
          row: i + 2,
          message: error instanceof Error ? error.message : 'Parse error',
        });
      }
    }

    return { entries, errors, stats: { totalRows: data.length, parsedEntries: entries.length, errorEntries: entries.length } };
  }

  /**
   * Parse a single General Log row.
   */
  private parseGeneralLogRow(row: Record<string, unknown>, rowNum: number): OutSystemsGeneralLog {
    const timestamp = this.parseTimestamp(row[GENERAL_LOG_COLUMNS.instant]);
    const messageType = this.parseMessageType(row[GENERAL_LOG_COLUMNS.messageType] as string);
    const level = this.messageTypeToLevel(messageType);

    const context: OutSystemsGeneralContext = {
      tenantId: this.toNumber(row[GENERAL_LOG_COLUMNS.tenantId]),
      sessionId: String(row[GENERAL_LOG_COLUMNS.sessionId] || ''),
      userId: this.toNumber(row[GENERAL_LOG_COLUMNS.userId]),
      espaceId: this.toNumber(row[GENERAL_LOG_COLUMNS.espaceId]),
      errorId: row[GENERAL_LOG_COLUMNS.errorId] ? String(row[GENERAL_LOG_COLUMNS.errorId]) : undefined,
      messageType,
      moduleName: String(row[GENERAL_LOG_COLUMNS.moduleName] || ''),
      requestKey: String(row[GENERAL_LOG_COLUMNS.requestKey] || ''),
      entrypointName: String(row[GENERAL_LOG_COLUMNS.entrypointName] || ''),
      actionName: String(row[GENERAL_LOG_COLUMNS.actionName] || ''),
      clientIp: String(row[GENERAL_LOG_COLUMNS.clientIp] || ''),
      espaceName: String(row[GENERAL_LOG_COLUMNS.espaceName] || ''),
      applicationName: String(row[GENERAL_LOG_COLUMNS.applicationName] || ''),
      applicationKey: String(row[GENERAL_LOG_COLUMNS.applicationKey] || ''),
      username: row[GENERAL_LOG_COLUMNS.username] ? String(row[GENERAL_LOG_COLUMNS.username]) : undefined,
    };

    return {
      id: this.generateId(),
      timestamp,
      level,
      source: 'outsystems-general',
      message: String(row[GENERAL_LOG_COLUMNS.message] || ''),
      context,
      correlationId: context.requestKey,
    };
  }

  /**
   * Parse a single Error Log row.
   */
  private parseErrorLogRow(row: Record<string, unknown>, rowNum: number): OutSystemsErrorLog {
    const timestamp = this.parseTimestamp(row[ERROR_LOG_COLUMNS.instant]);
    const stack = this.parseStackTrace(String(row[ERROR_LOG_COLUMNS.stack] || ''));

    const context: OutSystemsErrorContext = {
      tenantId: this.toNumber(row[ERROR_LOG_COLUMNS.tenantId]),
      errorId: String(row[ERROR_LOG_COLUMNS.id] || ''),
      sessionId: String(row[ERROR_LOG_COLUMNS.sessionId] || ''),
      userId: this.toNumber(row[ERROR_LOG_COLUMNS.userId]),
      espaceId: this.toNumber(row[ERROR_LOG_COLUMNS.espaceId]),
      moduleName: String(row[ERROR_LOG_COLUMNS.moduleName] || ''),
      server: String(row[ERROR_LOG_COLUMNS.server] || ''),
      environmentInfo: String(row[ERROR_LOG_COLUMNS.environmentInfo] || ''),
      entrypointName: String(row[ERROR_LOG_COLUMNS.entrypointName] || ''),
      actionName: String(row[ERROR_LOG_COLUMNS.actionName] || ''),
      requestKey: String(row[ERROR_LOG_COLUMNS.requestKey] || ''),
      espaceName: String(row[ERROR_LOG_COLUMNS.espaceName] || ''),
      applicationName: String(row[ERROR_LOG_COLUMNS.applicationName] || ''),
      applicationKey: String(row[ERROR_LOG_COLUMNS.applicationKey] || ''),
    };

    return {
      id: String(row[ERROR_LOG_COLUMNS.id] || this.generateId()),
      timestamp,
      errorType: this.extractErrorType(String(row[ERROR_LOG_COLUMNS.message] || '')),
      message: String(row[ERROR_LOG_COLUMNS.message] || ''),
      stack,
      source: 'outsystems-error',
      context,
      correlationId: context.requestKey,
    };
  }

  /**
   * Parse timestamp from Excel date or string.
   */
  private parseTimestamp(value: unknown): string {
    if (!value) return new Date().toISOString();

    if (typeof value === 'number') {
      // Excel date serial number
      const date = XLSX.SSF.parse_date_code(value);
      return new Date(date.y, date.m - 1, date.d, date.H, date.M, date.S).toISOString();
    }

    if (typeof value === 'string') {
      // Try parsing as ISO or common format
      const date = new Date(value);
      if (!isNaN(date.getTime())) {
        return date.toISOString();
      }
    }

    return new Date().toISOString();
  }

  /**
   * Parse message type string.
   */
  private parseMessageType(type: string | undefined): OutSystemsMessageType {
    if (!type) return 'Info';
    const normalized = type.toUpperCase();
    if (normalized === 'USER') return 'USER';
    if (normalized === 'WARNING') return 'Warning';
    if (normalized === 'ERROR') return 'Error';
    if (normalized === 'DEBUG') return 'Debug';
    return 'Info';
  }

  /**
   * Convert OutSystems message type to log level.
   */
  private messageTypeToLevel(type: OutSystemsMessageType): LogEntry['level'] {
    switch (type) {
      case 'Error':
        return 'error';
      case 'Warning':
        return 'warn';
      case 'Debug':
        return 'debug';
      case 'USER':
      case 'Info':
      default:
        return 'info';
    }
  }

  /**
   * Parse stack trace string into structured frames.
   */
  private parseStackTrace(stack: string): StackFrame[] {
    if (!stack) return [];

    const frames: StackFrame[] = [];
    const lines = stack.split('\n');

    for (const line of lines) {
      // Pattern: at Namespace.Class.Method(params)
      const match = line.match(/^\s*at\s+(.+?)(?:\((.+)\))?$/);
      if (match) {
        const fullMethod = match[1];
        const parts = fullMethod.split('.');
        const functionName = parts.pop() || '';
        const module = parts.join('.');

        frames.push({
          file: module,
          line: 0, // OutSystems doesn't typically include line numbers
          function: functionName,
          module,
        });
      }
    }

    return frames;
  }

  /**
   * Extract error type from message.
   */
  private extractErrorType(message: string): string {
    // Common .NET exception patterns
    const patterns = [
      /^(\w+Exception):/,
      /^(System\.\w+Exception)/,
      /^(OutSystems\.\w+Exception)/,
      /^([\w.]+Exception)/,
    ];

    for (const pattern of patterns) {
      const match = message.match(pattern);
      if (match) return match[1];
    }

    // Try to extract from first sentence
    const firstPeriod = message.indexOf('.');
    if (firstPeriod > 0 && firstPeriod < 50) {
      return message.substring(0, firstPeriod);
    }

    return 'Unknown';
  }

  /**
   * Convert value to number.
   */
  private toNumber(value: unknown): number {
    if (typeof value === 'number') return value;
    if (typeof value === 'string') return parseInt(value, 10) || 0;
    return 0;
  }

  /**
   * Generate unique ID.
   */
  private generateId(): string {
    return `os_${Date.now()}_${++this.idCounter}`;
  }
}

/**
 * Parse OutSystems General Log file.
 */
export function parseOutSystemsGeneralLog(filePath: string): ParsedOutSystemsLog {
  const parser = new OutSystemsLogParser();
  return parser.parseGeneralLog(filePath);
}

/**
 * Parse OutSystems Error Log file.
 */
export function parseOutSystemsErrorLog(filePath: string): ParsedOutSystemsLog {
  const parser = new OutSystemsLogParser();
  return parser.parseErrorLog(filePath);
}

/**
 * Detect OutSystems log type from filename.
 */
export function detectOutSystemsLogType(filename: string): 'general' | 'error' | 'unknown' {
  const lower = filename.toLowerCase();
  if (lower.includes('generallog')) return 'general';
  if (lower.includes('errorlog')) return 'error';
  return 'unknown';
}
