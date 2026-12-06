import type { QueryClient } from "@tanstack/react-query";
import { clearLocationApi, saveLocationApi, type AppUser } from "./profile";
import { geocodeAddressApi, reverseGeocodeApi } from "./assistant";

const LOCATION_QUERY_KEYS = [
  ["weather"],
  ["marketplace-map"],
  ["listings"],
  ["marketplace"],
  ["equipment"],
  ["workers"],
  ["seeds"],
  ["fertilizers"],
  ["farmer-dashboard"],
  ["provider-dashboard"],
  ["agrisakhi-status"],
];

export const invalidateLocationQueries = (qc: QueryClient) => {
  for (const key of LOCATION_QUERY_KEYS) {
    void qc.invalidateQueries({ queryKey: key });
  }
};

export const syncUserGpsLocation = async ({
  lat,
  lng,
  qc,
  setUserFromServer,
}: {
  lat: number;
  lng: number;
  qc: QueryClient;
  setUserFromServer: (user: AppUser) => void;
}) => {
  const fixedLat = Number(lat.toFixed(6));
  const fixedLng = Number(lng.toFixed(6));

  let resolvedAddress: string | undefined;
  try {
    const rev = await reverseGeocodeApi(fixedLat, fixedLng);
    if (rev?.address) resolvedAddress = rev.address;
  } catch {
    // Keep coordinates even if reverse-geocoder is unreachable
  }

  const updated = await saveLocationApi({
    lat: fixedLat,
    lng: fixedLng,
    address: resolvedAddress,
    source: "gps",
  });
  setUserFromServer(updated);
  invalidateLocationQueries(qc);
  return { user: updated, resolvedAddress: updated.location || resolvedAddress || "" };
};

export const syncUserManualLocation = async ({
  address,
  explicitCoords,
  qc,
  setUserFromServer,
}: {
  address: string;
  explicitCoords?: { lat: number; lng: number };
  qc: QueryClient;
  setUserFromServer: (user: AppUser) => void;
}) => {
  const cleanAddress = address.trim();
  let coords = explicitCoords;

  if (!coords && cleanAddress) {
    try {
      const geo = await geocodeAddressApi(cleanAddress);
      if (geo && typeof geo.lat === "number" && typeof geo.lng === "number") {
        coords = { lat: Number(geo.lat.toFixed(6)), lng: Number(geo.lng.toFixed(6)) };
      }
    } catch {
      // Save text address even if geocoding service is unreachable
    }
  }

  const updated = await saveLocationApi({
    address: cleanAddress,
    ...(coords ? { lat: coords.lat, lng: coords.lng, source: "manual" as const } : {}),
  });
  setUserFromServer(updated);
  invalidateLocationQueries(qc);
  return updated;
};

export const syncClearUserLocation = async ({
  qc,
  setUserFromServer,
}: {
  qc: QueryClient;
  setUserFromServer: (user: AppUser) => void;
}) => {
  const updated = await clearLocationApi();
  setUserFromServer(updated);
  invalidateLocationQueries(qc);
  return updated;
};
