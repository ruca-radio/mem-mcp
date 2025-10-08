import { describe, test, expect, vi } from 'vitest';
import { handleDeleteEntities } from '../deleteEntities.js';

describe('handleDeleteEntities', () => {
  test('should delete entities and return success message', async () => {
    // Arrange
    const args = {
      entityNames: ['Entity1', 'Entity2'],
    };

    const mockKnowledgeGraphManager = {
      deleteEntities: vi.fn().mockResolvedValue(undefined),
    };

    // Act
    const response = await handleDeleteEntities(args, mockKnowledgeGraphManager);

    // Assert
    expect(mockKnowledgeGraphManager.deleteEntities).toHaveBeenCalledWith(args.entityNames);
    expect(response.content[0].type).toBe('text');
    const parsedResponse = JSON.parse(response.content[0].text);
    expect(parsedResponse.success).toBe(true);
    expect(parsedResponse.data.message).toBe('Entities deleted successfully');
    expect(parsedResponse.data.deletedCount).toBe(2);
  });
});
