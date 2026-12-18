import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { AlertCircle, ArrowRight, Search, X } from 'lucide-react';
import {
  ApiError,
  type DependencyCriticality,
  type DependencyType,
  type ServiceRecord,
  type ServiceTier,
  createDependency,
  createService,
} from '../api.ts';

function DialogFrame({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-950/35"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        className="w-full max-w-lg bg-white border border-gray-200 rounded-md shadow-lg overflow-hidden"
      >
        <div className="flex items-start justify-between gap-4 px-5 py-3.5 border-b border-gray-200">
          <div>
            <h2 id="dialog-title" className="text-sm font-semibold text-gray-900">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-xs text-gray-500">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1 rounded text-gray-400 hover:text-gray-900 hover:bg-gray-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 max-h-[82vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

const INPUT_CLASS =
  'w-full h-8 px-2.5 text-xs bg-white border border-gray-200 rounded text-gray-900 placeholder-gray-400 focus:outline-none focus:border-gray-900';

const TIER_OPTIONS: Array<{ value: ServiceTier; label: string }> = [
  { value: 'critical', label: 'Critical' },
  { value: 'standard', label: 'Standard' },
  { value: 'internal', label: 'Internal' },
];

export function AddServiceDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (service: ServiceRecord) => void;
}) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [tier, setTier] = useState<ServiceTier>('standard');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [runbookUrl, setRunbookUrl] = useState('');
  const [description, setDescription] = useState('');
  const [envKeysInput, setEnvKeysInput] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setSlug('');
      setSlugTouched(false);
      setTier('standard');
      setOwnerName('');
      setOwnerEmail('');
      setRunbookUrl('');
      setDescription('');
      setEnvKeysInput('');
      setFieldErrors({});
      setFormError(null);
      setSubmitting(false);
    }
  }, [open]);

  function validateClient(): boolean {
    const errors: Record<string, string> = {};
    if (name.trim().length < 2) errors.name = 'Service name must be at least 2 characters.';
    if (ownerEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail.trim())) {
      errors.ownerEmail = 'Enter a valid email address.';
    }
    if (runbookUrl.trim()) {
      try {
        const u = new URL(runbookUrl.trim());
        if (u.protocol !== 'http:' && u.protocol !== 'https:') {
          errors.runbookUrl = 'Runbook URL must start with http:// or https://.';
        }
      } catch {
        errors.runbookUrl = 'Runbook URL must start with http:// or https://.';
      }
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!validateClient()) return;

    setSubmitting(true);
    try {
      const envKeys = envKeysInput
        .split(',')
        .map((k) => k.trim().toUpperCase())
        .filter(Boolean);

      const { service } = await createService({
        name: name.trim(),
        slug: slug.trim() || undefined,
        tier,
        ownerName: ownerName.trim(),
        ownerEmail: ownerEmail.trim(),
        runbookUrl: runbookUrl.trim(),
        description: description.trim(),
        envKeys,
      });
      onCreated(service);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        const mapped: Record<string, string> = {};
        for (const d of err.details) {
          if (d.field) mapped[d.field] = d.message;
        }
        setFieldErrors((prev) => ({ ...prev, ...mapped }));
        setFormError(err.message);
      } else {
        setFormError('Unable to register service.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DialogFrame
      open={open}
      onClose={onClose}
      title="New Service"
      description="Register service ownership, tier, and runbook."
    >
      <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
        {formError && (
          <div role="alert" className="px-3 py-2 rounded bg-red-50 border border-red-200 text-red-800">
            {formError}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="svc-name" className="block font-medium text-gray-700 mb-1">
              Name *
            </label>
            <input
              id="svc-name"
              type="text"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugTouched) {
                  setSlug(
                    e.target.value
                      .trim()
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-+|-+$/g, '')
                  );
                }
              }}
              placeholder="Payment Ledger"
              className={INPUT_CLASS}
            />
            {fieldErrors.name && <p className="mt-1 text-red-700">{fieldErrors.name}</p>}
          </div>

          <div>
            <label htmlFor="svc-slug" className="block font-medium text-gray-700 mb-1">
              Slug
            </label>
            <input
              id="svc-slug"
              type="text"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value);
              }}
              placeholder="payment-ledger"
              className={`${INPUT_CLASS} font-mono`}
            />
            {fieldErrors.slug && <p className="mt-1 text-red-700">{fieldErrors.slug}</p>}
          </div>
        </div>

        <div>
          <span className="block font-medium text-gray-700 mb-1">Tier *</span>
          <div className="grid grid-cols-3 border border-gray-200 rounded overflow-hidden">
            {TIER_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setTier(opt.value)}
                className={`py-1.5 font-medium transition-colors ${
                  tier === opt.value
                    ? 'bg-gray-900 text-white'
                    : 'bg-white text-gray-600 hover:bg-gray-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="svc-owner-name" className="block font-medium text-gray-700 mb-1">
              Owner Name
            </label>
            <input
              id="svc-owner-name"
              type="text"
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder="Aarav Mehta"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor="svc-owner-email" className="block font-medium text-gray-700 mb-1">
              Owner Email
            </label>
            <input
              id="svc-owner-email"
              type="email"
              value={ownerEmail}
              onBlur={validateClient}
              onChange={(e) => setOwnerEmail(e.target.value)}
              placeholder="aarav@company.dev"
              className={INPUT_CLASS}
            />
            {fieldErrors.ownerEmail && <p className="mt-1 text-red-700">{fieldErrors.ownerEmail}</p>}
          </div>
        </div>

        <div>
          <label htmlFor="svc-runbook" className="block font-medium text-gray-700 mb-1">
            Runbook URL
          </label>
          <input
            id="svc-runbook"
            type="url"
            value={runbookUrl}
            onBlur={validateClient}
            onChange={(e) => setRunbookUrl(e.target.value)}
            placeholder="https://runbooks.internal.example/payment-ledger"
            className={`${INPUT_CLASS} font-mono`}
          />
          {fieldErrors.runbookUrl && <p className="mt-1 text-red-700">{fieldErrors.runbookUrl}</p>}
        </div>

        <div>
          <label htmlFor="svc-env-keys" className="block font-medium text-gray-700 mb-1">
            Env Keys (comma-separated)
          </label>
          <input
            id="svc-env-keys"
            type="text"
            value={envKeysInput}
            onChange={(e) => setEnvKeysInput(e.target.value)}
            placeholder="LEDGER_DB_URL, STRIPE_WEBHOOK_SECRET"
            className={`${INPUT_CLASS} font-mono`}
          />
        </div>

        <div>
          <label htmlFor="svc-desc" className="block font-medium text-gray-700 mb-1">
            Description
          </label>
          <textarea
            id="svc-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Service responsibility..."
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-gray-200 rounded text-gray-900 placeholder-gray-400 focus:outline-none focus:border-gray-900"
          />
        </div>

        <div className="pt-3 flex items-center justify-end gap-2 border-t border-gray-200">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 font-medium rounded border border-gray-200 text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-1.5 font-medium rounded bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-50"
          >
            {submitting ? 'Saving...' : 'Create Service'}
          </button>
        </div>
      </form>
    </DialogFrame>
  );
}

const EDGE_TYPES: DependencyType[] = ['http', 'queue', 'db', 'env'];
const CRITICALITIES: DependencyCriticality[] = ['hard', 'soft'];

export function LinkDependencyDialog({
  open,
  onClose,
  services,
  defaultFromServiceId,
  onLinked,
}: {
  open: boolean;
  onClose: () => void;
  services: ServiceRecord[];
  defaultFromServiceId?: string;
  onLinked: () => void;
}) {
  const [fromServiceId, setFromServiceId] = useState('');
  const [toServiceId, setToServiceId] = useState('');
  const [type, setType] = useState<DependencyType>('http');
  const [criticality, setCriticality] = useState<DependencyCriticality>('hard');
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [cyclePath, setCyclePath] = useState<string[] | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      const initialFrom = defaultFromServiceId || services[0]?._id || '';
      const initialTo = services.find((s) => s._id !== initialFrom)?._id || services[0]?._id || '';
      setFromServiceId(initialFrom);
      setToServiceId(initialTo);
      setType('http');
      setCriticality('hard');
      setConflictMessage(null);
      setCyclePath(null);
      setSubmitting(false);
    }
  }, [open, defaultFromServiceId, services]);

  const fromSvc = services.find((s) => s._id === fromServiceId);
  const toSvc = services.find((s) => s._id === toServiceId);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!fromServiceId || !toServiceId) return;
    setConflictMessage(null);
    setCyclePath(null);
    setSubmitting(true);

    try {
      await createDependency({ fromServiceId, toServiceId, type, criticality });
      onLinked();
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setConflictMessage(err.message);
        const foundCycle = err.details?.find((d) => Array.isArray(d.cyclePath))?.cyclePath;
        setCyclePath(foundCycle || null);
      } else {
        setConflictMessage('Unable to link dependency.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DialogFrame
      open={open}
      onClose={onClose}
      title="Link Dependency"
      description="Declare that changes upstream impact the downstream consumer."
    >
      <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
        <div className="bg-gray-50 border border-gray-200 rounded px-3 py-2 flex items-center justify-between gap-2 font-mono text-gray-800">
          <span className="truncate">{fromSvc?.slug || 'upstream'}</span>
          <ArrowRight className="w-3.5 h-3.5 text-gray-400 shrink-0" aria-hidden="true" />
          <span className="truncate text-right">{toSvc?.slug || 'downstream'}</span>
        </div>

        {conflictMessage && (
          <div role="alert" className="px-3 py-2.5 rounded bg-red-50 border border-red-200 text-red-900 space-y-1">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
              <p className="font-medium">{conflictMessage}</p>
            </div>
            {cyclePath && cyclePath.length > 0 && (
              <p className="pl-5 font-mono text-red-800">Cycle: {cyclePath.join(' -> ')}</p>
            )}
          </div>
        )}

        {services.length < 2 ? (
          <p className="text-gray-600">Register at least two services before linking dependencies.</p>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="dep-from" className="block font-medium text-gray-700 mb-1">
                  Upstream Provider
                </label>
                <select
                  id="dep-from"
                  value={fromServiceId}
                  onChange={(e) => {
                    setFromServiceId(e.target.value);
                    setConflictMessage(null);
                    setCyclePath(null);
                  }}
                  className={INPUT_CLASS}
                >
                  {services.map((svc) => (
                    <option key={svc._id} value={svc._id}>
                      {svc.name} ({svc.slug})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="dep-to" className="block font-medium text-gray-700 mb-1">
                  Downstream Consumer
                </label>
                <select
                  id="dep-to"
                  value={toServiceId}
                  onChange={(e) => {
                    setToServiceId(e.target.value);
                    setConflictMessage(null);
                    setCyclePath(null);
                  }}
                  className={INPUT_CLASS}
                >
                  {services.map((svc) => (
                    <option key={svc._id} value={svc._id}>
                      {svc.name} ({svc.slug})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="block font-medium text-gray-700 mb-1">Type</span>
                <div className="grid grid-cols-4 border border-gray-200 rounded overflow-hidden font-mono uppercase">
                  {EDGE_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setType(t)}
                      className={`py-1.5 transition-colors ${
                        type === t ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block font-medium text-gray-700 mb-1">Criticality</span>
                <div className="grid grid-cols-2 border border-gray-200 rounded overflow-hidden font-mono uppercase">
                  {CRITICALITIES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCriticality(c)}
                      className={`py-1.5 transition-colors ${
                        criticality === c
                          ? c === 'hard'
                            ? 'bg-red-700 text-white'
                            : 'bg-gray-900 text-white'
                          : 'bg-white text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}

        <div className="pt-3 flex items-center justify-end gap-2 border-t border-gray-200">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 font-medium rounded border border-gray-200 text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || services.length < 2}
            className="px-4 py-1.5 font-medium rounded bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-50"
          >
            {submitting ? 'Linking...' : 'Create Edge'}
          </button>
        </div>
      </form>
    </DialogFrame>
  );
}

export function CommandPalette({
  open,
  onClose,
  services,
  onSelectService,
}: {
  open: boolean;
  onClose: () => void;
  services: ServiceRecord[];
  onSelectService: (serviceId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return services;
    return services.filter(
      (svc) =>
        svc.name.toLowerCase().includes(q) ||
        svc.slug.toLowerCase().includes(q) ||
        (svc.ownerName && svc.ownerName.toLowerCase().includes(q)) ||
        (svc.ownerEmail && svc.ownerEmail.toLowerCase().includes(q))
    );
  }, [services, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = prev;
    };
  }, [open]);

  useEffect(() => {
    if (activeIndex >= filtered.length) setActiveIndex(0);
  }, [filtered.length, activeIndex]);

  if (!open) return null;

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (filtered.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[activeIndex];
      if (target) {
        onSelectService(target._id);
        onClose();
      }
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4 bg-gray-950/35"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick jump to service"
        onKeyDown={handleKeyDown}
        className="w-full max-w-xl bg-white border border-gray-200 rounded-md shadow-lg overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-3.5 border-b border-gray-200">
          <Search className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Jump to service by name, slug, or owner..."
            aria-label="Quick jump search"
            className="w-full h-10 bg-transparent text-xs text-gray-900 placeholder-gray-400 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 text-[10px] font-mono text-gray-500 border border-gray-200 rounded shrink-0">
            ESC
          </kbd>
        </div>

        <div className="max-h-72 overflow-y-auto divide-y divide-gray-100">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-gray-500">
              {services.length === 0 ? 'No services loaded yet.' : `No services match "${query.trim()}".`}
            </div>
          ) : (
            filtered.map((svc, idx) => (
              <button
                key={svc._id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  onSelectService(svc._id);
                  onClose();
                }}
                className={`w-full px-3.5 py-2 flex items-center justify-between gap-3 text-left text-xs transition-colors ${
                  idx === activeIndex ? 'bg-gray-100' : 'bg-white hover:bg-gray-50'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="font-medium text-gray-900 truncate">{svc.name}</span>
                    <span className="font-mono text-gray-400 truncate">{svc.slug}</span>
                  </div>
                  <p className="text-[11px] text-gray-500 truncate">
                    {svc.ownerName || 'Unassigned owner'}
                  </p>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="font-mono text-[11px] text-gray-500">{svc.tier}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
                </div>
              </button>
            ))
          )}
        </div>

        <div className="px-3.5 py-1.5 bg-gray-50 border-t border-gray-200 flex items-center justify-between text-[11px] font-mono text-gray-500">
          <span>Up/Down navigate · Enter inspect</span>
          <span className="tabular-nums">{filtered.length} matching</span>
        </div>
      </div>
    </div>
  );
}
