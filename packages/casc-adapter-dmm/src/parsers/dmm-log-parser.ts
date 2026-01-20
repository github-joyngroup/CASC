/**
 * DMM Log Parser
 *
 * Parses DMM application log files (.log) into structured entries.
 *
 * DMM Log Format:
 * - Instruction blocks: ( --------------- Current instruction id: XXXX --------------- )
 * - Log entries: HH:MM:SS.mmm : Message
 * - Errors: "Error on", "Exception:", "(ERROR):", stack traces
 */

import { BaseLogTransformer, type TransformResult } from '@casc/core';
import type {
  DMMLogEntry,
  DMMLogContext,
  DMMInstructionType,
  DMMPhase,
  DMMExecutionSummary,
  ParsedDMMLog,
} from '../types.js';

// Regex patterns for DMM log parsing
const PATTERNS = {
  // Instruction block: ( --------------- Current instruction id: 123 --------------- )
  instructionBlock: /^\(\s*-+\s*Current instruction id:\s*(\d+)\s*-+\s*\)$/,

  // Log entry: 17:54:50.635 : Message
  logEntry: /^(\d{2}:\d{2}:\d{2}\.\d{3})\s*:\s*(.*)$/,

  // Error patterns
  errorOnDb: /^Error on (.+)$/i,
  exception: /^Exception:\s*(.+)$/i,
  unhandledException: /^\(ERROR\):\s*(.+)$/i,
  stackTrace: /^\s{3}at\s+(.+)$/,

  // Configuration patterns
  instructionType: /^Instruction type:\s*(.+)$/i,
  sourceConnection: /^Source Connection:\s*(.+)\s*\((.+)\)$/i,
  destConnection: /^Destination Connection:\s*(.+)\s*\((.+)\)$/i,
  configuration: /^Configuration:\s*(.+)$/i,
  licence: /^Licence:\s*(.+)$/i,
  version: /^Version:\s*(.+)$/i,
  dllVersion: /^Infosistema DMM DLL Version:\s*(.+)$/i,

  // Phase patterns
  startedPhase: /^Started\s+(.+)$/i,
  completedPhase: /^Completed\s*(.*)$/i,
  phaseTook: /^(.+)\s+took\s+(\d+)\s+Second/i,

  // Entity patterns
  validateEntity: /^Validate entity\s+(.+)$/i,
  entityCount: /^Found\s+(\d+)\s+(.+)/i,
  processingEntity: /^(?:Processing|Migrating|Exporting|Importing)\s+entity\s+(.+)/i,

  // Export/Import specific
  exportOption: /^Export with\s+(\w+)\s+(.+)$/i,
  migrationMode: /^Migration in\s+(.+)\s+mode$/i,
};

export class DMMLogParser extends BaseLogTransformer {
  private currentInstructionId: number | null = null;
  private currentDate: string;
  private executionSummary: Partial<DMMExecutionSummary> = {};
  private currentPhase: DMMPhase = 'pre-preparation';

  constructor(logDate?: string) {
    super('dmm');
    // Default to today if no date provided
    this.currentDate = logDate || new Date().toISOString().split('T')[0];
  }

  /**
   * Parse a complete DMM log file.
   */
  parseFile(content: string): ParsedDMMLog {
    const lines = content.split('\n');
    const entries: DMMLogEntry[] = [];
    const executions: DMMExecutionSummary[] = [];
    const errors: Array<{ line: number; message: string }> = [];
    let instructionBlocks = 0;
    let errorEntries = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      // Check for instruction block
      const instructionMatch = line.match(PATTERNS.instructionBlock);
      if (instructionMatch) {
        // Save previous execution summary if complete
        if (this.executionSummary.instructionId !== undefined) {
          executions.push(this.finalizeExecution());
        }

        this.currentInstructionId = parseInt(instructionMatch[1], 10);
        this.executionSummary = { instructionId: this.currentInstructionId };
        instructionBlocks++;
        continue;
      }

      // Parse log entry
      const result = this.transform(line);
      if (result.success && result.data) {
        entries.push(result.data as DMMLogEntry);

        // Track error count
        if (result.data.level === 'error' || result.data.level === 'fatal') {
          errorEntries++;
        }
      } else if (result.error) {
        errors.push({ line: i + 1, message: result.error });
      }
    }

    // Finalize last execution
    if (this.executionSummary.instructionId !== undefined) {
      executions.push(this.finalizeExecution());
    }

