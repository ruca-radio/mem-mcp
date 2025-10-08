/**
 * Connection pool configuration for Neo4j driver
 */
export interface Neo4jPoolConfig {
  /**
   * Maximum number of connections in the pool
   * @default 100
   */
  maxConnectionPoolSize?: number;

  /**
   * Maximum connection lifetime in milliseconds
   * @default 3600000 (1 hour)
   */
  maxConnectionLifetime?: number;

  /**
   * Connection acquisition timeout in milliseconds
   * @default 60000 (1 minute)
   */
  connectionAcquisitionTimeout?: number;

  /**
   * Connection timeout in milliseconds
   * @default 30000 (30 seconds)
   */
  connectionTimeout?: number;

  /**
   * Maximum transaction retry time in milliseconds
   * @default 30000 (30 seconds)
   */
  maxTransactionRetryTime?: number;
}

/**
 * Configuration options for Neo4j
 */
export interface Neo4jConfig {
  /**
   * The Neo4j server URI (e.g., 'bolt://localhost:7687')
   */
  uri: string;

  /**
   * Username for authentication
   */
  username: string;

  /**
   * Password for authentication
   */
  password: string;

  /**
   * Neo4j database name
   */
  database: string;

  /**
   * Name of the vector index
   */
  vectorIndexName: string;

  /**
   * Dimensions for vector embeddings
   */
  vectorDimensions: number;

  /**
   * Similarity function to use for vector search
   */
  similarityFunction: 'cosine' | 'euclidean';

  /**
   * Connection pool configuration
   */
  poolConfig?: Neo4jPoolConfig;
}

/**
 * Default connection pool configuration
 */
export const DEFAULT_POOL_CONFIG: Neo4jPoolConfig = {
  maxConnectionPoolSize: 100,
  maxConnectionLifetime: 3600000, // 1 hour
  connectionAcquisitionTimeout: 60000, // 1 minute
  connectionTimeout: 30000, // 30 seconds
  maxTransactionRetryTime: 30000, // 30 seconds
};

/**
 * Default Neo4j configuration
 */
export const DEFAULT_NEO4J_CONFIG: Neo4jConfig = {
  uri: 'bolt://localhost:7687',
  username: 'neo4j',
  password: 'memento_password',
  database: 'neo4j',
  vectorIndexName: 'entity_embeddings',
  vectorDimensions: 1536,
  similarityFunction: 'cosine',
  poolConfig: DEFAULT_POOL_CONFIG,
};
