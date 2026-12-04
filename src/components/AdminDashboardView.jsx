import { useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FastForward,
  FileText,
  Flame,
  GitMerge,
  Layers,
  Search,
  ShieldAlert,
  Siren,
} from 'lucide-react';
import LeafletMap from './LeafletMap';
import {
  STATUS_STYLES,
  URGENCY_STYLES,
  formatSlaStatus,
  formatTimeAgo,
  runEscalation,
  updateHotspotStatus,
} from '../lib/api';

export default function AdminDashboardView({
  dashboard,
  liveGps,
  onRefresh,
  onInspectComplaint,
  onLiveLocationFound,
  onLiveLocationError,
}) {
  const [queueView, setQueueView] = useState('hotspots'); // 'hotspots' | 'submissions'
  const [submissionQuery, setSubmissionQuery] = useState('');
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [selectedDept, setSelectedDept] = useState('ALL');
  const [selectedUrgency, setSelectedUrgency] = useState('ALL');
  const [showResolved, setShowResolved] = useState(true);
  const [selectedHotspotId, setSelectedHotspotId] = useState(null);
  const [expandedHotspots, setExpandedHotspots] = useState({});
  const [statusNotes, setStatusNotes] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [escalating, setEscalating] = useState(false);
  const [escalationBannerMsg, setEscalationBannerMsg] = useState('');

  if (!dashboard) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading Admin Command Center...
      </div>
    );
  }

  const {
    summary,
    departmentStats,
    hotspots,
    complaints,
    virtualClockOffsetHours = 0,
  } = dashboard;

  const filteredHotspots = hotspots.filter((hs) => {
    if (!showResolved && hs.status === 'Resolved') return false;
    if (selectedDept !== 'ALL' && hs.category !== selectedDept) return false;
    if (selectedUrgency !== 'ALL' && hs.urgency !== selectedUrgency) return false;
    return true;
  });

  const subQuery = submissionQuery.trim().toLowerCase();
  const filteredComplaints = complaints.filter((c) => {
    if (!showResolved && c.status === 'Resolved') return false;
    if (selectedDept !== 'ALL' && c.category !== selectedDept) return false;
    if (selectedUrgency !== 'ALL' && c.urgency !== selectedUrgency) return false;
    if (!subQuery) return true;
    return (
      c.id.toLowerCase().includes(subQuery) ||
      (c.title || '').toLowerCase().includes(subQuery) ||
      (c.citizenName || '').toLowerCase().includes(subQuery) ||
      (c.submittedByEmail || '').toLowerCase().includes(subQuery) ||
      (c.address || '').toLowerCase().includes(subQuery) ||
      (c.department || '').toLowerCase().includes(subQuery)
    );
  });

  const escalatedHotspots = hotspots.filter(
    (hs) => hs.escalated && hs.status !== 'Resolved'
  );

  const toggleExpand = (id) => {
    setExpandedHotspots((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleStatusChange = async (hotspotId, nextStatus) => {
    setBusyId(hotspotId);
    try {
      const note = statusNotes[hotspotId] || '';
      await updateHotspotStatus(hotspotId, nextStatus, note);
      setStatusNotes((prev) => ({ ...prev, [hotspotId]: '' }));
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleSimulateEscalation = async (advanceHours) => {
    setEscalating(true);
    try {
      const res = await runEscalation(advanceHours);
      if (res.newlyEscalated?.length > 0) {
        setEscalationBannerMsg(
          `Auto-escalated ${res.newlyEscalated.length} overdue hotspot(s): ${res.newlyEscalated.join(', ')}`
        );
      } else if (advanceHours > 0) {
        setEscalationBannerMsg(
          `Simulated +${advanceHours}h elapsed (total +${res.virtualClockOffsetHours}h). No new SLA breaches yet.`
        );
      } else {
        setEscalationBannerMsg('SLA escalation check completed.');
      }
      await onRefresh();
    } finally {
      setEscalating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Active Hotspots</span>
            <Flame className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">
            {summary.activeHotspots}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            From {summary.totalComplaints} citizen reports
          </p>
        </div>

        <div className="rounded-2xl border border-red-200 bg-red-50/60 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-red-700">
            <span>Urgent Priority</span>
            <Siren className="h-4 w-4 text-red-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-red-700">
            {summary.urgentCount}
          </p>
          <p className="mt-0.5 text-[11px] text-red-600">
            Immediate dispatch required
          </p>
        </div>

        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-rose-800">
            <span>SLA Escalated</span>
            <AlertOctagon className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-rose-800">
            {summary.escalatedCount}
          </p>
          <p className="mt-0.5 text-[11px] text-rose-700">
            Senior officer alerted
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-amber-800">
            <span>Merged Reports</span>
            <GitMerge className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-amber-900">
            {summary.mergedDuplicates}
          </p>
          <p className="mt-0.5 text-[11px] text-amber-700">
            Duplicates clustered cleanly
          </p>
        </div>

        <div className="col-span-2 sm:col-span-1 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-800">
            <span>Resolved</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-emerald-800">
            {summary.resolvedHotspots}
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-700">
            Closed & verified
          </p>
        </div>
      </div>

      {/* SLA Escalation Monitor */}
      <div className="rounded-xl border border-slate-200 border-l-4 border-l-rose-600 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  SLA Escalation Monitor
                </h3>
                {virtualClockOffsetHours > 0 && (
                  <span className="rounded-full bg-slate-900 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-white">
                    Simulated Clock: +{virtualClockOffsetHours}h
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600">
                {escalatedHotspots.length > 0
                  ? `${escalatedHotspots.length} active hotspot(s) breached SLA and escalated to senior department officers.`
                  : 'All active hotspots are currently within SLA deadlines.'}
              </p>
              {escalationBannerMsg && (
                <p className="mt-1 text-xs font-semibold text-rose-700">
                  {escalationBannerMsg}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={escalating}
              onClick={() => handleSimulateEscalation(24)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
            >
              <FastForward className="h-3.5 w-3.5" />
              Advance +24h
            </button>
            <button
              type="button"
              disabled={escalating}
              onClick={() => handleSimulateEscalation(48)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
            >
              <FastForward className="h-3.5 w-3.5" />
              Advance +48h
            </button>
          </div>
        </div>
      </div>

      {/* Map Heat-Map + Pending-by-Department Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Map Heat-map */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Complaint Heat-Map &amp; Clusters
              </h3>
              <p className="text-xs text-slate-500">
                Marker size scales with merged reports; heat intensity reflects urgency score.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowHeatmap((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                showHeatmap
                  ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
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
            hotspots={filteredHotspots}
            selectedHotspotId={selectedHotspotId}
            onSelectHotspot={(hs) => {
              setSelectedHotspotId(hs.id);
              setExpandedHotspots((prev) => ({ ...prev, [hs.id]: true }));
            }}
            onLiveLocationFound={onLiveLocationFound}
            onLiveLocationError={onLiveLocationError}
            showHeatmap={showHeatmap}
            heightClass="h-88"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-3">
              {['Urgent', 'High', 'Medium', 'Low'].map((u) => (
                <span key={u} className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${URGENCY_STYLES[u].dot}`}
                  />
                  {u}
                </span>
              ))}
            </div>
            {selectedHotspotId && (
              <button
                type="button"
                onClick={() => setSelectedHotspotId(null)}
                className="font-semibold text-indigo-600 hover:underline cursor-pointer"
              >
                Clear map selection ({selectedHotspotId})
              </button>
            )}
          </div>
        </div>

        {/* Pending-by-Department View */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="flex items-center gap-1.5 text-base font-bold text-slate-900">
                <Building2 className="h-4 w-4 text-indigo-600" />
                Pending by Department
              </h3>
              <p className="text-xs text-slate-500">
                Click any department to filter the priority queue.
              </p>
            </div>
            {selectedDept !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedDept('ALL')}
                className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
              >
                Show All
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            {departmentStats.map((dept) => {
              const isSelected = selectedDept === dept.category;
              const total = dept.pending + dept.resolved || 1;
              const pendingPct = Math.round((dept.pending / total) * 100);
              return (
                <button
                  key={dept.category}
                  type="button"
                  onClick={() =>
                    setSelectedDept(isSelected ? 'ALL' : dept.category)
                  }
                  className={`w-full rounded-xl border p-3 text-left transition cursor-pointer ${
                    isSelected
                      ? 'border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-500/20'
                      : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900">
                        {dept.category}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {dept.department}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {dept.escalated > 0 && (
                        <span className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                          {dept.escalated} ESC
                        </span>
                      )}
                      {dept.urgent > 0 && (
                        <span className="rounded-md bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
                          {dept.urgent} Urgent
                        </span>
                      )}
                      <span className="rounded-md bg-slate-200 px-2 py-0.5 font-mono text-xs font-bold text-slate-800">
                        {dept.pending} Pending
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${dept.pending === 0 ? 0 : Math.max(12, pendingPct)}%`,
                          backgroundColor: dept.color,
                        }}
                      />
                    </div>
                    <span className="text-[10px] text-slate-500">
                      {dept.totalReports} reports · {dept.resolved} resolved
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Priority Queue & All Citizen Submissions */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setQueueView('hotspots')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    queueView === 'hotspots'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Activity className="h-3.5 w-3.5" />
                  Hotspot Queue ({filteredHotspots.length})
                </button>
                <button
                  type="button"
                  onClick={() => setQueueView('submissions')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    queueView === 'submissions'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  All Citizen Submissions ({filteredComplaints.length})
                </button>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              {queueView === 'hotspots'
                ? 'Clustered issue hotspots ordered by SLA status, severity score, and report count.'
                : 'Complete chronological log of every individual citizen grievance & confirmation submitted.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {queueView === 'submissions' && (
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={submissionQuery}
                  onChange={(e) => setSubmissionQuery(e.target.value)}
                  placeholder="Search ID, citizen, street, dept..."
                  className="w-52 rounded-lg border border-slate-300 py-1 pr-2.5 pl-8 text-xs focus:border-slate-900 focus:outline-none"
                />
              </div>
            )}
            {['ALL', 'Urgent', 'High', 'Medium', 'Low'].map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setSelectedUrgency(lvl)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                  selectedUrgency === lvl
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {lvl === 'ALL' ? 'All Urgencies' : lvl}
              </button>
            ))}
            <label className="ml-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={showResolved}
                onChange={(e) => setShowResolved(e.target.checked)}
                className="rounded border-slate-300"
              />
              Show Resolved
            </label>
          </div>
        </div>

        {queueView === 'submissions' ? (
          <div className="space-y-3">
            {filteredComplaints.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No citizen submissions match the current filter.
              </p>
            ) : (
              filteredComplaints.map((c) => {
                const urgencyStyle = URGENCY_STYLES[c.urgency] || URGENCY_STYLES.Medium;
                return (
                  <div
                    key={c.id}
                    className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/40 p-4 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-indigo-700">
                          {c.id}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          → {c.hotspotId}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${urgencyStyle.badge}`}
                        >
                          {c.urgency} · {c.urgencyScore}/100
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            STATUS_STYLES[c.status] || STATUS_STYLES.Triaged
                          }`}
                        >
                          {c.status}
                        </span>
                        {c.isConfirmation ? (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                            +1 CONFIRMATION
                          </span>
                        ) : c.isDuplicate ? (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                            MERGED REPORT
                          </span>
                        ) : null}
                        {c.wasTranslated && (
                          <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 uppercase">
                            {c.originalLanguage} → EN
                          </span>
                        )}
                        <span className="text-[11px] text-slate-400">
                          {formatTimeAgo(c.createdAt, virtualClockOffsetHours)}
                        </span>
                      </div>

                      <h4 className="text-sm font-bold text-slate-900">
                        {c.title}
                      </h4>
                      <p className="text-xs text-slate-600">
                        {c.description}
                      </p>
                      {c.wasTranslated && c.originalTitle && (
                        <p className="text-[11px] text-slate-500 italic">
                          Original ({c.originalLanguage}): {c.originalTitle}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-[11px] text-slate-600">
                        <span>
                          <strong className="text-slate-800">Citizen:</strong> {c.citizenName}
                          {c.submittedByEmail ? ` (${c.submittedByEmail})` : ''}
                          {c.citizenPhone ? ` · ${c.citizenPhone}` : ''}
                        </span>
                        <span>
                          <strong className="text-slate-800">Department:</strong> {c.department}
                        </span>
                        <span>
                          <strong className="text-slate-800">Location:</strong> {c.address}
                        </span>
                      </div>
                      {c.voiceUrl && (
                        <audio controls src={c.voiceUrl} className="mt-1.5 h-8 w-full max-w-md" />
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end">
                      {c.photoUrl && (
                        <img
                          src={c.photoUrl}
                          alt="Citizen submission"
                          className="h-16 w-20 rounded-lg border border-slate-200 object-cover"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => onInspectComplaint(c.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Open Timeline
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : (
        <div className="space-y-4">
          {filteredHotspots.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No hotspots match the current filter.
            </p>
          ) : (
            filteredHotspots.map((hs, index) => {
              const urgencyStyle = URGENCY_STYLES[hs.urgency] || URGENCY_STYLES.Medium;
              const sla = formatSlaStatus(hs.slaDeadline, hs.status, virtualClockOffsetHours);
              const linkedComplaints = complaints.filter((c) => c.hotspotId === hs.id);
              const isExpanded = Boolean(expandedHotspots[hs.id]);
              const isHighlighted = selectedHotspotId === hs.id;

              return (
                <div
                  key={hs.id}
                  className={`rounded-2xl border p-5 transition ${
                    hs.escalated && hs.status !== 'Resolved'
                      ? 'border-rose-300 bg-rose-50/40'
                      : isHighlighted
                      ? 'border-indigo-500 bg-indigo-50/30 ring-2 ring-indigo-500/20'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    {/* Left Details */}
                    <div className="space-y-2.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-400">
                          #{index + 1}
                        </span>
                        <span className="font-mono text-xs font-bold text-indigo-700">
                          {hs.id}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${urgencyStyle.badge}`}
                        >
                          {hs.urgency} · {hs.urgencyScore}/100
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                            STATUS_STYLES[hs.status] || STATUS_STYLES.Triaged
                          }`}
                        >
                          {hs.status}
                        </span>
                        {hs.reportCount > 1 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-xs font-bold text-amber-900">
                            <GitMerge className="h-3 w-3" />
                            {hs.reportCount} Reports Merged
                          </span>
                        )}
                        {hs.escalated && hs.status !== 'Resolved' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-bold text-white">
                            <AlertOctagon className="h-3 w-3" />
                            AUTO-ESCALATED → {hs.escalatedTo}
                          </span>
                        )}
                      </div>

                      <div>
                        <h4 className="text-base font-bold text-slate-900">
                          {hs.title}
                        </h4>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {hs.address} · Routed to{' '}
                          <span className="font-semibold text-slate-800">
                            {hs.department}
                          </span>{' '}
                          ({hs.assignedOfficer})
                        </p>
                      </div>

                      {/* Explainable Triage Reasons */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 mr-1">
                          <ShieldAlert className="h-3.5 w-3.5 text-indigo-600" />
                          Why:
                        </span>
                        {(hs.triageReasons || []).map((reason, idx) => (
                          <span
                            key={idx}
                            className={`rounded-lg border px-2.5 py-1 text-xs ${
                              reason.startsWith('SLA breached')
                                ? 'border-rose-300 bg-rose-100 font-semibold text-rose-900'
                                : reason.startsWith('Hotspot cluster')
                                ? 'border-amber-300 bg-amber-50 font-semibold text-amber-900'
                                : 'border-slate-200 bg-slate-50 text-slate-700'
                            }`}
                          >
                            {reason}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Right SLA & Action Controls */}
                    <div className="lg:w-80 shrink-0 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                          <Clock className="h-3.5 w-3.5" />
                          SLA ({hs.slaHours}h):
                        </span>
                        <span
                          className={`font-bold ${
                            sla.overdue && hs.status !== 'Resolved'
                              ? 'text-rose-700'
                              : 'text-slate-800'
                          }`}
                        >
                          {sla.label}
                        </span>
                      </div>

                      <input
                        type="text"
                        value={statusNotes[hs.id] || ''}
                        onChange={(e) =>
                          setStatusNotes((prev) => ({
                            ...prev,
                            [hs.id]: e.target.value,
                          }))
                        }
                        placeholder="Optional officer action note..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                      />

                      <div className="grid grid-cols-3 gap-1.5">
                        {['Triaged', 'In Progress', 'Resolved'].map((st) => (
                          <button
                            key={st}
                            type="button"
                            disabled={busyId === hs.id || hs.status === st}
                            onClick={() => handleStatusChange(hs.id, st)}
                            className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                              hs.status === st
                                ? 'bg-slate-900 text-white'
                                : st === 'Resolved'
                                ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                            } disabled:opacity-60`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleExpand(hs.id)}
                        className="flex w-full items-center justify-between pt-1 text-xs font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer"
                      >
                        <span>
                          Inspect {linkedComplaints.length} Citizen Report
                          {linkedComplaints.length !== 1 ? 's' : ''}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Expanded Linked Reports */}
                  {isExpanded && (
                    <div className="mt-4 border-t border-slate-200 pt-4 space-y-2.5">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Merged Citizen Reports & Evidence
                      </p>
                      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                        {linkedComplaints.map((c) => (
                          <div
                            key={c.id}
                            className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-xs font-bold text-indigo-700">
                                  {c.id}
                                </span>
                                {c.isDuplicate && (
                                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                    DUPLICATE MERGED
                                  </span>
                                )}
                                {c.wasTranslated && (
                                  <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 uppercase">
                                    {c.originalLanguage} → EN
                                  </span>
                                )}
                                {c.photoCheck && (
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                      c.photoCheck.verdict === 'mismatch'
                                        ? 'bg-red-100 text-red-800'
                                        : c.photoCheck.verdict === 'uncertain'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-emerald-100 text-emerald-800'
                                    }`}
                                  >
                                    Photo: {c.photoCheck.verdict}
                                  </span>
                                )}
                                <span className="text-[11px] text-slate-400">
                                  {formatTimeAgo(c.createdAt, virtualClockOffsetHours)}
                                </span>
                              </div>
                              <p className="text-xs font-semibold text-slate-900">
                                {c.title}
                              </p>
                              <p className="text-[11px] text-slate-600 line-clamp-2">
                                {c.description}
                              </p>
                              {c.wasTranslated && (
                                <p className="text-[11px] text-slate-500 italic">
                                  Original ({c.originalLanguage}): {c.originalTitle}
                                </p>
                              )}
                              {c.voiceUrl && (
                                <audio controls src={c.voiceUrl} className="mt-1 h-7 w-full" />
                              )}
                              <p className="text-[11px] text-slate-500">
                                Filed by {c.citizenName}
                              </p>
                              <button
                                type="button"
                                onClick={() => onInspectComplaint(c.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                              >
                                Open Citizen Timeline
                                <ExternalLink className="h-3 w-3" />
                              </button>
                            </div>
                            {c.photoUrl && (
                              <img
                                src={c.photoUrl}
                                alt="Evidence"
                                className="h-16 w-16 shrink-0 rounded-lg border border-slate-200 object-cover"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
        )}
      </div>
    </div>
  );
}
