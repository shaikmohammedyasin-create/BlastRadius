import { ArrowRight, ExternalLink, Plus, Search, X } from 'lucide-react';
import type { CatalogSummary, ServiceRecord, ServiceTier } from '../api.ts';

interface CatalogViewProps {
  services: ServiceRecord[];
  summary: CatalogSummary;
  loading: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  tier: ServiceTier | '';
  onTierChange: (tier: ServiceTier | '') => void;
  missingRunbook: boolean;
  onToggleMissingRunbook: () => void;
  onResetFilters: () => void;
  onInspectService: (serviceId: string) => void;
  onOpenAddService: () => void;
}

const TIER_TABS: Array<{ value: ServiceTier | ''; label: string }> = [
  { value: '', label: 'All' },
  { value: 'critical', label: 'Critical' },
  { value: 'standard', label: 'Standard' },
  { value: 'internal', label: 'Internal' },
];

export function CatalogView({
  services,
  summary,
  loading,
  search,
  onSearchChange,
  tier,
  onTierChange,
  missingRunbook,
  onToggleMissingRunbook,
  onResetFilters,
  onInspectService,
  onOpenAddService,
}: CatalogViewProps) {
  const hasFilters = Boolean(search.trim() || tier || missingRunbook);

  return (
    <div>
      {/* Unified Linear/GitHub toolbar strip */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 py-3 border-b border-gray-200">
        <div className="flex flex-wrap items-center gap-5 text-xs">
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            {TIER_TABS.map((tab) => {
              const active = !missingRunbook && tier === tab.value;
              const count =
                tab.value === ''
                  ? summary.totalServices
                  : tab.value === 'critical'
                    ? summary.criticalCount
                    : null;

              return (
                <button
                  key={tab.label}
                  type="button"
                  onClick={() => {
                    if (missingRunbook) onResetFilters();
                    onTierChange(tab.value);
                  }}
                  className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 ${
                    active
                      ? 'border-gray-900 text-gray-900 font-semibold'
                      : 'border-transparent text-gray-500 hover:text-gray-900'
                  }`}
                >
                  <span>{tab.label}</span>
                  {count !== null && (
                    <span className="ml-1.5 font-mono text-[11px] tabular-nums text-gray-400">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={onToggleMissingRunbook}
              aria-pressed={missingRunbook}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 ${
                missingRunbook
                  ? 'border-amber-700 text-amber-800 font-semibold'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <span>Missing Runbooks</span>
              <span
                className={`ml-1.5 font-mono text-[11px] tabular-nums ${
                  summary.missingRunbooksCount > 0 ? 'text-amber-700' : 'text-gray-400'
                }`}
              >
                {summary.missingRunbooksCount}
              </span>
            </button>
          </div>

          <span className="hidden sm:inline text-gray-300" aria-hidden="true">
            |
          </span>
          <span className="hidden sm:inline font-mono text-[11px] tabular-nums text-gray-500">
            {summary.recentChangeChecksCount === 1
              ? '1 change check logged'
              : `${summary.recentChangeChecksCount} change checks logged`}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search
              className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Filter name, slug, owner..."
              aria-label="Search services"
              className="w-full h-8 pl-8 pr-3 text-xs bg-white border border-gray-200 rounded text-gray-900 placeholder-gray-400 focus:outline-none focus:border-gray-900 transition-colors"
            />
          </div>

          {hasFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1 h-8 px-2.5 text-xs text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded transition-colors whitespace-nowrap shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Dense monochrome list table */}
      {loading && services.length === 0 ? (
        <div className="divide-y divide-gray-100 border-b border-gray-200 animate-pulse" aria-busy="true">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} className="h-10 flex items-center justify-between px-2">
              <div className="h-3.5 w-48 bg-gray-100 rounded" />
              <div className="h-3 w-20 bg-gray-100 rounded" />
            </div>
          ))}
        </div>
      ) : services.length === 0 ? (
        <div className="py-16 text-center border-b border-gray-200">
          <p className="text-sm font-medium text-gray-900">
            {hasFilters ? 'No services match active filters' : 'No services registered'}
          </p>
          <p className="mt-1 text-xs text-gray-500">
            {hasFilters
              ? 'Reset the search query or active filter tab to see all services.'
              : 'Add a service to begin mapping ownership and downstream impact.'}
          </p>
          <div className="mt-4">
            {hasFilters ? (
              <button
                type="button"
                onClick={onResetFilters}
                className="px-3.5 py-1.5 text-xs font-medium rounded bg-gray-900 text-white hover:bg-gray-800 transition-colors"
              >
                Reset Filters
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAddService}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded bg-gray-900 text-white hover:bg-gray-800 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Service</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto border-b border-gray-200">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-medium text-gray-500">
                <th scope="col" className="py-2 px-3">
                  Service
                </th>
                <th scope="col" className="py-2 px-3">
                  Tier
                </th>
                <th scope="col" className="py-2 px-3">
                  Owner
                </th>
                <th scope="col" className="py-2 px-3">
                  Runbook
                </th>
                <th scope="col" className="py-2 px-3 text-right">
                  Upstream
                </th>
                <th scope="col" className="py-2 px-3 text-right">
                  Downstream
                </th>
                <th scope="col" className="py-2 px-3 text-right">
                  <span className="sr-only">Inspect</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-xs">
              {services.map((svc) => (
                <tr
                  key={svc._id}
                  onClick={() => onInspectService(svc._id)}
                  className="h-10 hover:bg-gray-50 cursor-pointer transition-colors group"
                >
                  <td className="py-2 px-3">
                    <div className="flex items-baseline gap-2.5 min-w-0">
                      <span className="text-[13px] font-medium text-gray-900 whitespace-nowrap">
                        {svc.name}
                      </span>
                      <span className="font-mono text-gray-400 truncate">{svc.slug}</span>
                    </div>
                  </td>

                  <td className="py-2 px-3 font-mono whitespace-nowrap">
                    <span
                      className={
                        svc.tier === 'critical'
                          ? 'text-red-700 font-medium'
                          : svc.tier === 'standard'
                            ? 'text-gray-700'
                            : 'text-gray-400'
                      }
                    >
                      {svc.tier}
                    </span>
                  </td>

                  <td className="py-2 px-3 whitespace-nowrap">
                    {svc.ownerName ? (
                      <span className="text-gray-700">{svc.ownerName}</span>
                    ) : (
                      <span className="text-red-700 font-medium">Unassigned</span>
                    )}
                  </td>

                  <td className="py-2 px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    {svc.runbookUrl ? (
                      <a
                        href={svc.runbookUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-gray-600 hover:text-gray-900 hover:underline underline-offset-2"
                      >
                        <span>Linked</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    ) : (
                      <span className="text-amber-700 font-medium">Missing</span>
                    )}
                  </td>

                  <td className="py-2 px-3 text-right font-mono tabular-nums text-gray-500">
                    {svc.upstreamCount ?? 0}
                  </td>

                  <td className="py-2 px-3 text-right font-mono tabular-nums text-gray-900 font-medium">
                    {svc.downstreamCount ?? 0}
                  </td>

                  <td className="py-2 px-3 text-right">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectService(svc._id);
                      }}
                      aria-label={`Inspect impact for ${svc.name}`}
                      className="inline-flex items-center gap-1 text-gray-400 group-hover:text-gray-900 transition-colors whitespace-nowrap"
                    >
                      <span>Inspect</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
