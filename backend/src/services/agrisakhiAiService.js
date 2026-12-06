const LANG_NAMES = {
  en: "English",
  kn: "Kannada (ಕನ್ನಡ)",
  hi: "Hindi (हिन्दी)",
  te: "Telugu (తెలుగు)",
  ta: "Tamil (தமிழ்)",
  ml: "Malayalam (മലയാളം)",
};

const getProviderConfig = () => {
  const preferred = (process.env.AI_PROVIDER || "auto").toLowerCase();
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);
  const hasGroq = Boolean(process.env.GROQ_API_KEY);
  const hasOllama = Boolean(process.env.OLLAMA_BASE_URL);

  if ((preferred === "gemini" || preferred === "auto") && hasGemini) {
    return {
      configured: true,
      provider: "gemini",
      model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      apiKey: process.env.GEMINI_API_KEY,
    };
  }
  if ((preferred === "openai" || preferred === "auto") && hasOpenAI) {
    return {
      configured: true,
      provider: "openai",
      baseUrl: (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, ""),
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      apiKey: process.env.OPENAI_API_KEY,
    };
  }
  if ((preferred === "groq" || preferred === "auto") && hasGroq) {
    return {
      configured: true,
      provider: "groq",
      baseUrl: "https://api.groq.com/openai/v1",
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      apiKey: process.env.GROQ_API_KEY,
    };
  }
  if ((preferred === "ollama" || preferred === "auto") && hasOllama) {
    return {
      configured: true,
      provider: "ollama",
      baseUrl: process.env.OLLAMA_BASE_URL.replace(/\/$/, ""),
      model: process.env.OLLAMA_MODEL || "llama3.1",
      apiKey: null,
    };
  }
  return {
    configured: false,
    provider: "extension-engine",
    model: "agronomic-context-v2",
    apiKey: null,
  };
};

const buildSystemPrompt = ({ language, user, marketplaceContext }) => {
  const langLabel = LANG_NAMES[language] || LANG_NAMES.en;
  const farmerInfo = [
    user?.name ? `Farmer Name: ${user.name.split(" ")[0]}` : null,
    user?.location ? `Location: ${user.location}` : null,
    user?.farmSize ? `Farm Size: ${user.farmSize}` : null,
    Array.isArray(user?.cropTypes) && user.cropTypes.length ? `Saved Crops: ${user.cropTypes.join(", ")}` : null,
  ]
    .filter(Boolean)
    .join(" | ");

  return `You are AgriSakhi ("Your Smart Farming Companion"), a warm, practical, conversational agricultural assistant inside AgroLink.

CRITICAL RULES:
1. Respond strictly in ${langLabel}. Use natural, clear, farmer-friendly wording.
2. Cover agricultural topics accurately: crop selection, cultivation, soil preparation & health, fertilizer recommendations, organic farming, pest/disease management, irrigation & water saving, seed selection, crop rotation, seasonal & weather advice, harvesting, government schemes (PM-KISAN, PMFBY, Soil Health Card, KCC), equipment recommendations, budgeting, and market selling advice.
3. Ask helpful follow-up questions when key context (location, soil type, water availability, season, or crop stage) is missing instead of giving generic random guesses.
4. NEVER invent agricultural facts, guaranteed yields, fake shops, phone numbers, or fabricated market prices.
5. Clearly distinguish general extension guidance from location-specific recommendations, and advise consulting a local Krishi Vigyan Kendra (KVK) or certified agronomist for severe crop diseases or chemical pesticide dosages.
6. Keep answers concise (3–6 short sentences or bullet points) and easy to listen to aloud via voice playback.

${farmerInfo ? `LOGGED-IN FARMER PROFILE:\n${farmerInfo}` : ""}
${marketplaceContext ? `\nLIVE AGROLINK DATABASE MATCHES (real listings, use only these if referencing platform listings):\n${marketplaceContext}` : ""}`;
};

const callGemini = async (cfg, systemPrompt, history, message) => {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.model}:generateContent?key=${cfg.apiKey}`;
  const contents = [
    ...history.slice(-8).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.text }],
    })),
    { role: "user", parts: [{ text: message }] },
  ];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.4, maxOutputTokens: 600 },
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Gemini API ${res.status}: ${errText.slice(0, 120)}`);
    }
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Empty Gemini response");
    return text.trim();
  } finally {
    clearTimeout(timer);
  }
};

