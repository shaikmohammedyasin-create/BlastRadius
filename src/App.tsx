import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Box, Menu, Plus, RefreshCw, X } from 'lucide-react';
import {
  ApiError,
  type CatalogChange,
  type CatalogSummary,
  type DependencyRecord,
  type ServiceRecord,
  type ServiceTier,
  fetchDependencies,
  fetchServices,
} from './api.ts';
import type { BlastEdge, BlastNode } from './components/BlastRadius3D.tsx';

// Code-split the WebGL/3D view so the three.js chunk is only fetched when the
// user actually opens the /3d route.
const BlastRadius3D = lazy(() => import('./components/BlastRadius3D.tsx'));
import { AddServiceDialog, CommandPalette, LinkDependencyDialog } from './components/Dialogs.tsx';
import { CatalogView } from './pages/CatalogView.tsx';
import { ImpactView } from './pages/ImpactView.tsx';

const EMPTY_SUMMARY: CatalogSummary = {
  totalServices: 0,
  criticalCount: 0,
  missingRunbooksCount: 0,
  recentChangeChecksCount: 0,
};

function parseServiceIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/services\/([0-9a-fA-F]{24})\/?$/);
  return match ? match[1] : null;
}

function is3DPath(pathname: string): boolean {
  return pathname === '/3d' || pathname === '/3d/';
}

// The DATABASE_DISCONNECTED banner copy is environment-aware: local dev means
// "configure MONGODB_URI + seed", a hosted deploy means "the backend is still
// reconnecting, retry in a moment".
const isLocalHost = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|hostname\.local)$/i.test(
  typeof window !== 'undefined' ? window.location.hostname : ''
);

