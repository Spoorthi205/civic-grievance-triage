const AUTH_TOKEN_KEY = 'civicpulse_auth_token';
const MY_TICKETS_KEY = 'civicpulse_my_tickets';
const CONFIRMED_HOTSPOTS_KEY = 'civicpulse_confirmed_hotspots';

export function getAuthToken() {
  if (typeof sessionStorage === 'undefined') return null;
  return sessionStorage.getItem(AUTH_TOKEN_KEY);
}

export function setAuthToken(token) {
  if (typeof sessionStorage === 'undefined') return;
  if (token) sessionStorage.setItem(AUTH_TOKEN_KEY, token);
  else sessionStorage.removeItem(AUTH_TOKEN_KEY);
}

function authHeaders(extra = {}) {
  const token = getAuthToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

export async function registerCitizen({ name, email, password }) {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Registration failed');
  }
  const data = await res.json();
  setAuthToken(data.token);
  return data;
}

export async function loginPortal({ email, password, portalRole }) {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, portalRole }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Invalid credentials');
  }
  const data = await res.json();
  setAuthToken(data.token);
  return data;
}

export async function checkSession() {
  const token = getAuthToken();
  if (!token) return { authenticated: false };
  const res = await fetch('/api/auth/session', {
    headers: authHeaders(),
  });
  if (!res.ok) {
    setAuthToken(null);
    return { authenticated: false };
  }
  return res.json();
}

export async function logoutPortal() {
  await fetch('/api/auth/logout', {
    method: 'POST',
    headers: authHeaders(),
  }).catch(() => {});
  setAuthToken(null);
}

export function getMyTickets() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(MY_TICKETS_KEY);
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveMyTicket(id) {
  if (typeof localStorage === 'undefined' || !id) return;
  const current = getMyTickets().filter((x) => x !== id);
  current.unshift(id);
  localStorage.setItem(MY_TICKETS_KEY, JSON.stringify(current.slice(0, 15)));
}

export function getConfirmedHotspots() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const arr = JSON.parse(localStorage.getItem(CONFIRMED_HOTSPOTS_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function markHotspotConfirmed(hotspotId) {
  if (typeof localStorage === 'undefined' || !hotspotId) return;
  const current = new Set(getConfirmedHotspots());
  current.add(hotspotId);
  localStorage.setItem(CONFIRMED_HOTSPOTS_KEY, JSON.stringify([...current]));
}

export async function fetchDashboard() {
  const res = await fetch('/api/dashboard', {
    headers: authHeaders(),
  });
  if (res.status === 401 || res.status === 403) {
    if (res.status === 401) setAuthToken(null);
    throw new Error('UNAUTHORIZED');
  }
  if (!res.ok) throw new Error('Failed to load dashboard');
  return res.json();
}

export async function fetchMyComplaints() {
  const res = await fetch('/api/my/complaints', {
    headers: authHeaders(),
  });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.complaints) ? data.complaints : [];
}

export async function fetchPublicTransparency() {
  const res = await fetch('/api/public/transparency');
  if (!res.ok) throw new Error('Failed to load public transparency data');
  return res.json();
}

export async function fetchMyNotifications() {
  const res = await fetch('/api/my/notifications', {
    headers: authHeaders(),
  });
  if (!res.ok) return { notifications: [], unreadCount: 0 };
  return res.json();
}

export async function markNotificationsRead(id = null) {
  const res = await fetch('/api/my/notifications/read', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(id ? { id } : {}),
  });
  return res.ok;
}

export async function fetchNearbyPublicHotspots(lat, lng, radiusMeters = 1500) {
  const params = new URLSearchParams({ radiusMeters: String(radiusMeters) });
  if (typeof lat === 'number' && typeof lng === 'number') {
    params.set('lat', String(lat));
    params.set('lng', String(lng));
  }
  const res = await fetch(`/api/public/hotspots?${params.toString()}`, {
    headers: authHeaders(),
  });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.hotspots) ? data.hotspots : [];
}

