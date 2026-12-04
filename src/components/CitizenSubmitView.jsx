import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Compass,
  FolderOpen,
  GitMerge,
  ImageOff,
  Languages,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ThumbsUp,
  Upload,
  Video,
  X,
} from 'lucide-react';
import LeafletMap from './LeafletMap';
import {
  URGENCY_STYLES,
  analyzeImageMetrics,
  blobToWav,
  checkPhotoMatch,
  confirmHotspot,
  fetchAreaDepartments,
  fetchNearbyPublicHotspots,
  getConfirmedHotspots,
  markHotspotConfirmed,
  previewTranslation,
  reverseGeocode,
  searchLocation,
  submitComplaint,
  transcribeVoiceRecording,
} from '../lib/api';

const LANGUAGES = [
  { code: 'en', label: 'English', speechLang: 'en-IN', placeholderTitle: 'Briefly describe the civic issue', placeholderDesc: 'Describe severity, hazards (e.g., live wire, flooding, sinkhole), and nearby landmarks (school, hospital, junction)...' },
  { code: 'kn', label: 'ಕನ್ನಡ', speechLang: 'kn-IN', placeholderTitle: 'ಸಮಸ್ಯೆಯ ಸಂಕ್ಷಿಪ್ತ ವಿವರಣೆ ನೀಡಿ', placeholderDesc: 'ಸಮಸ್ಯೆಯ ತೀವ್ರತೆ ಮತ್ತು ಹತ್ತಿರದ ಗುರುತುಗಳನ್ನು (ಶಾಲೆ, ಆಸ್ಪತ್ರೆ, ರಸ್ತೆ) ವಿವರಿಸಿ...' },
  { code: 'hi', label: 'हिन्दी', speechLang: 'hi-IN', placeholderTitle: 'समस्या का संक्षिप्त विवरण लिखें', placeholderDesc: 'समस्या की गंभीरता और पास के प्रमुख स्थान (स्कूल, अस्पताल, चौराहा) लिखें...' },
];

