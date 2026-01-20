/**
 * CASC DMM Adapter
 *
 * Parsers and utilities for DMM and OutSystems logs.
 */

// Types
export type {
  DMMLogEntry,
  DMMLogContext,
  DMMInstructionType,
  DMMPhase,
  DMMExecutionSummary,
  ParsedDMMLog,
  OutSystemsGeneralLog,
  OutSystemsGeneralContext,
  OutSystemsErrorLog,
  OutSystemsErrorContext,
  OutSystemsMessageType,
  ParsedOutSystemsLog,
  CorrelatedLogSet,
} from './types.js';

// DMM Log Parser
export {
  DMMLogParser,
  parseDMMLog,
  extractDateFromFilename,
} from './parsers/dmm-log-parser.js';

// OutSystems Log Parser
export {
  OutSystemsLogParser,
  parseOutSystemsGeneralLog,
  parseOutSystemsErrorLog,
  detectOutSystemsLogType,
} from './parsers/outsystems-log-parser.js';
