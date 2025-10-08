# Memento MCP Architecture Diagrams

## 1. System Overview

```
┌─────────────────────────────────────────────────────────────┐
│                      LLM Client (Claude)                     │
│                   Model Context Protocol                     │
└────────────────────────┬────────────────────────────────────┘
                         │ MCP Tools API (17 tools)
                         │
┌────────────────────────▼────────────────────────────────────┐
│                    MCP Server Layer                          │
│  ┌──────────────────────────────────────────────────────┐   │
│  │         Tool Handlers (toolHandlers/)                │   │
│  │  • create_entities    • semantic_search             │   │
│  │  • create_relations   • add_observations            │   │
│  │  • read_graph         • delete_entities             │   │
│  └──────────────────┬───────────────────────────────────┘   │
│                     │                                        │
│  ┌──────────────────▼───────────────────────────────────┐   │
│  │      KnowledgeGraphManager (Core Orchestrator)      │   │
│  │  • Entity lifecycle    • Search coordination        │   │
│  │  • Relation management • Vector operations          │   │
│  │  • Transaction control • Temporal queries           │   │
│  └──┬────────────────┬────────────────┬─────────────────┘   │
└─────┼────────────────┼────────────────┼─────────────────────┘
      │                │                │
      │                │                └──────────────┐
      │                │                               │
┌─────▼──────────┐ ┌──▼────────────────┐  ┌──────────▼──────────┐
│  Storage Layer │ │ Embedding Pipeline │  │   Vector Store      │
├────────────────┤ ├────────────────────┤  ├─────────────────────┤
│ StorageProvider│ │EmbeddingJobManager│  │  VectorStore        │
│   Interface    │ │  (Job Queue)       │  │   Interface         │
│                │ │                    │  │                     │
│ Implementations│ │ • Rate Limiter    │  │ Implementation:     │
│ • Neo4j (main) │ │ • LRU Cache       │  │ • Neo4jVectorStore  │
│ • File (dep.)  │ │ • Retry Logic     │  │                     │
└───────┬────────┘ └────────┬───────────┘  └──────────┬──────────┘
        │                   │                         │
        │                   │                         │
┌───────▼──────────────────┴──────────────────────────▼──────────┐
│                  Neo4j Database Cluster                         │
│  ┌─────────────┐  ┌──────────────┐  ┌─────────────────────┐   │
│  │   Entities  │  │  Relations   │  │  Vector Index       │   │
│  │  (Nodes)    │  │  (Edges)     │  │  (Embeddings)       │   │
│  │             │  │              │  │                     │   │
│  │ • name      │  │ • from/to    │  │ • 1536 dimensions   │   │
│  │ • type      │  │ • type       │  │ • cosine similarity │   │
│  │ • obs[]     │  │ • strength   │  │                     │   │
│  │ • version   │  │ • confidence │  │                     │   │
│  │ • temporal  │  │ • metadata   │  │                     │   │
│  └─────────────┘  └──────────────┘  └─────────────────────┘   │
└──────────────────────────────────────────────────────────────┘
         │                                        │
         └─────────┬──────────────────────────────┘
                   │
         ┌─────────▼──────────┐
         │  External Services │
         ├────────────────────┤
         │ • OpenAI API       │
         │ • Anthropic API    │
         │ • Cohere API       │
         │ • Ollama (local)   │
         └────────────────────┘
```

---

## 2. Data Flow: Entity Creation

