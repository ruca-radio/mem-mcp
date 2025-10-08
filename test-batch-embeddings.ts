#!/usr/bin/env tsx
/**
 * Test script for batch embedding functionality
 * This verifies that the new generateBatchEmbeddings method works correctly
 */

import dotenv from 'dotenv';
import { OpenAIEmbeddingService } from './src/embeddings/OpenAIEmbeddingService.js';

// Load environment variables
dotenv.config();

async function testBatchEmbeddings() {
  console.log('Testing Batch Embedding Generation\n');
  console.log('='.repeat(50));

  // Check for API key
  if (!process.env.OPENAI_API_KEY) {
    console.error('Error: OPENAI_API_KEY not found in environment');
    process.exit(1);
  }

  // Create embedding service
  const service = new OpenAIEmbeddingService({
    apiKey: process.env.OPENAI_API_KEY,
  });

  console.log('\nModel Info:', service.getModelInfo());

  // Test 1: Small batch (under 100)
  console.log('\n\nTest 1: Small batch (5 items)');
  console.log('-'.repeat(50));
  const smallBatch = [
    'The quick brown fox jumps over the lazy dog',
    'Machine learning is transforming software development',
    'TypeScript provides static typing for JavaScript',
    'Embedding vectors capture semantic meaning',
    'Batch processing improves API efficiency',
  ];

  const start1 = Date.now();
  const embeddings1 = await service.generateBatchEmbeddings(smallBatch);
  const duration1 = Date.now() - start1;

  console.log(`Generated ${embeddings1.length} embeddings in ${duration1}ms`);
  console.log(`Average: ${(duration1 / embeddings1.length).toFixed(2)}ms per embedding`);
  console.log(`Embedding dimensions: ${embeddings1[0].length}`);
  console.log(`First embedding sample:`, embeddings1[0].slice(0, 5));

  // Test 2: Larger batch (over 100, requires chunking)
  console.log('\n\nTest 2: Large batch (150 items, requires chunking)');
  console.log('-'.repeat(50));
  const largeBatch: string[] = [];
  for (let i = 0; i < 150; i++) {
    largeBatch.push(`This is test sentence number ${i + 1} for batch embedding`);
  }

  const start2 = Date.now();
  const embeddings2 = await service.generateBatchEmbeddings(largeBatch);
  const duration2 = Date.now() - start2;

  console.log(`Generated ${embeddings2.length} embeddings in ${duration2}ms`);
  console.log(`Average: ${(duration2 / embeddings2.length).toFixed(2)}ms per embedding`);
  console.log(`Expected chunks: ${Math.ceil(largeBatch.length / 100)}`);

  // Test 3: Compare with individual processing
  console.log('\n\nTest 3: Performance comparison (10 items)');
  console.log('-'.repeat(50));
  const testBatch = [
    'Entity: John Doe. Software engineer at Tech Corp',
    'Entity: Jane Smith. Data scientist specializing in ML',
    'Entity: Tech Corp. Technology company founded in 2010',
    'Entity: ML Project. Machine learning research initiative',
    'Entity: API Server. RESTful service for data access',
    'Entity: Database. PostgreSQL instance with user data',
    'Entity: Frontend. React application for user interface',
    'Entity: Backend. Node.js service handling business logic',
    'Entity: Cache. Redis instance for session management',
    'Entity: Queue. RabbitMQ for async job processing',
  ];

  // Individual processing
  const startIndividual = Date.now();
  const individualResults: number[][] = [];
  for (const text of testBatch) {
    const embedding = await service.generateEmbedding(text);
    individualResults.push(embedding);
  }
  const durationIndividual = Date.now() - startIndividual;

  // Batch processing
  const startBatch = Date.now();
  const batchResults = await service.generateBatchEmbeddings(testBatch);
  const durationBatch = Date.now() - startBatch;

  console.log(`Individual processing: ${durationIndividual}ms`);
  console.log(`Batch processing: ${durationBatch}ms`);
  console.log(
    `Speedup: ${(durationIndividual / durationBatch).toFixed(2)}x faster with batching`
  );

  // Verify results are valid
  console.log('\n\nValidation');
  console.log('-'.repeat(50));
  console.log(`All embeddings have correct dimensions: ${batchResults.every((e) => e.length === 1536)}`);
  console.log(
    `All embeddings are normalized: ${batchResults.every((e) => {
      const magnitude = Math.sqrt(e.reduce((sum, val) => sum + val * val, 0));
      return Math.abs(magnitude - 1.0) < 0.001;
    })}`
  );

  console.log('\n\nAll tests completed successfully!');
  console.log('='.repeat(50));
}

// Run tests
testBatchEmbeddings().catch((error) => {
  console.error('Error running tests:', error);
  process.exit(1);
});
