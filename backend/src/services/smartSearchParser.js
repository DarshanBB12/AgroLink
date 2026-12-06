const { searchAll, searchType } = require("./marketplace");

const NUMBER_WORDS = {
  equipment: ["tractor", "harvester", "tiller", "rotavator", "plough", "sprayer", "irrigation", "pump", "drone", "seeder", "machine", "equipment", "rent", "ಟ್ರ್ಯಾಕ್ಟರ್", "उपकरण", "यंत्र", "டிராக்டர்", "ట్రాక్టర్"],
  fertilizer: ["fertilizer", "fertiliser", "urea", "dap", "npk", "potash", "compost", "manure", "organic", "bio", "ಗೊಬ್ಬರ", "खाद", "उर्वरक", "உரம்", "ఎరువు"],
  seed: ["seed", "seeds", "variety", "sapling", "hybrid", "ಬೀಜ", "बीज", "விதை", "విత్తనం"],
  worker: ["worker", "workers", "labour", "labor", "helper", "hire", "harvesting", "planting", "spraying", "ಕೆಲಸಗಾರ", "मजदूर", "श्रमिक", "தொழிலாளி", "కూలీ"],
};

const FERTILIZER_TYPES = ["organic", "bio", "chemical", "compost"];

const parseNaturalSearch = (rawQuery, user) => {
  const original = String(rawQuery || "").trim();
  const q = original.toLowerCase();

  let type = "all";
  for (const [kind, words] of Object.entries(NUMBER_WORDS)) {
    if (words.some((w) => q.includes(w))) {
      type = kind;
      break;
    }
  }

  let maxPrice;
  let minPrice;
  const underMatch = q.match(/(?:under|below|less than|upto|up to|max|<=?)\s*(?:₹|rs\.?|inr)?\s*(\d{2,7})/i);
  if (underMatch) maxPrice = Number(underMatch[1]);

  const overMatch = q.match(/(?:above|over|more than|min|>=?)\s*(?:₹|rs\.?|inr)?\s*(\d{2,7})/i);
  if (overMatch) minPrice = Number(overMatch[1]);

  const betweenMatch = q.match(/between\s*(?:₹|rs\.?|inr)?\s*(\d{2,7})\s*(?:and|to|-)\s*(?:₹|rs\.?|inr)?\s*(\d{2,7})/i);
  if (betweenMatch) {
    minPrice = Number(betweenMatch[1]);
    maxPrice = Number(betweenMatch[2]);
  }

  const available = /(available|tomorrow|today|free|now|ready)/i.test(q) ? "true" : undefined;

  let fertilizerType;
  for (const ft of FERTILIZER_TYPES) {
    if (q.includes(ft)) {
      fertilizerType = ft;
      if (type === "all") type = "fertilizer";
      break;
    }
  }

  const useNearby = /(near me|nearby|near my village|around me|closest|nearest|ಹತ್ತಿರ|पास|அருகில்|దగ్గర)/i.test(q);

  // Extract meaningful search keywords (remove boilerplate filler words)
  const stopWords = new Set([
    "find", "show", "me", "a", "an", "the", "for", "rent", "to", "buy", "in", "on", "of",
    "near", "nearby", "my", "village", "suitable", "under", "below", "above", "between",
    "and", "with", "available", "tomorrow", "today", "please", "want", "need", "looking",
    "owner", "owners", "shop", "shops", "rs", "inr", "price", "cost",
  ]);

  const cleanedTokens = q
    .replace(/₹\s*\d+/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((tok) => tok && !stopWords.has(tok) && !/^\d+$/.test(tok));

  // If the token is just the generic type word ("tractor" vs "equipment", "fertilizer", "workers"),
  // keep specific product nouns like "tractor", "irrigation", "red soil" -> "red", while removing pure type nouns
  const genericTypeNouns = new Set(["equipment", "equipments", "fertilizer", "fertilizers", "seed", "seeds", "worker", "workers", "labour", "labor"]);
  const keywordTokens = cleanedTokens.filter((tok) => !genericTypeNouns.has(tok));
  const searchKeyword = keywordTokens.join(" ").trim();

  const filters = {
    type,
    q: searchKeyword || undefined,
    maxPrice,
    minPrice,
    available,
    fertilizerType,
    limit: 6,
    page: 1,
  };

  if (useNearby && user?.geo?.coordinates?.length === 2) {
    filters.lng = user.geo.coordinates[0];
    filters.lat = user.geo.coordinates[1];
    filters.radius = 50;
    filters.sort = "distance";
  }

  return filters;
};

const runSmartMarketplaceSearch = async (queryText, user) => {
  const filters = parseNaturalSearch(queryText, user);
  let res;
  if (filters.type === "all") {
    res = await searchAll(filters);
  } else {
    res = await searchType(filters.type, filters);
    // If specific keyword yielded 0 hits on a specific category (e.g. "soil" in seed description vs general),
    // try broader category search without keyword if price/fertType filters exist
    if (res.items.length === 0 && filters.q && (filters.maxPrice || filters.fertilizerType || filters.available)) {
      const relaxed = { ...filters, q: undefined };
      const retry = await searchType(filters.type, relaxed);
      if (retry.items.length > 0) {
        res = retry;
        filters.q = undefined;
      }
    }
  }

  const routeMap = {
    equipment: "/dashboard/farmer/equipment",
    worker: "/dashboard/farmer/workers",
    seed: "/dashboard/farmer/seeds",
    fertilizer: "/dashboard/farmer/fertilizers",
    all: "/dashboard/farmer/search",
  };
  const rolePrefix =
    user?.role === "worker"
      ? "/dashboard/worker"
      : user?.role === "equipment_owner"
      ? "/dashboard/owner"
      : user?.role === "admin"
      ? "/dashboard/admin"
      : "/dashboard/farmer";

  const targetPage =
    user?.role === "farmer"
      ? `${routeMap[filters.type] || "/dashboard/farmer/search"}${filters.q ? `?q=${encodeURIComponent(filters.q)}` : ""}`
      : `${rolePrefix}/map`;

  return {
    filters,
    items: res.items || [],
    total: res.pagination?.total ?? (res.items?.length || 0),
    marketplaceUrl: targetPage,
  };
};

module.exports = { parseNaturalSearch, runSmartMarketplaceSearch };