```
LLM → create_entities([{name: "Alice", type: "Person", observations: [...]}])
  │
  ▼
┌─────────────────────────────────────────────────────────────┐
│ Tool Handler: handleCreateEntities()                        │
│  - Validate input schema                                    │
│  - Extract entities array                                   │
└───────────────────────┬─────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────┐
│ KnowledgeGraphManager.createEntities()                      │
│  1. Load existing graph                                     │
│  2. Deduplicate entities (merge observations)               │
│  3. Filter to new entities only                             │
└───────────────┬─────────────────────────────────────────────┘
                │
        ┌───────┴────────┐
        │                │
        ▼                ▼
┌──────────────┐   ┌──────────────────────────────────────┐
│ Neo4j        │   │ Embedding Pipeline                  │
│ Storage      │   ├─────────────────────────────────────┤
│              │   │ EmbeddingJobManager                 │
│ CREATE (:E)  │   │  1. scheduleEntityEmbedding()       │
│   SET props  │   │     - Insert job (pending)          │
│   RETURN e   │   │     - Priority queue                │
│              │   │                                     │
└──────┬───────┘   │  2. processJobs() [async, polled]  │
       │           │     - Get pending jobs              │
       │           │     - Check rate limiter            │
       │           │     - Generate embedding            │
       │           │     - Cache result                  │
       │           │                                     │
       │           │  3. Store embedding                 │
       │           │     - Update entity.embedding       │
       │           │     - Add to vector index           │
       │           └──────────────┬──────────────────────┘
       │                          │
       ▼                          ▼
┌──────────────────────────────────────────────┐
│           Neo4j Database                     │
│  ┌────────────────┐    ┌──────────────────┐ │
│  │ Entity Node    │    │ Vector Index     │ │
│  │ • name         │    │ • entity_name    │ │
│  │ • type         │    │ • embedding[1536]│ │
│  │ • observations │    │ • metadata       │ │
│  │ • embedding    │    └──────────────────┘ │
│  └────────────────┘                          │
└──────────────────────────────────────────────┘
       │
       ▼
  Return created entities to LLM
```

---

## 3. Data Flow: Semantic Search

```
LLM → semantic_search({query: "software engineers", limit: 10})
  │
  ▼
┌─────────────────────────────────────────────────────────────┐
│ Tool Handler: handleCallToolRequest()                       │
│  - Route to semantic_search handler                         │
└───────────────────────┬─────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────┐
│ KnowledgeGraphManager.search()                              │
│  - Detect semantic search request                           │
│  - Call semanticSearch() method                             │
└───────────────┬─────────────────────────────────────────────┘
                │
                ▼
┌─────────────────────────────────────────────────────────────┐
│ EmbeddingService.generateEmbedding(query)                   │
│  ┌──────────────────────────────────────────────────────┐   │
│  │ Check LRU cache: hash(query) → cached embedding?    │   │
│  │   YES → Return cached [1536-dim vector]             │   │
│  │   NO  → Call OpenAI API                             │   │
│  │         - text-embedding-3-small                     │   │
│  │         - Rate limited (60/min)                      │   │
│  │         - Cache result (TTL: 1 hour)                │   │
│  └──────────────────────────────────────────────────────┘   │
└───────────────┬─────────────────────────────────────────────┘
                │ [query_vector: number[1536]]
                ▼
┌─────────────────────────────────────────────────────────────┐
│ Neo4jVectorStore.search(query_vector)                       │
│  CALL db.index.vector.queryNodes(                           │
│    'entity_embeddings',                                     │
│    $limit,                                                  │
│    $query_vector                                            │
│  )                                                          │
│  YIELD node, score                                          │
│  WHERE score >= $minSimilarity                              │
│  RETURN node.name, score                                    │
│  ORDER BY score DESC                                        │
└───────────────┬─────────────────────────────────────────────┘
                │ [matches: Array<{name, score}>]
                ▼
┌─────────────────────────────────────────────────────────────┐
│ KnowledgeGraphManager.openNodes(entityNames)                │
│  - Fetch full entity details                                │
│  - Fetch connected relations                                │
│  - Attach similarity scores                                 │
└───────────────┬─────────────────────────────────────────────┘
                │
                ▼
    Return {entities: [...], relations: [...], total: N}
```

---

## 4. Async Job Processing Architecture

