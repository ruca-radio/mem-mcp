import axios from 'axios';
import { EmbeddingService, type EmbeddingModelInfo } from './EmbeddingService.js';
import { logger } from '../utils/logger.js';

/**
 * Configuration for HuggingFace embedding service
 */
export interface HuggingFaceEmbeddingConfig {
  /**
   * HuggingFace API key
   */
  apiKey: string;

  /**
   * Model ID from HuggingFace (e.g., 'sentence-transformers/all-MiniLM-L6-v2')
   */
  model?: string;

  /**
   * API endpoint (default: HuggingFace Inference API)
   */
  apiEndpoint?: string;

  /**
   * Wait for model if it's loading (default: true)
   */
  waitForModel?: boolean;

  /**
   * Use GPU for inference
   */
  useGpu?: boolean;

  /**
   * Options for the model
   */
  options?: {
    useCache?: boolean;
    waitForModel?: boolean;
  };
}

/**
 * Popular embedding models on HuggingFace with their dimensions
 */
const HUGGINGFACE_MODELS: Record<string, { dimensions: number; description: string }> = {
  'sentence-transformers/all-MiniLM-L6-v2': {
    dimensions: 384,
    description: 'Fast and efficient general-purpose embeddings'
  },
  'sentence-transformers/all-mpnet-base-v2': {
    dimensions: 768,
    description: 'High-quality general-purpose embeddings'
  },
  'BAAI/bge-small-en-v1.5': {
    dimensions: 384,
    description: 'Small but powerful English embeddings'
  },
  'BAAI/bge-base-en-v1.5': {
    dimensions: 768,
    description: 'Balanced performance English embeddings'
  },
  'BAAI/bge-large-en-v1.5': {
    dimensions: 1024,
    description: 'High-quality English embeddings'
  },
  'thenlper/gte-small': {
    dimensions: 384,
    description: 'General text embeddings - small'
  },
  'thenlper/gte-base': {
    dimensions: 768,
    description: 'General text embeddings - base'
  },
  'thenlper/gte-large': {
    dimensions: 1024,
    description: 'General text embeddings - large'
  },
  'intfloat/e5-small-v2': {
    dimensions: 384,
    description: 'E5 embeddings - small'
  },
  'intfloat/e5-base-v2': {
    dimensions: 768,
    description: 'E5 embeddings - base'
  },
  'intfloat/e5-large-v2': {
    dimensions: 1024,
    description: 'E5 embeddings - large'
  },
  'intfloat/multilingual-e5-base': {
    dimensions: 768,
    description: 'Multilingual embeddings'
  },
  'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2': {
    dimensions: 384,
    description: 'Multilingual paraphrase embeddings'
  }
};

/**
 * HuggingFace API response types
 */
interface HuggingFaceEmbeddingResponse {
  // Feature extraction returns array of arrays
  [index: number]: number[] | number[][];
}

interface HuggingFaceErrorResponse {
  error: string;
  estimated_time?: number;
}

/**
 * Service implementation for HuggingFace's Inference API
 */
export class HuggingFaceEmbeddingService extends EmbeddingService {
  private apiKey: string;
  private model: string;
  private apiEndpoint: string;
  private dimensions: number;
  private waitForModel: boolean;
  private options: HuggingFaceEmbeddingConfig['options'];

  constructor(config: HuggingFaceEmbeddingConfig) {
    super();

    if (!config.apiKey && !process.env.HUGGINGFACE_API_KEY) {
      throw new Error('API key is required for HuggingFace embedding service');
    }

    this.apiKey = config.apiKey || process.env.HUGGINGFACE_API_KEY || '';
    this.model = config.model || 'sentence-transformers/all-MiniLM-L6-v2';
    this.waitForModel = config.waitForModel ?? true;
    this.options = config.options || { useCache: true, waitForModel: true };

    // Set API endpoint
    if (config.apiEndpoint) {
      this.apiEndpoint = config.apiEndpoint;
    } else {
      this.apiEndpoint = `https://api-inference.huggingface.co/models/${this.model}`;
    }

    // Get dimensions for known models
    const modelInfo = HUGGINGFACE_MODELS[this.model];
    this.dimensions = modelInfo?.dimensions || 768;

    logger.info('Initialized HuggingFace embedding service', {
      model: this.model,
      dimensions: this.dimensions,
      description: modelInfo?.description
    });
  }

  override async generateEmbedding(text: string): Promise<number[]> {
    logger.debug('Generating HuggingFace embedding', {
      text: text.substring(0, 50) + '...',
      model: this.model
    });

    try {
      const response = await this.makeRequest([text]);
      
      let embedding: number[];

      // Handle different response formats
      if (Array.isArray(response.data)) {
        // If it's an array of arrays (batch response)
        if (Array.isArray(response.data[0]) && Array.isArray(response.data[0][0])) {
          // Feature extraction returns [batch][tokens][dimensions]
          // We'll use mean pooling across tokens
          embedding = this.meanPooling(response.data[0]);
        } else if (Array.isArray(response.data[0])) {
          // Direct embedding array
          embedding = response.data[0];
        } else {
          // Single array response
          embedding = response.data as unknown as number[];
        }
      } else {
        throw new Error('Unexpected response format from HuggingFace API');
      }

      if (!Array.isArray(embedding) || embedding.length === 0) {
        throw new Error('Invalid embedding returned from HuggingFace API');
      }

      // Update dimensions if different
      if (embedding.length !== this.dimensions) {
        logger.debug(`Model returned ${embedding.length} dimensions, expected ${this.dimensions}`);
        this.dimensions = embedding.length;
      }

      // Normalize the embedding
      this._normalizeVector(embedding);

      return embedding;
    } catch (error) {
      throw this.handleError(error);
    }
  }

