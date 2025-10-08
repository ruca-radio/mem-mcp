import { EmbeddingService, type EmbeddingModelInfo } from './EmbeddingService.js';
import { logger } from '../utils/logger.js';
import crypto from 'crypto';

export interface ProviderConfig {
  /**
   * Unique identifier for the provider
   */
  id: string;
  
  /**
   * The embedding service instance
   */
  service: EmbeddingService;
  
  /**
   * Priority for fallback (higher = preferred)
   */
  priority?: number;
  
  /**
   * Whether this provider is active
   */
  active?: boolean;
  
  /**
   * Model info override (for backward compatibility)
   */
  modelInfoOverride?: Partial<EmbeddingModelInfo>;
}

export interface EmbeddingMetadata {
  /**
   * Provider ID that generated this embedding
   */
  providerId: string;
  
  /**
   * Model name used
   */
  modelName: string;
  
  /**
   * Model version
   */
  modelVersion: string;
  
  /**
   * Embedding dimensions
   */
  dimensions: number;
  
  /**
   * Timestamp when generated
   */
  generatedAt: number;
  
  /**
   * Hash of the original text (for caching)
   */
  textHash: string;
}

/**
 * Multi-provider embedding service with fallback and compatibility support
 */
export class MultiProviderEmbeddingService extends EmbeddingService {
  private providers: Map<string, ProviderConfig> = new Map();
  private primaryProviderId: string | null = null;
  private embeddingCache: Map<string, { embedding: number[]; metadata: EmbeddingMetadata }> = new Map();
  private maxCacheSize: number = 10000;

  /**
   * Add a provider to the service
   */
  addProvider(config: ProviderConfig): void {
    const { id, service, priority = 0, active = true } = config;
    
    this.providers.set(id, {
      id,
      service,
      priority,
      active,
      modelInfoOverride: config.modelInfoOverride
    });

    // Set as primary if it's the first or has highest priority
    if (!this.primaryProviderId || this.shouldBePrimary(config)) {
      this.primaryProviderId = id;
    }

    logger.info(`Added embedding provider: ${id}`, {
      modelInfo: service.getModelInfo(),
      priority,
      active
    });
  }

  /**
   * Remove a provider
   */
  removeProvider(id: string): boolean {
    const removed = this.providers.delete(id);
    
    if (removed && this.primaryProviderId === id) {
      // Select new primary provider
      this.selectPrimaryProvider();
    }
    
    return removed;
  }

  /**
   * Get active providers sorted by priority
   */
  private getActiveProviders(): ProviderConfig[] {
    return Array.from(this.providers.values())
      .filter(p => p.active)
      .sort((a, b) => (b.priority || 0) - (a.priority || 0));
  }

  /**
   * Select primary provider based on priority
   */
  private selectPrimaryProvider(): void {
    const activeProviders = this.getActiveProviders();
    this.primaryProviderId = activeProviders.length > 0 ? activeProviders[0].id : null;
  }

  /**
   * Check if a provider should be primary
   */
  private shouldBePrimary(config: ProviderConfig): boolean {
    if (!this.primaryProviderId) return true;
    
    const currentPrimary = this.providers.get(this.primaryProviderId);
    if (!currentPrimary || !currentPrimary.active) return true;
    
    return (config.priority || 0) > (currentPrimary.priority || 0);
  }

  /**
   * Generate embedding with fallback support
   */
  override async generateEmbedding(text: string): Promise<number[]> {
    const textHash = this.hashText(text);
    
    // Check cache first
    const cached = this.embeddingCache.get(textHash);
    if (cached) {
      logger.debug('Returning cached embedding', { 
        providerId: cached.metadata.providerId,
        modelName: cached.metadata.modelName 
      });
      return cached.embedding;
    }

    const activeProviders = this.getActiveProviders();
    
    if (activeProviders.length === 0) {
      throw new Error('No active embedding providers available');
    }

    let lastError: Error | null = null;

    // Try each provider in priority order
    for (const provider of activeProviders) {
      try {
        logger.debug(`Trying embedding provider: ${provider.id}`);
        
        const embedding = await provider.service.generateEmbedding(text);
        const modelInfo = provider.service.getModelInfo();
        
        // Create metadata
        const metadata: EmbeddingMetadata = {
          providerId: provider.id,
          modelName: modelInfo.name,
          modelVersion: modelInfo.version || 'unknown',
          dimensions: embedding.length,
          generatedAt: Date.now(),
          textHash
        };

        // Cache the result
        this.cacheEmbedding(textHash, embedding, metadata);
        
        logger.debug(`Successfully generated embedding with provider: ${provider.id}`);
        return embedding;
        
      } catch (error) {
        lastError = error as Error;
        logger.warn(`Provider ${provider.id} failed`, { error: lastError.message });
        
        // Continue to next provider
      }
    }

    throw new Error(`All embedding providers failed. Last error: ${lastError?.message}`);
  }

