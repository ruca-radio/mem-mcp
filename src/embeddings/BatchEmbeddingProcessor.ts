import { logger } from '../utils/logger.js';
import type { EmbeddingService } from './EmbeddingService.js';
import pLimit from 'p-limit';

export interface BatchProcessingOptions {
  /**
   * Maximum number of concurrent embedding requests
   */
  concurrency?: number;
  
  /**
   * Maximum batch size for bulk processing
   */
  batchSize?: number;
  
  /**
   * Retry failed embeddings
   */
  retryAttempts?: number;
  
  /**
   * Delay between retries in milliseconds
   */
  retryDelay?: number;
  
  /**
   * Progress callback
   */
  onProgress?: (processed: number, total: number) => void;
}

export interface BatchResult<T> {
  successful: T[];
  failed: Array<{
    input: string;
    error: Error;
  }>;
  totalProcessed: number;
  totalTime: number;
}

/**
 * Handles efficient batch processing of embeddings with concurrency control
 */
export class BatchEmbeddingProcessor {
  private embeddingService: EmbeddingService;
  private defaultOptions: Required<BatchProcessingOptions> = {
    concurrency: 5,
    batchSize: 100,
    retryAttempts: 3,
    retryDelay: 1000,
    onProgress: () => {},
  };

  constructor(embeddingService: EmbeddingService) {
    this.embeddingService = embeddingService;
  }

  /**
   * Process multiple texts in batches with concurrency control
   */
  async processBatch(
    texts: string[],
    options: BatchProcessingOptions = {}
  ): Promise<BatchResult<{ text: string; embedding: number[] }>> {
    const opts = { ...this.defaultOptions, ...options };
    const startTime = Date.now();
    
    logger.info(`Starting batch embedding processing for ${texts.length} texts`, {
      concurrency: opts.concurrency,
      batchSize: opts.batchSize
    });

    const successful: Array<{ text: string; embedding: number[] }> = [];
    const failed: Array<{ input: string; error: Error }> = [];

    // Create batches
    const batches: string[][] = [];
    for (let i = 0; i < texts.length; i += opts.batchSize) {
      batches.push(texts.slice(i, i + opts.batchSize));
    }

    // Create concurrency limiter
    const limit = pLimit(opts.concurrency);

    // Process batches with concurrency control
    const batchPromises = batches.map((batch, batchIndex) =>
      limit(async () => {
        try {
          // Try bulk processing if available
          if ('generateEmbeddings' in this.embeddingService) {
            const embeddings = await this.retryOperation(
              () => (this.embeddingService as any).generateEmbeddings(batch),
              opts.retryAttempts,
              opts.retryDelay
            ) as number[][];
            
            batch.forEach((text, idx) => {
              successful.push({ text, embedding: embeddings[idx] });
            });
          } else {
            // Fall back to individual processing
            const embeddingPromises = batch.map(text =>
              this.processIndividualWithRetry(text, opts)
            );
            
            const results = await Promise.allSettled(embeddingPromises);
            
            results.forEach((result, idx) => {
              if (result.status === 'fulfilled') {
                successful.push(result.value);
              } else {
                failed.push({
                  input: batch[idx],
                  error: result.reason
                });
              }
            });
          }

          // Report progress
          const processed = (batchIndex + 1) * opts.batchSize;
          opts.onProgress(Math.min(processed, texts.length), texts.length);
          
        } catch (error) {
          // If batch fails, try individual processing
          logger.warn(`Batch ${batchIndex} failed, falling back to individual processing`, error);
          
          const individualResults = await Promise.allSettled(
            batch.map(text => this.processIndividualWithRetry(text, opts))
          );
          
          individualResults.forEach((result, idx) => {
            if (result.status === 'fulfilled') {
              successful.push(result.value);
            } else {
              failed.push({
                input: batch[idx],
                error: result.reason
              });
            }
          });
        }
      })
    );

    await Promise.all(batchPromises);

    const totalTime = Date.now() - startTime;
    
    logger.info(`Batch embedding processing completed`, {
      successful: successful.length,
      failed: failed.length,
      totalTime: `${totalTime}ms`,
      averageTime: `${(totalTime / texts.length).toFixed(2)}ms per text`
    });

    return {
      successful,
      failed,
      totalProcessed: texts.length,
      totalTime
    };
  }

  /**
   * Process individual text with retry logic
   */
  private async processIndividualWithRetry(
    text: string,
    options: Required<BatchProcessingOptions>
  ): Promise<{ text: string; embedding: number[] }> {
    const embedding = await this.retryOperation(
      () => this.embeddingService.generateEmbedding(text),
      options.retryAttempts,
      options.retryDelay
    );
    
    return { text, embedding };
  }

  /**
   * Retry an operation with exponential backoff
   */
  private async retryOperation<T>(
    operation: () => Promise<T>,
    maxAttempts: number,
    baseDelay: number
  ): Promise<T> {
    let lastError: Error;
    
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await operation();
      } catch (error) {
        lastError = error as Error;
        
        if (attempt < maxAttempts) {
          const delay = baseDelay * Math.pow(2, attempt - 1);
          logger.debug(`Retry attempt ${attempt} after ${delay}ms`, { error: lastError.message });
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }
    
    throw lastError!;
  }

  /**
   * Process entities with their observations in parallel
   */
  async processEntitiesWithObservations(
    entities: Array<{ name: string; observations: string[] }>,
    options: BatchProcessingOptions = {}
  ): Promise<BatchResult<{ entityName: string; embedding: number[] }>> {
    // Combine entity name with observations for richer embeddings
    const textsWithMetadata = entities.map(entity => ({
      entityName: entity.name,
      text: this.combineEntityData(entity.name, entity.observations)
    }));

    const texts = textsWithMetadata.map(item => item.text);
    const result = await this.processBatch(texts, options);

    // Map back to entity names
    const entityResults: Array<{ entityName: string; embedding: number[] }> = [];
    
    result.successful.forEach((item, idx) => {
      const metadata = textsWithMetadata.find(m => m.text === item.text);
      if (metadata) {
        entityResults.push({
          entityName: metadata.entityName,
          embedding: item.embedding
        });
      }
    });

    return {
      successful: entityResults,
      failed: result.failed,
      totalProcessed: result.totalProcessed,
      totalTime: result.totalTime
    };
  }

  /**
   * Combine entity name and observations into a single text for embedding
   */
  private combineEntityData(name: string, observations: string[]): string {
    const observationsText = observations.join(' ');
    return `Entity: ${name}. ${observationsText}`.trim();
  }
}