import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { CalendarDays, Check, Copy, Loader2, MapPin, Star, Tag, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/contexts/LanguageContext";
import { getErrorMessage } from "@/lib/api";
import { estimatePrice, formatDate, formatDistance, formatINR, todayISO } from "@/lib/format";
import { createOrder } from "@/services/orders";
import { getActiveOffers, validateCouponApi, type CouponPreview } from "@/services/offers";
import { equipmentAvailability } from "@/services/marketplace";
import type { Listing } from "@/types/api";

interface Props {
  listing: Listing | null;
  onClose: () => void;
  canOrder: boolean; // only farmers can book/buy
}

// Details for a search result plus the relevant action: book equipment, hire a worker, or buy seeds/fertilizer.
export const ListingDialog = ({ listing, onClose, canOrder }: Props) => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [start, setStart] = useState(todayISO());
  const [end, setEnd] = useState(todayISO());
  const [hours, setHours] = useState(1);
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<CouponPreview | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isProduct = listing?.type === "seed" || listing?.type === "fertilizer";
  const isHourly = listing?.priceUnit === "hour";
  const datesValid = Boolean(start) && (isHourly || end >= start) && start >= todayISO();

  useEffect(() => {
    setAppliedCoupon(null);
    setCouponInput("");
    setCouponError(null);
    setError(null);
  }, [listing?.id]);

  // Clear applied coupon if quantity/dates change so stale discounts are re-verified cleanly
  useEffect(() => {
    if (appliedCoupon) {
      setAppliedCoupon(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quantity, hours, start, end]);

  const offersQuery = useQuery({
    queryKey: ["offers", "active", listing?.type],
    queryFn: () => getActiveOffers(listing?.type),
    enabled: Boolean(listing && canOrder),
    retry: false,
  });

  const availability = useQuery({
    queryKey: ["availability", listing?.id, start, isHourly ? start : end],
    queryFn: () => equipmentAvailability(listing!.id, start, isHourly ? start : end),
    enabled: Boolean(listing && listing.type === "equipment" && datesValid),
  });
  const conflict = availability.data?.requested && !availability.data.requested.available;

  const estimate = useMemo(
    () => (listing ? estimatePrice({ unitPrice: listing.price, unit: listing.priceUnit, type: listing.type, quantity, hours, start, end, discount: Number(listing.details.discount || 0) }) : null),
    [listing, quantity, hours, start, end]
  );
  const stock = Number(listing?.details.stock ?? Infinity);
  const qtyInvalid = isProduct && (!Number.isInteger(quantity) || quantity < 1 || quantity > stock);

  if (!listing) return null;

  const applyCoupon = async (codeOverride?: string) => {
    const code = (codeOverride ?? couponInput).trim().toUpperCase();
    if (!code) return;
    setCouponError(null);
    setCouponBusy(true);
    try {
      const preview = await validateCouponApi({
        code,
        type: listing.type,
        itemId: listing.id,
        quantity,
        duration: isHourly ? hours : undefined,
        startDate: isProduct ? undefined : start,
        endDate: isProduct ? undefined : isHourly ? start : end,
      });
      setAppliedCoupon(preview);
      setCouponInput(preview.code);
      toast.success(`Coupon ${preview.code} applied!`);
    } catch (e) {
      setAppliedCoupon(null);
      setCouponError(getErrorMessage(e));
    } finally {
      setCouponBusy(false);
    }
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
    setCouponError(null);
    setCouponInput("");
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      // Fallback: populate field directly
    }
    setCouponInput(code);
    void applyCoupon(code);
  };

  const submit = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const order = await createOrder(
        isProduct
          ? { type: listing.type, itemId: listing.id, quantity, notes, couponCode: appliedCoupon?.code }
          : { type: listing.type, itemId: listing.id, startDate: start, endDate: isHourly ? start : end, duration: isHourly ? hours : undefined, notes, couponCode: appliedCoupon?.code }
      );
      toast.success(order.status === "approved" ? t("app.booking.confirmed") : t("app.booking.requestSent"));
      onClose();
      navigate(`/dashboard/farmer/bookings/confirm?orderId=${order.id}`);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  const actionLabel = isProduct ? t("app.booking.buyNow") : listing.type === "worker" ? t("app.booking.hire") : t("app.booking.rent");

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{listing.name}</DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{t(`app.types.${listing.type}`)}</Badge>
            <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{listing.location || t("app.common.locationUnknown")}</span>
            {formatDistance(listing.distanceKm) && <span className="font-medium text-primary">{formatDistance(listing.distanceKm)}</span>}
            {listing.rating > 0 && <span className="flex items-center gap-0.5 text-amber-600"><Star className="h-3 w-3 fill-current" />{listing.rating.toFixed(1)}</span>}
          </DialogDescription>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">{listing.description || listing.category}</p>
        {listing.details.skills && listing.details.skills.length > 0 && (
          <div className="flex flex-wrap gap-1">{listing.details.skills.map((s) => <Badge key={s} variant="secondary">{s}</Badge>)}</div>
        )}
        <div className="flex items-baseline justify-between rounded-lg bg-secondary p-3">
          <span className="text-sm text-muted-foreground">{t("app.booking.price")}</span>
          <span className="agro-price">{formatINR(listing.price)}<span className="agro-price-unit">/ {listing.priceUnit}</span></span>
        </div>

        {!canOrder ? (
          <p className="text-sm text-muted-foreground">{t("app.booking.farmersOnly")}</p>
        ) : !listing.available ? (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{t("app.booking.notAvailable")}</p>
        ) : (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            {isProduct ? (
              <div className="space-y-1.5">
                <Label htmlFor="qty">{t("app.booking.quantity")} ({t("app.booking.inStock", { n: stock })})</Label>
                <Input id="qty" type="number" min={1} max={stock} step={1} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} aria-invalid={qtyInvalid} />
                {qtyInvalid && <p role="alert" className="text-xs text-destructive">{t("app.booking.quantityInvalid", { n: stock })}</p>}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="start"><CalendarDays className="mr-1 inline h-3.5 w-3.5" />{t("app.booking.startDate")}</Label>
                    <Input id="start" type="date" min={todayISO()} value={start} onChange={(e) => { setStart(e.target.value); if (e.target.value > end) setEnd(e.target.value); }} />
                  </div>
                  {isHourly ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="hours">{t("app.booking.hours")}</Label>
                      <Input id="hours" type="number" min={1} max={24} value={hours} onChange={(e) => setHours(Number(e.target.value))} />
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label htmlFor="end">{t("app.booking.endDate")}</Label>
                      <Input id="end" type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} />
                    </div>
                  )}
                </div>
                {!datesValid && <p role="alert" className="text-xs text-destructive">{t("app.booking.datesInvalid")}</p>}
                {listing.type === "equipment" && availability.isFetching && <p className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />{t("app.booking.checking")}</p>}
                {conflict && <p role="alert" className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{t("app.booking.conflict")}</p>}
                {availability.data && availability.data.bookedRanges.length > 0 && (
                  <p className="text-xs text-muted-foreground">{t("app.booking.bookedDates")}: {availability.data.bookedRanges.map((r) => `${formatDate(r.start)}–${formatDate(r.end)}`).join(", ")}</p>
                )}
              </>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="notes">{t("app.booking.notes")}</Label>
              <Textarea id="notes" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>

            {/* Available Offers & Coupon Section */}
            <div className="space-y-2 rounded-lg border border-border/80 bg-muted/30 p-3">
              <Label htmlFor="coupon-code" className="flex items-center gap-1.5 text-xs font-semibold">
                <Tag className="h-3.5 w-3.5 text-primary" /> Apply Offer / Coupon Code
              </Label>
              <div className="flex gap-2">
                <Input
                  id="coupon-code"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="Enter code (e.g., FERT10)"
                  className="h-9 uppercase font-mono text-xs"
                  disabled={Boolean(appliedCoupon)}
                />
                {appliedCoupon ? (
                  <Button type="button" variant="outline" size="sm" onClick={removeCoupon} className="shrink-0 gap-1">
                    <X className="h-3.5 w-3.5" /> Remove
                  </Button>
                ) : (
                  <Button type="button" variant="secondary" size="sm" onClick={() => void applyCoupon()} disabled={couponBusy || !couponInput.trim()} className="shrink-0">
                    {couponBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Apply"}
                  </Button>
                )}
              </div>
              {couponError && <p role="alert" className="text-xs text-destructive">{couponError}</p>}
              {appliedCoupon && (
                <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  ✓ {appliedCoupon.title} applied (-{formatINR(appliedCoupon.couponDiscount, { decimals: true })})
                </p>
              )}
              {offersQuery.data && offersQuery.data.length > 0 && !appliedCoupon && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] font-medium text-muted-foreground">Available Offers (click to apply):</p>
                  <div className="flex flex-wrap gap-1.5">
                    {offersQuery.data.slice(0, 4).map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => void copyCode(o.code)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-primary/50 bg-primary/5 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/15 transition-colors"
                        title={o.description}
                      >
                        <span className="font-mono font-bold">{o.code}</span>
                        <span className="text-muted-foreground">· {o.discountType === "percent" ? `${o.discountValue}%` : `₹${o.discountValue}`} OFF</span>
                        {copiedCode === o.code ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3 opacity-70" />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {estimate && (() => {
              const estOrig = Math.round(listing.price * estimate.multiplier * 100) / 100;
              const estDisc = Math.max(0, Math.round((estOrig - estimate.total) * 100) / 100);
              return (
                <div className="space-y-1.5 rounded-lg border border-border p-3 text-sm">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Original price</span>
                    <span>{formatINR(appliedCoupon ? appliedCoupon.originalAmount : estOrig, { decimals: true })}</span>
                  </div>
                  {(appliedCoupon ? appliedCoupon.itemDiscountAmount > 0 : estDisc > 0) && (
                    <div className="flex items-center justify-between text-emerald-600">
                      <span>Listing discount</span>
                      <span>-{formatINR(appliedCoupon ? appliedCoupon.itemDiscountAmount : estDisc, { decimals: true })}</span>
                    </div>
                  )}
                  {appliedCoupon && (
                    <div className="flex items-center justify-between text-emerald-600 font-medium">
                      <span>Coupon ({appliedCoupon.code})</span>
                      <span>-{formatINR(appliedCoupon.couponDiscount, { decimals: true })}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between border-t border-border/60 pt-2">
                    <span className="font-semibold text-foreground">{t("app.booking.estimatedTotal")}</span>
                    <span className="text-lg font-bold text-primary">
                      {formatINR(appliedCoupon ? appliedCoupon.finalAmount : estimate.total, { decimals: true })}
                    </span>
                  </div>
                </div>
              );
            })()}
            {error && <p role="alert" className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={submitting || (!isProduct && (!datesValid || Boolean(conflict))) || qtyInvalid}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {actionLabel}
            </Button>
            <p className="text-center text-xs text-muted-foreground">{t("app.booking.finalPriceNote")}</p>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};
