import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runAutoEscalation } from './triage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');

export function createEmptyStore() {
  return {
    nextComplaintSeq: 1001,
    nextHotspotSeq: 101,
    nextNotificationSeq: 1,
    virtualClockOffsetHours: 0,
    lastCheckedAt: new Date().toISOString(),
    complaints: [],
    hotspots: [],
    notifications: [],
  };
}

export function loadDb() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const empty = createEmptyStore();
    saveDb(empty);
    return empty;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    const changed = runAutoEscalation(parsed, parsed.virtualClockOffsetHours || 0);
    if (changed.length > 0) {
      saveDb(parsed);
    }
    return parsed;
  } catch {
    const empty = createEmptyStore();
    saveDb(empty);
    return empty;
  }
}

export function saveDb(db) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}
