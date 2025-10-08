import axios from 'axios';
import { EmbeddingService, type EmbeddingModelInfo } from './EmbeddingService.js';
import { logger } from '../utils/logger.js';

/**
 * Configuration for Anthropic embedding service
 */
export interface AnthropicEmbeddingConfig {
  /**
   * Anthropic API key
   */
  apiKey: string;

  /**
   * Optional model name to use
   */
  model?: string;

  /**
   * Optional API endpoint override
   */
  apiEndpoint?: string;

  /**
   * Optional dimensions
   */
  dimensions?: number;
}

/**
 * Service implementation for Anthropic's embedding API
 * Note: This is a placeholder - Anthropic doesn't currently offer embeddings
 * but this shows how to add new providers
 */
export class AnthropicEmbeddingService extends EmbeddingService {
  private apiKey: string;
  private model: string;
  private dimensions: number;
  private apiEndpoint: string;

  constructor(config: AnthropicEmbeddingConfig) {
    super();

    if (!config.apiKey) {
      throw new Error('API key is required for Anthropic embedding service');
    }

    this.apiKey = config.apiKey;
    this.model = config.model || 'claude-embed-1';
    this.dimensions = config.dimensions || 1024;
    this.apiEndpoint = config.apiEndpoint || 'https://api.anthropic.com/v1/embeddings';
  }

  override async generateEmbedding(text: string): Promise<number[]> {
    logger.debug('Generating Anthropic embedding', {
      text: text.substring(0, 50) + '...',
      model: this.model
    });

    try {
      const response = await axios.post(
        this.apiEndpoint,
        {
          model: this.model,
          input: text
        },
        {
          headers: {
            'x-api-key': this.apiKey,
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json'
          },
          timeout: 10000
        }
      );

      const embedding = response.data.embedding;
      
      if (!embedding || !Array.isArray(embedding)) {
        throw new Error('Invalid response from Anthropic API');
      }

      // Normalize the embedding
      this._normalizeVector(embedding);

      return embedding;
    } catch (error: unknown) {
      const errorMessage = this._getErrorMessage(error);
      logger.error('Failed to generate Anthropic embedding', { error: errorMessage });
      throw new Error(`Anthropic embedding error: ${errorMessage}`);
    }
  }

  override async generateEmbeddings(texts: string[]): Promise<number[][]> {
    // Anthropic API might support batch processing
    try {
      const response = await axios.post(
        this.apiEndpoint,
        {
          model: this.model,
          input: texts
        },
        {
          headers: {
            'x-api-key': this.apiKey,
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json'
          },
          timeout: 30000
        }
      );

      const embeddings = response.data.embeddings;
      
      // Normalize each embedding
      embeddings.forEach((embedding: number[]) => {
        this._normalizeVector(embedding);
      });

      return embeddings;
    } catch (error) {
      // Fall back to individual processing
      logger.warn('Batch processing failed, falling back to individual requests');
      return Promise.all(texts.map(text => this.generateEmbedding(text)));
    }
  }

  override getModelInfo(): EmbeddingModelInfo {
    return {
      name: this.model,
      dimensions: this.dimensions,
      version: '1.0.0'
    };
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