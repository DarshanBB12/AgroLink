import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  Crosshair,
  ExternalLink,
  History,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  Minimize2,
  Navigation,
  Phone,
  Send,
  Sparkles,
  Sprout,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useVoiceAssistant } from "@/hooks/useVoiceAssistant";
import { getErrorMessage } from "@/lib/api";
import { formatINR } from "@/lib/format";
import {
  clearAssistantHistory,
  findNearbyServicesApi,
  getAssistantHistory,
  getAssistantStatus,
  sendAssistantChat,
  sendAssistantVoice,
  updateAssistantPreferences,
  type AssistantChatMessage,
  type AssistantLang,
} from "@/services/assistant";

const ASSISTANT_LANGUAGES: { code: AssistantLang; label: string }[] = [
  { code: "en", label: "English" },
  { code: "kn", label: "ಕನ್ನಡ" },
  { code: "hi", label: "हिन्दी" },
  { code: "te", label: "తెలుగు" },
  { code: "ta", label: "தமிழ்" },
];

const WELCOME_MESSAGE =
  "Namaskara! I'm AgriSakhi, your smart farming companion. Ask me anything about crops, fertilizers, irrigation, farming equipment or nearby agricultural services.";

const SUGGESTED_QUESTIONS = [
  "Which crop should I grow?",
  "How can I improve soil health?",
  "Find fertilizer shops near me.",
  "Find a tractor for rent.",
  "How do I control pests?",
  "What is the best irrigation method?",
];

const NEARBY_CATEGORIES = [
  { key: "fertilizer", label: "Fertilizer Shops" },
  { key: "seed", label: "Seed Shops" },
  { key: "tractor", label: "Tractor Rental" },
  { key: "veterinary", label: "Veterinary" },
  { key: "office", label: "Agri Offices / KVK" },
  { key: "soil_lab", label: "Soil Labs" },
  { key: "market", label: "Markets / Mandi" },
];

