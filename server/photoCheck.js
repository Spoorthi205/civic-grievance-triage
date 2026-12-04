import fs from 'fs';

const CONTRADICTORY_FILENAMES = [
  'selfie', 'portrait', 'meme', 'wallpaper', 'avatar', 'profile',
  'invoice', 'receipt', 'resume', 'cv', 'ticket', 'qr', 'barcode',
];

function hasValidImageMagic(buffer) {
  if (!buffer || buffer.length < 12) return false;
  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;
  // PNG
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return true;
  // GIF
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) return true;
  // WEBP (RIFF....WEBP)
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }
  return false;
}

async function tryGeminiPhotoCheck({ filePath, buffer, mimeType, category, title, description }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  let base64 = null;
  if (buffer) {
    base64 = buffer.toString('base64');
  } else if (filePath && fs.existsSync(filePath)) {
    base64 = fs.readFileSync(filePath).toString('base64');
  }
  if (!base64) return null;

  try {
    const prompt = `You are verifying a citizen civic grievance photo.
Reported Category: ${category}
Title: ${title}
Description: ${description}

Does this photo genuinely show a civic issue related to "${category}" (or the described problem), or is it an unrelated/fake/blank/screenshot image?
Respond with JSON only:
{
  "verdict": "matched" | "uncertain" | "mismatch",
  "confidence": 0-100,
  "detectedSubject": "brief 5-12 word description of photo content",
  "reason": "concise 1-sentence explanation"
}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(7000),
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inlineData: { mimeType: mimeType || 'image/jpeg', data: base64 } },
              ],
            },
          ],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (['matched', 'uncertain', 'mismatch'].includes(parsed.verdict)) {
      return {
        verdict: parsed.verdict,
        confidence: Math.max(0, Math.min(100, Number(parsed.confidence) || 75)),
        detectedSubject: parsed.detectedSubject || 'Visual inspection complete',
        reason: parsed.reason || 'Evaluated against reported category.',
        method: 'Vision AI',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function verifyComplaintPhoto({
  filePath,
  buffer,
  originalName = '',
  mimeType = 'image/jpeg',
  fileSize = 0,
  metrics = null,
  category,
  title,
  description,
}) {
  const effectiveSize = buffer ? buffer.length : fileSize;
  if (!buffer && (!filePath || !fs.existsSync(filePath))) {
    return null;
  }

  // 1. File integrity & header validation
  const head = buffer
    ? buffer.subarray(0, 16)
    : fs.readFileSync(filePath).subarray(0, 16);
  if (!hasValidImageMagic(head) || effectiveSize < 1500) {
    return {
      verdict: 'mismatch',
      confidence: 92,
      detectedSubject: 'Invalid or tiny image file',
      reason: 'Uploaded file appears too small or corrupted to serve as site photo evidence.',
      method: 'Image Integrity Check',
    };
  }

  // 2. Vision AI check if GEMINI_API_KEY is configured
  const visionResult = await tryGeminiPhotoCheck({
    filePath,
    buffer,
    mimeType,
    category,
    title,
    description,
  });
  if (visionResult) {
    return visionResult;
  }

  // 3. Local visual signal & metadata verification
  const lowerName = String(originalName).toLowerCase();
  const flaggedName = CONTRADICTORY_FILENAMES.find((w) => lowerName.includes(w));
  if (flaggedName) {
    return {
      verdict: 'mismatch',
      confidence: 82,
      detectedSubject: `Non-field image (${flaggedName})`,
      reason: `Filename suggests "${flaggedName}" rather than an on-site ${category} photo.`,
      method: 'Visual & Metadata Check',
    };
  }

  if (metrics && typeof metrics === 'object') {
    const width = Number(metrics.width || 0);
    const height = Number(metrics.height || 0);
    const stdDev = Number(metrics.lumaStdDev ?? 50);
    const avgLuma = Number(metrics.avgLuma ?? 128);
    const edgeDensity = Number(metrics.edgeDensity ?? 0.15);
    const greenRatio = Number(metrics.greenRatio ?? 0);
    const blueRatio = Number(metrics.blueRatio ?? 0);

    if (width > 0 && height > 0 && (width < 120 || height < 120)) {
      return {
        verdict: 'mismatch',
        confidence: 86,
        detectedSubject: `Low-resolution image (${width}x${height})`,
        reason: 'Resolution is too low to verify the reported civic issue.',
        method: 'Visual Signal Check',
      };
    }

    if (stdDev < 8) {
      return {
        verdict: 'mismatch',
        confidence: 90,
        detectedSubject: avgLuma < 25 ? 'Blank dark frame' : avgLuma > 235 ? 'Blank white frame' : 'Uniform solid-color image',
        reason: 'Image lacks visual detail (blank or single-color frame) and does not show a street/site issue.',
        method: 'Visual Signal Check',
      };
    }

    // Very flat/uniform background typical of screenshots or digital graphics
    if (stdDev > 55 && edgeDensity < 0.035 && (avgLuma > 220 || avgLuma < 20)) {
      return {
        verdict: 'uncertain',
        confidence: 62,
        detectedSubject: 'Possible screenshot or flat graphic',
        reason: `Image histogram resembles a screenshot rather than an outdoor ${category} photo; flagged for officer review.`,
        method: 'Visual Signal Check',
      };
    }

    // Category-specific signal alignment checks
    if (category === 'Parks & Environment' && greenRatio < 0.04 && stdDev < 28) {
      return {
        verdict: 'uncertain',
        confidence: 60,
        detectedSubject: 'Low vegetation/outdoor signal',
        reason: 'Limited greenery detected for a Parks & Environment report; please confirm photo shows the site.',
        method: 'Visual Signal Check',
      };
    }

    const signals = [];
    if (edgeDensity >= 0.08) signals.push('clear scene texture');
    if (category === 'Parks & Environment' && greenRatio >= 0.12) signals.push('foliage/green tones');
    if (category === 'Water & Sewage' && blueRatio >= 0.08) signals.push('water/reflective tones');
    if (category === 'Electricity & Streetlights' && avgLuma < 95) signals.push('low-light/night scene');

    return {
      verdict: 'matched',
      confidence: Math.min(88, 70 + signals.length * 6),
      detectedSubject: `${width}x${height} on-site scene (${signals.join(', ') || 'natural outdoor lighting'})`,
      reason: `Photo passes visual integrity and scene checks for ${category}.`,
      method: 'Visual Signal Check',
    };
  }

  return {
    verdict: 'matched',
    confidence: 70,
    detectedSubject: 'Valid image upload',
    reason: `Valid image format verified for ${category}.`,
    method: 'Image Integrity Check',
  };
}
