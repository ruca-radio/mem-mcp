#!/bin/bash

# Setup script for multi-provider embedding system

echo "🚀 Setting up Multi-Provider Embedding System"
echo "============================================"

# Export API tokens (will be read from .env file)
export OLLAMA_ENDPOINT="${OLLAMA_ENDPOINT:-http://10.27.27.10:11434}"
export OLLAMA_MODEL="${OLLAMA_MODEL:-nomic-embed-text:latest}"

# Optional: Add other API keys if available
# export OPENAI_API_KEY="your-openai-key"
# export COHERE_API_KEY="your-cohere-key"

echo "✅ Environment variables set"
echo "   - HuggingFace API configured"
echo "   - Ollama endpoint: $OLLAMA_ENDPOINT"
echo "   - Ollama model: $OLLAMA_MODEL"

# Navigate to memento-mcp directory
cd /home/rucaradio/mcp/memento-mcp

# Install dependencies
echo ""
echo "📦 Installing dependencies..."
npm install

# Build the project
echo ""
echo "🔨 Building project..."
npm run build

# Run the multi-provider test
echo ""
echo "🧪 Running multi-provider test..."
npx tsx test-multi-provider.ts

echo ""
echo "✅ Setup complete!"