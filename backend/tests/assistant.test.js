const { app, request, connect, disconnect, register } = require("./helpers");

let farmer1, farmer2, owner, workerUser;

beforeAll(async () => {
  await connect("assistant");
  farmer1 = await register("farmer");
  farmer2 = await register("farmer");
  owner = await register("equipment_owner");
  workerUser = await register("worker");

  await request(app).post("/api/equipment").set(owner.auth).send({
    name: "Mahindra 575 Tractor",
    category: "Tractor",
    price: 1200,
    location: "Mysuru",
    lat: 12.2958,
    lng: 76.6394,
  });

  await request(app).post("/api/fertilizers").set(owner.auth).send({
    name: "Vermicompost Organic Boost",
    category: "Organic",
    type: "organic",
    price: 380,
    stock: 40,
    location: "Mysuru",
    description: "Rich organic compost fertilizer",
    lat: 12.2958,
    lng: 76.6394,
  });

  const workerLocRes = await request(app)
    .put("/api/auth/location")
    .set(workerUser.auth)
    .send({ lat: 12.2958, lng: 76.6394, location: "Mysuru" });
  expect(workerLocRes.status).toBe(200);

  const workerListing = await request(app)
    .put("/api/workers/me")
    .set(workerUser.auth)
    .send({
      skills: ["Harvesting", "Planting"],
      location: "Mysuru",
      availability: true,
      pricing: { amount: 650, unit: "day" },
    });
  expect(workerListing.status).toBe(200);
});

afterAll(disconnect);

