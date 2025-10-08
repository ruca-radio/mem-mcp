import axios from 'axios';
import { EmbeddingService, type EmbeddingModelInfo } from './EmbeddingService.js';
import { logger } from '../utils/logger.js';

/**
 * Configuration for Cohere embedding service
 */
export interface CohereEmbeddingConfig {
  /**
   * Cohere API key
   */
  apiKey: string;

  /**
   * Optional model name to use
   */
  model?: string;

  /**
   * Input type for embeddings
   */
  inputType?: 'search_document' | 'search_query' | 'classification' | 'clustering';

  /**
   * Optional API endpoint
   */
  apiEndpoint?: string;
}

/**
 * Cohere API response structure
 */
interface CohereEmbeddingResponse {
  embeddings: number[][];
  model: string;
  meta?: {
    api_version: {
      version: string;
    };
  };
}

/**
 * Service implementation for Cohere's embedding API
 */
export class CohereEmbeddingService extends EmbeddingService {
  private apiKey: string;
  private model: string;
  private inputType: string;
  private apiEndpoint: string;
  private dimensions: number;

  constructor(config: CohereEmbeddingConfig) {
    super();

    if (!config.apiKey && !process.env.COHERE_API_KEY) {
      throw new Error('API key is required for Cohere embedding service');
    }

    this.apiKey = config.apiKey || process.env.COHERE_API_KEY || '';
    this.model = config.model || 'embed-english-v3.0';
    this.inputType = config.inputType || 'search_document';
    this.apiEndpoint = config.apiEndpoint || 'https://api.cohere.ai/v1/embed';
    
    // Dimensions based on model
    this.dimensions = this.model.includes('v3') ? 1024 : 4096;
  }

  override async generateEmbedding(text: string): Promise<number[]> {
    logger.debug('Generating Cohere embedding', {
      text: text.substring(0, 50) + '...',
      model: this.model,
      inputType: this.inputType
    });

    try {
      const response = await axios.post<CohereEmbeddingResponse>(
        this.apiEndpoint,
        {
          texts: [text],
          model: this.model,
          input_type: this.inputType,
          truncate: 'END' // Truncate from end if text is too long
        },
        {
          headers: {
            'Authorization': `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          timeout: 10000
        }
      );

      if (!response.data || !response.data.embeddings || !response.data.embeddings[0]) {
        throw new Error('Invalid response from Cohere API');
      }

      const embedding = response.data.embeddings[0];

      // Log token usage if available
      if (process.env.DEBUG === 'true' && response.data.meta) {
        logger.debug('Cohere API version', { version: response.data.meta.api_version.version });
      }

      // Normalize the embedding
      this._normalizeVector(embedding);

      return embedding;
    } catch (error: unknown) {
      const axiosError = error as any;
      if (axiosError.response) {
        const status = axiosError.response.status;
        const message = axiosError.response.data?.message || 'Unknown error';
        
        if (status === 401) {
          throw new Error('Cohere API authentication failed - check API key');
        } else if (status === 429) {
          throw new Error('Cohere API rate limit exceeded');
        }
        
        throw new Error(`Cohere API error (${status}): ${message}`);
      }
      
      throw new Error(`Failed to generate Cohere embedding: ${this._getErrorMessage(error)}`);
    }
  }

  override async generateEmbeddings(texts: string[]): Promise<number[][]> {
    logger.debug('Generating batch Cohere embeddings', {
      count: texts.length,
      model: this.model
    });

    try {
      // Cohere supports up to 96 texts per request
      const maxBatchSize = 96;
      const allEmbeddings: number[][] = [];

      for (let i = 0; i < texts.length; i += maxBatchSize) {
        const batch = texts.slice(i, i + maxBatchSize);
        
        const response = await axios.post<CohereEmbeddingResponse>(
          this.apiEndpoint,
          {
            texts: batch,
            model: this.model,
            input_type: this.inputType,
            truncate: 'END'
          },
          {
            headers: {
              'Authorization': `Bearer ${this.apiKey}`,
              'Content-Type': 'application/json',
              'Accept': 'application/json'
            },
            timeout: 30000
          }
        );

        if (!response.data || !response.data.embeddings) {
          throw new Error('Invalid response from Cohere API');
        }

        // Normalize each embedding
        response.data.embeddings.forEach(embedding => {
          this._normalizeVector(embedding);
        });

        allEmbeddings.push(...response.data.embeddings);
      }

      return allEmbeddings;
    } catch (error) {
      const errorMessage = this._getErrorMessage(error);
      logger.error('Failed to generate batch embeddings', { error: errorMessage });
      throw new Error(`Cohere batch embedding error: ${errorMessage}`);
    }
  }

  override getModelInfo(): EmbeddingModelInfo {
    return {
      name: this.model,
      dimensions: this.dimensions,
      version: '1.0.0'
    };
  }

  /**
   * Set the input type for subsequent embeddings
   */
  setInputType(inputType: CohereEmbeddingConfig['inputType']): void {
    this.inputType = inputType || 'search_document';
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