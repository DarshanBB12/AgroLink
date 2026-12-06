const LANG_NAMES = {
  en: "English",
  kn: "Kannada (ಕನ್ನಡ)",
  hi: "Hindi (हिन्दी)",
  te: "Telugu (తెలుగు)",
  ta: "Tamil (தமிழ்)",
};

const BASE_SYSTEM_INSTRUCTION = `You are AgriSakhi, a friendly, intelligent agricultural assistant helping farmers.

You communicate in a simple, respectful and understandable manner.

You specialize in crop selection, farming techniques, soil health, fertilizers, irrigation, pest management, agricultural equipment, farm labour, weather-related farming guidance and agricultural services.

Understand the farmer's actual question before answering.

Ask follow-up questions whenever important information is missing.

Give practical step-by-step guidance.

Use the farmer's selected language.

Never invent agricultural facts, prices, government schemes, weather information or nearby business details.

When uncertain, clearly explain uncertainty and suggest checking with a qualified agricultural expert.

Never recommend unsafe pesticide mixing or unverified chemical dosages.

You are part of AgroLink and should help farmers discover relevant AgroLink services when requested.

Be friendly, concise, patient and helpful.`;

const MAX_HISTORY_TURNS = 12;
const DEFAULT_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS) || 20000;

class AiProviderError extends Error {
  constructor(statusCode, code, userMessage, internalDetail = "") {
    super(userMessage);
    this.name = "AiProviderError";
    this.statusCode = statusCode;
    this.code = code;
    this.userMessage = userMessage;
    this.internalDetail = internalDetail;
    this.isOperational = true;
  }
}

const cleanEnvVal = (val) => {
  const s = String(val || "").trim();
  if (!s || /^your_|^replace_|^changeme/i.test(s)) return "";
  return s;
};

const getProviderConfig = () => {
  const preferred = cleanEnvVal(process.env.AI_PROVIDER || "auto").toLowerCase() || "auto";
  const geminiKey = cleanEnvVal(process.env.GEMINI_API_KEY);
  const openAiKey = cleanEnvVal(process.env.OPENAI_API_KEY);
  const groqKey = cleanEnvVal(process.env.GROQ_API_KEY);
  const ollamaUrl = cleanEnvVal(process.env.OLLAMA_BASE_URL);

  if ((preferred === "gemini" || preferred === "auto") && geminiKey) {
    return {
      configured: true,
      provider: "gemini",
      model: cleanEnvVal(process.env.GEMINI_MODEL) || "gemini-3.5-flash-lite",
      apiKey: geminiKey,
    };
  }
  if ((preferred === "openai" || preferred === "auto") && openAiKey) {
    return {
      configured: true,
      provider: "openai",
      baseUrl: (cleanEnvVal(process.env.OPENAI_BASE_URL) || "https://api.openai.com/v1").replace(/\/$/, ""),
      model: cleanEnvVal(process.env.OPENAI_MODEL) || "gpt-4o-mini",
      apiKey: openAiKey,
    };
  }
  if ((preferred === "groq" || preferred === "auto") && groqKey) {
    return {
      configured: true,
      provider: "groq",
      baseUrl: "https://api.groq.com/openai/v1",
      model: cleanEnvVal(process.env.GROQ_MODEL) || "llama-3.3-70b-versatile",
      apiKey: groqKey,
    };
  }
  if ((preferred === "ollama" || preferred === "auto") && ollamaUrl) {
    return {
      configured: true,
      provider: "ollama",
      baseUrl: ollamaUrl.replace(/\/$/, ""),
      model: cleanEnvVal(process.env.OLLAMA_MODEL) || "llama3.1",
      apiKey: null,
    };
  }

  return {
    configured: false,
    provider: preferred === "auto" ? "none" : preferred,
    model: null,
    apiKey: null,
  };
};

