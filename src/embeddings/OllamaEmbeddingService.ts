import axios from 'axios';
import { EmbeddingService, type EmbeddingModelInfo } from './EmbeddingService.js';
import { logger } from '../utils/logger.js';

/**
 * Configuration for Ollama embedding service
 */
export interface OllamaEmbeddingConfig {
  /**
   * Ollama API endpoint
   */
  apiEndpoint?: string;

  /**
   * Model name to use (e.g., 'nomic-embed-text:latest')
   */
  model?: string;

  /**
   * Optional timeout in milliseconds
   */
  timeout?: number;

  /**
   * Optional keep alive duration
   */
  keepAlive?: string;
}

/**
 * Ollama API response structure
 */
interface OllamaEmbeddingResponse {
  embedding: number[];
  model: string;
  created_at?: string;
  total_duration?: number;
  load_duration?: number;
  eval_count?: number;
}

/**
 * Model dimension mapping for known Ollama models
 */
const MODEL_DIMENSIONS: Record<string, number> = {
  'nomic-embed-text:latest': 768,
  'nomic-embed-text': 768,
  'bge-large:latest': 1024,
  'bge-large': 1024,
  'granite-embedding:latest': 768,
  'granite-embedding:278m': 768,
  'all-minilm:latest': 384,
  'all-minilm': 384,
  'mxbai-embed-large:latest': 1024,
  'mxbai-embed-large': 1024,
};

/**
 * Service implementation for Ollama's embedding API
 */
export class OllamaEmbeddingService extends EmbeddingService {
  private apiEndpoint: string;
  private model: string;
  private timeout: number;
  private keepAlive: string;
  private dimensions: number;

  constructor(config: OllamaEmbeddingConfig = {}) {
    super();

    this.apiEndpoint = config.apiEndpoint || 'http://localhost:11434';
    this.model = config.model || 'nomic-embed-text:latest';
    this.timeout = config.timeout || 30000;
    this.keepAlive = config.keepAlive || '5m';

    // Remove trailing slash from endpoint
    this.apiEndpoint = this.apiEndpoint.replace(/\/$/, '');

    // Get dimensions for known models, default to 768
    const modelBase = this.model.split(':')[0];
    this.dimensions = MODEL_DIMENSIONS[this.model] || MODEL_DIMENSIONS[modelBase] || 768;

    logger.info('Initialized Ollama embedding service', {
      endpoint: this.apiEndpoint,
      model: this.model,
      dimensions: this.dimensions
    });
  }

  override async generateEmbedding(text: string): Promise<number[]> {
    logger.debug('Generating Ollama embedding', {
      text: text.substring(0, 50) + '...',
      model: this.model
    });

    try {
      const response = await axios.post<OllamaEmbeddingResponse>(
        `${this.apiEndpoint}/api/embeddings`,
        {
          model: this.model,
          prompt: text,
          keep_alive: this.keepAlive
        },
        {
          headers: {
            'Content-Type': 'application/json',
          },
          timeout: this.timeout
        }
      );

      if (!response.data || !response.data.embedding) {
        throw new Error('Invalid response from Ollama API - missing embedding');
      }

      const embedding = response.data.embedding;

      if (!Array.isArray(embedding) || embedding.length === 0) {
        throw new Error('Invalid embedding returned from Ollama API');
      }

      // Update dimensions if different from expected
      if (embedding.length !== this.dimensions) {
        logger.warn(`Model ${this.model} returned ${embedding.length} dimensions, expected ${this.dimensions}`);
        this.dimensions = embedding.length;
      }

      logger.debug('Generated Ollama embedding', {
        length: embedding.length,
        model: response.data.model,
        duration: response.data.total_duration ? `${(response.data.total_duration / 1e6).toFixed(2)}ms` : 'unknown'
      });

      // Normalize the embedding
      this._normalizeVector(embedding);

      return embedding;
    } catch (error: unknown) {
      const axiosError = error as any;
      
      if (axiosError.code === 'ECONNREFUSED') {
        throw new Error(`Cannot connect to Ollama at ${this.apiEndpoint}. Make sure Ollama is running.`);
      }
      
      if (axiosError.response) {
        const status = axiosError.response.status;
        const message = axiosError.response.data?.error || axiosError.response.data?.message || 'Unknown error';
        
        if (status === 404) {
          throw new Error(`Model ${this.model} not found. Pull it with: ollama pull ${this.model}`);
        }
        
        throw new Error(`Ollama API error (${status}): ${message}`);
      }
      
      throw new Error(`Failed to generate Ollama embedding: ${this._getErrorMessage(error)}`);
    }
  }

  override async generateEmbeddings(texts: string[]): Promise<number[][]> {
    logger.debug('Generating batch Ollama embeddings', {
      count: texts.length,
      model: this.model
    });

    // Ollama doesn't support batch embeddings natively, so we'll process in parallel
    // but with a reasonable concurrency limit to avoid overwhelming the server
    const batchSize = 5;
    const results: number[][] = [];

    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const batchPromises = batch.map(text => this.generateEmbedding(text));
      
      try {
        const batchResults = await Promise.all(batchPromises);
        results.push(...batchResults);
      } catch (error) {
        logger.error(`Batch ${Math.floor(i / batchSize)} failed`, error);
        throw error;
      }
    }

    return results;
  }

  override getModelInfo(): EmbeddingModelInfo {
    return {
      name: this.model,
      dimensions: this.dimensions,
      version: '1.0.0'
    };
  }

  /**
   * Check if the model is available in Ollama
   */
  async checkModelAvailability(): Promise<boolean> {
    try {
      const response = await axios.get(`${this.apiEndpoint}/api/tags`, {
        timeout: 5000
      });

      const models = response.data?.models || [];
      return models.some((m: any) => m.name === this.model);
    } catch (error) {
      logger.error('Failed to check model availability', error);
      return false;
    }
  }

  /**
   * Pull a model if it's not available
   */
  async pullModel(): Promise<void> {
    logger.info(`Pulling model ${this.model}...`);

    try {
      const response = await axios.post(
        `${this.apiEndpoint}/api/pull`,
        {
          name: this.model,
          stream: false
        },
        {
          timeout: 600000 // 10 minutes for model download
        }
      );

      logger.info(`Model ${this.model} pulled successfully`);
    } catch (error) {
      throw new Error(`Failed to pull model ${this.model}: ${this._getErrorMessage(error)}`);
    }
  }

  /**
   * Get available models from Ollama
   */
  async getAvailableModels(): Promise<string[]> {
    try {
      const response = await axios.get(`${this.apiEndpoint}/api/tags`, {
        timeout: 5000
      });

      const models = response.data?.models || [];
      
      // Filter for embedding models based on known patterns
      const embeddingModels = models
        .map((m: any) => m.name)
        .filter((name: string) => 
          name.includes('embed') || 
          name.includes('bge') || 
          name.includes('granite-embedding') ||
          name.includes('minilm') ||
          name.includes('all-MiniLM')
        );

      return embeddingModels;
    } catch (error) {
      logger.error('Failed to get available models', error);
      return [];
    }
  }

  private _normalizeVector(vector: number[]): void {
    let magnitude = 0;
    for (let i = 0; i < vector.length; i++) {
      magnitude += vector[i] * vector[i];
    }
    magnitude = Math.sqrt(magnitude);

    if (magnitude > 0) {
      for (let i = 0; i < vector.length; i++) {
        vector[i] /= magnitude;
      }
    }
  }

  private _getErrorMessage(error: unknown): string {
    if (error instanceof Error) {
      return error.message;
    }
    return String(error);
  }
}