  /**
   * Generate multiple embeddings (batch processing)
   */
  override async generateEmbeddings(texts: string[]): Promise<number[][]> {
    const activeProviders = this.getActiveProviders();
    
    if (activeProviders.length === 0) {
      throw new Error('No active embedding providers available');
    }

    // Check which texts are already cached
    const uncachedTexts: string[] = [];
    const cachedResults: Map<number, number[]> = new Map();
    
    texts.forEach((text, index) => {
      const textHash = this.hashText(text);
      const cached = this.embeddingCache.get(textHash);
      
      if (cached) {
        cachedResults.set(index, cached.embedding);
      } else {
        uncachedTexts.push(text);
      }
    });

    if (uncachedTexts.length === 0) {
      // All texts were cached
      return texts.map((_, index) => cachedResults.get(index)!);
    }

    // Try batch processing with each provider
    for (const provider of activeProviders) {
      try {
        // Check if provider supports batch processing
        if ('generateEmbeddings' in provider.service) {
          const embeddings = await (provider.service as any).generateEmbeddings(uncachedTexts);
          const modelInfo = provider.service.getModelInfo();
          
          // Cache the new embeddings
          uncachedTexts.forEach((text, idx) => {
            const textHash = this.hashText(text);
            const metadata: EmbeddingMetadata = {
              providerId: provider.id,
              modelName: modelInfo.name,
              modelVersion: modelInfo.version || 'unknown',
              dimensions: embeddings[idx].length,
              generatedAt: Date.now(),
              textHash
            };
            
            this.cacheEmbedding(textHash, embeddings[idx], metadata);
          });

          // Combine cached and new results in correct order
          let uncachedIndex = 0;
          return texts.map((text, index) => {
            if (cachedResults.has(index)) {
              return cachedResults.get(index)!;
            } else {
              return embeddings[uncachedIndex++];
            }
          });
        }
      } catch (error) {
        logger.warn(`Batch processing failed for provider ${provider.id}`, { error });
      }
    }

    // Fall back to individual processing
    logger.info('Falling back to individual embedding generation');
    const promises = texts.map(text => this.generateEmbedding(text));
    return Promise.all(promises);
  }

  /**
   * Get model info from primary provider
   */
  override getModelInfo(): EmbeddingModelInfo {
    if (!this.primaryProviderId) {
      return {
        name: 'multi-provider',
        dimensions: 0,
        version: '1.0.0'
      };
    }

    const primary = this.providers.get(this.primaryProviderId);
    if (!primary) {
      throw new Error('Primary provider not found');
    }

    const baseInfo = primary.service.getModelInfo();
    
    // Apply any overrides
    if (primary.modelInfoOverride) {
      return {
        ...baseInfo,
        ...primary.modelInfoOverride
      };
    }

    return baseInfo;
  }

  /**
   * Get embedding with metadata (for backward compatibility checks)
   */
  async generateEmbeddingWithMetadata(text: string): Promise<{
    embedding: number[];
    metadata: EmbeddingMetadata;
  }> {
    const embedding = await this.generateEmbedding(text);
    const textHash = this.hashText(text);
    const cached = this.embeddingCache.get(textHash);
    
    if (!cached) {
      throw new Error('Embedding not found in cache after generation');
    }

    return cached;
  }

  /**
   * Verify if an embedding is compatible with current providers
   */
  isEmbeddingCompatible(metadata: EmbeddingMetadata): boolean {
    const activeProviders = this.getActiveProviders();
    
    // Check if any active provider can handle these dimensions
    return activeProviders.some(provider => {
      const modelInfo = provider.service.getModelInfo();
      return modelInfo.dimensions === metadata.dimensions;
    });
  }

  /**
   * Convert embedding between different dimensions if possible
   */
  async convertEmbedding(
    embedding: number[],
    fromDimensions: number,
    toDimensions: number
  ): Promise<number[] | null> {
    // Simple dimension reduction/expansion strategies
    if (fromDimensions === toDimensions) {
      return embedding;
    }

    if (toDimensions < fromDimensions) {
      // Truncate to smaller dimensions
      logger.warn(`Truncating embedding from ${fromDimensions} to ${toDimensions} dimensions`);
      return embedding.slice(0, toDimensions);
    }

    // For expansion, we would need more sophisticated methods
    logger.error(`Cannot expand embedding from ${fromDimensions} to ${toDimensions} dimensions`);
    return null;
  }

  /**
   * Hash text for caching
   */
  private hashText(text: string): string {
    return crypto.createHash('sha256').update(text).digest('hex');
  }

  /**
   * Cache embedding with LRU eviction
   */
  private cacheEmbedding(
    textHash: string,
    embedding: number[],
    metadata: EmbeddingMetadata
  ): void {
    // Simple LRU: remove oldest entries if cache is full
    if (this.embeddingCache.size >= this.maxCacheSize) {
      const firstKey = this.embeddingCache.keys().next().value;
      if (firstKey) {
        this.embeddingCache.delete(firstKey);
      }
    }

    this.embeddingCache.set(textHash, { embedding, metadata });
  }

  /**
   * Clear the embedding cache
   */
  clearCache(): void {
    this.embeddingCache.clear();
    logger.info('Embedding cache cleared');
  }

  /**
   * Get cache statistics
   */
  getCacheStats(): {
    size: number;
    maxSize: number;
    hitRate: number;
  } {
    // This would need hit/miss tracking for accurate hit rate
    return {
      size: this.embeddingCache.size,
      maxSize: this.maxCacheSize,
      hitRate: 0 // Would need to track this
    };
  }
}