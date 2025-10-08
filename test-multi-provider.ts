#!/usr/bin/env tsx
/**
 * Test script for multi-provider embedding functionality
 */

import { EmbeddingServiceFactory } from './src/embeddings/EmbeddingServiceFactory.js';
import { MultiProviderEmbeddingService } from './src/embeddings/MultiProviderEmbeddingService.js';
import { BatchEmbeddingProcessor } from './src/embeddings/BatchEmbeddingProcessor.js';
import { KnowledgeGraphManager } from './src/KnowledgeGraphManager.js';
import { Neo4jStorageProvider } from './src/storage/neo4j/Neo4jStorageProvider.js';
import { EmbeddingJobManager } from './src/embeddings/EmbeddingJobManager.js';
import { logger } from './src/utils/logger.js';

// Test texts
const testTexts = [
  "The Model Context Protocol (MCP) is an open protocol that standardizes how applications provide context to LLMs.",
  "MCP follows a client-server architecture where a host application can connect to multiple servers.",
  "Servers expose tools, resources, and prompts that can be used by language models.",
  "The protocol uses JSON-RPC for communication between clients and servers.",
  "Embeddings are vector representations of text that capture semantic meaning."
];

async function testMultiProvider() {
  console.log('🧪 Testing Multi-Provider Embedding Service\n');

  // Create multi-provider service
  const multiService = new MultiProviderEmbeddingService();

  // Add Ollama as primary provider
  try {
    const ollamaService = EmbeddingServiceFactory.createService({
      provider: 'ollama',
      apiEndpoint: 'http://10.27.27.10:11434',
      model: 'nomic-embed-text:latest'
    });
    
    multiService.addProvider({
      id: 'ollama-primary',
      service: ollamaService,
      priority: 100
    });
    
    console.log('✅ Added Ollama provider (primary)');
  } catch (error) {
    console.log('❌ Failed to add Ollama provider:', error);
  }

  // Add HuggingFace as secondary (if API key available)
  if (process.env.HUGGINGFACE_API_KEY) {
    try {
      const hfService = EmbeddingServiceFactory.createService({
        provider: 'huggingface',
        apiKey: process.env.HUGGINGFACE_API_KEY,
        model: 'sentence-transformers/all-MiniLM-L6-v2'
      });
      
      multiService.addProvider({
        id: 'huggingface-secondary',
        service: hfService,
        priority: 80
      });
      
      console.log('✅ Added HuggingFace provider (secondary)');
    } catch (error) {
      console.log('❌ Failed to add HuggingFace provider:', error);
    }
  }

  // Add OpenAI as tertiary (if API key available)
  if (process.env.OPENAI_API_KEY) {
    try {
      const openaiService = EmbeddingServiceFactory.createService({
        provider: 'openai',
        apiKey: process.env.OPENAI_API_KEY,
        model: 'text-embedding-3-small'
      });
      
      multiService.addProvider({
        id: 'openai-tertiary',
        service: openaiService,
        priority: 60
      });
      
      console.log('✅ Added OpenAI provider (tertiary)');
    } catch (error) {
      console.log('❌ Failed to add OpenAI provider:', error);
    }
  }

  // Always add default as fallback
  multiService.addProvider({
    id: 'default-fallback',
    service: EmbeddingServiceFactory.createService({
      provider: 'default',
      dimensions: 768
    }),
    priority: 0
  });
  console.log('✅ Added default provider (fallback)\n');

  // Test single embedding
  console.log('📝 Testing single embedding generation...');
  try {
    const start = Date.now();
    const result = await multiService.generateEmbeddingWithMetadata(testTexts[0]);
    const duration = Date.now() - start;
    
    console.log(`✅ Generated embedding in ${duration}ms`);
    console.log(`   Provider: ${result.metadata.providerId}`);
    console.log(`   Model: ${result.metadata.modelName}`);
    console.log(`   Dimensions: ${result.metadata.dimensions}`);
    console.log(`   Sample: [${result.embedding.slice(0, 5).map(n => n.toFixed(4)).join(', ')}...]\n`);
  } catch (error) {
    console.error('❌ Failed to generate embedding:', error);
  }

  // Test batch processing
  console.log('📝 Testing batch embedding processing...');
  const batchProcessor = new BatchEmbeddingProcessor(multiService);
  
  try {
    const start = Date.now();
    const batchResult = await batchProcessor.processBatch(testTexts, {
      concurrency: 3,
      batchSize: 2,
      onProgress: (processed, total) => {
        console.log(`   Progress: ${processed}/${total}`);
      }
    });
    const duration = Date.now() - start;
    
    console.log(`✅ Batch processing completed in ${duration}ms`);
    console.log(`   Successful: ${batchResult.successful.length}`);
    console.log(`   Failed: ${batchResult.failed.length}`);
    console.log(`   Average time: ${(duration / testTexts.length).toFixed(2)}ms per text\n`);
  } catch (error) {
    console.error('❌ Batch processing failed:', error);
  }

  // Test provider fallback
  console.log('📝 Testing provider fallback...');
  
  // Temporarily disable primary provider
  multiService.removeProvider('ollama-primary');
  console.log('   Removed primary provider (Ollama)');
  
  try {
    const result = await multiService.generateEmbeddingWithMetadata(testTexts[1]);
    console.log(`✅ Fallback successful to: ${result.metadata.providerId}\n`);
  } catch (error) {
    console.error('❌ Fallback failed:', error);
  }
}

