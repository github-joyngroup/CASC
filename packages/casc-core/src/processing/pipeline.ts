/**
 * Processing Pipeline
 *
 * Framework for building data processing pipelines.
 * Used for Bronze layer ETL (raw → structured).
 */

/**
 * A stage in the processing pipeline.
 */
export interface PipelineStage<TInput, TOutput> {
  name: string;
  process(input: TInput): Promise<TOutput> | TOutput;
  onError?(error: Error, input: TInput): void;
}

/**
 * Pipeline configuration.
 */
export interface PipelineConfig {
  name: string;
  maxConcurrency?: number;
  batchSize?: number;
  batchTimeout?: number; // ms
  onError?: 'skip' | 'stop' | 'retry';
  maxRetries?: number;
  retryDelay?: number; // ms
}

/**
 * Pipeline execution result.
 */
export interface PipelineResult<T> {
  success: boolean;
  output?: T;
  errors: PipelineError[];
  stats: {
    inputCount: number;
    outputCount: number;
    errorCount: number;
    durationMs: number;
  };
}

export interface PipelineError {
  stage: string;
  error: Error;
  input?: unknown;
  timestamp: string;
}

/**
 * Generic processing pipeline.
 */
export class Pipeline<TInput, TOutput> {
  private stages: Array<PipelineStage<unknown, unknown>> = [];
  private config: PipelineConfig;

  constructor(config: PipelineConfig) {
    this.config = {
      maxConcurrency: 1,
      batchSize: 100,
      batchTimeout: 1000,
      onError: 'skip',
      maxRetries: 3,
      retryDelay: 100,
      ...config,
    };
  }

  /**
   * Add a stage to the pipeline.
   */
  addStage<TStageInput, TStageOutput>(
    stage: PipelineStage<TStageInput, TStageOutput>
  ): Pipeline<TInput, TOutput> {
    this.stages.push(stage as PipelineStage<unknown, unknown>);
    return this;
  }

  /**
   * Process a single item through all stages.
   */
  async processOne(input: TInput): Promise<PipelineResult<TOutput>> {
    const startTime = Date.now();
    const errors: PipelineError[] = [];
    let current: unknown = input;

    for (const stage of this.stages) {
      try {
        current = await this.executeStageWithRetry(stage, current);
      } catch (error) {
        const pipelineError: PipelineError = {
          stage: stage.name,
          error: error instanceof Error ? error : new Error(String(error)),
          input: current,
          timestamp: new Date().toISOString(),
        };
        errors.push(pipelineError);

        if (stage.onError) {
          stage.onError(pipelineError.error, current);
        }

        if (this.config.onError === 'stop') {
          return {
            success: false,
            errors,
            stats: {
              inputCount: 1,
              outputCount: 0,
              errorCount: errors.length,
              durationMs: Date.now() - startTime,
            },
          };
        }

        // Skip this item
        return {
          success: false,
          errors,
          stats: {
            inputCount: 1,
            outputCount: 0,
            errorCount: errors.length,
            durationMs: Date.now() - startTime,
          },
        };
      }
    }

    return {
      success: true,
      output: current as TOutput,
      errors,
      stats: {
        inputCount: 1,
        outputCount: 1,
        errorCount: 0,
        durationMs: Date.now() - startTime,
      },
    };
  }

  /**
   * Process multiple items through all stages.
   */
  async processMany(inputs: TInput[]): Promise<PipelineResult<TOutput[]>> {
    const startTime = Date.now();
    const results: TOutput[] = [];
    const errors: PipelineError[] = [];

    // Process in batches with concurrency control
    const batches = this.chunk(inputs, this.config.batchSize!);

    for (const batch of batches) {
      const batchResults = await this.processBatch(batch);
      results.push(...batchResults.outputs);
      errors.push(...batchResults.errors);
    }

    return {
      success: errors.length === 0,
      output: results,
      errors,
      stats: {
        inputCount: inputs.length,
        outputCount: results.length,
        errorCount: errors.length,
        durationMs: Date.now() - startTime,
      },
    };
  }

  /**
   * Process items as a stream (generator).
   */
  async *processStream(inputs: AsyncIterable<TInput>): AsyncGenerator<TOutput, void, unknown> {
    for await (const input of inputs) {
      const result = await this.processOne(input);
      if (result.success && result.output !== undefined) {
        yield result.output;
      }
    }
  }

  private async processBatch(
    batch: TInput[]
  ): Promise<{ outputs: TOutput[]; errors: PipelineError[] }> {
    const outputs: TOutput[] = [];
    const errors: PipelineError[] = [];

    // Process with concurrency limit
    const concurrency = this.config.maxConcurrency!;
    const chunks = this.chunk(batch, concurrency);

    for (const chunk of chunks) {
      const promises = chunk.map((input) => this.processOne(input));
      const results = await Promise.all(promises);

      for (const result of results) {
        if (result.success && result.output !== undefined) {
          outputs.push(result.output);
        }
        errors.push(...result.errors);
      }
    }

    return { outputs, errors };
  }

  private async executeStageWithRetry<T, U>(
    stage: PipelineStage<T, U>,
    input: T
  ): Promise<U> {
    let lastError: Error | undefined;
    let attempts = 0;

    while (attempts < this.config.maxRetries!) {
      try {
        return await stage.process(input);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        attempts++;

        if (attempts < this.config.maxRetries!) {
          await this.sleep(this.config.retryDelay! * attempts);
        }
      }
    }

    throw lastError;
  }

  private chunk<T>(array: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < array.length; i += size) {
      chunks.push(array.slice(i, i + size));
    }
    return chunks;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

/**
 * Create a simple transform stage.
 */
export function transformStage<TInput, TOutput>(
  name: string,
  transform: (input: TInput) => TOutput | Promise<TOutput>
): PipelineStage<TInput, TOutput> {
  return {
    name,
    process: transform,
  };
}

/**
 * Create a filter stage.
 */
export function filterStage<T>(
  name: string,
  predicate: (input: T) => boolean | Promise<boolean>
): PipelineStage<T, T | null> {
  return {
    name,
    async process(input: T): Promise<T | null> {
      const pass = await predicate(input);
      return pass ? input : null;
    },
  };
}
