import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AssistantLang } from "@/services/assistant";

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

export const useVoiceAssistant = (lang: AssistantLang) => {
  const speechRecognitionSupported = Boolean(getRecognitionCtor());
  const ttsSupported = typeof window !== "undefined" && "speechSynthesis" in window;

  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [lastSpoken, setLastSpoken] = useState<{ text: string; lang: AssistantLang; messageId: string } | null>(null);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voicesLoaded, setVoicesLoaded] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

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
    setListening(false);
  }, []);

  const startListening = useCallback(
    (onFinalTranscript: (transcript: string) => void) => {
      const Ctor = getRecognitionCtor();
      if (!Ctor) {
        setVoiceError("Speech recognition is unavailable in this browser. Please type your question below.");
        return;
      }
      setVoiceError(null);
      setInterimText("");
      stopSpeaking();

      const rec = new Ctor();
      rec.lang = VOICE_LOCALE_MAP[lang] || "en-IN";
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      let finalCaptured = "";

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
          setVoiceError("Speech recognition requires an internet connection. Please check your connection or type below.");
        } else if (code === "no-speech") {
          setVoiceError("No speech detected. Tap the microphone and speak clearly.");
        } else if (code !== "aborted") {
          setVoiceError("Speech recognition failed. Please try again or type your message.");
        }
      };

      rec.onend = () => {
        setListening(false);
        const cleaned = finalCaptured.trim();
        setInterimText("");
        if (cleaned) {
          onFinalTranscript(cleaned);
        }
      };

      recognitionRef.current = rec;
      try {
        // Trigger OS/browser microphone prompt only after user explicitly clicked the mic button.
        rec.start();
      } catch {
        setListening(false);
        setVoiceError("Could not start microphone capture. Please check mic permissions or type below.");
      }
    },
    [lang, stopSpeaking]
  );

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
      if (ttsSupported) window.speechSynthesis.cancel();
    };
  }, [ttsSupported]);

  return {
    speechRecognitionSupported,
    ttsSupported,
    ttsLangSupported,
    ttsNotice,
    listening,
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
