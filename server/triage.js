// AI Triage, Hotspot Merging, Explainable Prioritisation, and Auto-Escalation Engine
import { notifyComplaintRecipients } from './notifications.js';

export const DEPARTMENTS = {
  'Water & Sewage': {
    department: 'BWSSB Water & Drainage Dept',
    unit: 'Rapid Leak & Flood Response Unit',
    officer: 'Exec. Engineer (Water Mains)',
    seniorOfficer: 'Chief Engineer — Water & Sanitation',
    color: '#0284c7',
  },
  'Electricity & Streetlights': {
    department: 'BESCOM Power & Lighting Dept',
    unit: 'Grid Hazard & Streetlight Cell',
    officer: 'Asst. Exec. Engineer (Grid Safety)',
    seniorOfficer: 'Chief Electrical Inspector',
    color: '#d97706',
  },
  'Roads & Bridges': {
    department: 'BBMP Road Infrastructure Dept',
    unit: 'Pothole & Structural Repair Squad',
    officer: 'Executive Engineer (Roads)',
    seniorOfficer: 'Chief Engineer — Urban Infrastructure',
    color: '#4f46e5',
  },
  'Solid Waste & Sanitation': {
    department: 'Solid Waste Management Cell',
    unit: 'Ward Sanitation & Bio-Waste Crew',
    officer: 'Medical Officer of Health',
    seniorOfficer: 'Joint Commissioner (SWM)',
    color: '#059669',
  },
  'Public Safety & Traffic': {
    department: 'Traffic & Civic Safety Unit',
    unit: 'Emergency Obstruction & Signal Team',
    officer: 'Inspector — Civic Safety',
    seniorOfficer: 'Senior Municipal Commissioner',
    color: '#dc2626',
  },
  'Parks & Environment': {
    department: 'Urban Forestry & Lakes Dept',
    unit: 'Tree & Green Zone Maintenance',
    officer: 'Deputy Range Forest Officer',
    seniorOfficer: 'Chief Conservator (Urban)',
    color: '#16a34a',
  },
};

const CATEGORY_KEYWORDS = {
  'Water & Sewage': [
    'water', 'pipe', 'burst', 'leak', 'leaking', 'flood', 'flooding', 'sewage',
    'drain', 'drainage', 'manhole', 'overflow', 'contaminated', 'tap', 'supply',
    'gutter', 'waterlogging', 'stagnant', 'main line',
  ],
  'Electricity & Streetlights': [
    'wire', 'live wire', 'electric', 'electricity', 'spark', 'sparking', 'transformer',
    'streetlight', 'street light', 'lamp', 'dark', 'blackout', 'power', 'pole',
    'shock', 'electrocution', 'cable', 'short circuit', 'outage',
  ],
  'Roads & Bridges': [
    'pothole', 'road', 'sinkhole', 'asphalt', 'footpath', 'sidewalk', 'bridge',
    'flyover', 'crack', 'collapse', 'caved', 'bumpy', 'unpaved', 'speedbreaker',
    'median', 'culvert', 'pavement',
  ],
  'Solid Waste & Sanitation': [
    'garbage', 'trash', 'waste', 'dump', 'dumping', 'smell', 'foul', 'bin',
    'litter', 'plastic', 'debris', 'sweeping', 'sanitation', 'hygiene', 'flies',
    'rats', 'mosquito', 'rotting',
  ],
  'Public Safety & Traffic': [
    'traffic', 'signal', 'accident', 'hazard', 'fire', 'gas', 'barrier', 'unsafe',
    'danger', 'dangerous', 'stray', 'blocking', 'encroachment', 'fallen tree',
    'emergency', 'school crossing', 'pedestrian',
  ],
  'Parks & Environment': [
    'park', 'tree', 'branch', 'lake', 'pollution', 'smoke', 'noise', 'playground',
    'bench', 'garden', 'greenery', 'burning',
  ],
};

const CRITICAL_HAZARDS = [
  'live wire', 'sparking', 'electrocution', 'electric shock', 'sinkhole',
  'collapse', 'caved in', 'burst', 'burst pipe', 'burst main', 'flooding',
  'open manhole', 'gas leak', 'fire', 'major accident', 'fallen pole',
  'fallen tree', 'blocking road', 'exposed cable', 'high voltage',
];

