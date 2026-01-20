/**
 * CASC Core Framework
 *
 * Shared abstractions for building multi-layer MCP servers
 * that power the Context-Aware Support Chatbot.
 */

// MCP Server Abstractions
export { BaseMcpServer } from './mcp/base-server.js';
export { ToolRegistry } from './mcp/tool-registry.js';
export { SchemaValidator } from './mcp/schema-validator.js';

// Processing Pipeline
export { Pipeline, type PipelineStage } from './processing/pipeline.js';
export {
  BaseLogTransformer,
  BaseEventTransformer,
  JsonLogTransformer,
  CompositeLogTransformer,
  type Transformer,
  type TransformResult,
} from './processing/transformer.js';

// Storage Interfaces
export type {
  StorageAdapter,
  BronzeStore,
  SilverStore,
  GoldStore,
  QueryOptions,
  QueryResult,
  LogQueryFilter,
  EventQueryFilter,
  ArtifactQueryFilter,
  TimeRange,
  VectorSearchOptions,
  VectorSearchResult,
} from './storage/interfaces.js';

// LLM Provider Abstraction
export type { LLMProvider, LLMMessage, LLMResponse } from './llm/interfaces.js';

// Common Types
export type {
  LogEntry,
  AuditEvent,
  ErrorTrace,
  StackFrame,
  Metric,
  Artifact,
  ExecutionArtifact,
  ExecutionError,
  SessionArtifact,
  SessionActivity,
  LayerType,
} from './types/common.js';
