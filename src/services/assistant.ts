import api from "@/lib/api";
import { unwrap } from "./http";
import type { Listing } from "@/types/api";

export type AssistantLang = "en" | "kn" | "hi" | "te" | "ta" | "ml";

export interface AssistantStatus {
  online: boolean;
  assistantName: string;
  aiConfigured: boolean;
  provider: string;
  model: string;
  supportedLanguages: AssistantLang[];
  historyOptIn: boolean;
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
  role: "user" | "assistant";
  text: string;
  speechText?: string;
  language: AssistantLang;
  intent: "chat" | "voice" | "search" | "nearby";
  provider?: string;
  aiConfigured?: boolean;
  suggestions?: string[];
  searchResults?: SmartSearchPayload | null;
  nearbyResults?: NearbyPayload | null;
  createdAt: string;
}

export const getAssistantStatus = () => unwrap<AssistantStatus>(api.get("/assistant/status"));

export const sendAssistantChat = (payload: {
  message: string;
  language?: AssistantLang;
  lat?: number;
  lng?: number;
  locationText?: string;
}) => unwrap<AssistantChatMessage>(api.post("/assistant/chat", payload));

export const sendAssistantVoice = (payload: {
  transcript: string;
  language?: AssistantLang;
  lat?: number;
  lng?: number;
  locationText?: string;
}) => unwrap<AssistantChatMessage>(api.post("/assistant/voice", payload));

export const getAssistantHistory = async () => {
  const res = await api.get("/assistant/history");
  return res.data as { success: boolean; historyOptIn: boolean; data: AssistantChatMessage[] };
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