```
┌─────────────────────────────────────────────────────────┐
│              Embedding Job Lifecycle                    │
└─────────────────────────────────────────────────────────┘

Entity Created → scheduleEntityEmbedding(name, priority)
                            │
                            ▼
                 ┌──────────────────────┐
                 │   SQLite Job Queue   │  ← ISSUE: Should use Neo4j
                 │  (embedding_jobs)    │
                 ├──────────────────────┤
                 │ id: uuid             │
                 │ entity_name: string  │
                 │ status: JobStatus    │
                 │ priority: number     │
                 │ attempts: number     │
                 │ created_at: timestamp│
                 └──────────┬───────────┘
                            │
                            ▼
              ┌─────────────────────────────────┐
              │ Status Transition Flow          │
              ├─────────────────────────────────┤
              │ pending → processing            │
              │    ↓           ↓                │
              │    └→ completed                 │
              │        OR                       │
              │      failed (retry if < max)    │
              │        ↓                        │
              │      pending (retry)            │
              └─────────────┬───────────────────┘
                            │
                            ▼
         ┌──────────────────────────────────────────┐
         │   setInterval(processJobs, 10000ms)      │  ← ISSUE: Polling
         │                                          │
         │   1. SELECT * FROM jobs                  │
         │      WHERE status = 'pending'            │
         │      ORDER BY priority DESC, created ASC │
         │      LIMIT 10                            │
         │                                          │
         │   2. For each job:                       │
         │      ┌─────────────────────────────┐     │
         │      │ Rate Limiter Check          │     │
         │      │ • Token bucket (60/min)     │     │
         │      │ • Refill every minute       │     │
         │      └──────────┬──────────────────┘     │
         │                 │ Token available?       │
         │                 ▼                        │
         │      ┌─────────────────────────────┐     │
         │      │ Generate Embedding          │     │
         │      │ • Fetch entity data         │     │
         │      │ • Prepare text              │     │
         │      │ • Call EmbeddingService     │     │
         │      │ • Cache result (MD5 hash)   │     │
         │      └──────────┬──────────────────┘     │
         │                 │                        │
         │                 ▼                        │
         │      ┌─────────────────────────────┐     │
         │      │ Store Vector                │     │
         │      │ • Update entity.embedding   │     │
         │      │ • Add to vector index       │     │
         │      │ • Mark job completed        │     │
         │      └─────────────────────────────┘     │
         └──────────────────────────────────────────┘

Issues:
  1. Fixed 10-second polling → Up to 10s latency
  2. Sequential processing → No parallelism
  3. SQLite job queue → Can't scale horizontally
  4. No backpressure handling → Queue grows unbounded
```

---

## 5. Storage Provider Architecture

```
┌───────────────────────────────────────────────────────────┐
│              StorageProvider Interface                    │
│                 (20+ methods)                             │
├───────────────────────────────────────────────────────────┤
│ Core Operations:                                          │
│  • createEntities(entities: Entity[])                     │
│  • createRelations(relations: Relation[])                 │
│  • addObservations(obs: Observation[])                    │
│  • deleteEntities(names: string[])                        │
│  • searchNodes(query: string)                             │
│  • openNodes(names: string[])                             │
│                                                           │
│ Optional Capabilities:                                    │
│  • getEntityHistory?(name: string)                        │
│  • getRelationHistory?(from, to, type)                    │
│  • getGraphAtTime?(timestamp: number)                     │
│  • semanticSearch?(query, options)                        │
│  • findSimilarEntities?(vector, limit)                    │
└─────────────┬─────────────────┬───────────────────────────┘
              │                 │
    ┌─────────▼─────┐   ┌───────▼──────────────┐
    │ File Storage  │   │  Neo4j Storage       │
    │  (Deprecated) │   │    (Primary)         │
    └───────────────┘   └──────────────────────┘
                                │
                ┌───────────────┼───────────────┐
                │               │               │
        ┌───────▼────────┐ ┌───▼────────┐ ┌───▼──────────┐
        │ Connection     │ │  Schema    │ │  Batch       │
        │   Manager      │ │  Manager   │ │  Processor   │
        ├────────────────┤ ├────────────┤ ├──────────────┤
        │ • Driver pool  │ │• Indexes   │ │• UNWIND ops  │
        │ • Session mgmt │ │• Constraints│ │• Concurrency │
        │ • Health check │ │• Migrations│ │• Tx batching │
        └────────────────┘ └────────────┘ └──────────────┘
```