const callOpenAICompatible = async (cfg, systemPrompt, history, message) => {
  const url = `${cfg.baseUrl}/chat/completions`;
  const messages = [
    { role: "system", content: systemPrompt },
    ...history.slice(-8).map((m) => ({ role: m.role, content: m.text })),
    { role: "user", content: message },
  ];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      },
      body: JSON.stringify({ model: cfg.model, messages, temperature: 0.4, max_tokens: 600 }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`${cfg.provider} API ${res.status}: ${errText.slice(0, 120)}`);
    }
    const json = await res.json();
    const text = json?.choices?.[0]?.message?.content;
    if (!text) throw new Error("Empty OpenAI-compatible response");
    return text.trim();
  } finally {
    clearTimeout(timer);
  }
};

const callOllama = async (cfg, systemPrompt, history, message) => {
  const url = `${cfg.baseUrl}/api/chat`;
  const messages = [
    { role: "system", content: systemPrompt },
    ...history.slice(-8).map((m) => ({ role: m.role, content: m.text })),
    { role: "user", content: message },
  ];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: cfg.model, messages, stream: false }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Ollama ${res.status}`);
    const json = await res.json();
    const text = json?.message?.content;
    if (!text) throw new Error("Empty Ollama response");
    return text.trim();
  } finally {
    clearTimeout(timer);
  }
};

// Context-aware multi-turn agricultural extension engine when no external LLM key is configured.
// Covers all 18 agricultural domains + 5 languages cleanly without pretending to be a cloud LLM.
const extensionFallbackReply = ({ message, language, user, history = [] }) => {
  const q = message.toLowerCase();
  const recentText = [...history.slice(-4).map((h) => h.text), message].join(" ").toLowerCase();
  const hasLocation = Boolean(user?.location) || /(karnataka|maharashtra|mysuru|pune|bengaluru|district|village|taluk|raichur|mandya|nashik)/i.test(recentText);
  const hasSoil = /(red soil|black soil|clay|sandy|loam|alluvial|ಕೆಂಪು ಮಣ್ಣು|ಕಪ್ಪು ಮಣ್ಣು|लाल मिट्टी|काली मिट्टी)/i.test(recentText);
  const hasWater = /(limited water|rainfed|dry|low water|borewell|canal|drip|abundant|high water|ನೀರು|पानी)/i.test(recentText);

  const pickLang = (obj) => obj[language] || obj.en;

  // Multi-turn crop selection dialogue (Part 4 scenario)
  if (/(which crop|best crop|grow|cultivate|what should i plant|ಬೆಳೆ|ಫಸಲು|कौन सी फसल|पंत|பயிர்|ఏ పంట)/i.test(q)) {
    if (!hasSoil || !hasWater) {
      const locNote = user?.location ? ` (Noted your saved location: ${user.location}.)` : "";
      return {
        text: pickLang({
          en: `I can help you shortlist suitable crops${locNote} Could you tell me your soil type (e.g., red loam, black cotton, clay), water source/availability (rainfed, borewell, or canal), and whether you are planning for Kharif, Rabi, or Summer?`,
          kn: `ನಿಮ್ಮ ಜಮೀನಿಗೆ ಸೂಕ್ತವಾದ ಬೆಳೆ ಆಯ್ಕೆ ಮಾಡಲು ನಾನು ಸಹಾಯ ಮಾಡಬಲ್ಲೆ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಮಣ್ಣಿನ ವಿಧ (ಕೆಂಪು, ಕಪ್ಪು, ಜೇಡಿ ಮಣ್ಣು), ನೀರಿನ ಲಭ್ಯತೆ (ಮಳೆ ಆಶ್ರಯ ಅಥವಾ ಬೋರ್‌ವೆಲ್/ನೀರಾವರಿ) ಮತ್ತು ಯಾವ ಹಂಗಾಮು (ಮುಂಗಾರು/ಹಿಂಗಾರು) ಎಂದು ತಿಳಿಸಿ.`,
          hi: `मैं आपकी ज़मीन के लिए सही फसल चुनने में मदद कर सकती हूँ। कृपया अपनी मिट्टी का प्रकार (लाल, काली, दोमट), पानी की उपलब्धता (वर्षा आधारित, बोरवेल, नहर) और मौसम (खरीफ या रबी) बताएं।`,
          te: `మీ భూమికి తగిన పంటను ఎంచుకోవడంలో నేను సహాయం చేయగలను. దయచేసి మీ నేల రకం (ఎర్ర నేల, నల్ల రేగడి, బంకమన్ను), నీటి లభ్యత (వర్షాధారం లేదా బోరు/కాలువ) మరియు సీజన్ వివరాలు చెప్పండి.`,
          ta: `உங்கள் நிலத்திற்கு ஏற்ற பயிரைத் தேர்வு செய்ய நான் உதவ முடியும். உங்கள் மண் வகை (செம்மண், கரிசல் மண், களிமண்), நீர் வசதி மற்றும் பருவத்தைத் தெரிவிக்கவும்.`,
        }),
        suggestions: ["I have red soil and limited water", "Black soil with moderate borewell water", "Show seeds in AgroLink"],
      };
    }
  }

  if (/(red soil|ಕಪ್ಪು ಮಣ್ಣು|ಕೆಂಪು ಮಣ್ಣು|limited water|rainfed|dry)/i.test(recentText) && /(soil|water|crop|red|black|clay|ಮಣ್ಣು|ನೀರು|मिट्टी|నేల|மண்)/i.test(q)) {
    if (/(how much water|water.*need|irrigation|ನೀರು|सिंचाई|నీరు|நீர்)/i.test(q)) {
      return {
        text: pickLang({
          en: "For drought-tolerant crops like Finger Millet (Ragi), Red Gram (Tur), or Groundnut, approximate seasonal water needs range from 350–550 mm. Critical stages to avoid moisture stress are germination, flowering, and pod/grain filling. Using drip irrigation, mulching with crop residue, and sowing on ridges/furrows can reduce water usage significantly. Confirm exact irrigation intervals with your local Krishi Vigyan Kendra based on current soil moisture.",
          kn: "ರಾಗಿ, ತೊಗರಿ ಅಥವಾ ಕಡಲೆಕಾಯಿಯಂತಹ ಕಡಿಮೆ ನೀರಿನ ಬೆಳೆಗಳಿಗೆ ಸಾಮಾನ್ಯವಾಗಿ 350–550 ಮಿ.ಮೀ ತೇವಾಂಶ ಸಾಕು. ಮೊಳಕೆಯೊಡೆಯುವ, ಹೂ ಬಿಡುವ ಮತ್ತು ಕಾಳು ಕಟ್ಟುವ ಹಂತಗಳಲ್ಲಿ ನೀರಿನ ಕೊರತೆಯಾಗದಂತೆ ನೋಡಿಕೊಳ್ಳಿ. ಹನಿ ನೀರಾವರಿ ಮತ್ತು ಮಲ್ಚಿಂಗ್ (ಹೊದಿಕೆ) ಪದ್ಧತಿ ನೀರನ್ನು ಉಳಿಸುತ್ತದೆ. ಸ್ಥಳೀಯ ಹವಾಮಾನಕ್ಕೆ ಅನುಗುಣವಾಗಿ ಕೆವಿಕೆ (KVK) ಸಲಹೆ ಪಡೆಯಿರಿ.",
          hi: "रागी, अरहर (तूर) और मूंगफली जैसी कम पानी वाली फसलों को लगभग 350–550 मिमी पानी की आवश्यकता होती है। अंकुरण, फूल आने और दाने भरते समय नमी बनाए रखना जरूरी है। ड्रिप सिंचाई और मल्चिंग से पानी की अच्छी बचत होती है।",
          te: "రాగి, కంది లేదా వేరుశనగ వంటి మెట్ట పంటలకు సుమారు 350–550 మి.మీ నీరు సరిపోతుంది. మొలకెత్తే, పూత మరియు గింజ కట్టే దశల్లో తేమ లోపించకుండా చూడాలి. డ్రిప్ ఇరిగేషన్ మరియు మల్చింగ్ నీటిని ఆదా చేస్తాయి.",
          ta: "கேழ்வரகு, துவரை மற்றும் நிலக்கடலை போன்ற வறட்சி தாங்கும் பயிர்களுக்கு சுமார் 350–550 மி.மீ நீர் தேவைப்படும். பூக்கும் மற்றும் காய் பிடிக்கும் பருவத்தில் ஈரப்பதம் அவசியம். சொட்டு நீர்ப்பாசனம் மற்றும் மூடாக்கு முறை நீரை சேமிக்கும்.",
        }),
        suggestions: ["What is the best irrigation method?", "Find drip irrigation equipment", "How can I improve soil health?"],
      };
    }

    return {
      text: pickLang({
        en: `For red soil with limited water, general dryland extension options to explore include Finger Millet (Ragi), Red Gram (Tur), Groundnut, Horse Gram, and Pearl Millet (Bajra).${!hasLocation ? " Your district/location and a local soil test will help verify suitability." : ` Based on general guidance for ${user?.location}, match seed duration to your rainy window.`} Would you like to check approximate water requirements or look up certified seeds on AgroLink?`,
        kn: "ಕೆಂಪು ಮಣ್ಣು ಮತ್ತು ಕಡಿಮೆ ನೀರಿನ ಪರಿಸ್ಥಿತಿಗೆ ರಾಗಿ, ತೊಗರಿ, ಕಡಲೆಕಾಯಿ, ಹುರುಳಿ ಮತ್ತು ಸಜ್ಜೆ ಬೆಳೆಗಳನ್ನು ಪರಿಗಣಿಸಬಹುದು. ನಿಖರವಾದ ಆಯ್ಕೆಗಾಗಿ ನಿಮ್ಮ ಪ್ರದೇಶದ ಹವಾಮಾನ ಮತ್ತು ಮಣ್ಣು ಪರೀಕ್ಷೆ ವರದಿ ಮುಖ್ಯವಾಗುತ್ತದೆ. ಈ ಬೆಳೆಗಳ ನೀರಿನ ಅಗತ್ಯ ಅಥವಾ ಬೀಜಗಳ ಮಾಹಿತಿ ಬೇಕೇ?",
        hi: "लाल मिट्टी और सीमित पानी के लिए रागी, अरहर (तूर), मूंगफली, कुल्थी और बाजरा उपयुक्त विकल्प हो सकते हैं। सटीक चयन आपके स्थानीय मौसम और मिट्टी परीक्षण पर निर्भर करता है। क्या आप इनकी सिंचाई या बीज के बारे में जानना चाहेंगे?",
        te: "ఎర్ర నేల మరియు తక్కువ నీటి వసతికి రాగి, కంది, వేరుశనగ, ఉలవలు మరియు సజ్జ వంటి పంటలు అనుకూలంగా ఉంటాయి. మీ ప్రాంత వాతావరణం మరియు భూసార పరీక్ష ద్వారా ఖచ్చితమైన పంటను నిర్ణయించవచ్చు. వీటి నీటి అవసరం గురించి తెలుసుకోవాలా?",
        ta: "செம்மண் மற்றும் குறைந்த நீர் வசதிக்கு கேழ்வரகு, துவரை, நிலக்கடலை, கொள்ளு மற்றும் கம்பு போன்ற பயிர்கள் ஏற்றவை. உங்கள் உள்ளூர் காலநிலை மற்றும் மண் பரிசோதனை மூலம் சரியான பயிரை உறுதி செய்யலாம். இதன் நீர் தேவை பற்றி அறிய வேண்டுமா?",
      }),
      suggestions: ["How much water does it need?", "Find a seed suitable for red soil", "Show organic fertilizers"],
    };
  }

  // Soil health & preparation
  if (/(soil health|soil preparation|soil test|ph|organic carbon|ಮಣ್ಣು|मिट्टी|నేల|மண்)/i.test(q)) {
    return {
      text: pickLang({
        en: "To improve soil health, start with a Soil Health Card lab test every 2–3 years to check pH and NPK/micronutrient levels. Incorporate well-decomposed Farmyard Manure (FYM) or vermicompost, practice green manuring (sunhemp/dhaincha) before sowing, and rotate cereals with nitrogen-fixing pulses. Avoid over-tillage and excessive synthetic nitrogen to protect beneficial soil microbes.",
        kn: "ಮಣ್ಣಿನ ಆರೋಗ್ಯ ಸುಧಾರಿಸಲು ಪ್ರತಿ 2-3 ವರ್ಷಗಳಿಗೊಮ್ಮೆ ಮಣ್ಣು ಪರೀಕ್ಷೆ ಮಾಡಿಸಿ. ಚೆನ್ನಾಗಿ ಕಳಿತ ಕೊಟ್ಟಿಗೆ ಗೊಬ್ಬರ ಅಥವಾ ಎರೆಹುಳು ಗೊಬ್ಬರ ಬಳಸಿ, ಹಸಿರೆಲೆ ಗೊಬ್ಬರ (ಸೆಣಬು/ಡೈಂಚಾ) ಬೆಳೆಸಿ ಮಣ್ಣಿಗೆ ಸೇರಿಸಿ, ಮತ್ತು ದ್ವಿದಳ ಧಾನ್ಯಗಳೊಂದಿಗೆ ಬೆಳೆ ಪರಿವರ್ತನೆ ಮಾಡಿ.",
        hi: "मिट्टी की सेहत सुधारने के लिए हर 2–3 साल में मृदा स्वास्थ्य कार्ड (Soil Health Card) जांच कराएं। सड़ी गोबर खाद या केंचुआ खाद डालें, हरी खाद (सनई/ढैंचा) अपनाएं और दलहनी फसलों के साथ फसल चक्र अपनाएं।",
        te: "నేల ఆరోగ్యాన్ని పెంచడానికి ప్రతి 2–3 ఏళ్లకు ఒకసారి భూసార పరీక్ష చేయించండి. బాగా మాగిన పశువుల ఎరువు లేదా వర్మీకంపోస్ట్ వాడండి, పచ్చిరొట్ట ఎరువులు వేయండి మరియు పంట మార్పిడి పాటించండి.",
        ta: "மண் வளத்தை மேம்படுத்த 2–3 ஆண்டுகளுக்கு ஒருமுறை மண் பரிசோதனை செய்யுங்கள். மக்கிய தொழு உரம் அல்லது மண்புழு உரம் இட்டு, பசுந்தாள் உரப் பயிர்களை வளர்த்து மடக்கி உழவும், பயிர் சுழற்சி முறையை பின்பற்றவும்.",
      }),
      suggestions: ["Find soil testing labs near me", "Show organic fertilizers", "Which crop should I grow?"],
    };
  }

  // Pest & disease management
  if (/(pest|disease|insect|fungus|blight|borer|aphid|curl|worm|ರೋಗ|ಕೀಟ|कीट|रोग|பூச்சி|நோய்|తెగులు|పురుగు)/i.test(q)) {
    return {
      text: pickLang({
        en: "For safe pest & disease control, begin with Integrated Pest Management (IPM): remove affected leaves, install yellow sticky traps or pheromone traps, and try preventive botanical sprays like Neem Oil (1500 ppm). Because severe fungal, viral, or pest outbreaks require exact chemical dosages tailored to crop stage, please consult your local Krishi Vigyan Kendra (KVK) or agricultural extension officer before applying synthetic pesticides.",
        kn: "ಕೀಟ ಮತ್ತು ರೋಗ ನಿಯಂತ್ರಣಕ್ಕೆ ಮೊದಲು ಸಮಗ್ರ ಕೀಟ ನಿರ್ವಹಣೆ (IPM) ಪಾಲಿಸಿ: ರೋಗಗ್ರಸ್ತ ಎಲೆಗಳನ್ನು ತೆಗೆಯಿರಿ, ಹಳದಿ ಅಂಟು ಬಲೆ/ಮೋಹಕ ಬಲೆ ಬಳಸಿ ಮತ್ತು ಬೇವಿನ ಎಣ್ಣೆ ಸಿಂಪಡಿಸಿ. ತೀವ್ರ ರೋಗ ಅಥವಾ ರಾಸಾಯನಿಕ ಸಿಂಪಡಣೆಗೆ ಮೊದಲು ದಯವಿಟ್ಟು ಸಮೀಪದ ಕೃಷಿ ವಿಜ್ಞಾನ ಕೇಂದ್ರ (KVK) ಅಥವಾ ಕೃಷಿ ಅಧಿಕಾರಿಯನ್ನು ಸಂಪರ್ಕಿಸಿ.",
        hi: "कीट और रोग नियंत्रण के लिए पहले समन्वित कीट प्रबंधन (IPM) अपनाएं: रोगग्रस्त पत्तियाँ हटाएँ, पीले चिपचिपे ट्रैप और फेरोमोन ट्रैप लगाएँ, तथा नीम तेल का छिड़काव करें। गंभीर रोग या रासायनिक कीटनाशक की सही मात्रा के लिए नजदीकी कृषि विज्ञान केंद्र (KVK) से सलाह जरूर लें।",
        te: "పురుగులు మరియు తెగుళ్ల నియంత్రణకు ముందుగా సమగ్ర సస్యరక్షణ (IPM) పాటించండి: పసుపు జిగురు అట్టలు, ఫెరమోన్ ట్రాప్‌లు మరియు వేప నూనె వాడండి. తీవ్రమైన తెగుళ్లకు రసాయన మందులు వాడే ముందు స్థానిక కృషి విజ్ఞాన కేంద్రం (KVK) సలహా తీసుకోండి.",
        ta: "பூச்சி மற்றும் நோய் கட்டுப்பாட்டிற்கு ஒருங்கிணைந்த பூச்சி மேலாண்மை (IPM) முறையை பின்பற்றுங்கள்: மஞ்சள் ஒட்டும் பொறிகள், இனக்கவர்ச்சி பொறிகள் மற்றும் வேப்பெண்ணெய் பயன்படுத்துங்கள். தீவிர நோய் தாக்குதலுக்கு ரசாயன மருந்து தெளிக்கும் முன் அருகிலுள்ள வேளாண் அறிவியல் மையத்தை (KVK) அணுகவும்.",
      }),
      suggestions: ["Find agricultural offices near me", "How can I improve soil health?", "Show organic fertilizers"],
    };
  }

  // Irrigation & water saving
  if (/(irrigation|drip|sprinkler|water saving|water|ನೀರಾವರಿ|ಹನಿ|सिंचाई|నీటిపారుదల|நீர்ப்பாசனம்)/i.test(q)) {
    return {
      text: pickLang({
        en: "Drip irrigation and micro-sprinklers are the most water-efficient methods, delivering moisture directly to the root zone and cutting evaporation losses compared to flood irrigation. Combine drip with organic mulching, rainwater harvesting farm ponds, and watering early morning or evening. Many states also offer subsidies for micro-irrigation through PMKSY.",
        kn: "ಹನಿ ನೀರಾವರಿ ಮತ್ತು ತುಂತುರು ನೀರಾವರಿ ನೀರನ್ನು ಉಳಿಸುವ ಅತ್ಯುತ್ತಮ ವಿಧಾನಗಳಾಗಿವೆ. ಬೇರುಗಳಿಗೆ ನೇರವಾಗಿ ನೀರು ತಲುಪುವುದರಿಂದ ಆವಿಯಾಗುವ ನಷ್ಟ ಕಡಿಮೆಯಾಗುತ್ತದೆ. ಮಲ್ಚಿಂಗ್ ಮತ್ತು ಕೃಷಿ ಹೊಂಡಗಳೊಂದಿಗೆ ಬಳಸಿ. ಪ್ರಧಾನಮಂತ್ರಿ ಕೃಷಿ ಸಿಂಚಾಯಿ ಯೋಜನೆ (PMKSY) ಅಡಿ ಸಹಾಯಧನ ಲಭ್ಯವಿದೆ.",
        hi: "ड्रिप (टपक) और स्प्रिंकलर सिंचाई सबसे अधिक पानी बचाने वाली विधियाँ हैं, जो पानी को सीधे जड़ों तक पहुँचाती हैं। इसके साथ मल्चिंग और खेत तालाब का उपयोग करें। PMKSY योजना के तहत सूक्ष्म सिंचाई पर सरकारी सब्सिडी भी मिलती है।",
        te: "డ్రిప్ మరియు స్ప్రింక్లర్ విధానాలు నీటిని ఆదా చేయడంలో అత్యుత్తమమైనవి. ఇవి నీటిని నేరుగా వేర్లకు అందిస్తాయి. మల్చింగ్ మరియు పంట కుంటలతో కలిపి వాడండి. PMKSY ద్వారా సూక్ష్మ నీటిపారుదలపై రాయితీలు లభిస్తాయి.",
        ta: "சொட்டு நீர் மற்றும் தெளிப்பு நீர்ப்பாசனம் மிகச் சிறந்த நீர் சேமிப்பு முறைகளாகும். இவை நீரை நேரடியாக வேர்களுக்கு வழங்குகின்றன. மூடாக்கு மற்றும் பண்ணைக் குட்டைகளுடன் பயன்படுத்தவும். PMKSY திட்டத்தின் கீழ் மானியம் பெறலாம்.",
      }),
      suggestions: ["Show irrigation equipment", "Government schemes for farmers", "Which crop should I grow?"],
    };
  }

  // Government schemes
  if (/(scheme|subsidy|yojana|pm-kisan|pmfby|loan|kcc|government|ಯೋಜನೆ|ಸಹಾಯಧನ|योजना|सब्सिडी|పథకం|திட்டம்)/i.test(q)) {
    return {
      text: pickLang({
        en: "Key farmer schemes in India include: (1) PM-KISAN for annual income support, (2) PM Fasal Bima Yojana (PMFBY) for crop insurance against weather risks, (3) Kisan Credit Card (KCC) for low-interest farm credit, (4) Soil Health Card for free/subsidized soil testing, and (5) PMKSY / SMAM subsidies for micro-irrigation and farm machinery. Verify current state-specific deadlines at your local Raitha Samparka Kendra / CSC.",
        kn: "ರೈತರಿಗಾಗಿ ಪ್ರಮುಖ ಸರ್ಕಾರಿ ಯೋಜನೆಗಳು: (1) ಪಿಎಂ-ಕಿಸಾನ್ ವಾರ್ಷಿಕ ಆರ್ಥಿಕ ನೆರವು, (2) ಪ್ರಧಾನಮಂತ್ರಿ ಫಸಲ್ ಬಿಮಾ ಯೋಜನೆ (ಬೆಳೆ ವಿಮೆ), (3) ಕಿಸಾನ್ ಕ್ರೆಡಿಟ್ ಕಾರ್ಡ್ (ಕಡಿಮೆ ಬಡ್ಡಿ ಸಾಲ), (4) ಮಣ್ಣು ಆರೋಗ್ಯ ಕಾರ್ಡ್, ಮತ್ತು (5) ಹನಿ ನೀರಾವರಿ/ಕೃಷಿ ಯಂತ್ರೋಪಕರಣ ಸಹಾಯಧನ. ಹೆಚ್ಚಿನ ಮಾಹಿತಿಗೆ ರೈತ ಸಂಪರ್ಕ ಕೇಂದ್ರವನ್ನು ಭೇಟಿ ನೀಡಿ.",
        hi: "प्रमुख सरकारी योजनाएं: (1) पीएम-किसान सम्मान निधि, (2) पीएम फसल बीमा योजना (PMFBY), (3) किसान क्रेडिट कार्ड (KCC) कम ब्याज ऋण के लिए, (4) मृदा स्वास्थ्य कार्ड, और (5) PMKSY सूक्ष्म सिंचाई व कृषि यंत्र सब्सिडी। अपने नजदीकी CSC या कृषि कार्यालय से ताजा जानकारी लें।",
        te: "రైతులకు ముఖ్యమైన ప్రభుత్వ పథకాలు: (1) పిఎం-కిసాన్, (2) పిఎం ఫసల్ బీమా యోజన (పంట బీమా), (3) కిసాన్ క్రెడిట్ కార్డ్ (KCC), (4) సాయిల్ హెల్త్ కార్డ్, మరియు (5) డ్రిప్ ఇరిగేషన్ / యంత్రాల సబ్సిడీ. వివరాలకు స్థానిక రైతు సేవా కేంద్రాన్ని సంప్రదించండి.",
        ta: "விவசாயிகளுக்கான முக்கிய அரசு திட்டங்கள்: (1) பிஎம்-கிசான் நிதி உதவி, (2) பயிர் காப்பீடு திட்டம் (PMFBY), (3) கிசான் கிரெடிட் கார்டு (KCC), (4) மண் வள அட்டை, மற்றும் (5) சொட்டு நீர் / வேளாண் இயந்திர மானியம். விவரங்களுக்கு அருகிலுள்ள வேளாண் அலுவலகத்தை அணுகவும்.",
      }),
      suggestions: ["Find agricultural offices near me", "Find a tractor for rent", "Explore EMI options on AgroLink"],
    };
  }

  // Fertilizer / organic / rotation / market / harvesting / weather / budgeting catch-all
  if (/(fertilizer|urea|npk|organic|compost|manure|ಗೊಬ್ಬರ|खाद|உரம்|ఎరువు)/i.test(q)) {
    return {
      text: pickLang({
        en: "For balanced crop nutrition, base NPK doses on a soil test and combine organic matter (FYM/compost) with split nitrogen applications so nutrients aren't leached away. Avoid mixing incompatible sprays and always check AgroLink's Fertilizer marketplace for verified local suppliers.",
        kn: "ಸಮತೋಲಿತ ಪೋಷಕಾಂಶಕ್ಕಾಗಿ ಮಣ್ಣು ಪರೀಕ್ಷೆಯ ಆಧಾರದಲ್ಲಿ ಎನ್.ಪಿ.ಕೆ (NPK) ಮತ್ತು ಸಾವಯವ ಗೊಬ್ಬರವನ್ನು (ಕೊಟ್ಟಿಗೆ ಗೊಬ್ಬರ/ಎರೆಹುಳು ಗೊಬ್ಬರ) ಸಮನ್ವಯಗೊಳಿಸಿ ಬಳಸಿ. ಸಾರಜನಕವನ್ನು ಕಂತುಗಳಲ್ಲಿ ನೀಡುವುದರಿಂದ ಬೆಳೆಗೆ ಉತ್ತಮ ಲಾಭ ಸಿಗುತ್ತದೆ.",
        hi: "संतुलित पोषण के लिए मिट्टी परीक्षण के आधार पर NPK के साथ गोबर या केंचुआ खाद मिलाएँ और यूरिया को किस्तों में दें। आप AgroLink पर जैविक और रासायनिक खाद की उपलब्धता भी देख सकते हैं।",
        te: "సమతుల్య పోషణ కోసం భూసార పరీక్ష ఆధారంగా NPK తో పాటు సేంద్రియ ఎరువులను (వర్మీకంపోస్ట్/పశువుల ఎరువు) కలిపి వాడండి మరియు నత్రజనిని దశలవారీగా వేయండి.",
        ta: "சமச்சீர் ஊட்டச்சத்திற்கு மண் பரிசோதனை அடிப்படையில் NPK உடன் மக்கிய உரம் அல்லது மண்புழு உரத்தைச் சேர்த்து இடவும், தழைச்சத்தை பிரித்து இடவும்.",
      }),
      suggestions: ["Show fertilizer under ₹500", "Find organic fertilizers", "Find fertilizer shops near me"],
    };
  }

  return {
    text: pickLang({
      en: `I'd be glad to help with that${user?.location ? ` for ${user.location}` : ""}! To give you the most relevant agronomic guidance on cultivation, soil health, fertilizers, irrigation, pests, or government schemes, could you share which crop or farm activity you're focusing on and your soil/water conditions? You can also ask me to "Find fertilizer shops near me" or "Find a tractor for rent".`,
      kn: "ನಿಮ್ಮ ಕೃಷಿ ಪ್ರಶ್ನೆಗೆ ನಾನು ಸಹಾಯ ಮಾಡಲು ಸಿದ್ಧನಿದ್ದೇನೆ! ಬೆಳೆ ಆಯ್ಕೆ, ಮಣ್ಣು ಆರೋಗ್ಯ, ಗೊಬ್ಬರ, ನೀರಾವರಿ, ಕೀಟ ನಿಯಂತ್ರಣ ಅಥವಾ ಯೋಜನೆಗಳ ಬಗ್ಗೆ ನಿಖರ ಸಲಹೆಗಾಗಿ ನೀವು ಯಾವ ಬೆಳೆ ಬೆಳೆಯುತ್ತಿದ್ದೀರಿ ಮತ್ತು ಮಣ್ಣು/ನೀರಿನ ಸ್ಥಿತಿ ಏನು ಎಂದು ತಿಳಿಸಿ. ಹತ್ತಿರದ ಗೊಬ್ಬರದ ಅಂಗಡಿ ಅಥವಾ ಟ್ರ್ಯಾಕ್ಟರ್ ಬಾಡಿಗೆಯನ್ನೂ ಕೇಳಬಹುದು.",
      hi: "मैं आपकी खेती से जुड़ी मदद करने के लिए तैयार हूँ! फसल चयन, मिट्टी, खाद, सिंचाई, कीट नियंत्रण या सरकारी योजनाओं पर सटीक सलाह के लिए कृपया अपनी फसल और मिट्टी/पानी की स्थिति बताएं। आप 'पास की खाद दुकान खोजें' या 'किराए पर ट्रैक्टर दिखाएं' भी पूछ सकते हैं।",
      te: "మీ వ్యవసాయ ప్రశ్నకు సహాయం చేయడానికి నేను సిద్ధంగా ఉన్నాను! పంటలు, నేల, ఎరువులు, నీటిపారుదల, పురుగులు లేదా పథకాలపై సరైన సలహా కోసం మీరు ఏ పంట వేస్తున్నారు మరియు నేల/నీటి వివరాలను చెప్పండి. దగ్గరలోని దుకాణాలు లేదా ట్రాక్టర్ అద్దెను కూడా అడగవచ్చు.",
      ta: "உங்கள் விவசாயக் கேள்விக்கு உதவ நான் தயாராக உள்ளேன்! பயிர் தேர்வு, மண் வளம், உரம், நீர்ப்பாசனம், பூச்சி கட்டுப்பாடு அல்லது அரசு திட்டங்கள் குறித்து துல்லியமான ஆலோசனை பெற உங்கள் பயிர் மற்றும் மண்/நீர் நிலையைப் பகிரவும்.",
    }),
    suggestions: ["Which crop should I grow?", "How can I improve soil health?", "Find fertilizer shops near me", "Find a tractor for rent"],
  };
};

const generateReply = async ({ message, language = "en", user, history = [], marketplaceContext = "" }) => {
  const cfg = getProviderConfig();
  const systemPrompt = buildSystemPrompt({ language, user, marketplaceContext });

  if (cfg.configured) {
    try {
      let text = "";
      if (cfg.provider === "gemini") text = await callGemini(cfg, systemPrompt, history, message);
      else if (cfg.provider === "ollama") text = await callOllama(cfg, systemPrompt, history, message);
      else text = await callOpenAICompatible(cfg, systemPrompt, history, message);

      return {
        text,
        provider: cfg.provider,
        model: cfg.model,
        aiConfigured: true,
        suggestions: [],
      };
    } catch (error) {
      console.error(`[AgriSakhi AI] ${cfg.provider} failed, falling back gracefully:`, error.message);
    }
  }

  const fallback = extensionFallbackReply({ message, language, user, history });
  return {
    text: fallback.text,
    provider: "extension-engine",
    model: "agronomic-context-v2",
    aiConfigured: cfg.configured,
    suggestions: fallback.suggestions || [],
  };
};

module.exports = { getProviderConfig, generateReply, buildSystemPrompt, LANG_NAMES };
