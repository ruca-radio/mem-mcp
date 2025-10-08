# Quick Wins: High-Impact, Low-Effort Improvements

## 1. Standardize Error Responses (2 hours)

**Problem**: Inconsistent error formats across tool handlers make debugging difficult.

**Current**:
```typescript
// deleteEntities.ts
return { content: [{ type: 'text', text: 'Entities deleted successfully' }] };

// addObservations.ts - Too verbose
return { content: [{ type: 'text', text: JSON.stringify({ result, debug: {...} }) }] };
```

**Solution**: Create shared response builder

```typescript
// src/server/handlers/ResponseBuilder.ts
export interface ToolResponse<T = unknown> {
  success: boolean;
  data?: T;
  metadata?: {
    timestamp: number;
    entities_affected?: string[];
    relations_affected?: number;
    duration_ms?: number;
  };
  errors?: Array<{
    code: string;
    message: string;
    field?: string;
    retryable?: boolean;
  }>;
}

export class ResponseBuilder {
  static success<T>(data: T, metadata?: ToolResponse['metadata']): { content: Array<{ type: string; text: string }> } {
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          success: true,
          data,
          metadata: { timestamp: Date.now(), ...metadata }
        }, null, 2)
      }]
    };
  }

  static error(code: string, message: string, retryable = false): { content: Array<{ type: string; text: string }> } {
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          success: false,
          errors: [{ code, message, retryable }],
          metadata: { timestamp: Date.now() }
        }, null, 2)
      }]
    };
  }
}
```

**Usage**:
```typescript
// Update all handlers
export async function handleCreateEntities(args, manager) {
  try {
    const result = await manager.createEntities(args.entities);
    return ResponseBuilder.success(result, {
      entities_affected: result.map(e => e.name)
    });
  } catch (error) {
    return ResponseBuilder.error(
      'ENTITY_CREATE_FAILED',
      error.message,
      isRetryable(error)
    );
  }
}
```

**Impact**:
- Consistent API responses
- Better error debugging
- LLM can parse responses reliably

---

## 2. Remove Debug Logging from Production (30 minutes)

**Problem**: Production code contains extensive debug logging in `addObservations.ts`

**Current**:
```typescript
process.stderr.write(`[DEBUG] addObservations handler called at ${new Date().toISOString()}\n`);
process.stderr.write(`[DEBUG] FULL ARGS: ${JSON.stringify(args, null, 2)}\n`);
// ... 20+ debug lines
```

**Solution**: Use proper logger with levels

```typescript
// Replace with
logger.debug('addObservations handler called', { args });

// Configure via environment
if (process.env.LOG_LEVEL !== 'debug') {
  // Debug logs are no-ops
}
```

**Impact**: Cleaner logs, better performance

---

## 3. Add Connection Health Check (1 hour)

**Problem**: No way to verify Neo4j connection is healthy

**Solution**: Add health check method to `Neo4jConnectionManager`

```typescript
// src/storage/neo4j/Neo4jConnectionManager.ts
export class Neo4jConnectionManager {
  private lastHealthCheck: number = 0;
  private healthCheckInterval = 30000; // 30s
  private isHealthy = false;

  /**
   * Check if connection to Neo4j is healthy
   */
  async checkHealth(): Promise<{
    healthy: boolean;
    latency_ms: number;
    error?: string;
  }> {
    const start = Date.now();

    try {
      const session = await this.getSession();
      try {
        await session.run('RETURN 1 as health');
        this.isHealthy = true;
        this.lastHealthCheck = Date.now();

        return {
          healthy: true,
          latency_ms: Date.now() - start
        };
      } finally {
        await session.close();
      }
    } catch (error) {
      this.isHealthy = false;
      return {
        healthy: false,
        latency_ms: Date.now() - start,
        error: error.message
      };
    }
  }

  /**
   * Get cached health status (updated every 30s)
   */
  isConnectionHealthy(): boolean {
    const now = Date.now();
    if (now - this.lastHealthCheck > this.healthCheckInterval) {
      // Async refresh (don't block)
      this.checkHealth().catch(() => {});
    }
    return this.isHealthy;
  }
}
```

