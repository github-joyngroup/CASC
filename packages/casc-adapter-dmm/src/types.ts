/**
 * DMM-Specific Types
 *
 * Type definitions for DMM logs and OutSystems platform logs.
 */

import type { LogEntry, AuditEvent, ErrorTrace } from '@casc/core';

// ============================================
// DMM LOG TYPES
// ============================================

/**
 * DMM instruction types.
 */
export type DMMInstructionType =
  | 'Export'
  | 'Import'
  | 'Migration'
  | 'Validation'
  | 'Preparation'
  | 'Reset'
  | 'Unknown';

/**
 * Extended log entry with DMM-specific fields.
 */
export interface DMMLogEntry extends Omit<LogEntry, 'context'> {
  source: 'dmm';
  context: DMMLogContext;
}

/**
 * DMM log context fields.
 */
export interface DMMLogContext {
  [key: string]: unknown; // Index signature for compatibility with Record<string, unknown>
  instructionId?: number;
  instructionType?: DMMInstructionType;
  configuration?: string;
  entity?: string;
  phase?: DMMPhase;
  sourceConnection?: string;
  destinationConnection?: string;
  entityCount?: number;
  processedCount?: number;
  errorCode?: string;
  durationSeconds?: number;
}

/**
 * DMM execution phases.
 */
export type DMMPhase =
  | 'pre-preparation'
  | 'preparation'
  | 'validation'
  | 'execution'
  | 'post-execution'
  | 'completion';

/**
 * DMM execution summary (extracted from log).
 */
export interface DMMExecutionSummary {
  instructionId: number;
  instructionType: DMMInstructionType;
  configuration: string;
  licence: string;
  licenceHolder: string;
  sourceConnection: {
    name: string;
    driver: string;
  };
  destinationConnection?: {
    name: string;
    driver: string;
  };
  options: Record<string, boolean | number | string>;
  startTime: string;
  endTime?: string;
  duration?: number;
  entitiesProcessed: number;
  errorsCount: number;
  warningsCount: number;
}

// ============================================
// OUTSYSTEMS LOG TYPES
// ============================================

/**
 * OutSystems General Log entry.
 */
export interface OutSystemsGeneralLog extends Omit<LogEntry, 'context'> {
  source: 'outsystems-general';
  context: OutSystemsGeneralContext;
}

export interface OutSystemsGeneralContext {
  [key: string]: unknown; // Index signature for compatibility with Record<string, unknown>
  tenantId: number;
  sessionId: string;
  userId: number;
  espaceId: number;
  errorId?: string;
  messageType: OutSystemsMessageType;
  moduleName: string;
  requestKey: string;
  entrypointName: string;
  actionName: string;
  clientIp: string;
  espaceName: string;
  applicationName: string;
  applicationKey: string;
  username?: string;
}

export type OutSystemsMessageType = 'USER' | 'Warning' | 'Error' | 'Info' | 'Debug';

/**
 * OutSystems Error Log entry.
 */
export interface OutSystemsErrorLog extends Omit<ErrorTrace, 'context'> {
  source: 'outsystems-error';
  context: OutSystemsErrorContext;
}

export interface OutSystemsErrorContext {
  [key: string]: unknown; // Index signature for compatibility with Record<string, unknown>
  tenantId: number;
  errorId: string;
  sessionId: string;
  userId: number;
  espaceId: number;
  moduleName: string;
  server: string;
  environmentInfo: string;
  entrypointName: string;
  actionName: string;
  requestKey: string;
  espaceName: string;
  applicationName: string;
  applicationKey: string;
}

// ============================================
// COMBINED TYPES FOR CORRELATION
// ============================================

/**
 * Correlated log set for a DMM execution.
 * Combines DMM logs with related OutSystems logs.
 */
export interface CorrelatedLogSet {
  executionId: string;
  timeRange: {
    start: string;
    end: string;
  };
  dmmLogs: DMMLogEntry[];
  outSystemsGeneralLogs: OutSystemsGeneralLog[];
  outSystemsErrorLogs: OutSystemsErrorLog[];
  summary: {
    totalLogs: number;
    errorCount: number;
    warningCount: number;
  };
}

// ============================================
// PARSER RESULT TYPES
// ============================================

export interface ParsedDMMLog {
  entries: DMMLogEntry[];
  executions: DMMExecutionSummary[];
  errors: Array<{
    line: number;
    message: string;
  }>;
  stats: {
    totalLines: number;
    parsedEntries: number;
    instructionBlocks: number;
    errorEntries: number;
  };
}

export interface ParsedOutSystemsLog {
  entries: Array<OutSystemsGeneralLog | OutSystemsErrorLog>;
  errors: Array<{
    row: number;
    message: string;
  }>;
  stats: {
    totalRows: number;
    parsedEntries: number;
    errorEntries: number;
  };
}
