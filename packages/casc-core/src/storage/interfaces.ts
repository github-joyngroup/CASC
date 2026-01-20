/**
 * Storage Interfaces
 *
 * Abstract interfaces for storage adapters across all layers.
 * Allows swapping between SQLite (embedded) and PostgreSQL (API mode).
 */

import type { LogEntry, AuditEvent, ErrorTrace, Metric, Artifact } from '../types/common.js';

/**
 * Common query options for all stores.
 */
export interface QueryOptions {
  limit?: number;
  offset?: number;
  orderBy?: string;
  orderDirection?: 'asc' | 'desc';
}

/**
 * Query result with pagination info.
 */
export interface QueryResult<T> {
  items: T[];
  total: number;
  hasMore: boolean;
}

/**
 * Time range filter.
 */
export interface TimeRange {
  from?: string; // ISO 8601
  to?: string; // ISO 8601
}

/**
 * Base storage adapter interface.
 */
export interface StorageAdapter {
  /**
   * Initialize the storage (create tables, indexes, etc).
   */
  initialize(): Promise<void>;

  /**
   * Close connections and cleanup.
   */
  close(): Promise<void>;

  /**
   * Health check.
   */
  isHealthy(): Promise<boolean>;
}

// ============================================
// BRONZE LAYER STORAGE
// ============================================

export interface LogQueryFilter {
  level?: LogEntry['level'] | LogEntry['level'][];
  source?: string | string[];
  correlationId?: string;
  messageContains?: string;
  timeRange?: TimeRange;
}

export interface EventQueryFilter {
  action?: string | string[];
  actorId?: string;
  actorType?: AuditEvent['actor']['type'];
  targetType?: string;
  targetId?: string;
  correlationId?: string;
  result?: AuditEvent['result'];
  timeRange?: TimeRange;
}

export interface BronzeStore extends StorageAdapter {
  // Log entries
  insertLog(entry: LogEntry): Promise<void>;
  insertLogs(entries: LogEntry[]): Promise<void>;
  queryLogs(filter: LogQueryFilter, options?: QueryOptions): Promise<QueryResult<LogEntry>>;
  getLog(id: string): Promise<LogEntry | null>;

  // Audit events
  insertEvent(event: AuditEvent): Promise<void>;
  insertEvents(events: AuditEvent[]): Promise<void>;
  queryEvents(filter: EventQueryFilter, options?: QueryOptions): Promise<QueryResult<AuditEvent>>;
  getEvent(id: string): Promise<AuditEvent | null>;

  // Error traces
  insertError(error: ErrorTrace): Promise<void>;
  queryErrors(
    filter: { correlationId?: string; errorType?: string; timeRange?: TimeRange },
    options?: QueryOptions
  ): Promise<QueryResult<ErrorTrace>>;

  // Metrics
  insertMetric(metric: Metric): Promise<void>;
  insertMetrics(metrics: Metric[]): Promise<void>;
  queryMetrics(
    filter: { name?: string; dimensions?: Record<string, string>; timeRange?: TimeRange },
    options?: QueryOptions
  ): Promise<QueryResult<Metric>>;

  // Aggregations
  countLogs(filter: LogQueryFilter): Promise<number>;
  countEvents(filter: EventQueryFilter): Promise<number>;

  // Maintenance
  pruneOldData(olderThan: string): Promise<number>;
}

// ============================================
// SILVER LAYER STORAGE
// ============================================

export interface ArtifactQueryFilter {
  type?: string;
  status?: string;
  parentId?: string;
  createdAfter?: string;
  createdBefore?: string;
  updatedAfter?: string;
}

export interface SilverStore extends StorageAdapter {
  // Generic artifact operations
  saveArtifact<T extends Artifact>(artifact: T): Promise<void>;
  getArtifact<T extends Artifact>(id: string): Promise<T | null>;
  queryArtifacts<T extends Artifact>(
    filter: ArtifactQueryFilter,
    options?: QueryOptions
  ): Promise<QueryResult<T>>;
  deleteArtifact(id: string): Promise<boolean>;

  // Artifact versioning
  getArtifactHistory<T extends Artifact>(id: string): Promise<T[]>;

  // Relationships
  linkArtifacts(sourceId: string, targetId: string, relationshipType: string): Promise<void>;
  getRelatedArtifacts<T extends Artifact>(
    id: string,
    relationshipType?: string
  ): Promise<T[]>;

  // Subscriptions for real-time updates
  onArtifactChange(
    callback: (artifact: Artifact, changeType: 'created' | 'updated' | 'deleted') => void
  ): () => void;
}

// ============================================
// GOLD LAYER STORAGE
// ============================================

export interface VectorSearchOptions {
  topK?: number;
  minScore?: number;
  filter?: Record<string, unknown>;
}

export interface VectorSearchResult<T> {
  item: T;
  score: number;
}

export interface GoldStore extends StorageAdapter {
  // Document operations
  indexDocument(doc: {
    id: string;
    content: string;
    metadata: Record<string, unknown>;
    embedding?: number[];
  }): Promise<void>;

  searchDocuments(
    query: string,
    options?: VectorSearchOptions
  ): Promise<VectorSearchResult<{ id: string; content: string; metadata: Record<string, unknown> }>[]>;

  getDocument(id: string): Promise<{ id: string; content: string; metadata: Record<string, unknown> } | null>;

  deleteDocument(id: string): Promise<boolean>;

  // Full-text search (non-vector)
  fullTextSearch(
    query: string,
    options?: QueryOptions
  ): Promise<QueryResult<{ id: string; content: string; score: number }>>;

  // Embedding management
  storeEmbedding(id: string, embedding: number[]): Promise<void>;
  getEmbedding(id: string): Promise<number[] | null>;

  // Bulk operations
  bulkIndex(
    docs: Array<{ id: string; content: string; metadata: Record<string, unknown>; embedding?: number[] }>
  ): Promise<void>;

  // Stats
  getIndexStats(): Promise<{
    documentCount: number;
    indexSize: number;
    lastUpdated: string;
  }>;
}