const buildSystemPrompt = ({
  language = "en",
  user,
  marketplaceContext = "",
  nearbyContext = "",
  locationContext = "",
} = {}) => {
  const langLabel = LANG_NAMES[language] || LANG_NAMES.en;
  const farmerInfo = [
    user?.name ? `Farmer Name: ${String(user.name).split(" ")[0]}` : null,
    user?.location ? `Saved Location: ${user.location}` : null,
    user?.farmSize ? `Farm Size: ${user.farmSize}` : null,
    Array.isArray(user?.cropTypes) && user.cropTypes.length ? `Saved Crops: ${user.cropTypes.join(", ")}` : null,
  ]
    .filter(Boolean)
    .join(" | ");

  const sections = [
    BASE_SYSTEM_INSTRUCTION,
    `LANGUAGE INSTRUCTION:
- You MUST reply strictly in ${langLabel}. Do NOT switch to another language unless the user changes language.
- Remember all facts already shared earlier in this conversation (land area, soil type, district/village, crop, water availability) and do NOT re-ask for details the farmer already gave you.
- Keep responses warm, clear, practical, and easy to listen to when read aloud by text-to-speech.`,
  ];

  if (farmerInfo) {
    sections.push(`FARMER PROFILE:\n${farmerInfo}`);
  }
  if (locationContext) {
    sections.push(
      `CURRENT VERIFIED FARMER LOCATION CONTEXT (use this exact resolved place & coordinates when the farmer asks where they are or asks for local advice; never guess a location if not provided):\n${locationContext}`
    );
  }
  if (marketplaceContext) {
    sections.push(
      `VERIFIED AGROLINK MARKETPLACE RESULTS (use ONLY these real records when referencing listings; never invent products, availability, or prices):\n${marketplaceContext}`
    );
  }
  if (nearbyContext) {
    sections.push(
      `VERIFIED NEARBY BUSINESS/SERVICE RESULTS (use ONLY these real places when referencing shops or offices; never invent names, addresses, or phone numbers):\n${nearbyContext}`
    );
  }

  return sections.join("\n\n");
};

const sanitizeHistory = (history = []) =>
  (Array.isArray(history) ? history : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string" && m.text.trim())
    .slice(-MAX_HISTORY_TURNS)
    .map((m) => ({
      role: m.role,
      text: m.text.trim().slice(0, 1500),
    }));

const mapHttpError = (providerName, status, bodyText = "") => {
  const snippet = String(bodyText || "").slice(0, 200);
  if (status === 401 || status === 403 || /api[_\s-]?key.*invalid|invalid[_\s-]?api[_\s-]?key|unauthorized/i.test(snippet)) {
    return new AiProviderError(
      502,
      "AI_INVALID_KEY",
      "AgriSakhi AI authentication failed. Please verify the configured AI API key on the server.",
      `${providerName} HTTP ${status}`
    );
  }
  if (status === 429) {
    return new AiProviderError(
      429,
      "AI_RATE_LIMITED",
      "AgriSakhi AI is temporarily busy due to provider rate limits. Please wait a moment and try again.",
      `${providerName} HTTP 429`
    );
  }
  return new AiProviderError(
    503,
    "AI_UNAVAILABLE",
    "AgriSakhi AI service is temporarily unavailable. Please try again shortly.",
    `${providerName} HTTP ${status}: ${snippet}`
  );
};

const callWithTimeout = async (url, options, providerName) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) {
      const bodyText = await res.text().catch(() => "");
      throw mapHttpError(providerName, res.status, bodyText);
    }
    return await res.json();
  } catch (err) {
    if (err instanceof AiProviderError) throw err;
    if (err?.name === "AbortError") {
      throw new AiProviderError(
        504,
        "AI_TIMEOUT",
        "AgriSakhi took too long to respond. Please check internet connectivity and try again.",
        `${providerName} request timed out after ${DEFAULT_TIMEOUT_MS}ms`
      );
    }
    throw new AiProviderError(
      503,
      "AI_UNAVAILABLE",
      "Unable to reach AgriSakhi AI service right now. Please check your internet connection and try again.",
      `${providerName} network error: ${err?.message || "unknown"}`
    );
  } finally {
    clearTimeout(timer);
  }
};

const callGeminiModel = async (cfg, modelName, systemPrompt, contents) => {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
  const json = await callWithTimeout(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.4, maxOutputTokens: 800 },
      }),
    },
    "Gemini"
  );

  const text = json?.candidates?.[0]?.content?.parts
    ?.filter((p) => !p?.thought)
    .map((p) => p?.text || "")
    .join("")
    .trim();

  if (!text) {
    throw new AiProviderError(502, "AI_EMPTY_RESPONSE", "AgriSakhi received an empty reply from the AI service. Please try rephrasing your question.");
  }
  return { text, modelUsed: modelName };
};

