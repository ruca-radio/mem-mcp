# Repository Guidelines

## Project Structure & Modules
- `src/`: TypeScript source (CLI in `src/cli`, storage in `src/storage`, config in `src/config`).
- `src/**/__vitest__/`: Unit tests (`*.test.ts`).
- `dist/`: Compiled output (do not edit).
- `assets/`: Static assets (e.g., logos).
- `neo4j-data`, `neo4j-logs`, `neo4j-import/`: Local Neo4j volumes (Docker). 
- `.env`, `.env.example`: Runtime configuration.

## Build, Test, and Dev Commands
- `npm run build`: Type-check and compile to `dist/`.
- `npm run dev`: Watch-mode TypeScript compile during development.
- `npm test`: Run Vitest suite.
- `npm run test:watch`: Watch tests.
- `npm run test:coverage`: Coverage via V8.
- `npm run lint` | `npm run lint:fix`: ESLint check/fix for `src/**/*.ts`.
- `npm run format`: Prettier formatting.
- `npm run neo4j:test`: Check Neo4j connectivity.
- `npm run neo4j:init [-- --recreate --dimensions 768]`: Initialize schema.

## Coding Style & Naming
- Language: TypeScript (Node 20+).
- Formatting: Prettier (2-space indent, single quotes per config).
- Linting: ESLint (`eslint.config.js`); keep files clean before PR.
- Filenames: `camelCase` or `PascalCase` for types/classes; tests end with `.test.ts`.
- Exports: Prefer named exports; keep modules cohesive and small.

## Testing Guidelines
- Framework: Vitest (`vitest.config.ts`). Place tests under `__vitest__` with `*.test.ts`.
- Run unit tests: `npm test`; watch: `npm run test:watch`.
- Coverage: `npm run test:coverage` and keep meaningful coverage for changed code.
- Integration: `npm run test:integration` (sets `TEST_INTEGRATION=true`); ensure Neo4j is running (Docker compose or Desktop) and `.env` is configured.

## Commit & PR Guidelines
- Commits: Follow Conventional Commits where practical (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`). Example: `refactor: improve type safety in storage provider`.
- PRs: Keep focused and atomic. Include description, linked issues, and any config notes.
- Gates: PRs should pass `npm run lint`, `npm run build`, and `npm test`.

## Security & Configuration
- Never commit secrets. Copy `.env.example` to `.env` and fill in values (e.g., `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD`, `OPENAI_API_KEY`).
- Local Neo4j via Docker: `docker-compose up -d neo4j`; verify with `npm run neo4j:test`.