export default function CitizenSubmitView({
  currentUser = null,
  liveGps,
  gpsStatus,
  gpsErrorReason = '',
  gpsRefreshTick = 0,
  onRequestGps,
  onLiveLocationFound,
  onLiveLocationError,
  onSubmitted,
  onTrackId,
}) {
  const [language, setLanguage] = useState('en');
  const [form, setForm] = useState({
    citizenName: currentUser?.name || '',
    citizenPhone: '',
    title: '',
    description: '',
    address: '',
    lat: null,
    lng: null,
  });
  const [manualPin, setManualPin] = useState(false);
  const [resolvingAddress, setResolvingAddress] = useState(false);
  const [nearbyStreets, setNearbyStreets] = useState([]);
  const [locationMeta, setLocationMeta] = useState(null);
  const [areaDepartments, setAreaDepartments] = useState(null);
  const [locationQuery, setLocationQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchingLoc, setSearchingLoc] = useState(false);
  const [searchAttempted, setSearchAttempted] = useState(false);

  // Voice recording + live dictation state
  const [listeningField, setListeningField] = useState(null); // 'title' | 'description' | null
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceStatusMsg, setVoiceStatusMsg] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [voiceBlob, setVoiceBlob] = useState(null);
  const [voicePreviewUrl, setVoicePreviewUrl] = useState(null);
  const [transcribingAudio, setTranscribingAudio] = useState(false);

  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioChunksRef = useRef([]);
  const timerRef = useRef(null);
  const speechCapturedRef = useRef(false);
  const activeFieldRef = useRef(null);

  // Translation preview state
  const [translationPreview, setTranslationPreview] = useState(null);
  const [translatingPreview, setTranslatingPreview] = useState(false);

  // Photo & Photo-match check state
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [photoMetrics, setPhotoMetrics] = useState(null);
  const [photoCheckState, setPhotoCheckState] = useState(null); // { photoCheck, predictedCategory }
  const [checkingPhoto, setCheckingPhoto] = useState(false);

  // Live camera capture state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState('environment');
  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const videoRef = useRef(null);
  const cameraStreamRef = useRef(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const lastGeocodedRef = useRef('');

  // Nearby active hotspots (+1 confirm instead of refiling)
  const [nearbyHotspots, setNearbyHotspots] = useState([]);
  const [confirmedIds, setConfirmedIds] = useState(() => getConfirmedHotspots());
  const [confirmingId, setConfirmingId] = useState(null);
  const [confirmNotice, setConfirmNotice] = useState('');

  const activeLang = LANGUAGES.find((l) => l.code === language) || LANGUAGES[0];

  // Auto-bind to live GPS until user manually pins/searches another spot
  useEffect(() => {
    if (!liveGps || manualPin) return;
    const key = `${liveGps.lat.toFixed(4)},${liveGps.lng.toFixed(4)},${gpsRefreshTick}`;
    setForm((f) => ({
      ...f,
      lat: liveGps.lat,
      lng: liveGps.lng,
    }));

    if (lastGeocodedRef.current !== key) {
      lastGeocodedRef.current = key;
      setResolvingAddress(true);
      reverseGeocode(liveGps.lat, liveGps.lng)
        .then((geo) => {
          if (geo?.address) {
            setForm((f) => ({ ...f, address: geo.address }));
            setNearbyStreets(geo.nearbyStreets || []);
            if (geo.locationMeta) setLocationMeta(geo.locationMeta);
          } else {
            setForm((f) => ({
              ...f,
              address: f.address || `GPS (${liveGps.lat.toFixed(5)}, ${liveGps.lng.toFixed(5)})`,
            }));
          }
        })
        .finally(() => setResolvingAddress(false));
    }
  }, [liveGps, manualPin, gpsRefreshTick]);

  // Keep department directory synchronized with active location/jurisdiction
  useEffect(() => {
    const timer = setTimeout(async () => {
      const res = await fetchAreaDepartments({
        address: form.address,
        locationMeta: locationMeta || (liveGps?.city ? { city: liveGps.city } : null),
      });
      if (res?.departments) setAreaDepartments(res);
    }, 200);
    return () => clearTimeout(timer);
  }, [form.address, locationMeta, liveGps?.city]);

  // Debounced live street/address autocomplete biased near live GPS or current city
  useEffect(() => {
    const q = locationQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSearchAttempted(false);
      return;
    }
    const nearCity = locationMeta?.city || liveGps?.city || '';
    const timer = setTimeout(async () => {
      setSearchingLoc(true);
      const items = await searchLocation(q, liveGps?.lat ?? null, liveGps?.lng ?? null, nearCity);
      setSearchResults(items);
      setSearchAttempted(true);
      setSearchingLoc(false);
    }, 320);
    return () => clearTimeout(timer);
  }, [locationQuery, liveGps?.lat, liveGps?.lng, liveGps?.city, locationMeta?.city]);

  // Auto-translate Kannada / Hindi text to English automatically while typing or after speaking
  useEffect(() => {
    const combined = `${form.title} ${form.description}`.trim();
    const hasIndicScript = /[\u0C80-\u0CFF\u0900-\u097F]/.test(combined);
    if (!combined || (language === 'en' && !hasIndicScript)) {
      return;
    }
    const timer = setTimeout(async () => {
      setTranslatingPreview(true);
      try {
        const res = await previewTranslation({
          title: form.title,
          description: form.description,
          language: hasIndicScript ? 'auto' : language,
        });
        setTranslationPreview(res);
      } catch {
        // Ignore transient preview error
      } finally {
        setTranslatingPreview(false);
      }
    }, 650);
    return () => clearTimeout(timer);
  }, [form.title, form.description, language]);

  // Load nearby active hotspots whenever coordinates update
  const refreshNearbyHotspots = async (latVal, lngVal) => {
    if (typeof latVal !== 'number' || typeof lngVal !== 'number') return;
    const list = await fetchNearbyPublicHotspots(latVal, lngVal, 1500);
    setNearbyHotspots(list);
  };

  useEffect(() => {
    if (typeof form.lat === 'number' && typeof form.lng === 'number') {
      refreshNearbyHotspots(form.lat, form.lng);
    }
  }, [form.lat, form.lng]);

  const handleConfirmNearby = async (hs) => {
    setConfirmingId(hs.id);
    setConfirmNotice('');
    try {
      const res = await confirmHotspot(hs.id, {
        citizenName: form.citizenName.trim(),
      });
      markHotspotConfirmed(hs.id);
      setConfirmedIds(getConfirmedHotspots());
      if (res.hotspot?.primaryComplaintId) {
        onSubmitted?.(res.hotspot.primaryComplaintId);
      }
      setConfirmNotice(
        `Confirmed ${hs.id} (${res.confirmResult.reportCount} reports · Priority ${res.confirmResult.previousScore} → ${res.confirmResult.newScore}/100).`
      );
      await refreshNearbyHotspots(form.lat, form.lng);
    } catch (err) {
      setError(err.message || 'Could not confirm issue.');
    } finally {
      setConfirmingId(null);
    }
  };

  // Cleanup speech recognition, microphone & live camera on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {}
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {}
      mediaStreamRef.current?.getTracks?.().forEach((t) => t.stop());
      cameraStreamRef.current?.getTracks?.().forEach((t) => t.stop());
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const clearVoiceRecording = () => {
    setVoiceBlob(null);
    if (voicePreviewUrl) URL.revokeObjectURL(voicePreviewUrl);
    setVoicePreviewUrl(null);
    setVoiceStatusMsg('');
  };

  const stopVoiceCapture = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      recognitionRef.current?.stop?.();
    } catch {}
    recognitionRef.current = null;

    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      } else {
        mediaStreamRef.current?.getTracks?.().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
    } catch {
      mediaStreamRef.current?.getTracks?.().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setListeningField(null);
  };

  const toggleVoiceInput = async (fieldName) => {
    setVoiceError('');
    setVoiceStatusMsg('');

    if (listeningField === fieldName) {
      stopVoiceCapture();
      return;
    }
    if (listeningField) {
      stopVoiceCapture();
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('Microphone access is unavailable in this browser context.');
      return;
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const msg =
        err?.name === 'NotAllowedError'
          ? 'Microphone permission denied. Please allow mic access in your browser address bar.'
          : err?.name === 'NotFoundError'
          ? 'No microphone detected on this device.'
          : `Could not open microphone (${err?.message || 'error'}).`;
      setVoiceError(msg);
      return;
    }

    mediaStreamRef.current = stream;
    activeFieldRef.current = fieldName;
    speechCapturedRef.current = false;
    audioChunksRef.current = [];
    setRecordingSeconds(0);
    setListeningField(fieldName);

    // 1. Start MediaRecorder for reliable audio capture in all browsers
    if (typeof MediaRecorder !== 'undefined') {
      try {
        const mimeCandidates = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/ogg;codecs=opus',
          'audio/mp4',
        ];
        const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported?.(m));
        const recorder = chosenMime
          ? new MediaRecorder(stream, { mimeType: chosenMime })
          : new MediaRecorder(stream);

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            audioChunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = async () => {
          mediaStreamRef.current?.getTracks?.().forEach((t) => t.stop());
          mediaStreamRef.current = null;

          const blob = new Blob(audioChunksRef.current, {
            type: recorder.mimeType || 'audio/webm',
          });
          if (blob.size > 0) {
            setVoicePreviewUrl((prev) => {
              if (prev) URL.revokeObjectURL(prev);
              return URL.createObjectURL(blob);
            });
            setVoiceBlob(blob);

            // If live SpeechRecognition did not capture text, convert to WAV and transcribe on server
            if (!speechCapturedRef.current) {
              setTranscribingAudio(true);
              const res = await transcribeVoiceRecording(blob, language);
              setTranscribingAudio(false);
              if (res?.transcribed && res.text) {
                const target = activeFieldRef.current || fieldName;
                setForm((prev) => ({
                  ...prev,
                  [target]: prev[target] ? `${prev[target].trim()} ${res.text}` : res.text,
                }));
                if (res.wasTranslated && res.englishText) {
                  setTranslationPreview({
                    wasTranslated: true,
                    originalLanguage: res.originalLanguage || language,
                    englishTitle: target === 'title' ? res.englishText : '',
                    englishDescription: target === 'description' ? res.englishText : '',
                  });
                }
                setVoiceStatusMsg('Audio transcribed and translated.');
              } else {
                setVoiceStatusMsg(
                  res?.reason || 'Voice clip recorded and attached to your complaint.'
                );
              }
            }
          }
        };

        mediaRecorderRef.current = recorder;
        recorder.start(250);
      } catch {
        // Continue with SpeechRecognition if MediaRecorder fails
      }
    }

    timerRef.current = setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);

    // 2. Start live Web Speech Recognition alongside MediaRecorder if supported
    const SpeechRecognition =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognition.lang = activeLang.speechLang;
        recognition.interimResults = true;
        recognition.continuous = true;

        const baseText = form[fieldName] ? `${form[fieldName].trim()} ` : '';
        let finalizedText = '';

        recognition.onresult = (event) => {
          let interim = '';
          let finals = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const chunk = event.results[i][0]?.transcript || '';
            if (event.results[i].isFinal) {
              finals += `${chunk} `;
            } else {
              interim += chunk;
            }
          }
          if (finals) finalizedText += finals;
          const combinedSpeech = `${finalizedText}${interim}`.trim();
          if (combinedSpeech) {
            speechCapturedRef.current = true;
            setForm((prev) => ({
              ...prev,
              [fieldName]: `${baseText}${combinedSpeech}`.trimStart(),
            }));
          }
        };

        recognition.onerror = (event) => {
          // Do not stop MediaRecorder audio capture if cloud Speech API is blocked/offline
          if (event.error === 'network' || event.error === 'service-not-allowed') {
            setVoiceStatusMsg('Recording audio (live browser speech service unavailable — audio clip will be saved).');
          } else if (event.error === 'not-allowed') {
            setVoiceError('Microphone permission denied.');
            stopVoiceCapture();
          }
        };

        recognition.onend = () => {
          // Keep audio recorder running until user clicks Stop
        };

        recognitionRef.current = recognition;
        recognition.start();
      } catch {
        setVoiceStatusMsg('Recording audio clip...');
      }
    } else {
      setVoiceStatusMsg('Recording audio clip...');
    }
  };

  const handlePreviewTranslation = async () => {
    if (!form.title.trim() && !form.description.trim()) return;
    setTranslatingPreview(true);
    try {
      const res = await previewTranslation({
        title: form.title,
        description: form.description,
        language,
      });
      setTranslationPreview(res);
    } finally {
      setTranslatingPreview(false);
    }
  };

  const runPhotoVerification = async (file, metrics) => {
    if (!file) return;
    setCheckingPhoto(true);
    try {
      const fd = new FormData();
      fd.append('photo', file);
      fd.append('title', form.title);
      fd.append('description', form.description);
      fd.append('language', language);
      if (metrics) {
        fd.append('photoMetrics', JSON.stringify(metrics));
      }
      const res = await checkPhotoMatch(fd);
      setPhotoCheckState(res);
    } catch {
      setPhotoCheckState(null);
    } finally {
      setCheckingPhoto(false);
    }
  };

  const applySelectedPhotoFile = async (file) => {
    if (!file) return;
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
    setPhotoCheckState(null);
    const metrics = await analyzeImageMetrics(file);
    setPhotoMetrics(metrics);
    await runPhotoVerification(file, metrics);
  };

  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await applySelectedPhotoFile(file);
  };

  const stopLiveCamera = () => {
    cameraStreamRef.current?.getTracks?.().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setCameraOpen(false);
  };

  const startLiveCamera = async (facing = cameraFacing) => {
    setCameraError('');
    setCameraReady(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera access is unavailable in this browser. Please upload from files.');
      return;
    }
    cameraStreamRef.current?.getTracks?.().forEach((t) => t.stop());
    cameraStreamRef.current = null;

    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } catch (err2) {
        const msg =
          err2?.name === 'NotAllowedError'
            ? 'Camera permission denied — allow camera access in your browser address bar, or upload from files.'
            : err2?.name === 'NotFoundError'
            ? 'No camera device found on this system — please upload an image from files.'
            : `Could not start live camera (${err2?.message || 'device busy'}).`;
        setCameraError(msg);
        setCameraOpen(false);
        return;
      }
    }

    cameraStreamRef.current = stream;
    setCameraFacing(facing);
    setCameraOpen(true);
    setTimeout(() => {
      if (videoRef.current && cameraStreamRef.current) {
        videoRef.current.srcObject = cameraStreamRef.current;
        videoRef.current.play?.().catch(() => {});
      }
    }, 50);
  };

  const captureLivePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      async (blob) => {
        if (!blob) return;
        const file = new File([blob], `live-camera-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        stopLiveCamera();
        await applySelectedPhotoFile(file);
      },
      'image/jpeg',
      0.92
    );
  };

  // Re-evaluate attached photo whenever the citizen updates issue summary/details
  useEffect(() => {
    if (!photoFile || !photoMetrics) return;
    const timer = setTimeout(() => {
      runPhotoVerification(photoFile, photoMetrics);
    }, 550);
    return () => clearTimeout(timer);
  }, [form.title, form.description]);

  const clearPhoto = () => {
    setPhotoFile(null);
    setPhotoMetrics(null);
    setPhotoCheckState(null);
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoPreview(null);
  };

  const snapToLiveGps = () => {
    setError('');
    setManualPin(false);
    lastGeocodedRef.current = '';
    onRequestGps?.();
  };

  const handleMapPick = async (lat, lng) => {
    setManualPin(true);
    setError('');
    setForm((f) => ({ ...f, lat, lng }));
    setResolvingAddress(true);
    const geo = await reverseGeocode(lat, lng);
    setForm((f) => ({
      ...f,
      address: geo?.address || `Pinned (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
    }));
    setNearbyStreets(geo?.nearbyStreets || []);
    if (geo?.locationMeta) setLocationMeta(geo.locationMeta);
    setResolvingAddress(false);
  };

  const handleAddressSearch = async (e) => {
    e?.preventDefault?.();
    if (!locationQuery.trim()) return;
    setSearchingLoc(true);
    const nearCity = locationMeta?.city || liveGps?.city || '';
    const items = await searchLocation(
      locationQuery,
      liveGps?.lat ?? null,
      liveGps?.lng ?? null,
      nearCity
    );
    setSearchResults(items);
    setSearchAttempted(true);
    setSearchingLoc(false);
  };

  const pickSearchResult = (item) => {
    setManualPin(true);
    setForm((f) => ({
      ...f,
      lat: Number(item.lat.toFixed(6)),
      lng: Number(item.lng.toFixed(6)),
      address: item.label,
    }));
    if (item.meta) setLocationMeta(item.meta);
    setSearchResults([]);
    setSearchAttempted(false);
    setLocationQuery('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if ((!form.title.trim() || !form.description.trim()) && !voiceBlob) {
      setError('Please enter an issue summary & description, or record a voice complaint.');
      return;
    }
    if (typeof form.lat !== 'number' || typeof form.lng !== 'number') {
      setError('Location required: wait for GPS lock, search an address, or click the map.');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('citizenName', form.citizenName.trim());
      fd.append('citizenPhone', form.citizenPhone.trim());
      fd.append('title', form.title.trim());
      fd.append('description', form.description.trim());
      fd.append('language', language);
      fd.append('address', form.address.trim());
      if (locationMeta) {
        fd.append('locationMeta', JSON.stringify(locationMeta));
      }
      fd.append('lat', String(form.lat));
      fd.append('lng', String(form.lng));
      if (photoFile) {
        fd.append('photo', photoFile);
        if (photoMetrics) {
          fd.append('photoMetrics', JSON.stringify(photoMetrics));
        }
      }
      if (voiceBlob) {
        const wavVoice = await blobToWav(voiceBlob);
        fd.append('voice', wavVoice || voiceBlob, wavVoice ? 'voice-complaint.wav' : 'voice-complaint.webm');
      }
      const data = await submitComplaint(fd);
      setResult(data);
      setForm((f) => ({
        ...f,
        title: '',
        description: '',
      }));
      setTranslationPreview(null);
      clearPhoto();
      clearVoiceRecording();
      onSubmitted?.(data.complaint?.id);
      await refreshNearbyHotspots(form.lat, form.lng);
    } catch (err) {
      setError(err.message || 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const verdict = photoCheckState?.photoCheck?.verdict;

  return (
    <div className="space-y-6">
      {/* Location Status Strip */}
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                liveGps
                  ? 'bg-emerald-500'
                  : gpsStatus === 'error'
                  ? 'bg-amber-500'
                  : 'bg-sky-500 animate-pulse'
              }`}
            />
            <div>
              <p className="text-xs font-semibold text-slate-800">
                {liveGps
                  ? manualPin
                    ? `Custom map location selected · ${form.lat?.toFixed(5)}, ${form.lng?.toFixed(5)}`
                    : liveGps.source === 'network-ip'
                    ? `${gpsErrorReason || `Approximate network area${liveGps.city ? ` (${liveGps.city})` : ''}`} — search your street or click map for exact spot`
                    : liveGps.accuracy > 500
                    ? `Approximate Wi-Fi location (±${Math.round(liveGps.accuracy)}m) — search your street or click map for exact spot`
                    : `Device GPS active (±${Math.round(liveGps.accuracy || 0)}m) · ${liveGps.lat.toFixed(5)}, ${liveGps.lng.toFixed(5)}`
                  : gpsStatus === 'error'
                  ? gpsErrorReason || 'Location access unavailable — search your street or click the map to place a pin'
                  : 'Acquiring device location...'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={snapToLiveGps}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Compass className="h-3.5 w-3.5 text-slate-600" />
            {manualPin ? 'Use Current Location' : 'Refresh Location'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Form Column */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 space-y-5 rounded-xl border border-slate-200 bg-white p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Submit a Grievance
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Type or speak in English, Kannada, or Hindi. Regional complaints are translated automatically for dispatch.
              </p>
            </div>

            {/* Language Selector */}
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
              <Languages className="ml-1.5 h-3.5 w-3.5 text-slate-500" />
              {LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => {
                    if (listeningField) recognitionRef.current?.stop?.();
                    setLanguage(lang.code);
                    setTranslationPreview(null);
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                    language === lang.code
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang.label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Your Name
              </label>
              <input
                type="text"
                value={form.citizenName}
                onChange={(e) => setForm({ ...form, citizenName: e.target.value })}
                placeholder="Enter your full name"
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Phone (Optional)
              </label>
              <input
                type="tel"
                value={form.citizenPhone}
                onChange={(e) => setForm({ ...form, citizenPhone: e.target.value })}
                placeholder="Contact number"
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
              />
            </div>
          </div>

          {/* Issue Summary + Voice Button */}
          <div>
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Issue Summary * ({activeLang.label})
              </label>
              <button
                type="button"
                onClick={() => toggleVoiceInput('title')}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                  listeningField === 'title'
                    ? 'border-red-300 bg-red-50 text-red-700 animate-pulse'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {listeningField === 'title' ? (
                  <>
                    <MicOff className="h-3.5 w-3.5" />
                    Stop ({activeLang.label})
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    Speak Summary
                  </>
                )}
              </button>
            </div>
            <input
              type="text"
              required={!voiceBlob}
              value={form.title}
              onChange={(e) => {
                setForm({ ...form, title: e.target.value });
                setTranslationPreview(null);
              }}
              placeholder={activeLang.placeholderTitle}
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>

          {/* Detailed Description + Voice Button */}
          <div>
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Detailed Description &amp; Safety Context * ({activeLang.label})
              </label>
              <button
                type="button"
                onClick={() => toggleVoiceInput('description')}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                  listeningField === 'description'
                    ? 'border-red-300 bg-red-50 text-red-700 animate-pulse'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {listeningField === 'description' ? (
                  <>
                    <MicOff className="h-3.5 w-3.5" />
                    Stop ({String(Math.floor(recordingSeconds / 60)).padStart(2, '0')}:{String(recordingSeconds % 60).padStart(2, '0')})
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    Speak Details
                  </>
                )}
              </button>
            </div>
            <textarea
              rows={3}
              required={!voiceBlob}
              value={form.description}
              onChange={(e) => {
                setForm({ ...form, description: e.target.value });
                setTranslationPreview(null);
              }}
              placeholder={activeLang.placeholderDesc}
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />

            {/* Inline Voice Recording Status & Audio Playback */}
            {(listeningField || transcribingAudio || voicePreviewUrl || voiceStatusMsg || voiceError) && (
              <div className="mt-2.5 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                {listeningField && (
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-red-700">
                    <span className="inline-flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-red-600 animate-ping" />
                      Recording in {activeLang.label} ({String(Math.floor(recordingSeconds / 60)).padStart(2, '0')}:{String(recordingSeconds % 60).padStart(2, '0')})
                    </span>
                    <button
                      type="button"
                      onClick={stopVoiceCapture}
                      className="rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 cursor-pointer"
                    >
                      Stop Recording
                    </button>
                  </div>
                )}

                {transcribingAudio && (
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Processing recorded voice audio...
                  </div>
                )}

                {voiceStatusMsg && !voiceError && (
                  <p className="text-xs text-slate-600">{voiceStatusMsg}</p>
                )}

                {voiceError && (
                  <p className="text-xs font-medium text-red-700">{voiceError}</p>
                )}

                {voicePreviewUrl && !listeningField && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <audio controls src={voicePreviewUrl} className="h-8 flex-1 min-w-48" />
                    <button
                      type="button"
                      onClick={clearVoiceRecording}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      Remove Audio
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Auto English Translation for Kannada / Hindi */}
            {(translationPreview?.wasTranslated ||
              language !== 'en' ||
              /[\u0C80-\u0CFF\u0900-\u097F]/.test(`${form.title}${form.description}`)) && (
              <div className="mt-2 space-y-2">
                {translatingPreview && (
                  <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Translating to English...
                  </div>
                )}
                {!translatingPreview && !translationPreview?.wasTranslated && (form.title.trim() || form.description.trim()) && (
                  <button
                    type="button"
                    onClick={handlePreviewTranslation}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 hover:underline cursor-pointer"
                  >
                    <Languages className="h-3.5 w-3.5" />
                    Translate to English
                  </button>
                )}
                {translationPreview?.wasTranslated && (
                  <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3 text-xs text-slate-700 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-indigo-950">
                        English Translation ({translationPreview.originalLanguage.toUpperCase()} → EN)
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setForm((f) => ({
                            ...f,
                            title: translationPreview.englishTitle || f.title,
                            description: translationPreview.englishDescription || f.description,
                          }));
                        }}
                        className="rounded border border-indigo-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50 cursor-pointer"
                      >
                        Apply to Form
                      </button>
                    </div>
                    {translationPreview.englishTitle && (
                      <p>
                        <span className="font-medium text-slate-500">Summary:</span>{' '}
                        {translationPreview.englishTitle}
                      </p>
                    )}
                    {translationPreview.englishDescription && (
                      <p>
                        <span className="font-medium text-slate-500">Details:</span>{' '}
                        {translationPreview.englishDescription}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Photo Upload + Photo-Match Verification */}
          <div>
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Photo Evidence (Verified Against Issue)
              </label>
              {photoFile && (
                <button
                  type="button"
                  disabled={checkingPhoto}
                  onClick={() => runPhotoVerification(photoFile, photoMetrics)}
                  className="text-xs font-semibold text-indigo-700 hover:underline disabled:opacity-50 cursor-pointer"
                >
                  {checkingPhoto ? 'Checking...' : 'Re-check Photo Match'}
                </button>
              )}
            </div>
            {!photoPreview ? (
              <div className="mt-1.5 space-y-2.5">
                {cameraOpen ? (
                  <div className="overflow-hidden rounded-xl border border-slate-300 bg-slate-900">
                    <div className="relative">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        onLoadedMetadata={() => setCameraReady(true)}
                        className="h-60 w-full object-cover bg-slate-950"
                      />
                      {!cameraReady && (
                        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/70 text-xs text-white">
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Starting camera...
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => startLiveCamera(cameraFacing === 'environment' ? 'user' : 'environment')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Switch Camera
                      </button>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={stopLiveCamera}
                          className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={!cameraReady}
                          onClick={captureLivePhoto}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          Capture Photo
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-4 space-y-3">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => startLiveCamera('environment')}
                        className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 hover:border-indigo-400 hover:bg-indigo-50/50 transition cursor-pointer"
                      >
                        <Video className="h-4 w-4 text-indigo-600" />
                        Take Live Photo (Camera)
                      </button>
                      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 hover:border-indigo-400 hover:bg-indigo-50/50 transition">
                        <FolderOpen className="h-4 w-4 text-slate-600" />
                        <span>Upload from Device Files</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handlePhotoChange}
                          className="hidden"
                        />
                      </label>
                    </div>
                    <p className="text-center text-[11px] text-slate-500">
                      PNG, JPG, WEBP up to 20MB · Checked automatically for photo-to-issue relevance
                    </p>
                  </div>
                )}

                {cameraError && (
                  <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{cameraError}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-1.5 space-y-2">
                <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
                  <img
                    src={photoPreview}
                    alt="Complaint preview"
                    className="h-44 w-full rounded-lg object-cover"
                  />
                  <button
                    type="button"
                    onClick={clearPhoto}
                    className="absolute top-4 right-4 rounded-full bg-slate-900/75 p-1.5 text-white hover:bg-slate-900 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {checkingPhoto && (
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Checking photo against complaint category...
                  </div>
                )}

                {!checkingPhoto && photoCheckState?.photoCheck && (
                  <div
                    className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
                      verdict === 'mismatch'
                        ? 'border-red-300 bg-red-50 text-red-900'
                        : verdict === 'uncertain'
                        ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    }`}
                  >
                    {verdict === 'mismatch' ? (
                      <ImageOff className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                    ) : verdict === 'uncertain' ? (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    ) : (
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    )}
                    <div>
                      <p className="font-semibold">
                        {verdict === 'mismatch'
                          ? `Photo Relevance Check: Mismatch Warning (${photoCheckState.predictedCategory})`
                          : verdict === 'uncertain'
                          ? `Photo Relevance Check: Flagged for Review (${photoCheckState.predictedCategory})`
                          : `Photo Relevance Check: Verified for ${photoCheckState.predictedCategory}`}
                        {' · '}
                        {photoCheckState.photoCheck.confidence}% match confidence
                      </p>
                      <p className="mt-0.5 opacity-90">
                        {photoCheckState.photoCheck.detectedSubject} — {photoCheckState.photoCheck.reason}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Live GPS / Map Location */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <MapPin className="h-3.5 w-3.5 text-indigo-600" />
                Grievance Location * (Live GPS, Search, or Click Map)
              </label>
              {resolvingAddress && (
                <span className="inline-flex items-center gap-1 text-xs text-indigo-600">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Resolving street address...
                </span>
              )}
            </div>

            {/* Address Search */}
            <div className="relative">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={locationQuery}
                    onChange={(e) => setLocationQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddressSearch(e);
                      }
                    }}
                    placeholder="Search any street, landmark, or area..."
                    className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddressSearch}
                  disabled={searchingLoc}
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  {searchingLoc ? 'Searching...' : 'Find'}
                </button>
              </div>

              {searchResults.length > 0 && (
                <div className="mt-1.5 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-md divide-y divide-slate-100">
                  {searchResults.map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => pickSearchResult(item)}
                      className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left text-xs text-slate-700 hover:bg-indigo-50 cursor-pointer"
                    >
                      <span className="leading-snug">{item.label}</span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          item.isStreet
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.isStreet ? 'Street' : item.type || 'Place'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {searchAttempted && !searchingLoc && searchResults.length === 0 && (
                <p className="mt-1.5 text-xs text-amber-700">
                  No street matches found for "{locationQuery}". Try including the neighborhood or city name, or click directly on the map.
                </p>
              )}
            </div>

            <LeafletMap
              mode="picker"
              lat={form.lat}
              lng={form.lng}
              liveGps={liveGps}
              recenterTick={gpsRefreshTick}
              nearbyHotspots={nearbyHotspots}
              onPickLocation={handleMapPick}
              onLiveLocationFound={onLiveLocationFound}
              onLiveLocationError={onLiveLocationError}
              heightClass="h-64"
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Detected or manual street address"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-600">
                {typeof form.lat === 'number' && typeof form.lng === 'number'
                  ? `${form.lat.toFixed(5)}, ${form.lng.toFixed(5)}`
                  : 'No location pinned'}
              </div>
            </div>

            {nearbyStreets.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] font-semibold text-slate-500">
                  Nearby streets:
                </span>
                {nearbyStreets.map((st, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setManualPin(true);
                      setForm((f) => ({
                        ...f,
                        lat: st.lat,
                        lng: st.lng,
                        address: st.name,
                      }));
                    }}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 cursor-pointer"
                  >
                    {st.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
          >
            {submitting ? (
              <>
                <Upload className="h-4 w-4 animate-bounce" />
                Submitting...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                Submit Grievance
              </>
            )}
          </button>
        </form>

        {/* Triage Result / Department SLA Reference */}
        <div className="lg:col-span-5 space-y-5">
          {result ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Grievance Registered
                  </span>
                  <h3 className="mt-2 font-mono text-lg font-bold text-slate-900">
                    {result.complaint.id}
                  </h3>
                </div>
                <div className="text-right">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                      (URGENCY_STYLES[result.hotspot.urgency] || URGENCY_STYLES.Medium).badge
                    }`}
                  >
                    {result.hotspot.urgency} · {result.hotspot.urgencyScore}/100
                  </span>
                  <p className="mt-1 text-xs text-slate-500">
                    SLA: {result.hotspot.slaHours}h
                  </p>
                </div>
              </div>

              {result.complaint.wasTranslated && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs space-y-1">
                  <p className="font-semibold text-indigo-950">
                    Translated from {result.complaint.originalLanguage === 'kn' ? 'Kannada' : 'Hindi'}
                  </p>
                  <p className="text-indigo-900 font-medium">{result.complaint.title}</p>
                  <p className="text-indigo-800/80">
                    Original: {result.complaint.originalTitle}
                  </p>
                </div>
              )}

              {result.complaint.voiceUrl && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700">
                    Recorded Voice Attachment
                  </p>
                  <audio controls src={result.complaint.voiceUrl} className="h-8 w-full" />
                </div>
              )}

              {result.complaint.photoCheck && (
                <div
                  className={`rounded-xl border p-3.5 text-xs ${
                    result.complaint.photoCheck.verdict === 'mismatch'
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : result.complaint.photoCheck.verdict === 'uncertain'
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  }`}
                >
                  <p className="font-semibold">
                    Photo Match: {result.complaint.photoCheck.verdict.toUpperCase()} ({result.complaint.photoCheck.confidence}%)
                  </p>
                  <p className="mt-0.5">{result.complaint.photoCheck.reason}</p>
                </div>
              )}

              {result.mergeResult?.merged ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
                  <div className="flex items-start gap-3">
                    <GitMerge className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                    <div>
                      <p className="text-sm font-bold text-amber-950">
                        Merged with Nearby Hotspot ({result.mergeResult.reportCount} Reports)
                      </p>
                      <p className="mt-1 text-xs text-amber-900">
                        Linked to{' '}
                        <span className="font-mono font-semibold">
                          {result.mergeResult.hotspotId}
                        </span>{' '}
                        ({result.mergeResult.distanceMeters}m away). Priority updated from{' '}
                        <span className="font-bold">{result.mergeResult.previousScore}</span> to{' '}
                        <span className="font-bold text-red-700">
                          {result.mergeResult.newScore}/100 ({result.mergeResult.newUrgency})
                        </span>
                        .
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                  Assigned cluster ID{' '}
                  <span className="font-mono font-semibold text-slate-900">{result.hotspot.id}</span>. Additional reports within 260m for this category will group here automatically.
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Assigned Department
                </p>
                <p className="text-sm font-bold text-slate-900">
                  {result.hotspot.department}
                </p>
                <p className="text-xs text-slate-600">
                  {result.hotspot.category} · {result.hotspot.assignedUnit}
                </p>
              </div>

              <div className="space-y-2.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
                  <ShieldAlert className="h-4 w-4 text-slate-700" />
                  Priority Factors
                </p>
                <ul className="space-y-1.5">
                  {result.hotspot.triageReasons.map((reason, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800"
                    >
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-500" />
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>

                {result.hotspot.scoreBreakdown && (
                  <div className="mt-3 rounded-xl border border-slate-200 p-3">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Score Breakdown ({result.hotspot.urgencyScore}/100)
                    </p>
                    <div className="space-y-1">
                      {result.hotspot.scoreBreakdown.map((item, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between text-xs text-slate-700"
                        >
                          <span>{item.label}</span>
                          <span className="font-mono font-semibold text-slate-900">
                            +{item.points}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => onTrackId(result.complaint.id)}
                  className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  View Status Timeline
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {nearbyHotspots.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-white p-5 space-y-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Nearby Active Issues ({nearbyHotspots.length})
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Confirm an existing issue near your location instead of submitting a duplicate report.
                    </p>
                  </div>

                  {confirmNotice && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                      {confirmNotice}
                    </div>
                  )}

                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-0.5">
                    {nearbyHotspots.map((hs) => {
                      const alreadyConfirmed = Boolean(hs.confirmedByMe);
                      const urgencyStyle = URGENCY_STYLES[hs.urgency] || URGENCY_STYLES.Medium;
                      return (
                        <div
                          key={hs.id}
                          className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-bold text-slate-700">
                              {hs.id} · {hs.distanceMeters !== null ? `${hs.distanceMeters}m away` : hs.category}
                            </span>
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${urgencyStyle.badge}`}>
                              {hs.urgency} · {hs.urgencyScore}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-slate-900">
                            {hs.title}
                          </p>
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-[11px] text-slate-500">
                              {hs.reportCount} report{hs.reportCount > 1 ? 's' : ''} · {hs.category}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {hs.primaryComplaintId && (
                                <button
                                  type="button"
                                  onClick={() => onTrackId(hs.primaryComplaintId)}
                                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                >
                                  Track
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={alreadyConfirmed || confirmingId === hs.id}
                                onClick={() => handleConfirmNearby(hs)}
                                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                                  alreadyConfirmed
                                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                    : 'bg-slate-900 text-white hover:bg-slate-800'
                                } disabled:opacity-60`}
                              >
                                <ThumbsUp className="h-3 w-3" />
                                {alreadyConfirmed
                                  ? 'Confirmed'
                                  : confirmingId === hs.id
                                  ? 'Confirming...'
                                  : '+1 Confirm'}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Response Targets (SLA)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Unresolved complaints past their deadline escalate to senior department officers.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2">
                    <span className="font-semibold text-red-900">Urgent</span>
                    <p className="text-red-700">48 hours</p>
                  </div>
                  <div className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2">
                    <span className="font-semibold text-orange-900">High</span>
                    <p className="text-orange-700">72 hours</p>
                  </div>
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                    <span className="font-semibold text-amber-900">Medium</span>
                    <p className="text-amber-700">5 days</p>
                  </div>
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
                    <span className="font-semibold text-emerald-900">Low</span>
                    <p className="text-emerald-700">7 days</p>
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Municipal Departments Covered
                  </h4>
                  {areaDepartments?.jurisdiction && (
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                      {areaDepartments.jurisdiction}
                    </span>
                  )}
                </div>
                <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700">
                  {Object.entries(
                    areaDepartments?.departments || {
                      'Water & Sewage': { department: 'Water Supply & Drainage Dept' },
                      'Electricity & Streetlights': { department: 'Electricity & Streetlight Dept' },
                      'Roads & Bridges': { department: 'Municipal Road Infrastructure Dept' },
                      'Solid Waste & Sanitation': { department: 'Solid Waste Management Cell' },
                      'Public Safety & Traffic': { department: 'Traffic & Civic Safety Unit' },
                      'Parks & Environment': { department: 'Urban Forestry & Parks Dept' },
                    }
                  ).map(([cat, info]) => (
                    <li key={cat} className="flex items-center justify-between gap-2">
                      <span className="shrink-0">{cat}</span>
                      <span className="truncate text-right text-[11px] text-slate-500">
                        {info.department}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
