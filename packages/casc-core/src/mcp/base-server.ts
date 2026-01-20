/**
 * Base MCP Server
 *
 * Abstract class providing common functionality for all CASC MCP servers.
 * Handles server lifecycle, tool registration, and protocol compliance.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
  type CallToolResult,
} from '@modelcontextprotocol/sdk/types.js';
import { ToolRegistry, type ToolHandler } from './tool-registry.js';

export interface ServerConfig {
  name: string;
  version: string;
  layer: 'bronze' | 'silver' | 'gold';
  description?: string;
}

export abstract class BaseMcpServer {
  protected server: Server;
  protected config: ServerConfig;
  protected toolRegistry: ToolRegistry;
  private initialized = false;

  constructor(config: ServerConfig) {
    this.config = config;
    this.toolRegistry = new ToolRegistry();

    this.server = new Server(
      {
        name: config.name,
        version: config.version,
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.setupHandlers();
  }

  /**
   * Register tools specific to this server layer.
   * Must be implemented by subclasses.
   */
  protected abstract registerTools(): void;

  /**
   * Initialize any resources (storage, connections, etc).
   * Override in subclasses if needed.
   */
  protected async initialize(): Promise<void> {
    // Default: no initialization needed
  }

  /**
   * Cleanup resources on shutdown.
   * Override in subclasses if needed.
   */
  protected async shutdown(): Promise<void> {
    // Default: no cleanup needed
  }

  /**
   * Register a tool with the server.
   */
  protected registerTool(tool: Tool, handler: ToolHandler): void {
    this.toolRegistry.register(tool, handler);
  }

  /**
   * Set up MCP protocol handlers.
   */
  private setupHandlers(): void {
    // List available tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: this.toolRegistry.listTools(),
    }));

    // Handle tool calls
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      try {
        const result = await this.toolRegistry.call(name, args ?? {});
        return {
          content: [
            {
              type: 'text',
              text: typeof result === 'string' ? result : JSON.stringify(result, null, 2),
            },
          ],
        } satisfies CallToolResult;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        return {
          content: [{ type: 'text', text: `Error: ${message}` }],
          isError: true,
        } satisfies CallToolResult;
      }
    });
  }

  /**
   * Start the MCP server.
   */
  async start(): Promise<void> {
    if (!this.initialized) {
      // Register layer-specific tools
      this.registerTools();

      // Initialize resources
      await this.initialize();

      this.initialized = true;
    }

    // Connect via stdio transport
    const transport = new StdioServerTransport();
    await this.server.connect(transport);

    // Handle graceful shutdown
    process.on('SIGINT', async () => {
      await this.shutdown();
      process.exit(0);
    });

    process.on('SIGTERM', async () => {
      await this.shutdown();
      process.exit(0);
    });

    console.error(`[${this.config.name}] Server started (${this.config.layer} layer)`);
  }

  /**
   * Get server info for debugging/monitoring.
   */
  getInfo(): ServerConfig & { tools: string[] } {
    return {
      ...this.config,
      tools: this.toolRegistry.listTools().map((t) => t.name),
    };
  }
}
