/**
 * SQLite Gold Store (using sql.js - pure JavaScript)
 *
 * SQLite-based implementation of the Gold layer storage.
 * Provides full-text search and document storage.
 * Note: Vector search would require external embeddings API in production.
 */

import initSqlJs, { type Database } from 'sql.js';
import * as fs from 'fs';
import * as path from 'path';
import type {
  GoldStore,
  VectorSearchOptions,
  VectorSearchResult,
  QueryOptions,
  QueryResult,
} from '@casc/core';

interface Document {
  id: string;
  content: string;
  metadata: Record<string, unknown>;
}

export class SqliteGoldStore implements GoldStore {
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

    const db = this.db;
    if (!db) {
      throw new Error('Failed to initialize database');
    }

    // Create tables
    db.run(`
      -- Documents table
      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        metadata TEXT,
        embedding TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );

      -- Full-text search virtual table
      CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
        id,
        content,
        content='documents',
        content_rowid='rowid'
      );

      -- Trigger to keep FTS in sync
      CREATE TRIGGER IF NOT EXISTS documents_ai AFTER INSERT ON documents BEGIN
        INSERT INTO documents_fts(rowid, id, content) VALUES (new.rowid, new.id, new.content);
      END;

      CREATE TRIGGER IF NOT EXISTS documents_ad AFTER DELETE ON documents BEGIN
        INSERT INTO documents_fts(documents_fts, rowid, id, content) VALUES('delete', old.rowid, old.id, old.content);
      END;

      CREATE TRIGGER IF NOT EXISTS documents_au AFTER UPDATE ON documents BEGIN
        INSERT INTO documents_fts(documents_fts, rowid, id, content) VALUES('delete', old.rowid, old.id, old.content);
        INSERT INTO documents_fts(rowid, id, content) VALUES (new.rowid, new.id, new.content);
      END;

      -- Error catalog table
      CREATE TABLE IF NOT EXISTS error_catalog (
        id TEXT PRIMARY KEY,
        error_code TEXT NOT NULL,
        error_pattern TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        causes TEXT,
        solutions TEXT,
        related_errors TEXT,
        embedding TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_error_code ON error_catalog(error_code);

      -- Embeddings table (for future vector search)
      CREATE TABLE IF NOT EXISTS embeddings (
        id TEXT PRIMARY KEY,
        embedding TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now'))
      );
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

  // ================== DOCUMENTS ==================

  async indexDocument(doc: {
    id: string;
    content: string;
    metadata: Record<string, unknown>;
    embedding?: number[];
  }): Promise<void> {
    this.db!.run(
      `INSERT OR REPLACE INTO documents (id, content, metadata, embedding, updated_at)
       VALUES (?, ?, ?, ?, datetime('now'))`,
      [
        doc.id,
        doc.content,
        JSON.stringify(doc.metadata),
        doc.embedding ? JSON.stringify(doc.embedding) : null,
      ]
    );
    this.persist();
  }

  async searchDocuments(
    query: string,
    options?: VectorSearchOptions
  ): Promise<VectorSearchResult<Document>[]> {
    const topK = options?.topK || 10;

    // Use FTS5 for full-text search with BM25 ranking
    const result = this.db!.exec(
      `SELECT d.id, d.content, d.metadata, bm25(documents_fts) as score
       FROM documents_fts f
       JOIN documents d ON f.id = d.id
       WHERE documents_fts MATCH ?
       ORDER BY score
       LIMIT ?`,
      [query, topK]
    );

    const items: VectorSearchResult<Document>[] = [];
    if (result[0]) {
      for (const row of result[0].values) {
        items.push({
          item: {
            id: row[0] as string,
            content: row[1] as string,
            metadata: JSON.parse((row[2] as string) || '{}'),
          },
          score: Math.abs(row[3] as number), // BM25 returns negative scores
        });
      }
    }

    return items;
  }

  async getDocument(id: string): Promise<Document | null> {
    const result = this.db!.exec(
      'SELECT id, content, metadata FROM documents WHERE id = ?',
      [id]
    );

    if (!result[0] || result[0].values.length === 0) return null;

    const row = result[0].values[0];
    return {
      id: row[0] as string,
      content: row[1] as string,
      metadata: JSON.parse((row[2] as string) || '{}'),
    };
  }

  async deleteDocument(id: string): Promise<boolean> {
    this.db!.run('DELETE FROM documents WHERE id = ?', [id]);
    this.persist();
    return true;
  }

  // ================== FULL-TEXT SEARCH ==================

  async fullTextSearch(
    query: string,
    options?: QueryOptions
  ): Promise<QueryResult<{ id: string; content: string; score: number }>> {
    const limit = options?.limit || 50;
    const offset = options?.offset || 0;

    // Count total matches
    const countResult = this.db!.exec(
      `SELECT COUNT(*) FROM documents_fts WHERE documents_fts MATCH ?`,
      [query]
    );
    const total = (countResult[0]?.values[0]?.[0] as number) || 0;

    // Get matching documents
    const result = this.db!.exec(
      `SELECT d.id, d.content, bm25(documents_fts) as score
       FROM documents_fts f
       JOIN documents d ON f.id = d.id
       WHERE documents_fts MATCH ?
       ORDER BY score
       LIMIT ? OFFSET ?`,
      [query, limit, offset]
    );

    const items: Array<{ id: string; content: string; score: number }> = [];
    if (result[0]) {
      for (const row of result[0].values) {
        items.push({
          id: row[0] as string,
          content: row[1] as string,
          score: Math.abs(row[2] as number),
        });
      }
    }

    return { items, total, hasMore: offset + items.length < total };
  }

  // ================== EMBEDDINGS ==================

  async storeEmbedding(id: string, embedding: number[]): Promise<void> {
    this.db!.run(
      `INSERT OR REPLACE INTO embeddings (id, embedding) VALUES (?, ?)`,
      [id, JSON.stringify(embedding)]
    );
    this.persist();
  }

  async getEmbedding(id: string): Promise<number[] | null> {
    const result = this.db!.exec('SELECT embedding FROM embeddings WHERE id = ?', [id]);

    if (!result[0] || result[0].values.length === 0) return null;

    return JSON.parse(result[0].values[0][0] as string);
  }

  // ================== BULK OPERATIONS ==================

  async bulkIndex(
    docs: Array<{
      id: string;
      content: string;
      metadata: Record<string, unknown>;
      embedding?: number[];
    }>
  ): Promise<void> {
    this.db!.run('BEGIN TRANSACTION');
    try {
      for (const doc of docs) {
        this.db!.run(
          `INSERT OR REPLACE INTO documents (id, content, metadata, embedding, updated_at)
           VALUES (?, ?, ?, ?, datetime('now'))`,
          [
            doc.id,
            doc.content,
            JSON.stringify(doc.metadata),
            doc.embedding ? JSON.stringify(doc.embedding) : null,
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

  // ================== STATS ==================

  async getIndexStats(): Promise<{
    documentCount: number;
    indexSize: number;
    lastUpdated: string;
  }> {
    const countResult = this.db!.exec('SELECT COUNT(*) FROM documents');
    const documentCount = (countResult[0]?.values[0]?.[0] as number) || 0;

    const lastUpdatedResult = this.db!.exec(
      'SELECT MAX(updated_at) FROM documents'
    );
    const lastUpdated =
      (lastUpdatedResult[0]?.values[0]?.[0] as string) || new Date().toISOString();

    // Estimate index size (rough approximation)
    const data = this.db!.export();
    const indexSize = data.length;

    return { documentCount, indexSize, lastUpdated };
  }

  // ================== ERROR CATALOG ==================

  async addErrorCatalogEntry(entry: {
    id: string;
    errorCode: string;
    errorPattern: string;
    title: string;
    description: string;
    causes: string[];
    solutions: Array<{
      id: string;
      description: string;
      steps: string[];
      automated?: boolean;
      successRate?: number;
    }>;
    relatedErrors?: string[];
  }): Promise<void> {
    this.db!.run(
      `INSERT OR REPLACE INTO error_catalog (id, error_code, error_pattern, title, description, causes, solutions, related_errors, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
      [
        entry.id,
        entry.errorCode,
        entry.errorPattern,
        entry.title,
        entry.description,
        JSON.stringify(entry.causes),
        JSON.stringify(entry.solutions),
        entry.relatedErrors ? JSON.stringify(entry.relatedErrors) : null,
      ]
    );
    this.persist();
  }

