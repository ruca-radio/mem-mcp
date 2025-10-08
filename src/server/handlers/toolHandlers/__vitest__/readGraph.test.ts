import { describe, it, expect, vi } from 'vitest';
import { handleReadGraph } from '../readGraph.js';

describe('handleReadGraph', () => {
  it('should call readGraph and return the formatted result', async () => {
    // Arrange
    const mockGraph = {
      entities: [
        { id: '1', name: 'Entity1', type: 'Person' },
        { id: '2', name: 'Entity2', type: 'Thing' },
      ],
      relations: [{ id: '1', from: 'Entity1', to: 'Entity2', type: 'KNOWS' }],
    };

    const mockReadGraph = vi.fn().mockResolvedValue(mockGraph);

    const mockKnowledgeGraphManager = {
      readGraph: mockReadGraph,
    };

    // Act
    const result = await handleReadGraph({}, mockKnowledgeGraphManager);

    // Assert
    expect(mockReadGraph).toHaveBeenCalled();
    expect(result.content[0].type).toBe('text');
    const response = JSON.parse(result.content[0].text);
    expect(response.success).toBe(true);
    expect(response.data.entities).toEqual(mockGraph.entities);
    expect(response.data.relations).toEqual(mockGraph.relations);
    expect(response.data.entityCount).toBe(2);
    expect(response.data.relationCount).toBe(1);
  });
});
