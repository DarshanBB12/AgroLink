const { searchAll, searchType } = require("./marketplace");
const { parseCoords } = require("../utils/geo");

const EARTH_RADIUS_KM = 6371;
const toRad = (deg) => (deg * Math.PI) / 180;
const haversineKm = (lat1, lng1, lat2, lng2) => {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
};

const mapsUrl = (lat, lng) =>
  typeof lat === "number" && typeof lng === "number"
    ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
    : null;

const SERVICE_FILTERS = {
  fertilizer: ["agrarian", "farm", "garden_centre", "country_store"],
  seed: ["agrarian", "farm", "garden_centre", "country_store"],
  tractor: ["agrarian", "car_repair", "hardware"],
  equipment: ["agrarian", "hardware", "farm"],
  veterinary: ["veterinary"],
  office: ["government", "agricultural"],
  soil_lab: ["laboratory", "agricultural"],
  irrigation: ["hardware", "agrarian", "garden_centre"],
  market: ["marketplace"],
  all: ["agrarian", "farm", "garden_centre", "veterinary", "marketplace", "hardware"],
};

const detectServiceCategory = (text = "") => {
  const q = text.toLowerCase();
  if (/fertilizer|fertiliser|urea|dap|ಗೊಬ್ಬರ|खाद|உரம்|ఎరువు/i.test(q)) return "fertilizer";
  if (/seed|ಬೀಜ|बीज|விதை|విత్తనం/i.test(q)) return "seed";
  if (/tractor|ಟ್ರ್ಯಾಕ್ಟರ್|ट्रैक्टर|டிராக்டர்|ట్రాక్టర్/i.test(q)) return "tractor";
  if (/equipment|machinery|machine|harvester|tiller|pump/i.test(q)) return "equipment";
  if (/worker|labour|labor|ಹೊಲದ ಕೆಲಸ|मजदूर/i.test(q)) return "worker";
  if (/vet|veterinary|animal|cattle|livestock|ಪಶು|पशु/i.test(q)) return "veterinary";
  if (/soil\s*test|lab|laboratory|ಮಣ್ಣು ಪರೀಕ್ಷೆ/i.test(q)) return "soil_lab";
  if (/office|kvk|krishi|extension|ಸಂಪರ್ಕ ಕೇಂದ್ರ|कृषि विज्ञान/i.test(q)) return "office";
  if (/irrigation|drip|sprinkler|ಹನಿ ನೀರಾವರಿ|सिंचाई/i.test(q)) return "irrigation";
  if (/market|mandi|apmc|ಮಾರುಕಟ್ಟೆ|ಮಂಡಿ|मंडी/i.test(q)) return "market";
  return "all";
};

