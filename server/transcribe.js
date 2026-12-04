import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { normalizeComplaintLanguage } from './translate.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STT_SCRIPT = path.join(__dirname, 'stt.py');

function isWavBuffer(buf) {
  return (
    buf &&
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  );
}

function toSpeechLocale(language) {
  if (language === 'kn') return 'kn-IN';
  if (language === 'hi') return 'hi-IN';
  return 'en-IN';
}

async function runPythonStt({ buffer, filePath, language }) {
  let tempPath = null;
  let targetPath = filePath;

  try {
    if (!targetPath && buffer) {
      if (!isWavBuffer(buffer)) {
        return { ok: false, error: 'Non-WAV audio requires client WAV conversion.' };
      }
      tempPath = path.join(os.tmpdir(), `civicpulse-stt-${Date.now()}-${Math.round(Math.random() * 1e5)}.wav`);
      fs.writeFileSync(tempPath, buffer);
      targetPath = tempPath;
    }

    if (!targetPath || !fs.existsSync(targetPath)) {
      return { ok: false, error: 'Audio file missing.' };
    }

    const head = fs.readFileSync(targetPath).subarray(0, 12);
    if (!isWavBuffer(head)) {
      return { ok: false, error: 'Audio file is not PCM WAV.' };
    }

    const { stdout } = await execFileAsync(
      'python',
      [STT_SCRIPT, targetPath, toSpeechLocale(language)],
      { timeout: 15000, encoding: 'utf8' }
    );
    const parsed = JSON.parse(String(stdout || '{}').trim() || '{}');
    return parsed;
  } catch (err) {
    return { ok: false, error: err?.message || 'Local STT error' };
  } finally {
    if (tempPath && fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {}
    }
  }
}

export async function transcribeAudio({ buffer, filePath, mimeType = 'audio/wav', language = 'en' }) {
  let audioBase64 = null;
  if (buffer) {
    audioBase64 = buffer.toString('base64');
  } else if (filePath && fs.existsSync(filePath)) {
    audioBase64 = fs.readFileSync(filePath).toString('base64');
  }
  if (!audioBase64) {
    return { transcribed: false, text: null, englishText: null, reason: 'Empty audio input.' };
  }

  const langName =
    language === 'kn' ? 'Kannada' : language === 'hi' ? 'Hindi' : 'English';

  // 1. Gemini multimodal audio if API key is configured
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(12000),
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `Transcribe this citizen civic grievance audio spoken in ${langName} (or English/regional mix) and translate to English. Return JSON only: {"transcript":"exact text in spoken script","englishText":"clear English translation"}.`,
                  },
                  {
                    inlineData: {
                      mimeType: mimeType || 'audio/wav',
                      data: audioBase64,
                    },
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
          if (parsed.transcript) {
            const norm = await normalizeComplaintLanguage({
              title: parsed.transcript,
              description: '',
              language,
            });
            return {
              transcribed: true,
              text: parsed.transcript,
              englishText: parsed.englishText || norm.englishTitle,
              originalLanguage: norm.originalLanguage,
              wasTranslated: norm.wasTranslated,
            };
          }
        }
      }
    } catch {
      // Fall through to Python SpeechRecognition STT
    }
  }

  // 2. Python SpeechRecognition (Google Web Speech on 16kHz PCM WAV, zero API key required)
  const pyResult = await runPythonStt({ buffer, filePath, language });
  if (pyResult?.ok && pyResult.text) {
    const norm = await normalizeComplaintLanguage({
      title: pyResult.text,
      description: '',
      language,
    });
    return {
      transcribed: true,
      text: pyResult.text,
      englishText: norm.englishTitle,
      originalLanguage: norm.originalLanguage,
      wasTranslated: norm.wasTranslated,
    };
  }

  return {
    transcribed: false,
    text: null,
    englishText: null,
    reason: pyResult?.error || 'Could not transcribe recorded audio; audio clip preserved.',
  };
}