**Add health check tool**:
```typescript
// src/server/handlers/listToolsHandler.ts
{
  name: 'health_check',
  description: 'Check health status of memory system components',
  inputSchema: {
    type: 'object',
    properties: {}
  }
}

// Handler
export async function handleHealthCheck(args, knowledgeGraphManager) {
  const health = await knowledgeGraphManager.checkHealth();
  return ResponseBuilder.success(health);
}
```

**Impact**: Better monitoring, fail-fast behavior

---

## 4. Add Pagination to read_graph (1 hour)

**Problem**: `read_graph` returns entire graph - memory risk at scale

**Current**:
```typescript
{
  name: 'read_graph',
  inputSchema: {
    type: 'object',
    properties: {
      random_string: { type: 'string' }  // Dummy param
    }
  }
}
```

**Solution**: Add pagination support

```typescript
{
  name: 'read_graph',
  description: 'Read portion of knowledge graph with pagination',
  inputSchema: {
    type: 'object',
    properties: {
      limit: {
        type: 'number',
        description: 'Max entities to return (default: 100, max: 1000)',
        default: 100
      },
      offset: {
        type: 'number',
        description: 'Number of entities to skip (default: 0)',
        default: 0
      },
      entity_types: {
        type: 'array',
        items: { type: 'string' },
        description: 'Filter by entity types (optional)'
      }
    }
  }
}
```

**Implementation**:
```typescript
// Neo4jStorageProvider.ts
async loadGraph(options?: {
  limit?: number;
  offset?: number;
  entityTypes?: string[];
}): Promise<KnowledgeGraph & { hasMore: boolean; total: number }> {
  const limit = Math.min(options?.limit || 100, 1000);
  const offset = options?.offset || 0;

  // Get total count
  const countResult = await this.connectionManager.executeQuery(
    `MATCH (e:Entity) ${options?.entityTypes ? 'WHERE e.entityType IN $types' : ''} RETURN count(e) as total`,
    { types: options?.entityTypes }
  );
  const total = countResult.records[0].get('total').toNumber();

  // Get paginated results
  const result = await this.connectionManager.executeQuery(
    `
    MATCH (e:Entity)
    ${options?.entityTypes ? 'WHERE e.entityType IN $types' : ''}
    RETURN e
    ORDER BY e.name
    SKIP $offset
    LIMIT $limit
    `,
    { offset, limit, types: options?.entityTypes }
  );

  // ... process entities and relations

  return {
    entities,
    relations,
    hasMore: offset + limit < total,
    total
  };
}
```

**Impact**: Memory safety, scalability

---

## 5. Expose Neo4j Pool Configuration (30 minutes)

**Problem**: Using Neo4j driver defaults with no tuning

**Current**:
```typescript
this.driver = neo4j.driver(
  this.config.uri,
  neo4j.auth.basic(this.config.username, this.config.password),
  {}  // Empty config
);
```

**Solution**: Add pool configuration

```typescript
// src/storage/neo4j/Neo4jConfig.ts
export interface Neo4jConfig {
  // ... existing fields

  // Pool configuration
  maxConnectionPoolSize?: number;        // Default: 50
  connectionAcquisitionTimeout?: number; // Default: 60000ms
  maxTransactionRetryTime?: number;      // Default: 30000ms
  connectionTimeout?: number;            // Default: 30000ms
}

export const DEFAULT_NEO4J_CONFIG: Neo4jConfig = {
  // ... existing defaults
  maxConnectionPoolSize: 50,
  connectionAcquisitionTimeout: 60000,
  maxTransactionRetryTime: 30000,
  connectionTimeout: 30000
};

// Neo4jConnectionManager.ts
constructor(config?: Partial<Neo4jConfig>) {
  this.config = { ...DEFAULT_NEO4J_CONFIG, ...config };

  this.driver = neo4j.driver(
    this.config.uri,
    neo4j.auth.basic(this.config.username, this.config.password),
    {
      maxConnectionPoolSize: this.config.maxConnectionPoolSize,
      connectionAcquisitionTimeout: this.config.connectionAcquisitionTimeout,
      maxTransactionRetryTime: this.config.maxTransactionRetryTime,
      connectionTimeout: this.config.connectionTimeout,
      disableLosslessIntegers: true  // Convert Neo4j integers to JS numbers
    }
  );
}
```

