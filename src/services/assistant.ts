import api from "@/lib/api";
import { unwrap } from "./http";
import type { Listing } from "@/types/api";

export type AssistantLang = "en" | "kn" | "hi" | "te" | "ta";

export interface AssistantStatus {
  online: boolean;
  dbConnected?: boolean;
  assistantName: string;
  aiConfigured: boolean;
  provider: string;
  model: string | null;
  supportedLanguages: AssistantLang[];
  historyOptIn: boolean;
}

export interface AssistantConversation {
  id: string;
  title: string;
  language: AssistantLang;
  messageCount: number;
  lastMessagePreview: string;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface NearbyServiceItem {
  id: string;
  listingId?: string;
  listingType?: string;
  name: string;
  category: string;
  address: string;
  distanceKm: number | null;
  phone: string | null;
  price?: number;
  priceUnit?: string;
  lat: number | null;
  lng: number | null;
  googleMapsUrl: string | null;
  source: string;
}

export interface NearbyPayload {
  needsLocation?: boolean;
  coordinates?: { lat: number; lng: number };
  resolvedLocation?: string | null;
  serviceType: string;
  radiusKm?: number;
  items: NearbyServiceItem[];
  agrolinkCount?: number;
  externalCount?: number;
  externalProvider?: string;
  externalReachable?: boolean;
  sourceNote?: string;
}

export interface SmartSearchPayload {
  total: number;
  marketplaceUrl: string;
  filters: Record<string, unknown>;
  items: Listing[];
}

export interface AssistantChatMessage {
  id: string;
  conversationId?: string | null;
  conversationTitle?: string | null;
  role: "user" | "assistant";
  text: string;
  speechText?: string;
  language: AssistantLang;
  intent: "chat" | "voice" | "search" | "nearby";
  provider?: string;
  model?: string | null;
  aiConfigured?: boolean;
  suggestions?: string[];
  searchResults?: SmartSearchPayload | null;
  nearbyResults?: NearbyPayload | null;
  isError?: boolean;
  errorCode?: string;
  createdAt: string;
}

export interface SessionHistoryTurn {
  role: "user" | "assistant";
  text: string;
}

export const getAssistantStatus = () => unwrap<AssistantStatus>(api.get("/assistant/status"));

export const sendAssistantChat = (payload: {
  message: string;
  language?: AssistantLang;
  conversationId?: string | null;
  newConversation?: boolean;
  sessionHistory?: SessionHistoryTurn[];
  lat?: number;
  lng?: number;
  accuracyMeters?: number;
  locationText?: string;
}) => unwrap<AssistantChatMessage>(api.post("/assistant/chat", payload));

export const sendAssistantVoice = (payload: {
  transcript: string;
  language?: AssistantLang;
  conversationId?: string | null;
  newConversation?: boolean;
  sessionHistory?: SessionHistoryTurn[];
  lat?: number;
  lng?: number;
  accuracyMeters?: number;
  locationText?: string;
}) => unwrap<AssistantChatMessage>(api.post("/assistant/voice", payload));

export const reverseGeocodeApi = (lat: number, lng: number) =>
  unwrap<{
    lat: number;
    lng: number;
    address: string;
    displayName: string;
    locality: string;
    district: string;
    state: string;
    postcode: string;
  }>(api.get("/assistant/reverse-geocode", { params: { lat, lng } }));

export const geocodeAddressApi = (q: string) =>
  unwrap<{ lat: number; lng: number; displayName: string } | null>(api.get("/assistant/geocode", { params: { q } }));

export const transcribeAssistantAudio = (payload: {
  audioBase64: string;
  mimeType: string;
  language?: AssistantLang;
}) => unwrap<{ transcript: string; provider: string; model: string }>(api.post("/assistant/transcribe", payload));

export const listConversationsApi = async () => {
  const res = await api.get("/assistant/conversations");
  return res.data as { success: boolean; historyOptIn: boolean; data: AssistantConversation[] };
};

export const createConversationApi = async (payload?: { title?: string; language?: AssistantLang }) => {
  const res = await api.post("/assistant/conversations", payload || {});
  return res.data as { success: boolean; historyOptIn: boolean; data: AssistantConversation | null };
};

export const getConversationApi = async (id: string) => {
  const res = await api.get(`/assistant/conversations/${encodeURIComponent(id)}`);
  return res.data as {
    success: boolean;
    historyOptIn: boolean;
    data: { conversation: AssistantConversation | null; messages: AssistantChatMessage[] };
  };
};

export const deleteConversationApi = (id: string) =>
  unwrap<{ id: string; deletedMessages: number }>(api.delete(`/assistant/conversations/${encodeURIComponent(id)}`));

export const getAssistantHistory = async (conversationId?: string | null) => {
  const res = await api.get("/assistant/history", {
    params: conversationId ? { conversationId } : undefined,
  });
  return res.data as {
    success: boolean;
    historyOptIn: boolean;
    conversationId?: string | null;
    data: AssistantChatMessage[];
  };
};

export const clearAssistantHistory = () => unwrap<{ deletedCount: number }>(api.delete("/assistant/history"));

export const updateAssistantPreferences = (aiHistoryOptIn: boolean) =>
  unwrap<{ aiHistoryOptIn: boolean }>(api.put("/assistant/preferences", { aiHistoryOptIn }));

export const findNearbyServicesApi = (params: {
  lat?: number;
  lng?: number;
  locationText?: string;
  serviceType?: string;
  radiusKm?: number;
}) => unwrap<NearbyPayload>(api.get("/assistant/nearby", { params }));

export const smartMarketplaceSearchApi = (query: string) =>
  unwrap<SmartSearchPayload>(api.post("/assistant/search", { query }));