  override async generateEmbeddings(texts: string[]): Promise<number[][]> {
    logger.debug('Generating batch HuggingFace embeddings', {
      count: texts.length,
      model: this.model
    });

    try {
      // HuggingFace API has a limit on batch size, so we'll process in chunks
      const maxBatchSize = 32;
      const allEmbeddings: number[][] = [];

      for (let i = 0; i < texts.length; i += maxBatchSize) {
        const batch = texts.slice(i, i + maxBatchSize);
        const response = await this.makeRequest(batch);

        let embeddings: number[][];

        // Handle response format
        if (Array.isArray(response.data)) {
          if (Array.isArray(response.data[0]) && Array.isArray(response.data[0][0])) {
            // Feature extraction format: [batch][tokens][dimensions]
            embeddings = response.data.map((tokenEmbeddings: number[][]) => 
              this.meanPooling(tokenEmbeddings)
            );
          } else {
            // Direct embeddings format: [batch][dimensions]
            embeddings = response.data as number[][];
          }
        } else {
          throw new Error('Unexpected batch response format');
        }

        // Normalize each embedding
        embeddings.forEach(embedding => {
          this._normalizeVector(embedding);
        });

        allEmbeddings.push(...embeddings);
      }

      return allEmbeddings;
    } catch (error) {
      throw this.handleError(error);
    }
  }

  override getModelInfo(): EmbeddingModelInfo {
    const modelInfo = HUGGINGFACE_MODELS[this.model];
    return {
      name: this.model,
      dimensions: this.dimensions,
      version: '1.0.0',
      ...(modelInfo && { description: modelInfo.description })
    };
  }

  /**
   * Make a request to HuggingFace API with retry logic for model loading
   */
  private async makeRequest(
    inputs: string | string[],
    retries: number = 3
  ): Promise<{ data: HuggingFaceEmbeddingResponse }> {
    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        const response = await axios.post<HuggingFaceEmbeddingResponse>(
          this.apiEndpoint,
          {
            inputs,
            options: this.options
          },
          {
            headers: {
              'Authorization': `Bearer ${this.apiKey}`,
              'Content-Type': 'application/json',
            },
            timeout: 30000
          }
        );

        return response;
      } catch (error: any) {
        if (error.response?.status === 503 && this.waitForModel && attempt < retries - 1) {
          // Model is loading
          const errorData = error.response.data as HuggingFaceErrorResponse;
          const waitTime = errorData.estimated_time || 20;
          
          logger.info(`Model ${this.model} is loading, waiting ${waitTime}s...`);
          await new Promise(resolve => setTimeout(resolve, waitTime * 1000));
          continue;
        }
        
        throw error;
      }
    }

    throw new Error('Max retries exceeded');
  }

  /**
   * Apply mean pooling to token embeddings
   */
  private meanPooling(tokenEmbeddings: number[][]): number[] {
    if (!tokenEmbeddings || tokenEmbeddings.length === 0) {
      throw new Error('Invalid token embeddings for pooling');
    }

    const dimensions = tokenEmbeddings[0].length;
    const pooled = new Array(dimensions).fill(0);

    // Sum all token embeddings
    for (const embedding of tokenEmbeddings) {
      for (let i = 0; i < dimensions; i++) {
        pooled[i] += embedding[i];
      }
    }

    // Average
    const numTokens = tokenEmbeddings.length;
    for (let i = 0; i < dimensions; i++) {
      pooled[i] /= numTokens;
    }

    return pooled;
  }

  /**
   * Handle API errors
   */
  private handleError(error: any): Error {
    if (error.response) {
      const status = error.response.status;
      const errorData = error.response.data;
      
      if (status === 401) {
        return new Error('HuggingFace API authentication failed - check API key');
      } else if (status === 429) {
        return new Error('HuggingFace API rate limit exceeded');
      } else if (status === 503) {
        return new Error(`Model ${this.model} is currently loading. Try again later.`);
      } else if (status === 404) {
        return new Error(`Model ${this.model} not found on HuggingFace`);
      }
      
      const message = errorData?.error || errorData?.message || 'Unknown error';
      return new Error(`HuggingFace API error (${status}): ${message}`);
    }
    
    return new Error(`Failed to generate HuggingFace embedding: ${this._getErrorMessage(error)}`);
  }

  /**
   * Get recommended models for different use cases
   */
  static getRecommendedModels(): typeof HUGGINGFACE_MODELS {
    return HUGGINGFACE_MODELS;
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