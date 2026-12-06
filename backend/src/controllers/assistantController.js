const AssistantMessage = require("../models/AssistantMessage");
const User = require("../models/User");
const ApiError = require("../utils/apiError");
const asyncHandler = require("../utils/asyncHandler");
const { serializeSelf } = require("../utils/serializers");
const aiSvc = require("../services/agrisakhiAiService");
const nearbySvc = require("../services/agrisakhiNearbyService");
const searchSvc = require("../services/smartSearchParser");

const ALLOWED_LANGS = ["en", "kn", "hi", "te", "ta", "ml"];

const detectScriptLanguage = (text, preferred = "en") => {
  if (/[\u0C80-\u0CFF]/.test(text)) return "kn";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  if (/[\u0C00-\u0C7F]/.test(text)) return "te";
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta";
  if (/[\u0D00-\u0D7F]/.test(text)) return "ml";
  return ALLOWED_LANGS.includes(preferred) ? preferred : "en";
};

const isNearbyIntent = (text = "") =>
  /(near me|nearby|nearest|shops near|lab near|clinic near|office near|find .* near|directions|ಹತ್ತಿರ|पास|அருகில்|దగ్గర)/i.test(text);

const isMarketplaceSearchIntent = (text = "") =>
  /^(find|show|search|get|list|look for)\b/i.test(text.trim()) ||
  /(for rent|under\s*₹?\d+|below\s*₹?\d+|between\s*₹?\d+|workers available|tractor for rent|organic fertilizer|seed suitable|equipment owner|irrigation equipment)/i.test(text);

