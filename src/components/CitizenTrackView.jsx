import { useEffect, useState } from 'react';
import {
  AlertOctagon,
  Building2,
  CheckCircle2,
  Clock,
  GitMerge,
  MapPin,
  RotateCcw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import LeafletMap from './LeafletMap';
import {
  STATUS_STYLES,
  URGENCY_STYLES,
  fetchComplaintById,
  formatSlaStatus,
  formatTimeAgo,
  reopenComplaint,
} from '../lib/api';

const WORKFLOW_STAGES = ['Submitted', 'Triaged', 'In Progress', 'Resolved'];

export default function CitizenTrackView({
  initialTrackingId,
  myTickets = [],
  allowSearch = true,
  onReopened,
}) {
  const [queryId, setQueryId] = useState(
    initialTrackingId || myTickets[0] || ''
  );
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [reopening, setReopening] = useState(false);
  const [reopenError, setReopenError] = useState('');

  const virtualClockOffsetHours = data?.virtualClockOffsetHours || 0;

  const loadComplaint = async (idToFetch) => {
    const trimmed = String(idToFetch || '').trim();
    if (!trimmed) {
      setData(null);
      setError('');
      return;
    }
    setLoading(true);
    setError('');
    setReopenError('');
    try {
      const res = await fetchComplaintById(trimmed);
      setData(res);
    } catch (err) {
      setError(err.message || 'Complaint not found');
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const target = initialTrackingId || myTickets[0] || '';
    if (target) {
      setQueryId(target);
      loadComplaint(target);
    } else {
      setData(null);
    }
  }, [initialTrackingId, myTickets[0], myTickets.length]);

  const handleReopen = async (e) => {
    e.preventDefault();
    if (!complaint) return;
    if (!reopenReason.trim()) {
      setReopenError('Please describe why the issue needs to be reopened.');
      return;
    }
    setReopening(true);
    setReopenError('');
    try {
      await reopenComplaint(complaint.id, {
        reason: reopenReason.trim(),
        citizenName: complaint.citizenName,
      });
      setReopenReason('');
      await loadComplaint(complaint.id);
      onReopened?.();
    } catch (err) {
      setReopenError(err.message || 'Could not reopen grievance.');
    } finally {
      setReopening(false);
    }
  };

  const complaint = data?.complaint;
  const hotspot = data?.hotspot;
  const currentStageIndex = complaint
    ? WORKFLOW_STAGES.indexOf(complaint.status)
    : -1;
  const sla = hotspot
    ? formatSlaStatus(hotspot.slaDeadline, hotspot.status, virtualClockOffsetHours)
    : null;

  return (
    <div className="space-y-6">
      {/* Search & Quick Select */}
      {allowSearch && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              Citizen Grievance Tracker
            </h2>
            <p className="text-sm text-slate-500">
              Inspect live department routing, status timeline, hotspot cluster merges, and SLA escalation alerts.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadComplaint(queryId);
            }}
            className="flex gap-2"
          >
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={queryId}
                onChange={(e) => setQueryId(e.target.value)}
                placeholder="Enter ID (e.g. GRV-2026-1001)"
                className="w-60 rounded-xl border border-slate-300 py-2 pr-3 pl-9 font-mono text-xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
            >
              Track
            </button>
          </form>
        </div>

        {/* Citizen's Submitted / Confirmed Tickets */}
        {myTickets.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-xs font-semibold text-slate-500">Your Recent Tickets:</span>
            {myTickets.slice(0, 7).map((ticketId) => {
              const active = complaint?.id === ticketId;
              return (
                <button
                  key={ticketId}
                  type="button"
                  onClick={() => {
                    setQueryId(ticketId);
                    loadComplaint(ticketId);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="font-mono font-semibold">{ticketId}</span>
                </button>
              );
            })}
          </div>
        )}
        </div>
      )}

      {loading && (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading tracking timeline...
        </div>
      )}

      {error && !loading && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">
          {error}
        </div>
      )}

      {!complaint && !loading && !error && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No grievances filed yet. Submit a report in the <span className="font-semibold text-slate-700">Report Grievance</span> tab to generate a tracking ID and live timeline.
        </div>
      )}

      {complaint && hotspot && !loading && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Main Timeline Card */}
          <div className="lg:col-span-8 space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold text-indigo-700">
                    {complaint.id}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                      STATUS_STYLES[complaint.status] || STATUS_STYLES.Triaged
                    }`}
                  >
                    {complaint.status}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                      (URGENCY_STYLES[hotspot.urgency] || URGENCY_STYLES.Medium).badge
                    }`}
                  >
                    {hotspot.urgency} · {hotspot.urgencyScore}/100
                  </span>
                </div>
                <h3 className="mt-2 text-lg font-bold text-slate-900">
                  {complaint.title}
                </h3>
                <p className="mt-1 text-sm text-slate-600">{complaint.description}</p>
                {complaint.wasTranslated && (
                  <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">
                      Original ({complaint.originalLanguage === 'kn' ? 'Kannada' : 'Hindi'}):
                    </span>{' '}
                    {complaint.originalTitle} — {complaint.originalDescription}
                  </div>
                )}
                {complaint.voiceUrl && (
                  <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="mb-1 text-[11px] font-semibold text-slate-600">
                      Citizen Voice Recording
                    </p>
                    <audio controls src={complaint.voiceUrl} className="h-8 w-full" />
                  </div>
                )}
              </div>
            </div>

            {/* Escalation Alert Banner */}
            {hotspot.escalated && (
              <div className="flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 p-4">
                <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                <div>
                  <p className="text-sm font-bold text-red-900">
                    Auto-Escalated to {hotspot.escalatedTo}
                  </p>
                  <p className="mt-0.5 text-xs text-red-800">
                    {hotspot.escalationReason}. Priority automatically elevated to Urgent.
                  </p>
                </div>
              </div>
            )}

            {/* 4-Stage Progress Bar */}
            <div>
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Redressal Progress
              </p>
              <div className="grid grid-cols-4 gap-2">
                {WORKFLOW_STAGES.map((stage, idx) => {
                  const completed = idx <= currentStageIndex;
                  const isCurrent = idx === currentStageIndex;
                  return (
                    <div key={stage} className="space-y-1.5">
                      <div
                        className={`h-2 rounded-full transition ${
                          completed
                            ? hotspot.status === 'Resolved'
                              ? 'bg-emerald-500'
                              : 'bg-indigo-600'
                            : 'bg-slate-200'
                        }`}
                      />
                      <div className="flex items-center gap-1">
                        {completed && (
                          <CheckCircle2
                            className={`h-3.5 w-3.5 ${
                              hotspot.status === 'Resolved'
                                ? 'text-emerald-600'
                                : 'text-indigo-600'
                            }`}
                          />
                        )}
                        <span
                          className={`text-xs font-medium ${
                            isCurrent ? 'font-bold text-slate-900' : 'text-slate-500'
                          }`}
                        >
                          {stage}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Citizen Reopen Flow when Resolved */}
            {complaint.status === 'Resolved' && (
              <form
                onSubmit={handleReopen}
                className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2.5"
              >
                <div className="flex items-center gap-2">
                  <RotateCcw className="h-4 w-4 text-amber-800" />
                  <p className="text-xs font-bold text-amber-950">
                    Issue Not Resolved? Reopen This Grievance
                  </p>
                </div>
                <p className="text-xs text-amber-900">
                  If field work is incomplete or the problem returned, reopen it to re-queue for inspection.
                </p>
                {reopenError && (
                  <p className="text-xs font-semibold text-red-700">{reopenError}</p>
                )}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={reopenReason}
                    onChange={(e) => setReopenReason(e.target.value)}
                    placeholder="Reason (e.g., leak resumed, debris left on road)"
                    className="flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs focus:border-slate-900 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={reopening}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {reopening ? 'Reopening...' : 'Reopen Issue'}
                  </button>
                </div>
              </form>
            )}

            {/* Detailed Activity Timeline */}
            <div>
              <p className="mb-4 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Live Audit Timeline
              </p>
              <div className="relative space-y-5 pl-6 before:absolute before:top-2 before:bottom-2 before:left-2 before:w-0.5 before:bg-slate-200">
                {complaint.timeline.map((ev, i) => (
                  <div key={i} className="relative">
                    <span
                      className={`absolute top-1 -left-6 h-4 w-4 rounded-full border-2 border-white ${
                        ev.isEscalation
                          ? 'bg-red-600'
                          : ev.step === 'Resolved'
                          ? 'bg-emerald-500'
                          : 'bg-indigo-600'
                      }`}
                    />
                    <div
                      className={`rounded-xl border p-3.5 ${
                        ev.isEscalation
                          ? 'border-red-200 bg-red-50/70'
                          : 'border-slate-200 bg-slate-50/70'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {ev.step}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {formatTimeAgo(ev.at, virtualClockOffsetHours)} · {ev.actor}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-700">{ev.note}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Metadata Column */}
          <div className="lg:col-span-4 space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
              <div className="flex items-start gap-3">
                <Building2 className="mt-0.5 h-5 w-5 text-indigo-600" />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Assigned Department
                  </p>
                  <p className="text-sm font-bold text-slate-900">
                    {hotspot.department}
                  </p>
                  <p className="text-xs text-slate-600">
                    {hotspot.assignedOfficer} · {hotspot.assignedUnit}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 border-t border-slate-100 pt-3">
                <Clock
                  className={`mt-0.5 h-5 w-5 ${
                    sla?.overdue ? 'text-red-600' : 'text-slate-500'
                  }`}
                />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    SLA Target ({hotspot.slaHours}h)
                  </p>
                  <p
                    className={`text-sm font-bold ${
                      sla?.overdue ? 'text-red-700' : 'text-slate-900'
                    }`}
                  >
                    {sla?.label}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 border-t border-slate-100 pt-3">
                <GitMerge className="mt-0.5 h-5 w-5 text-amber-600" />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Hotspot Cluster
                  </p>
                  <p className="text-sm font-bold text-slate-900">
                    {hotspot.id} · {hotspot.reportCount} citizen report
                    {hotspot.reportCount > 1 ? 's' : ''}
                  </p>
                  {complaint.isDuplicate && (
                    <p className="text-xs text-amber-800">
                      Merged with nearby reports in same spot
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-3 border-t border-slate-100 pt-3">
                <div className="flex items-start gap-3">
                  <MapPin className="mt-0.5 h-5 w-5 text-slate-500" />
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Location
                    </p>
                    <p className="text-xs text-slate-700">{complaint.address}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {complaint.lat.toFixed(4)}, {complaint.lng.toFixed(4)}
                    </p>
                  </div>
                </div>
                <LeafletMap
                  mode="pin"
                  lat={complaint.lat}
                  lng={complaint.lng}
                  address={complaint.address}
                  heightClass="h-48"
                />
              </div>
            </div>

            {/* Explainable Triage Box */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <ShieldAlert className="h-4 w-4 text-indigo-600" />
                Why This Priority?
              </p>
              <ul className="space-y-1.5">
                {(hotspot.triageReasons || []).map((reason, idx) => (
                  <li
                    key={idx}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800"
                  >
                    {reason}
                  </li>
                ))}
              </ul>
            </div>

            {complaint.photoUrl && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Citizen Photo Evidence
                </p>
                <img
                  src={complaint.photoUrl}
                  alt="Citizen grievance evidence"
                  className="h-48 w-full rounded-xl object-cover"
                />
                {complaint.photoCheck && (
                  <div
                    className={`rounded-lg border px-3 py-2 text-xs ${
                      complaint.photoCheck.verdict === 'mismatch'
                        ? 'border-red-200 bg-red-50 text-red-800'
                        : complaint.photoCheck.verdict === 'uncertain'
                        ? 'border-amber-200 bg-amber-50 text-amber-800'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    }`}
                  >
                    <p className="font-semibold">
                      Photo Check: {complaint.photoCheck.verdict.toUpperCase()} ({complaint.photoCheck.confidence}%)
                    </p>
                    <p className="mt-0.5">{complaint.photoCheck.reason}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
