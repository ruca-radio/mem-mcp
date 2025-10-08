#!/usr/bin/env tsx
/**
 * Complete MCP documentation and schema ingestion script
 * Ingests all MDX files and JSON schema files into memento knowledge graph
 */

import { KnowledgeGraphManager } from './src/KnowledgeGraphManager.js';
import { Neo4jStorageProvider } from './src/storage/neo4j/Neo4jStorageProvider.js';
import { EmbeddingJobManager } from './src/embeddings/EmbeddingJobManager.js';
import { EmbeddingServiceFactory } from './src/embeddings/EmbeddingServiceFactory.js';
import { BatchEmbeddingProcessor } from './src/embeddings/BatchEmbeddingProcessor.js';
import { Neo4jBatchProcessor } from './src/storage/neo4j/Neo4jBatchProcessor.js';
import { logger } from './src/utils/logger.js';
import fs from 'fs/promises';
import path from 'path';
import { glob } from 'glob';

// Configuration
const HUGGINGFACE_API_KEY = process.env.HUGGINGFACE_API_KEY || '';
const OLLAMA_ENDPOINT = process.env.OLLAMA_ENDPOINT || 'http://10.27.27.10:11434';
const NEO4J_CONFIG = {
  uri: 'bolt://localhost:7687',
  username: 'neo4j',
  password: 'memento_password'
};

const MCP_DOCS_PATH = '/home/rucaradio/mcp/mcp-google-ads-compliant/modelcontextprotocol/docs';
const MCP_SCHEMA_PATH = '/home/rucaradio/mcp/mcp-google-ads-compliant/modelcontextprotocol/schema';

interface ProcessedEntity {
  name: string;
  entityType: string;
  observations: string[];
  metadata?: Record<string, any>;
}

interface ProcessedRelation {
  from: string;
  to: string;
  relationType: string;
  metadata?: Record<string, any>;
}

/**
 * Extract frontmatter from MDX content
 */