function handleAuthResponseError(res) {
  if (res.status === 401) {
    setAuthToken(null);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('civicpulse-auth-expired'));
    }
  }
}

export async function confirmHotspot(hotspotId, { citizenName = '', note = '' } = {}) {
  const res = await fetch(`/api/hotspots/${encodeURIComponent(hotspotId)}/confirm`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ citizenName, note }),
  });
  if (!res.ok) {
    handleAuthResponseError(res);
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to confirm hotspot');
  }
  return res.json();
}

export async function reopenComplaint(complaintId, { reason, citizenName = '' }) {
  const res = await fetch(`/api/complaints/${encodeURIComponent(complaintId)}/reopen`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ reason, citizenName }),
  });
  if (!res.ok) {
    handleAuthResponseError(res);
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to reopen complaint');
  }
  return res.json();
}

export async function fetchComplaintById(id) {
  const res = await fetch(`/api/complaints/${encodeURIComponent(id)}`, {
    headers: authHeaders(),
  });
  if (!res.ok) {
    handleAuthResponseError(res);
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Complaint not found');
  }
  return res.json();
}

export async function submitComplaint(formData) {
  const res = await fetch('/api/complaints', {
    method: 'POST',
    headers: authHeaders(),
    body: formData,
  });
  if (!res.ok) {
    handleAuthResponseError(res);
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to submit complaint');
  }
  return res.json();
}

export async function checkPhotoMatch(formData) {
  const res = await fetch('/api/photo-check', {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) throw new Error('Photo check failed');
  return res.json();
}

export async function previewTranslation({ title, description, language }) {
  const res = await fetch('/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, description, language }),
  });
  if (!res.ok) throw new Error('Translation failed');
  return res.json();
}

export async function blobToWav(blob, targetRate = 16000) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    const arrayBuf = await blob.arrayBuffer();
    const ctx = new AudioCtx();
    const audioBuf = await ctx.decodeAudioData(arrayBuf);
    await ctx.close();

    const duration = audioBuf.duration;
    const length = Math.max(1, Math.round(duration * targetRate));
    const offline = new OfflineAudioContext(1, length, targetRate);
    const src = offline.createBufferSource();
    src.buffer = audioBuf;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    const samples = rendered.getChannelData(0);

    const wavBuf = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(wavBuf);
    const writeStr = (offset, s) => {
      for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, samples.length * 2, true);

    let offset = 44;
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }

    return new Blob([wavBuf], { type: 'audio/wav' });
  } catch {
    return null;
  }
}

export async function transcribeVoiceRecording(audioBlob, language = 'en') {
  const wavBlob = await blobToWav(audioBlob);
  const uploadBlob = wavBlob || audioBlob;
  const filename = wavBlob ? 'voice.wav' : 'voice.webm';
  const fd = new FormData();
  fd.append('audio', uploadBlob, filename);
  fd.append('language', language);
  const res = await fetch('/api/transcribe', {
    method: 'POST',
    body: fd,
  });
  if (!res.ok) return { transcribed: false, text: null };
  return res.json();
}

