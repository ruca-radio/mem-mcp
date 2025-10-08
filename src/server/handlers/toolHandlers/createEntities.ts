import type { KnowledgeGraphManager } from '../../../KnowledgeGraphManager.js';
import { ResponseBuilder, type ToolResponse } from '../ResponseBuilder.js';

/**
 * Handles the create_entities tool request
 * @param args The arguments for the tool request
 * @param knowledgeGraphManager The KnowledgeGraphManager instance
 * @returns A response object with the result content
 */
export async function handleCreateEntities(
  args: Record<string, unknown>,
  knowledgeGraphManager: KnowledgeGraphManager
): Promise<ToolResponse> {
  const startTime = Date.now();

  try {
    if (!args.entities || !Array.isArray(args.entities)) {
      return ResponseBuilder.validationError(['Invalid entities: must be an array']);
    }

    const result = await knowledgeGraphManager.createEntities(args.entities);

    return ResponseBuilder.success(result, {
      timestamp: Date.now(),
      duration: ResponseBuilder.calculateDuration(startTime),
      itemCount: Array.isArray(result) ? result.length : undefined,
    });
  } catch (error) {
    return ResponseBuilder.error(error as Error, 'Failed to create entities');
  }
}