**Environment variables**:
```bash
NEO4J_MAX_POOL_SIZE=100
NEO4J_CONNECTION_TIMEOUT=30000
NEO4J_ACQUISITION_TIMEOUT=60000
NEO4J_RETRY_TIMEOUT=30000
```

**Impact**: Better performance tuning, production readiness

---

## 6. Unified Search Tool (2 hours)

**Problem**: Confusion between `search_nodes`, `semantic_search`, `open_nodes`

**Solution**: Single unified search tool

```typescript
{
  name: 'search',
  description: 'Search knowledge graph with multiple modes',
  inputSchema: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Search query'
      },
      mode: {
        type: 'string',
        enum: ['semantic', 'keyword', 'hybrid', 'exact'],
        description: 'Search mode (default: hybrid)',
        default: 'hybrid'
      },
      filters: {
        type: 'object',
        properties: {
          entity_types: {
            type: 'array',
            items: { type: 'string' }
          },
          time_range: {
            type: 'array',
            items: { type: 'number' },
            minItems: 2,
            maxItems: 2,
            description: '[start_timestamp, end_timestamp]'
          },
          confidence_min: {
            type: 'number',
            description: 'Minimum confidence threshold (0.0-1.0)'
          }
        }
      },
      limit: {
        type: 'number',
        default: 10,
        description: 'Maximum results to return'
      },
      include_relations: {
        type: 'boolean',
        default: true,
        description: 'Include relations in results'
      }
    },
    required: ['query']
  }
}
```

**Handler**:
```typescript
export async function handleSearch(args, knowledgeGraphManager) {
  const mode = args.mode || 'hybrid';
  const options = {
    limit: args.limit || 10,
    includeRelations: args.include_relations !== false,
    filters: args.filters || {}
  };

  let result: KnowledgeGraph;

  switch (mode) {
    case 'exact':
      result = await knowledgeGraphManager.openNodes([args.query]);
      break;
    case 'keyword':
      result = await knowledgeGraphManager.searchNodes(args.query, options);
      break;
    case 'semantic':
      result = await knowledgeGraphManager.search(args.query, {
        semanticSearch: true,
        ...options
      });
      break;
    case 'hybrid':
    default:
      result = await knowledgeGraphManager.search(args.query, {
        hybridSearch: true,
        ...options
      });
  }

  return ResponseBuilder.success(result, {
    entities_affected: result.entities.map(e => e.name),
    relations_affected: result.relations.length
  });
}
```

**Deprecation Plan**:
1. Add new unified `search` tool
2. Mark old tools as deprecated in docs
3. Keep old tools for 2 versions
4. Remove in v0.6.0

**Impact**: Clearer API, less confusion for LLMs

---

## 7. Add Basic Metrics (1 hour)

**Problem**: No observability into system behavior

**Solution**: Simple metrics collection

```typescript
// src/utils/metrics.ts
export class Metrics {
  private counters = new Map<string, number>();
  private histograms = new Map<string, number[]>();

  increment(name: string, labels: Record<string, string> = {}, value = 1) {
    const key = this.buildKey(name, labels);
    this.counters.set(key, (this.counters.get(key) || 0) + value);

    if (process.env.LOG_METRICS) {
      logger.debug('Metric', { name, labels, value });
    }
  }

  recordTime(name: string, labels: Record<string, string> = {}, value: number) {
    const key = this.buildKey(name, labels);
    const values = this.histograms.get(key) || [];
    values.push(value);
    this.histograms.set(key, values);
  }

  getStats() {
    const stats: Record<string, unknown> = {};

    // Counters
    for (const [key, value] of this.counters.entries()) {
      stats[key] = value;
    }

    // Histograms (calculate percentiles)
    for (const [key, values] of this.histograms.entries()) {
      stats[key] = {
        count: values.length,
        avg: values.reduce((a, b) => a + b, 0) / values.length,
        p50: this.percentile(values, 0.5),
        p95: this.percentile(values, 0.95),
        p99: this.percentile(values, 0.99)
      };
    }

    return stats;
  }

  private buildKey(name: string, labels: Record<string, string>): string {
    const labelStr = Object.entries(labels)
      .map(([k, v]) => `${k}="${v}"`)
      .join(',');
    return labelStr ? `${name}{${labelStr}}` : name;
  }

  private percentile(values: number[], p: number): number {
    const sorted = values.slice().sort((a, b) => a - b);
    const index = Math.ceil(sorted.length * p) - 1;
    return sorted[index];
  }
}

export const metrics = new Metrics();
```