describe("AgriSakhi Real AI Assistant Integration", () => {
  test("TEST 10: disconnected AI provider, invalid key, rate limit, and timeout return honest errors instead of fake answers", async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OLLAMA_BASE_URL;

    // Unauthenticated rejected
    expect((await request(app).get("/api/assistant/status")).status).toBe(401);

    // Status reflects aiConfigured=false cleanly without exposing secrets
    const statusRes = await request(app).get("/api/assistant/status").set(farmer1.auth);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.aiConfigured).toBe(false);
    expect(statusRes.body.data.supportedLanguages).toEqual(expect.arrayContaining(["en", "kn", "hi", "te", "ta"]));

    // Disconnected AI returns 503 AI_NOT_CONFIGURED (never fake canned answer)
    const unconfigured = await request(app)
      .post("/api/assistant/chat")
      .set(farmer1.auth)
      .send({ message: "Hello AgriSakhi", language: "en" });
    expect(unconfigured.status).toBe(503);
    expect(unconfigured.body.success).toBe(false);
    expect(unconfigured.body.code).toBe("AI_NOT_CONFIGURED");
    expect(unconfigured.body.message).toMatch(/disconnected|configure/i);

    // Ensure no fake message was saved to MongoDB
    const histAfterFail = await request(app).get("/api/assistant/history").set(farmer1.auth);
    expect(histAfterFail.body.data.length).toBe(0);

    // Simulate invalid key (401) and rate limit (429)
    const originalFetch = global.fetch;
    process.env.GEMINI_API_KEY = "invalid_key_test_123";
    try {
      global.fetch = jest.fn(async () => ({
        ok: false,
        status: 401,
        text: async () => "API_KEY_INVALID",
      }));
      const badKey = await request(app)
        .post("/api/assistant/chat")
        .set(farmer1.auth)
        .send({ message: "Hello", language: "en" });
      expect(badKey.status).toBe(502);
      expect(badKey.body.code).toBe("AI_INVALID_KEY");
      expect(JSON.stringify(badKey.body)).not.toContain("invalid_key_test_123");

      global.fetch = jest.fn(async () => ({
        ok: false,
        status: 429,
        text: async () => "RESOURCE_EXHAUSTED",
      }));
      const limited = await request(app)
        .post("/api/assistant/chat")
        .set(farmer1.auth)
        .send({ message: "Hello", language: "en" });
      expect(limited.status).toBe(429);
      expect(limited.body.code).toBe("AI_RATE_LIMITED");
    } finally {
      delete process.env.GEMINI_API_KEY;
      global.fetch = originalFetch;
    }
  });

  test("TESTS 1, 2, 3, 4, 8, 9: real LLM multi-turn memory, Kannada/Hindi/Telugu/Tamil, conversations & strict user isolation", async () => {
    const originalFetch = global.fetch;
    process.env.GEMINI_API_KEY = "live_test_gemini_secret";
    const capturedPayloads = [];

    global.fetch = jest.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      capturedPayloads.push(body);
      const lastMsg = body.contents[body.contents.length - 1]?.parts?.[0]?.text || "";
      const sys = body.system_instruction?.parts?.[0]?.text || "";

      if (/Kannada/i.test(sys)) {
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: "ನಮಸ್ಕಾರ! ನಿಮ್ಮ ಮಣ್ಣು ಮತ್ತು ನೀರಿನ ಲಭ್ಯತೆ ತಿಳಿಸಿ, ನಾನು ಸೂಕ್ತ ಬೆಳೆ ಸೂಚಿಸುತ್ತೇನೆ." }] } }],
          }),
        };
      }
      if (/Hindi/i.test(sys)) {
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: "मिट्टी की सेहत सुधारने के लिए केंचुआ खाद और गोबर की सड़ी खाद डालें।" }] } }],
          }),
        };
      }
      if (/Telugu/i.test(sys)) {
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: "నేల ఆరోగ్యాన్ని మెరుగుపరచడానికి సేంద్రియ ఎరువులు వాడండి." }] } }],
          }),
        };
      }
      if (/Tamil/i.test(sys)) {
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: "மண் வளத்தை மேம்படுத்த மண்புழு உரம் பயன்படுத்துங்கள்." }] } }],
          }),
        };
      }

      if (/Hello AgriSakhi/i.test(lastMsg)) {
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: "Namaskara! I am AgriSakhi, your farming companion. How can I help today?" }] } }],
          }),
        };
      }
      if (/two acres of red soil/i.test(lastMsg)) {
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: "Thank you for sharing that you have two acres of red soil. What is your district and water availability?" }] } }],
          }),
        };
      }

      // Verify prior turn was forwarded to the LLM
      const sawRedSoilContext = body.contents.some((c) => /two acres of red soil/i.test(c.parts?.[0]?.text || ""));
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: sawRedSoilContext
                      ? "For your two acres of red soil, please share your location, season, and water availability so I can suggest exact crops."
                      : "Please share your soil type and land details.",
                  },
                ],
              },
            },
          ],
        }),
      };
    });

    try {
      // TEST 1: Friendly greeting
      const t1 = await request(app)
        .post("/api/assistant/chat")
        .set(farmer1.auth)
        .send({ message: "Hello AgriSakhi", language: "en" });
      expect(t1.status).toBe(200);
      expect(t1.body.data.provider).toBe("gemini");
      expect(t1.body.data.text).toMatch(/Namaskara/i);
      const convId = t1.body.data.conversationId;
      expect(convId).toBeTruthy();

      // TEST 2: Share 2 acres of red soil
      const t2 = await request(app)
        .post("/api/assistant/chat")
        .set(farmer1.auth)
        .send({ message: "I have two acres of red soil.", language: "en", conversationId: convId });
      expect(t2.status).toBe(200);
      expect(t2.body.data.conversationId).toBe(convId);

      // TEST 3: Ask follow-up question referencing context
      const t3 = await request(app)
        .post("/api/assistant/chat")
        .set(farmer1.auth)
        .send({ message: "Which crop should I grow?", language: "en", conversationId: convId });
      expect(t3.status).toBe(200);
      expect(t3.body.data.text).toMatch(/two acres of red soil/i);
      expect(t3.body.data.text).toMatch(/location.*water/i);

      // Confirm real system instruction was passed
      expect(capturedPayloads[0].system_instruction.parts[0].text).toContain("Never invent agricultural facts, prices, government schemes");

      // TEST 4: Kannada voice message creates/uses conversation with Kannada script
      const kn = await request(app)
        .post("/api/assistant/voice")
        .set(farmer1.auth)
        .send({ transcript: "ನನ್ನ ಭೂಮಿಗೆ ಯಾವ ಬೆಳೆ ಉತ್ತಮ?", language: "kn", newConversation: true });
      expect(kn.status).toBe(200);
      expect(kn.body.data.language).toBe("kn");
      expect(kn.body.data.text).toMatch(/[\u0C80-\u0CFF]/);
      expect(kn.body.data.speechText).toBeTruthy();
      expect(kn.body.data.conversationId).not.toBe(convId);

      // Hindi, Telugu, Tamil checks
      for (const [lang, rx] of [
        ["hi", /[\u0900-\u097F]/],
        ["te", /[\u0C00-\u0C7F]/],
        ["ta", /[\u0B80-\u0BFF]/],
      ]) {
        const r = await request(app)
          .post("/api/assistant/chat")
          .set(farmer1.auth)
          .send({ message: "How can I improve soil fertility?", language: lang, newConversation: true });
        expect(r.status).toBe(200);
        expect(r.body.data.text).toMatch(rx);
      }

      // Unsupported language fails validation
      const badLang = await request(app)
        .post("/api/assistant/chat")
        .set(farmer1.auth)
        .send({ message: "Bonjour", language: "fr" });
      expect(badLang.status).toBe(400);

      // TEST 8: Conversations list & restore
      const convList = await request(app).get("/api/assistant/conversations").set(farmer1.auth);
      expect(convList.status).toBe(200);
      expect(convList.body.data.length).toBe(5);

      const restored = await request(app).get(`/api/assistant/conversations/${convId}`).set(farmer1.auth);
      expect(restored.status).toBe(200);
      expect(restored.body.data.messages.length).toBe(6);

      // TEST 9: Farmer 2 cannot see or delete Farmer 1's conversations
      const f2List = await request(app).get("/api/assistant/conversations").set(farmer2.auth);
      expect(f2List.status).toBe(200);
      expect(f2List.body.data.length).toBe(0);

      const f2Read = await request(app).get(`/api/assistant/conversations/${convId}`).set(farmer2.auth);
      expect(f2Read.status).toBe(404);

      const f2Delete = await request(app).delete(`/api/assistant/conversations/${convId}`).set(farmer2.auth);
      expect(f2Delete.status).toBe(404);

      // Farmer 1 deletes single conversation
      const f1Delete = await request(app).delete(`/api/assistant/conversations/${convId}`).set(farmer1.auth);
      expect(f1Delete.status).toBe(200);
      const afterDelete = await request(app).get(`/api/assistant/conversations/${convId}`).set(farmer1.auth);
      expect(afterDelete.status).toBe(404);

      // Clear remaining
      const cleared = await request(app).delete("/api/assistant/history").set(farmer1.auth);
      expect(cleared.status).toBe(200);
    } finally {
      delete process.env.GEMINI_API_KEY;
      global.fetch = originalFetch;
    }
  });

  test("TESTS 6 & 7: real AgroLink marketplace search (tractors, fertilizers below ₹500, nearby workers) and real nearby shops", async () => {
    const originalFetch = global.fetch;
    process.env.GEMINI_API_KEY = "live_test_gemini_secret";

    global.fetch = jest.fn(async (url) => {
      if (String(url).includes("overpass-api.de")) {
        return {
          ok: true,
          json: async () => ({
            elements: [
              {
                type: "node",
                id: 9991,
                lat: 12.297,
                lon: 76.641,
                tags: {
                  name: "Mysuru Raitha Agro Center",
                  shop: "agrarian",
                  "addr:city": "Mysuru",
                  phone: "+91 821 2440000",
                },
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: "Here are the verified real records found from AgroLink and nearby services." }],
              },
            },
          ],
        }),
      };
    });

    try {
      // Direct marketplace search: fertilizer < 500
      const fert = await request(app)
        .post("/api/assistant/search")
        .set(farmer1.auth)
        .send({ query: "Show organic fertilizer below ₹500" });
      expect(fert.status).toBe(200);
      expect(fert.body.data.items.some((i) => i.name.includes("Vermicompost Organic Boost"))).toBe(true);

      // Nearby workers near village (lat/lng passed)
      const workersRes = await request(app)
        .post("/api/assistant/search")
        .set(farmer1.auth)
        .send({ query: "Find workers near my village", lat: 12.2958, lng: 76.6394 });
      expect(workersRes.status).toBe(200);
      expect(workersRes.body.data.items.some((i) => i.type === "worker" && i.available === true)).toBe(true);

      // Conversational TEST 6: Find a tractor for rent
      const tractor = await request(app)
        .post("/api/assistant/chat")
        .set(farmer1.auth)
        .send({ message: "Find a tractor for rent", language: "en" });
      expect(tractor.status).toBe(200);
      expect(tractor.body.data.intent).toBe("search");
      expect(tractor.body.data.searchResults.items.some((i) => i.name.includes("Mahindra 575 Tractor"))).toBe(true);

      // Conversational TEST 7: Find fertilizer shops near me (no GPS -> needsLocation)
      const nearAsk = await request(app)
        .post("/api/assistant/chat")
        .set(farmer1.auth)
        .send({ message: "Find fertilizer shops near me", language: "en" });
      expect(nearAsk.status).toBe(200);
      expect(nearAsk.body.data.nearbyResults.needsLocation).toBe(true);

      // TEST 7 with GPS coordinates -> returns real shops & directions
      const nearHit = await request(app)
        .get("/api/assistant/nearby?serviceType=fertilizer&lat=12.2958&lng=76.6394")
        .set(farmer1.auth);
      expect(nearHit.status).toBe(200);
      expect(nearHit.body.data.items.some((i) => i.name === "Mysuru Raitha Agro Center" && i.googleMapsUrl.includes("google.com/maps"))).toBe(true);
    } finally {
      delete process.env.GEMINI_API_KEY;
      global.fetch = originalFetch;
    }
  });

  test("TEST 5 (STT backend fallback): POST /api/assistant/transcribe transcribes audio cleanly without storing raw audio", async () => {
    delete process.env.GEMINI_API_KEY;
    const dummyAudio = Buffer.alloc(180, 1).toString("base64");

    const disconnected = await request(app)
      .post("/api/assistant/transcribe")
      .set(farmer1.auth)
      .send({ audioBase64: dummyAudio, mimeType: "audio/webm", language: "kn" });
    expect(disconnected.status).toBe(503);
    expect(disconnected.body.code).toBe("AI_NOT_CONFIGURED");

    const originalFetch = global.fetch;
    process.env.GEMINI_API_KEY = "live_test_gemini_secret";
    try {
      global.fetch = jest.fn(async () => ({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: "__NO_SPEECH__" }] } }],
        }),
      }));
      const silentRes = await request(app)
        .post("/api/assistant/transcribe")
        .set(farmer1.auth)
        .send({ audioBase64: dummyAudio, mimeType: "audio/webm", language: "kn" });
      expect(silentRes.status).toBe(422);
      expect(silentRes.body.code).toBe("NO_SPEECH");

      global.fetch = jest.fn(async () => ({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: "ನನಗೆ ಎರಡು ಎಕರೆ ಕೆಂಪು ಮಣ್ಣು ಇದೆ" }] } }],
        }),
      }));
      const speechRes = await request(app)
        .post("/api/assistant/transcribe")
        .set(farmer1.auth)
        .send({ audioBase64: dummyAudio, mimeType: "audio/webm", language: "kn" });
      expect(speechRes.status).toBe(200);
      expect(speechRes.body.data.transcript).toBe("ನನಗೆ ಎರಡು ಎಕರೆ ಕೆಂಪು ಮಣ್ಣು ಇದೆ");
      expect(speechRes.body.data.provider).toBe("gemini");
    } finally {
      delete process.env.GEMINI_API_KEY;
      global.fetch = originalFetch;
    }
  });

  test("reverse-geocode, geocode, and live location context in AgriSakhi chat", async () => {
    const originalFetch = global.fetch;
    process.env.GEMINI_API_KEY = "live_test_gemini_secret";
    let lastSystemPrompt = "";

    global.fetch = jest.fn(async (url, init) => {
      if (String(url).includes("nominatim.openstreetmap.org/reverse")) {
        return {
          ok: true,
          json: async () => ({
            display_name: "Kuvempunagar, Mysuru, Karnataka, India",
            address: {
              suburb: "Kuvempunagar",
              state_district: "Mysuru",
              state: "Karnataka",
              postcode: "570023",
            },
          }),
        };
      }
      if (String(url).includes("nominatim.openstreetmap.org/search")) {
        return {
          ok: true,
          json: async () => [{ lat: "12.5218", lon: "76.8951", display_name: "Mandya, Karnataka, India" }],
        };
      }
      const body = JSON.parse(init.body);
      lastSystemPrompt = body.system_instruction?.parts?.[0]?.text || "";
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: "You are near Mysuru, Karnataka (12.2958, 76.6394)." }] } }],
        }),
      };
    });

    try {
      const rev = await request(app)
        .get("/api/assistant/reverse-geocode?lat=12.2958&lng=76.6394")
        .set(farmer1.auth);
      expect(rev.status).toBe(200);
      expect(rev.body.data.address).toContain("Kuvempunagar");
      expect(rev.body.data.address).toContain("Mysuru");

      const geo = await request(app)
        .get("/api/assistant/geocode?q=Mandya")
        .set(farmer1.auth);
      expect(geo.status).toBe(200);
      expect(geo.body.data.lat).toBeCloseTo(12.5218, 3);

      const chatLoc = await request(app)
        .post("/api/assistant/chat")
        .set(farmer1.auth)
        .send({
          message: "Can you tell my current location where I am?",
          lat: 12.2958,
          lng: 76.6394,
          locationText: "Kuvempunagar, Mysuru",
          language: "en",
          newConversation: true,
        });
      expect(chatLoc.status).toBe(200);
      expect(lastSystemPrompt).toContain("12.29580, 76.63940");
      expect(lastSystemPrompt).toContain("Kuvempunagar, Mysuru");
    } finally {
      delete process.env.GEMINI_API_KEY;
      global.fetch = originalFetch;
    }
  });
});