export const AgriSakhiWidget = () => {
  const { user, isAuthenticated, setUserFromServer } = useAuth();
  const { lang: appLang } = useLanguage();
  const qc = useQueryClient();

  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [lang, setLang] = useState<AssistantLang>((appLang as AssistantLang) || "en");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<AssistantChatMessage[]>([]);
  const [showNearMe, setShowNearMe] = useState(false);
  const [manualPlace, setManualPlace] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(() =>
    user?.coordinates ? { lat: user.coordinates.lat, lng: user.coordinates.lng } : null
  );
  const [locating, setLocating] = useState(false);
  const [nearbyBusy, setNearbyBusy] = useState(false);

  const FAB_POS_KEY = "agrolink_agrisakhi_fab_pos";
  const clampFabPos = (x: number, y: number) => ({
    x: Math.min(Math.max(8, x), Math.max(8, window.innerWidth - 76)),
    y: Math.min(Math.max(8, y), Math.max(8, window.innerHeight - 92)),
  });
  const clampPanelPos = (x: number, y: number, el?: HTMLElement | null) => {
    const w = el?.offsetWidth || Math.min(410, window.innerWidth - 16);
    const h = el?.offsetHeight || Math.min(620, window.innerHeight - 32);
    return {
      x: Math.min(Math.max(8, x), Math.max(8, window.innerWidth - w - 8)),
      y: Math.min(Math.max(8, y), Math.max(8, window.innerHeight - h - 8)),
    };
  };

  const [fabPos, setFabPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const saved = localStorage.getItem("agrolink_agrisakhi_fab_pos");
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      if (typeof parsed?.x === "number" && typeof parsed?.y === "number") {
        return {
          x: Math.min(Math.max(8, parsed.x), Math.max(8, window.innerWidth - 76)),
          y: Math.min(Math.max(8, parsed.y), Math.max(8, window.innerHeight - 92)),
        };
      }
    } catch {
      // Ignore malformed stored coordinates
    }
    return null;
  });
  const [panelPos, setPanelPos] = useState<{ x: number; y: number } | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const fabRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const fabDidDragRef = useRef(false);

  useEffect(() => {
    const handleResize = () => {
      setFabPos((prev) => (prev ? clampFabPos(prev.x, prev.y) : null));
      setPanelPos((prev) => (prev ? clampPanelPos(prev.x, prev.y, panelRef.current) : null));
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const handleFabPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const rect = fabRef.current?.getBoundingClientRect();
    const originX = rect ? rect.left : (fabPos?.x ?? 10);
    const originY = rect ? rect.top : (fabPos?.y ?? Math.max(8, window.innerHeight / 2 - 36));
    const startX = e.clientX;
    const startY = e.clientY;
    fabDidDragRef.current = false;
    let latestPos: { x: number; y: number } | null = null;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!fabDidDragRef.current && Math.hypot(dx, dy) > 6) {
        fabDidDragRef.current = true;
      }
      if (fabDidDragRef.current) {
        latestPos = clampFabPos(originX + dx, originY + dy);
        setFabPos(latestPos);
      }
    };

    const onEnd = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      if (fabDidDragRef.current && latestPos) {
        try {
          localStorage.setItem(FAB_POS_KEY, JSON.stringify(latestPos));
        } catch {
          // Ignore storage quota errors
        }
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };

  const handleOpenAssistant = () => {
    if (fabDidDragRef.current) {
      fabDidDragRef.current = false;
      return;
    }
    setOpen(true);
    setMinimized(false);
  };

  const handlePanelHeaderPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest("button, select, input, a")) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    const originX = rect.left;
    const originY = rect.top;
    const startX = e.clientX;
    const startY = e.clientY;
    let dragged = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragged && Math.hypot(dx, dy) > 4) {
        dragged = true;
      }
      if (dragged) {
        setPanelPos(clampPanelPos(originX + dx, originY + dy, panelRef.current));
      }
    };

    const onEnd = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };

  const voice = useVoiceAssistant(lang);

  useEffect(() => {
    if (["en", "kn", "hi", "te", "ta"].includes(appLang)) {
      setLang(appLang as AssistantLang);
    }
  }, [appLang]);

  useEffect(() => {
    if (user?.coordinates && !coords) {
      setCoords({ lat: user.coordinates.lat, lng: user.coordinates.lng });
    }
  }, [user?.coordinates, coords]);

  const statusQuery = useQuery({
    queryKey: ["agrisakhi-status"],
    queryFn: getAssistantStatus,
    enabled: Boolean(isAuthenticated && open),
    retry: 1,
    staleTime: 60_000,
  });

  const historyQuery = useQuery({
    queryKey: ["agrisakhi-history"],
    queryFn: getAssistantHistory,
    enabled: Boolean(isAuthenticated && open),
    retry: false,
  });

  useEffect(() => {
    if (historyQuery.data?.data) {
      setMessages(historyQuery.data.data);
    }
  }, [historyQuery.data]);

  useEffect(() => {
    if (open && !minimized) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open, minimized]);

  const historyOptIn = statusQuery.data?.historyOptIn ?? historyQuery.data?.historyOptIn ?? user?.settings?.aiHistoryOptIn !== false;

  const chatMutation = useMutation({
    mutationFn: async ({ text, viaVoice }: { text: string; viaVoice?: boolean }) => {
      const payload = {
        language: lang,
        lat: coords?.lat,
        lng: coords?.lng,
        locationText: manualPlace.trim() || undefined,
      };
      return viaVoice
        ? sendAssistantVoice({ transcript: text, ...payload })
        : sendAssistantChat({ message: text, ...payload });
    },
    onSuccess: (reply, vars) => {
      setMessages((prev) => [...prev, reply]);
      if (reply.nearbyResults?.needsLocation) {
        setShowNearMe(true);
      }
      if ((vars.viaVoice || voice.voiceEnabled) && voice.ttsSupported) {
        const spoken = reply.speechText || reply.text;
        voice.speak(spoken, reply.language || lang, reply.id);
      }
      void qc.invalidateQueries({ queryKey: ["agrisakhi-history"] });
    },
    onError: (e) => {
      toast.error(getErrorMessage(e, "AgriSakhi could not respond right now."));
    },
  });

  const handleSend = (overrideText?: string, viaVoice = false) => {
    const text = (overrideText ?? input).trim();
    if (!text || chatMutation.isPending) return;
    if (!overrideText) setInput("");

    const userBubble: AssistantChatMessage = {
      id: `local-${Date.now()}`,
      role: "user",
      text,
      language: lang,
      intent: viaVoice ? "voice" : "chat",
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userBubble]);
    chatMutation.mutate({ text, viaVoice });
  };

  const handleMicToggle = () => {
    if (voice.listening) {
      voice.stopListening();
      return;
    }
    voice.startListening((transcript) => {
      handleSend(transcript, true);
    });
  };

  const handleClearHistory = async () => {
    try {
      await clearAssistantHistory();
      setMessages([]);
      void qc.invalidateQueries({ queryKey: ["agrisakhi-history"] });
      toast.success("AgriSakhi chat history cleared");
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  const handleToggleOptIn = async () => {
    const next = !historyOptIn;
    try {
      await updateAssistantPreferences(next);
      if (user) {
        setUserFromServer({ ...user, settings: { ...user.settings, aiHistoryOptIn: next } });
      }
      void qc.invalidateQueries({ queryKey: ["agrisakhi-status"] });
      void qc.invalidateQueries({ queryKey: ["agrisakhi-history"] });
      toast.success(next ? "Chat history saving enabled" : "Chat history saving disabled");
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  const requestGpsLocation = () => {
    if (!navigator.geolocation) {
      toast.error("GPS is unavailable in this browser. Enter your town or PIN code below.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCoords(next);
        setLocating(false);
        toast.success("Location detected for nearby search");
      },
      () => {
        setLocating(false);
        toast.error("Location permission denied. Enter your village, town, district, or PIN code.");
      },
      { timeout: 8000, maximumAge: 120000 }
    );
  };

  const runNearbyLookup = async (serviceType: string) => {
    if (!coords && !manualPlace.trim() && !user?.coordinates) {
      toast.error("Share GPS location or enter a village/town/PIN code first.");
      return;
    }
    setNearbyBusy(true);
    try {
      const res = await findNearbyServicesApi({
        lat: coords?.lat,
        lng: coords?.lng,
        locationText: manualPlace.trim() || undefined,
        serviceType,
        radiusKm: 20,
      });
      const label = NEARBY_CATEGORIES.find((c) => c.key === serviceType)?.label || serviceType;
      const botMsg: AssistantChatMessage = {
        id: `nearby-${Date.now()}`,
        role: "assistant",
        text: res.needsLocation
          ? res.sourceNote || "Please share your location or enter a place name."
          : res.items.length > 0
          ? `Found ${res.items.length} ${label.toLowerCase()} result${res.items.length === 1 ? "" : "s"} near ${res.resolvedLocation}.`
          : `No ${label.toLowerCase()} listings found within ${res.radiusKm} km of ${res.resolvedLocation}.`,
        language: lang,
        intent: "nearby",
        nearbyResults: res,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, botMsg]);
      setShowNearMe(false);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setNearbyBusy(false);
    }
  };

  if (!isAuthenticated) return null;

  const isOnline = statusQuery.isError ? false : (statusQuery.data?.online ?? true);

  return (
    <>
      {/* Movable Floating Circular AI Button */}
      {(!open || minimized) && (
        <div
          ref={fabRef}
          onPointerDown={handleFabPointerDown}
          data-testid="agrisakhi-fab-wrapper"
          style={fabPos ? { left: `${fabPos.x}px`, top: `${fabPos.y}px` } : undefined}
          className={`fixed z-40 flex flex-col items-center gap-1 touch-none select-none cursor-grab active:cursor-grabbing ${
            fabPos ? "" : "left-2.5 bottom-5 md:bottom-auto md:top-1/2 md:-translate-y-1/2 lg:left-[16.65rem]"
          }`}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={handleOpenAssistant}
                aria-label="Ask AgriSakhi AI Voice Assistant"
                data-testid="agrisakhi-fab"
                className="group relative flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full bg-gradient-to-br from-emerald-600 to-green-700 text-white shadow-lg shadow-emerald-900/25 ring-2 ring-emerald-300/70 transition-transform duration-200 hover:scale-105 hover:shadow-emerald-600/40 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-400"
              >
                <span className="absolute inset-0 rounded-full bg-emerald-400/35 animate-ping" style={{ animationDuration: "2.8s" }} />
                <div className="relative flex flex-col items-center justify-center">
                  <Sprout className="h-5 w-5 transition-transform group-hover:scale-110" />
                  <Mic className="h-3 w-3 -mt-0.5 text-emerald-100" />
                </div>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" className="bg-emerald-950 text-emerald-50 border-emerald-700">
              <p className="font-semibold text-xs">Ask AgriSakhi</p>
              <p className="text-[11px] text-emerald-200">Drag to move · Click to open</p>
            </TooltipContent>
          </Tooltip>
          <button
            type="button"
            onClick={handleOpenAssistant}
            className="rounded-full bg-emerald-900/90 px-2 py-0.5 text-[10px] font-semibold text-white shadow-md backdrop-blur-sm border border-emerald-400/40 hover:bg-emerald-800 transition-colors whitespace-nowrap"
          >
            AgriSakhi
          </button>
        </div>
      )}

      {/* Movable AgriSakhi Chat Panel */}
      {open && !minimized && (
        <section
          ref={panelRef}
          aria-label="AgriSakhi AI Assistant"
          data-testid="agrisakhi-panel"
          style={panelPos ? { left: `${panelPos.x}px`, top: `${panelPos.y}px` } : undefined}
          className={`fixed z-50 flex h-[82dvh] md:h-[min(620px,calc(100dvh-5rem))] w-[min(410px,calc(100vw-1rem))] md:w-[410px] flex-col overflow-hidden rounded-2xl border border-emerald-600/30 bg-card text-card-foreground shadow-2xl animate-in fade-in slide-in-from-bottom-4 duration-200 ${
            panelPos ? "" : "inset-x-2 bottom-2 md:inset-x-auto md:left-4 lg:left-[16.75rem] md:bottom-4"
          }`}
        >
          {/* Draggable Header */}
          <header
            data-testid="agrisakhi-panel-header"
            onPointerDown={handlePanelHeaderPointerDown}
            title="Drag header to move chat window"
            className="shrink-0 touch-none select-none cursor-grab active:cursor-grabbing bg-gradient-to-r from-emerald-700 via-emerald-600 to-green-600 px-3.5 py-3 text-white"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/30">
                  <Bot className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="font-bold text-sm truncate">AgriSakhi</h2>
                    <span className="inline-flex items-center gap-1 rounded-full bg-black/20 px-1.5 py-0.5 text-[10px] font-medium">
                      <span className={`h-1.5 w-1.5 rounded-full ${isOnline ? "bg-lime-300" : "bg-red-400"}`} />
                      {isOnline ? "Online" : "Offline"}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-100 truncate">
                    {statusQuery.data?.aiConfigured
                      ? `Smart AI (${statusQuery.data.provider})`
                      : "Your Smart Farming Companion"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (voice.voiceEnabled) voice.stopSpeaking();
                    voice.setVoiceEnabled(!voice.voiceEnabled);
                  }}
                  title={voice.voiceEnabled ? "Disable auto voice output" : "Enable voice output"}
                  className="rounded-lg p-1.5 hover:bg-white/15 transition-colors"
                  aria-label="Toggle voice output"
                >
                  {voice.voiceEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-emerald-200" />}
                </button>
                <button
                  type="button"
                  onClick={() => setMinimized(true)}
                  title="Minimize"
                  className="rounded-lg p-1.5 hover:bg-white/15 transition-colors"
                  aria-label="Minimize AgriSakhi"
                >
                  <Minimize2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    voice.stopSpeaking();
                    voice.stopListening();
                    setOpen(false);
                  }}
                  title="Close"
                  className="rounded-lg p-1.5 hover:bg-white/15 transition-colors"
                  aria-label="Close AgriSakhi"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Sub-header controls: Language, Near Me shortcut, History Opt-in & Clear */}
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1">
                <select
                  aria-label="Assistant language"
                  value={lang}
                  onChange={(e) => setLang(e.target.value as AssistantLang)}
                  className="h-7 rounded-md bg-white/15 px-2 text-[11px] font-medium text-white border border-white/25 focus:outline-none [&>option]:text-foreground"
                >
                  {ASSISTANT_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setShowNearMe((v) => !v)}
                  className={`inline-flex h-7 items-center gap-1 rounded-md px-2 font-medium transition-colors border ${
                    showNearMe ? "bg-white text-emerald-800 border-white" : "bg-white/15 text-white border-white/25 hover:bg-white/25"
                  }`}
                >
                  <MapPin className="h-3 w-3" />
                  <span>Find Near Me</span>
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleToggleOptIn()}
                  title={historyOptIn ? "History saving ON (click to opt out)" : "History saving OFF (click to enable)"}
                  className={`inline-flex h-7 items-center gap-1 rounded-md px-2 border transition-colors ${
                    historyOptIn ? "bg-white/15 border-white/25 text-white" : "bg-black/20 border-white/15 text-emerald-200"
                  }`}
                >
                  <History className="h-3 w-3" />
                  <span>{historyOptIn ? "History On" : "History Off"}</span>
                </button>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearHistory()}
                    title="Clear conversation history"
                    className="inline-flex h-7 items-center justify-center rounded-md bg-white/15 px-1.5 border border-white/25 hover:bg-red-500/80 transition-colors"
                    aria-label="Clear chat history"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </header>

          {/* Optional Find Near Me Bar */}
          {showNearMe && (
            <div className="shrink-0 border-b border-border bg-emerald-500/5 p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground flex items-center gap-1.5">
                  <Navigation className="h-3.5 w-3.5 text-emerald-600" />
                  Find Agricultural Services Near Me
                </span>
                <button type="button" onClick={() => setShowNearMe(false)} className="text-muted-foreground hover:text-foreground">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" disabled={locating} onClick={requestGpsLocation}>
                  {locating ? <Loader2 className="h-3 w-3 animate-spin" /> : <Crosshair className="h-3 w-3 text-emerald-600" />}
                  {coords ? "GPS Ready ✓" : "Use GPS"}
                </Button>
                <Input
                  value={manualPlace}
                  onChange={(e) => setManualPlace(e.target.value)}
                  placeholder="Or enter village / town / PIN code"
                  className="h-7 flex-1 min-w-[150px] text-xs"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {NEARBY_CATEGORIES.map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    disabled={nearbyBusy}
                    onClick={() => void runNearbyLookup(cat.key)}
                    className="rounded-full border border-emerald-500/30 bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-emerald-600 hover:text-white transition-colors disabled:opacity-50"
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Conversation Scroll Area */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3 bg-muted/20">
            {/* Welcome Card */}
            <div className="rounded-xl rounded-tl-none border border-emerald-500/25 bg-card p-3 shadow-xs space-y-2">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs sm:text-sm text-foreground leading-relaxed">{WELCOME_MESSAGE}</p>
                {voice.ttsSupported && (
                  <button
                    type="button"
                    onClick={() =>
                      voice.speakingId === "welcome"
                        ? voice.stopSpeaking()
                        : voice.speak(WELCOME_MESSAGE, "en", "welcome")
                    }
                    className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-primary"
                    aria-label={voice.speakingId === "welcome" ? "Stop voice" : "Listen to welcome message"}
                  >
                    {voice.speakingId === "welcome" ? <VolumeX className="h-3.5 w-3.5 text-emerald-600" /> : <Volume2 className="h-3.5 w-3.5" />}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSend(q)}
                    className="rounded-full border border-border bg-secondary/70 px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary/50 hover:bg-primary/10 transition-colors text-left"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            {historyQuery.isLoading && (
              <div className="flex justify-center py-4">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
              </div>
            )}

            {messages.map((m) => {
              const isUser = m.role === "user";
              return (
                <div key={m.id} className={`flex flex-col ${isUser ? "items-end" : "items-start"} gap-1.5`}>
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm shadow-xs ${
                      isUser
                        ? "rounded-tr-none bg-emerald-600 text-white"
                        : "rounded-tl-none border border-border bg-card text-foreground"
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words leading-relaxed">{m.text}</p>

                    {/* Voice playback control for AI replies */}
                    {!isUser && voice.ttsSupported && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-border/50 pt-1.5 text-[10px] text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Sparkles className="h-2.5 w-2.5 text-emerald-600" />
                          {m.provider === "extension-engine" ? "Agronomic Guide" : m.provider || "AgriSakhi"}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            voice.speakingId === m.id
                              ? voice.stopSpeaking()
                              : voice.speak(m.speechText || m.text, m.language || lang, m.id)
                          }
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium hover:bg-muted text-foreground"
                        >
                          {voice.speakingId === m.id ? (
                            <>
                              <VolumeX className="h-3 w-3 text-red-500" /> Stop
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3 w-3 text-emerald-600" /> Listen
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Real AgroLink Marketplace Search Cards */}
                  {m.searchResults && (
                    <div className="w-[92%] space-y-2 rounded-xl border border-border bg-card p-2.5 text-xs shadow-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-foreground">
                          AgroLink Results ({m.searchResults.total})
                        </span>
                        <Link
                          to={m.searchResults.marketplaceUrl}
                          onClick={() => setOpen(false)}
                          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                        >
                          Open Page <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                      {m.searchResults.items.length === 0 ? (
                        <p className="text-muted-foreground">No matching records in MongoDB right now.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {m.searchResults.items.map((item) => (
                            <Link
                              key={`${item.type}-${item.id}`}
                              to={m.searchResults!.marketplaceUrl}
                              onClick={() => setOpen(false)}
                              className="flex items-center justify-between gap-2 rounded-lg border border-border/70 p-2 hover:border-primary/50 hover:bg-muted/40 transition-colors"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-foreground truncate">{item.name}</p>
                                <p className="text-[11px] text-muted-foreground truncate">
                                  <Badge variant="outline" className="mr-1.5 text-[9px] py-0 capitalize">{item.type}</Badge>
                                  {item.location || "Regional"}
                                </p>
                              </div>
                              <span className="font-bold text-primary shrink-0">
                                {formatINR(item.price)}/{item.priceUnit}
                              </span>
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Real Nearby Agricultural Services Cards */}
                  {m.nearbyResults && !m.nearbyResults.needsLocation && m.nearbyResults.items.length > 0 && (
                    <div className="w-[92%] space-y-1.5 rounded-xl border border-border bg-card p-2.5 text-xs shadow-xs">
                      <p className="font-semibold text-foreground">
                        Nearby around {m.nearbyResults.resolvedLocation}
                      </p>
                      {m.nearbyResults.items.slice(0, 6).map((place) => (
                        <div key={place.id} className="rounded-lg border border-border/70 p-2 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold text-foreground leading-tight">{place.name}</p>
                            {place.distanceKm != null && (
                              <Badge variant="secondary" className="text-[10px] shrink-0">
                                {place.distanceKm} km
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground capitalize">
                            {place.category} · {place.source}
                          </p>
                          <p className="text-[11px] text-muted-foreground">{place.address}</p>
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {place.phone && (
                              <a href={`tel:${place.phone}`} className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline">
                                <Phone className="h-3 w-3" /> {place.phone}
                              </a>
                            )}
                            {place.googleMapsUrl && (
                              <a
                                href={place.googleMapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                              >
                                <MapPin className="h-3 w-3" /> Directions
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Follow-up suggestions */}
                  {!isUser && m.suggestions && m.suggestions.length > 0 && (
                    <div className="flex flex-wrap gap-1 max-w-[90%]">
                      {m.suggestions.slice(0, 3).map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => handleSend(s)}
                          className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {(chatMutation.isPending || nearbyBusy) && (
              <div className="flex items-start">
                <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-none border border-border bg-card px-3.5 py-2.5 text-xs text-muted-foreground shadow-xs">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-bounce" />
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: "150ms" }} />
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: "300ms" }} />
                  <span className="ml-1">AgriSakhi is thinking...</span>
                </div>
              </div>
            )}

            <div ref={endRef} />
          </div>

          {/* Voice Status / Fallback Notice */}
          {(voice.listening || voice.voiceError || !voice.speechRecognitionSupported) && (
            <div className="shrink-0 border-t border-border bg-muted/40 px-3 py-1.5 text-[11px]">
              {voice.listening ? (
                <p className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                  <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                  <span>Listening ({lang.toUpperCase()}): {voice.interimText || "Speak naturally..."}</span>
                </p>
              ) : voice.voiceError ? (
                <p className="text-amber-700 dark:text-amber-400">{voice.voiceError}</p>
              ) : (
                <p className="text-muted-foreground">Voice input unavailable in this browser — type your question below.</p>
              )}
            </div>
          )}

          {/* Chat Input Footer */}
          <form
            className="shrink-0 flex items-center gap-1.5 border-t border-border bg-card p-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
          >
            <Button
              type="button"
              size="icon"
              variant={voice.listening ? "destructive" : "outline"}
              onClick={handleMicToggle}
              disabled={!voice.speechRecognitionSupported || chatMutation.isPending}
              aria-label={voice.listening ? "Stop voice input" : "Start voice input"}
              title={voice.speechRecognitionSupported ? "Speak to AgriSakhi" : "Voice input unavailable in this browser"}
              className={`h-9 w-9 shrink-0 rounded-full ${voice.listening ? "animate-pulse" : ""}`}
            >
              {voice.listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4 text-emerald-600" />}
            </Button>

            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={2000}
              placeholder="Ask AgriSakhi in English / ಕನ್ನಡ / हिन्दी..."
              aria-label="Message AgriSakhi"
              className="h-9 flex-1 text-xs sm:text-sm"
              disabled={chatMutation.isPending}
            />

            <Button
              type="submit"
              size="icon"
              disabled={!input.trim() || chatMutation.isPending}
              aria-label="Send message"
              className="h-9 w-9 shrink-0 rounded-full bg-emerald-600 hover:bg-emerald-700"
            >
              {chatMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </form>
        </section>
      )}
    </>
  );
};

export default AgriSakhiWidget;