    return {
      entries,
      executions,
      errors,
      stats: {
        totalLines: lines.length,
        parsedEntries: entries.length,
        instructionBlocks,
        errorEntries,
      },
    };
  }

  /**
   * Transform a single log line.
   */
  transform(line: string): TransformResult<DMMLogEntry> {
    // Check for instruction block (handled at file level)
    if (PATTERNS.instructionBlock.test(line)) {
      return { success: false, error: 'Instruction block', raw: line };
    }

    // Parse log entry format: HH:MM:SS.mmm : Message
    const logMatch = line.match(PATTERNS.logEntry);
    if (!logMatch) {
      // Check if it's a stack trace continuation
      if (PATTERNS.stackTrace.test(line)) {
        return {
          success: true,
          data: this.createEntry(new Date().toISOString(), line, 'error', { isStackTrace: true }),
          raw: line,
        };
      }
      return { success: false, error: 'Invalid format', raw: line };
    }

    const [, timeStr, message] = logMatch;
    const timestamp = this.buildTimestamp(timeStr);
    const context = this.extractContext(message);
    const level = this.determineLevel(message, context);

    // Update execution summary
    this.updateExecutionSummary(message, context);

    const entry: DMMLogEntry = {
      id: this.generateId(),
      timestamp,
      level,
      source: 'dmm',
      message,
      context: {
        ...context,
        instructionId: this.currentInstructionId ?? undefined,
        phase: this.currentPhase,
      },
      raw: line,
    };

    return { success: true, data: entry, raw: line };
  }

  /**
   * Build full timestamp from time string.
   */
  private buildTimestamp(timeStr: string): string {
    return `${this.currentDate}T${timeStr}`;
  }

  /**
   * Extract context information from log message.
   */
  private extractContext(message: string): Partial<DMMLogContext> {
    const context: Partial<DMMLogContext> = {};

    // Instruction type
    const typeMatch = message.match(PATTERNS.instructionType);
    if (typeMatch) {
      context.instructionType = this.parseInstructionType(typeMatch[1]);
    }

    // Source connection
    const sourceMatch = message.match(PATTERNS.sourceConnection);
    if (sourceMatch) {
      context.sourceConnection = `${sourceMatch[1]} (${sourceMatch[2]})`;
    }

    // Destination connection
    const destMatch = message.match(PATTERNS.destConnection);
    if (destMatch) {
      context.destinationConnection = `${destMatch[1]} (${destMatch[2]})`;
    }

    // Configuration
    const configMatch = message.match(PATTERNS.configuration);
    if (configMatch) {
      context.configuration = configMatch[1];
    }

    // Entity validation/processing
    const validateMatch = message.match(PATTERNS.validateEntity);
    if (validateMatch) {
      context.entity = validateMatch[1];
    }

    const processingMatch = message.match(PATTERNS.processingEntity);
    if (processingMatch) {
      context.entity = processingMatch[1];
    }

    // Entity count
    const countMatch = message.match(PATTERNS.entityCount);
    if (countMatch) {
      context.entityCount = parseInt(countMatch[1], 10);
    }

    // Duration
    const durationMatch = message.match(PATTERNS.phaseTook);
    if (durationMatch) {
      context.durationSeconds = parseInt(durationMatch[2], 10);
    }

    // Error patterns
    if (PATTERNS.errorOnDb.test(message)) {
      context.errorCode = 'DB_ACCESS_ERROR';
    } else if (PATTERNS.exception.test(message)) {
      context.errorCode = 'EXCEPTION';
    } else if (PATTERNS.unhandledException.test(message)) {
      context.errorCode = 'UNHANDLED_EXCEPTION';
    }

    return context;
  }

  /**
   * Determine log level from message content.
   */
  private determineLevel(message: string, context: Partial<DMMLogContext>): DMMLogEntry['level'] {
    if (context.errorCode) {
      return context.errorCode === 'UNHANDLED_EXCEPTION' ? 'fatal' : 'error';
    }

    const lowerMsg = message.toLowerCase();

    if (
      lowerMsg.includes('error') ||
      lowerMsg.includes('exception') ||
      lowerMsg.includes('failed')
    ) {
      return 'error';
    }

    if (
      lowerMsg.includes('warning') ||
      lowerMsg.includes('not found') ||
      lowerMsg.includes('may occur')
    ) {
      return 'warn';
    }

    if (
      lowerMsg.includes('started') ||
      lowerMsg.includes('completed') ||
      lowerMsg.includes('finished')
    ) {
      return 'info';
    }

    return 'debug';
  }

  /**
   * Parse instruction type string.
   */
  private parseInstructionType(type: string): DMMInstructionType {
    const normalized = type.toLowerCase().trim();
    if (normalized.includes('export')) return 'Export';
    if (normalized.includes('import')) return 'Import';
    if (normalized.includes('migration')) return 'Migration';
    if (normalized.includes('validation')) return 'Validation';
    if (normalized.includes('preparation')) return 'Preparation';
    if (normalized.includes('reset')) return 'Reset';
    return 'Unknown';
  }

  /**
   * Update execution summary from message.
   */
  private updateExecutionSummary(message: string, context: Partial<DMMLogContext>): void {
    if (context.instructionType) {
      this.executionSummary.instructionType = context.instructionType;
    }
    if (context.configuration) {
      this.executionSummary.configuration = context.configuration;
    }

    // Track phase changes
    const startedMatch = message.match(PATTERNS.startedPhase);
    if (startedMatch) {
      const phase = startedMatch[1].toLowerCase();
      if (phase.includes('pre')) this.currentPhase = 'pre-preparation';
      else if (phase.includes('preparation')) this.currentPhase = 'preparation';
      else if (phase.includes('validation')) this.currentPhase = 'validation';
      else if (phase.includes('execution')) this.currentPhase = 'execution';
    }

    const completedMatch = message.match(PATTERNS.completedPhase);
    if (completedMatch) {
      if (this.currentPhase === 'execution') {
        this.currentPhase = 'completion';
      }
    }

    // Track licence info
    const licenceMatch = message.match(PATTERNS.licence);
    if (licenceMatch) {
      if (licenceMatch[1].includes('(')) {
        this.executionSummary.licenceHolder = licenceMatch[1];
      } else {
        this.executionSummary.licence = licenceMatch[1];
      }
    }
  }

  /**
   * Finalize and return execution summary.
   */
  private finalizeExecution(): DMMExecutionSummary {
    return {
      instructionId: this.executionSummary.instructionId || 0,
      instructionType: this.executionSummary.instructionType || 'Unknown',
      configuration: this.executionSummary.configuration || 'Unknown',
      licence: this.executionSummary.licence || 'Unknown',
      licenceHolder: this.executionSummary.licenceHolder || 'Unknown',
      sourceConnection: {
        name: this.executionSummary.sourceConnection?.name || 'Unknown',
        driver: this.executionSummary.sourceConnection?.driver || 'Unknown',
      },
      destinationConnection: this.executionSummary.destinationConnection,
      options: {},
      startTime: '',
      entitiesProcessed: 0,
      errorsCount: 0,
      warningsCount: 0,
    };
  }

  /**
   * Create a log entry.
   */
  private createEntry(
    timestamp: string,
    message: string,
    level: DMMLogEntry['level'],
    extraContext?: Record<string, unknown>
  ): DMMLogEntry {
    return {
      id: this.generateId(),
      timestamp,
      level,
      source: 'dmm',
      message,
      context: {
        instructionId: this.currentInstructionId ?? undefined,
        phase: this.currentPhase,
        ...extraContext,
      } as DMMLogContext,
    };
  }

  canHandle(line: string): boolean {
    return PATTERNS.logEntry.test(line) || PATTERNS.instructionBlock.test(line);
  }
}

/**
 * Parse DMM log file content.
 */
export function parseDMMLog(content: string, logDate?: string): ParsedDMMLog {
  const parser = new DMMLogParser(logDate);
  return parser.parseFile(content);
}

/**
 * Extract date from DMM log filename.
 * Format: DMMLog_YYYYMMDD_HH_MM_SS_N.log or DMMLog_DDMMYYYY_HH_MM_SS_N.log
 */
export function extractDateFromFilename(filename: string): string | null {
  // Try YYYYMMDD format first
  const match1 = filename.match(/DMMLog_(\d{4})(\d{2})(\d{2})_/);
  if (match1) {
    return `${match1[1]}-${match1[2]}-${match1[3]}`;
  }

  // Try DDMMYYYY format
  const match2 = filename.match(/DMMLog_(\d{2})(\d{2})(\d{4})_/);
  if (match2) {
    return `${match2[3]}-${match2[2]}-${match2[1]}`;
  }

  return null;
}
