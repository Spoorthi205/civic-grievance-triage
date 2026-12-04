import { useState } from 'react';
import {
  AlertTriangle,
  Globe,
  Lock,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { loginPortal, registerCitizen } from '../lib/api';
import PublicTransparencyView from './PublicTransparencyView';

export default function AuthPortalView({
  onAuthenticated,
  defaultFocus = 'citizen',
  liveGps = null,
}) {
  const [pageView, setPageView] = useState('auth'); // 'auth' | 'transparency'
  // Citizen dialog state
  const [citizenMode, setCitizenMode] = useState('login'); // 'login' | 'register'
  const [citizenName, setCitizenName] = useState('');
  const [citizenEmail, setCitizenEmail] = useState('');
  const [citizenPassword, setCitizenPassword] = useState('');
  const [citizenError, setCitizenError] = useState('');
  const [citizenLoading, setCitizenLoading] = useState(false);

  // Separate Admin dialog state
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminError, setAdminError] = useState('');
  const [adminLoading, setAdminLoading] = useState(false);

  const handleCitizenSubmit = async (e) => {
    e.preventDefault();
    setCitizenError('');
    setCitizenLoading(true);
    try {
      const res =
        citizenMode === 'register'
          ? await registerCitizen({
              name: citizenName,
              email: citizenEmail,
              password: citizenPassword,
            })
          : await loginPortal({
              email: citizenEmail,
              password: citizenPassword,
              portalRole: 'citizen',
            });
      onAuthenticated?.(res.user);
    } catch (err) {
      setCitizenError(err.message || 'Authentication failed.');
    } finally {
      setCitizenLoading(false);
    }
  };

  const handleAdminSubmit = async (e) => {
    e.preventDefault();
    setAdminError('');
    setAdminLoading(true);
    try {
      const res = await loginPortal({
        email: adminEmail,
        password: adminPassword,
        portalRole: 'admin',
      });
      onAuthenticated?.(res.user);
    } catch (err) {
      setAdminError(err.message || 'Invalid admin credentials.');
    } finally {
      setAdminLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                CivicPulse
              </h1>
              <p className="text-xs text-slate-500">
                Municipal Grievance &amp; Dispatch Portal
              </p>
            </div>
          </div>

          <nav className="flex rounded-xl border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setPageView('auth')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                pageView === 'auth'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Portal Sign In
            </button>
            <button
              type="button"
              onClick={() => setPageView('transparency')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                pageView === 'transparency'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              Public Transparency
            </button>
          </nav>
        </div>
      </header>

      {pageView === 'transparency' ? (
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
          <PublicTransparencyView liveGps={liveGps} />
        </main>
      ) : (
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <div className="mb-8 text-center">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Sign in to continue
          </h2>
          <p className="mt-1.5 text-sm text-slate-500">
            Select your portal below. Citizens and municipal administrators access separate workspaces.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 items-start">
          {/* Citizen Portal Dialog Box */}
          <section
            className={`rounded-xl border bg-white p-6 shadow-xs ${
              defaultFocus === 'citizen' ? 'border-slate-300' : 'border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200">
                  <UserCheck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Citizen Portal
                  </h3>
                  <p className="text-xs text-slate-500">
                    Report issues, track status, and confirm nearby reports
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-4 flex rounded-lg border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setCitizenMode('login');
                  setCitizenError('');
                }}
                className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition cursor-pointer ${
                  citizenMode === 'login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setCitizenMode('register');
                  setCitizenError('');
                }}
                className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition cursor-pointer ${
                  citizenMode === 'register'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleCitizenSubmit} className="mt-4 space-y-4">
              {citizenError && (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{citizenError}</span>
                </div>
              )}

              {citizenMode === 'register' && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={citizenName}
                    onChange={(e) => setCitizenName(e.target.value)}
                    placeholder="Enter your name"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-600 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={citizenEmail}
                  onChange={(e) => setCitizenEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete={citizenMode === 'register' ? 'new-password' : 'current-password'}
                  value={citizenPassword}
                  onChange={(e) => setCitizenPassword(e.target.value)}
                  placeholder={citizenMode === 'register' ? 'Minimum 6 characters' : 'Enter password'}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={citizenLoading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
              >
                {citizenMode === 'register' ? (
                  <>
                    <UserPlus className="h-4 w-4" />
                    {citizenLoading ? 'Creating Account...' : 'Create Citizen Account'}
                  </>
                ) : (
                  <>
                    <UserCheck className="h-4 w-4" />
                    {citizenLoading ? 'Signing In...' : 'Sign In to Citizen Portal'}
                  </>
                )}
              </button>
            </form>
          </section>

          {/* Separate Admin Dispatch Dialog Box */}
          <section
            className={`rounded-xl border bg-white p-6 shadow-xs ${
              defaultFocus === 'admin'
                ? 'border-slate-900 ring-2 ring-slate-900/10'
                : 'border-slate-200'
            }`}
          >
            <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Admin &amp; Dispatch Console
                </h3>
                <p className="text-xs text-slate-500">
                  Separate sign-in for municipal administrators &amp; officers
                </p>
              </div>
            </div>

            <form onSubmit={handleAdminSubmit} className="mt-5 space-y-4">
              {adminError && (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{adminError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Admin Email
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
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
                  autoComplete="current-password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Enter admin password"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={adminLoading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4" />
                {adminLoading ? 'Verifying...' : 'Sign In to Admin Phase'}
              </button>
            </form>
          </section>
        </div>
      </main>
      )}
    </div>
  );
}
