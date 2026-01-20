/**
 * Common Types
 *
 * Shared type definitions used across all CASC layers.
 */

/**
 * Layer types in the CASC architecture.
 */
export type LayerType = 'bronze' | 'silver' | 'gold';

// ============================================
// BRONZE LAYER - Structured Raw Data
// ============================================

/**
 * Structured log entry from raw application logs.
 */
export interface LogEntry {
  id: string;
  timestamp: string; // ISO 8601
  level: 'debug' | 'info' | 'warn' | 'error' | 'fatal';
  source: string; // Component/module that generated the log
  message: string;
  context?: Record<string, unknown>; // Extracted structured data
  correlationId?: string; // For tracing across services
  raw?: string; // Original raw log line
}

/**
 * Structured audit event from event streams.
 */
export interface AuditEvent {
  id: string;
  timestamp: string;
  action: string; // e.g., "migration.started", "entity.mapped"
  actor: {
    id: string;
    type: 'user' | 'system' | 'api';
    name?: string;
  };
  target: {
    type: string; // e.g., "migration", "entity", "mapping"
    id: string;
    name?: string;
  };
  metadata?: Record<string, unknown>;
  result?: 'success' | 'failure';
  correlationId?: string;
}

/**
 * Structured error trace from stack traces.
 */
export interface ErrorTrace {
  id: string;
  timestamp: string;
  errorType: string; // Exception class/type
  message: string;
  stack: StackFrame[];
  correlationId?: string;
  context?: Record<string, unknown>;
  causedBy?: ErrorTrace; // Chained exceptions
}

export interface StackFrame {
  file: string;
  line: number;
  column?: number;
  function?: string;
  module?: string;
}

/**
 * Structured metric from performance data.
 */
export interface Metric {
  id: string;
  timestamp: string;
  name: string; // e.g., "migration.throughput", "api.latency"
  value: number;
  unit: string; // e.g., "ms", "count", "bytes"
  dimensions?: Record<string, string>; // e.g., { environment: "prod" }
}

// ============================================
// SILVER LAYER - Business Artifacts
// ============================================

/**
 * Base interface for all Silver layer artifacts.
 */
export interface Artifact {
  id: string;
  type: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

/**
 * Execution artifact - represents a single job/task execution.
 * For DMM: A migration execution.
 */
export interface ExecutionArtifact extends Artifact {
  type: 'execution';
  status: 'pending' | 'running' | 'completed' | 'failed' | 'paused' | 'cancelled';
  startedAt?: string;
  completedAt?: string;

  // Pre-computed summary for token efficiency
  summary: {
    totalItems: number;
    processedItems: number;
    successCount: number;
    errorCount: number;
    warningCount: number;
    durationMs?: number;
    throughputPerSecond?: number;
  };

  // Structured errors (not raw logs)
  errors: ExecutionError[];

  // Current phase/step
  currentPhase?: {
    name: string;
    progress: number; // 0-100
    description?: string;
  };

  // References to related artifacts
  parentId?: string; // Parent execution if nested
  relatedIds?: string[]; // Related executions
}

export interface ExecutionError {
  timestamp: string;
  code: string;
  message: string;
  severity: 'warning' | 'error' | 'critical';
  target?: string; // What entity/item failed
  suggestedAction?: string; // From Gold layer
  resolved?: boolean;
}

/**
 * Session artifact - represents a user's work session.
 */
export interface SessionArtifact extends Artifact {
  type: 'session';
  userId: string;
  startedAt: string;
  lastActivityAt: string;
  status: 'active' | 'idle' | 'ended';

  // Current context - what user is doing now
  currentContext: {
    screen: string;
    action?: string;
    selectedItems?: string[];
    activeExecutionId?: string;
  };

  // Recent activity for context
  recentActivity: SessionActivity[];
}

export interface SessionActivity {
  timestamp: string;
  action: string;
  target?: string;
  result: 'success' | 'failure' | 'pending';
  details?: Record<string, unknown>;
}

// ============================================
// GOLD LAYER - Knowledge Base
// ============================================

/**
 * Documentation entry in the knowledge base.
 */
export interface DocumentEntry {
  id: string;
  title: string;
  content: string;
  contentType: 'markdown' | 'html' | 'text';
  category: string;
  tags: string[];
  embedding?: number[]; // Vector embedding for semantic search
  lastUpdated: string;
}

/**
 * Error catalog entry with known solutions.
 */
export interface ErrorCatalogEntry {
  id: string;
  errorCode: string;
  errorPattern: string; // Regex or exact match
  title: string;
  description: string;
  causes: string[];
  solutions: ErrorSolution[];
  relatedErrors?: string[];
  embedding?: number[];
}

export interface ErrorSolution {
  id: string;
  description: string;
  steps: string[];
  automated?: boolean; // Can be auto-applied
  successRate?: number; // Historical success rate
}
