import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Bot,
  Crosshair,
  ExternalLink,
  History,
  Loader2,
  MapPin,
  MessageSquarePlus,
  MessagesSquare,
  Mic,
  MicOff,
  Minimize2,
  Navigation,
  Phone,
  RotateCcw,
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
import { useGeolocation } from "@/hooks/useGeolocation";
import { useVoiceAssistant } from "@/hooks/useVoiceAssistant";
import { getErrorMessage } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { syncUserGpsLocation, syncUserManualLocation } from "@/services/locationSync";
import {
  clearAssistantHistory,
  deleteConversationApi,
  findNearbyServicesApi,
  getAssistantHistory,
  getAssistantStatus,
  getConversationApi,
  listConversationsApi,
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
  "Namaskara! I'm AgriSakhi, your smart farming companion. Ask me anything about crops, soil, fertilizers, irrigation, equipment, workers, or nearby agricultural services.";

const SUGGESTED_QUESTIONS = [
  "Which crop is suitable for my land?",
  "How can I improve soil fertility?",
  "Find fertilizer shops near me.",
  "Find a tractor for rent.",
  "Explain drip irrigation.",
  "How can I control pests?",
];

const NEARBY_CATEGORIES = [
  { key: "fertilizer", label: "Fertilizer Shops" },
  { key: "seed", label: "Seed Shops" },
  { key: "tractor", label: "Tractor Rentals" },
  { key: "equipment", label: "Equipment Rentals" },
  { key: "worker", label: "Agro Labour" },
  { key: "irrigation", label: "Irrigation Suppliers" },
  { key: "veterinary", label: "Veterinary" },
  { key: "office", label: "Agri Offices / KVK" },
  { key: "soil_lab", label: "Soil Labs" },
  { key: "market", label: "Markets / Mandi" },
];

export const AgriSakhiWidget = () => {
  const { user, isAuthenticated, setUserFromServer } = useAuth();
  const { lang: appLang } = useLanguage();
  const qc = useQueryClient();
  const { locate: geoLocate } = useGeolocation();

  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [lang, setLang] = useState<AssistantLang>((appLang as AssistantLang) || "en");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<AssistantChatMessage[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [isStartingNewChat, setIsStartingNewChat] = useState(false);
  const [showConversations, setShowConversations] = useState(false);
  const [showNearMe, setShowNearMe] = useState(false);
  const [manualPlace, setManualPlace] = useState("");
  const [inlinePlace, setInlinePlace] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(() =>
    user?.coordinates ? { lat: user.coordinates.lat, lng: user.coordinates.lng } : null
  );
  const [accuracyMeters, setAccuracyMeters] = useState<number | undefined>(undefined);
  const [locating, setLocating] = useState(false);
  const [nearbyBusy, setNearbyBusy] = useState(false);
  const [browserOnline, setBrowserOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );
  const lastFailedPromptRef = useRef<{ text: string; viaVoice: boolean } | null>(null);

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

  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    if (["en", "kn", "hi", "te", "ta"].includes(appLang)) {
      setLang(appLang as AssistantLang);
    }
  }, [appLang]);

  useEffect(() => {
    if (user?.coordinates) {
      setCoords({ lat: user.coordinates.lat, lng: user.coordinates.lng });
    } else {
      setCoords(null);
    }
  }, [user?.coordinates]);

  const statusQuery = useQuery({
    queryKey: ["agrisakhi-status"],
    queryFn: getAssistantStatus,
    enabled: Boolean(isAuthenticated && open),
    retry: 1,
    staleTime: 30_000,
  });

  const voice = useVoiceAssistant(lang, statusQuery.data?.aiConfigured ?? true);

  const historyQuery = useQuery({
    queryKey: ["agrisakhi-history", activeConversationId],
    queryFn: () => getAssistantHistory(activeConversationId),
    enabled: Boolean(isAuthenticated && open && !isStartingNewChat),
    retry: false,
  });

  const conversationsQuery = useQuery({
    queryKey: ["agrisakhi-conversations"],
    queryFn: listConversationsApi,
    enabled: Boolean(isAuthenticated && open),
    retry: false,
  });

  useEffect(() => {
    if (isStartingNewChat) return;
    if (historyQuery.data?.data) {
      setMessages(historyQuery.data.data);
      if (historyQuery.data.conversationId && !activeConversationId) {
        setActiveConversationId(historyQuery.data.conversationId);
      }
    }
  }, [historyQuery.data, isStartingNewChat, activeConversationId]);

  useEffect(() => {
    if (open && !minimized) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open, minimized]);

  const historyOptIn =
    statusQuery.data?.historyOptIn ??
    historyQuery.data?.historyOptIn ??
    user?.settings?.aiHistoryOptIn !== false;

  const formatAssistantError = (err: unknown): { message: string; code?: string } => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return {
        code: "OFFLINE",
        message: "Internet connection unavailable. Please reconnect and tap Retry.",
      };
    }
    if (axios.isAxiosError(err)) {
      const status = err.response?.status;
      const data = err.response?.data as { message?: string; code?: string } | undefined;
      if (status === 401) {
        return { code: "SESSION_EXPIRED", message: "Your session has expired. Please log in again." };
      }
      if (!err.response) {
        return { code: "NETWORK_ERROR", message: "Unable to reach AgroLink server right now. Please try again." };
      }
      if (data?.message) {
        return { code: data.code, message: data.message };
      }
    }
    return {
      code: "UNKNOWN",
      message: getErrorMessage(err, "AgriSakhi could not respond right now. Please try again."),
    };
  };

  const chatMutation = useMutation({
    mutationFn: async ({
      text,
      viaVoice,
      overrideCoords,
      overrideLocationText,
    }: {
      text: string;
      viaVoice?: boolean;
      overrideCoords?: { lat: number; lng: number } | null;
      overrideLocationText?: string;
    }) => {
      const useCoords = overrideCoords || coords;
      const sessionHistory = !historyOptIn
        ? messages
            .filter((m) => !m.isError)
            .slice(-10)
            .map((m) => ({ role: m.role, text: m.text }))
        : undefined;

      const payload = {
        language: lang,
        conversationId: isStartingNewChat ? undefined : activeConversationId,
        newConversation: isStartingNewChat,
        sessionHistory,
        lat: useCoords?.lat,
        lng: useCoords?.lng,
        accuracyMeters,
        locationText: (overrideLocationText ?? manualPlace).trim() || undefined,
      };
      return viaVoice
        ? sendAssistantVoice({ transcript: text, ...payload })
        : sendAssistantChat({ message: text, ...payload });
    },
    onSuccess: (reply, vars) => {
      lastFailedPromptRef.current = null;
      setIsStartingNewChat(false);
      if (reply.conversationId) {
        setActiveConversationId(reply.conversationId);
      }
      setMessages((prev) => [...prev.filter((m) => !m.isError), reply]);
      if ((vars.viaVoice || voice.voiceEnabled) && voice.ttsSupported) {
        const spoken = reply.speechText || reply.text;
        voice.speak(spoken, reply.language || lang, reply.id);
      }
      void qc.invalidateQueries({ queryKey: ["agrisakhi-conversations"] });
    },
    onError: (err, vars) => {
      lastFailedPromptRef.current = { text: vars.text, viaVoice: Boolean(vars.viaVoice) };
      const parsed = formatAssistantError(err);
      const errBubble: AssistantChatMessage = {
        id: `err-${Date.now()}`,
        role: "assistant",
        text: parsed.message,
        language: lang,
        intent: vars.viaVoice ? "voice" : "chat",
        isError: true,
        errorCode: parsed.code,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, errBubble]);
      toast.error(parsed.message);
    },
  });

  const handleSend = (overrideText?: string, viaVoice = false) => {
    const text = (overrideText ?? input).trim();
    if (!text) {
      toast.error("Please enter or speak a farming question.");
      return;
    }
    if (chatMutation.isPending) return;
    if (!overrideText) setInput("");

    if (!browserOnline) {
      lastFailedPromptRef.current = { text, viaVoice };
      setMessages((prev) => [
        ...prev,
        {
          id: `local-${Date.now()}`,
          role: "user",
          text,
          language: lang,
          intent: viaVoice ? "voice" : "chat",
          createdAt: new Date().toISOString(),
        },
        {
          id: `err-${Date.now() + 1}`,
          role: "assistant",
          text: "No internet connection detected. Reconnect and tap Retry.",
          language: lang,
          intent: viaVoice ? "voice" : "chat",
          isError: true,
          errorCode: "OFFLINE",
          createdAt: new Date().toISOString(),
        },
      ]);
      return;
    }

    const userBubble: AssistantChatMessage = {
      id: `local-${Date.now()}`,
      role: "user",
      text,
      language: lang,
      intent: viaVoice ? "voice" : "chat",
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev.filter((m) => !m.isError), userBubble]);
    chatMutation.mutate({ text, viaVoice });
  };

  const handleRetryLast = () => {
    const failed = lastFailedPromptRef.current;
    if (!failed || chatMutation.isPending) return;
    setMessages((prev) => prev.filter((m) => !m.isError));
    chatMutation.mutate({ text: failed.text, viaVoice: failed.viaVoice });
  };

  const handleNewConversation = () => {
    voice.stopSpeaking();
    setActiveConversationId(null);
    setIsStartingNewChat(true);
    setShowConversations(false);
    setMessages([]);
    lastFailedPromptRef.current = null;
  };

  const handleSelectConversation = async (id: string) => {
    try {
      voice.stopSpeaking();
      const res = await getConversationApi(id);
      setIsStartingNewChat(false);
      setActiveConversationId(id);
      setMessages(res.data.messages || []);
      if (res.data.conversation?.language) {
        setLang(res.data.conversation.language);
      }
      setShowConversations(false);
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not load conversation."));
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await deleteConversationApi(id);
      if (activeConversationId === id) {
        setActiveConversationId(null);
        setMessages([]);
      }
      void qc.invalidateQueries({ queryKey: ["agrisakhi-conversations"] });
      void qc.invalidateQueries({ queryKey: ["agrisakhi-history"] });
      toast.success("Conversation deleted");
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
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
      setActiveConversationId(null);
      setIsStartingNewChat(false);
      void qc.invalidateQueries({ queryKey: ["agrisakhi-history"] });
      void qc.invalidateQueries({ queryKey: ["agrisakhi-conversations"] });
      toast.success("AgriSakhi conversation history cleared");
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
      void qc.invalidateQueries({ queryKey: ["agrisakhi-conversations"] });
      toast.success(next ? "Chat history saving enabled" : "Chat history saving disabled");
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  const requestGpsLocation = async (onResolved?: (nextCoords: { lat: number; lng: number }) => void) => {
    setLocating(true);
    try {
      const pos = await geoLocate();
      if (!pos) {
        toast.error("Location permission denied or unavailable. Enter your village, town, district, or PIN code.");
        return;
      }
      const next = { lat: pos.lat, lng: pos.lng };
      setCoords(next);
      setAccuracyMeters(Math.round(pos.accuracy));
      const { resolvedAddress } = await syncUserGpsLocation({
        lat: pos.lat,
        lng: pos.lng,
        qc,
        setUserFromServer,
      });
      if (resolvedAddress) {
        setManualPlace(resolvedAddress);
      }
      if (pos.accuracy > 3000) {
        toast.info(
          `Detected network location (${resolvedAddress || "coords updated"}, ~${Math.round(pos.accuracy / 1000)} km accuracy). Enter a village/PIN to refine.`
        );
      } else {
        toast.success(resolvedAddress ? `Location synced: ${resolvedAddress}` : "Location synced across AgroLink");
      }
      onResolved?.(next);
    } catch {
      toast.error("Could not save GPS location. Please enter your village or PIN code.");
    } finally {
      setLocating(false);
    }
  };

  const runNearbyLookup = async (
    serviceType: string,
    overrideCoords?: { lat: number; lng: number } | null,
    overridePlace?: string
  ) => {
    const useCoords = overrideCoords || coords;
    const placeQuery = (overridePlace ?? manualPlace).trim();
    if (!useCoords && !placeQuery && !user?.coordinates) {
      toast.error("Share GPS location or enter a village/town/PIN code first.");
      return;
    }
    setNearbyBusy(true);
    try {
      const res = await findNearbyServicesApi({
        lat: useCoords?.lat,
        lng: useCoords?.lng,
        locationText: placeQuery || undefined,
        serviceType,
        radiusKm: 20,
      });
      const label = NEARBY_CATEGORIES.find((c) => c.key === serviceType)?.label || serviceType;
      const botMsg: AssistantChatMessage = {
        id: `nearby-${Date.now()}`,
        role: "assistant",
        text: res.needsLocation
          ? res.sourceNote || "Please share your location or enter a village/PIN code."
          : res.items.length > 0
          ? `Found ${res.items.length} ${label.toLowerCase()} result${res.items.length === 1 ? "" : "s"} near ${res.resolvedLocation}.`
          : res.externalReachable === false
          ? `Could not reach external map services right now and no AgroLink ${label.toLowerCase()} matched within ${res.radiusKm} km of ${res.resolvedLocation}.`
          : `No ${label.toLowerCase()} found within ${res.radiusKm} km of ${res.resolvedLocation}. Try a nearby town or expand your search.`,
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

  const isBackendReachable = browserOnline && !statusQuery.isError && (statusQuery.data?.online ?? true);
  const isAiReady = Boolean(isBackendReachable && statusQuery.data?.aiConfigured);
  const conversations = conversationsQuery.data?.data || [];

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
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          !isBackendReachable ? "bg-red-400" : isAiReady ? "bg-lime-300" : "bg-amber-300"
                        }`}
                      />
                      {!isBackendReachable ? "Offline" : isAiReady ? "Online" : "AI Disconnected"}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-100 truncate">
                    {!isBackendReachable
                      ? "Check internet or server connection"
                      : isAiReady
                      ? `Connected · ${statusQuery.data?.provider}${statusQuery.data?.model ? ` (${statusQuery.data.model})` : ""}`
                      : "Configure AI provider key on backend"}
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
                  title={voice.voiceEnabled ? "Mute auto voice output" : "Unmute voice output"}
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

            {/* Sub-header controls: Language, New Chat, Chats, Near Me, History Opt-in & Clear */}
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-1">
                <select
                  aria-label="Assistant language"
                  value={lang}
                  onChange={(e) => setLang(e.target.value as AssistantLang)}
                  className="h-7 rounded-md bg-white/15 px-1.5 text-[11px] font-medium text-white border border-white/25 focus:outline-none [&>option]:text-foreground"
                >
                  {ASSISTANT_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  data-testid="agrisakhi-new-chat"
                  onClick={handleNewConversation}
                  title="Start a new conversation"
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-white/15 px-2 font-medium text-white border border-white/25 hover:bg-white/25 transition-colors"
                >
                  <MessageSquarePlus className="h-3 w-3" />
                  <span>New</span>
                </button>

                {historyOptIn && (
                  <button
                    type="button"
                    onClick={() => setShowConversations((v) => !v)}
                    title="Browse saved conversations"
                    className={`inline-flex h-7 items-center gap-1 rounded-md px-2 font-medium transition-colors border ${
                      showConversations
                        ? "bg-white text-emerald-800 border-white"
                        : "bg-white/15 text-white border-white/25 hover:bg-white/25"
                    }`}
                  >
                    <MessagesSquare className="h-3 w-3" />
                    <span>Chats{conversations.length > 0 ? ` (${conversations.length})` : ""}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowNearMe((v) => !v)}
                  className={`inline-flex h-7 items-center gap-1 rounded-md px-2 font-medium transition-colors border ${
                    showNearMe ? "bg-white text-emerald-800 border-white" : "bg-white/15 text-white border-white/25 hover:bg-white/25"
                  }`}
                >
                  <MapPin className="h-3 w-3" />
                  <span>Near Me</span>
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
                  <span>{historyOptIn ? "Save On" : "Save Off"}</span>
                </button>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearHistory()}
                    title="Delete all conversation history"
                    className="inline-flex h-7 items-center justify-center rounded-md bg-white/15 px-1.5 border border-white/25 hover:bg-red-500/80 transition-colors"
                    aria-label="Clear chat history"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </header>

          {/* Saved Conversations Drawer */}
          {showConversations && (
            <div className="shrink-0 max-h-48 overflow-y-auto border-b border-border bg-muted/40 p-2.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between px-1">
                <span className="font-semibold text-foreground">Your Saved Conversations</span>
                <button type="button" onClick={() => setShowConversations(false)} className="text-muted-foreground hover:text-foreground">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {conversations.length === 0 ? (
                <p className="px-1 py-2 text-muted-foreground">No saved conversations yet.</p>
              ) : (
                conversations.map((conv) => (
                  <div
                    key={conv.id}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                      activeConversationId === conv.id && !isStartingNewChat
                        ? "border-emerald-500 bg-emerald-500/10"
                        : "border-border bg-card"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleSelectConversation(conv.id)}
                      className="flex-1 text-left min-w-0"
                    >
                      <p className="font-medium text-foreground truncate">{conv.title}</p>
                      <p className="text-[10px] text-muted-foreground truncate">
                        {conv.language.toUpperCase()} · {conv.messageCount} msgs
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteConversation(conv.id)}
                      aria-label={`Delete conversation ${conv.title}`}
                      className="shrink-0 rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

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
                <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" disabled={locating} onClick={() => requestGpsLocation()}>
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

            {historyQuery.isLoading && !isStartingNewChat && (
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
                        : m.isError
                        ? "rounded-tl-none border border-destructive/40 bg-destructive/10 text-foreground"
                        : "rounded-tl-none border border-border bg-card text-foreground"
                    }`}
                  >
                    {m.isError ? (
                      <div className="space-y-2">
                        <p className="flex items-start gap-1.5 text-destructive font-medium leading-relaxed">
                          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>{m.text}</span>
                        </p>
                        {lastFailedPromptRef.current && m.errorCode !== "SESSION_EXPIRED" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={handleRetryLast}
                            className="h-7 gap-1 text-[11px]"
                          >
                            <RotateCcw className="h-3 w-3" /> Retry
                          </Button>
                        )}
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap break-words leading-relaxed">{m.text}</p>
                    )}

                    {/* Voice playback control for AI replies */}
                    {!isUser && !m.isError && voice.ttsSupported && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-border/50 pt-1.5 text-[10px] text-muted-foreground">
                        <span className="flex items-center gap-1 capitalize">
                          <Sparkles className="h-2.5 w-2.5 text-emerald-600" />
                          {m.provider || "AgriSakhi"}
                        </span>
                        <div className="flex items-center gap-1">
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
                          {voice.speakingId !== m.id && (
                            <button
                              type="button"
                              onClick={() => voice.speak(m.speechText || m.text, m.language || lang, m.id)}
                              title="Replay audio"
                              aria-label="Replay response"
                              className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-medium hover:bg-muted text-foreground"
                            >
                              <RotateCcw className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Inline Location Consent / PIN Code Fallback for Nearby Searches */}
                  {m.nearbyResults?.needsLocation && (
                    <div className="w-[92%] rounded-xl border border-emerald-500/30 bg-card p-2.5 text-xs shadow-xs space-y-2">
                      <p className="font-medium text-foreground">Share location to search real nearby agricultural shops:</p>
                      <Button
                        type="button"
                        size="sm"
                        disabled={locating || nearbyBusy}
                        onClick={() =>
                          requestGpsLocation((nextCoords) => {
                            void runNearbyLookup(m.nearbyResults?.serviceType || "all", nextCoords);
                          })
                        }
                        className="h-7 w-full gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-xs"
                      >
                        {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Crosshair className="h-3.5 w-3.5" />}
                        Allow GPS Location & Search
                      </Button>
                      <div className="flex gap-1.5">
                        <Input
                          value={inlinePlace}
                          onChange={(e) => setInlinePlace(e.target.value)}
                          placeholder="Or enter village, town or PIN code"
                          className="h-7 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!inlinePlace.trim() || nearbyBusy}
                          onClick={async () => {
                            const place = inlinePlace.trim();
                            setManualPlace(place);
                            try {
                              await syncUserManualLocation({ address: place, qc, setUserFromServer });
                            } catch {
                              // Continue local lookup even if profile update fails
                            }
                            void runNearbyLookup(m.nearbyResults?.serviceType || "all", null, place);
                          }}
                          className="h-7 text-xs shrink-0"
                        >
                          Search
                        </Button>
                      </div>
                    </div>
                  )}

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
                          Browse All <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                      {m.searchResults.items.length === 0 ? (
                        <p className="text-muted-foreground">No matching listings found in AgroLink right now.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {m.searchResults.items.map((item) => (
                            <div
                              key={`${item.type}-${item.id}`}
                              className="rounded-lg border border-border/70 p-2 space-y-1.5 hover:border-primary/40 transition-colors"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-medium text-foreground truncate">{item.name}</p>
                                  <p className="text-[11px] text-muted-foreground truncate">
                                    <Badge variant="outline" className="mr-1.5 text-[9px] py-0 capitalize">{item.type}</Badge>
                                    {item.location || "Regional"}
                                    {item.distanceKm != null ? ` · ${item.distanceKm} km` : ""}
                                  </p>
                                </div>
                                <span className="font-bold text-primary shrink-0">
                                  {formatINR(item.price)}/{item.priceUnit}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <Badge
                                  variant={item.available ? "secondary" : "outline"}
                                  className={`text-[10px] py-0 ${item.available ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : ""}`}
                                >
                                  {item.available ? "Available" : "Unavailable"}
                                </Badge>
                                <div className="flex items-center gap-2 text-[11px] font-medium">
                                  <Link
                                    to={m.searchResults!.marketplaceUrl}
                                    onClick={() => setOpen(false)}
                                    className="text-muted-foreground hover:text-foreground hover:underline"
                                  >
                                    View Details
                                  </Link>
                                  <Link
                                    to={m.searchResults!.marketplaceUrl}
                                    onClick={() => setOpen(false)}
                                    className="text-emerald-700 dark:text-emerald-400 hover:underline"
                                  >
                                    {item.type === "equipment" || item.type === "worker" ? "Book Now" : "Buy Now"}
                                  </Link>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Real Nearby Agricultural Services Cards */}
                  {m.nearbyResults && !m.nearbyResults.needsLocation && (
                    <div className="w-[92%] space-y-1.5 rounded-xl border border-border bg-card p-2.5 text-xs shadow-xs">
                      <p className="font-semibold text-foreground">
                        Nearby around {m.nearbyResults.resolvedLocation}
                      </p>
                      {m.nearbyResults.items.length === 0 ? (
                        <p className="text-muted-foreground">
                          No agricultural shops or services found within {m.nearbyResults.radiusKm || 20} km.
                        </p>
                      ) : (
                        m.nearbyResults.items.slice(0, 6).map((place) => (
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
                        ))
                      )}
                    </div>
                  )}

                  {/* Follow-up suggestions */}
                  {!isUser && !m.isError && m.suggestions && m.suggestions.length > 0 && (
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

          {/* Voice Recording / Processing / Playback / Fallback Status Bar */}
          {(voice.listening || voice.processingVoice || voice.speakingId || voice.voiceError || voice.ttsNotice || !voice.voiceInputSupported) && (
            <div className="shrink-0 border-t border-border bg-muted/40 px-3 py-1.5 text-[11px] space-y-0.5">
              {voice.listening ? (
                <div className="flex items-center justify-between gap-2 text-emerald-700 dark:text-emerald-400 font-medium">
                  <p className="flex items-center gap-1.5 truncate">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-red-500 animate-pulse" />
                    <span className="truncate">
                      Recording ({lang.toUpperCase()} · {voice.recordingSeconds}s): {voice.interimText || "Speak clearly, tap Stop when done..."}
                    </span>
                  </p>
                  <button type="button" onClick={voice.stopListening} className="shrink-0 font-semibold underline">
                    Stop & Send
                  </button>
                </div>
              ) : voice.processingVoice ? (
                <p className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Recognizing speech ({lang.toUpperCase()})...</span>
                </p>
              ) : voice.speakingId ? (
                <div className="flex items-center justify-between gap-2 text-emerald-700 dark:text-emerald-400 font-medium">
                  <span>Speaking answer aloud...</span>
                  <button type="button" onClick={voice.stopSpeaking} className="underline">
                    Stop audio
                  </button>
                </div>
              ) : null}
              {voice.voiceError && <p className="text-amber-700 dark:text-amber-400">{voice.voiceError}</p>}
              {!voice.voiceInputSupported && !voice.voiceError && (
                <p className="text-muted-foreground">Voice input unavailable in this browser — type your question below.</p>
              )}
              {voice.ttsNotice && !voice.voiceError && (
                <p className="text-muted-foreground">{voice.ttsNotice}</p>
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
              disabled={!voice.voiceInputSupported || voice.processingVoice || chatMutation.isPending}
              aria-label={voice.listening ? "Stop voice input" : "Start voice input"}
              title={voice.voiceInputSupported ? "Speak to AgriSakhi" : "Voice input unavailable in this browser"}
              className={`h-9 w-9 shrink-0 rounded-full ${voice.listening ? "animate-pulse" : ""}`}
            >
              {voice.processingVoice ? (
                <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
              ) : voice.listening ? (
                <MicOff className="h-4 w-4" />
              ) : (
                <Mic className="h-4 w-4 text-emerald-600" />
              )}
            </Button>

            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={2000}
              placeholder="Ask AgriSakhi in English / ಕನ್ನಡ / हिन्दी..."
              aria-label="Message AgriSakhi"
              className="h-9 flex-1 text-xs sm:text-sm"
              disabled={chatMutation.isPending || voice.processingVoice}
            />

            <Button
              type="submit"
              size="icon"
              disabled={!input.trim() || chatMutation.isPending || voice.processingVoice}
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
