# Batch Embedding Usage Guide

## Quick Start

The batch embedding optimization is automatically enabled for all embedding operations in Memento MCP. No configuration changes are required to benefit from the 15.72x performance improvement.

## How It Works

### Automatic Batch Processing

When you process embedding jobs through the `EmbeddingJobManager`, the system automatically:

1. Detects if the embedding service supports batch processing
2. Groups pending jobs together
3. Checks the cache for existing embeddings
4. Generates embeddings in batches for uncached items
5. Falls back to individual processing if needed

### Example: Processing Multiple Entities

```typescript
import { EmbeddingJobManager } from './src/embeddings/EmbeddingJobManager.js';
import { OpenAIEmbeddingService } from './src/embeddings/OpenAIEmbeddingService.js';
import { SQLiteStorageProvider } from './src/storage/SQLiteStorageProvider.js';

// Initialize services
const storageProvider = new SQLiteStorageProvider('./data.db');
const embeddingService = new OpenAIEmbeddingService({
  apiKey: process.env.OPENAI_API_KEY,
});

// Create job manager
const jobManager = new EmbeddingJobManager(
  storageProvider,
  embeddingService,
  { tokensPerInterval: 60, interval: 60000 }, // Rate limiter (optional)
  { size: 1000, ttl: 3600000 },              // Cache config (optional)
);

// Schedule embeddings for multiple entities
await jobManager.scheduleEntityEmbedding('entity1', 1);
await jobManager.scheduleEntityEmbedding('entity2', 1);
await jobManager.scheduleEntityEmbedding('entity3', 1);
// ... schedule more entities

// Process all pending jobs in batch
const results = await jobManager.processJobs(100);

console.log(`Processed: ${results.processed}`);
console.log(`Successful: ${results.successful}`);
console.log(`Failed: ${results.failed}`);
```

### Direct Batch Embedding

For direct batch embedding without job management:

```typescript
import { OpenAIEmbeddingService } from './src/embeddings/OpenAIEmbeddingService.js';

const service = new OpenAIEmbeddingService({
  apiKey: process.env.OPENAI_API_KEY,
});

// Prepare your texts
const texts = [
  'Entity: John Doe. Software engineer at Tech Corp.',
  'Entity: Jane Smith. Data scientist specializing in ML.',
  'Entity: Tech Corp. Technology company founded in 2010.',
  // ... up to 2048 texts
];

// Generate embeddings in batch
const embeddings = await service.generateBatchEmbeddings(texts);

// Use the embeddings
embeddings.forEach((embedding, index) => {
  console.log(`Text ${index}: ${embedding.length} dimensions`);
  // Store or process the embedding
});
```

## Configuration Options

### Cache Configuration

```typescript
const cacheOptions = {
  size: 1000,      // Maximum number of cached embeddings
  ttl: 3600000,    // Time to live: 1 hour (in milliseconds)
};

const jobManager = new EmbeddingJobManager(
  storageProvider,
  embeddingService,
  rateLimiterOptions,
  cacheOptions  // Pass cache options
);
```

### Rate Limiter Configuration

```typescript
const rateLimiterOptions = {
  tokensPerInterval: 60,  // Number of requests allowed
  interval: 60000,        // Interval in milliseconds (60 seconds)
};

const jobManager = new EmbeddingJobManager(
  storageProvider,
  embeddingService,
  rateLimiterOptions,  // Pass rate limiter options
  cacheOptions
);
```

### Batch Size

The batch size for job processing can be configured when calling `processJobs()`:

```typescript
// Process up to 50 jobs at once
const results = await jobManager.processJobs(50);

// Process up to 200 jobs at once (for faster bulk operations)
const results = await jobManager.processJobs(200);
```

## Performance Tips

### 1. Increase Batch Size

For bulk operations, increase the batch size to process more jobs at once:

```typescript
// Instead of default (10)
await jobManager.processJobs(10);

// Use larger batches
await jobManager.processJobs(100);  // Much faster for bulk operations
```

### 2. Optimize Cache Settings

Adjust cache size and TTL based on your usage patterns:

```typescript
// For frequently accessed entities
const cacheOptions = {
  size: 5000,      // Larger cache
  ttl: 7200000,    // 2 hours TTL
};

// For rapidly changing entities
const cacheOptions = {
  size: 500,       // Smaller cache
  ttl: 1800000,    // 30 minutes TTL
};
```

### 3. Monitor Cache Hit Rate

Track cache effectiveness:

```typescript
const cacheKey = jobManager._generateCacheKey(text);
const cached = jobManager.getCacheEntry(cacheKey);

if (cached) {
  console.log('Cache hit - no API call needed');
} else {
  console.log('Cache miss - will generate embedding');
}
```

### 4. Pre-warm the Cache

For frequently accessed entities, generate embeddings in advance:

```typescript
const importantEntities = ['entity1', 'entity2', 'entity3'];

for (const entityName of importantEntities) {
  await jobManager.scheduleEntityEmbedding(entityName, 10); // High priority
}

await jobManager.processJobs(importantEntities.length);
```

## Performance Benchmarks

Based on actual testing with OpenAI's text-embedding-3-small model:

