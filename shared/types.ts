export type ServiceTier = 'critical' | 'standard' | 'internal' | 'Gateway';
export type DependencyType = 'http' | 'queue' | 'db' | 'env';
export type DependencyCriticality = 'hard' | 'soft';
export type RiskLevel = 'low' | 'medium' | 'high';
export type ChangeCheckStatus = 'pending' | 'approved' | 'blocked';

export interface ServiceRecord {
  _id: string;
  name: string;
  slug: string;
  tier: ServiceTier;
  ownerName: string;
  ownerEmail: string;
  runbookUrl: string;
  description: string;
  envKeys: string[];
  upstreamCount?: number;
  downstreamCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CatalogSummary {
  totalServices: number;
  criticalCount: number;
  missingRunbooksCount: number;
  recentChangeChecksCount: number;
}

export interface RiskBreakdown {
  directPoints: number;
  transitivePoints: number;
  missingOwnersPoints: number;
  missingRunbooksPoints: number;
  rawTotal: number;
  cappedTotal: number;
}

export interface AffectedServiceItem {
  serviceId: string;
  name: string;
  slug: string;
  tier: ServiceTier;
  ownerName: string;
  ownerEmail: string;
  runbookUrl: string;
  hop: number;
  type: DependencyType;
  criticality: DependencyCriticality;
  path: string[];
}

export interface UpstreamDependencyItem {
  dependencyId: string;
  serviceId: string;
  name: string;
  slug: string;
  tier: ServiceTier;
  ownerName: string;
  runbookUrl: string;
  type: DependencyType;
  criticality: DependencyCriticality;
}

export interface DependencyRecord {
  _id: string;
  fromServiceId: string;
  toServiceId: string;
  type: DependencyType;
  criticality: DependencyCriticality;
  createdAt?: string;
  updatedAt?: string;
}

export interface ChangeCheckRecord {
  _id: string;
  serviceId: string;
  summary: string;
  affectedCount: number;
  riskScore: number;
  riskLevel: RiskLevel;
  missingOwners: string[];
  status: ChangeCheckStatus;
  createdAt: string;
}

export interface ImpactReport {
  service: ServiceRecord;
  affectedCount: number;
  directCount: number;
  transitiveCount: number;
  riskScore: number;
  riskLevel: RiskLevel;
  riskBreakdown: RiskBreakdown;
  missingOwners: string[];
  missingRunbooks: string[];
  affected: AffectedServiceItem[];
  upstream: UpstreamDependencyItem[];
  recentChangeChecks: ChangeCheckRecord[];
}

export interface ApiErrorDetail {
  field?: string;
  message: string;
  cyclePath?: string[];
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details: ApiErrorDetail[];
  };
}