const geocodeLocation = async (locationText) => {
  const q = String(locationText || "").trim();
  if (!q) return null;
  const fetchGeo = async (countryFilter) => {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1${countryFilter ? "&countrycodes=in" : ""}&q=${encodeURIComponent(q)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "AgroLink-SmartFarm/1.0 (agrisakhi-nearby)" },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const list = await res.json();
      if (!Array.isArray(list) || list.length === 0) return null;
      const hit = list[0];
      return {
        lat: Number(hit.lat),
        lng: Number(hit.lon),
        displayName: hit.display_name || q,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
  return (await fetchGeo(true)) || (await fetchGeo(false));
};

const reverseGeocodeCoords = async (lat, lng) => {
  const coords = parseCoords(lat, lng);
  if (!coords) return null;
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${coords.lat}&lon=${coords.lng}&zoom=16&addressdetails=1`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "AgroLink-SmartFarm/1.0 (agrisakhi-reverse-geo)" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    const addr = json?.address || {};
    const locality =
      addr.village ||
      addr.suburb ||
      addr.neighbourhood ||
      addr.town ||
      addr.city_district ||
      addr.city ||
      "";
    const district = addr.state_district || addr.county || addr.city || "";
    const state = addr.state || "";
    const postcode = addr.postcode || "";

    const parts = [];
    for (const part of [locality, district, state]) {
      const trimmed = String(part || "").trim();
      if (trimmed && !parts.some((p) => p.toLowerCase() === trimmed.toLowerCase())) {
        parts.push(trimmed);
      }
    }
    const shortLabel = parts.join(", ") + (postcode ? ` ${postcode}` : "");
    return {
      lat: coords.lat,
      lng: coords.lng,
      address: shortLabel || json?.display_name || `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`,
      displayName: json?.display_name || shortLabel || "",
      locality: locality || district || "",
      district,
      state,
      postcode,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const buildOverpassQuery = (lat, lng, radiusMeters, serviceType) => {
  const filters = [];
  if (serviceType === "veterinary" || serviceType === "all") {
    filters.push(`node["amenity"="veterinary"](around:${radiusMeters},${lat},${lng});`);
    filters.push(`way["amenity"="veterinary"](around:${radiusMeters},${lat},${lng});`);
  }
  if (serviceType === "market" || serviceType === "all") {
    filters.push(`node["amenity"="marketplace"](around:${radiusMeters},${lat},${lng});`);
    filters.push(`way["amenity"="marketplace"](around:${radiusMeters},${lat},${lng});`);
  }
  if (serviceType === "office" || serviceType === "soil_lab" || serviceType === "all") {
    filters.push(`node["office"~"government|agricultural"](around:${radiusMeters},${lat},${lng});`);
    filters.push(`node["name"~"Krishi|KVK|Soil|Agriculture|Raitha|Mandi|APMC",i](around:${radiusMeters},${lat},${lng});`);
  }
  if (["fertilizer", "seed", "tractor", "equipment", "irrigation", "all"].includes(serviceType)) {
    const shopList = (SERVICE_FILTERS[serviceType] || SERVICE_FILTERS.all).join("|");
    filters.push(`node["shop"~"${shopList}"](around:${radiusMeters},${lat},${lng});`);
    filters.push(`way["shop"~"${shopList}"](around:${radiusMeters},${lat},${lng});`);
    filters.push(`node["name"~"Agro|Agri|Fertilizer|Seed|Krishi|Kisan|Rythu|Tractor|Irrigation|Nursery",i](around:${radiusMeters},${lat},${lng});`);
  }
  return `[out:json][timeout:12];(${filters.join("")});out center 25;`;
};

const searchOpenStreetMap = async (lat, lng, radiusKm, serviceType) => {
  const radiusMeters = Math.min(Math.max(Number(radiusKm) || 15, 2), 50) * 1000;
  const query = buildOverpassQuery(lat, lng, radiusMeters, serviceType);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "AgroLink-SmartFarm/1.0",
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    if (!res.ok) return { items: [], osmReachable: false };
    const json = await res.json();
    const elements = Array.isArray(json?.elements) ? json.elements : [];
    const seen = new Set();
    const mapped = [];

    for (const el of elements) {
      const tags = el.tags || {};
      const name = tags.name || tags["name:en"];
      if (!name) continue;
      const pLat = el.lat ?? el.center?.lat;
      const pLng = el.lon ?? el.center?.lon;
      if (typeof pLat !== "number" || typeof pLng !== "number") continue;

      const dedupKey = `${name.toLowerCase()}-${pLat.toFixed(3)}-${pLng.toFixed(3)}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      const addrParts = [tags["addr:street"], tags["addr:suburb"], tags["addr:city"] || tags["addr:town"] || tags["addr:village"], tags["addr:postcode"]].filter(Boolean);
      const address = addrParts.join(", ") || tags["addr:full"] || "Location on OpenStreetMap";
      const phone = tags.phone || tags["contact:phone"] || tags["contact:mobile"] || null;
      const category = tags.amenity || tags.shop || tags.office || "Agricultural Service";

      mapped.push({
        id: `osm-${el.type}-${el.id}`,
        name,
        category: String(category).replace(/_/g, " "),
        address,
        distanceKm: haversineKm(lat, lng, pLat, pLng),
        phone,
        lat: pLat,
        lng: pLng,
        googleMapsUrl: `https://www.google.com/maps/dir/?api=1&destination=${pLat},${pLng}`,
        source: "OpenStreetMap",
      });
    }

    mapped.sort((a, b) => a.distanceKm - b.distanceKm);
    return { items: mapped.slice(0, 12), osmReachable: true };
  } catch {
    return { items: [], osmReachable: false };
  } finally {
    clearTimeout(timer);
  }
};