| Operation | Time | Average per Item |
|-----------|------|-----------------|
| Individual (10 items) | 6192ms | 619.2ms |
| Batch (10 items) | 394ms | 39.4ms |
| **Speedup** | **15.72x** | **15.72x** |

| Batch Size | Duration | Average per Item |
|------------|----------|-----------------|
| 5 items | 1453ms | 290.6ms |
| 150 items | 2114ms | 14.1ms |
| **Efficiency Gain** | - | **20.6x** |

## Best Practices

### 1. Use Batch Processing for Bulk Operations

Always use batch processing when dealing with multiple entities:

```typescript
// Good: Batch processing
await jobManager.processJobs(100);

// Avoid: Individual processing
for (const entity of entities) {
  await jobManager.processJobs(1); // Inefficient
}
```

### 2. Group Related Jobs

Schedule related entities together for better cache utilization:

```typescript
// Schedule all user entities
for (const user of users) {
  await jobManager.scheduleEntityEmbedding(user.name, 1);
}

// Process them in one batch
await jobManager.processJobs(users.length);
```

### 3. Set Appropriate Priorities

Use priority to control processing order:

```typescript
// High priority for critical entities
await jobManager.scheduleEntityEmbedding('critical-entity', 10);

// Normal priority for regular entities
await jobManager.scheduleEntityEmbedding('regular-entity', 1);

// Low priority for background updates
await jobManager.scheduleEntityEmbedding('background-entity', 0);
```

### 4. Handle Rate Limits Gracefully

Check rate limiter status before large operations:

```typescript
const status = jobManager.getRateLimiterStatus();

if (status.availableTokens < 10) {
  console.log(`Rate limit approaching, waiting ${status.resetInMs}ms`);
  await new Promise(resolve => setTimeout(resolve, status.resetInMs));
}

await jobManager.processJobs(100);
```

### 5. Monitor and Log Performance

Track batch processing performance:

```typescript
const start = Date.now();
const results = await jobManager.processJobs(100);
const duration = Date.now() - start;

console.log(`Batch processing completed in ${duration}ms`);
console.log(`Average: ${(duration / results.processed).toFixed(2)}ms per job`);
console.log(`Cache hit rate: ${((results.successful / results.processed) * 100).toFixed(1)}%`);
```

## Error Handling

The batch processing system includes comprehensive error handling:

```typescript
try {
  const results = await jobManager.processJobs(100);

  if (results.failed > 0) {
    console.warn(`${results.failed} jobs failed`);

    // Get queue status to see failed jobs
    const queueStatus = await jobManager.getQueueStatus();
    console.log(`Failed jobs in queue: ${queueStatus.failed}`);

    // Retry failed jobs
    const resetCount = await jobManager.retryFailedJobs();
    console.log(`Reset ${resetCount} jobs for retry`);
  }
} catch (error) {
  console.error('Batch processing error:', error);
  // Fallback to individual processing
}
```

## Debugging

Enable debug logging to see detailed batch processing information:

```typescript
// Set environment variable
process.env.DEBUG = 'true';

// Or use a logger
import { logger } from './src/utils/logger.js';

// The batch processing will log:
// - Batch detection
// - Cache hits/misses
// - Batch sizes and counts
// - Processing times
// - Error details
```

## Testing

Run the test script to verify batch processing:

```bash
npx tsx test-batch-embeddings.ts
```

Expected output:
```
Testing Batch Embedding Generation
==================================================

Test 1: Small batch (5 items)
Generated 5 embeddings in ~1453ms
Average: ~290ms per embedding

Test 2: Large batch (150 items, requires chunking)
Generated 150 embeddings in ~2114ms
Average: ~14ms per embedding

Test 3: Performance comparison (10 items)
Individual processing: ~6192ms
Batch processing: ~394ms
Speedup: 15.72x faster with batching
```

## Limitations

1. **OpenAI Limits**: Maximum 2048 inputs per batch
2. **Rate Limits**: Subject to OpenAI API rate limits
3. **Memory**: Large batches require more memory
4. **Timeout**: Extended timeout (30s) for large batches

## Troubleshooting

### Issue: Batch processing not being used

**Check**: Verify embedding service supports batch processing
```typescript
const supportsBatch =
  typeof (embeddingService as any).generateBatchEmbeddings === 'function';
console.log('Batch support:', supportsBatch);
```

### Issue: Cache not working

**Check**: Verify cache configuration
```typescript
console.log('Cache size:', jobManager.cache.max);
console.log('Cache TTL:', jobManager.cache.ttl);
```

### Issue: Rate limit errors

**Solution**: Adjust rate limiter settings
```typescript
const rateLimiterOptions = {
  tokensPerInterval: 30,  // Reduce from 60
  interval: 60000,
};
```

## Migration from Individual Processing

No code changes required! The system automatically uses batch processing when available. Existing code continues to work with improved performance.

## Additional Resources

- [Embedding Optimization Summary](./EMBEDDING_OPTIMIZATION_SUMMARY.md)
- [OpenAI Embeddings Documentation](https://platform.openai.com/docs/guides/embeddings)
- [Test Script](./test-batch-embeddings.ts)
