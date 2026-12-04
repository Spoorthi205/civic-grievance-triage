// Kannada, Hindi, and English detection & translation to English for grievance triage

const OFFLINE_CIVIC_GLOSSARY = {
  // Kannada civic keywords
  'ನೀರು': 'water',
  'ನೀರಿನ': 'water',
  'ಪೈಪ್': 'pipe',
  'ಒಡೆದು': 'burst',
  'ರಸ್ತೆ': 'road',
  'ಗುಂಡಿ': 'pothole',
  'ಕಸ': 'garbage',
  'ವಿದ್ಯುತ್': 'electricity',
  'ತಂತಿ': 'wire',
  'ಶಾಲೆ': 'school',
  'ಶಾಲೆಯ': 'school',
  'ಆಸ್ಪತ್ರೆ': 'hospital',
  'ಚರಂಡಿ': 'drainage',
  'ಬೀದಿ ದೀಪ': 'streetlight',
  'ಜಲಾವೃತ': 'flooded',
  // Hindi civic keywords
  'पानी': 'water',
  'पाइप': 'pipe',
  'फट': 'burst',
  'सड़क': 'road',
  'गड्ढा': 'pothole',
  'कचरा': 'garbage',
  'बिजली': 'electricity',
  'तार': 'wire',
  'स्कूल': 'school',
  'अस्पताल': 'hospital',
  'नाली': 'drainage',
  'सीवर': 'sewage',
  'बाढ़': 'flooding',
  'स्ट्रीटलाइट': 'streetlight',
};

export function detectScriptLanguage(text) {
  const s = String(text || '');
  if (/[\u0C80-\u0CFF]/.test(s)) return 'kn';
  if (/[\u0900-\u097F]/.test(s)) return 'hi';
  return 'en';
}

function offlineKeywordTranslate(text) {
  let out = String(text || '');
  for (const [term, eng] of Object.entries(OFFLINE_CIVIC_GLOSSARY)) {
    if (out.includes(term)) {
      out = `${out} [${eng}]`;
    }
  }
  return out;
}

async function translateSingleText(text, sourceLang = 'auto') {
  const input = String(text || '').trim();
  if (!input) return { text: '', detectedLang: 'en' };

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(5000),
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `Translate this civic complaint text into clear English. Return JSON only: {"english":"...","detectedLang":"kn|hi|en"}. Text: ${input}`,
                  },
                ],
              },
            ],
            generationConfig: { responseMimeType: 'application/json' },
          }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed.english) {
            return {
              text: parsed.english.trim(),
              detectedLang: parsed.detectedLang || sourceLang,
            };
          }
        }
      }
    } catch {
      // Fallback below
    }
  }

  try {
    const sl = sourceLang && sourceLang !== 'en' ? sourceLang : 'auto';
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      sl
    )}&tl=en&dt=t&q=${encodeURIComponent(input)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const data = await res.json();
      const translated = Array.isArray(data?.[0])
        ? data[0].map((seg) => seg[0]).join('').trim()
        : '';
      if (translated) {
        return {
          text: translated,
          detectedLang: data?.[2] || detectScriptLanguage(input),
        };
      }
    }
  } catch {
    // Fallback below
  }

  return {
    text: offlineKeywordTranslate(input),
    detectedLang: detectScriptLanguage(input),
  };
}

export async function normalizeComplaintLanguage({ title, description, language = 'en' }) {
  const detectedFromScript = detectScriptLanguage(`${title} ${description}`);
  const effectiveLang =
    detectedFromScript !== 'en'
      ? detectedFromScript
      : ['kn', 'hi'].includes(language)
      ? language
      : 'en';

  if (effectiveLang === 'en') {
    return {
      originalLanguage: 'en',
      wasTranslated: false,
      originalTitle: title,
      originalDescription: description,
      englishTitle: title,
      englishDescription: description,
    };
  }

  const [tTitle, tDesc] = await Promise.all([
    translateSingleText(title, effectiveLang),
    translateSingleText(description, effectiveLang),
  ]);

  const englishTitle = tTitle.text || title;
  const englishDescription = tDesc.text || description;
  const changed =
    englishTitle.toLowerCase() !== title.trim().toLowerCase() ||
    englishDescription.toLowerCase() !== description.trim().toLowerCase();

  return {
    originalLanguage: effectiveLang,
    wasTranslated: changed,
    originalTitle: title,
    originalDescription: description,
    englishTitle,
    englishDescription,
  };
}
