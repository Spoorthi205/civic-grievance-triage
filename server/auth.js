import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const USERS_PATH = path.join(DATA_DIR, 'users.json');
const SESSIONS_PATH = path.join(DATA_DIR, 'sessions.json');

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '1SJ24CG054@gmail.com').trim().toLowerCase();
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || '2006');
const ADMIN_NAME = process.env.ADMIN_NAME || 'Municipal Admin';

const SESSION_TTL_MS = 12 * 3600 * 1000;

function loadSessionsFromDisk() {
  const map = new Map();
  if (!fs.existsSync(SESSIONS_PATH)) return map;
  try {
    const raw = JSON.parse(fs.readFileSync(SESSIONS_PATH, 'utf-8'));
    const now = Date.now();
    for (const [token, val] of Object.entries(raw || {})) {
      if (val && val.user && Number(val.expiresAt) > now) {
        map.set(token, val);
      }
    }
  } catch {
    // Start fresh if unreadable
  }
  return map;
}

function saveSessionsToDisk(map) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const obj = {};
  const now = Date.now();
  for (const [token, val] of map.entries()) {
    if (val && val.expiresAt > now) {
      obj[token] = val;
    }
  }
  fs.writeFileSync(SESSIONS_PATH, JSON.stringify(obj, null, 2), 'utf-8');
}

const activeSessions = loadSessionsFromDisk();

function loadUsers() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(USERS_PATH)) {
    fs.writeFileSync(USERS_PATH, JSON.stringify({ nextUserSeq: 1, users: [] }, null, 2), 'utf-8');
    return { nextUserSeq: 1, users: [] };
  }
  try {
    return JSON.parse(fs.readFileSync(USERS_PATH, 'utf-8'));
  } catch {
    return { nextUserSeq: 1, users: [] };
  }
}

function saveUsers(data) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(USERS_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPasswordHash(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function registerCitizenUser({ name, email, password }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(name || '').trim();
  const pass = String(password || '');

  if (!cleanName) throw new Error('Full name is required.');
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (cleanEmail === ADMIN_EMAIL) {
    throw new Error('This email is reserved for administration.');
  }
  if (pass.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const store = loadUsers();
  if (store.users.some((u) => u.email === cleanEmail)) {
    throw new Error('An account with this email already exists. Please sign in.');
  }

  const user = {
    id: `USR-${store.nextUserSeq++}`,
    name: cleanName,
    email: cleanEmail,
    role: 'citizen',
    passwordHash: hashPassword(pass),
    createdAt: new Date().toISOString(),
  };
  store.users.push(user);
  saveUsers(store);

  return { id: user.id, name: user.name, email: user.email, role: 'citizen' };
}

export function authenticatePortalUser({ email, password, portalRole }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const pass = String(password || '');

  if (portalRole === 'admin') {
    if (cleanEmail === ADMIN_EMAIL && pass === ADMIN_PASSWORD) {
      return {
        id: 'ADMIN-1',
        name: ADMIN_NAME,
        email: ADMIN_EMAIL,
        role: 'admin',
      };
    }
    throw new Error('Invalid admin email or password.');
  }

  if (cleanEmail === ADMIN_EMAIL) {
    throw new Error('Admin accounts must sign in using the Admin Sign-In box.');
  }

  const store = loadUsers();
  const found = store.users.find((u) => u.email === cleanEmail);
  if (!found || !verifyPasswordHash(pass, found.passwordHash)) {
    throw new Error('Invalid citizen email or password.');
  }

  return {
    id: found.id,
    name: found.name,
    email: found.email,
    role: 'citizen',
  };
}

export function createSession(user) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  activeSessions.set(token, { user, expiresAt });
  saveSessionsToDisk(activeSessions);
  return { token, user, expiresAt };
}

export function getSession(token) {
  if (!token) return null;
  let session = activeSessions.get(token);
  if (!session) {
    // Reload from disk in case another worker updated it
    const disk = loadSessionsFromDisk();
    session = disk.get(token) || null;
    if (session) activeSessions.set(token, session);
  }
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    activeSessions.delete(token);
    saveSessionsToDisk(activeSessions);
    return null;
  }
  return session;
}

export function revokeSession(token) {
  if (token) {
    activeSessions.delete(token);
    saveSessionsToDisk(activeSessions);
  }
}

export function extractBearerToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

export function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  const session = getSession(token);
  if (!session) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  req.authSession = session;
  next();
}

export function requireAdminAuth(req, res, next) {
  const token = extractBearerToken(req);
  const session = getSession(token);
  if (!session) {
    return res.status(401).json({ error: 'Admin authentication required.' });
  }
  if (session.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access only.' });
  }
  req.authSession = session;
  next();
}
