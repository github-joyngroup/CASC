/**
 * Tool Registry
 *
 * Manages MCP tool registration, validation, and execution.
 * Provides a clean interface for defining and calling tools.
 */

import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { z, type ZodSchema } from 'zod';

export type ToolHandler<TInput = unknown, TOutput = unknown> = (
  input: TInput
) => Promise<TOutput> | TOutput;

interface RegisteredTool {
  definition: Tool;
  handler: ToolHandler;
  schema?: ZodSchema;
}

export class ToolRegistry {
  private tools = new Map<string, RegisteredTool>();

  /**
   * Register a tool with its handler.
   */
  register<TInput = unknown, TOutput = unknown>(
    tool: Tool,
    handler: ToolHandler<TInput, TOutput>,
    inputSchema?: ZodSchema<TInput>
  ): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool "${tool.name}" is already registered`);
    }

    this.tools.set(tool.name, {
      definition: tool,
      handler: handler as ToolHandler,
      schema: inputSchema,
    });
  }

  /**
   * Call a registered tool by name.
   */
  async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    const tool = this.tools.get(name);

    if (!tool) {
      throw new Error(`Tool "${name}" not found`);
    }

    // Validate input if schema provided
    let validatedArgs = args;
    if (tool.schema) {
      const result = tool.schema.safeParse(args);
      if (!result.success) {
        throw new Error(`Invalid arguments: ${result.error.message}`);
      }
      validatedArgs = result.data;
    }

    return tool.handler(validatedArgs);
  }

  /**
   * List all registered tools.
   */
  listTools(): Tool[] {
    return Array.from(this.tools.values()).map((t) => t.definition);
  }

  /**
   * Check if a tool is registered.
   */
  has(name: string): boolean {
    return this.tools.has(name);
  }

  /**
   * Get a tool definition by name.
   */
  get(name: string): Tool | undefined {
    return this.tools.get(name)?.definition;
  }

  /**
   * Remove a tool from the registry.
   */
  unregister(name: string): boolean {
    return this.tools.delete(name);
  }

  /**
   * Clear all registered tools.
   */
  clear(): void {
    this.tools.clear();
  }
}

/**
 * Helper to create a tool definition with type safety.
 */
export function defineTool<TInput extends z.ZodRawShape>(config: {
  name: string;
  description: string;
  inputSchema: z.ZodObject<TInput>;
}): Tool {
  return {
    name: config.name,
    description: config.description,
    inputSchema: {
      type: 'object',
      properties: Object.fromEntries(
        Object.entries(config.inputSchema.shape).map(([key, schema]) => [
          key,
          zodToJsonSchema(schema as z.ZodTypeAny),
        ])
      ),
      required: Object.entries(config.inputSchema.shape)
        .filter(([, schema]) => !(schema as z.ZodTypeAny).isOptional())
        .map(([key]) => key),
    },
  };
}

/**
 * Convert Zod schema to JSON Schema (simplified).
 */
function zodToJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  const typeName = schema._def.typeName;

  switch (typeName) {
    case 'ZodString':
      return { type: 'string' };
    case 'ZodNumber':
      return { type: 'number' };
    case 'ZodBoolean':
      return { type: 'boolean' };
    case 'ZodArray':
      return {
        type: 'array',
        items: zodToJsonSchema(schema._def.type),
      };
    case 'ZodObject':
      return {
        type: 'object',
        properties: Object.fromEntries(
          Object.entries(schema._def.shape()).map(([key, val]) => [
            key,
            zodToJsonSchema(val as z.ZodTypeAny),
          ])
        ),
      };
    case 'ZodOptional':
      return zodToJsonSchema(schema._def.innerType);
    case 'ZodEnum':
      return {
        type: 'string',
        enum: schema._def.values,
      };
    default:
      return { type: 'string' }; // Fallback
  }
}