---

## 6. Proposed: Improved Async Architecture

```
┌───────────────────────────────────────────────────────────┐
│         Event-Driven Job Processing (Proposed)            │
└───────────────────────────────────────────────────────────┘

Entity Created
      │
      ▼
scheduleEntityEmbedding(name, priority)
      │
      ├─→ Insert job into Neo4j
      │
      └─→ Emit 'job:scheduled' event
              │
              ▼
      ┌─────────────────────────────────┐
      │   Job Processor (Event-Driven)  │
      │                                 │
      │   EventEmitter.on('job:scheduled', async () => {
      │                                 │
      │     while (await shouldProcessMore()) {
      │       const batch = await getNextBatch(10);
      │                                 │
      │       await Promise.all(       │
      │         batch.map(job =>       │
      │           processJob(job)      │
      │         )                      │
      │       );                       │
      │     }                          │
      │   });                          │
      │                                 │
      └─────────────────────────────────┘
              │
              ├─→ Parallel processing (concurrency: 3)
              ├─→ Rate limiter enforced per worker
              └─→ Backpressure aware (queue depth check)

Benefits:
  • <100ms latency (vs 10s avg)
  • Parallel processing (3x throughput)
  • Backpressure handling
  • Better resource utilization
```

---

## 7. Proposed: Composite API Operations

```
Current: Multiple Tool Calls
────────────────────────────
LLM: "Remember Alice is a software engineer at TechCorp"

1. create_entities([{
     name: "Alice",
     type: "Person",
     observations: ["Software engineer"]
   }])

2. create_entities([{
     name: "TechCorp",
     type: "Organization",
     observations: ["Technology company"]
   }])

3. create_relations([{
     from: "Alice",
     to: "TechCorp",
     type: "works_at"
   }])

4. add_observations({
     observations: [{
       entityName: "Alice",
       contents: ["Professional title: Software Engineer"]
     }]
   })

Total: 4 tool calls


Proposed: Single Tool Call
───────────────────────────
LLM: "Remember Alice is a software engineer at TechCorp"

remember({
  context: "Alice is a software engineer at TechCorp",
  auto_extract: true,    // LLM or NER extracts entities
  entities: [
    {name: "Alice", type: "Person"},
    {name: "TechCorp", type: "Organization"}
  ],
  relations: [
    {from: "Alice", to: "TechCorp", type: "works_at"}
  ],
  facts: [
    "Alice is a software engineer",
    "Alice works at TechCorp"
  ]
})

Total: 1 tool call
Backend: Atomic transaction (all or nothing)
```

---

## 8. Current vs Proposed: Consistency Model

```
Current State (Eventual Consistency Issues)
────────────────────────────────────────────

Time  │ Graph Store │ Job Queue │ Vector Store
──────┼─────────────┼───────────┼──────────────
T0    │ Alice ✓     │           │
T1    │             │ Job-123 ✓ │
T2-T12│             │ [polling] │
T12   │             │ Processing│
T13   │             │ Completed │ Alice vec ✓
      │             │           │
ISSUE: 13s gap where entity exists without embedding
RISK:  Semantic search misses Alice during T0-T13


Proposed State (Stronger Consistency)
──────────────────────────────────────

Time  │ Graph Store │ Job Queue │ Vector Store │ State
──────┼─────────────┼───────────┼──────────────┼──────
T0    │ Alice ✓     │ Job-123 ✓ │              │ PENDING
      │ (tx begin)  │ (same tx) │              │
      │ (tx commit) │           │              │
T0+1  │             │[event fired]             │
T0+2  │             │Processing │              │ PROCESSING
T0+3  │ embedding✓  │ Completed │ Alice vec ✓  │ READY
      │ (atomic)    │           │ (atomic)     │

Benefits:
  • <3s total latency
  • Atomic entity + job creation
  • Event-driven (no polling)
  • Consistency guarantee: entity.status field tracks state
```

