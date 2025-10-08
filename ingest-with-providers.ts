#!/usr/bin/env tsx
/**
 * Enhanced MCP documentation ingestion with multi-provider embeddings
 */

import { KnowledgeGraphManager } from './src/KnowledgeGraphManager.js';
import { Neo4jStorageProvider } from './src/storage/neo4j/Neo4jStorageProvider.js';
import { EmbeddingJobManager } from './src/embeddings/EmbeddingJobManager.js';
import { EmbeddingServiceFactory } from './src/embeddings/EmbeddingServiceFactory.js';
import { BatchEmbeddingProcessor } from './src/embeddings/BatchEmbeddingProcessor.js';
import { logger } from './src/utils/logger.js';
import fs from 'fs/promises';
import path from 'path';

// Configuration
const HUGGINGFACE_API_KEY = process.env.HUGGINGFACE_API_KEY || '';
const OLLAMA_ENDPOINT = process.env.OLLAMA_ENDPOINT || 'http://10.27.27.10:11434';
const NEO4J_CONFIG = {
  uri: 'bolt://localhost:7687',
  username: 'neo4j',
  password: 'memento_password'
};

async function createOptimizedEmbeddingService() {
  console.log('🔧 Configuring multi-provider embedding service...\n');

  const multiService = EmbeddingServiceFactory.createService({
    provider: 'multi',
    providers: [
      // Primary: Local Ollama (fast, free, private)
      {
        id: 'ollama-primary',
        provider: 'ollama',
        config: {
          apiEndpoint: OLLAMA_ENDPOINT,
          model: 'nomic-embed-text:latest' // 768 dimensions
        },
        priority: 100
      },
      // Secondary: HuggingFace (cloud, good quality)
      {
        id: 'huggingface-secondary',
        provider: 'huggingface',
        config: {
          apiKey: HUGGINGFACE_API_KEY,
          model: 'BAAI/bge-base-en-v1.5' // 768 dimensions, compatible
        },
        priority: 80
      },
      // Tertiary: Another Ollama model
      {
        id: 'ollama-bge',
        provider: 'ollama',
        config: {
          apiEndpoint: OLLAMA_ENDPOINT,
          model: 'bge-large:latest' // 1024 dimensions
        },
        priority: 60
      },
      // Fallback: Default
      {
        id: 'default',
        provider: 'default',
        config: { dimensions: 768 },
        priority: 0
      }
    ]
  });

  console.log('✅ Multi-provider service configured\n');
  return multiService;
}

