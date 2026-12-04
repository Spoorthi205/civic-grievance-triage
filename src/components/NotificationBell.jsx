import { useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  Bell,
  CheckCheck,
  CheckCircle2,
  GitMerge,
  Info,
} from 'lucide-react';
import { formatTimeAgo } from '../lib/api';

function typeIcon(type) {
  switch (type) {
    case 'escalated':
      return <AlertOctagon className="h-4 w-4 text-rose-600 shrink-0" />;
    case 'resolved':
      return <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />;
    case 'merged':
    case 'confirmed':
      return <GitMerge className="h-4 w-4 text-amber-600 shrink-0" />;
    default:
      return <Info className="h-4 w-4 text-indigo-600 shrink-0" />;
  }
}

export default function NotificationBell({
  notifications = [],
  unreadCount = 0,
  onMarkAllRead,
  onSelectNotification,
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    const onDocClick = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        className="relative inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 bg-white shadow-lg z-50 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-xs font-bold text-slate-900">
              Status Notifications ({unreadCount} unread)
            </p>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline cursor-pointer"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {notifications.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                No status updates yet. Updates appear here when your grievance is routed, merged, escalated, or resolved.
              </p>
            ) : (
              notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onSelectNotification?.(n);
                  }}
                  className={`flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-slate-50 cursor-pointer ${
                    !n.read ? 'bg-indigo-50/40' : 'bg-white'
                  }`}
                >
                  <div className="mt-0.5">{typeIcon(n.type)}</div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-bold text-slate-900">
                        {n.title}
                      </p>
                      {!n.read && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-indigo-600" />
                      )}
                    </div>
                    <p className="text-xs text-slate-600 leading-snug">
                      {n.message}
                    </p>
                    <p className="font-mono text-[10px] text-slate-400">
                      {n.complaintId} · {formatTimeAgo(n.createdAt)}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