export default function App() {
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(() =>
    parseServiceIdFromPath(window.location.pathname)
  );
  const [show3D, setShow3D] = useState<boolean>(() => is3DPath(window.location.pathname));

  const [search, setSearch] = useState('');
  const [tier, setTier] = useState<ServiceTier | ''>('');
  const [missingRunbook, setMissingRunbook] = useState(false);

  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [allServices, setAllServices] = useState<ServiceRecord[]>([]);
  const [allDependencies, setAllDependencies] = useState<DependencyRecord[]>([]);
  const [graphLoaded, setGraphLoaded] = useState(false);
  const [summary, setSummary] = useState<CatalogSummary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [addOpen, setAddOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [linkDefaultFromId, setLinkDefaultFromId] = useState<string | undefined>(undefined);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Text search is applied client-side (displayServices below) so typing in
  // the search box never issues a per-keystroke request; tier and
  // missing-runbook stay server-filtered to preserve aggregate counts.
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchServices({ tier, missingRunbook }, controller.signal)
      .then((data) => {
        setServices(data.services);
        setSummary(data.summary);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(
          err instanceof ApiError ? err : new ApiError(0, 'UNKNOWN_ERROR', 'Failed to load services.')
        );
        setLoading(false);
      });

    return () => controller.abort();
  }, [tier, missingRunbook, reloadToken]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([fetchServices({}, controller.signal), fetchDependencies(controller.signal)])
      .then(([serviceData, depData]) => {
        setAllServices(serviceData.services);
        setAllDependencies(depData.dependencies);
        setGraphLoaded(true);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setGraphLoaded(true);
      });
    return () => controller.abort();
  }, [reloadToken]);

  useEffect(() => {
    const onPopState = () => {
      setSelectedServiceId(parseServiceIdFromPath(window.location.pathname));
      setShow3D(is3DPath(window.location.pathname));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const isUnavailable =
    error !== null && (error.status === 0 || error.status === 503 || error.status === 500);

  useEffect(() => {
    if (isUnavailable) setBannerDismissed(false);
  }, [isUnavailable]);

  const navigate = useCallback((path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setSelectedServiceId(parseServiceIdFromPath(path));
    setShow3D(is3DPath(path));
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const refreshAll = useCallback(() => {
    setReloadToken((k) => k + 1);
  }, []);

  const graphNodes = useMemo<BlastNode[]>(
    () =>
      allServices.length > 0
        ? allServices.map((svc) => ({
            id: svc._id,
            name: svc.name,
            slug: svc.slug,
            tier: svc.tier,
            owner: svc.ownerName || 'Unassigned',
            missingRunbook: !svc.runbookUrl,
          }))
        : [],
    [allServices]
  );

  const graphEdges = useMemo<BlastEdge[]>(
    () =>
      allServices.length > 0 && allDependencies.length > 0
        ? allDependencies.map((dep) => ({
            from: dep.fromServiceId,
            to: dep.toServiceId,
            type: dep.type,
          }))
        : [],
    [allServices.length, allDependencies]
  );

  // Client-side text filtering + derived summary counts, memoized so typing in
  // the search box is O(list) local work instead of a network round-trip.
  const searchQuery = search.trim().toLowerCase();
  const displayServices = useMemo(() => {
    if (!searchQuery) return services;
    return services.filter(
      (svc) =>
        svc.name.toLowerCase().includes(searchQuery) ||
        svc.slug.toLowerCase().includes(searchQuery) ||
        svc.ownerName.toLowerCase().includes(searchQuery)
    );
  }, [services, searchQuery]);

  const displaySummary = useMemo<CatalogSummary>(() => {
    if (!searchQuery) return summary;
    // Server-side summary counts are global (tier-agnostic); mirror that from
    // the full in-memory list so search never distorts the tab counts.
    const source = allServices.length > 0 ? allServices : services;
    return {
      totalServices: source.length,
      criticalCount: source.filter((svc) => svc.tier === 'critical').length,
      missingRunbooksCount: source.filter((svc) => !svc.runbookUrl).length,
      recentChangeChecksCount: summary.recentChangeChecksCount,
    };
  }, [services, allServices, summary, searchQuery]);

  const handleCatalogChanged = useCallback((change: CatalogChange) => {
    if (change.type === 'create') {
      const record = change.service;
      setAllServices((prev) =>
        prev.some((svc) => svc._id === record._id) ? prev : [...prev, record]
      );
      setServices((prev) =>
        prev.some((svc) => svc._id === record._id) ? prev : [...prev, record]
      );
    } else if (change.type === 'delete-service') {
      setAllServices((prev) => prev.filter((svc) => svc._id !== change.id));
      setServices((prev) => prev.filter((svc) => svc._id !== change.id));
      setAllDependencies((prev) =>
        prev.filter((dep) => dep.fromServiceId !== change.id && dep.toServiceId !== change.id)
      );
      if (selectedServiceId === change.id) {
        navigate('/');
      }
    } else if (change.type === 'delete-dependency') {
      setAllDependencies((prev) => prev.filter((dep) => dep._id !== change.dependencyId));
    } else if (change.type === 'create-dependency') {
      const record = change.dependency;
      setAllDependencies((prev) =>
        prev.some((dep) => dep._id === record._id) ? prev : [...prev, record]
      );
    }
    // 'create-change-check' only affects summary counts, so in-memory service
    // state is untouched. The live refetch below updates the counts.
    refreshAll();
  }, [navigate, refreshAll, selectedServiceId]);

  const handleInspectFrom3D = useCallback(
    (serviceId: string) => navigate(`/services/${serviceId}`),
    [navigate]
  );

  return (
    <div className="min-h-screen bg-white text-gray-900 flex flex-col">
      <header
        className={`sticky top-0 z-30 border-b border-gray-200 ${
          show3D ? 'bg-white' : 'bg-white/95 backdrop-blur-xs'
        }`}
      >
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-12 flex items-center justify-between gap-3 sm:gap-8">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="text-sm font-bold tracking-tight text-gray-900 hover:opacity-75 whitespace-nowrap shrink-0"
          >
            BlastRadius
          </button>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setMissingRunbook(false);
                navigate('/');
              }}
              className={`whitespace-nowrap shrink-0 hover:underline underline-offset-4 ${
                !show3D && !selectedServiceId && !missingRunbook
                  ? 'text-gray-900 underline'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              Services
            </button>
            <button
              type="button"
              onClick={() => {
                setMissingRunbook(true);
                navigate('/');
              }}
              className={`whitespace-nowrap shrink-0 hover:underline underline-offset-4 ${
                !show3D && !selectedServiceId && missingRunbook
                  ? 'text-amber-700 underline'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              Missing Runbooks
            </button>
            <button
              type="button"
              onClick={() => {
                setLinkDefaultFromId(selectedServiceId || undefined);
                setLinkOpen(true);
              }}
              className="text-gray-500 hover:text-gray-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Link Edge
            </button>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="text-gray-500 hover:text-gray-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Quick Jump ⌘K
            </button>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              className="md:hidden inline-flex items-center justify-center w-8 h-8 rounded border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 transition-colors shrink-0"
            >
              {mobileMenuOpen ? (
                <X className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Menu className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => navigate(show3D ? '/' : '/3d')}
              aria-pressed={show3D}
              aria-label={show3D ? 'Exit 3D graph' : 'Open 3D graph'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                show3D
                  ? 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800'
                  : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50 hover:text-gray-900'
              }`}
            >
              <Box className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{show3D ? 'Exit 3D' : '3D Graph'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAddOpen(true)}
              aria-label="Add a new service"
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded bg-gray-900 text-white hover:bg-gray-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">New Service</span>
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav aria-label="Mobile navigation" className="md:hidden border-t border-gray-200 bg-white">
            <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-2 flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => {
                  setMissingRunbook(false);
                  setMobileMenuOpen(false);
                  navigate('/');
                }}
                className={`px-2 py-2.5 text-left text-xs font-medium rounded ${
                  !show3D && !selectedServiceId && !missingRunbook
                    ? 'text-gray-900 bg-gray-50'
                    : 'text-gray-500 hover:bg-gray-50 hover:text-gray-900'
                }`}
              >
                Services
              </button>
              <button
                type="button"
                onClick={() => {
                  setMissingRunbook(true);
                  setMobileMenuOpen(false);
                  navigate('/');
                }}
                className={`px-2 py-2.5 text-left text-xs font-medium rounded ${
                  !show3D && !selectedServiceId && missingRunbook
                    ? 'text-amber-700 bg-amber-50'
                    : 'text-gray-500 hover:bg-gray-50 hover:text-gray-900'
                }`}
              >
                Missing Runbooks
              </button>
              <button
                type="button"
                onClick={() => {
                  setLinkDefaultFromId(selectedServiceId || undefined);
                  setLinkOpen(true);
                  setMobileMenuOpen(false);
                }}
                className="px-2 py-2.5 text-left text-xs font-medium rounded text-gray-500 hover:bg-gray-50 hover:text-gray-900"
              >
                Link Edge
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaletteOpen(true);
                  setMobileMenuOpen(false);
                }}
                className="px-2 py-2.5 text-left text-xs font-medium rounded text-gray-500 hover:bg-gray-50 hover:text-gray-900"
              >
                Quick Jump
              </button>
            </div>
          </nav>
        )}
      </header>

      {show3D ? (
        <main className="relative flex-1 w-full h-[calc(100vh-3rem)] overflow-hidden bg-[#f8fafc]">
          {error && !bannerDismissed && (
            <div
              role="alert"
              className="absolute top-3 left-1/2 -translate-x-1/2 z-10 px-3.5 py-2.5 rounded bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-red-900 shadow-sm"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {error.message}
                  {error.code === 'DATABASE_DISCONNECTED' &&
                    (isLocalHost ? (
                      <>
                        {' '}
                        Set <code className="font-mono font-semibold">MONGODB_URI</code> and run{' '}
                        <code className="font-mono font-semibold">npm run seed</code>.
                      </>
                    ) : (
                      <> The backend is reconnecting to the database. Try again in a few seconds.</>
                    ))}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={refreshAll}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-200 bg-white text-red-800 hover:bg-red-100 font-medium"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  <span>Retry</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBannerDismissed(true)}
                  aria-label="Dismiss banner"
                  className="p-1 rounded text-red-700 hover:bg-red-100"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          {graphLoaded ? (
            <Suspense
              fallback={
                <div className="w-full h-full flex items-center justify-center text-xs text-slate-500">
                  Loading 3D dependency graph...
                </div>
              }
            >
              <BlastRadius3D
                nodes={graphNodes}
                edges={graphEdges}
                onInspectService={handleInspectFrom3D}
                className="h-[calc(100vh-3rem)] w-full"
              />
            </Suspense>
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-slate-500">
              Loading 3D dependency graph...
            </div>
          )}
        </main>
      ) : (
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 pb-10">
        {isUnavailable && error && !bannerDismissed && (
          <div
            role="alert"
            className="mt-4 px-3.5 py-2.5 rounded bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-red-900"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {error.message}
                {error.code === 'DATABASE_DISCONNECTED' &&
                  (isLocalHost ? (
                    <>
                      {' '}
                      Set <code className="font-mono font-semibold">MONGODB_URI</code> and run{' '}
                      <code className="font-mono font-semibold">npm run seed</code>.
                    </>
                  ) : (
                    <> The backend is reconnecting to the database. Try again in a few seconds.</>
                  ))}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={refreshAll}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-200 bg-white text-red-800 hover:bg-red-100 font-medium"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={() => setBannerDismissed(true)}
                aria-label="Dismiss banner"
                className="p-1 rounded text-red-700 hover:bg-red-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {selectedServiceId ? (
          <ImpactView
            key={selectedServiceId}
            serviceId={selectedServiceId}
            onBack={() => navigate('/')}
            onInspectService={(id) => navigate(`/services/${id}`)}
            onOpenLinkDependency={(fromId) => {
              setLinkDefaultFromId(fromId);
              setLinkOpen(true);
            }}
            onCatalogChanged={handleCatalogChanged}
          />
        ) : (
          <CatalogView
            services={displayServices}
            summary={displaySummary}
            loading={loading}
            search={search}
            onSearchChange={setSearch}
            tier={tier}
            onTierChange={setTier}
            missingRunbook={missingRunbook}
            onToggleMissingRunbook={() => setMissingRunbook((v) => !v)}
            onResetFilters={() => {
              setSearch('');
              setTier('');
              setMissingRunbook(false);
            }}
            onInspectService={(id) => navigate(`/services/${id}`)}
            onOpenAddService={() => setAddOpen(true)}
          />
        )}
      </main>
      )}

      <AddServiceDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={(service) => handleCatalogChanged({ type: 'create', service })}
      />

      <LinkDependencyDialog
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        services={allServices}
        defaultFromServiceId={linkDefaultFromId}
        onLinked={(dependency) => handleCatalogChanged({ type: 'create-dependency', dependency })}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        services={allServices}
        onSelectService={(id) => navigate(`/services/${id}`)}
      />
    </div>
  );
}
