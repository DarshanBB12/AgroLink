const mongoose = require("mongoose");
const AssistantConversation = require("../models/AssistantConversation");
const AssistantMessage = require("../models/AssistantMessage");
const User = require("../models/User");
const ApiError = require("../utils/apiError");
const asyncHandler = require("../utils/asyncHandler");
const { serializeSelf } = require("../utils/serializers");
const aiSvc = require("../services/aiService");
const nearbySvc = require("../services/agrisakhiNearbyService");
const searchSvc = require("../services/smartSearchParser");
const { parseCoords } = require("../utils/geo");

const ALLOWED_LANGS = ["en", "kn", "hi", "te", "ta"];

const detectScriptLanguage = (text, preferred = "en") => {
  if (/[\u0C80-\u0CFF]/.test(text)) return "kn";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  if (/[\u0C00-\u0C7F]/.test(text)) return "te";
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta";
  return ALLOWED_LANGS.includes(preferred) ? preferred : "en";
};

const isNearbyIntent = (text = "") =>
  /(near me|nearby|nearest|shops near|lab near|clinic near|office near|find .* near|directions|soil test.* near|vet.* near|ಹತ್ತಿರ|पास|அருகில்|దగ్గర)/i.test(text);

const isMarketplaceSearchIntent = (text = "") =>
  /(for rent|under\s*₹?\d+|below\s*₹?\d+|between\s*₹?\d+|workers? (available|near)|tractor for rent|organic fertilizer|fertilizer below|seed suitable|equipment owner|irrigation equipment|rent a tractor)/i.test(text) ||
  (/^(find|show|search|get|list|look for)\b/i.test(text.trim()) &&
    /(tractor|harvester|tiller|rotavator|sprayer|equipment|fertilizer|fertiliser|seed|seeds|worker|workers|labour|labor|pump|drone)/i.test(text));