const searchGooglePlaces = async (lat, lng, radiusKm, serviceType) => {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) return null;
  const keywordMap = {
    fertilizer: "fertilizer shop agricultural",
    seed: "agriculture seed shop",
    tractor: "tractor rental agriculture equipment",
    equipment: "agricultural equipment rental",
    veterinary: "veterinary clinic livestock",
    office: "agriculture office krishi vigyan kendra",
    soil_lab: "soil testing laboratory agriculture",
    irrigation: "drip irrigation equipment supplier",
    market: "APMC agricultural market mandi",
    all: "agricultural fertilizer seed shop tractor",
  };
  const radius = Math.min(Math.max(Number(radiusKm) || 15, 1), 50) * 1000;
  const url = `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${lat},${lng}&radius=${radius}&keyword=${encodeURIComponent(keywordMap[serviceType] || keywordMap.all)}&key=${apiKey}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const json = await res.json();
    if (!Array.isArray(json.results)) return null;
    return json.results.slice(0, 12).map((p) => {
      const pLat = p.geometry?.location?.lat;
      const pLng = p.geometry?.location?.lng;
      return {
        id: `gplace-${p.place_id}`,
        name: p.name,
        category: serviceType === "all" ? "Agricultural Service" : serviceType.replace(/_/g, " "),
        address: p.vicinity || "Nearby location",
        distanceKm: typeof pLat === "number" && typeof pLng === "number" ? haversineKm(lat, lng, pLat, pLng) : null,
        phone: null,
        lat: pLat,
        lng: pLng,
        googleMapsUrl: mapsUrl(pLat, pLng),
        source: "Google Places",
      };
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const findNearbyServices = async ({ lat, lng, locationText, serviceType = "all", radiusKm = 20, user }) => {
  let coords = parseCoords(lat, lng);
  let resolvedPlace = locationText ? String(locationText).trim() : user?.location || "";

  if (!coords && locationText) {
    const geo = await geocodeLocation(locationText);
    if (geo) {
      coords = { lat: geo.lat, lng: geo.lng };
      resolvedPlace = geo.displayName;
    }
  } else if (!coords && user?.geo?.coordinates?.length === 2) {
    coords = { lng: user.geo.coordinates[0], lat: user.geo.coordinates[1] };
  }

  if (!coords) {
    return {
      needsLocation: true,
      resolvedLocation: resolvedPlace || null,
      serviceType,
      items: [],
      agrolinkItems: [],
      sourceNote: "Please share your GPS location or enter a village, town, district, or PIN code.",
    };
  }

  const normalizedType = detectServiceCategory(serviceType);

  // 1. Search AgroLink's real MongoDB geospatial listings
  const agrolinkTypeMap = {
    fertilizer: "fertilizer",
    seed: "seed",
    tractor: "equipment",
    equipment: "equipment",
    worker: "worker",
    irrigation: "equipment",
  };
  const dbType = agrolinkTypeMap[normalizedType];
  const dbParams = {
    lat: coords.lat,
    lng: coords.lng,
    radius: radiusKm,
    limit: 6,
    sort: "distance",
  };
  const dbRes = await (dbType ? searchType(dbType, dbParams) : searchAll(dbParams)).catch(() => ({ items: [] }));

  const agrolinkItems = (dbRes.items || []).map((item) => ({
    id: `agrolink-${item.type}-${item.id}`,
    listingId: item.id,
    listingType: item.type,
    name: item.name,
    category: `${item.type} · ${item.category}`,
    address: item.location || "AgroLink Verified Provider",
    distanceKm: item.distanceKm,
    phone: null,
    price: item.price,
    priceUnit: item.priceUnit,
    lat: item.coordinates?.lat ?? null,
    lng: item.coordinates?.lng ?? null,
    googleMapsUrl:
      item.coordinates?.lat != null && item.coordinates?.lng != null
        ? `https://www.google.com/maps/dir/?api=1&destination=${item.coordinates.lat},${item.coordinates.lng}`
        : null,
    source: "AgroLink Marketplace",
  }));

  // 2. Search real external businesses (Google Places if key set, else OpenStreetMap Overpass)
  let externalItems = await searchGooglePlaces(coords.lat, coords.lng, radiusKm, normalizedType);
  let externalProvider = "Google Places";
  let externalReachable = Boolean(externalItems);

  if (!externalItems && normalizedType !== "worker") {
    const osm = await searchOpenStreetMap(coords.lat, coords.lng, radiusKm, normalizedType);
    externalItems = osm.items;
    externalProvider = "OpenStreetMap";
    externalReachable = osm.osmReachable;
  } else if (!externalItems) {
    externalItems = [];
    externalReachable = true;
  }

  const combined = [...agrolinkItems, ...(externalItems || [])];

  return {
    needsLocation: false,
    coordinates: coords,
    resolvedLocation: resolvedPlace || `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`,
    serviceType: normalizedType,
    radiusKm,
    items: combined,
    agrolinkCount: agrolinkItems.length,
    externalCount: (externalItems || []).length,
    externalProvider,
    externalReachable,
  };
};

module.exports = { findNearbyServices, geocodeLocation, reverseGeocodeCoords, detectServiceCategory, haversineKm };
