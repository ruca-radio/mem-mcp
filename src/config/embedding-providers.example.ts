/**
 * Example configuration for multi-provider embedding setup with backward compatibility
 */

import { EmbeddingServiceFactory } from '../embeddings/EmbeddingServiceFactory.js';
import { MultiProviderEmbeddingService } from '../embeddings/MultiProviderEmbeddingService.js';

/**
 * Example 1: Using Ollama as primary with OpenAI fallback
 */
export function createOllamaWithFallback() {
  const multiService = new MultiProviderEmbeddingService();

  // Primary: Ollama (local, fast, free)
  multiService.addProvider({
    id: 'ollama-primary',
    service: EmbeddingServiceFactory.createService({
      provider: 'ollama',
      apiEndpoint: 'http://10.27.27.10:11434',
      model: 'nomic-embed-text:latest', // 768 dimensions
    }),
    priority: 100, // Highest priority
  });

  // Fallback: OpenAI
  if (process.env.OPENAI_API_KEY) {
    multiService.addProvider({
      id: 'openai-fallback',
      service: EmbeddingServiceFactory.createService({
        provider: 'openai',
        apiKey: process.env.OPENAI_API_KEY,
        model: 'text-embedding-3-small', // 1536 dimensions
      }),
      priority: 50,
    });
  }

  return multiService;
}

/**
 * Example 2: Using multiple Ollama models for different types of content
 */
export function createSpecializedOllamaProviders() {
  const multiService = new MultiProviderEmbeddingService();

  // For general text
  multiService.addProvider({
    id: 'ollama-general',
    service: EmbeddingServiceFactory.createService({
      provider: 'ollama',
      apiEndpoint: 'http://10.27.27.10:11434',
      model: 'nomic-embed-text:latest',
    }),
    priority: 100,
  });

  // For technical/code content
  multiService.addProvider({
    id: 'ollama-technical',
    service: EmbeddingServiceFactory.createService({
      provider: 'ollama',
      apiEndpoint: 'http://10.27.27.10:11434',
      model: 'granite-embedding:latest',
    }),
    priority: 90,
  });

  // For high-quality needs
  multiService.addProvider({
    id: 'ollama-large',
    service: EmbeddingServiceFactory.createService({
      provider: 'ollama',
      apiEndpoint: 'http://10.27.27.10:11434',
      model: 'bge-large:latest',
    }),
    priority: 80,
  });

  return multiService;
}

/**
 * Example 3: HuggingFace with Ollama backup
 */
export function createHuggingFaceWithOllama() {
  const multiService = new MultiProviderEmbeddingService();

  // Primary: HuggingFace (cloud-based, high quality)
  if (process.env.HUGGINGFACE_API_KEY) {
    multiService.addProvider({
      id: 'huggingface-primary',
      service: EmbeddingServiceFactory.createService({
        provider: 'huggingface',
        apiKey: process.env.HUGGINGFACE_API_KEY,
        model: 'BAAI/bge-base-en-v1.5', // 768 dimensions
      }),
      priority: 100,
    });
  }

  // Backup: Local Ollama
  multiService.addProvider({
    id: 'ollama-backup',
    service: EmbeddingServiceFactory.createService({
      provider: 'ollama',
      apiEndpoint: 'http://10.27.27.10:11434',
      model: 'bge-large:latest', // Compatible dimensions
    }),
    priority: 50,
  });

  return multiService;
}

/**
 * Example 4: Configuration via environment variables
 */
export function createFromEnvironment() {
  return EmbeddingServiceFactory.createService({
    provider: 'multi',
    providers: [
      // Primary: Ollama if configured
      ...(process.env.OLLAMA_ENDPOINT ? [{
        id: 'ollama',
        provider: 'ollama',
        config: {
          apiEndpoint: process.env.OLLAMA_ENDPOINT,
          model: process.env.OLLAMA_MODEL || 'nomic-embed-text:latest',
        },
        priority: 100,
      }] : []),

      // Secondary: HuggingFace if configured
      ...(process.env.HUGGINGFACE_API_KEY ? [{
        id: 'huggingface',
        provider: 'huggingface',
        config: {
          apiKey: process.env.HUGGINGFACE_API_KEY,
          model: process.env.HUGGINGFACE_MODEL || 'sentence-transformers/all-MiniLM-L6-v2',
        },
        priority: 80,
      }] : []),

      // Tertiary: OpenAI if configured
      ...(process.env.OPENAI_API_KEY ? [{
        id: 'openai',
        provider: 'openai',
        config: {
          apiKey: process.env.OPENAI_API_KEY,
          model: process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small',
        },
        priority: 60,
      }] : []),

      // Fallback: Always include default
      {
        id: 'default',
        provider: 'default',
        config: {
          dimensions: 768, // Match most common dimension
        },
        priority: 0,
      },
    ],
  });
}

/**
 * Example 5: Backward compatibility wrapper
 * This ensures old embeddings can still be retrieved even with new providers
 */
export async function createBackwardCompatibleService() {
  const multiService = new MultiProviderEmbeddingService();

  // Check what embeddings exist in the database
  // This would query your Neo4j to see what dimensions are stored
  const existingDimensions = await checkExistingEmbeddingDimensions();

  // Add providers that match existing dimensions
  if (existingDimensions.has(1536)) {
    // OpenAI text-embedding-3-small compatibility
    multiService.addProvider({
      id: 'openai-compat',
      service: EmbeddingServiceFactory.createService({
        provider: 'openai',
        apiKey: process.env.OPENAI_API_KEY!,
        model: 'text-embedding-3-small',
      }),
      priority: 100,
    });
  }

  if (existingDimensions.has(768)) {
    // Common 768 dimension models
    multiService.addProvider({
      id: 'ollama-768',
      service: EmbeddingServiceFactory.createService({
        provider: 'ollama',
        apiEndpoint: 'http://10.27.27.10:11434',
        model: 'nomic-embed-text:latest',
      }),
      priority: 90,
    });
  }

  if (existingDimensions.has(384)) {
    // Smaller models
    multiService.addProvider({
      id: 'huggingface-384',
      service: EmbeddingServiceFactory.createService({
        provider: 'huggingface',
        apiKey: process.env.HUGGINGFACE_API_KEY!,
        model: 'sentence-transformers/all-MiniLM-L6-v2',
      }),
      priority: 80,
    });
  }

  return multiService;
}

/**
 * Helper function to check existing embedding dimensions in Neo4j
 * (This is a placeholder - implement based on your Neo4j setup)
 */
async function checkExistingEmbeddingDimensions(): Promise<Set<number>> {
  // Query Neo4j to find unique embedding dimensions
  // For now, return common dimensions
  return new Set([384, 768, 1024, 1536]);
}

/**
 * Usage in your application:
 * 
 * // In your initialization code:
 * const embeddingService = createOllamaWithFallback();
 * 
 * // Or use environment-based config:
 * const embeddingService = createFromEnvironment();
 * 
 * // Initialize KnowledgeGraphManager with the service
 * const kgManager = new KnowledgeGraphManager({
 *   embeddingJobManager: new EmbeddingJobManager(embeddingService),
 *   // ... other options
 * });
 */