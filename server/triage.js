// AI Triage, Hotspot Merging, Explainable Prioritisation, and Auto-Escalation Engine
import { notifyComplaintRecipients } from './notifications.js';

export const DEPARTMENTS = {
  'Water & Sewage': {
    department: 'Water Supply & Drainage Dept',
    unit: 'Rapid Leak & Flood Response Unit',
    officer: 'Exec. Engineer (Water Mains)',
    seniorOfficer: 'Chief Engineer — Water & Sanitation',
    color: '#0284c7',
  },
  'Electricity & Streetlights': {
    department: 'Electricity & Streetlight Dept',
    unit: 'Grid Hazard & Streetlight Cell',
    officer: 'Asst. Exec. Engineer (Grid Safety)',
    seniorOfficer: 'Chief Electrical Inspector',
    color: '#d97706',
  },
  'Roads & Bridges': {
    department: 'Municipal Road Infrastructure Dept',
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
    department: 'Urban Forestry & Parks Dept',
    unit: 'Tree & Green Zone Maintenance',
    officer: 'Deputy Range Forest Officer',
    seniorOfficer: 'Chief Conservator (Urban)',
    color: '#16a34a',
  },
};

const CITY_DEPARTMENTS = [
  {
    key: 'bengaluru',
    label: 'Bengaluru, Karnataka',
    patterns: [
      'bengaluru', 'bangalore', 'bbmp', 'yelahanka', 'whitefield', 'koramangala',
      'indiranagar', 'jayanagar', 'malleshwaram', 'malleswaram', 'electronic city',
      'marathahalli', 'hsr layout', 'btm layout', 'rajajinagar', 'banashankari',
      'basavanagudi', 'hebbal', 'kengeri', 'mahadevapura', 'bommanahalli',
      'dasarahalli', 'rajarajeshwari nagar', 'kr puram', 'vidyaranyapura',
    ],
    overrides: {
      'Water & Sewage': 'BWSSB Water & Drainage Dept',
      'Electricity & Streetlights': 'BESCOM Power & Lighting Dept',
      'Roads & Bridges': 'BBMP Road Infrastructure Dept',
      'Solid Waste & Sanitation': 'BBMP Solid Waste Management Cell',
      'Public Safety & Traffic': 'Bengaluru Traffic & Civic Safety Unit',
      'Parks & Environment': 'BBMP Urban Forestry & Lakes Dept',
    },
  },
  {
    key: 'mysuru',
    label: 'Mysuru, Karnataka',
    patterns: ['mysuru', 'mysore'],
    overrides: {
      'Water & Sewage': 'Vani Vilas Water Works (MCC Mysuru)',
      'Electricity & Streetlights': 'CESC Mysuru Power & Lighting Dept',
      'Roads & Bridges': 'MCC Mysuru Road Infrastructure Dept',
      'Solid Waste & Sanitation': 'MCC Mysuru Solid Waste & Sanitation Cell',
      'Public Safety & Traffic': 'Mysuru Traffic & Civic Safety Unit',
      'Parks & Environment': 'MCC Mysuru Parks & Lakes Dept',
    },
  },
  {
    key: 'mangaluru',
    label: 'Mangaluru, Karnataka',
    patterns: ['mangaluru', 'mangalore', 'dakshina kannada'],
    overrides: {
      'Water & Sewage': 'MCC Mangaluru Water & Drainage Dept',
      'Electricity & Streetlights': 'MESCOM Power & Lighting Dept',
      'Roads & Bridges': 'MCC Mangaluru Road Infrastructure Dept',
      'Solid Waste & Sanitation': 'MCC Mangaluru Solid Waste Cell',
      'Public Safety & Traffic': 'Mangaluru Traffic & Civic Safety Unit',
      'Parks & Environment': 'MCC Mangaluru Parks & Environment Dept',
    },
  },
  {
    key: 'hubballi-dharwad',
    label: 'Hubballi-Dharwad, Karnataka',
    patterns: ['hubballi', 'hubli', 'dharwad'],
    overrides: {
      'Water & Sewage': 'HDMC Water & Drainage Dept',
      'Electricity & Streetlights': 'HESCOM Power & Lighting Dept',
      'Roads & Bridges': 'HDMC Road Infrastructure Dept',
      'Solid Waste & Sanitation': 'HDMC Solid Waste Management Cell',
      'Public Safety & Traffic': 'Hubballi-Dharwad Traffic & Civic Safety',
      'Parks & Environment': 'HDMC Urban Forestry & Parks Dept',
    },
  },
  {
    key: 'mumbai',
    label: 'Mumbai, Maharashtra',
    patterns: ['mumbai', 'bombay', 'bandra', 'andheri', 'dadar', 'borivali', 'thane', 'navi mumbai'],
    overrides: {
      'Water & Sewage': 'BMC Hydraulic & Sewerage Dept',
      'Electricity & Streetlights': 'BEST / Adani Power & Lighting Dept',
      'Roads & Bridges': 'BMC Roads & Bridges Dept',
      'Solid Waste & Sanitation': 'BMC Solid Waste Management Dept',
      'Public Safety & Traffic': 'Mumbai Traffic & Civic Safety Unit',
      'Parks & Environment': 'BMC Gardens & Tree Authority',
    },
  },
  {
    key: 'delhi',
    label: 'Delhi NCR',
    patterns: ['new delhi', 'delhi', 'dwarka', 'rohini', 'karol bagh', 'connaught place'],
    overrides: {
      'Water & Sewage': 'Delhi Jal Board (DJB) Water & Drainage',
      'Electricity & Streetlights': 'BSES / Tata Power Streetlight Dept',
      'Roads & Bridges': 'MCD / PWD Road Infrastructure Dept',
      'Solid Waste & Sanitation': 'MCD Solid Waste & Sanitation Cell',
      'Public Safety & Traffic': 'Delhi Traffic & Civic Safety Unit',
      'Parks & Environment': 'MCD Horticulture & Parks Dept',
    },
  },
  {
    key: 'chennai',
    label: 'Chennai, Tamil Nadu',
    patterns: ['chennai', 'madras', 'adyar', 'anna nagar', 't nagar', 'velachery'],
    overrides: {
      'Water & Sewage': 'CMWSSB Metro Water & Drainage',
      'Electricity & Streetlights': 'TANGEDCO Power & Streetlight Dept',
      'Roads & Bridges': 'Greater Chennai Corp (GCC) Roads Dept',
      'Solid Waste & Sanitation': 'GCC Solid Waste Management Cell',
      'Public Safety & Traffic': 'Chennai Traffic & Civic Safety Unit',
      'Parks & Environment': 'GCC Parks & Urban Forestry Dept',
    },
  },
  {
    key: 'hyderabad',
    label: 'Hyderabad, Telangana',
    patterns: ['hyderabad', 'secunderabad', 'gachibowli', 'madhapur', 'banjara hills'],
    overrides: {
      'Water & Sewage': 'HMWSSB Water & Sewerage Dept',
      'Electricity & Streetlights': 'TGSPDCL Power & Streetlight Dept',
      'Roads & Bridges': 'GHMC Road Infrastructure Dept',
      'Solid Waste & Sanitation': 'GHMC Solid Waste & Sanitation Cell',
      'Public Safety & Traffic': 'Hyderabad Traffic & Civic Safety Unit',
      'Parks & Environment': 'GHMC Urban Biodiversity & Parks Dept',
    },
  },
  {
    key: 'pune',
    label: 'Pune, Maharashtra',
    patterns: ['pune', 'pcmc', 'pimpri', 'kothrud', 'hinjewadi', 'shivajinagar'],
    overrides: {
      'Water & Sewage': 'PMC Water Supply & Drainage Dept',
      'Electricity & Streetlights': 'MSEDCL Mahavitaran Streetlight Dept',
      'Roads & Bridges': 'PMC Road & Bridges Dept',
      'Solid Waste & Sanitation': 'PMC Solid Waste Management Cell',
      'Public Safety & Traffic': 'Pune Traffic & Civic Safety Unit',
      'Parks & Environment': 'PMC Garden & Tree Authority',
    },
  },
  {
    key: 'kolkata',
    label: 'Kolkata, West Bengal',
    patterns: ['kolkata', 'calcutta', 'salt lake', 'howrah'],
    overrides: {
      'Water & Sewage': 'KMC Water Supply & Sewerage Dept',
      'Electricity & Streetlights': 'CESC / WBSEDCL Power & Lighting',
      'Roads & Bridges': 'KMC Roads & Engineering Dept',
      'Solid Waste & Sanitation': 'KMC Solid Waste Management Cell',
      'Public Safety & Traffic': 'Kolkata Traffic & Civic Safety Unit',
      'Parks & Environment': 'KMC Parks & Squares Dept',
    },
  },
];

