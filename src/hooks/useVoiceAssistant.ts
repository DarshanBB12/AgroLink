import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getErrorMessage } from "@/lib/api";
import { transcribeAssistantAudio, type AssistantLang } from "@/services/assistant";

export const VOICE_LOCALE_MAP: Record<AssistantLang, string> = {
  en: "en-IN",
  kn: "kn-IN",
  hi: "hi-IN",
  te: "te-IN",
  ta: "ta-IN",
};

const LANG_DISPLAY_NAMES: Record<AssistantLang, string> = {
  en: "English",
  kn: "Kannada",
  hi: "Hindi",
  te: "Telugu",
  ta: "Tamil",
};

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => SpeechRecognitionLike;

const getRecognitionCtor = (): SpeechCtor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
};

const pickRecorderMimeType = (): string => {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return "";
  for (const mime of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
};

const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read recorded audio"));
    reader.readAsDataURL(blob);
  });

export const useVoiceAssistant = (lang: AssistantLang, preferBackendStt = true) => {
  const speechRecognitionSupported = Boolean(getRecognitionCtor());
  const mediaRecorderSupported =
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia);
  const voiceInputSupported = mediaRecorderSupported || speechRecognitionSupported;
  const ttsSupported = typeof window !== "undefined" && "speechSynthesis" in window;

  const [listening, setListening] = useState(false);
  const [processingVoice, setProcessingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [interimText, setInterimText] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [lastSpoken, setLastSpoken] = useState<{ text: string; lang: AssistantLang; messageId: string } | null>(null);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voicesLoaded, setVoicesLoaded] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (!ttsSupported) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      setVoices(list);
      if (list.length > 0) setVoicesLoaded(true);
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.("voiceschanged", loadVoices);
      window.speechSynthesis.cancel();
    };
  }, [ttsSupported]);

  const cleanupMediaCapture = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    recorderRef.current = null;
    setRecordingSeconds(0);
  }, []);

  const stopSpeaking = useCallback(() => {
    if (ttsSupported) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  }, [ttsSupported]);

  const matchingVoicesForLang = useCallback(
    (targetLang: AssistantLang): SpeechSynthesisVoice[] => {
      if (!voices.length) return [];
      const bcp = VOICE_LOCALE_MAP[targetLang] || "en-IN";
      const short = bcp.split("-")[0];
      const exactMatches = voices.filter((v) => v.lang.toLowerCase() === bcp.toLowerCase());
      if (exactMatches.length) return exactMatches;
      return voices.filter((v) => v.lang.toLowerCase().startsWith(short));
    },
    [voices]
  );

  const ttsLangSupported = useMemo(() => {
    if (!ttsSupported) return false;
    if (!voicesLoaded || voices.length === 0) return true;
    return matchingVoicesForLang(lang).length > 0;
  }, [ttsSupported, voicesLoaded, voices.length, matchingVoicesForLang, lang]);

  const ttsNotice = useMemo(() => {
    if (!ttsSupported) {
      return "Text-to-speech playback is not supported in this browser; written replies are shown below.";
    }
    if (voicesLoaded && !ttsLangSupported) {
      return `Natural voice playback for ${LANG_DISPLAY_NAMES[lang]} is not installed on this device; reading text on screen instead.`;
    }
    return null;
  }, [ttsSupported, voicesLoaded, ttsLangSupported, lang]);

  const pickBestVoice = useCallback(
    (targetLang: AssistantLang): SpeechSynthesisVoice | null => {
      const pool = matchingVoicesForLang(targetLang);
      if (!pool.length) return null;
      const femaleHint = /(female|woman|heera|kalpana|swara|sapna|veena|vani|lekha|shruti|pallavi|kanya|raveena|aditi|neerja|meera|google|natural)/i;
      return pool.find((v) => femaleHint.test(v.name)) || pool[0];
    },
    [matchingVoicesForLang]
  );

  const speak = useCallback(
    (text: string, targetLang: AssistantLang, messageId: string) => {
      if (!ttsSupported || !text.trim()) return;
      const chosen = pickBestVoice(targetLang);
      if (voicesLoaded && !chosen) {
        setVoiceError(`Voice playback is unavailable for ${LANG_DISPLAY_NAMES[targetLang]} on this device. Please read the text reply.`);
        return;
      }
      setVoiceError(null);
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const bcp = VOICE_LOCALE_MAP[targetLang] || "en-IN";
      utterance.lang = bcp;
      if (chosen) utterance.voice = chosen;
      utterance.rate = 0.96;
      utterance.pitch = 1.04;
      setLastSpoken({ text, lang: targetLang, messageId });
      utterance.onstart = () => setSpeakingId(messageId);
      utterance.onend = () => setSpeakingId((cur) => (cur === messageId ? null : cur));
      utterance.onerror = () => setSpeakingId((cur) => (cur === messageId ? null : cur));
      window.speechSynthesis.speak(utterance);
    },
    [ttsSupported, pickBestVoice, voicesLoaded]
  );

  const replayLast = useCallback(() => {
    if (!lastSpoken) return;
    speak(lastSpoken.text, lastSpoken.lang, lastSpoken.messageId);
  }, [lastSpoken, speak]);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors if already ended
    }
    if (recorderRef.current && recorderRef.current.state === "recording") {
      try {
        recorderRef.current.stop();
      } catch {
        cleanupMediaCapture();
      }
    }
    setListening(false);
  }, [cleanupMediaCapture]);

  const startWebSpeech = useCallback(
    (onFinalTranscript: (transcript: string) => void) => {
      const Ctor = getRecognitionCtor();
      if (!Ctor) {
        setVoiceError("Speech recognition is unavailable in this browser. Please type your question below.");
        return;
      }
      const rec = new Ctor();
      rec.lang = VOICE_LOCALE_MAP[lang] || "en-IN";
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      let finalCaptured = "";
      let latestInterim = "";

      rec.onstart = () => {
        setListening(true);
      };

      rec.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const item = event.results[i];
          const text = item[0]?.transcript || "";
          if (item.isFinal) {
            finalCaptured += `${text} `;
          } else {
            interim += text;
          }
        }
        if (interim.trim()) latestInterim = interim.trim();
        setInterimText((finalCaptured + interim).trim());
      };

      rec.onerror = (ev) => {
        setListening(false);
        setInterimText("");
        const code = ev.error || "";
        if (code === "not-allowed" || code === "service-not-allowed") {
          setVoiceError("Microphone permission denied. Allow mic access in browser settings or type your message.");
        } else if (code === "audio-capture") {
          setVoiceError("No working microphone was detected. Please connect a mic or type your message.");
        } else if (code === "language-not-supported") {
          setVoiceError(`Voice recognition for ${LANG_DISPLAY_NAMES[lang]} is not supported here. Please type in ${LANG_DISPLAY_NAMES[lang]}.`);
        } else if (code === "network") {
          setVoiceError("Browser speech service unreachable. Check connection or type your question.");
        } else if (code === "no-speech") {
          setVoiceError("No speech detected. Tap the microphone and speak clearly.");
        } else if (code !== "aborted") {
          setVoiceError("Speech recognition failed. Please try again or type your message.");
        }
      };

      rec.onend = () => {
        setListening(false);
        const cleaned = (finalCaptured.trim() || latestInterim.trim()).trim();
        setInterimText("");
        if (cleaned) {
          onFinalTranscript(cleaned);
        }
      };

      recognitionRef.current = rec;
      try {
        rec.start();
      } catch {
        setListening(false);
        setVoiceError("Could not start microphone capture. Please check mic permissions or type below.");
      }
    },
    [lang]
  );

  const startMediaCapture = useCallback(
    async (onFinalTranscript: (transcript: string) => void) => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        streamRef.current = stream;

        const mimeType = pickRecorderMimeType();
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        recorderRef.current = recorder;

        const chunks: BlobPart[] = [];
        const startedAt = Date.now();
        let heardSpeech = false;
        let lastLoudAt = Date.now();

        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        let analyser: AnalyserNode | null = null;
        let dataArray: Uint8Array<ArrayBuffer> | null = null;

        if (AudioCtx) {
          try {
            const ctx = new AudioCtx();
            audioCtxRef.current = ctx;
            const source = ctx.createMediaStreamSource(stream);
            analyser = ctx.createAnalyser();
            analyser.fftSize = 512;
            source.connect(analyser);
            dataArray = new Uint8Array(new ArrayBuffer(analyser.fftSize));
          } catch {
            // Optional silence detector; manual Stop + 20s timeout still work
          }
        }

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };

        recorder.onstart = () => {
          setListening(true);
          setRecordingSeconds(0);
          pollTimerRef.current = window.setInterval(() => {
            const elapsed = Date.now() - startedAt;
            setRecordingSeconds(Math.floor(elapsed / 1000));

            if (analyser && dataArray) {
              analyser.getByteTimeDomainData(dataArray);
              let sumSq = 0;
              for (let i = 0; i < dataArray.length; i += 1) {
                const centered = dataArray[i] - 128;
                sumSq += centered * centered;
              }
              const rms = Math.sqrt(sumSq / dataArray.length);
              if (rms > 4) {
                heardSpeech = true;
                lastLoudAt = Date.now();
              }
              if (heardSpeech && elapsed > 1400 && Date.now() - lastLoudAt > 1800) {
                if (recorder.state === "recording") recorder.stop();
                return;
              }
            }

            if (elapsed >= 20000 && recorder.state === "recording") {
              recorder.stop();
            }
          }, 150);
        };

        recorder.onerror = () => {
          setListening(false);
          cleanupMediaCapture();
          setVoiceError("Microphone recording error. Please check mic permissions or type below.");
        };

        recorder.onstop = async () => {
          setListening(false);
          const actualMime = recorder.mimeType || mimeType || "audio/webm";
          cleanupMediaCapture();

          const blob = new Blob(chunks, { type: actualMime });
          if (blob.size < 800) {
            setVoiceError("No audio captured. Tap the microphone, speak clearly, and tap Stop.");
            return;
          }

          setProcessingVoice(true);
          try {
            const audioBase64 = await blobToBase64(blob);
            const result = await transcribeAssistantAudio({
              audioBase64,
              mimeType: actualMime,
              language: lang,
            });
            const text = String(result.transcript || "").trim();
            if (!text) {
              setVoiceError("Could not recognize speech cleanly. Please try again or type your message.");
              return;
            }
            onFinalTranscript(text);
          } catch (err) {
            setVoiceError(getErrorMessage(err, "Speech recognition failed. Please try again or type your question."));
          } finally {
            setProcessingVoice(false);
          }
        };

        recorder.start(250);
      } catch (err) {
        cleanupMediaCapture();
        setListening(false);
        const name = (err as { name?: string })?.name || "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setVoiceError("Microphone permission denied. Allow mic access in browser settings or type below.");
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          setVoiceError("No microphone found on this device. Connect a mic or type your message.");
        } else {
          setVoiceError("Could not access microphone. Please allow permission or type below.");
        }
      }
    },
    [lang, cleanupMediaCapture]
  );

  const startListening = useCallback(
    (onFinalTranscript: (transcript: string) => void) => {
      if (!voiceInputSupported) {
        setVoiceError("Voice input is not supported in this browser. Please type your question below.");
        return;
      }
      setVoiceError(null);
      setInterimText("");
      stopSpeaking();

      if (mediaRecorderSupported && preferBackendStt) {
        void startMediaCapture(onFinalTranscript);
      } else if (speechRecognitionSupported) {
        startWebSpeech(onFinalTranscript);
      } else {
        void startMediaCapture(onFinalTranscript);
      }
    },
    [voiceInputSupported, mediaRecorderSupported, preferBackendStt, speechRecognitionSupported, startMediaCapture, startWebSpeech, stopSpeaking]
  );

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
      if (recorderRef.current && recorderRef.current.state === "recording") {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore
        }
      }
      cleanupMediaCapture();
      if (ttsSupported) window.speechSynthesis.cancel();
    };
  }, [ttsSupported, cleanupMediaCapture]);

  return {
    voiceInputSupported,
    speechRecognitionSupported,
    ttsSupported,
    ttsLangSupported,
    ttsNotice,
    listening,
    processingVoice,
    recordingSeconds,
    interimText,
    voiceError,
    speakingId,
    canReplay: Boolean(lastSpoken),
    voiceEnabled,
    setVoiceEnabled,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    replayLast,
  };
};