export function analyzeImageMetrics(file) {
  return new Promise((resolve) => {
    if (!file || typeof document === 'undefined') {
      resolve(null);
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const width = img.naturalWidth || img.width;
        const height = img.naturalHeight || img.height;
        const maxDim = 160;
        const scale = Math.min(1, maxDim / Math.max(width, height));
        const w = Math.max(1, Math.round(width * scale));
        const h = Math.max(1, Math.round(height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const { data } = ctx.getImageData(0, 0, w, h);

        const total = w * h;
        const lumas = new Float32Array(total);
        let lumaSum = 0;
        let satSum = 0;
        let greenCount = 0;
        let blueCount = 0;
        let grayAsphaltCount = 0;
        let warmHazardCount = 0;
        let whiteCount = 0;
        let darkShadowCount = 0;
        let brightGlowCount = 0;

        for (let i = 0; i < total; i++) {
          const r = data[i * 4];
          const g = data[i * 4 + 1];
          const b = data[i * 4 + 2];
          const y = 0.299 * r + 0.587 * g + 0.114 * b;
          lumas[i] = y;
          lumaSum += y;

          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const chroma = maxC - minC;
          satSum += maxC > 0 ? chroma / maxC : 0;

          if (g > r + 12 && g > b + 8) greenCount++;
          if (b > r + 10 && b >= g - 4) blueCount++;
          if (chroma < 26 && y >= 32 && y <= 170) grayAsphaltCount++;
          if (r > b + 16 && g >= b + 4 && r >= g - 10) warmHazardCount++;
          if (r > 234 && g > 234 && b > 234) whiteCount++;
          if (y < 52) darkShadowCount++;
          if (y > 215) brightGlowCount++;
        }

        const avgLuma = lumaSum / total;
        let varSum = 0;
        let edges = 0;
        let centerEdges = 0;
        let centerCount = 0;
        const x0 = Math.floor(w * 0.25);
        const x1 = Math.ceil(w * 0.75);
        const y0 = Math.floor(h * 0.25);
        const y1 = Math.ceil(h * 0.75);

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = y * w + x;
            const diff = lumas[idx] - avgLuma;
            varSum += diff * diff;
            const inCenter = x >= x0 && x < x1 && y >= y0 && y < y1;
            if (inCenter) centerCount++;
            if (x + 1 < w && Math.abs(lumas[idx] - lumas[idx + 1]) > 18) {
              edges++;
              if (inCenter) centerEdges++;
            }
            if (y + 1 < h && Math.abs(lumas[idx] - lumas[idx + w]) > 18) {
              edges++;
              if (inCenter) centerEdges++;
            }
          }
        }

        const lumaStdDev = Math.sqrt(varSum / total);
        const edgeDensity = edges / (total * 2);
        const centerEdgeDensity = centerCount > 0 ? centerEdges / (centerCount * 2) : edgeDensity;

        URL.revokeObjectURL(url);
        resolve({
          width,
          height,
          avgLuma: Number(avgLuma.toFixed(1)),
          lumaStdDev: Number(lumaStdDev.toFixed(1)),
          edgeDensity: Number(edgeDensity.toFixed(4)),
          centerEdgeDensity: Number(centerEdgeDensity.toFixed(4)),
          saturationAvg: Number((satSum / total).toFixed(3)),
          greenRatio: Number((greenCount / total).toFixed(3)),
          blueRatio: Number((blueCount / total).toFixed(3)),
          grayAsphaltRatio: Number((grayAsphaltCount / total).toFixed(3)),
          warmHazardRatio: Number((warmHazardCount / total).toFixed(3)),
          whiteRatio: Number((whiteCount / total).toFixed(3)),
          darkShadowRatio: Number((darkShadowCount / total).toFixed(3)),
          brightGlowRatio: Number((brightGlowCount / total).toFixed(3)),
        });
      } catch {
        URL.revokeObjectURL(url);
        resolve(null);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

export async function updateHotspotStatus(hotspotId, status, note) {
  const res = await fetch(`/api/hotspots/${encodeURIComponent(hotspotId)}/status`, {
    method: 'PATCH',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ status, note }),
  });
  if (res.status === 401 || res.status === 403) {
    if (res.status === 401) setAuthToken(null);
    throw new Error('UNAUTHORIZED');
  }
  if (!res.ok) throw new Error('Failed to update status');
  return res.json();
}

export async function runEscalation(advanceHours = 0) {
  const res = await fetch('/api/escalation/run', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ advanceHours }),
  });
  if (res.status === 401 || res.status === 403) {
    if (res.status === 401) setAuthToken(null);
    throw new Error('UNAUTHORIZED');
  }
  if (!res.ok) throw new Error('Failed to run auto-escalation');
  return res.json();
}

