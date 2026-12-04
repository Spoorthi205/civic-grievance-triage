import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  DEPARTMENTS,
  analyzeGrievance,
  findMatchingHotspot,
  haversineMeters,
  recomputeHotspotPriority,
  resolveAreaDepartments,
  runAutoEscalation,
} from './triage.js';
import { createEmptyStore, loadDb, saveDb } from './store.js';
import { ipLocate, reverseGeocodeCoords, searchStreetLocations } from './geocode.js';
import { normalizeComplaintLanguage } from './translate.js';
import { verifyComplaintPhoto } from './photoCheck.js';
import { transcribeAudio } from './transcribe.js';
import {
  ensureNotificationsArray,
  notifyComplaintRecipients,
} from './notifications.js';
import {
  authenticatePortalUser,
  createSession,
  extractBearerToken,
  getSession,
  registerCitizenUser,
  requireAdminAuth,
  requireAuth,
  revokeSession,
} from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || (file.fieldname === 'voice' ? '.webm' : '.jpg');
    const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.jfif', '.webm', '.ogg', '.wav', '.mp3', '.m4a', '.mp4'];
    const safeExt = allowed.includes(ext) ? ext : (file.fieldname === 'voice' ? '.webm' : '.jpg');
    const prefix = file.fieldname === 'voice' ? 'voice' : 'grievance';
    cb(null, `${prefix}-${Date.now()}-${Math.round(Math.random() * 1e6)}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
});

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use('/uploads', express.static(UPLOADS_DIR));

function buildDashboardPayload(db, newlyEscalated = []) {
  const sortedHotspots = [...db.hotspots].sort((a, b) => {
    if ((a.status === 'Resolved') !== (b.status === 'Resolved')) {
      return a.status === 'Resolved' ? 1 : -1;
    }
    if (a.escalated !== b.escalated) {
      return a.escalated ? -1 : 1;
    }
    if (b.urgencyScore !== a.urgencyScore) {
      return b.urgencyScore - a.urgencyScore;
    }
    return b.reportCount - a.reportCount;
  });

  const departmentStats = Object.entries(DEPARTMENTS).map(([category, info]) => {
    const deptHotspots = db.hotspots.filter((h) => h.category === category);
    const pending = deptHotspots.filter((h) => h.status !== 'Resolved').length;
    const urgent = deptHotspots.filter((h) => h.status !== 'Resolved' && h.urgency === 'Urgent').length;
    const escalated = deptHotspots.filter((h) => h.status !== 'Resolved' && h.escalated).length;
    const resolved = deptHotspots.filter((h) => h.status === 'Resolved').length;
    const totalReports = deptHotspots.reduce((sum, h) => sum + h.reportCount, 0);
    const regionalDepts = [...new Set(deptHotspots.map((h) => h.department).filter(Boolean))];
    const departmentLabel =
      regionalDepts.length === 1
        ? regionalDepts[0]
        : regionalDepts.length > 1
        ? `${regionalDepts[0]} (+${regionalDepts.length - 1} area${regionalDepts.length > 2 ? 's' : ''})`
        : info.department;

    return {
      category,
      department: departmentLabel,
      officer: deptHotspots[0]?.assignedOfficer || info.officer,
      color: info.color,
      pending,
      urgent,
      escalated,
      resolved,
      totalReports,
    };
  });

  const activeHotspots = db.hotspots.filter((h) => h.status !== 'Resolved');
  const summary = {
    totalComplaints: db.complaints.length,
    activeHotspots: activeHotspots.length,
    urgentCount: activeHotspots.filter((h) => h.urgency === 'Urgent').length,
    escalatedCount: activeHotspots.filter((h) => h.escalated).length,
    mergedDuplicates: db.complaints.filter((c) => c.isDuplicate).length,
    resolvedHotspots: db.hotspots.filter((h) => h.status === 'Resolved').length,
  };

  return {
    summary,
    departmentStats,
    hotspots: sortedHotspots,
    complaints: [...db.complaints].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    ),
    virtualClockOffsetHours: db.virtualClockOffsetHours || 0,
    newlyEscalated,
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'CivicPulse Server' });
});

app.post('/api/translate', async (req, res) => {
  const { title = '', description = '', language = 'en' } = req.body || {};
  const result = await normalizeComplaintLanguage({ title, description, language });
  res.json(result);
});

app.post('/api/transcribe', memoryUpload.single('audio'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Audio recording is required.' });
    }
    const language = req.body?.language || 'en';
    const result = await transcribeAudio({
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      language,
    });
    res.json(result);
  } catch (err) {
    console.error('Transcription error:', err);
    res.status(500).json({ transcribed: false, text: null });
  }
});

app.post('/api/photo-check', memoryUpload.single('photo'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Photo file is required.' });
    }
    const { title = '', description = '', language = 'en', photoMetrics = null } = req.body || {};
    let parsedMetrics = null;
    if (photoMetrics) {
      try {
        parsedMetrics = typeof photoMetrics === 'string' ? JSON.parse(photoMetrics) : photoMetrics;
      } catch {
        parsedMetrics = null;
      }
    }
    const langNorm = await normalizeComplaintLanguage({ title, description, language });
    const preliminary = await analyzeGrievance({
      title: langNorm.englishTitle || 'Civic issue',
      description: langNorm.englishDescription || 'General civic grievance',
      address: '',
      lat: null,
      lng: null,
      hasPhoto: false,
    });
    const check = await verifyComplaintPhoto({
      buffer: req.file.buffer,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      fileSize: req.file.size,
      metrics: parsedMetrics,
      category: preliminary.category,
      title: langNorm.englishTitle,
      description: langNorm.englishDescription,
    });
    res.json({ photoCheck: check, predictedCategory: preliminary.category });
  } catch (err) {
    console.error('Photo check failed:', err);
    res.status(500).json({ error: 'Photo check failed.' });
  }
});

app.get('/api/departments', (req, res) => {
  const { address = '', city = '', district = '', state = '', locality = '' } = req.query || {};
  const locationMeta =
    city || district || state || locality
      ? { city, district, state, locality }
      : null;
  const resolved = resolveAreaDepartments({ address: String(address), locationMeta });
  res.json(resolved);
});

app.get('/api/geocode/ip-locate', async (_req, res) => {
  const result = await ipLocate();
  if (!result) {
    return res.status(404).json({ error: 'Network location lookup unavailable.' });
  }
  res.json(result);
});

app.get('/api/geocode/reverse', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Valid lat and lng are required.' });
  }
  const result = await reverseGeocodeCoords(lat, lng);
  res.json(result);
});

app.get('/api/geocode/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const nearLat = req.query.lat !== undefined ? Number(req.query.lat) : null;
  const nearLng = req.query.lng !== undefined ? Number(req.query.lng) : null;
  const nearCity = String(req.query.city || '').trim();
  if (!q) {
    return res.json({ results: [] });
  }
  const results = await searchStreetLocations(
    q,
    Number.isFinite(nearLat) ? nearLat : null,
    Number.isFinite(nearLng) ? nearLng : null,
    nearCity
  );
  res.json({ results });
});

// --- Citizen & Admin Authentication Endpoints ---
app.post('/api/auth/register', (req, res) => {
  try {
    const user = registerCitizenUser(req.body || {});
    const session = createSession(user);
    res.status(201).json(session);
  } catch (err) {
    res.status(400).json({ error: err.message || 'Registration failed.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { email = '', password = '', portalRole = 'citizen' } = req.body || {};
    const user = authenticatePortalUser({ email, password, portalRole });
    const session = createSession(user);
    res.json(session);
  } catch (err) {
    res.status(401).json({ error: err.message || 'Invalid credentials.' });
  }
});

app.get('/api/auth/session', (req, res) => {
  const token = extractBearerToken(req);
  const session = getSession(token);
  if (!session) {
    return res.status(401).json({ authenticated: false });
  }
  res.json({ authenticated: true, user: session.user, expiresAt: session.expiresAt });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearerToken(req);
  revokeSession(token);
  res.json({ ok: true });
});

// --- Public Transparency Scorecard (No PII, open to citizens & judges) ---
app.get('/api/public/transparency', (_req, res) => {
  const db = loadDb();
  const newlyEscalated = runAutoEscalation(db, db.virtualClockOffsetHours || 0);
  if (newlyEscalated.length > 0) saveDb(db);

  const totalHotspots = db.hotspots.length;
  const resolvedHotspots = db.hotspots.filter((h) => h.status === 'Resolved');
  const activeHotspots = db.hotspots.filter((h) => h.status !== 'Resolved');
  const totalReports = db.hotspots.reduce((sum, h) => sum + (h.reportCount || 1), 0);

  const resolutionDurations = resolvedHotspots
    .map((h) => {
      const endIso = h.resolvedAt || h.updatedAt;
      if (!endIso || !h.createdAt) return null;
      const hrs = (new Date(endIso).getTime() - new Date(h.createdAt).getTime()) / 3600000;
      return Number.isFinite(hrs) && hrs >= 0 ? hrs : null;
    })
    .filter((v) => v !== null);

  const avgResolutionHours =
    resolutionDurations.length > 0
      ? Number((resolutionDurations.reduce((a, b) => a + b, 0) / resolutionDurations.length).toFixed(1))
      : null;

  const withinSla = db.hotspots.filter((h) => !h.escalated).length;
  const slaCompliancePct =
    totalHotspots > 0 ? Math.round((withinSla / totalHotspots) * 100) : 100;
  const resolutionRatePct =
    totalHotspots > 0 ? Math.round((resolvedHotspots.length / totalHotspots) * 100) : 0;

  const departments = Object.entries(DEPARTMENTS).map(([category, info]) => {
    const deptSpots = db.hotspots.filter((h) => h.category === category);
    const deptResolved = deptSpots.filter((h) => h.status === 'Resolved');
    const deptPending = deptSpots.filter((h) => h.status !== 'Resolved');
    const deptDurations = deptResolved
      .map((h) => {
        const endIso = h.resolvedAt || h.updatedAt;
        if (!endIso || !h.createdAt) return null;
        const hrs = (new Date(endIso).getTime() - new Date(h.createdAt).getTime()) / 3600000;
        return Number.isFinite(hrs) && hrs >= 0 ? hrs : null;
      })
      .filter((v) => v !== null);

    const regionalDepts = [...new Set(deptSpots.map((h) => h.department).filter(Boolean))];
    const departmentLabel =
      regionalDepts.length === 1
        ? regionalDepts[0]
        : regionalDepts.length > 1
        ? `${regionalDepts[0]} (+${regionalDepts.length - 1} area${regionalDepts.length > 2 ? 's' : ''})`
        : info.department;

    return {
      category,
      department: departmentLabel,
      color: info.color,
      totalHotspots: deptSpots.length,
      pending: deptPending.length,
      resolved: deptResolved.length,
      escalated: deptPending.filter((h) => h.escalated).length,
      totalReports: deptSpots.reduce((sum, h) => sum + (h.reportCount || 1), 0),
      resolutionRatePct:
        deptSpots.length > 0 ? Math.round((deptResolved.length / deptSpots.length) * 100) : 100,
      avgResolutionHours:
        deptDurations.length > 0
          ? Number((deptDurations.reduce((a, b) => a + b, 0) / deptDurations.length).toFixed(1))
          : null,
    };
  });

  const publicHotspots = db.hotspots.map((h) => ({
    id: h.id,
    title: h.title,
    category: h.category,
    department: h.department,
    urgency: h.urgency,
    urgencyScore: h.urgencyScore,
    status: h.status,
    address: h.address,
    lat: h.lat,
    lng: h.lng,
    reportCount: h.reportCount,
    escalated: Boolean(h.escalated),
    createdAt: h.createdAt,
  }));

  res.json({
    summary: {
      totalReports,
      totalHotspots,
      activeHotspots: activeHotspots.length,
      resolvedHotspots: resolvedHotspots.length,
      resolutionRatePct,
      slaCompliancePct,
      avgResolutionHours,
    },
    departments,
    hotspots: publicHotspots,
  });
});

// --- Citizen Notifications Endpoints ---
app.get('/api/my/notifications', requireAuth, (req, res) => {
  const db = loadDb();
  ensureNotificationsArray(db);
  const user = req.authSession.user;

  const list = db.notifications
    .filter((n) => n.userId === user.id || (user.email && n.email === user.email))
    .slice(0, 40);

  const unreadCount = list.filter((n) => !n.read).length;
  res.json({ notifications: list, unreadCount });
});

app.post('/api/my/notifications/read', requireAuth, (req, res) => {
  const db = loadDb();
  ensureNotificationsArray(db);
  const user = req.authSession.user;
  const targetId = req.body?.id || null;

  let changed = false;
  for (const n of db.notifications) {
    if (n.userId === user.id || (user.email && n.email === user.email)) {
      if (!targetId || n.id === targetId) {
        if (!n.read) {
          n.read = true;
          changed = true;
        }
      }
    }
  }
  if (changed) saveDb(db);
  res.json({ ok: true });
});

// --- Citizen Endpoints (Authenticated) ---
app.get('/api/my/complaints', requireAuth, (req, res) => {
  const db = loadDb();
  const newlyEscalated = runAutoEscalation(db, db.virtualClockOffsetHours || 0);
  if (newlyEscalated.length > 0) saveDb(db);

  const user = req.authSession.user;
  const confirmedHotspotIds = new Set(
    db.hotspots
      .filter((h) => (h.confirmedByUserIds || []).includes(user.id))
      .map((h) => h.id)
  );

  const list = db.complaints
    .filter(
      (c) =>
        c.submittedByUserId === user.id ||
        c.submittedByEmail === user.email ||
        (confirmedHotspotIds.has(c.hotspotId) && !c.isDuplicate)
    )
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map((c) => ({
      id: c.id,
      title: c.title,
      status: c.status,
      urgency: c.urgency,
      escalated: c.escalated,
      isDuplicate: c.isDuplicate,
      createdAt: c.createdAt,
    }));

  res.json({ complaints: list });
});

app.get('/api/public/hotspots', requireAuth, (req, res) => {
  const db = loadDb();
  const userId = req.authSession.user.id;
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const radiusMeters = Number(req.query.radiusMeters || 1500);
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);

  let items = db.hotspots
    .filter((h) => h.status !== 'Resolved')
    .map((h) => {
      const distanceMeters = hasCoords
        ? Math.round(haversineMeters(lat, lng, h.lat, h.lng))
        : null;
      return {
        id: h.id,
        title: h.title,
        category: h.category,
        department: h.department,
        urgency: h.urgency,
        urgencyScore: h.urgencyScore,
        status: h.status,
        address: h.address,
        lat: h.lat,
        lng: h.lng,
        reportCount: h.reportCount,
        confirmedByMe: (h.confirmedByUserIds || []).includes(userId),
        primaryComplaintId: h.complaintIds?.[0] || null,
        distanceMeters,
        createdAt: h.createdAt,
      };
    });

  if (hasCoords) {
    items = items
      .filter((h) => h.distanceMeters <= radiusMeters)
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
  } else {
    items.sort((a, b) => b.urgencyScore - a.urgencyScore);
  }

  res.json({ hotspots: items.slice(0, 12) });
});

app.post('/api/hotspots/:id/confirm', requireAuth, (req, res) => {
  const db = loadDb();
  const hotspot = db.hotspots.find((h) => h.id === req.params.id);
  if (!hotspot) {
    return res.status(404).json({ error: 'Hotspot not found.' });
  }
  if (hotspot.status === 'Resolved') {
    return res.status(400).json({ error: 'Resolved issues cannot be confirmed; reopen the ticket instead.' });
  }

  const user = req.authSession.user;
  hotspot.confirmedByUserIds = hotspot.confirmedByUserIds || [];
  if (hotspot.confirmedByUserIds.includes(user.id)) {
    return res.status(400).json({ error: 'You have already confirmed this issue.' });
  }

  const citizenName = String(req.body?.citizenName || user.name || 'Citizen').trim();
  const note = String(req.body?.note || '').trim();
  const nowMs = Date.now() + (db.virtualClockOffsetHours || 0) * 3600000;
  const nowIso = new Date(nowMs).toISOString();

  const previousScore = hotspot.urgencyScore;
  const previousUrgency = hotspot.urgency;
  hotspot.confirmedByUserIds.push(user.id);
  hotspot.reportCount += 1;
  hotspot.updatedAt = nowIso;

  const upgrade = recomputeHotspotPriority(hotspot);

  // Record the citizen confirmation as a linked report in complaints so Admin & Citizen logs match 100%
  const confirmComplaintId = `GRV-2026-${db.nextComplaintSeq++}`;
  const confirmComplaint = {
    id: confirmComplaintId,
    submittedByUserId: user.id,
    submittedByEmail: user.email,
    citizenName,
    citizenPhone: '',
    title: `Confirmed: ${hotspot.title}`,
    description: note || `Citizen confirmed nearby active issue (${hotspot.id}).`,
    originalLanguage: 'en',
    wasTranslated: false,
    originalTitle: null,
    originalDescription: null,
    address: hotspot.address,
    lat: hotspot.lat,
    lng: hotspot.lng,
    photoUrl: null,
    voiceUrl: null,
    photoCheck: null,
    category: hotspot.category,
    department: hotspot.department,
    areaJurisdiction: hotspot.areaJurisdiction || null,
    assignedUnit: hotspot.assignedUnit,
    assignedOfficer: hotspot.assignedOfficer,
    seniorOfficer: hotspot.seniorOfficer || null,
    urgency: hotspot.urgency,
    urgencyScore: hotspot.urgencyScore,
    baseScore: hotspot.baseScore,
    slaHours: hotspot.slaHours,
    status: hotspot.status,
    hotspotId: hotspot.id,
    isDuplicate: true,
    isConfirmation: true,
    duplicateOfId: hotspot.complaintIds[0] || null,
    escalated: Boolean(hotspot.escalated),
    triageReasons: [...hotspot.triageReasons],
    scoreBreakdown: [...hotspot.scoreBreakdown],
    aiSource: 'Citizen Confirmation',
    createdAt: nowIso,
    slaDeadline: hotspot.slaDeadline,
    timeline: [
      {
        step: `Confirmed Existing Hotspot (${hotspot.id})`,
        at: nowIso,
        actor: citizenName,
        note: note
          ? `Confirmed active issue: "${note}". Cluster reports: ${hotspot.reportCount}, priority ${previousScore} → ${hotspot.urgencyScore}/100.`
          : `Confirmed issue is still active. Cluster reports: ${hotspot.reportCount}, priority updated ${previousScore} → ${hotspot.urgencyScore}/100.`,
      },
    ],
  };

  const linkedComplaints = [];
  for (const cid of hotspot.complaintIds) {
    const c = db.complaints.find((item) => item.id === cid);
    if (c) {
      c.urgency = hotspot.urgency;
      c.urgencyScore = hotspot.urgencyScore;
      c.triageReasons = [...hotspot.triageReasons];
      c.timeline.push({
        step: `Confirmed by Citizen (+1 · ${hotspot.reportCount} Total)`,
        at: nowIso,
        actor: citizenName,
        note: note
          ? `Citizen confirmed issue still active (${confirmComplaintId}): "${note}". Priority ${previousScore} → ${hotspot.urgencyScore}/100.`
          : `Nearby citizen confirmed issue is still active (${confirmComplaintId}). Priority updated ${previousScore} → ${hotspot.urgencyScore}/100.`,
      });
      linkedComplaints.push(c);
    }
  }

  hotspot.complaintIds.push(confirmComplaintId);
  db.complaints.push(confirmComplaint);

  notifyComplaintRecipients(db, {
    complaints: linkedComplaints,
    hotspotId: hotspot.id,
    type: 'confirmed',
    title: `Hotspot Confirmed (+1): ${hotspot.id}`,
    message: `Another resident confirmed this issue (${hotspot.reportCount} total reports, priority ${hotspot.urgencyScore}/100).`,
    atIso: nowIso,
  });

  saveDb(db);
  res.json({
    confirmationComplaintId: confirmComplaintId,
    hotspot: {
      id: hotspot.id,
      title: hotspot.title,
      category: hotspot.category,
      department: hotspot.department,
      urgency: hotspot.urgency,
      urgencyScore: hotspot.urgencyScore,
      status: hotspot.status,
      reportCount: hotspot.reportCount,
      confirmedByMe: true,
      primaryComplaintId: confirmComplaintId,
    },
    confirmResult: {
      previousScore,
      newScore: hotspot.urgencyScore,
      previousUrgency,
      newUrgency: hotspot.urgency,
      upgraded: upgrade.upgraded,
      reportCount: hotspot.reportCount,
    },
  });
});

app.post('/api/complaints/:id/reopen', requireAuth, (req, res) => {
  const db = loadDb();
  const complaint = db.complaints.find(
    (c) => c.id.toLowerCase() === String(req.params.id).trim().toLowerCase()
  );
  if (!complaint) {
    return res.status(404).json({ error: 'Complaint not found.' });
  }
  const hotspot = db.hotspots.find((h) => h.id === complaint.hotspotId);
  if (!hotspot) {
    return res.status(404).json({ error: 'Linked hotspot not found.' });
  }
  if (hotspot.status !== 'Resolved' && complaint.status !== 'Resolved') {
    return res.status(400).json({ error: 'Only resolved complaints can be reopened.' });
  }

  const reason = String(req.body?.reason || '').trim();
  if (!reason) {
    return res.status(400).json({ error: 'Please explain why the issue needs to be reopened.' });
  }
  const actor = String(req.authSession.user.name || req.body?.citizenName || complaint.citizenName || 'Citizen').trim();
  const nowMs = Date.now() + (db.virtualClockOffsetHours || 0) * 3600000;
  const nowIso = new Date(nowMs).toISOString();

  hotspot.status = 'Triaged';
  hotspot.reopened = true;
  hotspot.resolvedAt = null;
  hotspot.reopenedCount = (hotspot.reopenedCount || 0) + 1;
  hotspot.updatedAt = nowIso;
  hotspot.slaHours = Math.min(hotspot.slaHours, 48);
  hotspot.slaDeadline = new Date(nowMs + hotspot.slaHours * 3600000).toISOString();
  hotspot.escalated = false;

  recomputeHotspotPriority(hotspot);

  const reopenedComplaints = [];
  for (const cid of hotspot.complaintIds) {
    const c = db.complaints.find((item) => item.id === cid);
    if (c) {
      c.status = 'Triaged';
      c.reopened = true;
      c.urgency = hotspot.urgency;
      c.urgencyScore = hotspot.urgencyScore;
      c.slaDeadline = hotspot.slaDeadline;
      c.triageReasons = [...hotspot.triageReasons];
      c.timeline.push({
        step: 'Reopened by Citizen',
        at: nowIso,
        actor,
        note: `Citizen reported issue unresolved: "${reason}". Re-queued at ${hotspot.urgency} (${hotspot.urgencyScore}/100).`,
      });
      reopenedComplaints.push(c);
    }
  }

  notifyComplaintRecipients(db, {
    complaints: reopenedComplaints,
    hotspotId: hotspot.id,
    type: 'reopened',
    title: `Grievance Reopened: ${complaint.id}`,
    message: `Ticket re-queued to ${hotspot.department} at ${hotspot.urgency} (${hotspot.urgencyScore}/100).`,
    atIso: nowIso,
  });

  saveDb(db);
  res.json({ complaint, hotspot });
});

// --- Admin-Only Dispatch Endpoints ---
app.get('/api/dashboard', requireAdminAuth, (_req, res) => {
  const db = loadDb();
  const newlyEscalated = runAutoEscalation(db, db.virtualClockOffsetHours || 0);
  if (newlyEscalated.length > 0) saveDb(db);
  res.json(buildDashboardPayload(db, newlyEscalated));
});

app.get('/api/complaints', requireAdminAuth, (req, res) => {
  const db = loadDb();
  const q = String(req.query.search || '').trim().toLowerCase();
  const hotspotId = String(req.query.hotspotId || '').trim();

  let list = [...db.complaints].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  if (hotspotId) {
    list = list.filter((c) => c.hotspotId === hotspotId);
  }
  if (q) {
    list = list.filter(
      (c) =>
        c.id.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        (c.address || '').toLowerCase().includes(q)
    );
  }
  res.json({ complaints: list });
});

app.get('/api/complaints/:id', requireAuth, (req, res) => {
  const db = loadDb();
  const newlyEscalated = runAutoEscalation(db, db.virtualClockOffsetHours || 0);
  if (newlyEscalated.length > 0) saveDb(db);

  const complaint = db.complaints.find(
    (c) => c.id.toLowerCase() === String(req.params.id).trim().toLowerCase()
  );
  if (!complaint) {
    return res.status(404).json({ error: 'Complaint tracking ID not found.' });
  }
  const hotspot = db.hotspots.find((h) => h.id === complaint.hotspotId) || null;
  res.json({ complaint, hotspot, virtualClockOffsetHours: db.virtualClockOffsetHours || 0 });
});

app.post(
  '/api/complaints',
  requireAuth,
  upload.fields([
    { name: 'photo', maxCount: 1 },
    { name: 'voice', maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const db = loadDb();
      const authUser = req.authSession.user;
      const {
        citizenName = authUser.name || 'Citizen',
        citizenPhone = '',
        title = '',
        description = '',
        address = '',
        locationMeta = null,
        language = 'en',
        photoMetrics = null,
        lat,
        lng,
      } = req.body;

      const photoFile = req.files?.photo?.[0] || null;
      const voiceFile = req.files?.voice?.[0] || null;

      let effectiveTitle = title.trim();
      let effectiveDesc = description.trim();

      if (voiceFile && (!effectiveTitle || !effectiveDesc)) {
        const transcribed = await transcribeAudio({
          filePath: voiceFile.path,
          mimeType: voiceFile.mimetype,
          language,
        });
        if (transcribed?.text) {
          if (!effectiveTitle) effectiveTitle = transcribed.text.slice(0, 90);
          if (!effectiveDesc) effectiveDesc = transcribed.text;
        } else {
          const langLabel = language === 'kn' ? 'Kannada' : language === 'hi' ? 'Hindi' : 'English';
          if (!effectiveTitle) effectiveTitle = `Voice grievance (${langLabel} audio recording)`;
          if (!effectiveDesc) effectiveDesc = `Citizen submitted a ${langLabel} voice recording attached below.`;
        }
      }

      if (!effectiveTitle || !effectiveDesc) {
        return res.status(400).json({ error: 'Title and description (or a voice recording) are required.' });
      }

      const parsedLat = Number(lat);
      const parsedLng = Number(lng);
      if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
        return res.status(400).json({ error: 'Valid GPS or map coordinates (lat, lng) are required.' });
      }
      const photoUrl = photoFile ? `/uploads/${photoFile.filename}` : null;
      const voiceUrl = voiceFile ? `/uploads/${voiceFile.filename}` : null;

      let parsedMetrics = null;
      if (photoMetrics) {
        try {
          parsedMetrics = typeof photoMetrics === 'string' ? JSON.parse(photoMetrics) : photoMetrics;
        } catch {
          parsedMetrics = null;
        }
      }

      let parsedLocationMeta = null;
      if (locationMeta) {
        try {
          parsedLocationMeta =
            typeof locationMeta === 'string' ? JSON.parse(locationMeta) : locationMeta;
        } catch {
          parsedLocationMeta = null;
        }
      }

      // 1. Translate Kannada / Hindi input to English if applicable
      const langResult = await normalizeComplaintLanguage({
        title: effectiveTitle,
        description: effectiveDesc,
        language,
      });

      // 2. Preliminary category classification so photo-match can check against it
      const prelimTriage = await analyzeGrievance({
        title: langResult.englishTitle,
        description: langResult.englishDescription,
        address: address.trim(),
        locationMeta: parsedLocationMeta,
        lat: parsedLat,
        lng: parsedLng,
        hasPhoto: false,
      });

      // 3. Photo-match verification
      let photoCheck = null;
      if (photoFile) {
        photoCheck = await verifyComplaintPhoto({
          filePath: photoFile.path,
          originalName: photoFile.originalname,
          mimeType: photoFile.mimetype,
          fileSize: photoFile.size,
          metrics: parsedMetrics,
          category: prelimTriage.category,
          title: langResult.englishTitle,
          description: langResult.englishDescription,
        });
      }

      // 4. Final triage including photo verification verdict
      const triage = await analyzeGrievance({
        title: langResult.englishTitle,
        description: langResult.englishDescription,
        address: address.trim(),
        locationMeta: parsedLocationMeta,
        lat: parsedLat,
        lng: parsedLng,
        hasPhoto: Boolean(photoUrl),
        photoVerdict: photoCheck?.verdict || null,
        photoConfidence: photoCheck?.confidence || null,
      });

      const nowMs = Date.now() + (db.virtualClockOffsetHours || 0) * 3600000;
      const nowIso = new Date(nowMs).toISOString();
      const complaintId = `GRV-2026-${db.nextComplaintSeq++}`;

      const timeline = [
        {
          step: 'Submitted',
          at: nowIso,
          actor: citizenName.trim() || 'Citizen',
          note: [
            'Complaint filed with location pin',
            photoUrl ? 'photo evidence' : null,
            voiceUrl ? 'voice recording' : null,
          ]
            .filter(Boolean)
            .join(', ') + '.',
        },
      ];

      if (langResult.wasTranslated) {
        const langLabel = langResult.originalLanguage === 'kn' ? 'Kannada' : 'Hindi';
        timeline.push({
          step: `Translated (${langLabel} → English)`,
          at: new Date(nowMs + 500).toISOString(),
          actor: 'Language Translator',
          note: `Translated from ${langLabel} for automated department routing.`,
        });
      }

      if (photoCheck) {
        timeline.push({
          step:
            photoCheck.verdict === 'mismatch'
              ? 'Photo Verification Warning'
              : photoCheck.verdict === 'uncertain'
              ? 'Photo Flagged for Review'
              : 'Photo Verified',
          at: new Date(nowMs + 800).toISOString(),
          actor: photoCheck.method,
          note: photoCheck.reason,
        });
      }

      timeline.push({
        step: 'Triaged & Routed',
        at: new Date(nowMs + 1000).toISOString(),
        actor: triage.aiSource,
        note: `Classified as ${triage.category} (${triage.urgency}: ${triage.urgencyScore}/100). Routed to ${triage.department}.`,
      });

      const newComplaint = {
        id: complaintId,
        submittedByUserId: authUser.id,
        submittedByEmail: authUser.email,
        citizenName: citizenName.trim() || authUser.name || 'Citizen',
        citizenPhone: citizenPhone.trim(),
        title: langResult.englishTitle,
        description: langResult.englishDescription,
        originalLanguage: langResult.originalLanguage,
        wasTranslated: langResult.wasTranslated,
        originalTitle: langResult.wasTranslated ? langResult.originalTitle : null,
        originalDescription: langResult.wasTranslated ? langResult.originalDescription : null,
        address: address.trim() || `${parsedLat.toFixed(4)}, ${parsedLng.toFixed(4)}`,
        lat: parsedLat,
        lng: parsedLng,
        photoUrl,
        voiceUrl,
        photoCheck,
        category: triage.category,
        department: triage.department,
        areaJurisdiction: triage.areaJurisdiction,
        assignedUnit: triage.assignedUnit,
        assignedOfficer: triage.assignedOfficer,
        seniorOfficer: triage.seniorOfficer,
        urgency: triage.urgency,
        urgencyScore: triage.urgencyScore,
        baseScore: triage.baseScore,
        slaHours: triage.slaHours,
        status: 'Triaged',
        hotspotId: null,
        isDuplicate: false,
        duplicateOfId: null,
        escalated: false,
        triageReasons: [...triage.triageReasons],
        scoreBreakdown: [...triage.scoreBreakdown],
        aiSource: triage.aiSource,
        createdAt: nowIso,
        slaDeadline: new Date(nowMs + triage.slaHours * 3600000).toISOString(),
        timeline,
      };

    const match = findMatchingHotspot(newComplaint, db.hotspots);
    let targetHotspot;
    let mergeResult = { merged: false };

    if (match) {
      targetHotspot = match.hotspot;
      const previousScore = targetHotspot.urgencyScore;
      const previousUrgency = targetHotspot.urgency;

      newComplaint.isDuplicate = true;
      newComplaint.duplicateOfId = targetHotspot.complaintIds[0] || null;
      newComplaint.hotspotId = targetHotspot.id;
      newComplaint.status = targetHotspot.status;
      newComplaint.escalated = targetHotspot.escalated;
      newComplaint.slaDeadline = targetHotspot.slaDeadline;

      // Update hotspot centroid smoothly & merge
      const n = targetHotspot.reportCount;
      targetHotspot.lat = Number(((targetHotspot.lat * n + parsedLat) / (n + 1)).toFixed(6));
      targetHotspot.lng = Number(((targetHotspot.lng * n + parsedLng) / (n + 1)).toFixed(6));
      targetHotspot.reportCount = n + 1;
      targetHotspot.complaintIds.push(complaintId);
      targetHotspot.baseScore = Math.max(targetHotspot.baseScore, triage.baseScore);
      targetHotspot.updatedAt = nowIso;

      // Merge any unique new triage reasons (e.g. sensitive zone or photo)
      for (const reason of triage.triageReasons) {
        if (!targetHotspot.triageReasons.includes(reason)) {
          targetHotspot.triageReasons.push(reason);
        }
      }

      const upgrade = recomputeHotspotPriority(targetHotspot);

      newComplaint.urgency = targetHotspot.urgency;
      newComplaint.urgencyScore = targetHotspot.urgencyScore;
      newComplaint.triageReasons = [...targetHotspot.triageReasons];
      newComplaint.timeline.push({
        step: `Merged into Hotspot ${targetHotspot.id}`,
        at: new Date(nowMs + 2000).toISOString(),
        actor: 'Cluster Detection',
        note: `Matched existing hotspot (${match.distanceMeters}m away). Report #${targetHotspot.reportCount} raised hotspot priority from ${previousScore} to ${targetHotspot.urgencyScore}/100.`,
      });

      // Notify primary complaint timeline as well
      const primary = db.complaints.find((c) => c.id === targetHotspot.complaintIds[0]);
      if (primary) {
        primary.urgency = targetHotspot.urgency;
        primary.urgencyScore = targetHotspot.urgencyScore;
        primary.triageReasons = [...targetHotspot.triageReasons];
        primary.timeline.push({
          step: `Hotspot Merged (${targetHotspot.reportCount} Reports)`,
          at: new Date(nowMs + 2000).toISOString(),
          actor: 'Cluster Detection',
          note: `New nearby report ${complaintId} merged (${match.distanceMeters}m). Urgency rose from ${previousScore} to ${targetHotspot.urgencyScore}/100.`,
        });
      }

      mergeResult = {
        merged: true,
        hotspotId: targetHotspot.id,
        distanceMeters: match.distanceMeters,
        reportCount: targetHotspot.reportCount,
        previousScore,
        newScore: targetHotspot.urgencyScore,
        previousUrgency,
        newUrgency: targetHotspot.urgency,
        upgraded: upgrade.upgraded,
      };
    } else {
      const hotspotId = `HS-${db.nextHotspotSeq++}`;
      newComplaint.hotspotId = hotspotId;
      targetHotspot = {
        id: hotspotId,
        title: newComplaint.title,
        summary: newComplaint.description,
        address: newComplaint.address,
        lat: parsedLat,
        lng: parsedLng,
        category: triage.category,
        department: triage.department,
        areaJurisdiction: triage.areaJurisdiction,
        assignedUnit: triage.assignedUnit,
        assignedOfficer: triage.assignedOfficer,
        seniorOfficer: triage.seniorOfficer,
        urgency: triage.urgency,
        urgencyScore: triage.urgencyScore,
        baseScore: triage.baseScore,
        slaHours: triage.slaHours,
        status: 'Triaged',
        reportCount: 1,
        complaintIds: [complaintId],
        triageReasons: [...triage.triageReasons],
        scoreBreakdown: [...triage.scoreBreakdown],
        escalated: false,
        escalatedAt: null,
        escalatedTo: null,
        escalationReason: null,
        createdAt: nowIso,
        slaDeadline: newComplaint.slaDeadline,
        updatedAt: nowIso,
      };
      db.hotspots.push(targetHotspot);
    }

    db.complaints.push(newComplaint);

    notifyComplaintRecipients(db, {
      complaints: [newComplaint],
      hotspotId: targetHotspot.id,
      type: mergeResult.merged ? 'merged' : 'routed',
      title: mergeResult.merged
        ? `Merged into ${targetHotspot.id}: ${newComplaint.id}`
        : `Grievance Routed: ${newComplaint.id}`,
      message: mergeResult.merged
        ? `Linked with nearby reports (${targetHotspot.reportCount} total). Routed to ${targetHotspot.department} (${targetHotspot.urgency}).`
        : `Assigned to ${targetHotspot.department} at ${targetHotspot.urgency} priority (${targetHotspot.urgencyScore}/100).`,
      atIso: nowIso,
    });

    if (mergeResult.merged) {
      const primary = db.complaints.find((c) => c.id === targetHotspot.complaintIds[0]);
      if (primary && primary.id !== newComplaint.id) {
        notifyComplaintRecipients(db, {
          complaints: [primary],
          hotspotId: targetHotspot.id,
          type: 'merged',
          title: `Hotspot Updated: ${targetHotspot.id}`,
          message: `New nearby report merged (${targetHotspot.reportCount} reports). Priority is now ${targetHotspot.urgencyScore}/100.`,
          atIso: nowIso,
        });
      }
    }

    saveDb(db);

    res.status(201).json({
      complaint: newComplaint,
      hotspot: targetHotspot,
      mergeResult,
    });
  } catch (err) {
    console.error('Error submitting complaint:', err);
    res.status(500).json({ error: 'Failed to submit grievance.' });
  }
});

