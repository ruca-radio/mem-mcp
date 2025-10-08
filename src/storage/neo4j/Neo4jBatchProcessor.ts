import neo4j from 'neo4j-driver';
import { logger } from '../../utils/logger.js';
import type { Neo4jConnectionManager } from './Neo4jConnectionManager.js';
import pLimit from 'p-limit';

export interface BatchOperationOptions {
  /**
   * Maximum number of concurrent operations
   */
  concurrency?: number;
  
  /**
   * Batch size for database operations
   */
  batchSize?: number;
  
  /**
   * Transaction timeout in milliseconds
   */
  transactionTimeout?: number;
  
  /**
   * Progress callback
   */
  onProgress?: (processed: number, total: number) => void;
}

export interface BatchResult {
  successful: number;
  failed: number;
  errors: Error[];
  totalTime: number;
}

/**
 * Handles efficient batch processing for Neo4j operations
 */
export class Neo4jBatchProcessor {
  private connectionManager: Neo4jConnectionManager;
  private defaultOptions: Required<BatchOperationOptions> = {
    concurrency: 3,
    batchSize: 100,
    transactionTimeout: 30000,
    onProgress: () => {},
  };

  constructor(connectionManager: Neo4jConnectionManager) {
    this.connectionManager = connectionManager;
  }

  /**
   * Batch create entities with embeddings
   */
  async batchCreateEntitiesWithEmbeddings(
    entities: Array<{
      name: string;
      entityType: string;
      observations: string[];
      embedding: number[];
    }>,
    options: BatchOperationOptions = {}
  ): Promise<BatchResult> {
    const opts = { ...this.defaultOptions, ...options };
    const startTime = Date.now();
    
    logger.info(`Starting batch entity creation for ${entities.length} entities`);

    let successful = 0;
    let failed = 0;
    const errors: Error[] = [];

    // Create batches
    const batches: typeof entities[] = [];
    for (let i = 0; i < entities.length; i += opts.batchSize) {
      batches.push(entities.slice(i, i + opts.batchSize));
    }

    // Create concurrency limiter
    const limit = pLimit(opts.concurrency);

    // Process batches
    const batchPromises = batches.map((batch, batchIndex) =>
      limit(async () => {
        const session = await this.connectionManager.getSession();
        const tx = session.beginTransaction({
          timeout: opts.transactionTimeout,
        });

        try {
          // Create all entities in the batch
          for (const entity of batch) {
            await tx.run(
              `
              CREATE (e:Entity {
                name: $name,
                entityType: $entityType,
                observations: $observations,
                embedding: $embedding,
                createdAt: timestamp(),
                updatedAt: timestamp(),
                version: 1
              })
              `,
              {
                name: entity.name,
                entityType: entity.entityType,
                observations: entity.observations,
                embedding: entity.embedding,
              }
            );
          }

          await tx.commit();
          successful += batch.length;
          
          // Report progress
          const processed = Math.min((batchIndex + 1) * opts.batchSize, entities.length);
          opts.onProgress(processed, entities.length);
          
        } catch (error) {
          await tx.rollback();
          failed += batch.length;
          errors.push(error as Error);
          logger.error(`Batch ${batchIndex} failed`, error);
        } finally {
          await session.close();
        }
      })
    );

    await Promise.all(batchPromises);

    const totalTime = Date.now() - startTime;
    
    logger.info(`Batch entity creation completed`, {
      successful,
      failed,
      totalTime: `${totalTime}ms`,
      averageTime: `${(totalTime / entities.length).toFixed(2)}ms per entity`
    });

    return { successful, failed, errors, totalTime };
  }

  /**
   * Batch update entity embeddings
   */
  async batchUpdateEmbeddings(
    updates: Array<{
      entityName: string;
      embedding: number[];
    }>,
    options: BatchOperationOptions = {}
  ): Promise<BatchResult> {
    const opts = { ...this.defaultOptions, ...options };
    const startTime = Date.now();
    
    logger.info(`Starting batch embedding update for ${updates.length} entities`);

    let successful = 0;
    let failed = 0;
    const errors: Error[] = [];

    // Create batches
    const batches: typeof updates[] = [];
    for (let i = 0; i < updates.length; i += opts.batchSize) {
      batches.push(updates.slice(i, i + opts.batchSize));
    }

    // Create concurrency limiter
    const limit = pLimit(opts.concurrency);

    // Process batches
    const batchPromises = batches.map((batch, batchIndex) =>
      limit(async () => {
        const session = await this.connectionManager.getSession();
        const tx = session.beginTransaction({
          timeout: opts.transactionTimeout,
        });

        try {
          // Update all embeddings in the batch
          const result = await tx.run(
            `
            UNWIND $updates AS update
            MATCH (e:Entity {name: update.entityName})
            SET e.embedding = update.embedding,
                e.updatedAt = timestamp()
            RETURN count(e) as updated
            `,
            {
              updates: batch.map(u => ({
                entityName: u.entityName,
                embedding: u.embedding,
              })),
            }
          );

          const updatedCount = result.records[0]?.get('updated')?.toNumber() || 0;
          await tx.commit();
          
          successful += updatedCount;
          failed += batch.length - updatedCount;
          
          // Report progress
          const processed = Math.min((batchIndex + 1) * opts.batchSize, updates.length);
          opts.onProgress(processed, updates.length);
          
        } catch (error) {
          await tx.rollback();
          failed += batch.length;
          errors.push(error as Error);
          logger.error(`Batch ${batchIndex} failed`, error);
        } finally {
          await session.close();
        }
      })
    );

    await Promise.all(batchPromises);

    const totalTime = Date.now() - startTime;
    
    logger.info(`Batch embedding update completed`, {
      successful,
      failed,
      totalTime: `${totalTime}ms`,
      averageTime: `${(totalTime / updates.length).toFixed(2)}ms per update`
    });

    return { successful, failed, errors, totalTime };
  }