---

## 9. Scaling Architecture (Proposed)

```
                      ┌─────────────────┐
                      │  Load Balancer  │
                      └────────┬────────┘
                               │
          ┌────────────────────┼────────────────────┐
          │                    │                    │
    ┌─────▼─────┐        ┌─────▼─────┐       ┌─────▼─────┐
    │ MCP Node 1│        │ MCP Node 2│       │ MCP Node 3│
    │ (Stateless)        │ (Stateless)       │ (Stateless)
    └─────┬─────┘        └─────┬─────┘       └─────┬─────┘
          │                    │                    │
          └────────────────────┼────────────────────┘
                               │
                    ┌──────────┴──────────┐
                    │                     │
              ┌─────▼─────┐         ┌─────▼─────┐
              │   Redis   │         │  Kafka    │
              │  (Cache)  │         │ (Events)  │
              └───────────┘         └───────────┘
                                          │
                    ┌─────────────────────┘
                    │
          ┌─────────┴──────────┐
          │                    │
    ┌─────▼─────┐        ┌─────▼─────┐
    │  Worker 1 │        │  Worker 2 │
    │ (Embeddings)       │ (Embeddings)
    └─────┬─────┘        └─────┬─────┘
          │                    │
          └────────────────────┼────────────────────┐
                               │                    │
                    ┌──────────▼────────┐   ┌───────▼────────┐
                    │ Neo4j Primary     │   │ OpenAI API     │
                    │ (Write + Read)    │   │ (Embeddings)   │
                    └──────────┬────────┘   └────────────────┘
                               │
          ┌────────────────────┼────────────────────┐
          │                    │                    │
    ┌─────▼─────┐        ┌─────▼─────┐       ┌─────▼─────┐
    │Neo4j Read │        │Neo4j Read │       │Neo4j Read │
    │ Replica 1 │        │ Replica 2 │       │ Replica 3 │
    └───────────┘        └───────────┘       └───────────┘

Key Points:
  • Stateless MCP nodes (horizontally scalable)
  • Redis for distributed caching
  • Kafka for event streaming (job scheduling)
  • Dedicated workers for embedding generation
  • Read replicas for query load distribution
  • Neo4j cluster for high availability
```

---

## 10. Critical Path: Implementation Roadmap

```
Phase 1: Foundation (Week 1-2)
├── Standardize error handling
│   └── Structured errors, codes, retryable flags
├── Fix consistency issues
│   ├── Saga pattern for multi-step ops
│   └── Atomic entity + job creation
└── Add health checks
    └── Component status monitoring

Phase 2: API Simplification (Week 3-4)
├── Add composite operations
│   ├── remember() tool
│   ├── recall() tool
│   └── forget() tool
├── Consolidate search
│   └── Unified search() with mode param
└── Standardize responses
    └── Common envelope format

Phase 3: Async Improvements (Week 5-6)
├── Event-driven job processing
│   └── Replace polling with EventEmitter
├── Move job queue to Neo4j
│   └── Remove SQLite dependency
└── Add backpressure handling
    └── Queue depth monitoring

Phase 4: Scaling Prep (Week 7-8)
├── Multi-level caching
│   ├── Redis integration
│   └── Read-through cache
├── Connection pool tuning
│   └── Neo4j configuration
└── Observability
    ├── Metrics
    ├── Tracing
    └── Dashboards

Phase 5: Production Hardening (Week 9-10)
├── Security
│   ├── Authentication
│   └── Rate limiting per tenant
├── Documentation
│   └── API guide, deployment guide
└── Load testing
    └── 1000 req/s target
```

---

## Summary

The architecture is **solid but needs refinement** for production use. Key improvements:

1. **API Layer**: Simplify for LLM usability (composite operations)
2. **Async Patterns**: Event-driven processing, better consistency
3. **Scalability**: Externalize state, add caching layer
4. **Observability**: Metrics, tracing, health checks

**Current Grade**: 7/10
**Post-Improvements**: 9/10 (Production-ready)