app.patch('/api/hotspots/:id/status', requireAdminAuth, (req, res) => {
  const db = loadDb();
  const hotspot = db.hotspots.find((h) => h.id === req.params.id);
  if (!hotspot) {
    return res.status(404).json({ error: 'Hotspot not found.' });
  }

  const { status, note = '', actor } = req.body;
  const validStatuses = ['Submitted', 'Triaged', 'In Progress', 'Resolved'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' });
  }

  const nowMs = Date.now() + (db.virtualClockOffsetHours || 0) * 3600000;
  const nowIso = new Date(nowMs).toISOString();
  const updater = actor || hotspot.assignedOfficer || 'Department Officer';

  hotspot.status = status;
  hotspot.updatedAt = nowIso;
  if (status === 'Resolved') {
    hotspot.resolvedAt = nowIso;
  } else {
    hotspot.resolvedAt = null;
  }

  const updatedComplaints = [];
  for (const cid of hotspot.complaintIds) {
    const c = db.complaints.find((item) => item.id === cid);
    if (c) {
      c.status = status;
      c.timeline.push({
        step: status,
        at: nowIso,
        actor: updater,
        note:
          note.trim() ||
          (status === 'Resolved'
            ? 'Field crew confirmed issue resolved and verified site safety.'
            : `Status updated to ${status} by ${updater}.`),
      });
      updatedComplaints.push(c);
    }
  }

  notifyComplaintRecipients(db, {
    complaints: updatedComplaints,
    hotspotId: hotspot.id,
    type: status === 'Resolved' ? 'resolved' : 'status',
    title: `Status Updated to ${status}`,
    message: note.trim()
      ? `${hotspot.department}: "${note.trim()}"`
      : `${hotspot.department} updated ${hotspot.id} to ${status}.`,
    atIso: nowIso,
  });

  saveDb(db);
  res.json({ hotspot, dashboard: buildDashboardPayload(db) });
});

