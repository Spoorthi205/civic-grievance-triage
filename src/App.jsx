import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  FilePlus2,
  Globe,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  SearchCheck,
  ShieldCheck,
  X,
} from 'lucide-react';
import CitizenSubmitView from './components/CitizenSubmitView';
import CitizenTrackView from './components/CitizenTrackView';
import AdminDashboardView from './components/AdminDashboardView';
import AuthPortalView from './components/AuthPortalView';
import PublicTransparencyView from './components/PublicTransparencyView';
import NotificationBell from './components/NotificationBell';
import {
  checkSession,
  fetchDashboard,
  fetchIpLocation,
  fetchMyComplaints,
  fetchMyNotifications,
  loginPortal,
  logoutPortal,
  markNotificationsRead,
  resetDemoData,
} from './lib/api';

const CITIZEN_TABS = [
  { id: 'submit', label: 'Report Grievance', icon: FilePlus2 },
  { id: 'track', label: 'Track Status', icon: SearchCheck },
  { id: 'transparency', label: 'Public Transparency', icon: Globe },
];

function isAdminUrl() {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname.toLowerCase();
  const h = window.location.hash.toLowerCase();
  return p.startsWith('/admin') || p.startsWith('/owner') || h.startsWith('#admin') || h.startsWith('#owner');
}