  /**
   * Batch vector similarity search
   */
  async batchVectorSearch(
    queries: Array<{
      id: string;
      embedding: number[];
    }>,
    limit: number = 10,
    minSimilarity: number = 0.6,
    options: BatchOperationOptions = {}
  ): Promise<Map<string, Array<{ name: string; score: number }>>> {
    const opts = { ...this.defaultOptions, ...options };
    const startTime = Date.now();
    
    logger.info(`Starting batch vector search for ${queries.length} queries`);

    const results = new Map<string, Array<{ name: string; score: number }>>();

    // Create concurrency limiter
    const concurrencyLimit = pLimit(opts.concurrency);

    // Process queries in parallel with concurrency control
    const queryPromises = queries.map((query) =>
      concurrencyLimit(async () => {
        const session = await this.connectionManager.getSession();
        
        try {
          const result = await session.run(
            `
            CALL db.index.vector.queryNodes(
              'entity_embeddings',
              $limit,
              $embedding
            )
            YIELD node, score
            WHERE score >= $minScore
            RETURN node.name AS name, score
            ORDER BY score DESC
            `,
            {
              limit: neo4j.int(limit),
              embedding: query.embedding,
              minScore: minSimilarity,
            }
          );

          const matches = result.records.map(record => ({
            name: record.get('name'),
            score: record.get('score'),
          }));

          results.set(query.id, matches);
        } catch (error) {
          logger.error(`Vector search failed for query ${query.id}`, error);
          results.set(query.id, []);
        } finally {
          await session.close();
        }
      })
    );

    await Promise.all(queryPromises);

    const totalTime = Date.now() - startTime;
    
    logger.info(`Batch vector search completed`, {
      queries: queries.length,
      totalTime: `${totalTime}ms`,
      averageTime: `${(totalTime / queries.length).toFixed(2)}ms per query`
    });

    return results;
  }

  /**
   * Efficiently load entities with their relations in batches
   */
  async batchLoadEntitiesWithRelations(
    entityNames: string[],
    options: BatchOperationOptions = {}
  ): Promise<{
    entities: Map<string, any>;
    relations: Array<any>;
  }> {
    const opts = { ...this.defaultOptions, ...options };
    const startTime = Date.now();
    
    logger.info(`Loading ${entityNames.length} entities with relations`);

    const entities = new Map<string, any>();
    const relations: Array<any> = [];

    // Create batches
    const batches: string[][] = [];
    for (let i = 0; i < entityNames.length; i += opts.batchSize) {
      batches.push(entityNames.slice(i, i + opts.batchSize));
    }

    // Create concurrency limiter
    const limit = pLimit(opts.concurrency);

    // Process batches
    const batchPromises = batches.map((batch, batchIndex) =>
      limit(async () => {
        const session = await this.connectionManager.getSession();
        
        try {
          // Load entities and their relations in one query
          const result = await session.run(
            `
            MATCH (e:Entity)
            WHERE e.name IN $names
            OPTIONAL MATCH (e)-[r]-(other:Entity)
            WHERE other.name IN $names
            RETURN 
              e.name as entityName,
              e.entityType as entityType,
              e.observations as observations,
              e.embedding as embedding,
              type(r) as relationType,
              startNode(r).name as fromEntity,
              endNode(r).name as toEntity,
              properties(r) as relationProps
            `,
            { names: batch }
          );

          // Process results
          for (const record of result.records) {
            const entityName = record.get('entityName');
            
            // Add entity if not already added
            if (entityName && !entities.has(entityName)) {
              entities.set(entityName, {
                name: entityName,
                entityType: record.get('entityType'),
                observations: record.get('observations'),
                embedding: record.get('embedding'),
              });
            }

            // Add relation if exists
            const relationType = record.get('relationType');
            if (relationType) {
              relations.push({
                from: record.get('fromEntity'),
                to: record.get('toEntity'),
                relationType,
                ...record.get('relationProps'),
              });
            }
          }

          // Report progress
          const processed = Math.min((batchIndex + 1) * opts.batchSize, entityNames.length);
          opts.onProgress(processed, entityNames.length);
          
        } catch (error) {
          logger.error(`Batch ${batchIndex} failed`, error);
        } finally {
          await session.close();
        }
      })
    );

    await Promise.all(batchPromises);

    const totalTime = Date.now() - startTime;
    
    logger.info(`Batch load completed`, {
      entities: entities.size,
      relations: relations.length,
      totalTime: `${totalTime}ms`
    });

    return { entities, relations };
  }
}