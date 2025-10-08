import { logger } from '../../../utils/logger.js';
import type { KnowledgeGraphManager } from '../../../KnowledgeGraphManager.js';
import { ResponseBuilder, type ToolResponse } from '../ResponseBuilder.js';

interface ObservationInput {
  entityName: string;
  contents: string[];
  strength?: number;
  confidence?: number;
  metadata?: Record<string, unknown>;
}

interface ProcessedObservation {
  [key: string]: unknown;
  entityName: string;
  contents: string[];
  strength: number;
  confidence: number;
  metadata: Record<string, unknown>;
}

/**
 * Handles the add_observations tool request
 * @param args The arguments for the tool request
 * @param knowledgeGraphManager The KnowledgeGraphManager instance
 * @returns A response object with the result content
 */
export async function handleAddObservations(
  args: Record<string, unknown>,
  knowledgeGraphManager: KnowledgeGraphManager
): Promise<ToolResponse> {
  const startTime = Date.now();

  try {
    // Validate the observations array
    if (!args.observations || !Array.isArray(args.observations)) {
      return ResponseBuilder.validationError(['Invalid observations: must be an array']);
    }

    // Default values for required parameters
    const defaultStrength = 0.9;
    const defaultConfidence = 0.95;
    const globalStrength = (args.strength as number | undefined) ?? defaultStrength;
    const globalConfidence = (args.confidence as number | undefined) ?? defaultConfidence;
    const globalMetadata = (args.metadata as Record<string, unknown> | undefined) ?? {
      source: 'API call',
    };

    // Ensure each observation has the required fields
    const processedObservations: ProcessedObservation[] = args.observations.map(
      (obs: unknown): ProcessedObservation => {
        const observation = obs as Partial<ObservationInput>;

        // Validate required fields
        if (!observation.entityName) {
          throw new Error('Missing required parameter: entityName');
        }
        if (!observation.contents || !Array.isArray(observation.contents)) {
          throw new Error('Missing required parameter: contents (must be an array)');
        }

        // Set defaults for each observation
        return {
          entityName: observation.entityName,
          contents: observation.contents,
          strength: observation.strength ?? globalStrength,
          confidence: observation.confidence ?? globalConfidence,
          metadata: observation.metadata ?? globalMetadata,
        };
      }
    );

    logger.info(
      `Processing ${processedObservations.length} observations for addObservations tool`
    );

    const result = await knowledgeGraphManager.addObservations(processedObservations);

    return ResponseBuilder.success(result, {
      timestamp: Date.now(),
      duration: ResponseBuilder.calculateDuration(startTime),
      itemCount: processedObservations.length,
    });
  } catch (error) {
    return ResponseBuilder.error(error as Error, 'Failed to add observations');
  }
}