const cleanSpeechText = (text = "") =>
  String(text)
    .replace(/[*_`#>]/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();

const formatConversationTitle = (text = "") => {
  const clean = String(text).replace(/\s+/g, " ").trim();
  if (!clean) return "New Conversation";
  return clean.length > 56 ? `${clean.slice(0, 53)}...` : clean;
};

const serializeMessage = (m) => ({
  id: String(m._id),
  conversationId: m.conversationId ? String(m.conversationId) : null,
  role: m.role,
  text: m.text,
  speechText: cleanSpeechText(m.text),
  language: m.language,
  intent: m.intent,
  suggestions: m.suggestions || [],
  searchResults: m.searchResults || null,
  nearbyResults: m.nearbyResults || null,
  provider: m.provider || "gemini",
  createdAt: m.createdAt,
});

const serializeConversation = (c) => ({
  id: String(c._id),
  title: c.title,
  language: c.language,
  messageCount: c.messageCount || 0,
  lastMessagePreview: c.lastMessagePreview || "",
  lastMessageAt: c.lastMessageAt || c.updatedAt,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

const status = asyncHandler(async (req, res) => {
  const cfg = aiSvc.getProviderConfig();
  res.status(200).json({
    success: true,
    data: {
      online: true,
      dbConnected: mongoose.connection.readyState === 1,
      assistantName: "AgriSakhi",
      aiConfigured: cfg.configured,
      provider: cfg.provider,
      model: cfg.model,
      supportedLanguages: ALLOWED_LANGS,
      historyOptIn: req.user.settings?.aiHistoryOptIn !== false,
    },
  });
});

const handleConversationalMessage = async (req, { intent = "chat" } = {}) => {
  const rawText = String(req.body.message || req.body.transcript || "").trim();
  if (!rawText) throw new ApiError(400, "Message cannot be empty");
  if (rawText.length > 2000) throw new ApiError(400, "Message is too long (max 2000 characters)");

  if (req.body.language && !ALLOWED_LANGS.includes(String(req.body.language).toLowerCase())) {
    throw new ApiError(
      400,
      "Unsupported language. Supported languages: English (en), Kannada (kn), Hindi (hi), Telugu (te), and Tamil (ta)."
    );
  }

  const optIn = req.user.settings?.aiHistoryOptIn !== false;
  let activeConv = null;

  if (optIn) {
    if (req.body.conversationId) {
      activeConv = await AssistantConversation.findOne({
        _id: req.body.conversationId,
        userId: req.user._id,
      });
      if (!activeConv) {
        throw new ApiError(404, "Conversation not found");
      }
    } else if (!req.body.newConversation) {
      activeConv = await AssistantConversation.findOne({ userId: req.user._id }).sort({ lastMessageAt: -1 });
    }
  }

  const baseLang = String(req.body.language || activeConv?.language || req.user.preferredLanguage || "en").toLowerCase();
  const language = detectScriptLanguage(rawText, ALLOWED_LANGS.includes(baseLang) ? baseLang : "en");

  let history = [];
  if (optIn && activeConv) {
    const rows = await AssistantMessage.find({
      userId: req.user._id,
      conversationId: activeConv._id,
    })
      .sort({ createdAt: -1 })
      .limit(12)
      .lean();
    history = rows.reverse();
  } else if (!optIn && Array.isArray(req.body.sessionHistory)) {
    history = req.body.sessionHistory
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string")
      .slice(-12)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 1500) }));
  }

  let searchResultPayload = null;
  let nearbyPayload = null;
  let marketplaceContext = "";
  let nearbyContext = "";
  let resolvedIntent = intent;

  // Detect nearby physical agricultural shops/labs/offices vs AgroLink marketplace queries
  if (
    isNearbyIntent(rawText) &&
    /(shop|store|vet|veterinary|office|kvk|lab|soil test|market|mandi|supplier|centre|center|service|agro|fertilizer|seed|irrigation|ಅಂಗಡಿ|दुकान|केंद्र|கடை|దుకాణం)/i.test(
      rawText
    )
  ) {
    resolvedIntent = "nearby";
    const serviceType = nearbySvc.detectServiceCategory(rawText);
    nearbyPayload = await nearbySvc.findNearbyServices({
      lat: req.body.lat,
      lng: req.body.lng,
      locationText: req.body.locationText,
      serviceType,
      radiusKm: req.body.radiusKm || 20,
      user: req.user,
    });

    if (nearbyPayload.needsLocation) {
      nearbyContext = "NO GPS COORDINATES OR VILLAGE/PIN PROVIDED YET. Politely ask the farmer to allow location permission or type their village/district/PIN code so we can search real nearby places.";
    } else if (nearbyPayload.items.length > 0) {
      nearbyContext = nearbyPayload.items
        .slice(0, 8)
        .map(
          (p) =>
            `- ${p.name} (${p.category}) | Address: ${p.address}${p.distanceKm != null ? ` | Distance: ${p.distanceKm} km` : ""}${p.phone ? ` | Phone: ${p.phone}` : ""} | Source: ${p.source}`
        )
        .join("\n");
    } else {
      nearbyContext = `Search near "${nearbyPayload.resolvedLocation}" (${nearbyPayload.radiusKm} km radius) returned 0 verified agricultural businesses (${nearbyPayload.externalReachable === false ? "external map directory unreachable" : "no map entries listed"}). Inform the farmer honestly without inventing any business.`;
    }
  } else if (isMarketplaceSearchIntent(rawText)) {
    resolvedIntent = "search";
    searchResultPayload = await searchSvc.runSmartMarketplaceSearch(rawText, req.user, {
      lat: req.body.lat,
      lng: req.body.lng,
      locationText: req.body.locationText,
    });

    if (searchResultPayload.items.length > 0) {
      marketplaceContext = searchResultPayload.items
        .map(
          (i) =>
            `- ${i.name} (${i.type}, Price: ₹${i.price}/${i.priceUnit}, Location: ${i.location || "Regional"}, Available: ${i.available ? "Yes" : "Currently unavailable"}${i.distanceKm != null ? `, Distance: ${i.distanceKm} km` : ""})`
        )
        .join("\n");
    } else {
      marketplaceContext = `AgroLink database query for "${rawText}" returned 0 matching listings. Inform the farmer honestly and suggest widening filters or browsing the marketplace.`;
    }
  }

  let locationContext = "";
  const bodyCoords = parseCoords(req.body.lat, req.body.lng);
  const profileCoords =
    req.user?.geo?.coordinates?.length === 2
      ? { lat: req.user.geo.coordinates[1], lng: req.user.geo.coordinates[0] }
      : null;
  const activeCoords = bodyCoords || profileCoords;
  const isAskingOwnLocation = /(where am i|my current location|my location|current location|which place|what city|what village|ನಾನು ಎಲ್ಲಿ|मेरा स्थान)/i.test(
    rawText
  );

  if (activeCoords) {
    let resolvedAddress = req.body.locationText || req.user?.location || "";
    if ((isAskingOwnLocation || !resolvedAddress || bodyCoords) && process.env.NODE_ENV !== "test") {
      const rev = await nearbySvc.reverseGeocodeCoords(activeCoords.lat, activeCoords.lng);
      if (rev?.address) resolvedAddress = rev.address;
    }
    const accuracyNote =
      typeof req.body.accuracyMeters === "number" && req.body.accuracyMeters > 3000
        ? ` (Browser reported coarse Wi-Fi/network accuracy ~${Math.round(req.body.accuracyMeters / 1000)} km; if on a desktop PC, typing a village or PIN code refines this.)`
        : "";
    locationContext = `Coordinates: ${activeCoords.lat.toFixed(5)}, ${activeCoords.lng.toFixed(5)} | Place: ${
      resolvedAddress || "Address lookup unavailable"
    }${accuracyNote}`;
  } else if (req.body.locationText || req.user?.location) {
    locationContext = `Saved/Typed Place: ${req.body.locationText || req.user.location} (No exact GPS coordinates shared yet)`;
  } else if (isAskingOwnLocation) {
    locationContext =
      "NO GPS COORDINATES OR SAVED ADDRESS SHARED YET. Politely tell the farmer you cannot see their location without permission, and ask them to tap 'Use GPS' / 'Detect my current location' or enter their village/PIN code.";
  }

  const aiPromptText =
    resolvedIntent === "nearby" || resolvedIntent === "search"
      ? `${rawText}\n\n[Respond naturally in 2-5 short sentences strictly using only the verified search results in context. Never invent prices, phone numbers, or business names.]`
      : rawText;

  const reply = await aiSvc.generateReply({
    message: aiPromptText,
    language,
    user: req.user,
    history,
    marketplaceContext,
    nearbyContext,
    locationContext,
  });

  const compactSearchResults = searchResultPayload
    ? {
        total: searchResultPayload.total,
        marketplaceUrl: searchResultPayload.marketplaceUrl,
        filters: searchResultPayload.filters,
        items: searchResultPayload.items.slice(0, 6),
      }
    : null;

  let savedUserMsg = null;
  let savedBotMsg = null;

  if (optIn) {
    if (!activeConv) {
      activeConv = await AssistantConversation.create({
        userId: req.user._id,
        title: formatConversationTitle(rawText),
        language,
        retentionConsent: true,
      });
    }

    savedUserMsg = await AssistantMessage.create({
      userId: req.user._id,
      conversationId: activeConv._id,
      role: "user",
      text: rawText,
      language,
      intent: resolvedIntent,
      provider: reply.provider,
    });

    savedBotMsg = await AssistantMessage.create({
      userId: req.user._id,
      conversationId: activeConv._id,
      role: "assistant",
      text: reply.text,
      language,
      intent: resolvedIntent,
      suggestions: reply.suggestions || [],
      searchResults: compactSearchResults,
      nearbyResults: nearbyPayload,
      provider: reply.provider,
    });

    await AssistantConversation.updateOne(
      { _id: activeConv._id, userId: req.user._id },
      {
        $set: {
          language,
          lastMessageAt: new Date(),
          lastMessagePreview: reply.text.slice(0, 180),
        },
        $inc: { messageCount: 2 },
      }
    );
  }

  return {
    id: savedBotMsg ? String(savedBotMsg._id) : `tmp-${Date.now()}`,
    conversationId: activeConv ? String(activeConv._id) : null,
    conversationTitle: activeConv ? activeConv.title : null,
    userMessageId: savedUserMsg ? String(savedUserMsg._id) : null,
    role: "assistant",
    text: reply.text,
    speechText: cleanSpeechText(reply.text),
    language,
    intent: resolvedIntent,
    provider: reply.provider,
    model: reply.model,
    aiConfigured: reply.aiConfigured,
    suggestions: reply.suggestions || [],
    searchResults: compactSearchResults,
    nearbyResults: nearbyPayload,
    createdAt: savedBotMsg?.createdAt || new Date().toISOString(),
  };
};

const chat = asyncHandler(async (req, res) => {
  const result = await handleConversationalMessage(req, { intent: "chat" });
  res.status(200).json({ success: true, data: result });
});

const voice = asyncHandler(async (req, res) => {
  const result = await handleConversationalMessage(req, { intent: "voice" });
  res.status(200).json({ success: true, data: result });
});

const listConversations = asyncHandler(async (req, res) => {
  const optIn = req.user.settings?.aiHistoryOptIn !== false;
  if (!optIn) {
    return res.status(200).json({ success: true, historyOptIn: false, data: [] });
  }
  const conversations = await AssistantConversation.find({ userId: req.user._id })
    .sort({ lastMessageAt: -1 })
    .limit(30)
    .lean();
  res.status(200).json({
    success: true,
    historyOptIn: true,
    data: conversations.map(serializeConversation),
  });
});

const createConversation = asyncHandler(async (req, res) => {
  const optIn = req.user.settings?.aiHistoryOptIn !== false;
  if (!optIn) {
    return res.status(200).json({
      success: true,
      historyOptIn: false,
      data: null,
      message: "History saving is disabled; temporary session ready.",
    });
  }
  const language = ALLOWED_LANGS.includes(req.body.language) ? req.body.language : req.user.preferredLanguage || "en";
  const conv = await AssistantConversation.create({
    userId: req.user._id,
    title: formatConversationTitle(req.body.title || "New Conversation"),
    language: ALLOWED_LANGS.includes(language) ? language : "en",
    retentionConsent: true,
  });
  res.status(201).json({
    success: true,
    historyOptIn: true,
    data: serializeConversation(conv),
  });
});

const getConversation = asyncHandler(async (req, res) => {
  const optIn = req.user.settings?.aiHistoryOptIn !== false;
  if (!optIn) {
    return res.status(200).json({ success: true, historyOptIn: false, data: { conversation: null, messages: [] } });
  }
  const conv = await AssistantConversation.findOne({ _id: req.params.id, userId: req.user._id }).lean();
  if (!conv) {
    throw new ApiError(404, "Conversation not found");
  }
  const messages = await AssistantMessage.find({ userId: req.user._id, conversationId: conv._id })
    .sort({ createdAt: 1 })
    .limit(100)
    .lean();
  res.status(200).json({
    success: true,
    historyOptIn: true,
    data: {
      conversation: serializeConversation(conv),
      messages: messages.map(serializeMessage),
    },
  });
});

const deleteConversation = asyncHandler(async (req, res) => {
  const conv = await AssistantConversation.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!conv) {
    throw new ApiError(404, "Conversation not found");
  }
  const deleted = await AssistantMessage.deleteMany({ userId: req.user._id, conversationId: conv._id });
  res.status(200).json({
    success: true,
    message: "Conversation deleted",
    data: { id: String(conv._id), deletedMessages: deleted.deletedCount },
  });
});

const getHistory = asyncHandler(async (req, res) => {
  const optIn = req.user.settings?.aiHistoryOptIn !== false;
  if (!optIn) {
    return res.status(200).json({ success: true, historyOptIn: false, conversationId: null, data: [] });
  }

  let conv = null;
  if (req.query.conversationId && mongoose.Types.ObjectId.isValid(String(req.query.conversationId))) {
    conv = await AssistantConversation.findOne({ _id: req.query.conversationId, userId: req.user._id }).lean();
  } else {
    conv = await AssistantConversation.findOne({ userId: req.user._id }).sort({ lastMessageAt: -1 }).lean();
  }

  const filter = conv
    ? { userId: req.user._id, conversationId: conv._id }
    : { userId: req.user._id };

  const rows = await AssistantMessage.find(filter).sort({ createdAt: 1 }).limit(60).lean();

  res.status(200).json({
    success: true,
    historyOptIn: true,
    conversationId: conv ? String(conv._id) : null,
    data: rows.map(serializeMessage),
  });
});

const clearHistory = asyncHandler(async (req, res) => {
  const [deletedMsgs, deletedConvs] = await Promise.all([
    AssistantMessage.deleteMany({ userId: req.user._id }),
    AssistantConversation.deleteMany({ userId: req.user._id }),
  ]);
  res.status(200).json({
    success: true,
    message: "AgriSakhi conversation history cleared",
    data: { deletedCount: deletedMsgs.deletedCount, deletedConversations: deletedConvs.deletedCount },
  });
});

const updatePreferences = asyncHandler(async (req, res) => {
  if (typeof req.body.aiHistoryOptIn !== "boolean") {
    throw new ApiError(400, "aiHistoryOptIn must be true or false");
  }
  const user = await User.findByIdAndUpdate(
    req.user._id,
    { $set: { "settings.aiHistoryOptIn": req.body.aiHistoryOptIn } },
    { new: true }
  );
  res.status(200).json({
    success: true,
    message: "Assistant preferences updated",
    data: { aiHistoryOptIn: req.body.aiHistoryOptIn, user: serializeSelf(user) },
  });
});

const nearby = asyncHandler(async (req, res) => {
  const payload = await nearbySvc.findNearbyServices({
    lat: req.query.lat,
    lng: req.query.lng,
    locationText: req.query.locationText,
    serviceType: req.query.serviceType || "all",
    radiusKm: req.query.radiusKm || 20,
    user: req.user,
  });
  res.status(200).json({ success: true, data: payload });
});

const smartSearch = asyncHandler(async (req, res) => {
  const q = String(req.body.query || "").trim();
  if (!q) throw new ApiError(400, "Search query is required");
  const result = await searchSvc.runSmartMarketplaceSearch(q, req.user, {
    lat: req.body.lat,
    lng: req.body.lng,
    locationText: req.body.locationText,
  });
  res.status(200).json({ success: true, data: result });
});

const transcribe = asyncHandler(async (req, res) => {
  const reqLang = String(req.body.language || req.user.preferredLanguage || "en").toLowerCase();
  const language = ALLOWED_LANGS.includes(reqLang) ? reqLang : "en";
  const result = await aiSvc.transcribeAudio({
    audioBase64: req.body.audioBase64,
    mimeType: req.body.mimeType,
    language,
  });
  res.status(200).json({ success: true, data: result });
});

const reverseGeocode = asyncHandler(async (req, res) => {
  const coords = parseCoords(req.query.lat, req.query.lng);
  if (!coords) throw new ApiError(400, "Valid lat and lng query parameters are required");
  const result = await nearbySvc.reverseGeocodeCoords(coords.lat, coords.lng);
  res.status(200).json({
    success: true,
    data: result || {
      lat: coords.lat,
      lng: coords.lng,
      address: `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`,
      displayName: "",
      locality: "",
      district: "",
      state: "",
      postcode: "",
    },
  });
});

const geocode = asyncHandler(async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (!q) throw new ApiError(400, "Query q is required");
  const result = await nearbySvc.geocodeLocation(q);
  res.status(200).json({ success: true, data: result });
});

module.exports = {
  status,
  chat,
  voice,
  transcribe,
  reverseGeocode,
  geocode,
  listConversations,
  createConversation,
  getConversation,
  deleteConversation,
  getHistory,
  clearHistory,
  updatePreferences,
  nearby,
  smartSearch,
};
