import { logger } from '../../utils/logger.js';

/**
 * Cache entry with TTL
 */
interface CacheEntry<T> {
  value: T;
  timestamp: number;
}

/**
 * LRU Cache for Neo4j entities with TTL support
 */
export class Neo4jEntityCache {
  private cache: Map<string, CacheEntry<unknown>>;
  private readonly maxSize: number;
  private readonly ttlMs: number;

  /**
   * Create a new Neo4j entity cache
   * @param maxSize Maximum number of entities to cache (default: 10,000)
   * @param ttlMinutes Time to live in minutes (default: 5)
   */
  constructor(maxSize: number = 10000, ttlMinutes: number = 5) {
    this.cache = new Map();
    this.maxSize = maxSize;
    this.ttlMs = ttlMinutes * 60 * 1000;

    logger.info('Neo4jEntityCache initialized', {
      maxSize: this.maxSize,
      ttlMinutes,
    });
  }

  /**
   * Get an entity from the cache
   * @param key Cache key (typically entity name)
   * @returns The cached value or null if not found or expired
   */
  get<T>(key: string): T | null {
    const entry = this.cache.get(key);

    if (!entry) {
      return null;
    }

    // Check if entry has expired
    const now = Date.now();
    if (now - entry.timestamp > this.ttlMs) {
      this.cache.delete(key);
      logger.debug('Cache entry expired', { key });
      return null;
    }

    // Move to end (most recently used)
    this.cache.delete(key);
    this.cache.set(key, entry);

    logger.debug('Cache hit', { key });
    return entry.value as T;
  }

  /**
   * Set an entity in the cache
   * @param key Cache key (typically entity name)
   * @param value The value to cache
   */
  set<T>(key: string, value: T): void {
    // If cache is full, remove least recently used item
    if (this.cache.size >= this.maxSize && !this.cache.has(key)) {
      const firstKey = this.cache.keys().next().value as string | undefined;
      if (firstKey) {
        this.cache.delete(firstKey);
        logger.debug('Cache eviction (LRU)', { evictedKey: firstKey });
      }
    }

    // Remove old entry if exists (to reorder)
    if (this.cache.has(key)) {
      this.cache.delete(key);
    }

    // Add new entry
    const entry: CacheEntry<T> = {
      value,
      timestamp: Date.now(),
    };

    this.cache.set(key, entry);
    logger.debug('Cache set', { key, cacheSize: this.cache.size });
  }

  /**
   * Invalidate a single cache entry
   * @param key Cache key to invalidate
   */
  invalidate(key: string): void {
    const existed = this.cache.delete(key);
    if (existed) {
      logger.debug('Cache invalidated', { key });
    }
  }

  /**
   * Invalidate multiple cache entries
   * @param keys Array of cache keys to invalidate
   */
  invalidateMany(keys: string[]): void {
    let invalidatedCount = 0;
    for (const key of keys) {
      if (this.cache.delete(key)) {
        invalidatedCount++;
      }
    }
    if (invalidatedCount > 0) {
      logger.debug('Cache invalidated multiple entries', {
        count: invalidatedCount,
        keys,
      });
    }
  }

  /**
   * Clear all cache entries
   */
  clear(): void {
    const size = this.cache.size;
    this.cache.clear();
    logger.info('Cache cleared', { previousSize: size });
  }

  /**
   * Warm the cache with frequently accessed entities
   * @param entities Array of entities to pre-load into cache
   */
  warm<T>(entities: Array<{ name: string; data: T }>): void {
    for (const entity of entities) {
      this.set(entity.name, entity.data);
    }
    logger.info('Cache warmed', { entityCount: entities.length });
  }

  /**
   * Get cache statistics
   */
  getStats(): {
    size: number;
    maxSize: number;
    ttlMs: number;
    utilizationPercent: number;
  } {
    return {
      size: this.cache.size,
      maxSize: this.maxSize,
      ttlMs: this.ttlMs,
      utilizationPercent: (this.cache.size / this.maxSize) * 100,
    };
  }

  /**
   * Prune expired entries from the cache
   * This should be called periodically to clean up expired entries
   */
  pruneExpired(): number {
    const now = Date.now();
    let prunedCount = 0;

    // Convert entries to array to avoid iteration issues
    const entries = Array.from(this.cache.entries());
    for (const [key, entry] of entries) {
      if (now - entry.timestamp > this.ttlMs) {
        this.cache.delete(key);
        prunedCount++;
      }
    }

    if (prunedCount > 0) {
      logger.debug('Cache pruned expired entries', { prunedCount });
    }

    return prunedCount;
  }
}
