import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Crosshair, Loader2, MapPin, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useGeolocation, type GeoStatus } from "@/hooks/useGeolocation";
import { getErrorMessage } from "@/lib/api";
import { CITIES } from "@/lib/cities";
import { syncClearUserLocation, syncUserGpsLocation, syncUserManualLocation } from "@/services/locationSync";

const ERROR_KEYS: Partial<Record<GeoStatus, string>> = {
  denied: "app.location.denied",
  unavailable: "app.location.unavailable",
  timeout: "app.location.timeout",
  unsupported: "app.location.unsupported",
  error: "app.location.error",
};

// Detect (with explicit consent), enter manually, update or remove the signed-in user's saved location.
export const LocationControl = ({ compact = false, onSaved }: { compact?: boolean; onSaved?: () => void }) => {
  const { user, setUserFromServer } = useAuth();
  const { t } = useLanguage();
  const qc = useQueryClient();
  const { status, locate, reset } = useGeolocation();
  const [saving, setSaving] = useState(false);
  const [manual, setManual] = useState("");
  const [accuracyMeters, setAccuracyMeters] = useState<number | null>(null);

  const detect = async () => {
    const pos = await locate();
    if (!pos) return;
    setAccuracyMeters(Math.round(pos.accuracy));
    setSaving(true);
    try {
      const { resolvedAddress } = await syncUserGpsLocation({
        lat: pos.lat,
        lng: pos.lng,
        qc,
        setUserFromServer,
      });
      toast.success(resolvedAddress ? `${t("app.location.saved")}: ${resolvedAddress}` : t("app.location.saved"));
      onSaved?.();
      reset();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const pickCity = async (name: string) => {
    const city = CITIES.find((c) => c.name === name);
    if (!city) return;
    setAccuracyMeters(null);
    setSaving(true);
    try {
      await syncUserManualLocation({
        address: city.name,
        explicitCoords: { lat: city.lat, lng: city.lng },
        qc,
        setUserFromServer,
      });
      toast.success(t("app.location.saved"));
      onSaved?.();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const saveText = async () => {
    const value = manual.trim();
    if (!value) return toast.error(t("app.location.enterAddress"));
    setAccuracyMeters(null);
    setSaving(true);
    try {
      await syncUserManualLocation({ address: value, qc, setUserFromServer });
      setManual("");
      toast.success(t("app.location.saved"));
      onSaved?.();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setAccuracyMeters(null);
    setSaving(true);
    try {
      await syncClearUserLocation({ qc, setUserFromServer });
      toast.success(t("app.location.removed"));
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const errorKey = ERROR_KEYS[status];

  return (
    <div className={compact ? "space-y-3" : "agro-card space-y-4 p-4"}>
      <div className="flex items-start gap-2">
        <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">{t("app.location.title")}</p>
          <p className="text-sm text-muted-foreground" data-testid="saved-location">
            {user?.location || t("app.location.notSet")}
            {user?.coordinates && (
              <span className="ml-1 text-xs">
                ({user.locationSource === "gps" ? t("app.location.sourceGps") : t("app.location.sourceManual")})
              </span>
            )}
          </p>
        </div>
        {(user?.coordinates || user?.location) && (
          <Button variant="ghost" size="icon" onClick={remove} disabled={saving} aria-label={t("app.location.remove")}>
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>

      <div className="space-y-2">
        <Button onClick={detect} disabled={saving || status === "locating"} className="w-full gap-2">
          {status === "locating" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crosshair className="h-4 w-4" />}
          {status === "locating" ? t("app.location.locating") : t("app.location.detect")}
        </Button>
        <p className="text-xs text-muted-foreground">{t("app.location.consent")}</p>
        {accuracyMeters !== null && accuracyMeters > 3000 && (
          <p className="rounded-md bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-300">
            Browser reported approximate Wi-Fi/network accuracy (~{Math.round(accuracyMeters / 1000)} km). On desktop PCs, type your exact village or PIN code below for precise map, weather, and AgriSakhi results.
          </p>
        )}
        {errorKey && (
          <p role="alert" className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
            {t(errorKey)} {t("app.location.useManual")}
          </p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="city-pick">{t("app.location.pickCity")}</Label>
          <Select onValueChange={(v) => void pickCity(v)} disabled={saving}>
            <SelectTrigger id="city-pick"><SelectValue placeholder={t("app.location.pickCityPlaceholder")} /></SelectTrigger>
            <SelectContent>
              {CITIES.map((c) => (
                <SelectItem key={c.name} value={c.name}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="manual-loc">{t("app.location.typeAddress")}</Label>
          <div className="flex gap-2">
            <Input
              id="manual-loc"
              value={manual}
              maxLength={200}
              onChange={(e) => setManual(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void saveText()}
              placeholder={t("app.location.addressPlaceholder")}
            />
            <Button variant="outline" onClick={() => void saveText()} disabled={saving}>{t("app.common.save")}</Button>
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t("app.location.privacy")}</p>
    </div>
  );
};
