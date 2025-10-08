#!/bin/bash

echo "🚀 MCP Complete Documentation Ingestion"
echo "======================================"
echo ""

# Set environment variables (will be read from .env file)
export DEBUG=true

# Change to memento-mcp directory
cd /home/rucaradio/mcp/memento-mcp

# Check if Neo4j is running
echo "🔍 Checking Neo4j status..."
if docker ps | grep -q neo4j; then
    echo "✅ Neo4j is running"
else
    echo "❌ Neo4j is not running. Starting it..."
    docker run -d \
        --name neo4j \
        --restart always \
        -p 7474:7474 \
        -p 7687:7687 \
        -v $HOME/neo4j/data:/data \
        -v $HOME/neo4j/logs:/logs \
        -e NEO4J_AUTH=neo4j/memento_password \
        neo4j:latest
    
    echo "⏳ Waiting for Neo4j to start..."
    sleep 10
fi

echo ""
echo "📦 Installing dependencies..."
npm install

echo ""
echo "🔨 Building project..."
npm run build

echo ""
echo "🎯 Running complete MCP ingestion..."
echo ""

# Run the ingestion script
npx tsx ingest-mcp-complete.ts

echo ""
echo "✅ Ingestion complete!"
echo ""
echo "You can now:"
echo "1. View Neo4j at http://localhost:7474 (user: neo4j, pass: memento_password)"
echo "2. Test semantic search with the memento-mcp tools"
echo "3. Use the knowledge graph in your MCP server"