function extractFrontmatter(content: string): { metadata: Record<string, any>; content: string } {
  const frontmatterRegex = /^---\s*\n([\s\S]*?)\n---\s*\n/;
  const match = content.match(frontmatterRegex);
  
  if (match) {
    const frontmatterStr = match[1];
    const metadata: Record<string, any> = {};
    
    // Parse simple key-value pairs
    frontmatterStr.split('\n').forEach(line => {
      const [key, ...valueParts] = line.split(':');
      if (key && valueParts.length > 0) {
        const value = valueParts.join(':').trim();
        metadata[key.trim()] = value.replace(/^["']|["']$/g, '');
      }
    });
    
    return {
      metadata,
      content: content.slice(match[0].length)
    };
  }
  
  return { metadata: {}, content };
}

/**
 * Process MDX file into entities and relations
 */
async function processMDXFile(filePath: string, baseDir: string): Promise<{
  entities: ProcessedEntity[];
  relations: ProcessedRelation[];
}> {
  const content = await fs.readFile(filePath, 'utf-8');
  const { metadata, content: mainContent } = extractFrontmatter(content);
  
  const relativePath = path.relative(baseDir, filePath);
  const pathParts = relativePath.split(path.sep);
  
  const entities: ProcessedEntity[] = [];
  const relations: ProcessedRelation[] = [];
  
  // Create main document entity
  const docName = metadata.title || path.basename(filePath, '.mdx');
  const docType = determineDocumentType(pathParts);
  
  const mainEntity: ProcessedEntity = {
    name: docName,
    entityType: docType,
    observations: [
      `File: ${relativePath}`,
      metadata.description || extractFirstParagraph(mainContent),
      `Path: ${pathParts.join(' > ')}`
    ],
    metadata: {
      ...metadata,
      filePath: relativePath,
      lastModified: (await fs.stat(filePath)).mtime.toISOString()
    }
  };
  
  entities.push(mainEntity);
  
  // Extract sections and code blocks
  const sections = extractSections(mainContent);
  const codeBlocks = extractCodeBlocks(mainContent);
  
  // Create section entities
  sections.forEach((section, index) => {
    const sectionEntity: ProcessedEntity = {
      name: `${docName} - ${section.title}`,
      entityType: 'Section',
      observations: [
        `Level: ${section.level}`,
        section.content.substring(0, 500) + '...',
        `Order: ${index + 1}`
      ],
      metadata: {
        parentDocument: docName,
        sectionLevel: section.level,
        order: index + 1
      }
    };
    
    entities.push(sectionEntity);
    
    // Create relation to parent document
    relations.push({
      from: docName,
      to: sectionEntity.name,
      relationType: 'contains_section',
      metadata: { order: index + 1 }
    });
  });
  
  // Create code example entities
  codeBlocks.forEach((code, index) => {
    const codeEntity: ProcessedEntity = {
      name: `${docName} - Code Example ${index + 1}`,
      entityType: 'CodeExample',
      observations: [
        `Language: ${code.language}`,
        `Lines: ${code.content.split('\n').length}`,
        code.content.substring(0, 300) + '...'
      ],
      metadata: {
        parentDocument: docName,
        language: code.language,
        fullCode: code.content
      }
    };
    
    entities.push(codeEntity);
    
    relations.push({
      from: docName,
      to: codeEntity.name,
      relationType: 'contains_code',
      metadata: { language: code.language }
    });
  });
  
  // Extract concepts and create relations
  const concepts = extractConcepts(mainContent);
  concepts.forEach(concept => {
    // Check if concept entity already exists (will be deduplicated later)
    entities.push({
      name: concept,
      entityType: 'Concept',
      observations: [`Found in: ${docName}`],
      metadata: { foundIn: [docName] }
    });
    
    relations.push({
      from: docName,
      to: concept,
      relationType: 'references',
      metadata: { context: 'documentation' }
    });
  });
  
  return { entities, relations };
}

/**
 * Process JSON schema file
 */
async function processSchemaFile(filePath: string, baseDir: string): Promise<{
  entities: ProcessedEntity[];
  relations: ProcessedRelation[];
}> {
  const content = await fs.readFile(filePath, 'utf-8');
  const schema = JSON.parse(content);
  
  const relativePath = path.relative(baseDir, filePath);
  const version = path.basename(path.dirname(filePath));
  
  const entities: ProcessedEntity[] = [];
  const relations: ProcessedRelation[] = [];
  
  // Create main schema entity
  const schemaEntity: ProcessedEntity = {
    name: `MCP Schema ${version}`,
    entityType: 'Schema',
    observations: [
      `Version: ${version}`,
      `File: ${relativePath}`,
      `Title: ${schema.title || 'MCP Schema'}`,
      schema.description || 'Model Context Protocol schema definition'
    ],
    metadata: {
      version,
      filePath: relativePath,
      schemaId: schema.$id,
      lastModified: (await fs.stat(filePath)).mtime.toISOString()
    }
  };
  
  entities.push(schemaEntity);
  
  // Process schema definitions
  if (schema.definitions || schema.$defs) {
    const definitions = schema.definitions || schema.$defs;
    
    Object.entries(definitions).forEach(([defName, defValue]: [string, any]) => {
      const defEntity: ProcessedEntity = {
        name: defName,
        entityType: 'SchemaDefinition',
        observations: [
          `Schema: ${version}`,
          `Type: ${defValue.type || 'object'}`,
          defValue.description || `Definition for ${defName}`,
          defValue.properties ? `Properties: ${Object.keys(defValue.properties).join(', ')}` : ''
        ].filter(Boolean),
        metadata: {
          schemaVersion: version,
          definition: defValue
        }
      };
      
      entities.push(defEntity);
      
      relations.push({
        from: schemaEntity.name,
        to: defName,
        relationType: 'defines',
        metadata: { type: defValue.type }
      });
      
      // Create relations between definitions
      if (defValue.$ref) {
        const refName = defValue.$ref.split('/').pop();
        relations.push({
          from: defName,
          to: refName,
          relationType: 'references',
          metadata: { refType: '$ref' }
        });
      }
    });
  }
  
  return { entities, relations };
}

/**
 * Helper functions for content extraction
 */
function determineDocumentType(pathParts: string[]): string {
  if (pathParts.includes('specification')) return 'Specification';
  if (pathParts.includes('sdk')) return 'SDK Documentation';
  if (pathParts.includes('concepts')) return 'Concept Documentation';
  if (pathParts.includes('tools')) return 'Tool Documentation';
  if (pathParts.includes('quickstart')) return 'Quickstart Guide';
  if (pathParts.includes('community')) return 'Community Documentation';
  if (pathParts.includes('development')) return 'Development Documentation';
  return 'Documentation';
}

function extractFirstParagraph(content: string): string {
  const lines = content.split('\n').filter(line => line.trim());
  for (const line of lines) {
    if (!line.startsWith('#') && !line.startsWith('```') && line.length > 20) {
      return line.substring(0, 200) + '...';
    }
  }
  return 'MCP documentation';
}

function extractSections(content: string): Array<{ title: string; level: number; content: string }> {
  const sections: Array<{ title: string; level: number; content: string }> = [];
  const lines = content.split('\n');
  
  let currentSection: { title: string; level: number; content: string } | null = null;
  
  lines.forEach(line => {
    const headerMatch = line.match(/^(#{1,6})\s+(.+)$/);
    
    if (headerMatch) {
      if (currentSection) {
        sections.push(currentSection);
      }
      
      currentSection = {
        title: headerMatch[2],
        level: headerMatch[1].length,
        content: ''
      };
    } else if (currentSection) {
      currentSection.content += line + '\n';
    }
  });
  
  if (currentSection) {
    sections.push(currentSection);
  }
  
  return sections;
}

function extractCodeBlocks(content: string): Array<{ language: string; content: string }> {
  const codeBlocks: Array<{ language: string; content: string }> = [];
  const codeRegex = /```(\w+)?\n([\s\S]*?)```/g;
  
  let match;
  while ((match = codeRegex.exec(content)) !== null) {
    codeBlocks.push({
      language: match[1] || 'plaintext',
      content: match[2].trim()
    });
  }
  
  return codeBlocks;
}

function extractConcepts(content: string): string[] {
  const concepts = new Set<string>();
  
  // Common MCP concepts to look for
  const conceptPatterns = [
    /\b(MCP|Model Context Protocol)\b/gi,
    /\b(client|server|host|tool|resource|prompt|sampling|elicitation)\b/gi,
    /\b(JSON-RPC|transport|stdio|HTTP)\b/gi,
    /\b(capability|capabilities|negotiation)\b/gi,
    /\b(request|response|notification|error)\b/gi,
    /\b(SDK|API|protocol|specification)\b/gi
  ];
  
  conceptPatterns.forEach(pattern => {
    const matches = content.matchAll(pattern);
    for (const match of matches) {
      concepts.add(match[0]);
    }
  });
  
  return Array.from(concepts).slice(0, 20); // Limit to top 20 concepts
}

/**
 * Main ingestion function
 */
async function ingestMCPDocumentation() {
  console.log('🚀 Starting complete MCP documentation ingestion\n');
  
  try {
    // Create multi-provider embedding service
    const embeddingService = EmbeddingServiceFactory.createService({
      provider: 'multi',
      providers: [
        {
          id: 'ollama-primary',
          provider: 'ollama',
          config: {
            apiEndpoint: OLLAMA_ENDPOINT,
            model: 'nomic-embed-text:latest'
          },
          priority: 100
        },
        {
          id: 'huggingface-secondary',
          provider: 'huggingface',
          config: {
            apiKey: HUGGINGFACE_API_KEY,
            model: 'BAAI/bge-base-en-v1.5'
          },
          priority: 80
        },
        {
          id: 'default-fallback',
          provider: 'default',
          config: { dimensions: 768 },
          priority: 0
        }
      ]
    });
    
    console.log('✅ Multi-provider embedding service configured\n');
    
    // Initialize services
    const embeddingJobManager = new EmbeddingJobManager(embeddingService);
    const batchProcessor = new BatchEmbeddingProcessor(embeddingService);
    
    const storageProvider = new Neo4jStorageProvider(NEO4J_CONFIG);
    await storageProvider.initialize();
    
    const batchNeo4jProcessor = new Neo4jBatchProcessor(storageProvider.connectionManager);
    
    const kgManager = new KnowledgeGraphManager({
      storageProvider,
      embeddingJobManager
    });
    
    console.log('✅ Storage and processing services initialized\n');
    
    // Find all files
    console.log('📁 Finding all MDX and schema files...');
    
    const mdxFiles = await glob('**/*.mdx', { cwd: MCP_DOCS_PATH, absolute: true });
    const schemaFiles = await glob('**/*.json', { cwd: MCP_SCHEMA_PATH, absolute: true });
    
    console.log(`   Found ${mdxFiles.length} MDX files`);
    console.log(`   Found ${schemaFiles.length} schema files\n`);
    
    // Process all files
    const allEntities: ProcessedEntity[] = [];
    const allRelations: ProcessedRelation[] = [];
    
    // Process MDX files
    console.log('📝 Processing MDX files...');
    let processed = 0;
    
    for (const mdxFile of mdxFiles) {
      const { entities, relations } = await processMDXFile(mdxFile, MCP_DOCS_PATH);
      allEntities.push(...entities);
      allRelations.push(...relations);
      
      processed++;
      if (processed % 10 === 0) {
        process.stdout.write(`\r   Processed: ${processed}/${mdxFiles.length} MDX files`);
      }
    }
    console.log(`\r   Processed: ${mdxFiles.length}/${mdxFiles.length} MDX files ✅\n`);
    
    // Process schema files
    console.log('📋 Processing schema files...');
    processed = 0;
    
    for (const schemaFile of schemaFiles) {
      const { entities, relations } = await processSchemaFile(schemaFile, MCP_SCHEMA_PATH);
      allEntities.push(...entities);
      allRelations.push(...relations);
      
      processed++;
      process.stdout.write(`\r   Processed: ${processed}/${schemaFiles.length} schema files`);
    }
    console.log(`\r   Processed: ${schemaFiles.length}/${schemaFiles.length} schema files ✅\n`);
    
    // Deduplicate entities
    console.log('🔄 Deduplicating entities...');
    const entityMap = new Map<string, ProcessedEntity>();
    
    allEntities.forEach(entity => {
      const key = `${entity.name}:${entity.entityType}`;
      if (entityMap.has(key)) {
        // Merge observations
        const existing = entityMap.get(key)!;
        const combinedObservations = [...new Set([...existing.observations, ...entity.observations])];
        existing.observations = combinedObservations.slice(0, 10); // Limit observations
        
        // Merge metadata
        if (entity.metadata && existing.metadata) {
          existing.metadata = { ...existing.metadata, ...entity.metadata };
        }
      } else {
        entityMap.set(key, entity);
      }
    });
    
    const uniqueEntities = Array.from(entityMap.values());
    console.log(`   Reduced from ${allEntities.length} to ${uniqueEntities.length} unique entities\n`);
    
    // Generate embeddings
    console.log('🔮 Generating embeddings for entities...');
    
    const entityTexts = uniqueEntities.map(entity => {
      const observations = entity.observations.join(' ');
      return `${entity.name} (${entity.entityType}): ${observations}`;
    });
    
    const embeddingResult = await batchProcessor.processBatch(entityTexts, {
      concurrency: 5,
      batchSize: 20,
      onProgress: (processed, total) => {
        process.stdout.write(`\r   Progress: ${processed}/${total} embeddings`);
      }
    });
    console.log('\n');
    
    if (embeddingResult.failed.length > 0) {
      console.log(`⚠️  ${embeddingResult.failed.length} embeddings failed`);
    }
    
    // Prepare entities with embeddings
    const entitiesWithEmbeddings = uniqueEntities
      .map((entity, index) => {
        const embedding = embeddingResult.successful.find(r => r.text === entityTexts[index]);
        if (embedding) {
          return {
            ...entity,
            embedding: embedding.embedding
          };
        }
        return null;
      })
      .filter(Boolean) as any[];
    
    console.log(`✅ Generated embeddings for ${entitiesWithEmbeddings.length} entities\n`);
    
    // Store entities in batches
    console.log('💾 Storing entities in Neo4j...');
    
    const storeResult = await batchNeo4jProcessor.batchCreateEntitiesWithEmbeddings(
      entitiesWithEmbeddings,
      {
        concurrency: 3,
        batchSize: 50,
        onProgress: (processed, total) => {
          process.stdout.write(`\r   Progress: ${processed}/${total} entities`);
        }
      }
    );
    
    console.log(`\n   Stored ${storeResult.successful} entities successfully`);
    if (storeResult.failed > 0) {
      console.log(`   Failed to store ${storeResult.failed} entities`);
    }
    console.log();
    
    // Store relations
    console.log('🔗 Creating relations...');
    
    // Deduplicate relations
    const uniqueRelations = Array.from(
      new Map(
        allRelations.map(r => [`${r.from}:${r.to}:${r.relationType}`, r])
      ).values()
    );
    
    // Create relations in batches
    for (let i = 0; i < uniqueRelations.length; i += 100) {
      const batch = uniqueRelations.slice(i, i + 100);
      await kgManager.createRelations(batch);
      process.stdout.write(`\r   Created: ${Math.min(i + 100, uniqueRelations.length)}/${uniqueRelations.length} relations`);
    }
    console.log('\n');
    
    // Test semantic search
    console.log('🔍 Testing semantic search capabilities...\n');
    
    const testQueries = [
      'What is MCP and how does it work?',
      'How do I implement a server in TypeScript?',
      'What are tools and resources in MCP?',
      'Explain the JSON-RPC transport',
      'What is sampling and elicitation?',
      'How does the client-server architecture work?',
      'What are the security best practices?'
    ];
    
    for (const query of testQueries) {
      console.log(`📌 Query: "${query}"`);
      
      const start = Date.now();
      const results = await kgManager.search(query, {
        semanticSearch: true,
        limit: 3
      });
      const duration = Date.now() - start;
      
      console.log(`   Found ${results.entities.length} results in ${duration}ms:`);
      results.entities.forEach((entity, idx) => {
        console.log(`   ${idx + 1}. ${entity.name} (${entity.entityType})`);
        if (entity.observations.length > 0) {
          const preview = entity.observations[0].substring(0, 80);
          console.log(`      "${preview}..."`);
        }
      });
      console.log();
    }
    
    // Final statistics
    console.log('📊 Ingestion Complete!');
    console.log('='.repeat(50));
    console.log(`Total files processed: ${mdxFiles.length + schemaFiles.length}`);
    console.log(`Total entities created: ${storeResult.successful}`);
    console.log(`Total relations created: ${uniqueRelations.length}`);
    console.log(`Total processing time: ${embeddingResult.totalTime}ms`);
    console.log(`Average embedding time: ${(embeddingResult.totalTime / entityTexts.length).toFixed(2)}ms`);
    console.log('='.repeat(50));
    
  } catch (error) {
    console.error('❌ Error during ingestion:', error);
    throw error;
  }
}

// Run the ingestion
if (import.meta.url === `file://${process.argv[1]}`) {
  ingestMCPDocumentation().catch(console.error);
}