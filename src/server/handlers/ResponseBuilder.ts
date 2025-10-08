import { logger } from '../../utils/logger.js';

/**
 * Standard response content structure
 */
export interface ResponseContent {
  type: string;
  text: string;
}

/**
 * Standard tool response structure
 */
export interface ToolResponse {
  content: ResponseContent[];
}

/**
 * Response metadata for additional context
 */
export interface ResponseMetadata {
  timestamp?: number;
  duration?: number;
  itemCount?: number;
  warnings?: string[];
}

/**
 * ResponseBuilder provides a standardized way to create tool responses
 * across all MCP tool handlers
 */
export class ResponseBuilder {
  /**
   * Create a success response with data
   * @param data The data to include in the response
   * @param metadata Optional metadata about the response
   * @returns Standardized tool response
   */
  static success(data: unknown, metadata?: ResponseMetadata): ToolResponse {
    const response: Record<string, unknown> = {
      success: true,
      data,
    };

    // Add metadata if provided
    if (metadata) {
      response.metadata = metadata;
    }

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(response, null, 2),
        },
      ],
    };
  }

  /**
   * Create an error response
   * @param error The error that occurred
   * @param context Optional context about where the error occurred
   * @returns Standardized tool response with error details
   */
  static error(error: Error | string, context?: string): ToolResponse {
    const err = error instanceof Error ? error : new Error(String(error));

    // Log the error
    if (context) {
      logger.error(`${context}: ${err.message}`, err);
    } else {
      logger.error(err.message, err);
    }

    const response = {
      success: false,
      error: {
        message: err.message,
        type: err.constructor.name,
        ...(context && { context }),
      },
    };

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(response, null, 2),
        },
      ],
    };
  }

  /**
   * Create a response for an empty result
   * @param message Optional message to include
   * @returns Standardized tool response indicating no results
   */
  static empty(message?: string): ToolResponse {
    const response = {
      success: true,
      data: null,
      message: message || 'No results found',
    };

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(response, null, 2),
        },
      ],
    };
  }

  /**
   * Create a response with validation errors
   * @param errors Array of validation error messages
   * @returns Standardized tool response with validation errors
   */
  static validationError(errors: string[]): ToolResponse {
    logger.warn('Validation errors occurred', { errors });

    const response = {
      success: false,
      error: {
        message: 'Validation failed',
        type: 'ValidationError',
        details: errors,
      },
    };

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(response, null, 2),
        },
      ],
    };
  }

  /**
   * Create a response for a list of items
   * @param items Array of items to return
   * @param total Optional total count if different from items.length
   * @param metadata Optional metadata about the response
   * @returns Standardized tool response with list data
   */
  static list(items: unknown[], total?: number, metadata?: ResponseMetadata): ToolResponse {
    const response: Record<string, unknown> = {
      success: true,
      data: {
        items,
        count: items.length,
        ...(total !== undefined && { total }),
      },
    };

    // Add metadata if provided
    if (metadata) {
      response.metadata = metadata;
    }

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(response, null, 2),
        },
      ],
    };
  }

  /**
   * Create a response for graph data (entities and relations)
   * @param entities Array of entities
   * @param relations Array of relations
   * @param metadata Optional metadata about the graph
   * @returns Standardized tool response with graph data
   */
  static graph(
    entities: unknown[],
    relations: unknown[],
    metadata?: ResponseMetadata
  ): ToolResponse {
    const response: Record<string, unknown> = {
      success: true,
      data: {
        entities,
        relations,
        entityCount: entities.length,
        relationCount: relations.length,
      },
    };

    // Add metadata if provided
    if (metadata) {
      response.metadata = metadata;
    }

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(response, null, 2),
        },
      ],
    };
  }

  /**
   * Create a response with a warning
   * @param data The data to include
   * @param warnings Array of warning messages
   * @param metadata Optional additional metadata
   * @returns Standardized tool response with warnings
   */
  static successWithWarnings(
    data: unknown,
    warnings: string[],
    metadata?: ResponseMetadata
  ): ToolResponse {
    logger.warn('Operation completed with warnings', { warnings });

    const response: Record<string, unknown> = {
      success: true,
      data,
      warnings,
    };

    // Add metadata if provided
    if (metadata) {
      response.metadata = metadata;
    }

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(response, null, 2),
        },
      ],
    };
  }

  /**
   * Helper to measure operation duration
   * @param startTime The start time from Date.now()
   * @returns Duration in milliseconds
   */
  static calculateDuration(startTime: number): number {
    return Date.now() - startTime;
  }

  /**
   * Helper to create basic metadata with timestamp
   * @returns Basic metadata object
   */
  static createMetadata(): ResponseMetadata {
    return {
      timestamp: Date.now(),
    };
  }
}
