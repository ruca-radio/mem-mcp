#!/usr/bin/env tsx
/**
 * Quick test of embedding providers
 */

import { EmbeddingServiceFactory } from './src/embeddings/EmbeddingServiceFactory.js';

const HUGGINGFACE_API_KEY = process.env.HUGGINGFACE_API_KEY || '';

async function quickTest() {
  console.log('🧪 Quick Provider Test\n');

  const testText = "Testing multi-provider embeddings with memento-mcp";

  // Test HuggingFace
  console.log('1️⃣ Testing HuggingFace...');
  try {
    const hfService = EmbeddingServiceFactory.createService({
      provider: 'huggingface',
      apiKey: HUGGINGFACE_API_KEY,
      model: 'sentence-transformers/all-MiniLM-L6-v2'
    });
    
    const start = Date.now();
    const embedding = await hfService.generateEmbedding(testText);
    const duration = Date.now() - start;
    
    console.log(`✅ Success! Generated ${embedding.length}-dim embedding in ${duration}ms`);
    console.log(`   Sample: [${embedding.slice(0, 3).map(n => n.toFixed(4)).join(', ')}...]\n`);
  } catch (error) {
    console.log(`❌ Failed: ${error.message}\n`);
  }

  // Test Ollama
  console.log('2️⃣ Testing Ollama...');
  try {
    const ollamaService = EmbeddingServiceFactory.createService({
      provider: 'ollama',
      apiEndpoint: 'http://10.27.27.10:11434',
      model: 'nomic-embed-text:latest'
    });
    
    const start = Date.now();
    const embedding = await ollamaService.generateEmbedding(testText);
    const duration = Date.now() - start;
    
    console.log(`✅ Success! Generated ${embedding.length}-dim embedding in ${duration}ms`);
    console.log(`   Sample: [${embedding.slice(0, 3).map(n => n.toFixed(4)).join(', ')}...]\n`);
  } catch (error) {
    console.log(`❌ Failed: ${error.message}\n`);
  }

  // Test Multi-Provider
  console.log('3️⃣ Testing Multi-Provider (HF + Ollama)...');
  try {
    const multiService = EmbeddingServiceFactory.createService({
      provider: 'multi',
      providers: [
        {
          id: 'hf',
          provider: 'huggingface',
          config: {
            apiKey: HUGGINGFACE_API_KEY,
            model: 'BAAI/bge-small-en-v1.5'
          },
          priority: 100
        },
        {
          id: 'ollama',
          provider: 'ollama',
          config: {
            apiEndpoint: 'http://10.27.27.10:11434',
            model: 'bge-large:latest'
          },
          priority: 80
        }
      ]
    });
    
    const start = Date.now();
    const result = await (multiService as any).generateEmbeddingWithMetadata(testText);
    const duration = Date.now() - start;
    
    console.log(`✅ Success! Used provider: ${result.metadata.providerId}`);
    console.log(`   Model: ${result.metadata.modelName}`);
    console.log(`   Dimensions: ${result.embedding.length}`);
    console.log(`   Time: ${duration}ms\n`);
  } catch (error) {
    console.log(`❌ Failed: ${error.message}\n`);
  }
}

quickTest().catch(console.error);