async function testWithKnowledgeGraph() {
  console.log('🗄️  Testing with Knowledge Graph Integration\n');

  try {
    // Create multi-provider service with Ollama
    const embeddingService = EmbeddingServiceFactory.createService({
      provider: 'multi',
      providers: [
        {
          id: 'ollama',
          provider: 'ollama',
          config: {
            apiEndpoint: 'http://10.27.27.10:11434',
            model: 'nomic-embed-text:latest'
          },
          priority: 100
        },
        {
          id: 'default',
          provider: 'default',
          config: { dimensions: 768 },
          priority: 0
        }
      ]
    });

    // Create embedding job manager
    const embeddingJobManager = new EmbeddingJobManager(embeddingService);

    // Create storage provider
    const storageProvider = new Neo4jStorageProvider({
      uri: 'bolt://localhost:7687',
      username: 'neo4j',
      password: 'memento_password'
    });

    // Initialize storage
    await storageProvider.initialize();

    // Create knowledge graph manager
    const kgManager = new KnowledgeGraphManager({
      storageProvider,
      embeddingJobManager
    });

    // Create test entities
    console.log('📝 Creating entities with embeddings...');
    const entities = [
      {
        name: 'TestMultiProvider',
        entityType: 'Test',
        observations: ['Testing multi-provider embedding system']
      },
      {
        name: 'OllamaTest',
        entityType: 'Test',
        observations: ['Testing Ollama embedding provider']
      }
    ];

    await kgManager.createEntities(entities);
    console.log('✅ Entities created\n');

    // Test semantic search
    console.log('🔍 Testing semantic search...');
    const searchResult = await kgManager.search('multi-provider embedding', {
      semanticSearch: true,
      limit: 5
    });

    console.log(`✅ Found ${searchResult.entities.length} results`);
    searchResult.entities.forEach(entity => {
      console.log(`   - ${entity.name} (${entity.entityType})`);
    });

  } catch (error) {
    console.error('❌ Knowledge graph test failed:', error);
  }
}

// Run tests
async function main() {
  console.log('='.repeat(60));
  console.log('Multi-Provider Embedding System Test');
  console.log('='.repeat(60));
  console.log();

  await testMultiProvider();
  
  console.log('='.repeat(60));
  
  // Uncomment to test with knowledge graph
  // await testWithKnowledgeGraph();
}

main().catch(console.error);