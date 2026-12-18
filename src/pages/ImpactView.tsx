import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Trash2,
} from 'lucide-react';
import {
  ApiError,
  type ChangeCheckStatus,
  type ImpactReport,
  createChangeCheck,
  deleteDependency,
  deleteService,
  fetchServiceImpact,
  formatImpactMarkdown,
} from '../api.ts';

interface ImpactViewProps {
  serviceId: string;
  onBack: () => void;
  onInspectService: (serviceId: string) => void;
  onOpenLinkDependency: (fromServiceId: string) => void;
  onCatalogChanged: () => void;
}

type EdgeFilter = 'all' | 'hard';

const CHECK_STATUSES: ChangeCheckStatus[] = ['pending', 'approved', 'blocked'];

function formatPoints(value: number): string {
  return Number.isInteger(value) ? `${value}` : value.toFixed(1);
}

function formatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getHopBarWidth(hop: number): number {
  if (hop === 1) return 100;
  if (hop === 2) return 64;
  return Math.max(24, 44 - (hop - 3) * 8);
}

export function ImpactView({
  serviceId,
  onBack,
  onInspectService,
  onOpenLinkDependency,
  onCatalogChanged,
}: ImpactViewProps) {
  const [report, setReport] = useState<ImpactReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [edgeFilter, setEdgeFilter] = useState<EdgeFilter>('all');
  const [copied, setCopied] = useState(false);
  const [confirmDeleteSvc, setConfirmDeleteSvc] = useState(false);
  const [deletingSvc, setDeletingSvc] = useState(false);

  const [confirmUnlinkId, setConfirmUnlinkId] = useState<string | null>(null);
  const [unlinkingId, setUnlinkingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [checkSummary, setCheckSummary] = useState('');
  const [checkStatus, setCheckStatus] = useState<ChangeCheckStatus>('pending');
  const [savingCheck, setSavingCheck] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchServiceImpact(serviceId, controller.signal)
      .then((data) => {
        setReport(data);
        const requiresGuardrail =
          data.riskLevel === 'high' ||
          data.missingOwners.length > 0 ||
          data.missingRunbooks.length > 0;
        setCheckStatus(requiresGuardrail ? 'blocked' : 'pending');
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setReport(null);
        setError(
          err instanceof ApiError
            ? err
            : new ApiError(0, 'UNKNOWN_ERROR', 'Failed to load impact report.')
        );
        setLoading(false);
      });

    return () => controller.abort();
  }, [serviceId, reloadKey]);

  useEffect(() => {
    setEdgeFilter('all');
    setCopied(false);
    setConfirmDeleteSvc(false);
    setConfirmUnlinkId(null);
    setCheckError(null);
    setActionError(null);
  }, [serviceId]);

  const filteredAffected = useMemo(() => {
    if (!report) return [];
    return edgeFilter === 'hard'
      ? report.affected.filter((item) => item.criticality === 'hard')
      : report.affected;
  }, [report, edgeFilter]);

  async function handleCopySummary() {
    if (!report) return;
    const markdown = formatImpactMarkdown(report);
    try {
      await navigator.clipboard.writeText(markdown);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = markdown;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  async function handleDeleteService() {
    setDeletingSvc(true);
    setActionError(null);
    try {
      await deleteService(serviceId);
      onCatalogChanged();
      onBack();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Unable to delete service.');
    } finally {
      setDeletingSvc(false);
    }
  }

  async function handleRemoveUpstream(dependencyId: string) {
    setUnlinkingId(dependencyId);
    setActionError(null);
    try {
      await deleteDependency(dependencyId);
      setConfirmUnlinkId(null);
      setReloadKey((k) => k + 1);
      onCatalogChanged();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Unable to remove dependency.');
    } finally {
      setUnlinkingId(null);
    }
  }

  async function handleSubmitCheck(e: FormEvent) {
    e.preventDefault();
    const trimmed = checkSummary.trim();
    if (trimmed.length < 3) {
      setCheckError('Enter a brief change summary (at least 3 characters).');
      return;
    }
    setSavingCheck(true);
    setCheckError(null);
    try {
      await createChangeCheck(serviceId, { summary: trimmed, status: checkStatus });
      setCheckSummary('');
      const requiresGuardrail =
        report !== null &&
        (report.riskLevel === 'high' ||
          report.missingOwners.length > 0 ||
          report.missingRunbooks.length > 0);
      setCheckStatus(requiresGuardrail ? 'blocked' : 'pending');
      setReloadKey((k) => k + 1);
      onCatalogChanged();
    } catch (err) {
      setCheckError(err instanceof ApiError ? err.message : 'Unable to save change check.');
    } finally {
      setSavingCheck(false);
    }
  }

  if (loading) {
    return (
      <div className="py-8 space-y-4 animate-pulse" aria-busy="true">
        <div className="h-5 w-48 bg-gray-100 rounded" />
        <div className="h-64 border-t border-gray-200 pt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 h-48 bg-gray-50 rounded" />
          <div className="lg:col-span-8 h-48 bg-gray-50 rounded" />
        </div>
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="py-12 text-center border-b border-gray-200 space-y-3">
        <p className="text-sm font-medium text-red-700">
          {error?.message || 'Unable to load service impact.'}
        </p>
        <div className="flex justify-center gap-2">
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="px-3.5 py-1.5 text-xs font-medium rounded bg-gray-900 text-white"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={onBack}
            className="px-3.5 py-1.5 text-xs font-medium rounded border border-gray-200 text-gray-700"
          >
            Back to Services
          </button>
        </div>
      </div>
    );
  }

  const clampedScore = Math.max(0, Math.min(100, report.riskScore));
  const breakdown = report.riskBreakdown;
  const rawTotal = breakdown.rawTotal;
  const barBase = rawTotal > 0 ? Math.max(100, rawTotal) : 100;

  const breakdownRows = [
    { key: 'direct', label: 'Direct (Hop 1)', pts: breakdown.directPoints, bar: 'bg-gray-900' },
    {
      key: 'transitive',
      label: 'Transitive (Hop 2+)',
      pts: breakdown.transitivePoints,
      bar: 'bg-gray-400',
    },
    {
      key: 'owners',
      label: 'Missing Owners (+10 ea)',
      pts: breakdown.missingOwnersPoints,
      bar: 'bg-red-600',
    },
    {
      key: 'runbooks',
      label: 'Missing Runbooks (+5 ea)',
      pts: breakdown.missingRunbooksPoints,
      bar: 'bg-amber-600',
    },
  ];

  const riskText =
    report.riskLevel === 'high'
      ? 'text-red-700'
      : report.riskLevel === 'medium'
        ? 'text-amber-700'
        : 'text-emerald-700';

  return (
    <div>
      {/* Breadcrumb & actions strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-gray-200">
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 font-medium text-gray-700 hover:text-gray-900 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Services</span>
          </button>
          <span aria-hidden="true">/</span>
          <span className="font-mono text-gray-900">{report.service.slug}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 transition-colors whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy PR Summary'}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenLinkDependency(report.service._id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 transition-colors whitespace-nowrap"
          >
            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Link Edge</span>
          </button>

          {confirmDeleteSvc ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={deletingSvc}
                onClick={handleDeleteService}
                className="px-3 py-1.5 text-xs font-medium rounded bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 whitespace-nowrap"
              >
                {deletingSvc ? 'Deleting...' : 'Confirm Delete'}
              </button>
              <button
                type="button"
                disabled={deletingSvc}
                onClick={() => setConfirmDeleteSvc(false)}
                className="px-2.5 py-1.5 text-xs font-medium rounded border border-gray-200 text-gray-700 whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDeleteSvc(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-gray-200 text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Delete</span>
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div role="alert" className="mt-3 px-3 py-2 rounded bg-red-50 border border-red-200 text-xs text-red-800">
          {actionError}
        </div>
      )}

      {/* Service header & operational readiness summary */}
      <div className="py-5 border-b border-gray-200 space-y-2">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-lg font-semibold tracking-tight text-gray-900">
            {report.service.name}
          </h1>
          <span className="font-mono text-xs text-gray-400">{report.service.slug}</span>
          <span className="text-gray-300" aria-hidden="true">·</span>
          <span className="font-mono text-xs text-gray-600 capitalize">{report.service.tier}</span>
        </div>

        {report.service.description && (
          <p className="text-sm text-gray-600 max-w-3xl">{report.service.description}</p>
        )}

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-gray-500 pt-0.5">
          <span>
            Owner:{' '}
            <span className={report.service.ownerName ? 'text-gray-800 font-medium' : 'text-red-700 font-medium'}>
              {report.service.ownerName
                ? `${report.service.ownerName}${report.service.ownerEmail ? ` (${report.service.ownerEmail})` : ''}`
                : 'Unassigned'}
            </span>
          </span>
          <span className="text-gray-300" aria-hidden="true">·</span>
          {report.service.runbookUrl ? (
            <a
              href={report.service.runbookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-gray-800 font-medium hover:underline underline-offset-2"
            >
              <span>Runbook</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          ) : (
            <span className="text-amber-700 font-medium">Runbook missing</span>
          )}
          {report.service.envKeys.length > 0 && (
            <>
              <span className="text-gray-300" aria-hidden="true">·</span>
              <span className="font-mono text-gray-600">{report.service.envKeys.join(', ')}</span>
            </>
          )}
        </div>

        {(report.missingOwners.length > 0 || report.missingRunbooks.length > 0) && (
          <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-amber-800">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Downstream gaps:</span>
            </span>
            {report.missingOwners.length > 0 && (
              <span className="text-red-700">
                Missing owner (+10 ea): <code className="font-mono">{report.missingOwners.join(', ')}</code>
              </span>
            )}
            {report.missingRunbooks.length > 0 && (
              <span>
                Missing runbook (+5 ea): <code className="font-mono">{report.missingRunbooks.join(', ')}</code>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Flush two-column split separated by 1px hairline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 lg:divide-x divide-gray-200">
        {/* Left Inspector Rail */}
        <div className="lg:col-span-4 py-6 lg:pr-6 space-y-6 divide-y divide-gray-200">
          {/* Risk Breakdown */}
          <section aria-label="Risk score breakdown" className="space-y-4">
            <div className="flex items-baseline justify-between">
              <div>
                <span className="block text-xs font-medium text-gray-500">Blast Risk Score</span>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className={`text-3xl font-mono font-semibold tabular-nums ${riskText}`}>
                    {clampedScore}
                  </span>
                  <span className="text-xs font-mono text-gray-400">/ 100</span>
                </div>
              </div>
              <span className={`text-xs font-mono font-semibold uppercase ${riskText}`}>
                {report.riskLevel} risk
              </span>
            </div>

            <div className="grid grid-cols-3 border-y border-gray-100 py-2.5 text-xs">
              <div>
                <span className="block text-gray-500">Affected</span>
                <span className="font-mono font-semibold tabular-nums text-gray-900">
                  {report.affectedCount}
                </span>
              </div>
              <div>
                <span className="block text-gray-500">Direct</span>
                <span className="font-mono font-semibold tabular-nums text-gray-900">
                  {report.directCount}
                </span>
              </div>
              <div>
                <span className="block text-gray-500">Transitive</span>
                <span className="font-mono font-semibold tabular-nums text-gray-900">
                  {report.transitiveCount}
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-gray-700">Breakdown</span>
                <span className="font-mono tabular-nums text-gray-500">
                  {rawTotal > 100 ? `raw ${formatPoints(rawTotal)} -> 100` : `${clampedScore} / 100`}
                </span>
              </div>

              <div
                className="h-1.5 w-full bg-gray-100 rounded-xs overflow-hidden flex gap-0.5"
                role="img"
                aria-label={`Risk score breakdown totaling ${clampedScore} of 100`}
              >
                {breakdownRows.map((seg) => {
                  if (seg.pts <= 0) return null;
                  return (
                    <div
                      key={seg.key}
                      className={`${seg.bar} h-full`}
                      style={{ width: `${Math.max((seg.pts / barBase) * 100, 3)}%` }}
                      title={`${seg.label}: +${formatPoints(seg.pts)} pts`}
                    />
                  );
                })}
              </div>

              <dl className="space-y-1 text-xs">
                {breakdownRows.map((seg) => (
                  <div key={seg.key} className="flex items-center justify-between">
                    <dt className="flex items-center gap-2 text-gray-600">
                      <span className={`w-2 h-2 rounded-xs ${seg.bar}`} aria-hidden="true" />
                      <span>{seg.label}</span>
                    </dt>
                    <dd
                      className={`font-mono tabular-nums ${
                        seg.pts > 0 ? 'text-gray-900 font-medium' : 'text-gray-400'
                      }`}
                    >
                      +{formatPoints(seg.pts)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          {/* Upstream Consumers */}
          <section className="pt-5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <h2 className="font-semibold text-gray-900">Upstream Providers</h2>
              <span className="font-mono tabular-nums text-gray-500">{report.upstream.length}</span>
            </div>

            {report.upstream.length === 0 ? (
              <p className="text-xs text-gray-500 py-2">No upstream dependencies declared.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {report.upstream.map((item) => {
                  const confirming = confirmUnlinkId === item.dependencyId;
                  const removing = unlinkingId === item.dependencyId;
                  return (
                    <li
                      key={item.dependencyId}
                      className="py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onInspectService(item.serviceId)}
                          className="font-medium text-gray-900 hover:underline underline-offset-2 truncate block"
                        >
                          {item.name}
                        </button>
                        <div className="font-mono text-[11px] text-gray-500">
                          {item.slug} · {item.type.toUpperCase()} ·{' '}
                          <span className={item.criticality === 'hard' ? 'text-red-700' : ''}>
                            {item.criticality.toUpperCase()}
                          </span>
                        </div>
                      </div>

                      {confirming ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={removing}
                            onClick={() => handleRemoveUpstream(item.dependencyId)}
                            className="px-2 py-1 rounded bg-red-600 text-white font-medium disabled:opacity-50"
                          >
                            {removing ? '...' : 'Remove'}
                          </button>
                          <button
                            type="button"
                            disabled={removing}
                            onClick={() => setConfirmUnlinkId(null)}
                            className="px-2 py-1 rounded border border-gray-200 text-gray-600"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmUnlinkId(item.dependencyId)}
                          className="text-gray-400 hover:text-red-700 transition-colors shrink-0"
                        >
                          Unlink
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Log Change Check Form */}
          <section className="pt-5">
            <form onSubmit={handleSubmitCheck} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-gray-900">Log Change Check</h2>
                <div
                  role="group"
                  aria-label="Change check status"
                  className="inline-flex border border-gray-200 rounded overflow-hidden text-[11px] font-mono"
                >
                  {CHECK_STATUSES.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setCheckStatus(opt)}
                      className={`px-2 py-0.5 capitalize transition-colors ${
                        checkStatus === opt
                          ? 'bg-gray-900 text-white'
                          : 'bg-white text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              {(report.riskLevel === 'high' ||
                report.missingOwners.length > 0 ||
                report.missingRunbooks.length > 0) && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                  Guardrail: defaulted to <span className="font-mono font-medium">blocked</span>{' '}
                  because of{' '}
                  {[
                    report.riskLevel === 'high' ? `high risk (${report.riskScore}/100)` : '',
                    report.missingOwners.length > 0
                      ? `${report.missingOwners.length} missing owner${report.missingOwners.length === 1 ? '' : 's'}`
                      : '',
                    report.missingRunbooks.length > 0
                      ? `${report.missingRunbooks.length} missing runbook${report.missingRunbooks.length === 1 ? '' : 's'}`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  . Click another status to override.
                </p>
              )}

              {checkError && <p className="text-xs text-red-700">{checkError}</p>}

              <div className="flex gap-2">
                <input
                  type="text"
                  value={checkSummary}
                  onChange={(e) => {
                    setCheckSummary(e.target.value);
                    if (checkError) setCheckError(null);
                  }}
                  maxLength={280}
                  placeholder="Change summary..."
                  aria-label="Change check summary"
                  className="flex-1 h-8 px-2.5 text-xs border border-gray-200 rounded text-gray-900 placeholder-gray-400 focus:outline-none focus:border-gray-900"
                />
                <button
                  type="submit"
                  disabled={savingCheck}
                  className="h-8 px-3 text-xs font-medium rounded bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {savingCheck ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </section>
        </div>

        {/* Right Impact Stream */}
        <div className="lg:col-span-8 py-6 lg:pl-6 space-y-6">
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2.5">
                <h2 className="text-sm font-semibold text-gray-900">Downstream Blast Radius</h2>
                <span className="font-mono text-xs tabular-nums text-gray-500">
                  {edgeFilter === 'hard'
                    ? `${filteredAffected.length} hard / ${report.affectedCount} total`
                    : `${report.affectedCount} ${report.affectedCount === 1 ? 'service' : 'services'}`}
                </span>
              </div>

              {report.affectedCount > 0 && (
                <div
                  role="group"
                  aria-label="Filter downstream edges by criticality"
                  className="inline-flex border border-gray-200 rounded overflow-hidden text-xs"
                >
                  <button
                    type="button"
                    onClick={() => setEdgeFilter('all')}
                    className={`px-3 py-1 transition-colors whitespace-nowrap ${
                      edgeFilter === 'all'
                        ? 'bg-gray-900 text-white font-medium'
                        : 'bg-white text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    All Edges
                  </button>
                  <button
                    type="button"
                    onClick={() => setEdgeFilter('hard')}
                    className={`px-3 py-1 transition-colors whitespace-nowrap ${
                      edgeFilter === 'hard'
                        ? 'bg-red-700 text-white font-medium'
                        : 'bg-white text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    Hard Only
                  </button>
                </div>
              )}
            </div>

            {filteredAffected.length === 0 ? (
              <div className="py-10 text-center border-y border-gray-200">
                <p className="text-xs font-medium text-gray-900">
                  {edgeFilter === 'hard' && report.affectedCount > 0
                    ? 'No hard-criticality downstream edges'
                    : 'No downstream dependents'}
                </p>
                {edgeFilter === 'hard' && report.affectedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setEdgeFilter('all')}
                    className="mt-2.5 px-3 py-1 text-xs font-medium rounded border border-gray-200 text-gray-700 hover:bg-gray-50"
                  >
                    Show All Edges
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-gray-100 border-y border-gray-200">
                {filteredAffected.map((item) => (
                  <div key={item.serviceId} className="py-3 space-y-1.5 hover:bg-gray-50/70 px-1">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => onInspectService(item.serviceId)}
                          className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-900 hover:underline underline-offset-2"
                        >
                          <span>{item.name}</span>
                          <ArrowRight className="w-3 h-3 text-gray-400" aria-hidden="true" />
                        </button>
                        <span className="font-mono text-xs text-gray-400">{item.slug}</span>
                        <span className="text-gray-300" aria-hidden="true">·</span>
                        <span className="font-mono text-xs text-gray-600">{item.tier}</span>
                      </div>

                      <div className="flex items-center gap-2 font-mono text-[11px] shrink-0">
                        <span className="text-gray-600 uppercase">{item.type}</span>
                        <span className="text-gray-300" aria-hidden="true">·</span>
                        <span className={item.criticality === 'hard' ? 'text-red-700 font-medium uppercase' : 'text-gray-500 uppercase'}>
                          {item.criticality}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="w-12 text-[11px] font-mono text-gray-500 tabular-nums shrink-0">
                        Hop {item.hop}
                      </span>
                      <div className="flex-1 h-1.5 bg-gray-100 rounded-xs overflow-hidden">
                        <div
                          className={`h-full ${item.hop === 1 ? 'bg-gray-900' : item.hop === 2 ? 'bg-gray-500' : 'bg-gray-300'}`}
                          style={{ width: `${getHopBarWidth(item.hop)}%` }}
                          aria-hidden="true"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-gray-500">
                      <span className={item.ownerName ? 'text-gray-600' : 'text-red-700 font-medium'}>
                        {item.ownerName || 'Unassigned owner'}
                      </span>
                      <span className="text-gray-300" aria-hidden="true">·</span>
                      {item.runbookUrl ? (
                        <a
                          href={item.runbookUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-gray-600 hover:text-gray-900 hover:underline underline-offset-2"
                        >
                          Runbook
                        </a>
                      ) : (
                        <span className="text-amber-700 font-medium">Missing runbook</span>
                      )}
                      <span className="text-gray-300" aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] text-gray-400 truncate">
                        {item.path.join(' -> ')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Pre-Deploy Change History */}
          <section className="pt-2 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-gray-900">Pre-Deploy Change History</h2>
              <span className="font-mono text-xs tabular-nums text-gray-500">
                {report.recentChangeChecks.length}
              </span>
            </div>

            {report.recentChangeChecks.length === 0 ? (
              <p className="text-xs text-gray-500 py-4 border-y border-gray-200">
                No pre-deploy change checks recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto border-y border-gray-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-medium text-gray-500">
                      <th scope="col" className="py-2 px-3">Timestamp</th>
                      <th scope="col" className="py-2 px-3">Summary</th>
                      <th scope="col" className="py-2 px-3">Status</th>
                      <th scope="col" className="py-2 px-3 text-right">Affected</th>
                      <th scope="col" className="py-2 px-3 text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {report.recentChangeChecks.map((check) => (
                      <tr key={check._id} className="hover:bg-gray-50/70">
                        <td className="py-2 px-3 font-mono text-gray-500 tabular-nums whitespace-nowrap">
                          {formatTime(check.createdAt)}
                        </td>
                        <td className="py-2 px-3 text-gray-900">{check.summary}</td>
                        <td className="py-2 px-3 font-mono capitalize whitespace-nowrap">
                          <span
                            className={
                              check.status === 'approved'
                                ? 'text-emerald-700'
                                : check.status === 'blocked'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }
                          >
                            {check.status}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-gray-600">
                          {check.affectedCount}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-medium text-gray-900">
                          {check.riskScore}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
