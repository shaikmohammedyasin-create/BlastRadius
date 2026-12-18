import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Plus, RefreshCw, X } from 'lucide-react';
import {
  ApiError,
  type CatalogSummary,
  type DependencyRecord,
  type ServiceRecord,
  type ServiceTier,
  fetchDependencies,
  fetchServices,
} from './api.ts';
import { AddServiceDialog, CommandPalette, LinkDependencyDialog } from './components/Dialogs.tsx';
import { BlastRadius3D } from './components/BlastRadius3D';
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

export default function App() {
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(() =>
    parseServiceIdFromPath(window.location.pathname)
  );

  const [search, setSearch] = useState('');
  const [tier, setTier] = useState<ServiceTier | ''>('');
  const [missingRunbook, setMissingRunbook] = useState(false);

  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [allServices, setAllServices] = useState<ServiceRecord[]>([]);
  const [dependencies, setDependencies] = useState<DependencyRecord[]>([]);
  const [summary, setSummary] = useState<CatalogSummary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [addOpen, setAddOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [linkDefaultFromId, setLinkDefaultFromId] = useState<string | undefined>(undefined);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [show3DView, setShow3DView] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchServices({ q: search, tier, missingRunbook }, controller.signal)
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
  }, [search, tier, missingRunbook, reloadToken]);

  useEffect(() => {
    const controller = new AbortController();
    fetchServices({}, controller.signal)
      .then((data) => setAllServices(data.services))
      .catch(() => {});
    fetchDependencies(controller.signal)
      .then((data) => setDependencies(data.dependencies))
      .catch(() => {});
    return () => controller.abort();
  }, [reloadToken]);

  useEffect(() => {
    const onPopState = () => setSelectedServiceId(parseServiceIdFromPath(window.location.pathname));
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
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const refreshAll = useCallback(() => {
    setReloadToken((k) => k + 1);
  }, []);

  return (
    <div className="min-h-screen bg-white text-gray-900 flex flex-col">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-gray-200">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-12 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => {
              setShow3DView(false);
              navigate('/');
            }}
            className="text-sm font-bold tracking-tight text-gray-900 hover:opacity-75 whitespace-nowrap shrink-0"
          >
            BlastRadius
          </button>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setMissingRunbook(false);
                setShow3DView(false);
                navigate('/');
              }}
              className={`whitespace-nowrap shrink-0 hover:underline underline-offset-4 ${
                !selectedServiceId && !missingRunbook ? 'text-gray-900 underline' : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              Services
            </button>
            <button
              type="button"
              onClick={() => {
                setMissingRunbook(true);
                setShow3DView(false);
                navigate('/');
              }}
              className={`whitespace-nowrap shrink-0 hover:underline underline-offset-4 ${
                !selectedServiceId && missingRunbook ? 'text-amber-700 underline' : 'text-gray-500 hover:text-gray-900'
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
              onClick={() => setShow3DView((v) => !v)}
              className={`whitespace-nowrap shrink-0 hover:underline underline-offset-4 ${
                show3DView ? 'text-amber-700 underline' : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              {show3DView ? 'Exit 3D' : '3D View'}
            </button>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="text-gray-500 hover:text-gray-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Quick Jump ⌘K
            </button>
          </nav>

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded bg-gray-900 text-white hover:bg-gray-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Service</span>
          </button>
        </div>
      </header>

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
                {error.code === 'DATABASE_DISCONNECTED' && (
                  <>
                    {' '}
                    Set <code className="font-mono font-semibold">MONGODB_URI</code> and run{' '}
                    <code className="font-mono font-semibold">npm run seed</code>.
                  </>
                )}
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

        {show3DView ? (
          <section
            aria-label="3D blast radius view"
            className="mt-4 w-full h-[72vh] min-h-[560px]"
          >
            <BlastRadius3D
              key={selectedServiceId ?? 'catalog'}
              services={allServices.length > 0 ? allServices : services}
              dependencies={dependencies}
              selectedServiceId={selectedServiceId ?? undefined}
              onSelect={(id) => navigate(`/services/${id}`)}
              onBlast={() => {}}
              onHeal={() => {}}
              onClose={() => setShow3DView(false)}
            />
          </section>
        ) : selectedServiceId ? (
          <ImpactView
            key={selectedServiceId}
            serviceId={selectedServiceId}
            onBack={() => navigate('/')}
            onInspectService={(id) => navigate(`/services/${id}`)}
            onOpenLinkDependency={(fromId) => {
              setLinkDefaultFromId(fromId);
              setLinkOpen(true);
            }}
            onCatalogChanged={refreshAll}
          />
        ) : (
          <CatalogView
            services={services}
            summary={summary}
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

      <AddServiceDialog open={addOpen} onClose={() => setAddOpen(false)} onCreated={refreshAll} />

      <LinkDependencyDialog
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        services={allServices}
        defaultFromServiceId={linkDefaultFromId}
        onLinked={refreshAll}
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
