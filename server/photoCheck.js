import fs from 'fs';

const CONTRADICTORY_FILENAMES = [
  'selfie', 'portrait', 'meme', 'wallpaper', 'avatar', 'profile',
  'invoice', 'receipt', 'resume', 'cv', 'ticket', 'qr', 'barcode',
  'screenshot', 'screen_shot', 'screen-shot', 'logo', 'banner', 'icon',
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

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function evaluateCategoryVisualFit(category, m, contextText) {
  const {
    grayAsphaltRatio = 0,
    warmHazardRatio = 0,
    greenRatio = 0,
    blueRatio = 0,
    darkShadowRatio = 0,
    brightGlowRatio = 0,
    edgeDensity = 0.1,
    centerEdgeDensity = edgeDensity,
    lumaStdDev = 40,
    avgLuma = 128,
    saturationAvg = 0.2,
    whiteRatio = 0,
  } = m;

  const text = String(contextText || '').toLowerCase();
  const focusRatio = edgeDensity > 0.005 ? centerEdgeDensity / edgeDensity : 1;
  const descriptors = [];
  let fit = 50; // 0..100 continuous category fit

  if (category === 'Roads & Bridges') {
    fit =
      38 +
      clamp(grayAsphaltRatio * 68, 0, 28) +
      clamp((warmHazardRatio + darkShadowRatio) * 42, 0, 18) +
      clamp(centerEdgeDensity * 95, 0, 16) +
      clamp((lumaStdDev - 20) * 0.25, -8, 8);
    if (greenRatio > 0.55) fit -= 24;
    if (blueRatio > 0.55) fit -= 18;
    if (whiteRatio > 0.55) fit -= 22;

    if (grayAsphaltRatio >= 0.28) descriptors.push(`road/asphalt surface (${Math.round(grayAsphaltRatio * 100)}%)`);
    if (centerEdgeDensity >= 0.12) descriptors.push('surface crack/pothole detail');
    if (warmHazardRatio >= 0.18) descriptors.push('mud/soil tones');
  } else if (category === 'Water & Sewage') {
    fit =
      36 +
      clamp(blueRatio * 75, 0, 26) +
      clamp(grayAsphaltRatio * 48, 0, 18) +
      clamp(darkShadowRatio * 36, 0, 14) +
      clamp((lumaStdDev - 18) * 0.28, -8, 10) +
      clamp(edgeDensity * 55, 0, 10);
    if (whiteRatio > 0.6) fit -= 20;

    if (blueRatio >= 0.12) descriptors.push(`water/reflective blue tones (${Math.round(blueRatio * 100)}%)`);
    if (grayAsphaltRatio >= 0.22) descriptors.push('wet drain/pavement surface');
    if (darkShadowRatio >= 0.16) descriptors.push('stagnant/deep water contrast');
  } else if (category === 'Electricity & Streetlights') {
    const mentionsOutageOrNight = /dark|blackout|night|street\s*light|lamp|outage/.test(text);
    const lowLightBonus = avgLuma < 110 ? clamp((115 - avgLuma) * 0.45, 0, 26) : 0;
    const wireOrPoleDetail = clamp(edgeDensity * 105, 0, 24) + clamp(blueRatio * 45, 0, 16);
    const pointGlowBonus =
      darkShadowRatio > 0.2 && brightGlowRatio > 0.03
        ? clamp(brightGlowRatio * 140, 0, 18)
        : 0;

    fit =
      36 +
      Math.max(lowLightBonus + pointGlowBonus, wireOrPoleDetail) +
      clamp(lumaStdDev * 0.24, 0, 14) +
      (mentionsOutageOrNight && avgLuma < 105 ? 6 : 0);

    if (avgLuma < 105) descriptors.push(`low-light/night frame (luma ${Math.round(avgLuma)})`);
    if (brightGlowRatio >= 0.05 && darkShadowRatio >= 0.18) descriptors.push('lamp/spark contrast');
    if (edgeDensity >= 0.1) descriptors.push('pole/overhead cable structure');
  } else if (category === 'Solid Waste & Sanitation') {
    fit =
      36 +
      clamp(edgeDensity * 90, 0, 24) +
      clamp(saturationAvg * 68, 0, 20) +
      clamp(warmHazardRatio * 45, 0, 16) +
      clamp((centerEdgeDensity - 0.06) * 70, 0, 12);
    if (whiteRatio > 0.62) fit -= 22;

    if (edgeDensity >= 0.14) descriptors.push('high debris/clutter texture');
    if (saturationAvg >= 0.2) descriptors.push('multi-color waste materials');
    if (warmHazardRatio >= 0.18) descriptors.push('organic/soil tones');
  } else if (category === 'Public Safety & Traffic') {
    fit =
      38 +
      clamp(grayAsphaltRatio * 55, 0, 20) +
      clamp(centerEdgeDensity * 85, 0, 18) +
      clamp((warmHazardRatio + brightGlowRatio) * 40, 0, 16) +
      clamp(lumaStdDev * 0.2, 0, 12);
    if (whiteRatio > 0.58) fit -= 20;

    if (grayAsphaltRatio >= 0.22) descriptors.push('street/corridor scene');
    if (warmHazardRatio >= 0.15 || brightGlowRatio >= 0.1) descriptors.push('signal/hazard color contrast');
    if (centerEdgeDensity >= 0.11) descriptors.push('focused obstruction detail');
  } else {
    // Parks & Environment
    fit =
      30 +
      clamp(greenRatio * 125, 0, 40) +
      clamp(warmHazardRatio * 38, 0, 12) +
      clamp(edgeDensity * 65, 0, 14) +
      clamp(blueRatio * 35, 0, 8);
    if (greenRatio < 0.05) fit -= 24;
    if (whiteRatio > 0.58) fit -= 22;

    if (greenRatio >= 0.12) descriptors.push(`foliage/vegetation (${Math.round(greenRatio * 100)}%)`);
    if (warmHazardRatio >= 0.15) descriptors.push('soil/bark tones');
  }

  if (focusRatio >= 1.15 && centerEdgeDensity >= 0.09) {
    descriptors.push('clear center subject');
    fit += 4;
  }

  return {
    fitScore: clamp(fit, 15, 97),
    descriptors,
  };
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
      confidence: 94,
      detectedSubject: 'Invalid or undersized image file',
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

  // 3. Contradictory filename detection
  const lowerName = String(originalName).toLowerCase();
  const flaggedName = CONTRADICTORY_FILENAMES.find((w) => lowerName.includes(w));
  if (flaggedName) {
    return {
      verdict: 'mismatch',
      confidence: flaggedName === 'screenshot' ? 78 : 85,
      detectedSubject: `Non-field filename cue (${flaggedName})`,
      reason: `Filename suggests "${flaggedName}" rather than an on-site ${category} photo.`,
      method: 'Visual & Metadata Check',
    };
  }

  if (metrics && typeof metrics === 'object') {
    const width = Number(metrics.width || 0);
    const height = Number(metrics.height || 0);
    const stdDev = Number(metrics.lumaStdDev ?? 45);
    const avgLuma = Number(metrics.avgLuma ?? 128);
    const edgeDensity = Number(metrics.edgeDensity ?? 0.12);
    const whiteRatio = Number(metrics.whiteRatio ?? 0);
    const saturationAvg = Number(metrics.saturationAvg ?? 0.2);

    if (width > 0 && height > 0 && (width < 120 || height < 120)) {
      const tinyConf = clamp(Math.round(92 - Math.min(width, height) * 0.05), 82, 92);
      return {
        verdict: 'mismatch',
        confidence: tinyConf,
        detectedSubject: `Low-resolution image (${width}x${height})`,
        reason: 'Resolution is too low to inspect the reported civic issue.',
        method: 'Visual Signal Check',
      };
    }

    if (stdDev < 8) {
      const flatConf = clamp(Math.round(96 - stdDev * 0.7), 88, 96);
      return {
        verdict: 'mismatch',
        confidence: flatConf,
        detectedSubject:
          avgLuma < 25
            ? 'Blank dark frame'
            : avgLuma > 235
            ? 'Blank white frame'
            : 'Uniform solid-color frame',
        reason: 'Image lacks scene detail (blank or single-color frame) and does not depict a street/site issue.',
        method: 'Visual Signal Check',
      };
    }

    // Probable screenshot / UI document capture
    if (
      (whiteRatio > 0.56 && saturationAvg < 0.11 && edgeDensity > 0.04) ||
      (stdDev > 56 && edgeDensity < 0.032 && (avgLuma > 216 || avgLuma < 22))
    ) {
      const uiConf = clamp(Math.round(42 + whiteRatio * 20), 42, 61);
      return {
        verdict: 'uncertain',
        confidence: uiConf,
        detectedSubject: `High-white / UI-like frame (${width}x${height}, ${Math.round(whiteRatio * 100)}% bright flat area)`,
        reason: `Image brightness profile resembles a document/screenshot rather than an outdoor ${category} scene; flagged for officer review.`,
        method: 'Visual Signal Check',
      };
    }

    // Continuous Quality Subscore (0..100) from actual pixels & dimensions
    const minSide = Math.min(width || 480, height || 480);
    const resScore = clamp((Math.log2(Math.max(120, minSide)) - 6.8) * 14, 42, 96);
    const contrastScore =
      stdDev < 18
        ? stdDev * 2.4
        : stdDev <= 78
        ? 62 + ((stdDev - 18) / 60) * 34
        : Math.max(58, 96 - (stdDev - 78) * 0.5);
    const detailScore = clamp(25 + edgeDensity * 280, 30, 96);
    const sizeScore = effectiveSize > 0 ? clamp(40 + Math.log10(effectiveSize) * 9, 45, 95) : 70;

    const qualityScore =
      resScore * 0.25 + contrastScore * 0.30 + detailScore * 0.30 + sizeScore * 0.15;

    // Category Alignment Subscore (0..100)
    const { fitScore, descriptors } = evaluateCategoryVisualFit(
      category,
      metrics,
      `${title || ''} ${description || ''}`
    );

    // Weighted image-specific confidence (strictly continuous across photos)
    const rawConfidence = Math.round(fitScore * 0.58 + qualityScore * 0.42);
    const confidence = clamp(rawConfidence, 34, 96);

    if (category === 'Parks & Environment' && (metrics.greenRatio ?? 0) < 0.04 && stdDev < 34) {
      return {
        verdict: 'uncertain',
        confidence: clamp(Math.min(confidence, 59), 36, 59),
        detectedSubject: `Low greenery signal (${Math.round((metrics.greenRatio ?? 0) * 100)}% foliage, ${width}x${height})`,
        reason: 'Very low vegetation/outdoor foliage tone detected for Parks & Environment; flagged for manual confirmation.',
        method: 'Visual Signal Check',
      };
    }

    if (confidence < 60) {
      return {
        verdict: 'uncertain',
        confidence,
        detectedSubject: `${width}x${height} frame · σ=${Math.round(stdDev)}, detail=${Math.round(edgeDensity * 100)}%`,
        reason: `Weak category visual match (${confidence}%) for ${category} — officer review recommended.`,
        method: 'Visual Signal Check',
      };
    }

    const summarySignals =
      descriptors.length > 0
        ? descriptors.join(', ')
        : `outdoor contrast σ=${Math.round(stdDev)}, detail=${Math.round(edgeDensity * 100)}%`;

    return {
      verdict: 'matched',
      confidence,
      detectedSubject: `${width}x${height} site photo (${summarySignals})`,
      reason: `Visual profile (${confidence}% match: contrast σ=${Math.round(stdDev)}, edge detail=${Math.round(edgeDensity * 100)}%) aligns with ${category}.`,
      method: 'Visual Signal Check',
    };
  }

  return {
    verdict: 'matched',
    confidence: clamp(Math.round(58 + Math.log10(Math.max(1500, effectiveSize)) * 3), 62, 74),
    detectedSubject: 'Valid image upload',
    reason: `Image format verified (${Math.round(effectiveSize / 1024)} KB) for ${category}.`,
    method: 'Image Integrity Check',
  };
}