async function ingestEnhancedMCPDocs() {
  try {
    // Load the extracted MCP knowledge graph data
    const dataPath = '/home/rucaradio/mcp/mcp-google-ads-compliant/mdx_knowledge_graph.json';
    const data = JSON.parse(await fs.readFile(dataPath, 'utf-8'));

    // Create services
    const embeddingService = await createOptimizedEmbeddingService();
    const embeddingJobManager = new EmbeddingJobManager(embeddingService);
    const batchProcessor = new BatchEmbeddingProcessor(embeddingService);

    // Initialize storage
    const storageProvider = new Neo4jStorageProvider(NEO4J_CONFIG);
    await storageProvider.initialize();

    // Create knowledge graph manager
    const kgManager = new KnowledgeGraphManager({
      storageProvider,
      embeddingJobManager
    });

    console.log('📊 Processing MCP documentation:');
    console.log(`   - ${data.entities.length} entities`);
    console.log(`   - ${data.relations.length} relations\n`);

    // Process entities in batches with embeddings
    console.log('🔄 Generating embeddings for entities...');
    
    // Prepare entities for batch processing
    const entitiesToProcess = data.entities.slice(0, 100); // Process first 100 for demo
    const entityTexts = entitiesToProcess.map(entity => {
      const observations = entity.observations.join(' ');
      return `${entity.name}: ${entity.description || ''} ${observations}`.trim();
    });

    // Generate embeddings in batch
    const batchResult = await batchProcessor.processBatch(entityTexts, {
      concurrency: 5,
      batchSize: 20,
      onProgress: (processed, total) => {
        process.stdout.write(`\r   Progress: ${processed}/${total} entities`);
      }
    });
    console.log('\n');

    if (batchResult.failed.length > 0) {
      console.log(`⚠️  ${batchResult.failed.length} embeddings failed`);
    }

    // Create entities with embeddings
    console.log('💾 Storing entities in Neo4j...');
    
    const entitiesWithEmbeddings = [];
    for (let i = 0; i < entitiesToProcess.length; i++) {
      const entity = entitiesToProcess[i];
      const embeddingResult = batchResult.successful.find(r => r.text === entityTexts[i]);
      
      if (embeddingResult) {
        entitiesWithEmbeddings.push({
          ...entity,
          embedding: embeddingResult.embedding
        });
      }
    }

    // Store in batches
    const chunkSize = 50;
    for (let i = 0; i < entitiesWithEmbeddings.length; i += chunkSize) {
      const chunk = entitiesWithEmbeddings.slice(i, i + chunkSize);
      await kgManager.createEntities(chunk);
      process.stdout.write(`\r   Stored: ${Math.min(i + chunkSize, entitiesWithEmbeddings.length)}/${entitiesWithEmbeddings.length} entities`);
    }
    console.log('\n');

    // Create relations
    console.log('🔗 Creating relations...');
    const relationsToCreate = data.relations.slice(0, 200); // First 200 relations
    
    for (let i = 0; i < relationsToCreate.length; i += 50) {
      const chunk = relationsToCreate.slice(i, i + 50);
      await kgManager.createRelations(chunk);
      process.stdout.write(`\r   Created: ${Math.min(i + 50, relationsToCreate.length)}/${relationsToCreate.length} relations`);
    }
    console.log('\n');

    // Test enhanced search
    console.log('🔍 Testing enhanced semantic search...\n');
    
    const queries = [
      'How do MCP transports work?',
      'What are MCP tools and resources?',
      'Explain the client-server architecture',
      'What is sampling in MCP?'
    ];

    for (const query of queries) {
      console.log(`Query: "${query}"`);
      
      const start = Date.now();
      const results = await kgManager.search(query, {
        semanticSearch: true,
        limit: 3
      });
      const duration = Date.now() - start;
      
      console.log(`Found ${results.entities.length} results in ${duration}ms:`);
      results.entities.forEach((entity, idx) => {
        console.log(`  ${idx + 1}. ${entity.name} (${entity.entityType})`);
        if (entity.observations.length > 0) {
          console.log(`     "${entity.observations[0].substring(0, 100)}..."`);
        }
      });
      console.log();
    }

    // Show statistics
    console.log('📈 Ingestion Statistics:');
    console.log(`   - Total processing time: ${batchResult.totalTime}ms`);
    console.log(`   - Average time per entity: ${(batchResult.totalTime / entityTexts.length).toFixed(2)}ms`);
    console.log(`   - Entities stored: ${entitiesWithEmbeddings.length}`);
    console.log(`   - Relations created: ${relationsToCreate.length}`);
    
    // Get provider statistics
    const cacheStats = (embeddingService as any).getCacheStats?.();
    if (cacheStats) {
      console.log(`   - Embedding cache: ${cacheStats.size}/${cacheStats.maxSize}`);
    }

  } catch (error) {
    console.error('❌ Error during ingestion:', error);
  }
}

// Compare provider performance
async function compareProviders() {
  console.log('\n🏁 Comparing Embedding Provider Performance\n');

  const testText = "The Model Context Protocol (MCP) is an open protocol that standardizes how applications provide context to LLMs.";

  const providers = [
    { name: 'Ollama (nomic-embed)', provider: 'ollama', config: { apiEndpoint: OLLAMA_ENDPOINT, model: 'nomic-embed-text:latest' } },
    { name: 'HuggingFace (BGE)', provider: 'huggingface', config: { apiKey: HUGGINGFACE_API_KEY, model: 'BAAI/bge-base-en-v1.5' } },
    { name: 'Ollama (bge-large)', provider: 'ollama', config: { apiEndpoint: OLLAMA_ENDPOINT, model: 'bge-large:latest' } },
    { name: 'Default (random)', provider: 'default', config: { dimensions: 768 } }
  ];

  for (const providerInfo of providers) {
    try {
      const service = EmbeddingServiceFactory.createService({
        provider: providerInfo.provider,
        ...providerInfo.config
      });

      const start = Date.now();
      const embedding = await service.generateEmbedding(testText);
      const duration = Date.now() - start;

      const modelInfo = service.getModelInfo();
      console.log(`${providerInfo.name}:`);
      console.log(`   Time: ${duration}ms`);
      console.log(`   Dimensions: ${embedding.length}`);
      console.log(`   Model: ${modelInfo.name}`);
      console.log(`   Sample: [${embedding.slice(0, 3).map(n => n.toFixed(4)).join(', ')}...]\n`);
    } catch (error) {
      console.log(`${providerInfo.name}: ❌ Failed - ${error.message}\n`);
    }
  }
}

// Main execution
async function main() {
  console.log('=' .repeat(60));
  console.log('Enhanced MCP Documentation Ingestion');
  console.log('With Multi-Provider Embedding Support');
  console.log('='.repeat(60));
  console.log();

  // First compare providers
  await compareProviders();

  console.log('='.repeat(60));
  console.log();

  // Then ingest with multi-provider
  await ingestEnhancedMCPDocs();
}

main().catch(console.error);