const cleanSpeechText = (text = "") =>
  String(text)
    .replace(/[*_`#>]/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();

const status = asyncHandler(async (req, res) => {
  const cfg = aiSvc.getProviderConfig();
  res.status(200).json({
    success: true,
    data: {
      online: true,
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

  const reqLang = String(req.body.language || req.user.preferredLanguage || "en").toLowerCase();
  const language = detectScriptLanguage(rawText, reqLang);
  const optIn = req.user.settings?.aiHistoryOptIn !== false;

  const history = optIn
    ? await AssistantMessage.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(10).lean().then((rows) => rows.reverse())
    : [];

  let searchResultPayload = null;
  let nearbyPayload = null;
  let marketplaceContext = "";
  let resolvedIntent = intent;

  // Check if the farmer asked for nearby physical shops/offices/labs OR AgroLink marketplace search
  if (isNearbyIntent(rawText) && /(shop|store|vet|veterinary|office|kvk|lab|soil test|market|mandi|supplier|centre|center|service|ಅಂಗಡಿ|दुकान|केंद्र|கடை|దుకాణం)/i.test(rawText)) {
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
  } else if (isMarketplaceSearchIntent(rawText)) {
    resolvedIntent = "search";
    searchResultPayload = await searchSvc.runSmartMarketplaceSearch(rawText, req.user);
    if (searchResultPayload.items.length > 0) {
      marketplaceContext = searchResultPayload.items
        .map((i) => `- ${i.name} (${i.type}, ₹${i.price}/${i.priceUnit}, ${i.location || "Regional"})`)
        .join("\n");
    }
  }

  let replyText = "";
  let provider = "extension-engine";
  let aiConfigured = false;
  let suggestions = [];

  if (resolvedIntent === "nearby" && nearbyPayload) {
    if (nearbyPayload.needsLocation) {
      replyText =
        language === "kn"
          ? "ಹತ್ತಿರದ ಕೃಷಿ ಸೇವೆಗಳನ್ನು ಹುಡುಕಲು ದಯವಿಟ್ಟು ನಿಮ್ಮ GPS ಸ್ಥಳಕ್ಕೆ ಅನುಮತಿ ನೀಡಿ ಅಥವಾ ನಿಮ್ಮ ಗ್ರಾಮ, ಪಟ್ಟಣ, ಜಿಲ್ಲೆ ಅಥವಾ ಪಿನ್ ಕೋಡ್ ನಮೂದಿಸಿ."
          : "To find nearby agricultural services, please allow location access or enter your village, town, district, or PIN code below.";
    } else if (nearbyPayload.items.length > 0) {
      replyText =
        language === "kn"
          ? `${nearbyPayload.resolvedLocation} ಸುತ್ತಮುತ್ತ ${nearbyPayload.items.length} ಕೃಷಿ ಸೇವೆಗಳು/ಪೂರೈಕೆದಾರರು ಕಂಡುಬಂದಿವೆ. ವಿವರಗಳು ಮತ್ತು Google Maps ದಿಕ್ಕುಗಳನ್ನು ಕೆಳಗೆ ನೋಡಿ.`
          : `Found ${nearbyPayload.items.length} agricultural service${nearbyPayload.items.length === 1 ? "" : "s"} near ${nearbyPayload.resolvedLocation}. You can inspect distances, contact numbers (where listed), and Google Maps directions below.`;
    } else {
      replyText = nearbyPayload.externalReachable === false
        ? `Could not reach the external map directory right now, and no AgroLink listings matched within ${nearbyPayload.radiusKm} km of ${nearbyPayload.resolvedLocation}. Try increasing the radius or checking another town.`
        : `No matching agricultural services were found within ${nearbyPayload.radiusKm} km of ${nearbyPayload.resolvedLocation}. Try searching a nearby town or expanding the radius.`;
    }
    provider = nearbyPayload.externalProvider || "OpenStreetMap";
  } else if (resolvedIntent === "search" && searchResultPayload) {
    const count = searchResultPayload.items.length;
    if (count > 0) {
      const reply = await aiSvc.generateReply({
        message: `Summarize clearly in 2 short sentences that I found ${searchResultPayload.total} matching ${searchResultPayload.filters.type === "all" ? "AgroLink" : searchResultPayload.filters.type} listings for "${rawText}", and encourage checking the interactive cards below.`,
        language,
        user: req.user,
        history,
        marketplaceContext,
      });
      replyText = reply.text;
      provider = reply.provider;
      aiConfigured = reply.aiConfigured;
    } else {
      replyText =
        language === "kn"
          ? `"${rawText}" ಗೆ ಹೊಂದುವ ಯಾವುದೇ ಪಟ್ಟಿಗಳು AgroLink ಮಾರುಕಟ್ಟೆಯಲ್ಲಿ ಕಂಡುಬಂದಿಲ್ಲ. ದಯವಿಟ್ಟು ಬೆಲೆ ಮಿತಿ ಅಥವಾ ಹುಡುಕಾಟ ಪದಗಳನ್ನು ಬದಲಾಯಿಸಿ ಪ್ರಯತ್ನಿಸಿ.`
          : `No matching listings were found in AgroLink for "${rawText}". Try adjusting your price filter, location, or browse all categories on the marketplace page.`;
    }
    suggestions = ["Show fertilizer under ₹500", "Find a tractor for rent", "Find fertilizer shops near me"];
  } else {
    const reply = await aiSvc.generateReply({
      message: rawText,
      language,
      user: req.user,
      history,
      marketplaceContext,
    });
    replyText = reply.text;
    provider = reply.provider;
    aiConfigured = reply.aiConfigured;
    suggestions = reply.suggestions;
  }

  let savedUserMsg = null;
  let savedBotMsg = null;

  if (optIn) {
    savedUserMsg = await AssistantMessage.create({
      userId: req.user._id,
      role: "user",
      text: rawText,
      language,
      intent: resolvedIntent,
    });
    savedBotMsg = await AssistantMessage.create({
      userId: req.user._id,
      role: "assistant",
      text: replyText,
      language,
      intent: resolvedIntent,
      suggestions,
      searchResults: searchResultPayload
        ? {
            total: searchResultPayload.total,
            marketplaceUrl: searchResultPayload.marketplaceUrl,
            filters: searchResultPayload.filters,
            items: searchResultPayload.items.slice(0, 6),
          }
        : null,
      nearbyResults: nearbyPayload,
      provider,
    });
  }

  return {
    id: savedBotMsg ? String(savedBotMsg._id) : `tmp-${Date.now()}`,
    userMessageId: savedUserMsg ? String(savedUserMsg._id) : null,
    role: "assistant",
    text: replyText,
    speechText: cleanSpeechText(replyText),
    language,
    intent: resolvedIntent,
    provider,
    aiConfigured,
    suggestions,
    searchResults: searchResultPayload
      ? {
          total: searchResultPayload.total,
          marketplaceUrl: searchResultPayload.marketplaceUrl,
          filters: searchResultPayload.filters,
          items: searchResultPayload.items.slice(0, 6),
        }
      : null,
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

const getHistory = asyncHandler(async (req, res) => {
  const optIn = req.user.settings?.aiHistoryOptIn !== false;
  if (!optIn) {
    return res.status(200).json({ success: true, historyOptIn: false, data: [] });
  }
  const rows = await AssistantMessage.find({ userId: req.user._id })
    .sort({ createdAt: 1 })
    .limit(60)
    .lean();

  res.status(200).json({
    success: true,
    historyOptIn: true,
    data: rows.map((m) => ({
      id: String(m._id),
      role: m.role,
      text: m.text,
      speechText: cleanSpeechText(m.text),
      language: m.language,
      intent: m.intent,
      suggestions: m.suggestions || [],
      searchResults: m.searchResults || null,
      nearbyResults: m.nearbyResults || null,
      provider: m.provider || "extension-engine",
      createdAt: m.createdAt,
    })),
  });
});

const clearHistory = asyncHandler(async (req, res) => {
  const deleted = await AssistantMessage.deleteMany({ userId: req.user._id });
  res.status(200).json({
    success: true,
    message: "AgriSakhi conversation history cleared",
    data: { deletedCount: deleted.deletedCount },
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
  const result = await searchSvc.runSmartMarketplaceSearch(q, req.user);
  res.status(200).json({ success: true, data: result });
});

module.exports = { status, chat, voice, getHistory, clearHistory, updatePreferences, nearby, smartSearch };
