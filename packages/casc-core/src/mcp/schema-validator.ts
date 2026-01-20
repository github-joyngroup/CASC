/**
 * Schema Validator
 *
 * Validates data against JSON schemas using Zod.
 * Provides type-safe validation for Bronze, Silver, and Gold layer data.
 */

import { z, type ZodSchema, type ZodError } from 'zod';

export interface ValidationResult<T> {
  success: boolean;
  data?: T;
  errors?: ValidationError[];
}

export interface ValidationError {
  path: string;
  message: string;
  code: string;
}

export class SchemaValidator {
  private schemas = new Map<string, ZodSchema>();

  /**
   * Register a schema for later use.
   */
  register<T>(name: string, schema: ZodSchema<T>): void {
    this.schemas.set(name, schema);
  }

  /**
   * Validate data against a registered schema.
   */
  validate<T>(schemaName: string, data: unknown): ValidationResult<T> {
    const schema = this.schemas.get(schemaName);
    if (!schema) {
      return {
        success: false,
        errors: [{ path: '', message: `Schema "${schemaName}" not found`, code: 'SCHEMA_NOT_FOUND' }],
      };
    }

    return this.validateWithSchema(schema as ZodSchema<T>, data);
  }

  /**
   * Validate data against a schema directly.
   */
  validateWithSchema<T>(schema: ZodSchema<T>, data: unknown): ValidationResult<T> {
    const result = schema.safeParse(data);

    if (result.success) {
      return { success: true, data: result.data };
    }

    return {
      success: false,
      errors: this.formatErrors(result.error),
    };
  }

  /**
   * Format Zod errors into a cleaner structure.
   */
  private formatErrors(error: ZodError): ValidationError[] {
    return error.errors.map((e) => ({
      path: e.path.join('.'),
      message: e.message,
      code: e.code,
    }));
  }

  /**
   * Check if a schema is registered.
   */
  has(name: string): boolean {
    return this.schemas.has(name);
  }

  /**
   * List all registered schema names.
   */
  list(): string[] {
    return Array.from(this.schemas.keys());
  }
}

// Pre-built validators for common use cases

export const Validators = {
  /**
   * Validate that a value is a non-empty string.
   */
  nonEmptyString: z.string().min(1, 'String cannot be empty'),

  /**
   * Validate an ISO 8601 timestamp.
   */
  isoTimestamp: z.string().datetime({ message: 'Invalid ISO 8601 timestamp' }),

  /**
   * Validate a positive integer.
   */
  positiveInt: z.number().int().positive(),

  /**
   * Validate a UUID.
   */
  uuid: z.string().uuid(),

  /**
   * Validate log level.
   */
  logLevel: z.enum(['debug', 'info', 'warn', 'error', 'fatal']),
};
