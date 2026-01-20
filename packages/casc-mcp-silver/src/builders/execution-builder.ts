/**
 * Execution Builder
 *
 * Builds ExecutionArtifact objects from Bronze layer data.
 * Aggregates logs and events into a coherent execution representation.
 */

import type {
  ExecutionArtifact,
  ExecutionError,
  LogEntry,
  AuditEvent,
} from '@casc/core';

/**
 * Options for building an execution artifact.
 */
interface ExecutionBuilderOptions {
  executionId: string;
  logs: LogEntry[];
  events?: AuditEvent[];
  parentId?: string;
}

/**
 * Generate unique execution ID.
 */
export function generateExecutionId(): string {
  return `exec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Build an ExecutionArtifact from Bronze layer data.
 */
export function buildExecution(options: ExecutionBuilderOptions): ExecutionArtifact {
  const { executionId, logs, events = [], parentId } = options;

  // Calculate summary stats
  const errorLogs = logs.filter((l) => l.level === 'error' || l.level === 'fatal');
  const warningLogs = logs.filter((l) => l.level === 'warn');

  // Determine time range
  const timestamps = logs.map((l) => new Date(l.timestamp).getTime());
  const startTime = timestamps.length > 0 ? Math.min(...timestamps) : Date.now();
  const endTime = timestamps.length > 0 ? Math.max(...timestamps) : Date.now();
  const durationMs = endTime - startTime;

  // Determine status from logs
  const hasFatalError = logs.some((l) => l.level === 'fatal');
  const hasError = errorLogs.length > 0;
  const hasCompletedMessage = logs.some(
    (l) => l.message.toLowerCase().includes('completed') || l.message.toLowerCase().includes('finished')
  );
  const hasStartedMessage = logs.some(
    (l) => l.message.toLowerCase().includes('started') || l.message.toLowerCase().includes('beginning')
  );

  let status: ExecutionArtifact['status'] = 'pending';
  if (hasFatalError) {
    status = 'failed';
  } else if (hasCompletedMessage) {
    status = hasError ? 'completed' : 'completed';
  } else if (hasStartedMessage) {
    status = 'running';
  }

  // Extract errors with more detail
  const errors: ExecutionError[] = errorLogs.map((log) => ({
    timestamp: log.timestamp,
    code: (log.context?.errorCode as string) || 'UNKNOWN',
    message: log.message,
    severity: log.level === 'fatal' ? 'critical' : 'error',
    target: (log.context?.entity as string) || (log.context?.target as string),
    resolved: false,
  }));

  // Extract current phase from most recent log context
  const recentLog = logs[logs.length - 1];
  const currentPhase = recentLog?.context?.phase
    ? {
        name: String(recentLog.context.phase),
        progress: calculateProgress(logs),
        description: recentLog.message,
      }
    : undefined;

  // Count unique entities processed (if available in context)
  const processedEntities = new Set<string>();
  for (const log of logs) {
    if (log.context?.entity) {
      processedEntities.add(String(log.context.entity));
    }
  }

  const now = new Date().toISOString();

  return {
    id: executionId,
    type: 'execution',
    createdAt: now,
    updatedAt: now,
    version: 1,
    status,
    startedAt: new Date(startTime).toISOString(),
    completedAt: status === 'completed' || status === 'failed' ? new Date(endTime).toISOString() : undefined,
    summary: {
      totalItems: processedEntities.size || logs.length,
      processedItems: processedEntities.size,
      successCount: logs.filter((l) => l.level === 'info').length,
      errorCount: errorLogs.length,
      warningCount: warningLogs.length,
      durationMs,
      throughputPerSecond: durationMs > 0 ? (processedEntities.size / (durationMs / 1000)) : 0,
    },
    errors,
    currentPhase,
    parentId,
  };
}

/**
 * Calculate progress from logs (0-100).
 */
function calculateProgress(logs: LogEntry[]): number {
  // Try to find progress indicators in context
  for (let i = logs.length - 1; i >= 0; i--) {
    const log = logs[i];
    if (log.context?.progress !== undefined) {
      return Number(log.context.progress);
    }
    if (log.context?.processedCount !== undefined && log.context?.entityCount !== undefined) {
      const processed = Number(log.context.processedCount);
      const total = Number(log.context.entityCount);
      if (total > 0) {
        return Math.round((processed / total) * 100);
      }
    }
  }

  // If completed message found, assume 100%
  const lastLog = logs[logs.length - 1];
  if (lastLog?.message.toLowerCase().includes('completed')) {
    return 100;
  }

  // Otherwise estimate based on log count (crude approximation)
  return Math.min(95, logs.length); // Cap at 95% until explicitly completed
}

/**
 * Update an existing ExecutionArtifact with new logs.
 */
export function updateExecution(
  existing: ExecutionArtifact,
  newLogs: LogEntry[]
): ExecutionArtifact {
  // Merge with existing data
  const allLogs = [...newLogs]; // New logs represent the complete picture
  const updated = buildExecution({
    executionId: existing.id,
    logs: allLogs,
    parentId: existing.parentId,
  });

  // Preserve creation time but update version
  return {
    ...updated,
    createdAt: existing.createdAt,
    version: existing.version + 1,
  };
}

/**
 * Create a minimal execution for tracking.
 */
export function createExecution(
  executionId?: string,
  parentId?: string
): ExecutionArtifact {
  const now = new Date().toISOString();

  return {
    id: executionId || generateExecutionId(),
    type: 'execution',
    createdAt: now,
    updatedAt: now,
    version: 1,
    status: 'pending',
    summary: {
      totalItems: 0,
      processedItems: 0,
      successCount: 0,
      errorCount: 0,
      warningCount: 0,
    },
    errors: [],
    parentId,
  };
}