  async findErrorSolution(errorMessage: string): Promise<{
    errorCode: string;
    title: string;
    description: string;
    causes: string[];
    solutions: Array<{
      id: string;
      description: string;
      steps: string[];
    }>;
  } | null> {
    // Try to match by error pattern (simple LIKE matching)
    const result = this.db!.exec(
      `SELECT error_code, title, description, causes, solutions
       FROM error_catalog
       WHERE ? LIKE '%' || error_pattern || '%' OR error_pattern LIKE '%' || ? || '%'
       LIMIT 1`,
      [errorMessage, errorMessage]
    );

    if (!result[0] || result[0].values.length === 0) return null;

    const row = result[0].values[0];
    return {
      errorCode: row[0] as string,
      title: row[1] as string,
      description: row[2] as string,
      causes: JSON.parse((row[3] as string) || '[]'),
      solutions: JSON.parse((row[4] as string) || '[]'),
    };
  }

  async listErrorCatalog(): Promise<
    Array<{
      id: string;
      errorCode: string;
      title: string;
      description: string;
    }>
  > {
    const result = this.db!.exec(
      'SELECT id, error_code, title, description FROM error_catalog ORDER BY error_code'
    );

    const items: Array<{
      id: string;
      errorCode: string;
      title: string;
      description: string;
    }> = [];

    if (result[0]) {
      for (const row of result[0].values) {
        items.push({
          id: row[0] as string,
          errorCode: row[1] as string,
          title: row[2] as string,
          description: row[3] as string,
        });
      }
    }

    return items;
  }
}
