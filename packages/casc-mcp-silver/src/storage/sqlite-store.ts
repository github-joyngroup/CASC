/**
 * SQLite Silver Store (using sql.js - pure JavaScript)
 *
 * SQLite-based implementation of the Silver layer storage.
 * Stores business artifacts derived from Bronze layer data.
 */

import initSqlJs, { type Database } from 'sql.js';
import * as fs from 'fs';
import * as path from 'path';
import type {
  SilverStore,
  ArtifactQueryFilter,
  QueryOptions,
  QueryResult,
} from '@casc/core';
import type { Artifact, ExecutionArtifact, SessionArtifact } from '@casc/core';

// Event callback type
type ArtifactChangeCallback = (
  artifact: Artifact,
  changeType: 'created' | 'updated' | 'deleted'
) => void;

export class SqliteSilverStore implements SilverStore {
  private db: Database | null = null;
  private dbPath: string;
  private SQL: Awaited<ReturnType<typeof initSqlJs>> | null = null;
  private changeCallbacks: Set<ArtifactChangeCallback> = new Set();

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

    const db = this.db;
    if (!db) {
      throw new Error('Failed to initialize database');
    }

    // Create tables
    db.run(`
      -- Artifacts table (stores all artifact types as JSON)
      CREATE TABLE IF NOT EXISTS artifacts (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        status TEXT,
        parent_id TEXT,
        data TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        version INTEGER DEFAULT 1
      );

      -- Indexes for common queries
      CREATE INDEX IF NOT EXISTS idx_artifacts_type ON artifacts(type);
      CREATE INDEX IF NOT EXISTS idx_artifacts_status ON artifacts(status);
      CREATE INDEX IF NOT EXISTS idx_artifacts_parent ON artifacts(parent_id);
      CREATE INDEX IF NOT EXISTS idx_artifacts_created ON artifacts(created_at);
      CREATE INDEX IF NOT EXISTS idx_artifacts_updated ON artifacts(updated_at);

      -- Artifact history for versioning
      CREATE TABLE IF NOT EXISTS artifact_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        artifact_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        data TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_history_artifact ON artifact_history(artifact_id);

      -- Artifact relationships
      CREATE TABLE IF NOT EXISTS artifact_relationships (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        relationship_type TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_rel_source ON artifact_relationships(source_id);
      CREATE INDEX IF NOT EXISTS idx_rel_target ON artifact_relationships(target_id);
      CREATE INDEX IF NOT EXISTS idx_rel_type ON artifact_relationships(relationship_type);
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

  // ================== ARTIFACTS ==================

  async saveArtifact<T extends Artifact>(artifact: T): Promise<void> {
    // Check if artifact exists to determine if create or update
    const existing = await this.getArtifact(artifact.id);
    const changeType = existing ? 'updated' : 'created';

    // Save to history before updating
    if (existing) {
      const currentVersion = this.db!.exec(
        'SELECT version FROM artifacts WHERE id = ?',
        [artifact.id]
      );
      const version = (currentVersion[0]?.values[0]?.[0] as number) || 1;

      this.db!.run(
        'INSERT INTO artifact_history (artifact_id, version, data) VALUES (?, ?, ?)',
        [artifact.id, version, JSON.stringify(existing)]
      );
    }

    // Extract status and parentId from artifact if present
    const status = 'status' in artifact ? (artifact as unknown as { status: string }).status : null;
    const parentId = 'parentId' in artifact ? (artifact as unknown as { parentId: string }).parentId : null;

    this.db!.run(
      `INSERT OR REPLACE INTO artifacts (id, type, status, parent_id, data, updated_at, version)
       VALUES (?, ?, ?, ?, ?, datetime('now'), COALESCE((SELECT version + 1 FROM artifacts WHERE id = ?), 1))`,
      [artifact.id, artifact.type, status, parentId, JSON.stringify(artifact), artifact.id]
    );
    this.persist();

    // Notify callbacks
    this.notifyChange(artifact, changeType);
  }

  async getArtifact<T extends Artifact>(id: string): Promise<T | null> {
    const result = this.db!.exec('SELECT data FROM artifacts WHERE id = ?', [id]);
    if (!result[0] || result[0].values.length === 0) return null;
    return JSON.parse(result[0].values[0][0] as string) as T;
  }

  async queryArtifacts<T extends Artifact>(
    filter: ArtifactQueryFilter,
    options?: QueryOptions
  ): Promise<QueryResult<T>> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter.type) {
      conditions.push('type = ?');
      params.push(filter.type);
    }

    if (filter.status) {
      conditions.push('status = ?');
      params.push(filter.status);
    }

    if (filter.parentId) {
      conditions.push('parent_id = ?');
      params.push(filter.parentId);
    }

    if (filter.createdAfter) {
      conditions.push('created_at >= ?');
      params.push(filter.createdAfter);
    }

    if (filter.createdBefore) {
      conditions.push('created_at <= ?');
      params.push(filter.createdBefore);
    }

    if (filter.updatedAfter) {
      conditions.push('updated_at >= ?');
      params.push(filter.updatedAfter);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = options?.limit || 50;
    const offset = options?.offset || 0;

    const countResult = this.db!.exec(`SELECT COUNT(*) FROM artifacts ${whereClause}`, params);
    const total = (countResult[0]?.values[0]?.[0] as number) || 0;

    const orderBy = options?.orderBy || 'updated_at';
    const orderDir = options?.orderDirection || 'desc';
    const query = `SELECT data FROM artifacts ${whereClause} ORDER BY ${orderBy} ${orderDir} LIMIT ? OFFSET ?`;
    const result = this.db!.exec(query, [...params, limit, offset]);

    const items: T[] = [];
    if (result[0]) {
      for (const row of result[0].values) {
        items.push(JSON.parse(row[0] as string) as T);
      }
    }

    return { items, total, hasMore: offset + items.length < total };
  }

  async deleteArtifact(id: string): Promise<boolean> {
    const artifact = await this.getArtifact(id);
    if (!artifact) return false;

    this.db!.run('DELETE FROM artifacts WHERE id = ?', [id]);
    this.db!.run('DELETE FROM artifact_relationships WHERE source_id = ? OR target_id = ?', [
      id,
      id,
    ]);
    this.persist();

    this.notifyChange(artifact, 'deleted');
    return true;
  }

  // ================== VERSIONING ==================

  async getArtifactHistory<T extends Artifact>(id: string): Promise<T[]> {
    const result = this.db!.exec(
      'SELECT data FROM artifact_history WHERE artifact_id = ? ORDER BY version DESC',
      [id]
    );

    const items: T[] = [];
    if (result[0]) {
      for (const row of result[0].values) {
        items.push(JSON.parse(row[0] as string) as T);
      }
    }

    // Also include current version
    const current = await this.getArtifact<T>(id);
    if (current) {
      items.unshift(current);
    }

    return items;
  }

  // ================== RELATIONSHIPS ==================

  async linkArtifacts(
    sourceId: string,
    targetId: string,
    relationshipType: string
  ): Promise<void> {
    this.db!.run(
      'INSERT INTO artifact_relationships (source_id, target_id, relationship_type) VALUES (?, ?, ?)',
      [sourceId, targetId, relationshipType]
    );
    this.persist();
  }

  async getRelatedArtifacts<T extends Artifact>(
    id: string,
    relationshipType?: string
  ): Promise<T[]> {
    let query = `
      SELECT a.data FROM artifacts a
      INNER JOIN artifact_relationships r ON (a.id = r.target_id OR a.id = r.source_id)
      WHERE (r.source_id = ? OR r.target_id = ?) AND a.id != ?
    `;
    const params: unknown[] = [id, id, id];

    if (relationshipType) {
      query += ' AND r.relationship_type = ?';
      params.push(relationshipType);
    }

    const result = this.db!.exec(query, params);

    const items: T[] = [];
    if (result[0]) {
      for (const row of result[0].values) {
        items.push(JSON.parse(row[0] as string) as T);
      }
    }

    return items;
  }

  // ================== SUBSCRIPTIONS ==================

  onArtifactChange(callback: ArtifactChangeCallback): () => void {
    this.changeCallbacks.add(callback);
    return () => {
      this.changeCallbacks.delete(callback);
    };
  }

  private notifyChange(
    artifact: Artifact,
    changeType: 'created' | 'updated' | 'deleted'
  ): void {
    for (const callback of this.changeCallbacks) {
      try {
        callback(artifact, changeType);
      } catch {
        // Ignore callback errors
      }
    }
  }

  // ================== CONVENIENCE METHODS ==================

  /**
   * Get execution artifact by ID.
   */
  async getExecution(id: string): Promise<ExecutionArtifact | null> {
    return this.getArtifact<ExecutionArtifact>(id);
  }

  /**
   * Get session artifact by ID.
   */
  async getSession(id: string): Promise<SessionArtifact | null> {
    return this.getArtifact<SessionArtifact>(id);
  }

  /**
   * Get active session for a user.
   */
  async getActiveSession(userId: string): Promise<SessionArtifact | null> {
    const result = this.db!.exec(
      `SELECT data FROM artifacts
       WHERE type = 'session' AND status = 'active' AND json_extract(data, '$.userId') = ?
       ORDER BY updated_at DESC LIMIT 1`,
      [userId]
    );

    if (!result[0] || result[0].values.length === 0) return null;
    return JSON.parse(result[0].values[0][0] as string) as SessionArtifact;
  }

  // ================== STATS ==================

  getStats(): { artifacts: number; executions: number; sessions: number } {
    const artifactCount =
      (this.db!.exec('SELECT COUNT(*) FROM artifacts')[0]?.values[0]?.[0] as number) || 0;
    const executionCount =
      (this.db!.exec("SELECT COUNT(*) FROM artifacts WHERE type = 'execution'")[0]
        ?.values[0]?.[0] as number) || 0;
    const sessionCount =
      (this.db!.exec("SELECT COUNT(*) FROM artifacts WHERE type = 'session'")[0]
        ?.values[0]?.[0] as number) || 0;

    return { artifacts: artifactCount, executions: executionCount, sessions: sessionCount };
  }
}
