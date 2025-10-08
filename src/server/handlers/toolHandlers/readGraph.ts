import type { KnowledgeGraphManager } from '../../../KnowledgeGraphManager.js';
import { ResponseBuilder, type ToolResponse } from '../ResponseBuilder.js';

/**
 * Handles the read_graph tool request
 * @param args The arguments for the tool request
 * @param knowledgeGraphManager The KnowledgeGraphManager instance
 * @returns A response object with the result content
 */
export async function handleReadGraph(
  args: Record<string, unknown>,
  knowledgeGraphManager: KnowledgeGraphManager
): Promise<ToolResponse> {
  const startTime = Date.now();

  try {
    const result = await knowledgeGraphManager.readGraph();

    // Check if result has entities and relations
    if (result && 'entities' in result && 'relations' in result) {
      return ResponseBuilder.graph(result.entities, result.relations, {
        timestamp: Date.now(),
        duration: ResponseBuilder.calculateDuration(startTime),
      });
    }

    return ResponseBuilder.success(result, {
      timestamp: Date.now(),
      duration: ResponseBuilder.calculateDuration(startTime),
    });
  } catch (error) {
    return ResponseBuilder.error(error as Error, 'Failed to read graph');
  }
}