function detectKarnatakaPowerBoard(areaText) {
  if (/mangaluru|mangalore|udupi|chikkamagaluru|chikmagalur|shivamogga|shimoga|dakshina kannada/.test(areaText)) {
    return 'MESCOM Power & Lighting Dept';
  }
  if (/mysuru|mysore|mandya|hassan|kodagu|coorg|chamarajanagar/.test(areaText)) {
    return 'CESC Mysuru Power & Lighting Dept';
  }
  if (/hubballi|hubli|dharwad|belagavi|belgaum|vijayapura|bijapur|bagalkot|gadag|haveri|uttara kannada|karwar/.test(areaText)) {
    return 'HESCOM Power & Lighting Dept';
  }
  if (/kalaburagi|gulbarga|bidar|raichur|ballari|bellary|koppal|yadgir|vijayanagara/.test(areaText)) {
    return 'GESCOM Power & Lighting Dept';
  }
  if (/chikkaballapur|chikkaballapura|kolar|tumakuru|tumkur|ramanagara|chitradurga|davangere|bengaluru rural|bangalore rural|devanahalli|doddaballapur|nelamangala|hoskote/.test(areaText)) {
    return 'BESCOM Power & Lighting Dept';
  }
  return null;
}

function inferCityFromAddressString(address) {
  const parts = String(address || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .filter((p) => !/^\d{5,6}$/.test(p) && !/^coordinates\s*\(/i.test(p) && !/^india$/i.test(p));
  if (parts.length === 0) return '';
  // Typical format: "Street, Locality, City, State, Postal" -> take city before state or last non-state token
  const stateNames = /^(karnataka|maharashtra|tamil nadu|telangana|kerala|andhra pradesh|delhi|west bengal|gujarat|rajasthan|uttar pradesh|madhya pradesh|bihar|punjab|haryana|odisha|assam|goa)$/i;
  const nonState = parts.filter((p) => !stateNames.test(p));
  if (nonState.length >= 2) {
    return nonState[nonState.length - 1];
  }
  return nonState[0] || parts[0];
}

export function resolveAreaDepartments({ address = '', locationMeta = null } = {}) {
  const metaParts = [
    locationMeta?.city,
    locationMeta?.town,
    locationMeta?.village,
    locationMeta?.district,
    locationMeta?.county,
    locationMeta?.locality,
    locationMeta?.state,
  ]
    .filter(Boolean)
    .join(' ');
  const combinedArea = `${address || ''} ${metaParts}`.toLowerCase();

  // Check exact known city/metro profiles first (boundary-safe check)
  for (const profile of CITY_DEPARTMENTS) {
    if (profile.patterns.some((pat) => combinedArea.includes(pat))) {
      // Important: "Bengaluru Rural" towns like Devanahalli or Hoskote should NOT claim BBMP if outside BBMP
      if (profile.key === 'bengaluru' && /bengaluru rural|bangalore rural|chikkaballapur|kolar|ramanagara|tumakuru/.test(combinedArea)) {
        break;
      }
      const departments = {};
      for (const [cat, base] of Object.entries(DEPARTMENTS)) {
        departments[cat] = {
          ...base,
          department: profile.overrides[cat] || base.department,
        };
      }
      return {
        jurisdiction: profile.label,
        departments,
      };
    }
  }

  // Extract local city/town/district name dynamically for places outside Bengaluru
  const rawPlace =
    locationMeta?.city ||
    locationMeta?.town ||
    locationMeta?.village ||
    locationMeta?.district ||
    locationMeta?.county ||
    inferCityFromAddressString(address);
  const placeName = String(rawPlace || '').replace(/\s+(district|taluk|taluku|urban|rural)$/i, '').trim();
  const stateName = String(locationMeta?.state || '').trim();
  const kaPowerBoard = detectKarnatakaPowerBoard(combinedArea);

  if (!placeName) {
    return {
      jurisdiction: stateName || 'Municipal Jurisdiction',
      departments: DEPARTMENTS,
    };
  }

  const label = stateName && !placeName.toLowerCase().includes(stateName.toLowerCase())
    ? `${placeName}, ${stateName}`
    : placeName;

  const departments = {
    'Water & Sewage': {
      ...DEPARTMENTS['Water & Sewage'],
      department: `${placeName} Water Supply & Drainage Dept`,
      officer: `Exec. Engineer (${placeName} Water)`,
    },
    'Electricity & Streetlights': {
      ...DEPARTMENTS['Electricity & Streetlights'],
      department: kaPowerBoard || `${placeName} Electricity & Streetlight Dept`,
      officer: kaPowerBoard ? DEPARTMENTS['Electricity & Streetlights'].officer : `Asst. Exec. Engineer (${placeName} Power)`,
    },
    'Roads & Bridges': {
      ...DEPARTMENTS['Roads & Bridges'],
      department: `${placeName} Municipal Road Infrastructure Dept`,
      officer: `Executive Engineer (${placeName} Roads)`,
    },
    'Solid Waste & Sanitation': {
      ...DEPARTMENTS['Solid Waste & Sanitation'],
      department: `${placeName} Solid Waste & Sanitation Cell`,
      officer: `Health & Sanitation Officer (${placeName})`,
    },
    'Public Safety & Traffic': {
      ...DEPARTMENTS['Public Safety & Traffic'],
      department: `${placeName} Traffic & Civic Safety Unit`,
      officer: `Inspector — Civic Safety (${placeName})`,
    },
    'Parks & Environment': {
      ...DEPARTMENTS['Parks & Environment'],
      department: `${placeName} Parks & Urban Forestry Dept`,
      officer: `Range Officer (${placeName} Parks)`,
    },
  };

  return {
    jurisdiction: label,
    departments,
  };
}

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
  'flooded', 'open manhole', 'gas leak', 'fire', 'major accident', 'fallen pole',
  'fallen tree', 'blocking road', 'exposed cable', 'high voltage', 'short circuit',
];

const HIGH_HAZARDS = [
  'sewage', 'overflowing', 'overflow', 'contaminated', 'no water', 'blackout',
  'power cut', 'power outage', 'electricity gone', 'electricity off', 'no electricity',
  'no power', 'gone off', 'dark street', 'streetlight', 'street light',
  'deep pothole', 'pothole', 'broken', 'blocked drain', 'drain blocked',
  'waterlogging', 'water logging', 'transformer', 'traffic signal', 'signal out',
  'foul smell', 'hazard', 'urgent', 'danger', 'unsafe', 'accident', 'drain overflow',
];

const MODERATE_INDICATORS = [
  'garbage', 'trash', 'waste', 'dump', 'dumping', 'smell', 'dirty', 'litter',
  'leak', 'leaking', 'pipe', 'water', 'drain', 'drainage', 'crack', 'damaged',
  'electricity', 'electric', 'wire', 'pole', 'lamp', 'dark', 'outage', 'rain',
  'stagnant', 'flies', 'mosquito', 'footpath', 'sidewalk', 'pavement', 'tree',
  'branch', 'stray', 'traffic', 'congestion', 'smoke', 'burning',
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
  locationMeta = null,
  lat,
  lng,
  hasPhoto,
  photoVerdict = null,
  photoConfidence = null,
}) {
  const issueText = `${title || ''} ${description || ''}`.toLowerCase();
  const combined = `${issueText} ${address || ''}`.toLowerCase();

  // 1. Category classification (based on issue title & description; generic location nouns like "road" carry lower weight than defect nouns)
  const GENERIC_PLACE_NOUNS = new Set(['road', 'park', 'lake']);
  const scores = {};
  for (const [cat, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    let s = 0;
    for (const kw of keywords) {
      if (issueText.includes(kw)) {
        if (kw.includes(' ')) s += 3;
        else if (GENERIC_PLACE_NOUNS.has(kw)) s += 0.9;
        else s += 1.6;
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

  const regional = resolveAreaDepartments({ address, locationMeta });
  const deptInfo = regional.departments[bestCategory] || DEPARTMENTS[bestCategory];

  // 2. Explainable Urgency Scoring
  let score = 24;
  const breakdown = [{ label: 'Base civic triage score', points: 24, kind: 'base' }];
  const triageReasons = [];

  const matchedCritical = CRITICAL_HAZARDS.filter((kw) => combined.includes(kw));
  const matchedHigh = HIGH_HAZARDS.filter((kw) => combined.includes(kw));
  const matchedModerate = MODERATE_INDICATORS.filter((kw) => issueText.includes(kw));

  if (matchedCritical.length > 0) {
    const pts = Math.min(44, 34 + (matchedCritical.length - 1) * 5);
    score += pts;
    const tags = matchedCritical.slice(0, 3).map((t) => `"${t}"`).join(', ');
    breakdown.push({ label: `Critical hazard (${tags})`, points: pts, kind: 'hazard' });
    triageReasons.push(`Critical public safety risk: ${tags}`);
  } else if (matchedHigh.length > 0) {
    const pts = Math.min(30, 22 + (matchedHigh.length - 1) * 4);
    score += pts;
    const tags = matchedHigh.slice(0, 3).map((t) => `"${t}"`).join(', ');
    breakdown.push({ label: `High-severity issue (${tags})`, points: pts, kind: 'hazard' });
    triageReasons.push(`Elevated severity indicators: ${tags}`);
  } else if (matchedModerate.length > 0) {
    const pts = Math.min(18, 11 + (matchedModerate.length - 1) * 3);
    score += pts;
    const tags = matchedModerate.slice(0, 3).map((t) => `"${t}"`).join(', ');
    breakdown.push({ label: `Active civic impact (${tags})`, points: pts, kind: 'hazard' });
    triageReasons.push(`Active ${bestCategory.toLowerCase()} disruption (${tags})`);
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
      score += 2;
      breakdown.push({ label: 'Photo attached (pending officer review)', points: 2, kind: 'evidence' });
      triageReasons.push('Photo attached (flagged for visual confirmation)');
    } else {
      const evPts = photoConfidence
        ? Math.max(4, Math.min(9, Math.round(Number(photoConfidence) / 11)))
        : 6;
      score += evPts;
      breakdown.push({
        label: `Verified photo evidence${photoConfidence ? ` (${photoConfidence}% match)` : ''}`,
        points: evPts,
        kind: 'evidence',
      });
      triageReasons.push('Photo matches complaint context');
    }
  }

  score = Math.min(100, score);
  const urgency = scoreToUrgency(score);
  const slaHours = urgencyToSlaHours(urgency);

  return {
    category: bestCategory,
    department: deptInfo.department,
    areaJurisdiction: regional.jurisdiction,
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
      hs.escalatedTo = hs.seniorOfficer || deptInfo.seniorOfficer || 'Senior Municipal Commissioner';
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
