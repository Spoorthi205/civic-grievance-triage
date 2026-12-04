import json
import sys
import speech_recognition as sr

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "Missing wav path"}))
        return
    wav_path = sys.argv[1]
    lang = sys.argv[2] if len(sys.argv) > 2 else "en-IN"

    recognizer = sr.Recognizer()
    try:
        with sr.AudioFile(wav_path) as source:
            audio = recognizer.record(source)
        text = recognizer.recognize_google(audio, language=lang)
        print(json.dumps({"ok": True, "text": text}, ensure_ascii=False))
    except sr.UnknownValueError:
        print(json.dumps({"ok": False, "error": "Could not understand audio clearly."}))
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}))

if __name__ == "__main__":
    main()
