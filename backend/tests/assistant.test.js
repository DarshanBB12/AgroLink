const { app, request, connect, disconnect, register } = require("./helpers");

let farmer1, farmer2, owner;

beforeAll(async () => {
  await connect("assistant");
  farmer1 = await register("farmer");
  farmer2 = await register("farmer");
  owner = await register("equipment_owner");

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
});

afterAll(disconnect);

describe("AgriSakhi AI Assistant", () => {
  test("requires authentication and status never exposes keys", async () => {
    expect((await request(app).get("/api/assistant/status")).status).toBe(401);
    const res = await request(app).get("/api/assistant/status").set(farmer1.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.assistantName).toBe("AgriSakhi");
    expect(res.body.data.online).toBe(true);
    expect(res.body.data.supportedLanguages).toEqual(expect.arrayContaining(["en", "kn", "hi", "te", "ta"]));
  });

  test("multi-turn conversational flow, Kannada/Hindi/Telugu/Tamil support, and history isolation", async () => {
    const t1 = await request(app)
      .post("/api/assistant/chat")
      .set(farmer1.auth)
      .send({ message: "Which crop is best for my land?", language: "en" });
    expect(t1.status).toBe(200);
    expect(t1.body.data.text).toMatch(/soil/i);

    const t2 = await request(app)
      .post("/api/assistant/chat")
      .set(farmer1.auth)
      .send({ message: "I have red soil and limited water", language: "en" });
    expect(t2.status).toBe(200);
    expect(t2.body.data.text).toMatch(/Ragi|Red Gram|Groundnut/i);

    const t3 = await request(app)
      .post("/api/assistant/chat")
      .set(farmer1.auth)
      .send({ message: "How much water does it need?", language: "en" });
    expect(t3.status).toBe(200);
    expect(t3.body.data.text).toMatch(/mm|drip|irrigation/i);

    // Kannada voice query
    const kn = await request(app)
      .post("/api/assistant/voice")
      .set(farmer1.auth)
      .send({ transcript: "ನನ್ನ ಭೂಮಿಗೆ ಯಾವ ಬೆಳೆ ಉತ್ತಮ?", language: "kn" });
    expect(kn.status).toBe(200);
    expect(kn.body.data.language).toBe("kn");
    expect(kn.body.data.text).toMatch(/[\u0C80-\u0CFF]/);
    expect(kn.body.data.speechText).toBeTruthy();

    // Hindi, Telugu, Tamil
    for (const [lang, rx] of [
      ["hi", /[\u0900-\u097F]/],
      ["te", /[\u0C00-\u0C7F]/],
      ["ta", /[\u0B80-\u0BFF]/],
    ]) {
      const r = await request(app)
        .post("/api/assistant/chat")
        .set(farmer1.auth)
        .send({ message: "How can I improve soil health?", language: lang });
      expect(r.status).toBe(200);
      expect(r.body.data.text).toMatch(rx);
    }

    // Farmer 2 must NOT see Farmer 1's conversation history
    const h1 = await request(app).get("/api/assistant/history").set(farmer1.auth);
    const h2 = await request(app).get("/api/assistant/history").set(farmer2.auth);
    expect(h1.body.data.length).toBeGreaterThanOrEqual(8);
    expect(h2.body.data.length).toBe(0);

    // Clear Farmer 1 history
    const cleared = await request(app).delete("/api/assistant/history").set(farmer1.auth);
    expect(cleared.status).toBe(200);
    const h1After = await request(app).get("/api/assistant/history").set(farmer1.auth);
    expect(h1After.body.data.length).toBe(0);
  });

  test("opt-out disables saving conversation history to MongoDB", async () => {
    const pref = await request(app)
      .put("/api/assistant/preferences")
      .set(farmer2.auth)
      .send({ aiHistoryOptIn: false });
    expect(pref.status).toBe(200);

    await request(app)
      .post("/api/assistant/chat")
      .set(farmer2.auth)
      .send({ message: "How do I control pests?", language: "en" });

    const hist = await request(app).get("/api/assistant/history").set(farmer2.auth);
    expect(hist.body.historyOptIn).toBe(false);
    expect(hist.body.data.length).toBe(0);
  });

  test("smart marketplace search parses natural language and returns real MongoDB records", async () => {
    const fert = await request(app)
      .post("/api/assistant/search")
      .set(farmer1.auth)
      .send({ query: "Show organic fertilizer under ₹500" });
    expect(fert.status).toBe(200);
    expect(fert.body.data.items.some((i) => i.name.includes("Vermicompost Organic Boost"))).toBe(true);
    expect(fert.body.data.marketplaceUrl).toContain("/dashboard/farmer/fertilizers");

    const tractor = await request(app)
      .post("/api/assistant/chat")
      .set(farmer1.auth)
      .send({ message: "Find a tractor for rent", language: "en" });
    expect(tractor.status).toBe(200);
    expect(tractor.body.data.intent).toBe("search");
    expect(tractor.body.data.searchResults.items.some((i) => i.name.includes("Mahindra 575 Tractor"))).toBe(true);

    // Query matching zero listings returns empty list (never fabricates fake listings)
    const none = await request(app)
      .post("/api/assistant/search")
      .set(farmer1.auth)
      .send({ query: "Show fertilizer under ₹10" });
    expect(none.status).toBe(200);
    expect(none.body.data.items.length).toBe(0);
  });

  test("nearby search asks for location if missing, and searches real coordinates without inventing shops", async () => {
    const noLoc = await request(app).get("/api/assistant/nearby?serviceType=fertilizer").set(farmer1.auth);
    expect(noLoc.status).toBe(200);
    expect(noLoc.body.data.needsLocation).toBe(true);
    expect(noLoc.body.data.items.length).toBe(0);

    // Mock external Overpass fetch cleanly so test is deterministic and tests Google Maps URL + real DB geospatial merge
    const originalFetch = global.fetch;
    global.fetch = jest.fn(async () => ({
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
    }));

    try {
      const res = await request(app)
        .get("/api/assistant/nearby?serviceType=fertilizer&lat=12.2958&lng=76.6394")
        .set(farmer1.auth);
      expect(res.status).toBe(200);
      expect(res.body.data.needsLocation).toBe(false);
      expect(res.body.data.items.some((i) => i.name === "Mysuru Raitha Agro Center" && i.googleMapsUrl.includes("google.com/maps"))).toBe(true);
      expect(res.body.data.items.some((i) => i.source === "AgroLink Marketplace")).toBe(true);
    } finally {
      global.fetch = originalFetch;
    }
  });

  test("configurable Gemini AI provider uses GEMINI_API_KEY from backend env cleanly", async () => {
    const originalFetch = global.fetch;
    process.env.GEMINI_API_KEY = "test_gemini_secret_key";
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: "Grow Ragi and apply compost safely." }] } }],
      }),
    }));

    try {
      const statusRes = await request(app).get("/api/assistant/status").set(farmer1.auth);
      expect(statusRes.body.data.aiConfigured).toBe(true);
      expect(statusRes.body.data.provider).toBe("gemini");
      expect(JSON.stringify(statusRes.body)).not.toContain("test_gemini_secret_key");

      const chatRes = await request(app)
        .post("/api/assistant/chat")
        .set(farmer1.auth)
        .send({ message: "Advise on dryland crop", language: "en" });
      expect(chatRes.status).toBe(200);
      expect(chatRes.body.data.provider).toBe("gemini");
      expect(chatRes.body.data.text).toBe("Grow Ragi and apply compost safely.");
    } finally {
      delete process.env.GEMINI_API_KEY;
      global.fetch = originalFetch;
    }
  });
});
