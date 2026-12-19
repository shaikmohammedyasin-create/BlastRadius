import type {
  AffectedServiceItem,
  ApiErrorDetail,
  CatalogSummary,
  ChangeCheckRecord,
  ChangeCheckStatus,
  DependencyCriticality,
  DependencyType,
  ImpactReport,
  ServiceRecord,
  ServiceTier,
} from '../shared/types.ts';

export type {
  AffectedServiceItem,
  ApiErrorDetail,
  CatalogSummary,
  ChangeCheckRecord,
  ChangeCheckStatus,
  DependencyCriticality,
  DependencyType,
  ImpactReport,
  RiskBreakdown,
  RiskLevel,
  ServiceRecord,
  ServiceTier,
  UpstreamDependencyItem,
} from '../shared/types.ts';

export class ApiError extends Error {
  status: number;
  code: string;
  details: ApiErrorDetail[];

  constructor(status: number, code: string, message: string, details: ApiErrorDetail[] = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const inFlightGets = new Map<string, Promise<unknown>>();

// A 503 DATABASE_DISCONNECTED can mean the Vercel function's Mongo connection is
// still finishing (cold start + cluster wake). One retry after a short delay
// turns most flaps into transparent successes.
const RETRY_DELAY_MS = 1500;

async function performRequest<T>(
  url: string,
  options: RequestInit,
  allowRetry: boolean
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Unable to reach the BlastRadius API server. Check that the backend is running.'
    );
  }

  let payload: unknown = null;
  // Only trust JSON payloads that actually carry a JSON content type, so a
  // proxied HTML error page can never be misread as an API error body.
  const isJson = (response.headers.get('content-type') || '').includes('application/json');
  if (isJson) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const errObj = isJson
      ? (payload as { error?: { code?: string; message?: string; details?: ApiErrorDetail[] } } |
          null)?.error
      : undefined;
    const code = errObj?.code || 'REQUEST_FAILED';

    if (allowRetry && response.status === 503 && code === 'DATABASE_DISCONNECTED') {
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      return performRequest<T>(url, options, false);
    }

    throw new ApiError(
      response.status,
      code,
      errObj?.message || `Request failed with status ${response.status}.`,
      errObj?.details || []
    );
  }

  return payload as T;
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  // Coalesce identical in-flight GETs (e.g. two mount effects both calling
  // fetchServices({}) before either resolves) into a single network request.
  if (method === 'GET') {
    const existing = inFlightGets.get(url);
    if (existing) {
      return existing as Promise<T>;
    }
    const promise = performRequest<T>(url, options, true).finally(() => {
      inFlightGets.delete(url);
    });
    inFlightGets.set(url, promise);
    return promise;
  }
  return performRequest<T>(url, options, false);
}

// Describes a catalog mutation so callers can update in-memory state
// immediately; a live refetch still runs afterwards.
export type CatalogChange =
  | { type: 'create'; service: ServiceRecord }
  | { type: 'delete-service'; id: string }
  | { type: 'delete-dependency'; dependencyId: string }
  | { type: 'create-dependency'; dependency: DependencyRecord }
  | { type: 'create-change-check' };

export interface ServiceFilters {
  tier?: ServiceTier | '';
  q?: string;
  missingRunbook?: boolean;
}

export function fetchServices(
  filters: ServiceFilters = {},
  signal?: AbortSignal
): Promise<{ services: ServiceRecord[]; summary: CatalogSummary }> {
  const params = new URLSearchParams();
  if (filters.tier) params.set('tier', filters.tier);
  if (filters.q && filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.missingRunbook) params.set('missingRunbook', 'true');

  const query = params.toString();
  return request(`/api/services${query ? `?${query}` : ''}`, { signal });
}

export interface CreateServicePayload {
  name: string;
  slug?: string;
  tier: ServiceTier;
  ownerName?: string;
  ownerEmail?: string;
  runbookUrl?: string;
  description?: string;
  envKeys?: string[];
}

export function createService(payload: CreateServicePayload): Promise<{ service: ServiceRecord }> {
  return request('/api/services', { method: 'POST', body: JSON.stringify(payload) });
}

export function deleteService(id: string): Promise<{ deletedId: string }> {
  return request<{ deletedId: string }>(`/api/services/${encodeURIComponent(id)}`, { method: 'DELETE' }).then((result) => {
    // Drop any coalesced catalog GETs so the post-delete refresh issues fresh
    // requests instead of resolving against pre-delete data.
    for (const [key, promise] of [...inFlightGets.entries()]) {
      if (key === '/api/dependencies' || key.startsWith('/api/services')) {
        inFlightGets.delete(key);
        void promise.catch(() => {});
      }
    }
    return result;
  });
}

