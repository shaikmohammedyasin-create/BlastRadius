import { describe, expect, test } from '@jest/globals';
import type { DependencyCriticality, ServiceTier } from '../../shared/types.ts';
import {
  computeBlastRadius,
  wouldCreateCycle,
  type GraphEdgeInput,
  type GraphServiceInput,
} from '../impact.ts';

function makeService(
  id: string,
  slug: string,
  overrides: Partial<GraphServiceInput> = {}
): GraphServiceInput {
  return {
    _id: id,
    name: overrides.name || slug,
    slug,
    tier: (overrides.tier || 'standard') as ServiceTier,
    ownerName: overrides.ownerName ?? 'Owner Name',
    ownerEmail: overrides.ownerEmail ?? 'owner@blastradius.dev',
    runbookUrl: overrides.runbookUrl ?? `https://runbooks.internal.example/${slug}`,
  };
}

describe('impactService pure graph & risk engine', () => {
  test('1. computes accurate hop depth across a linear chain A -> B -> C -> D', () => {
    const services = [
      makeService('1', 'svc-a'),
      makeService('2', 'svc-b'),
      makeService('3', 'svc-c'),
      makeService('4', 'svc-d'),
    ];
    const edges: GraphEdgeInput[] = [
      { fromServiceId: '1', toServiceId: '2', type: 'http', criticality: 'hard' },
      { fromServiceId: '2', toServiceId: '3', type: 'queue', criticality: 'soft' },
      { fromServiceId: '3', toServiceId: '4', type: 'db', criticality: 'hard' },
    ];

    const report = computeBlastRadius(services, edges, '1');
    expect(report).not.toBeNull();
    expect(report!.affectedCount).toBe(3);
    expect(report!.directCount).toBe(1);
    expect(report!.transitiveCount).toBe(2);
    expect(report!.affected.map((a) => [a.slug, a.hop])).toEqual([
      ['svc-b', 1],
      ['svc-c', 2],
      ['svc-d', 3],
    ]);
  });

  test('2. deduplicates diamond dependency and keeps shortest hop depth', () => {
    const services = [
      makeService('1', 'user-db', { tier: 'critical' }),
      makeService('2', 'auth-service', { tier: 'critical' }),
      makeService('3', 'billing-api', { tier: 'critical' }),
      makeService('4', 'checkout-web', { tier: 'critical' }),
    ];
    const edges: GraphEdgeInput[] = [
      { fromServiceId: '1', toServiceId: '2', type: 'db', criticality: 'hard' },
      { fromServiceId: '1', toServiceId: '3', type: 'db', criticality: 'hard' },
      { fromServiceId: '2', toServiceId: '4', type: 'http', criticality: 'soft' },
      { fromServiceId: '3', toServiceId: '4', type: 'http', criticality: 'hard' },
    ];

    const report = computeBlastRadius(services, edges, '1');
    expect(report).not.toBeNull();
    expect(report!.affectedCount).toBe(3);
    const checkout = report!.affected.find((a) => a.slug === 'checkout-web');
    expect(checkout).toBeDefined();
    expect(checkout!.hop).toBe(2);
    expect(checkout!.criticality).toBe('hard');
  });

  test('3. detects 3-node circular dependency cycle A -> B -> C -> A via DFS', () => {
    const edges: GraphEdgeInput[] = [
      { fromServiceId: 'A', toServiceId: 'B' },
      { fromServiceId: 'B', toServiceId: 'C' },
    ];
    const slugById = new Map([
      ['A', 'svc-a'],
      ['B', 'svc-b'],
      ['C', 'svc-c'],
    ]);

    const result = wouldCreateCycle(edges, 'C', 'A', slugById);
    expect(result.cycle).toBe(true);
    expect(result.cyclePath).toEqual(['svc-c', 'svc-a', 'svc-b', 'svc-c']);
  });

  test('4. rejects self-loop A -> A immediately', () => {
    const result = wouldCreateCycle([], 'A', 'A');
    expect(result.cycle).toBe(true);
    expect(result.cyclePath).toEqual(['A', 'A']);
  });

  test('5. computes deterministic riskScore and caps at 100', () => {
    const services = [makeService('0', 'core-root', { tier: 'critical' })];
    const edges: GraphEdgeInput[] = [];
    for (let i = 1; i <= 10; i++) {
      const id = String(i);
      services.push(makeService(id, `svc-${i}`, { tier: 'critical' }));
      edges.push({ fromServiceId: '0', toServiceId: id, type: 'http', criticality: 'hard' });
    }

    const reportA = computeBlastRadius(services, edges, '0');
    const reportB = computeBlastRadius(services, edges, '0');
    expect(reportA).not.toBeNull();
    expect(reportB).not.toBeNull();
    expect(reportA!.riskScore).toBe(reportB!.riskScore);
    expect(reportA!.riskScore).toBe(100);
    expect(reportA!.riskLevel).toBe('high');
  });

  test('6. adds +10 missing owner and +5 missing runbook penalties to riskScore', () => {
    const baseServices = [
      makeService('1', 'root-svc'),
      makeService('2', 'child-svc', { tier: 'standard' }),
    ];
    const gapServices = [
      makeService('1', 'root-svc'),
      makeService('2', 'child-svc', {
        tier: 'standard',
        ownerName: '',
        ownerEmail: '',
        runbookUrl: '',
      }),
    ];
    const edges: GraphEdgeInput[] = [
      {
        fromServiceId: '1',
        toServiceId: '2',
        type: 'http',
        criticality: 'hard' as DependencyCriticality,
      },
    ];

    const baseline = computeBlastRadius(baseServices, edges, '1');
    const withGaps = computeBlastRadius(gapServices, edges, '1');

    expect(baseline).not.toBeNull();
    expect(withGaps).not.toBeNull();
    expect(baseline!.riskScore).toBe(11);
    expect(withGaps!.riskScore).toBe(26);
    expect(withGaps!.riskBreakdown).toEqual({
      directPoints: 10.5,
      transitivePoints: 0,
      missingOwnersPoints: 10,
      missingRunbooksPoints: 5,
      rawTotal: 25.5,
      cappedTotal: 26,
    });
    expect(withGaps!.missingOwners).toEqual(['child-svc']);
    expect(withGaps!.missingRunbooks).toEqual(['child-svc']);
  });
});