**Usage**:
```typescript
// Instrument tool handlers
export async function handleCreateEntities(args, manager) {
  const start = Date.now();

  try {
    const result = await manager.createEntities(args.entities);

    metrics.increment('tool.calls', { tool: 'create_entities', status: 'success' });
    metrics.recordTime('tool.duration_ms', { tool: 'create_entities' }, Date.now() - start);

    return ResponseBuilder.success(result);
  } catch (error) {
    metrics.increment('tool.calls', { tool: 'create_entities', status: 'error' });
    throw error;
  }
}

// Add metrics endpoint (debug mode)
{
  name: 'get_metrics',
  description: 'Get system metrics and performance stats',
  inputSchema: { type: 'object', properties: {} }
}
```

**Impact**: Performance insights, bottleneck identification

---

## 8. Fix SQLite Job Queue Adapter (30 minutes)

**Problem**: Hacky adapter in `index.ts` to make EmbeddingJobManager work with Neo4j

**Current**:
```typescript
const adaptedStorageProvider = {
  ...storageProvider,
  db: {
    exec: (sql: string) => { /* no-op */ },
    prepare: () => ({ run: () => null, all: () => [], get: () => null })
  }
}
```

**Solution**: Quick fix - Make EmbeddingJobManager storage-agnostic

```typescript
// src/embeddings/JobStorage.ts
export interface JobStorage {
  createJob(job: Omit<EmbeddingJob, 'id'>): Promise<string>;
  getJobs(status: JobStatus, limit: number): Promise<EmbeddingJob[]>;
  updateJob(jobId: string, updates: Partial<EmbeddingJob>): Promise<void>;
  deleteJobs(threshold: number): Promise<number>;
}

// src/embeddings/SQLiteJobStorage.ts
export class SQLiteJobStorage implements JobStorage {
  constructor(private db: any) {}

  async createJob(job: Omit<EmbeddingJob, 'id'>): Promise<string> {
    const jobId = uuidv4();
    const stmt = this.db.prepare(`INSERT INTO embedding_jobs ...`);
    stmt.run(jobId, job.entity_name, job.status, ...);
    return jobId;
  }

  // ... implement other methods
}

// src/embeddings/Neo4jJobStorage.ts (future)
export class Neo4jJobStorage implements JobStorage {
  constructor(private connectionManager: Neo4jConnectionManager) {}

  async createJob(job: Omit<EmbeddingJob, 'id'>): Promise<string> {
    const jobId = uuidv4();
    await this.connectionManager.executeQuery(
      `CREATE (j:EmbeddingJob {
        id: $id,
        entity_name: $entity_name,
        status: $status,
        priority: $priority,
        created_at: timestamp()
      })`,
      { id: jobId, ...job }
    );
    return jobId;
  }

  // ... implement other methods
}

// EmbeddingJobManager.ts - Use JobStorage
export class EmbeddingJobManager {
  constructor(
    private storageProvider: StorageProvider,
    private embeddingService: EmbeddingService,
    private jobStorage: JobStorage,  // New parameter
    rateLimiterOptions?: RateLimiterOptions,
    cacheOptions?: CacheOptions,
    logger?: Logger
  ) {
    // Remove SQLite initialization
    // Use jobStorage instead
  }
}
```

**Impact**: Cleaner architecture, easier to migrate to Neo4j jobs

---

## Implementation Priority

1. **Standardize Error Responses** (2h) - Foundation for all handlers
2. **Remove Debug Logging** (30m) - Clean up immediately
3. **Add Pagination to read_graph** (1h) - Prevent memory issues
4. **Add Connection Health Check** (1h) - Better monitoring
5. **Expose Pool Configuration** (30m) - Performance tuning
6. **Add Basic Metrics** (1h) - Observability
7. **Fix Job Queue Adapter** (30m) - Technical debt
8. **Unified Search Tool** (2h) - Better UX

**Total Time**: ~8.5 hours
**Impact**: Significant improvement in code quality, monitoring, and API usability