export function fetchServiceImpact(id: string, signal?: AbortSignal): Promise<ImpactReport> {
  return request(`/api/services/${encodeURIComponent(id)}/impact`, { signal });
}

export interface DependencyRecord {
  _id: string;
  fromServiceId: string;
  toServiceId: string;
  type: DependencyType;
  criticality: DependencyCriticality;
  createdAt?: string;
}

/**
 * Note on response key shapes: the read endpoints wrap collections under a
 * resource-specific key that does NOT match between resources —
 * `fetchServices` returns `{ services: ServiceRecord[] }` (full records,
 * keyed `ServiceRecord._id`), while `fetchDependencies` returns
 * `{ dependencies: DependencyRecord[] }` where each record references its
 * endpoints by id (`fromServiceId` / `toServiceId`) rather than embedding
 * the service objects. Consumers must join by `_id` <-> `fromServiceId` /
 * `toServiceId` themselves.
 */
export function fetchDependencies(
  signal?: AbortSignal
): Promise<{ dependencies: DependencyRecord[] }> {
  return request('/api/dependencies', { signal });
}

export interface CreateDependencyPayload {
  fromServiceId: string;
  toServiceId: string;
  type: DependencyType;
  criticality: DependencyCriticality;
}

export function createDependency(
  payload: CreateDependencyPayload
): Promise<{ dependency: { _id: string } }> {
  return request('/api/dependencies', { method: 'POST', body: JSON.stringify(payload) });
}

export function deleteDependency(id: string): Promise<{ deletedId: string }> {
  return request(`/api/dependencies/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export interface CreateChangeCheckPayload {
  summary: string;
  status: ChangeCheckStatus;
}

export function createChangeCheck(
  serviceId: string,
  payload: CreateChangeCheckPayload
): Promise<{ changeCheck: ChangeCheckRecord }> {
  return request(`/api/services/${encodeURIComponent(serviceId)}/change-checks`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function formatImpactMarkdown(report: ImpactReport): string {
  const { service, riskScore, riskLevel, affectedCount, directCount, transitiveCount, affected } =
    report;

  const lines: string[] = [
    `### BlastRadius Pre-Deploy Impact: ${service.name} (\`${service.slug}\`)`,
    `- **Risk:** \`${riskScore}/100\` (**${riskLevel.toUpperCase()}**) · **Tier:** \`${service.tier}\` · **Affected:** \`${affectedCount}\` (${directCount} direct, ${transitiveCount} transitive)`,
  ];

  if (affected.length === 0) {
    lines.push('', '**Affected Services:** None (0 downstream dependents)');
  } else {
    lines.push('', '**Affected Services by Hop**');
    const byHop = new Map<number, AffectedServiceItem[]>();
    for (const item of affected) {
      const list = byHop.get(item.hop) || [];
      list.push(item);
      byHop.set(item.hop, list);
    }

    for (const hop of Array.from(byHop.keys()).sort((a, b) => a - b)) {
      const group = byHop.get(hop) || [];
      const label = hop === 1 ? 'Hop 1 (Direct)' : `Hop ${hop}`;
      const formatted = group
        .map((s) => `\`${s.slug}\` (${s.tier}, ${s.type}/${s.criticality})`)
        .join(', ');
      lines.push(`- **${label}:** ${formatted}`);
    }
  }

  const ownerMap = new Map<string, { label: string; slugs: string[] }>();
  for (const item of affected) {
    if (!item.ownerName.trim() && !item.ownerEmail.trim()) continue;
    const key = (item.ownerEmail || item.ownerName).toLowerCase();
    const label = item.ownerEmail
      ? `${item.ownerName || 'Owner'} (\`${item.ownerEmail}\`)`
      : item.ownerName;
    const existing = ownerMap.get(key) || { label, slugs: [] };
    existing.slugs.push(`\`${item.slug}\``);
    ownerMap.set(key, existing);
  }

  if (ownerMap.size > 0) {
    lines.push('', '**Owners to Notify**');
    for (const entry of ownerMap.values()) {
      lines.push(`- ${entry.label} — ${entry.slugs.join(', ')}`);
    }
  }

  if (report.missingOwners.length > 0 || report.missingRunbooks.length > 0) {
    lines.push('', '**Warnings**');
    if (report.missingRunbooks.length > 0) {
      lines.push(
        `- Missing runbooks (+5 pts each): ${report.missingRunbooks.map((s) => `\`${s}\``).join(', ')}`
      );
    }
    if (report.missingOwners.length > 0) {
      lines.push(
        `- Missing owners (+10 pts each): ${report.missingOwners.map((s) => `\`${s}\``).join(', ')}`
      );
    }
  }

  return lines.join('\n');
}
