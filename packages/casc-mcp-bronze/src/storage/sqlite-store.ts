/**
 * SQLite Bronze Store (using sql.js - pure JavaScript)
 *
 * SQLite-based implementation of the Bronze layer storage.
 * Uses sql.js for cross-platform compatibility without native compilation.
 */

import initSqlJs, { type Database } from 'sql.js';
import * as fs from 'fs';
import * as path from 'path';
import type {
  BronzeStore,
  LogQueryFilter,
  EventQueryFilter,
  QueryOptions,
  QueryResult,
  TimeRange,
} from '@casc/core';
import type { LogEntry, AuditEvent, ErrorTrace, Metric } from '@casc/core';

export class SqliteBronzeStore implements BronzeStore {
  private db: Database | null = null;
  private dbPath: string;
  private SQL: Awaited<ReturnType<typeof initSqlJs>> | null = null;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  async initialize(): Promise<void> {
    this.SQL = await initSqlJs();

    // Load existing database or create new
    if (fs.existsSync(this.dbPath)) {
      const buffer = fs.readFileSync(this.dbPath);
      this.db = new this.SQL.Database(buffer);
    } else {
      this.db = new this.SQL.Database();
    }

    // Create tables
    const db = this.db;
    if (!db) {
      throw new Error('Failed to initialize database');
    }
    db.run(`
      -- Log entries table
      CREATE TABLE IF NOT EXISTS logs (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        level TEXT NOT NULL,
        source TEXT NOT NULL,
        message TEXT NOT NULL,
        context TEXT,
        correlation_id TEXT,
        raw TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      -- Indexes for common queries
      CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON logs(timestamp);
      CREATE INDEX IF NOT EXISTS idx_logs_level ON logs(level);
      CREATE INDEX IF NOT EXISTS idx_logs_source ON logs(source);
      CREATE INDEX IF NOT EXISTS idx_logs_correlation ON logs(correlation_id);

      -- Audit events table
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        action TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        actor_type TEXT NOT NULL,
        actor_name TEXT,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        target_name TEXT,
        metadata TEXT,
        result TEXT,
        correlation_id TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      -- Indexes for events
      CREATE INDEX IF NOT EXISTS idx_events_timestamp ON events(timestamp);
      CREATE INDEX IF NOT EXISTS idx_events_action ON events(action);
      CREATE INDEX IF NOT EXISTS idx_events_actor ON events(actor_id);
      CREATE INDEX IF NOT EXISTS idx_events_target ON events(target_type, target_id);

      -- Error traces table
      CREATE TABLE IF NOT EXISTS errors (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        error_type TEXT NOT NULL,
        message TEXT NOT NULL,
        stack TEXT,
        correlation_id TEXT,
        context TEXT,
        caused_by_id TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_errors_timestamp ON errors(timestamp);
      CREATE INDEX IF NOT EXISTS idx_errors_type ON errors(error_type);

      -- Metrics table
      CREATE TABLE IF NOT EXISTS metrics (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        name TEXT NOT NULL,
        value REAL NOT NULL,
        unit TEXT NOT NULL,
        dimensions TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_metrics_timestamp ON metrics(timestamp);
      CREATE INDEX IF NOT EXISTS idx_metrics_name ON metrics(name);
    `);

    this.persist();
  }

  private persist(): void {
    if (this.db && this.dbPath) {
      const data = this.db.export();
      const buffer = Buffer.from(data);
      const dir = path.dirname(this.dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.dbPath, buffer);
    }
  }

  async close(): Promise<void> {
    if (this.db) {
      this.persist();
      this.db.close();
      this.db = null;
    }
  }

  async isHealthy(): Promise<boolean> {
    if (!this.db) return false;
    try {
      this.db.exec('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  // ================== LOGS ==================

  async insertLog(entry: LogEntry): Promise<void> {
    this.db!.run(
      `INSERT INTO logs (id, timestamp, level, source, message, context, correlation_id, raw)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.id,
        entry.timestamp,
        entry.level,
        entry.source,
        entry.message,
        entry.context ? JSON.stringify(entry.context) : null,
        entry.correlationId || null,
        entry.raw || null,
      ]
    );
    this.persist();
  }

  async insertLogs(entries: LogEntry[]): Promise<void> {
    this.db!.run('BEGIN TRANSACTION');
    try {
      for (const entry of entries) {
        this.db!.run(
          `INSERT INTO logs (id, timestamp, level, source, message, context, correlation_id, raw)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            entry.id,
            entry.timestamp,
            entry.level,
            entry.source,
            entry.message,
            entry.context ? JSON.stringify(entry.context) : null,
            entry.correlationId || null,
            entry.raw || null,
          ]
        );
      }
      this.db!.run('COMMIT');
      this.persist();
    } catch (error) {
      this.db!.run('ROLLBACK');
      throw error;
    }
  }