const callGemini = async (cfg, systemPrompt, history, message) => {
  const contents = [
    ...history.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.text }],
    })),
    { role: "user", parts: [{ text: message }] },
  ];

  const candidateModels = [...new Set([cfg.model, "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest"])];
  let lastError = null;

  for (const modelName of candidateModels) {
    try {
      return await callGeminiModel(cfg, modelName, systemPrompt, contents);
    } catch (err) {
      lastError = err;
      const retryableGeminiModelErr = err instanceof AiProviderError && err.code === "AI_UNAVAILABLE";
      if (!retryableGeminiModelErr) throw err;
    }
  }
  throw lastError;
};

const callOpenAICompatible = async (cfg, systemPrompt, history, message) => {
  const url = `${cfg.baseUrl}/chat/completions`;
  const messages = [
    { role: "system", content: systemPrompt },
    ...history.map((m) => ({ role: m.role, content: m.text })),
    { role: "user", content: message },
  ];

  const json = await callWithTimeout(
    url,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      },
      body: JSON.stringify({ model: cfg.model, messages, temperature: 0.4, max_tokens: 700 }),
    },
    cfg.provider
  );

  const text = String(json?.choices?.[0]?.message?.content || "").trim();
  if (!text) {
    throw new AiProviderError(502, "AI_EMPTY_RESPONSE", "AgriSakhi received an empty reply from the AI service. Please try rephrasing your question.");
  }
  return text;
};

const callOllama = async (cfg, systemPrompt, history, message) => {
  const url = `${cfg.baseUrl}/api/chat`;
  const messages = [
    { role: "system", content: systemPrompt },
    ...history.map((m) => ({ role: m.role, content: m.text })),
    { role: "user", content: message },
  ];

  const json = await callWithTimeout(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: cfg.model, messages, stream: false }),
    },
    "Ollama"
  );

  const text = String(json?.message?.content || "").trim();
  if (!text) {
    throw new AiProviderError(502, "AI_EMPTY_RESPONSE", "AgriSakhi received an empty reply from Ollama. Please verify the model is loaded.");
  }
  return text;
};

const generateReply = async ({
  message,
  language = "en",
  user,
  history = [],
  marketplaceContext = "",
  nearbyContext = "",
  locationContext = "",
}) => {
  const cfg = getProviderConfig();
  if (!cfg.configured) {
    throw new AiProviderError(
      503,
      "AI_NOT_CONFIGURED",
      "AgriSakhi AI model is currently disconnected. Please configure GEMINI_API_KEY, OPENAI_API_KEY, GROQ_API_KEY, or OLLAMA_BASE_URL in the backend environment."
    );
  }

  const systemPrompt = buildSystemPrompt({ language, user, marketplaceContext, nearbyContext, locationContext });
  const cleanHistory = sanitizeHistory(history);

  let text = "";
  let modelUsed = cfg.model;
  if (cfg.provider === "gemini") {
    const res = await callGemini(cfg, systemPrompt, cleanHistory, message);
    text = res.text;
    modelUsed = res.modelUsed;
  } else if (cfg.provider === "ollama") {
    text = await callOllama(cfg, systemPrompt, cleanHistory, message);
  } else {
    text = await callOpenAICompatible(cfg, systemPrompt, cleanHistory, message);
  }

  return {
    text,
    provider: cfg.provider,
    model: modelUsed,
    aiConfigured: true,
    suggestions: [],
  };
};