const HIGH_HAZARDS = [
  'sewage', 'overflowing', 'contaminated', 'no water', 'blackout', 'dark street',
  'deep pothole', 'pothole', 'broken', 'blocked drain', 'waterlogging',
  'transformer', 'traffic signal', 'signal out', 'foul smell', 'hazard', 'urgent',
  'danger', 'unsafe',
];

const SENSITIVE_KEYWORDS = [
  'school', 'college', 'hospital', 'clinic', 'daycare', 'kindergarten',
  'metro', 'station', 'highway', 'junction', 'market', 'temple', 'elderly',
  'children', 'kids', 'pedestrian', 'bus stop', 'bus stand', 'university',
];

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function tokenize(text) {
  const stop = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'in', 'on', 'at', 'to', 'for', 'of',
    'and', 'or', 'near', 'outside', 'from', 'with', 'very', 'this', 'that', 'it',
    'there', 'has', 'have', 'been', 'please', 'fix', 'help', 'issue', 'problem',
  ]);
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !stop.has(w))
  );
}

export function textSimilarity(textA, textB) {
  const a = tokenize(textA);
  const b = tokenize(textB);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const t of a) {
    if (b.has(t)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function scoreToUrgency(score) {
  if (score >= 75) return 'Urgent';
  if (score >= 52) return 'High';
  if (score >= 32) return 'Medium';
  return 'Low';
}

export function urgencyToSlaHours(urgency) {
  switch (urgency) {
    case 'Urgent':
      return 48;
    case 'High':
      return 72;
    case 'Medium':
      return 120;
    default:
      return 168;
  }
}

async function tryGeminiClassify(title, description, address) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const categories = Object.keys(DEPARTMENTS).join(', ');
    const prompt = `Classify this civic grievance into JSON only.
Categories: ${categories}.
Fields:
- category (must be one of the categories above)
- extraHazardReason (short string or null if none)
- safetyRiskLevel ("critical" | "high" | "medium" | "low")

Title: ${title}
Description: ${description}
Location: ${address || 'Not specified'}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    const parsed = JSON.parse(text);
    if (parsed.category && DEPARTMENTS[parsed.category]) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function analyzeGrievance({
  title,
  description,
  address,
  lat,
  lng,
  hasPhoto,
  photoVerdict = null,
}) {
  const combined = `${title || ''} ${description || ''} ${address || ''}`.toLowerCase();

  // 1. Category classification
  const scores = {};
  for (const [cat, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    let s = 0;
    for (const kw of keywords) {
      if (combined.includes(kw)) {
        s += kw.includes(' ') ? 3 : 1.5;
      }
    }
    scores[cat] = s;
  }

  let bestCategory = 'Public Safety & Traffic';
  let bestScore = -1;
  for (const [cat, s] of Object.entries(scores)) {
    if (s > bestScore) {
      bestScore = s;
      bestCategory = cat;
    }
  }
  if (bestScore <= 0) {
    bestCategory = 'Roads & Bridges';
  }

  // Optional Gemini enhancement when GEMINI_API_KEY is present
  const llm = await tryGeminiClassify(title, description, address);
  if (llm?.category && DEPARTMENTS[llm.category]) {
    bestCategory = llm.category;
  }

  const deptInfo = DEPARTMENTS[bestCategory];

  // 2. Explainable Urgency Scoring
  let score = 24;
  const breakdown = [{ label: 'Base civic triage score', points: 24, kind: 'base' }];
  const triageReasons = [];

  const matchedCritical = CRITICAL_HAZARDS.filter((kw) => combined.includes(kw));
  const matchedHigh = HIGH_HAZARDS.filter((kw) => combined.includes(kw));

  if (matchedCritical.length > 0) {
    const pts = Math.min(44, 34 + (matchedCritical.length - 1) * 5);
    score += pts;
    const tags = matchedCritical.slice(0, 3).map((t) => `"${t}"`).join(', ');
    breakdown.push({ label: `Critical hazard (${tags})`, points: pts, kind: 'hazard' });
    triageReasons.push(`Critical public safety risk: ${tags}`);
  } else if (matchedHigh.length > 0) {
    const pts = Math.min(28, 20 + (matchedHigh.length - 1) * 4);
    score += pts;
    const tags = matchedHigh.slice(0, 3).map((t) => `"${t}"`).join(', ');
    breakdown.push({ label: `High-severity issue (${tags})`, points: pts, kind: 'hazard' });
    triageReasons.push(`Elevated severity indicators: ${tags}`);
  } else if (llm?.safetyRiskLevel === 'critical') {
    score += 36;
    breakdown.push({ label: 'LLM critical risk assessment', points: 36, kind: 'hazard' });
    triageReasons.push(llm.extraHazardReason || 'AI flagged critical safety hazard');
  } else {
    triageReasons.push(`Standard ${bestCategory.toLowerCase()} maintenance issue`);
  }

  // Sensitive zone detection from complaint & reverse-geocoded address context
  const matchedSensitiveKw = SENSITIVE_KEYWORDS.filter((kw) => combined.includes(kw));

  if (matchedSensitiveKw.length > 0) {
    score += 18;
    const zoneDesc = `sensitive zone (${matchedSensitiveKw.slice(0, 2).map((k) => `"${k}"`).join(', ')})`;
    breakdown.push({ label: `Near ${zoneDesc}`, points: 18, kind: 'zone' });
    triageReasons.push(`Near ${zoneDesc}`);
  }

  if (hasPhoto) {
    if (photoVerdict === 'mismatch') {
      triageReasons.push('Photo check warning: uploaded image may not match this issue category');
    } else if (photoVerdict === 'uncertain') {
      score += 3;
      breakdown.push({ label: 'Photo attached (pending officer review)', points: 3, kind: 'evidence' });
      triageReasons.push('Photo attached (flagged for visual confirmation)');
    } else {
      score += 6;
      breakdown.push({ label: 'Verified photo evidence', points: 6, kind: 'evidence' });
      triageReasons.push('Photo matches complaint context');
    }
  }

  score = Math.min(100, score);
  const urgency = scoreToUrgency(score);
  const slaHours = urgencyToSlaHours(urgency);

  return {
    category: bestCategory,
    department: deptInfo.department,
    assignedUnit: deptInfo.unit,
    assignedOfficer: deptInfo.officer,
    seniorOfficer: deptInfo.seniorOfficer,
    urgency,
    urgencyScore: score,
    baseScore: score,
    slaHours,
    triageReasons,
    scoreBreakdown: breakdown,
    aiSource: llm ? 'Automated Triage (LLM)' : 'Automated Triage',
  };
}

export function findMatchingHotspot(complaint, hotspots) {
  let bestMatch = null;
  let bestDist = Infinity;

  for (const hs of hotspots) {
    if (hs.status === 'Resolved') continue;
    const dist = haversineMeters(complaint.lat, complaint.lng, hs.lat, hs.lng);
    if (dist > 280) continue;

    const sameCategory = hs.category === complaint.category;
    const sim = textSimilarity(
      `${complaint.title} ${complaint.description}`,
      `${hs.title} ${hs.summary}`
    );

    if ((sameCategory && dist <= 260) || (dist <= 130 && sim >= 0.18)) {
      if (dist < bestDist) {
        bestDist = dist;
        bestMatch = { hotspot: hs, distanceMeters: Math.round(dist), similarity: sim };
      }
    }
  }

  return bestMatch;
}

export function recomputeHotspotPriority(hotspot) {
  const clusterBoost = hotspot.reportCount > 1 ? Math.min(35, (hotspot.reportCount - 1) * 10) : 0;
  const escalationBoost = hotspot.escalated ? 25 : 0;
  const reopenBoost = hotspot.reopened ? 12 : 0;

  const newScore = Math.min(100, hotspot.baseScore + clusterBoost + escalationBoost + reopenBoost);
  const previousUrgency = hotspot.urgency;
  const newUrgency = hotspot.escalated ? 'Urgent' : scoreToUrgency(newScore);

  // Rebuild dynamic reasons without duplicating cluster/escalation/reopen lines
  const staticReasons = (hotspot.triageReasons || []).filter(
    (r) =>
      !r.startsWith('Hotspot cluster:') &&
      !r.startsWith('SLA breached:') &&
      !r.startsWith('Reopened by citizen:')
  );

  if (hotspot.reportCount > 1) {
    staticReasons.unshift(
      `Hotspot cluster: ${hotspot.reportCount} citizen reports/confirmations within 260m (+${clusterBoost} priority)`
    );
  }
  if (hotspot.reopened) {
    staticReasons.unshift(
      `Reopened by citizen: issue reported unresolved (+${reopenBoost} priority)`
    );
  }
  if (hotspot.escalated) {
    staticReasons.unshift(
      `SLA breached: ${hotspot.escalationReason} — Auto-escalated to ${hotspot.escalatedTo}`
    );
  }

  // Update breakdown
  const staticBreakdown = (hotspot.scoreBreakdown || []).filter(
    (b) => b.kind !== 'cluster' && b.kind !== 'escalation' && b.kind !== 'reopen'
  );
  if (clusterBoost > 0) {
    staticBreakdown.push({
      label: `Hotspot cluster (${hotspot.reportCount} reports/confirmations)`,
      points: clusterBoost,
      kind: 'cluster',
    });
  }
  if (reopenBoost > 0) {
    staticBreakdown.push({
      label: 'Reopened after citizen verification',
      points: reopenBoost,
      kind: 'reopen',
    });
  }
  if (escalationBoost > 0) {
    staticBreakdown.push({
      label: 'SLA breach auto-escalation',
      points: escalationBoost,
      kind: 'escalation',
    });
  }

  hotspot.urgencyScore = newScore;
  hotspot.urgency = newUrgency;
  hotspot.triageReasons = staticReasons;
  hotspot.scoreBreakdown = staticBreakdown;

  // Tighten SLA if upgraded to Urgent
  if (newUrgency === 'Urgent' && hotspot.slaHours > 48) {
    hotspot.slaHours = 48;
    const createdMs = new Date(hotspot.createdAt).getTime();
    hotspot.slaDeadline = new Date(createdMs + 48 * 3600000).toISOString();
  }

  return {
    upgraded: previousUrgency !== newUrgency,
    previousUrgency,
    newUrgency,
  };
}

export function runAutoEscalation(db, virtualClockOffsetHours = 0) {
  const nowMs = Date.now() + virtualClockOffsetHours * 3600000;
  const newlyEscalated = [];

  for (const hs of db.hotspots) {
    if (hs.status === 'Resolved') continue;
    const createdMs = new Date(hs.createdAt).getTime();
    const elapsedHours = (nowMs - createdMs) / 3600000;
    const deadlineMs = new Date(hs.slaDeadline).getTime();

    if (nowMs > deadlineMs && !hs.escalated) {
      const deptInfo = DEPARTMENTS[hs.category] || {};
      const overdueHours = Math.max(1, Math.round((nowMs - deadlineMs) / 3600000));
      hs.escalated = true;
      hs.escalatedAt = new Date(nowMs).toISOString();
      hs.escalatedTo = deptInfo.seniorOfficer || 'Senior Municipal Commissioner';
      hs.escalationReason = `${Math.round(elapsedHours)}h elapsed (exceeded ${hs.slaHours}h SLA by ${overdueHours}h)`;

      recomputeHotspotPriority(hs);
      newlyEscalated.push(hs.id);

      // Propagate escalation milestone to all linked complaints
      const affectedComplaints = [];
      for (const cid of hs.complaintIds) {
        const c = db.complaints.find((item) => item.id === cid);
        if (c) {
          c.escalated = true;
          c.escalatedTo = hs.escalatedTo;
          c.urgency = hs.urgency;
          c.urgencyScore = hs.urgencyScore;
          c.triageReasons = [...hs.triageReasons];
          c.timeline.push({
            step: 'Auto-Escalated (SLA Breach)',
            at: hs.escalatedAt,
            actor: 'SLA Monitor',
            note: `Unresolved past ${hs.slaHours}h deadline. Priority raised to ${hs.urgency} (${hs.urgencyScore}/100) and escalated to ${hs.escalatedTo}.`,
            isEscalation: true,
          });
          affectedComplaints.push(c);
        }
      }

      notifyComplaintRecipients(db, {
        complaints: affectedComplaints,
        hotspotId: hs.id,
        type: 'escalated',
        title: `Auto-Escalated: ${hs.id}`,
        message: `Your grievance exceeded the ${hs.slaHours}h SLA and has been escalated to ${hs.escalatedTo}.`,
        atIso: hs.escalatedAt,
      });
    }
  }

  return newlyEscalated;
}