export default function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [sessionUser, setSessionUser] = useState(null);

  // Citizen phase state
  const [activeTab, setActiveTab] = useState('submit');
  const [trackingId, setTrackingId] = useState('');
  const [myComplaints, setMyComplaints] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Admin phase state
  const [dashboard, setDashboard] = useState(null);
  const [resetting, setResetting] = useState(false);
  const [adminInspectId, setAdminInspectId] = useState(null);

  // Admin Login Modal state (for switching from Citizen -> Admin during demos)
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [modalAdminEmail, setModalAdminEmail] = useState('');
  const [modalAdminPassword, setModalAdminPassword] = useState('');
  const [modalAdminError, setModalAdminError] = useState('');
  const [modalAdminLoading, setModalAdminLoading] = useState(false);

  // Live GPS state
  const [liveGps, setLiveGps] = useState(null);
  const [gpsStatus, setGpsStatus] = useState('loading'); // 'loading' | 'active' | 'network' | 'error'
  const [gpsErrorReason, setGpsErrorReason] = useState('');
  const [gpsRefreshTick, setGpsRefreshTick] = useState(0);

  const loadMyHistory = useCallback(async () => {
    const [list, notifData] = await Promise.all([
      fetchMyComplaints(),
      fetchMyNotifications(),
    ]);
    setMyComplaints(list);
    setNotifications(notifData.notifications || []);
    setUnreadCount(notifData.unreadCount || 0);
  }, []);

  const loadAdminDashboard = useCallback(async () => {
    try {
      const data = await fetchDashboard();
      setDashboard(data);
    } catch (err) {
      if (err.message === 'UNAUTHORIZED') {
        setSessionUser(null);
        setDashboard(null);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    checkSession().then((res) => {
      if (!active) return;
      if (res.authenticated && res.user) {
        setSessionUser(res.user);
        if (res.user.role === 'admin') {
          loadAdminDashboard();
        } else {
          loadMyHistory();
        }
      }
      setAuthChecked(true);
    });
    return () => {
      active = false;
    };
  }, [loadAdminDashboard, loadMyHistory]);

  const applyLiveLocation = useCallback((loc) => {
    if (!loc || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') return;
    setGpsErrorReason('');
    setLiveGps({
      lat: Number(loc.lat.toFixed(6)),
      lng: Number(loc.lng.toFixed(6)),
      accuracy: loc.accuracy || 50,
      source: loc.source || 'gps',
    });
    setGpsStatus('active');
  }, []);

  const handleLiveLocationError = useCallback((msg) => {
    setGpsErrorReason(
      msg || 'Unable to read live device GPS (check browser & Windows Location permissions).'
    );
  }, []);

  const fallbackToNetworkLocation = useCallback(async (reasonText) => {
    if (reasonText) setGpsErrorReason(reasonText);
    const netLoc = await fetchIpLocation();
    if (netLoc && typeof netLoc.lat === 'number' && typeof netLoc.lng === 'number') {
      setLiveGps((prev) => {
        if (prev && prev.source === 'gps' && prev.accuracy < 1500) return prev;
        return {
          lat: Number(netLoc.lat.toFixed(6)),
          lng: Number(netLoc.lng.toFixed(6)),
          accuracy: netLoc.accuracy || 3500,
          source: 'network-ip',
          city: netLoc.city || null,
        };
      });
      setGpsStatus((prev) => (prev === 'active' ? 'active' : 'network'));
    } else {
      setGpsStatus((prev) => (prev === 'active' ? 'active' : 'error'));
    }
  }, []);

  const requestGps = useCallback(() => {
    setGpsRefreshTick((t) => t + 1);
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      fallbackToNetworkLocation(
        'Open via http://localhost:5173 or HTTPS for live browser GPS — centered via network.'
      );
      return;
    }
    if (!navigator.geolocation) {
      fallbackToNetworkLocation('Browser does not support GPS geolocation.');
      return;
    }
    setGpsStatus((prev) => (prev === 'active' ? 'active' : 'loading'));

    // Immediately show fast provisional IP center if GPS takes >900ms, then upgrade seamlessly
    let resolved = false;
    const quickFallbackTimer = setTimeout(() => {
      if (!resolved) {
        fallbackToNetworkLocation('');
      }
    }, 900);

    const applyPosition = (pos) => {
      resolved = true;
      clearTimeout(quickFallbackTimer);
      setGpsErrorReason('');
      setLiveGps({
        lat: Number(pos.coords.latitude.toFixed(6)),
        lng: Number(pos.coords.longitude.toFixed(6)),
        accuracy: pos.coords.accuracy,
        source: 'gps',
      });
      setGpsStatus('active');
    };

    // Fast coarse/Wi-Fi lock first (works quickly on desktops & laptops), then high-accuracy refinement
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        applyPosition(pos);
        // Refine with high accuracy in background if initial accuracy > 80m
        if (pos.coords.accuracy > 80) {
          navigator.geolocation.getCurrentPosition(
            applyPosition,
            () => {},
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
          );
        }
      },
      (err) => {
        if (err.code === 1) {
          resolved = true;
          clearTimeout(quickFallbackTimer);
          fallbackToNetworkLocation(
            'Browser location permission denied — allow location in the address bar or drag the Leaflet pin.'
          );
          return;
        }
        // Try high-accuracy once if standard network geolocation errored
        navigator.geolocation.getCurrentPosition(
          applyPosition,
          () => {
            resolved = true;
            clearTimeout(quickFallbackTimer);
            fallbackToNetworkLocation(
              'Windows/Browser Location unavailable — turn on Windows Location Settings, or drag the Leaflet pin / search street.'
            );
          },
          { enableHighAccuracy: true, timeout: 7000, maximumAge: 10000 }
        );
      },
      { enableHighAccuracy: false, timeout: 4500, maximumAge: 60000 }
    );
  }, [fallbackToNetworkLocation]);

  useEffect(() => {
    requestGps();
    if (!navigator.geolocation || (typeof window !== 'undefined' && !window.isSecureContext)) {
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const next = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: pos.coords.accuracy,
          source: 'gps',
        };
        setGpsErrorReason('');
        setLiveGps((prev) => {
          if (
            prev &&
            prev.source === 'gps' &&
            prev.accuracy < 150 &&
            next.accuracy > prev.accuracy * 2.5
          ) {
            return prev;
          }
          return next;
        });
        setGpsStatus('active');
      },
      () => {
        // Handled by requestGps fallback
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 15000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [requestGps]);

  const handleAuthenticated = (user) => {
    setSessionUser(user);
    setActiveTab('submit');
    setTrackingId('');
    setAdminInspectId(null);
    if (user.role === 'admin') {
      loadAdminDashboard();
    } else {
      loadMyHistory();
    }
  };

  const handleLogout = async () => {
    await logoutPortal();
    setSessionUser(null);
    setDashboard(null);
    setMyComplaints([]);
    setTrackingId('');
    setAdminInspectId(null);
  };

  const handleClearData = async () => {
    setResetting(true);
    try {
      const res = await resetDemoData();
      setDashboard(res.dashboard);
    } finally {
      setResetting(false);
    }
  };

  const openCitizenTrackerFor = (id) => {
    if (id) setTrackingId(id);
    loadMyHistory();
    setActiveTab('track');
  };

  const handleModalAdminLogin = async (e) => {
    e.preventDefault();
    setModalAdminError('');
    setModalAdminLoading(true);
    try {
      const res = await loginPortal({
        email: modalAdminEmail,
        password: modalAdminPassword,
        portalRole: 'admin',
      });
      setShowAdminModal(false);
      setModalAdminEmail('');
      setModalAdminPassword('');
      handleAuthenticated(res.user);
    } catch (err) {
      setModalAdminError(err.message || 'Invalid admin credentials.');
    } finally {
      setModalAdminLoading(false);
    }
  };

  useEffect(() => {
    const onExpired = () => {
      setSessionUser(null);
      setDashboard(null);
      setMyComplaints([]);
    };
    window.addEventListener('civicpulse-auth-expired', onExpired);
    return () => window.removeEventListener('civicpulse-auth-expired', onExpired);
  }, []);

  useEffect(() => {
    if (!sessionUser || sessionUser.role !== 'citizen') return;
    const id = setInterval(() => {
      fetchMyNotifications().then((notifData) => {
        setNotifications(notifData.notifications || []);
        setUnreadCount(notifData.unreadCount || 0);
      });
    }, 15000);
    return () => clearInterval(id);
  }, [sessionUser]);

  // Keep Admin dashboard synced automatically when citizens submit reports
  useEffect(() => {
    if (!sessionUser || sessionUser.role !== 'admin') return;
    const id = setInterval(() => {
      loadAdminDashboard();
    }, 10000);
    return () => clearInterval(id);
  }, [sessionUser, loadAdminDashboard]);

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Loading CivicPulse...
      </div>
    );
  }

  // Unauthenticated: Separate Citizen & Admin Sign-In Dialogs
  if (!sessionUser) {
    return (
      <AuthPortalView
        onAuthenticated={handleAuthenticated}
        defaultFocus={isAdminUrl() ? 'admin' : 'citizen'}
        liveGps={liveGps}
      />
    );
  }

  // --- Admin Phase (Accessible ONLY via Admin Sign-In Dialog) ---
  if (sessionUser.role === 'admin') {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                  CivicPulse · Admin Phase
                </h1>
                <p className="text-xs text-slate-500">
                  Signed in as {sessionUser.email}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={loadAdminDashboard}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={handleClearData}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
                Clear Data
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
          <AdminDashboardView
            dashboard={dashboard}
            liveGps={liveGps}
            onRefresh={loadAdminDashboard}
            onInspectComplaint={(id) => setAdminInspectId(id)}
            onLiveLocationFound={applyLiveLocation}
            onLiveLocationError={handleLiveLocationError}
          />
        </main>

        {/* Ticket Timeline Inspector Modal inside Admin Phase */}
        {adminInspectId && (
          <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 sm:p-6">
            <div className="w-full max-w-5xl rounded-2xl bg-slate-50 p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <h3 className="font-mono text-sm font-bold text-slate-900">
                  Ticket Timeline · {adminInspectId}
                </h3>
                <button
                  type="button"
                  onClick={() => setAdminInspectId(null)}
                  className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <CitizenTrackView
                initialTrackingId={adminInspectId}
                myTickets={[]}
                allowSearch={false}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- Citizen Phase (Accessible ONLY via Citizen Sign-In Dialog) ---
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                CivicPulse
              </h1>
              <p className="text-xs text-slate-500">
                Citizen Portal · {sessionUser.name} ({sessionUser.email})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <nav className="flex rounded-xl border border-slate-200 bg-slate-100 p-1">
              {CITIZEN_TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      if (tab.id === 'track') loadMyHistory();
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                      isActive
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            <NotificationBell
              notifications={notifications}
              unreadCount={unreadCount}
              onMarkAllRead={async () => {
                await markNotificationsRead();
                await loadMyHistory();
              }}
              onSelectNotification={async (n) => {
                if (!n.read) {
                  await markNotificationsRead(n.id);
                }
                openCitizenTrackerFor(n.complaintId);
              }}
            />

            <button
              type="button"
              onClick={() => {
                setModalAdminError('');
                setShowAdminModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" />
              Admin Login
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {activeTab === 'submit' && (
          <CitizenSubmitView
            currentUser={sessionUser}
            liveGps={liveGps}
            gpsStatus={gpsStatus}
            gpsErrorReason={gpsErrorReason}
            gpsRefreshTick={gpsRefreshTick}
            onRequestGps={requestGps}
            onLiveLocationFound={applyLiveLocation}
            onLiveLocationError={handleLiveLocationError}
            onSubmitted={() => loadMyHistory()}
            onTrackId={openCitizenTrackerFor}
          />
        )}

        {activeTab === 'track' && (
          <CitizenTrackView
            initialTrackingId={trackingId}
            myTickets={myComplaints.map((c) => c.id)}
            onReopened={() => loadMyHistory()}
          />
        )}

        {activeTab === 'transparency' && (
          <PublicTransparencyView liveGps={liveGps} />
        )}
      </main>

      {/* Admin Login Modal Dialog (switch from Citizen -> Admin phase) */}
      {showAdminModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
                  <Lock className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Admin Dispatch Sign-In
                  </h3>
                  <p className="text-xs text-slate-500">
                    Enter administrator credentials to open Admin Phase
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAdminModal(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleModalAdminLogin} className="mt-4 space-y-4">
              {modalAdminError && (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{modalAdminError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Admin Email
                </label>
                <input
                  type="email"
                  required
                  autoFocus
                  value={modalAdminEmail}
                  onChange={(e) => setModalAdminEmail(e.target.value)}
                  placeholder="Enter admin email"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Admin Password
                </label>
                <input
                  type="password"
                  required
                  value={modalAdminPassword}
                  onChange={(e) => setModalAdminPassword(e.target.value)}
                  placeholder="Enter admin password"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAdminModal(false)}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={modalAdminLoading}
                  className="flex-1 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  {modalAdminLoading ? 'Signing in...' : 'Open Admin Phase'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
