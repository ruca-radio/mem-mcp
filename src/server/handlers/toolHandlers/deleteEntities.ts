import type { KnowledgeGraphManager } from '../../../KnowledgeGraphManager.js';
import { ResponseBuilder, type ToolResponse } from '../ResponseBuilder.js';

/**
 * Handles the delete_entities tool request
 * @param args The arguments for the tool request
 * @param knowledgeGraphManager The KnowledgeGraphManager instance
 * @returns A response object with the success message
 */
export async function handleDeleteEntities(
  args: Record<string, unknown>,
  knowledgeGraphManager: KnowledgeGraphManager
): Promise<ToolResponse> {
  const startTime = Date.now();

  try {
    if (!args.entityNames || !Array.isArray(args.entityNames)) {
      return ResponseBuilder.validationError(['Invalid entityNames: must be an array']);
    }

    await knowledgeGraphManager.deleteEntities(args.entityNames);

    return ResponseBuilder.success(
      {
        message: 'Entities deleted successfully',
        deletedCount: args.entityNames.length,
        entityNames: args.entityNames,
      },
      {
        timestamp: Date.now(),
        duration: ResponseBuilder.calculateDuration(startTime),
      }
    );
  } catch (error) {
    return ResponseBuilder.error(error as Error, 'Failed to delete entities');
  }
}