export async function resetDemoData() {
  const res = await fetch('/api/store/reset', {
    method: 'POST',
    headers: authHeaders(),
  });
  if (res.status === 401 || res.status === 403) {
    if (res.status === 401) setAuthToken(null);
    throw new Error('UNAUTHORIZED');
  }
  if (!res.ok) throw new Error('Failed to reset data');
  return res.json();
}

export async function fetchIpLocation() {
  try {
    const res = await fetch('/api/geocode/ip-locate');
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export async function fetchAreaDepartments({ address = '', locationMeta = null } = {}) {
  try {
    const params = new URLSearchParams();
    if (address) params.set('address', address);
    if (locationMeta?.city) params.set('city', locationMeta.city);
    if (locationMeta?.district) params.set('district', locationMeta.district);
    if (locationMeta?.state) params.set('state', locationMeta.state);
    if (locationMeta?.locality) params.set('locality', locationMeta.locality);
    const res = await fetch(`/api/departments?${params.toString()}`);
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export async function reverseGeocode(lat, lng) {
  try {
    const res = await fetch(
      `/api/geocode/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
    );
    if (!res.ok) return null;
    const data = await res.json();
    return {
      address: data.address || null,
      street: data.street || null,
      nearbyStreets: Array.isArray(data.nearbyStreets) ? data.nearbyStreets : [],
      locationMeta: data.locationMeta || null,
    };
  } catch {
    return null;
  }
}

export async function searchLocation(query, nearLat = null, nearLng = null, nearCity = '') {
  const q = String(query || '').trim();
  if (!q) return [];
  try {
    const params = new URLSearchParams({ q });
    if (typeof nearLat === 'number' && typeof nearLng === 'number') {
      params.set('lat', String(nearLat));
      params.set('lng', String(nearLng));
    }
    if (nearCity) {
      params.set('city', String(nearCity));
    }
    const res = await fetch(`/api/geocode/search?${params.toString()}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.results) ? data.results : [];
  } catch {
    return [];
  }
}

export const URGENCY_STYLES = {
  Urgent: {
    badge: 'bg-red-100 text-red-800 border-red-300',
    dot: 'bg-red-600',
    hex: '#dc2626',
    ring: 'ring-red-500/30',
  },
  High: {
    badge: 'bg-orange-100 text-orange-800 border-orange-300',
    dot: 'bg-orange-500',
    hex: '#ea580c',
    ring: 'ring-orange-500/30',
  },
  Medium: {
    badge: 'bg-amber-100 text-amber-800 border-amber-300',
    dot: 'bg-amber-500',
    hex: '#d97706',
    ring: 'ring-amber-500/30',
  },
  Low: {
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    dot: 'bg-emerald-600',
    hex: '#059669',
    ring: 'ring-emerald-500/30',
  },
};

export const STATUS_STYLES = {
  Submitted: 'bg-slate-100 text-slate-700 border-slate-300',
  Triaged: 'bg-indigo-100 text-indigo-800 border-indigo-300',
  'In Progress': 'bg-sky-100 text-sky-800 border-sky-300',
  Resolved: 'bg-emerald-100 text-emerald-800 border-emerald-300',
};

export function formatTimeAgo(isoString, virtualOffsetHours = 0) {
  if (!isoString) return '';
  const now = Date.now() + virtualOffsetHours * 3600000;
  const diffMs = now - new Date(isoString).getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  return `${days}d ago`;
}

export function formatSlaStatus(slaDeadline, status, virtualOffsetHours = 0) {
  if (status === 'Resolved') {
    return { label: 'Resolved within workflow', overdue: false };
  }
  const now = Date.now() + virtualOffsetHours * 3600000;
  const diffMs = new Date(slaDeadline).getTime() - now;
  const hours = Math.round(Math.abs(diffMs) / 3600000);
  if (diffMs < 0) {
    return { label: `Overdue by ${hours}h`, overdue: true };
  }
  return { label: `${hours}h left in SLA`, overdue: false };
}
