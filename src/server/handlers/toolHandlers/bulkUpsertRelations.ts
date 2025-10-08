import { logger } from '../../../utils/logger.js';
import type { KnowledgeGraphManager } from '../../../KnowledgeGraphManager.js';

/**
 * Handles the bulk_upsert_relations tool request with high-throughput UNWIND semantics.
 */
export async function handleBulkUpsertRelations(
  args: Record<string, unknown>,
  knowledgeGraphManager: KnowledgeGraphManager
): Promise<{ content: Array<{ type: string; text: string }> }> {
  try {
    const items = (args.items as unknown[]) || [];

    if (!Array.isArray(items)) {
      throw new Error('Invalid items: must be an array');
    }

    // Check if the method exists before calling
    if (typeof (knowledgeGraphManager as any).bulkUpsertRelations !== 'function') {
      throw new Error('bulkUpsertRelations method not available on storage provider');
    }

    const result = await (knowledgeGraphManager as any).bulkUpsertRelations(items);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    logger.error('Failed to bulk upsert relations', err);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              error: err.message,
              type: err.constructor.name,
            },
            null,
            2
          ),
        },
      ],
    };
  }
}
