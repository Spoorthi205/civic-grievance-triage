import { useEffect, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Clock,
  FileText,
  Layers,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import LeafletMap from './LeafletMap';
import { URGENCY_STYLES, fetchPublicTransparency } from '../lib/api';

export default function PublicTransparencyView({ liveGps = null }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showHeatmap, setShowHeatmap] = useState(true);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetchPublicTransparency();
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading public transparency metrics...
      </div>
    );
  }

  const summary = data?.summary || {
    totalReports: 0,
    totalHotspots: 0,
    activeHotspots: 0,
    resolvedHotspots: 0,
    resolutionRatePct: 0,
    slaCompliancePct: 100,
    avgResolutionHours: null,
  };
  const departments = data?.departments || [];
  const hotspots = data?.hotspots || [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Public Transparency &amp; Department Accountability
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Open civic ledger showing area issue density and department resolution performance. Personal citizen details are never exposed.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Total Reports</span>
            <FileText className="h-4 w-4 text-slate-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">
            {summary.totalReports}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Across {summary.totalHotspots} issue spot{summary.totalHotspots === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-800">
            <span>Resolution Rate</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-emerald-800">
            {summary.resolutionRatePct}%
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-700">
            {summary.resolvedHotspots} resolved · {summary.activeHotspots} open
          </p>
        </div>

        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-indigo-800">
            <span>SLA Compliance</span>
            <ShieldCheck className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-indigo-900">
            {summary.slaCompliancePct}%
          </p>
          <p className="mt-0.5 text-[11px] text-indigo-700">
            Handled within target deadline
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Avg Resolution</span>
            <Clock className="h-4 w-4 text-slate-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">
            {summary.avgResolutionHours !== null ? `${summary.avgResolutionHours}h` : '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Mean turnaround time
          </p>
        </div>
      </div>

      {/* Open Civic Map + Department Scorecard */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Open Area Complaint Map
              </h3>
              <p className="text-xs text-slate-500">
                Live geographic view of reported civic issues across neighborhoods.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowHeatmap((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                showHeatmap
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Heat-Map: {showHeatmap ? 'ON' : 'OFF'}
            </button>
          </div>

          <LeafletMap
            mode="heatmap"
            liveGps={liveGps}
            hotspots={hotspots}
            showHeatmap={showHeatmap}
            heightClass="h-84"
          />

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            {['Urgent', 'High', 'Medium', 'Low'].map((u) => (
              <span key={u} className="inline-flex items-center gap-1.5">
                <span className={`h-2.5 w-2.5 rounded-full ${URGENCY_STYLES[u].dot}`} />
                {u}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
              Resolved
            </span>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <BarChart3 className="h-4 w-4 text-slate-700" />
              Department Resolution Scorecard
            </h3>
            <p className="text-xs text-slate-500">
              Pending backlog, resolved volume, and turnaround speed per department.
            </p>
          </div>

          <div className="space-y-3">
            {departments.map((d) => (
              <div
                key={d.category}
                className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-slate-900">
                      {d.category}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {d.department}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-md bg-white border border-slate-200 px-2 py-0.5 font-mono text-xs font-bold text-slate-800">
                    {d.resolutionRatePct}% resolved
                  </span>
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${d.totalHotspots === 0 ? 100 : Math.max(6, d.resolutionRatePct)}%`,
                      backgroundColor: d.color,
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {d.resolved} resolved · {d.pending} pending
                    {d.escalated > 0 ? ` · ${d.escalated} overdue` : ''}
                  </span>
                  <span>
                    Avg: {d.avgResolutionHours !== null ? `${d.avgResolutionHours}h` : '—'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
