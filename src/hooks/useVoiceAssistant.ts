import { useCallback, useEffect, useRef, useState } from "react";
import type { AssistantLang } from "@/services/assistant";

export const VOICE_LOCALE_MAP: Record<AssistantLang, string> = {
  en: "en-IN",
  kn: "kn-IN",
  hi: "hi-IN",
  te: "te-IN",
  ta: "ta-IN",
  ml: "ml-IN",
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
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    if (!ttsSupported) return;
    const loadVoices = () => setVoices(window.speechSynthesis.getVoices());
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

  const pickBestVoice = useCallback(
    (targetLang: AssistantLang): SpeechSynthesisVoice | null => {
      if (!voices.length) return null;
      const bcp = VOICE_LOCALE_MAP[targetLang] || "en-IN";
      const short = bcp.split("-")[0];

      const exactMatches = voices.filter((v) => v.lang.toLowerCase() === bcp.toLowerCase());
      const prefixMatches = exactMatches.length
        ? exactMatches
        : voices.filter((v) => v.lang.toLowerCase().startsWith(short));

      const pool = prefixMatches.length ? prefixMatches : voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
      if (!pool.length) return null;

      // Prefer friendly female-style / natural cloud voices when exposed by OS/browser
      const femaleHint = /(female|woman|heera|kalpana|swara|sapna|veena|vani|lekha|shruti|pallavi|kanya|raveena|aditi|google|natural)/i;
      return pool.find((v) => femaleHint.test(v.name)) || pool[0];
    },
    [voices]
  );

  const speak = useCallback(
    (text: string, targetLang: AssistantLang, messageId: string) => {
      if (!ttsSupported || !text.trim()) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const bcp = VOICE_LOCALE_MAP[targetLang] || "en-IN";
      utterance.lang = bcp;
      const chosen = pickBestVoice(targetLang);
      if (chosen) utterance.voice = chosen;
      utterance.rate = 0.96;
      utterance.pitch = 1.05;
      utterance.onstart = () => setSpeakingId(messageId);
      utterance.onend = () => setSpeakingId((cur) => (cur === messageId ? null : cur));
      utterance.onerror = () => setSpeakingId((cur) => (cur === messageId ? null : cur));
      window.speechSynthesis.speak(utterance);
    },
    [ttsSupported, pickBestVoice]
  );

  const stopListening = useCallback(() => {
    recognitionRef.current?.stop();
    setListening(false);
  }, []);

  const startListening = useCallback(
    (onFinalTranscript: (transcript: string) => void) => {
      const Ctor = getRecognitionCtor();
      if (!Ctor) {
        setVoiceError("Voice input is not supported in this browser. Please type your question.");
        return;
      }
      setVoiceError(null);
      setInterimText("");
      // Stop playback before recording so mic doesn't capture TTS
      stopSpeaking();

      const rec = new Ctor();
      rec.lang = VOICE_LOCALE_MAP[lang] || "en-IN";
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      let finalCaptured = "";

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
        if (ev.error === "not-allowed") {
          setVoiceError("Microphone permission denied. Please allow microphone access or type your message.");
        } else if (ev.error === "no-speech") {
          setVoiceError("No speech detected. Tap the microphone and speak clearly.");
        } else if (ev.error !== "aborted") {
          setVoiceError("Voice capture error. Please try again or type your message.");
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
        setListening(true);
        rec.start();
      } catch {
        setListening(false);
        setVoiceError("Could not start microphone capture.");
      }
    },
    [lang, stopSpeaking]
  );

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (ttsSupported) window.speechSynthesis.cancel();
    };
  }, [ttsSupported]);

  return {
    speechRecognitionSupported,
    ttsSupported,
    listening,
    interimText,
    voiceError,
    speakingId,
    voiceEnabled,
    setVoiceEnabled,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
};