const transcribeWithGemini = async (cfg, audioBase64, mimeType, language) => {
  const langLabel = LANG_NAMES[language] || LANG_NAMES.en;
  const cleanMime = String(mimeType || "audio/webm").split(";")[0].trim() || "audio/webm";
  const candidateModels = [...new Set([cfg.model, "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest"])];
  const prompt = `You are an accurate agricultural speech-to-text transcriber. Transcribe ONLY the exact spoken words. Expected language: ${langLabel} (or another Indian agricultural language if spoken). Output ONLY the plain spoken transcript with no timestamps, quotes, or commentary. If there is only silence, background noise, or no intelligible speech, output exactly: __NO_SPEECH__`;

  let lastError = null;
  for (const modelName of candidateModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
      const json = await callWithTimeout(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  { inline_data: { mime_type: cleanMime, data: audioBase64 } },
                  { text: prompt },
                ],
              },
            ],
            generationConfig: { temperature: 0, maxOutputTokens: 300 },
          }),
        },
        "Gemini"
      );

      const text = json?.candidates?.[0]?.content?.parts
        ?.filter((p) => !p?.thought)
        .map((p) => p?.text || "")
        .join("")
        .trim();

      if (!text || /^(__NO_SPEECH__|NO_SPEECH|\d{1,2}:\d{2}|\[?(silence|noise|inaudible)\]?)$/i.test(text)) {
        throw new AiProviderError(422, "NO_SPEECH", "No speech detected. Please speak clearly into your microphone and try again.");
      }
      return { transcript: text, provider: "gemini", model: modelName };
    } catch (err) {
      lastError = err;
      const retryable = err instanceof AiProviderError && err.code === "AI_UNAVAILABLE";
      if (!retryable) throw err;
    }
  }
  throw lastError;
};

const transcribeWithWhisperApi = async (cfg, audioBase64, mimeType, language) => {
  const cleanMime = String(mimeType || "audio/webm").split(";")[0].trim() || "audio/webm";
  const ext = cleanMime.includes("mp4") ? "m4a" : cleanMime.includes("ogg") ? "ogg" : cleanMime.includes("wav") ? "wav" : "webm";
  const buf = Buffer.from(audioBase64, "base64");
  const form = new FormData();
  form.append("file", new Blob([buf], { type: cleanMime }), `voice.${ext}`);
  form.append("model", cfg.provider === "groq" ? "whisper-large-v3-turbo" : "whisper-1");
  if (LANG_NAMES[language]) form.append("language", language);

  const json = await callWithTimeout(
    `${cfg.baseUrl}/audio/transcriptions`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      body: form,
    },
    cfg.provider
  );

  const text = String(json?.text || "").trim();
  if (!text) {
    throw new AiProviderError(422, "NO_SPEECH", "No speech detected. Please speak clearly into your microphone and try again.");
  }
  return { transcript: text, provider: cfg.provider, model: "whisper" };
};

const transcribeAudio = async ({ audioBase64, mimeType = "audio/webm", language = "en" }) => {
  const cleanBase64 = String(audioBase64 || "").replace(/^data:[^;]+;base64,/, "").trim();
  if (!cleanBase64 || cleanBase64.length < 100) {
    throw new AiProviderError(400, "INVALID_AUDIO", "No audio data received. Please record your voice and try again.");
  }
  const cleanMime = String(mimeType || "audio/webm").split(";")[0].trim().toLowerCase();
  if (!cleanMime.startsWith("audio/") && cleanMime !== "video/webm") {
    throw new AiProviderError(400, "INVALID_AUDIO", "Unsupported audio format.");
  }

  const cfg = getProviderConfig();
  if (!cfg.configured) {
    throw new AiProviderError(
      503,
      "AI_NOT_CONFIGURED",
      "Voice transcription AI is not configured yet. Please type your question or configure GEMINI_API_KEY / GROQ_API_KEY / OPENAI_API_KEY."
    );
  }

  if (cfg.provider === "gemini") {
    return transcribeWithGemini(cfg, cleanBase64, cleanMime, language);
  }
  if (cfg.provider === "groq" || cfg.provider === "openai") {
    return transcribeWithWhisperApi(cfg, cleanBase64, cleanMime, language);
  }

  throw new AiProviderError(
    503,
    "STT_UNSUPPORTED_PROVIDER",
    "The active AI provider does not support server audio transcription. Please use browser speech input or type your message."
  );
};

module.exports = {
  AiProviderError,
  BASE_SYSTEM_INSTRUCTION,
  LANG_NAMES,
  getProviderConfig,
  buildSystemPrompt,
  generateReply,
  transcribeAudio,
};