app.post('/api/escalation/run', requireAdminAuth, (req, res) => {
  const db = loadDb();
  const advanceHours = Number(req.body?.advanceHours || 0);
  if (advanceHours > 0) {
    db.virtualClockOffsetHours = (db.virtualClockOffsetHours || 0) + advanceHours;
  }
  const newlyEscalated = runAutoEscalation(db, db.virtualClockOffsetHours || 0);
  saveDb(db);
  res.json({
    newlyEscalated,
    virtualClockOffsetHours: db.virtualClockOffsetHours || 0,
    dashboard: buildDashboardPayload(db, newlyEscalated),
  });
});

app.post(['/api/demo/reset', '/api/store/reset'], requireAdminAuth, (_req, res) => {
  const empty = createEmptyStore();
  saveDb(empty);
  res.json({ ok: true, dashboard: buildDashboardPayload(empty) });
});

app.use((err, _req, res, _next) => {
  if (err && err.name === 'MulterError') {
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Uploaded file exceeds the 20MB limit.'
        : `Upload error: ${err.message}`;
    return res.status(400).json({ error: msg });
  }
  console.error('Unhandled API error:', err);
  res.status(500).json({ error: err?.message || 'Internal server error.' });
});

// Serve built frontend if present
const DIST_DIR = path.join(__dirname, '..', 'dist');
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, () => {
  loadDb();
  console.log(`CivicPulse API running on http://localhost:${PORT}`);
});