  async queryLogs(filter: LogQueryFilter, options?: QueryOptions): Promise<QueryResult<LogEntry>> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter.level) {
      if (Array.isArray(filter.level)) {
        conditions.push(`level IN (${filter.level.map(() => '?').join(', ')})`);
        params.push(...filter.level);
      } else {
        conditions.push('level = ?');
        params.push(filter.level);
      }
    }

    if (filter.source) {
      if (Array.isArray(filter.source)) {
        conditions.push(`source IN (${filter.source.map(() => '?').join(', ')})`);
        params.push(...filter.source);
      } else {
        conditions.push('source = ?');
        params.push(filter.source);
      }
    }

    if (filter.correlationId) {
      conditions.push('correlation_id = ?');
      params.push(filter.correlationId);
    }

    if (filter.messageContains) {
      conditions.push('message LIKE ?');
      params.push(`%${filter.messageContains}%`);
    }

    if (filter.timeRange?.from) {
      conditions.push('timestamp >= ?');
      params.push(filter.timeRange.from);
    }

    if (filter.timeRange?.to) {
      conditions.push('timestamp <= ?');
      params.push(filter.timeRange.to);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderBy = options?.orderBy || 'timestamp';
    const orderDir = options?.orderDirection || 'desc';
    const limit = options?.limit || 50;
    const offset = options?.offset || 0;

    // Get total count
    const countResult = this.db!.exec(`SELECT COUNT(*) as count FROM logs ${whereClause}`, params);
    const total = countResult[0]?.values[0]?.[0] as number || 0;

    // Get items
    const query = `
      SELECT * FROM logs ${whereClause}
      ORDER BY ${orderBy} ${orderDir}
      LIMIT ? OFFSET ?
    `;
    const result = this.db!.exec(query, [...params, limit, offset]);

    const items: LogEntry[] = [];
    if (result[0]) {
      const columns = result[0].columns;
      for (const row of result[0].values) {
        items.push(this.rowToLogEntry(columns, row));
      }
    }

    return {
      items,
      total,
      hasMore: offset + items.length < total,
    };
  }

  async getLog(id: string): Promise<LogEntry | null> {
    const result = this.db!.exec('SELECT * FROM logs WHERE id = ?', [id]);
    if (!result[0] || result[0].values.length === 0) return null;
    return this.rowToLogEntry(result[0].columns, result[0].values[0]);
  }

  private rowToLogEntry(columns: string[], values: unknown[]): LogEntry {
    const row: Record<string, unknown> = {};
    columns.forEach((col: string, i: number) => { row[col] = values[i]; });

    return {
      id: row.id as string,
      timestamp: row.timestamp as string,
      level: row.level as LogEntry['level'],
      source: row.source as string,
      message: row.message as string,
      context: row.context ? JSON.parse(row.context as string) : undefined,
      correlationId: row.correlation_id as string | undefined,
      raw: row.raw as string | undefined,
    };
  }

  // ================== EVENTS ==================

  async insertEvent(event: AuditEvent): Promise<void> {
    this.db!.run(
      `INSERT INTO events (id, timestamp, action, actor_id, actor_type, actor_name,
        target_type, target_id, target_name, metadata, result, correlation_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        event.id,
        event.timestamp,
        event.action,
        event.actor.id,
        event.actor.type,
        event.actor.name || null,
        event.target.type,
        event.target.id,
        event.target.name || null,
        event.metadata ? JSON.stringify(event.metadata) : null,
        event.result || null,
        event.correlationId || null,
      ]
    );
    this.persist();
  }

  async insertEvents(events: AuditEvent[]): Promise<void> {
    this.db!.run('BEGIN TRANSACTION');
    try {
      for (const event of events) {
        this.db!.run(
          `INSERT INTO events (id, timestamp, action, actor_id, actor_type, actor_name,
            target_type, target_id, target_name, metadata, result, correlation_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            event.id,
            event.timestamp,
            event.action,
            event.actor.id,
            event.actor.type,
            event.actor.name || null,
            event.target.type,
            event.target.id,
            event.target.name || null,
            event.metadata ? JSON.stringify(event.metadata) : null,
            event.result || null,
            event.correlationId || null,
          ]
        );
      }
      this.db!.run('COMMIT');
      this.persist();
    } catch (error) {
      this.db!.run('ROLLBACK');
      throw error;
    }
  }

  async queryEvents(filter: EventQueryFilter, options?: QueryOptions): Promise<QueryResult<AuditEvent>> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter.action) {
      if (Array.isArray(filter.action)) {
        conditions.push(`action IN (${filter.action.map(() => '?').join(', ')})`);
        params.push(...filter.action);
      } else {
        conditions.push('action = ?');
        params.push(filter.action);
      }
    }

    if (filter.actorId) {
      conditions.push('actor_id = ?');
      params.push(filter.actorId);
    }

    if (filter.actorType) {
      conditions.push('actor_type = ?');
      params.push(filter.actorType);
    }

    if (filter.targetType) {
      conditions.push('target_type = ?');
      params.push(filter.targetType);
    }

    if (filter.targetId) {
      conditions.push('target_id = ?');
      params.push(filter.targetId);
    }

    if (filter.result) {
      conditions.push('result = ?');
      params.push(filter.result);
    }

    if (filter.correlationId) {
      conditions.push('correlation_id = ?');
      params.push(filter.correlationId);
    }

    if (filter.timeRange?.from) {
      conditions.push('timestamp >= ?');
      params.push(filter.timeRange.from);
    }

    if (filter.timeRange?.to) {
      conditions.push('timestamp <= ?');
      params.push(filter.timeRange.to);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = options?.limit || 50;
    const offset = options?.offset || 0;

    // Get total count
    const countResult = this.db!.exec(`SELECT COUNT(*) as count FROM events ${whereClause}`, params);
    const total = countResult[0]?.values[0]?.[0] as number || 0;

    // Get items
    const query = `SELECT * FROM events ${whereClause} ORDER BY timestamp DESC LIMIT ? OFFSET ?`;
    const result = this.db!.exec(query, [...params, limit, offset]);

    const items: AuditEvent[] = [];
    if (result[0]) {
      const columns = result[0].columns;
      for (const row of result[0].values) {
        items.push(this.rowToEvent(columns, row));
      }
    }

    return { items, total, hasMore: offset + items.length < total };
  }

  async getEvent(id: string): Promise<AuditEvent | null> {
    const result = this.db!.exec('SELECT * FROM events WHERE id = ?', [id]);
    if (!result[0] || result[0].values.length === 0) return null;
    return this.rowToEvent(result[0].columns, result[0].values[0]);
  }

  private rowToEvent(columns: string[], values: unknown[]): AuditEvent {
    const row: Record<string, unknown> = {};
    columns.forEach((col: string, i: number) => { row[col] = values[i]; });

    return {
      id: row.id as string,
      timestamp: row.timestamp as string,
      action: row.action as string,
      actor: {
        id: row.actor_id as string,
        type: row.actor_type as AuditEvent['actor']['type'],
        name: row.actor_name as string | undefined,
      },
      target: {
        type: row.target_type as string,
        id: row.target_id as string,
        name: row.target_name as string | undefined,
      },
      metadata: row.metadata ? JSON.parse(row.metadata as string) : undefined,
      result: row.result as AuditEvent['result'],
      correlationId: row.correlation_id as string | undefined,
    };
  }

  // ================== ERRORS ==================

  async insertError(error: ErrorTrace): Promise<void> {
    this.db!.run(
      `INSERT INTO errors (id, timestamp, error_type, message, stack, correlation_id, context, caused_by_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        error.id,
        error.timestamp,
        error.errorType,
        error.message,
        JSON.stringify(error.stack),
        error.correlationId || null,
        error.context ? JSON.stringify(error.context) : null,
        error.causedBy?.id || null,
      ]
    );
    this.persist();
  }

  async queryErrors(
    filter: { correlationId?: string; errorType?: string; timeRange?: TimeRange },
    options?: QueryOptions
  ): Promise<QueryResult<ErrorTrace>> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter.correlationId) {
      conditions.push('correlation_id = ?');
      params.push(filter.correlationId);
    }

    if (filter.errorType) {
      conditions.push('error_type = ?');
      params.push(filter.errorType);
    }

    if (filter.timeRange?.from) {
      conditions.push('timestamp >= ?');
      params.push(filter.timeRange.from);
    }

    if (filter.timeRange?.to) {
      conditions.push('timestamp <= ?');
      params.push(filter.timeRange.to);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = options?.limit || 50;
    const offset = options?.offset || 0;

    const countResult = this.db!.exec(`SELECT COUNT(*) as count FROM errors ${whereClause}`, params);
    const total = countResult[0]?.values[0]?.[0] as number || 0;

    const query = `SELECT * FROM errors ${whereClause} ORDER BY timestamp DESC LIMIT ? OFFSET ?`;
    const result = this.db!.exec(query, [...params, limit, offset]);

    const items: ErrorTrace[] = [];
    if (result[0]) {
      const columns = result[0].columns;
      for (const row of result[0].values) {
        const r: Record<string, unknown> = {};
        columns.forEach((col: string, i: number) => { r[col] = row[i]; });
        items.push({
          id: r.id as string,
          timestamp: r.timestamp as string,
          errorType: r.error_type as string,
          message: r.message as string,
          stack: JSON.parse(r.stack as string || '[]'),
          correlationId: r.correlation_id as string | undefined,
          context: r.context ? JSON.parse(r.context as string) : undefined,
        });
      }
    }

    return { items, total, hasMore: offset + items.length < total };
  }

  // ================== METRICS ==================

  async insertMetric(metric: Metric): Promise<void> {
    this.db!.run(
      `INSERT INTO metrics (id, timestamp, name, value, unit, dimensions)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        metric.id,
        metric.timestamp,
        metric.name,
        metric.value,
        metric.unit,
        metric.dimensions ? JSON.stringify(metric.dimensions) : null,
      ]
    );
    this.persist();
  }

  async insertMetrics(metrics: Metric[]): Promise<void> {
    this.db!.run('BEGIN TRANSACTION');
    try {
      for (const metric of metrics) {
        this.db!.run(
          `INSERT INTO metrics (id, timestamp, name, value, unit, dimensions)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [metric.id, metric.timestamp, metric.name, metric.value, metric.unit,
           metric.dimensions ? JSON.stringify(metric.dimensions) : null]
        );
      }
      this.db!.run('COMMIT');
      this.persist();
    } catch (error) {
      this.db!.run('ROLLBACK');
      throw error;
    }
  }

  async queryMetrics(
    filter: { name?: string; dimensions?: Record<string, string>; timeRange?: TimeRange },
    options?: QueryOptions
  ): Promise<QueryResult<Metric>> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter.name) {
      conditions.push('name = ?');
      params.push(filter.name);
    }

    if (filter.timeRange?.from) {
      conditions.push('timestamp >= ?');
      params.push(filter.timeRange.from);
    }

    if (filter.timeRange?.to) {
      conditions.push('timestamp <= ?');
      params.push(filter.timeRange.to);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = options?.limit || 100;
    const offset = options?.offset || 0;

    const countResult = this.db!.exec(`SELECT COUNT(*) as count FROM metrics ${whereClause}`, params);
    const total = countResult[0]?.values[0]?.[0] as number || 0;

    const query = `SELECT * FROM metrics ${whereClause} ORDER BY timestamp DESC LIMIT ? OFFSET ?`;
    const result = this.db!.exec(query, [...params, limit, offset]);

    const items: Metric[] = [];
    if (result[0]) {
      const columns = result[0].columns;
      for (const row of result[0].values) {
        const r: Record<string, unknown> = {};
        columns.forEach((col: string, i: number) => { r[col] = row[i]; });
        items.push({
          id: r.id as string,
          timestamp: r.timestamp as string,
          name: r.name as string,
          value: r.value as number,
          unit: r.unit as string,
          dimensions: r.dimensions ? JSON.parse(r.dimensions as string) : undefined,
        });
      }
    }

    return { items, total, hasMore: offset + items.length < total };
  }

  // ================== AGGREGATIONS ==================

  async countLogs(filter: LogQueryFilter): Promise<number> {
    const result = await this.queryLogs(filter, { limit: 1 });
    return result.total;
  }

  async countEvents(filter: EventQueryFilter): Promise<number> {
    const result = await this.queryEvents(filter, { limit: 1 });
    return result.total;
  }

  // ================== MAINTENANCE ==================

  async pruneOldData(olderThan: string): Promise<number> {
    let deleted = 0;

    const tables = ['logs', 'events', 'errors', 'metrics'];
    for (const table of tables) {
      const result = this.db!.exec(`DELETE FROM ${table} WHERE timestamp < ?`, [olderThan]);
      // sql.js doesn't return affected rows easily, count manually
      deleted += 0; // Would need separate count
    }
    this.persist();

    return deleted;
  }

  // ================== STATS ==================

  getStats(): { logs: number; events: number; errors: number; metrics: number } {
    const logCount = this.db!.exec('SELECT COUNT(*) FROM logs')[0]?.values[0]?.[0] as number || 0;
    const eventCount = this.db!.exec('SELECT COUNT(*) FROM events')[0]?.values[0]?.[0] as number || 0;
    const errorCount = this.db!.exec('SELECT COUNT(*) FROM errors')[0]?.values[0]?.[0] as number || 0;
    const metricCount = this.db!.exec('SELECT COUNT(*) FROM metrics')[0]?.values[0]?.[0] as number || 0;

    return { logs: logCount, events: eventCount, errors: errorCount, metrics: metricCount };
  }
}
