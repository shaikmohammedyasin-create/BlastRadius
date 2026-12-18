import type {
  AffectedServiceItem,
  DependencyCriticality,
  DependencyType,
  RiskBreakdown,
  RiskLevel,
  ServiceTier,
} from '../shared/types.ts';

export const TIER_WEIGHTS: Record<ServiceTier, number> = {
  critical: 12,
  standard: 7,
  internal: 3,
  Gateway: 5,
};

export const CRITICALITY_WEIGHTS: Record<DependencyCriticality, number> = {
  hard: 1.5,
  soft: 0.7,
};

type IdLike = string | { _id?: unknown; id?: unknown; toString(): string } | null | undefined;

export interface GraphServiceInput {
  _id: IdLike;
  name: string;
  slug: string;
  tier?: ServiceTier;
  ownerName?: string;
  ownerEmail?: string;
  runbookUrl?: string;
}

export interface GraphEdgeInput {
  fromServiceId: IdLike;
  toServiceId: IdLike;
  type?: DependencyType;
  criticality?: DependencyCriticality;
}

export interface CycleCheckResult {
  cycle: boolean;
  cyclePath: string[];
}

export interface BlastRadiusResult {
  affectedCount: number;
  directCount: number;
  transitiveCount: number;
  riskScore: number;
  riskLevel: RiskLevel;
  riskBreakdown: RiskBreakdown;
  missingOwners: string[];
  missingRunbooks: string[];
  affected: AffectedServiceItem[];
}

function getId(value: IdLike): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    if ('_id' in value && value._id) return String(value._id);
    if ('id' in value && value.id) return String(value.id);
  }
  return String(value);
}

export function wouldCreateCycle(
  edges: GraphEdgeInput[],
  fromId: IdLike,
  toId: IdLike,
  slugById: Map<string, string> = new Map()
): CycleCheckResult {
  const sourceId = getId(fromId);
  const targetId = getId(toId);
  const labelFor = (id: string) => slugById.get(id) || id;

  if (sourceId === targetId) {
    return { cycle: true, cyclePath: [labelFor(sourceId), labelFor(targetId)] };
  }

  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const u = getId(edge.fromServiceId);
    const v = getId(edge.toServiceId);
    const list = adjacency.get(u) || [];
    list.push(v);
    adjacency.set(u, list);
  }

  const visited = new Set<string>();
  const path: string[] = [];

  function dfs(currentId: string): boolean {
    path.push(currentId);
    if (currentId === sourceId) return true;
    visited.add(currentId);

    for (const nextId of adjacency.get(currentId) || []) {
      if (nextId === sourceId) {
        path.push(sourceId);
        return true;
      }
      if (!visited.has(nextId) && dfs(nextId)) return true;
    }

    path.pop();
    return false;
  }

  if (!dfs(targetId)) {
    return { cycle: false, cyclePath: [] };
  }

  return { cycle: true, cyclePath: [labelFor(sourceId), ...path.map(labelFor)] };
}

export function computeBlastRadius(
  services: GraphServiceInput[],
  edges: GraphEdgeInput[],
  rootServiceId: IdLike
): BlastRadiusResult | null {
  const rootId = getId(rootServiceId);
  const serviceMap = new Map<string, GraphServiceInput>();
  for (const svc of services) {
    serviceMap.set(getId(svc._id), svc);
  }

  const rootService = serviceMap.get(rootId);
  if (!rootService) return null;

  const outgoing = new Map<
    string,
    Array<{ toId: string; type: DependencyType; criticality: DependencyCriticality }>
  >();

  for (const edge of edges) {
    const u = getId(edge.fromServiceId);
    const v = getId(edge.toServiceId);
    const list = outgoing.get(u) || [];
    list.push({
      toId: v,
      type: edge.type || 'http',
      criticality: edge.criticality || 'hard',
    });
    outgoing.set(u, list);
  }

  const visited = new Map<string, AffectedServiceItem>();
  const queue: Array<{ id: string; hop: number; path: string[] }> = [
    { id: rootId, hop: 0, path: [rootService.slug || rootService.name] },
  ];

  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    for (const edge of outgoing.get(current.id) || []) {
      if (edge.toId === rootId) continue;
      const targetSvc = serviceMap.get(edge.toId);
      if (!targetSvc) continue;

      const nextHop = current.hop + 1;
      const nextPath = [...current.path, targetSvc.slug || targetSvc.name];
      const existing = visited.get(edge.toId);

      if (!existing) {
        visited.set(edge.toId, {
          serviceId: edge.toId,
          name: targetSvc.name,
          slug: targetSvc.slug,
          tier: targetSvc.tier || 'standard',
          ownerName: targetSvc.ownerName || '',
          ownerEmail: targetSvc.ownerEmail || '',
          runbookUrl: targetSvc.runbookUrl || '',
          hop: nextHop,
          type: edge.type,
          criticality: edge.criticality,
          path: nextPath,
        });
        queue.push({ id: edge.toId, hop: nextHop, path: nextPath });
      } else if (
        existing.hop === nextHop &&
        existing.criticality === 'soft' &&
        edge.criticality === 'hard'
      ) {
        existing.criticality = 'hard';
        existing.type = edge.type;
        existing.path = nextPath;
      }
    }
  }

  const affected = Array.from(visited.values()).sort((a, b) =>
    a.hop !== b.hop ? a.hop - b.hop : a.name.localeCompare(b.name)
  );

  const missingOwners: string[] = [];
  const missingRunbooks: string[] = [];
  let directRaw = 0;
  let transitiveRaw = 0;

  for (const item of affected) {
    const tierWeight = TIER_WEIGHTS[item.tier] ?? TIER_WEIGHTS.standard;
    const critWeight = CRITICALITY_WEIGHTS[item.criticality] ?? CRITICALITY_WEIGHTS.hard;
    const itemPoints = (1 / item.hop) * tierWeight * critWeight;

    if (item.hop === 1) {
      directRaw += itemPoints;
    } else {
      transitiveRaw += itemPoints;
    }

    if (!item.ownerName.trim() || !item.ownerEmail.trim()) {
      missingOwners.push(item.slug);
    }
    if (!item.runbookUrl.trim()) {
      missingRunbooks.push(item.slug);
    }
  }

  const missingOwnersPoints = 10 * missingOwners.length;
  const missingRunbooksPoints = 5 * missingRunbooks.length;
  const rawTotal = directRaw + transitiveRaw + missingOwnersPoints + missingRunbooksPoints;
  const riskScore = Math.min(100, Math.round(rawTotal));
  const riskLevel: RiskLevel = riskScore >= 70 ? 'high' : riskScore >= 35 ? 'medium' : 'low';

  const directCount = affected.filter((item) => item.hop === 1).length;
  const transitiveCount = affected.filter((item) => item.hop >= 2).length;

  return {
    affectedCount: affected.length,
    directCount,
    transitiveCount,
    riskScore,
    riskLevel,
    riskBreakdown: {
      directPoints: Math.round(directRaw * 10) / 10,
      transitivePoints: Math.round(transitiveRaw * 10) / 10,
      missingOwnersPoints,
      missingRunbooksPoints,
      rawTotal: Math.round(rawTotal * 10) / 10,
      cappedTotal: riskScore,
    },
    missingOwners,
    missingRunbooks,
    affected,
  };
}
