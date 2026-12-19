import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from '@jest/globals';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');

function readSrc(rel: string): string {
  return readFileSync(path.join(root, rel), 'utf8');
}

/**
 * Static source-contract tests.
 *
 * The jest suite has no DOM/React environment, so the 3D fabrication defect
 * and the production in-memory-DB defect are proven at the source level:
 * these tests pin the exact invariants the fixes must satisfy.
 */
describe('production source contract: no in-memory DB fallback in server entry', () => {
  test('server.ts never references mongodb-memory-server, MongoMemoryServer, or seeding', () => {
    const src = readSrc('server.ts');
    expect(src).not.toContain('mongodb-memory-server');
    expect(src).not.toContain('MongoMemoryServer');
    expect(src).not.toContain('seedDatabase');
  });

  test('mongodb-memory-server is a devDependency, not a production dependency', () => {
    const pkg = JSON.parse(readSrc('package.json')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    expect(pkg.devDependencies?.['mongodb-memory-server']).toBeDefined();
    expect(pkg.dependencies?.['mongodb-memory-server']).toBeUndefined();
  });
});

describe('3D visualization source contract: no fabricated sample data', () => {
  test('BlastRadius3D.tsx defines no default node/edge constants and no default fallback', () => {
    const src = readSrc('src/components/BlastRadius3D.tsx');
    expect(src).not.toContain('DEFAULT_BLAST_NODES');
    expect(src).not.toContain('DEFAULT_BLAST_EDGES');
    expect(src).not.toContain('usingDefaults');
  });

  test('BlastRadius3D.tsx keeps its distinct empty and WebGL-error states', () => {
    const src = readSrc('src/components/BlastRadius3D.tsx');
    expect(src).toContain('No services to visualize');
    expect(src).toContain('3D Graph Unavailable');
  });

  test('App.tsx graph memos produce defined arrays, never undefined', () => {
    const src = readSrc('src/App.tsx');
    expect(src).not.toContain('BlastNode[] | undefined');
    expect(src).not.toContain('BlastEdge[] | undefined');
    // The 3D inspect callback must stay wired to real data.
    expect(src).toContain('handleInspectFrom3D');
  });
});
