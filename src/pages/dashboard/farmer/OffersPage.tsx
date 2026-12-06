import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Check, Copy, Sparkles, Tag, TicketPercent } from "lucide-react";
import { toast } from "sonner";
import DashboardLayout from "@/components/dashboard/DashboardLayout";
import { EmptyState, ErrorState, GridSkeleton, PageHeader } from "@/components/common/StateViews";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate, formatINR } from "@/lib/format";
import { getActiveOffers } from "@/services/offers";

const OffersPage = () => {
  const [filterType, setFilterType] = useState<string>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["offers", "farmer", filterType],
    queryFn: () => getActiveOffers(filterType === "all" ? undefined : filterType),
  });

  const copyCode = async (id: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // ignore clipboard errors in restricted browsers
    }
    setCopiedId(id);
    toast.success(`Coupon code ${code} copied to clipboard!`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <DashboardLayout role="farmer">
      <PageHeader
        title="Offers & Coupons"
        subtitle="Exclusive AgroLink discounts on fertilizers, certified seeds, machinery rentals, and first orders."
        actions={
          <Button asChild size="sm">
            <Link to="/dashboard/farmer/search">Browse Marketplace</Link>
          </Button>
        }
      />

      <div className="mb-5 flex flex-wrap gap-2">
        {[
          { key: "all", label: "All Offers" },
          { key: "equipment", label: "Equipment" },
          { key: "fertilizer", label: "Fertilizers" },
          { key: "seed", label: "Seeds" },
          { key: "worker", label: "Workers" },
        ].map((tab) => (
          <Button
            key={tab.key}
            size="sm"
            variant={filterType === tab.key ? "default" : "outline"}
            onClick={() => setFilterType(tab.key)}
            className="text-xs"
          >
            {tab.label}
          </Button>
        ))}
      </div>

      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isLoading ? (
        <GridSkeleton count={4} />
      ) : !query.data || query.data.length === 0 ? (
        <EmptyState
          icon={<TicketPercent className="h-10 w-10" />}
          title="No active offers right now"
          hint="Check back soon for new seasonal discounts and promotional coupons."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {query.data.map((offer) => (
            <article key={offer.id} className="agro-card border-primary/25 p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <Badge className="gap-1 bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30" variant="outline">
                    <Sparkles className="h-3 w-3" />
                    {offer.badgeText || (offer.discountType === "percent" ? `${offer.discountValue}% OFF` : `${formatINR(offer.discountValue)} OFF`)}
                  </Badge>
                  <div className="flex flex-wrap gap-1">
                    {offer.firstOrderOnly && (
                      <Badge variant={offer.eligibleForFirstOrder === false ? "secondary" : "default"} className="text-[10px]">
                        {offer.eligibleForFirstOrder === false ? "Used / First Order Only" : "First Order"}
                      </Badge>
                    )}
                  </div>
                </div>
                <h3 className="font-bold text-base text-foreground">{offer.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">{offer.description}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground pt-1">
                  <span>Min Order: <strong className="text-foreground">{offer.minOrderAmount > 0 ? formatINR(offer.minOrderAmount) : "None"}</strong></span>
                  {offer.maxDiscountAmount && (
                    <span>Max Savings: <strong className="text-foreground">{formatINR(offer.maxDiscountAmount)}</strong></span>
                  )}
                  <span>Applies to: <strong className="text-foreground capitalize">{offer.applicableTypes.join(", ")}</strong></span>
                  {offer.expiresAt && (
                    <span>Valid till: <strong className="text-foreground">{formatDate(offer.expiresAt)}</strong></span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-primary/40 bg-primary/5 px-3 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <Tag className="h-4 w-4 text-primary shrink-0" />
                  <span className="font-mono font-bold text-sm tracking-wider text-foreground truncate">{offer.code}</span>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void copyCode(offer.id, offer.code)}
                  className="h-8 gap-1.5 text-xs shrink-0"
                >
                  {copiedId === offer.id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === offer.id ? "Copied" : "Copy Code"}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </DashboardLayout>
  );
};

export default OffersPage;
