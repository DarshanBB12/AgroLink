import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Edit3, Loader2, Plus, Power, Tag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import DashboardLayout from "@/components/dashboard/DashboardLayout";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState, ErrorState, PageHeader, RowsSkeleton } from "@/components/common/StateViews";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { getErrorMessage } from "@/lib/api";
import { formatDate, formatINR } from "@/lib/format";
import { adminCreateOffer, adminDeleteOffer, adminListOffers, adminUpdateOffer } from "@/services/offers";
import type { Offer } from "@/types/api";

interface FormState {
  code: string;
  title: string;
  description: string;
  discountType: "percent" | "fixed";
  discountValue: string;
  maxDiscountAmount: string;
  minOrderAmount: string;
  applicableType: string;
  applicableRole: string;
  firstOrderOnly: boolean;
  usageLimit: string;
  perUserLimit: string;
  expiresAt: string;
  badgeText: string;
  isActive: boolean;
}

const emptyForm = (): FormState => ({
  code: "",
  title: "",
  description: "",
  discountType: "percent",
  discountValue: "10",
  maxDiscountAmount: "500",
  minOrderAmount: "0",
  applicableType: "all",
  applicableRole: "all",
  firstOrderOnly: false,
  usageLimit: "",
  perUserLimit: "1",
  expiresAt: "",
  badgeText: "",
  isActive: true,
});

const AdminOffersPage = () => {
  const qc = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Offer | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [deleteTarget, setDeleteTarget] = useState<Offer | null>(null);

  const query = useQuery({ queryKey: ["admin-offers"], queryFn: adminListOffers });
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-offers"] });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        code: form.code.trim().toUpperCase(),
        title: form.title.trim(),
        description: form.description.trim(),
        discountType: form.discountType,
        discountValue: Number(form.discountValue),
        maxDiscountAmount: form.maxDiscountAmount ? Number(form.maxDiscountAmount) : null,
        minOrderAmount: Number(form.minOrderAmount || 0),
        applicableTypes: [form.applicableType],
        applicableRoles: [form.applicableRole],
        firstOrderOnly: form.firstOrderOnly,
        usageLimit: form.usageLimit ? Number(form.usageLimit) : null,
        perUserLimit: Number(form.perUserLimit || 1),
        expiresAt: form.expiresAt || null,
        badgeText: form.badgeText.trim(),
        isActive: form.isActive,
      };
      return editing ? adminUpdateOffer(editing.id, payload) : adminCreateOffer(payload);
    },
    onSuccess: () => {
      toast.success(editing ? "Offer updated" : "Offer created");
      setDialogOpen(false);
      setEditing(null);
      void refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const toggleMutation = useMutation({
    mutationFn: (offer: Offer) => adminUpdateOffer(offer.id, { isActive: !offer.isActive }),
    onSuccess: () => {
      toast.success("Offer status updated");
      void refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => adminDeleteOffer(id),
    onSuccess: () => {
      toast.success("Offer deleted");
      setDeleteTarget(null);
      void refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setDialogOpen(true);
  };

  const openEdit = (o: Offer) => {
    setEditing(o);
    setForm({
      code: o.code,
      title: o.title,
      description: o.description || "",
      discountType: o.discountType,
      discountValue: String(o.discountValue),
      maxDiscountAmount: o.maxDiscountAmount != null ? String(o.maxDiscountAmount) : "",
      minOrderAmount: String(o.minOrderAmount || 0),
      applicableType: o.applicableTypes?.[0] || "all",
      applicableRole: o.applicableRoles?.[0] || "all",
      firstOrderOnly: o.firstOrderOnly,
      usageLimit: o.usageLimit != null ? String(o.usageLimit) : "",
      perUserLimit: String(o.perUserLimit || 1),
      expiresAt: o.expiresAt ? new Date(o.expiresAt).toISOString().slice(0, 10) : "",
      badgeText: o.badgeText || "",
      isActive: o.isActive,
    });
    setDialogOpen(true);
  };

  return (
    <DashboardLayout role="admin">
      <PageHeader
        title="Offers & Coupons Management"
        subtitle="Create, edit, and control discount rules, usage caps, and expiry dates."
        actions={
          <Button onClick={openCreate} className="gap-2">
            <Plus className="h-4 w-4" /> Create Offer
          </Button>
        }
      />

      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isLoading ? (
        <RowsSkeleton />
      ) : !query.data || query.data.length === 0 ? (
        <EmptyState
          icon={<Tag className="h-10 w-10" />}
          title="No offers created yet"
          hint="Create promotional coupon codes for farmers and equipment rentals."
          action={<Button onClick={openCreate}>Create First Offer</Button>}
        />
      ) : (
        <div className="agro-table-wrap">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="p-3">Code</th>
                <th className="p-3">Title</th>
                <th className="p-3">Discount</th>
                <th className="p-3">Scope</th>
                <th className="p-3">Usage</th>
                <th className="p-3">Expiry</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {query.data.map((o) => (
                <tr key={o.id} className="border-b last:border-0">
                  <td className="p-3 font-mono font-bold text-primary">{o.code}</td>
                  <td className="p-3">
                    <p className="font-medium">{o.title}</p>
                    {o.minOrderAmount > 0 && <p className="text-xs text-muted-foreground">Min {formatINR(o.minOrderAmount)}</p>}
                  </td>
                  <td className="p-3">
                    {o.discountType === "percent" ? `${o.discountValue}%` : formatINR(o.discountValue)}
                    {o.maxDiscountAmount ? <span className="text-xs text-muted-foreground block">Max {formatINR(o.maxDiscountAmount)}</span> : null}
                  </td>
                  <td className="p-3 capitalize text-xs">
                    {o.applicableTypes.join(", ")} · {o.applicableRoles.join(", ")}
                    {o.firstOrderOnly && <Badge variant="secondary" className="ml-1 text-[10px]">First Order</Badge>}
                  </td>
                  <td className="p-3 text-xs">{o.usedCount}{o.usageLimit ? ` / ${o.usageLimit}` : ""}</td>
                  <td className="p-3 text-xs">{o.expiresAt ? formatDate(o.expiresAt) : "No expiry"}</td>
                  <td className="p-3">
                    <Badge variant={o.isActive ? "default" : "secondary"}>{o.isActive ? "Active" : "Inactive"}</Badge>
                  </td>
                  <td className="p-3 text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="icon" variant="ghost" title={o.isActive ? "Deactivate" : "Activate"} onClick={() => toggleMutation.mutate(o)}>
                        <Power className={`h-4 w-4 ${o.isActive ? "text-emerald-600" : "text-muted-foreground"}`} />
                      </Button>
                      <Button size="icon" variant="ghost" title="Edit" onClick={() => openEdit(o)}>
                        <Edit3 className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" className="text-destructive" title="Delete" onClick={() => setDeleteTarget(o)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit Offer: ${editing.code}` : "Create New Offer"}</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveMutation.mutate();
            }}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="off-code">Coupon Code</Label>
                <Input id="off-code" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="FERT10" className="font-mono uppercase" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="off-badge">Badge Label (optional)</Label>
                <Input id="off-badge" value={form.badgeText} onChange={(e) => setForm({ ...form, badgeText: e.target.value })} placeholder="LIMITED OFFER" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="off-title">Offer Title</Label>
              <Input id="off-title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="10% OFF on Fertilizer Purchases" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="off-desc">Description</Label>
              <Textarea id="off-desc" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Discount Type</Label>
                <Select value={form.discountType} onValueChange={(v: "percent" | "fixed") => setForm({ ...form, discountType: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="percent">Percentage (%)</SelectItem>
                    <SelectItem value="fixed">Fixed (₹)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="off-val">Value</Label>
                <Input id="off-val" type="number" min={1} max={form.discountType === "percent" ? 100 : undefined} required value={form.discountValue} onChange={(e) => setForm({ ...form, discountValue: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="off-max">Max Cap (₹)</Label>
                <Input id="off-max" type="number" min={0} value={form.maxDiscountAmount} onChange={(e) => setForm({ ...form, maxDiscountAmount: e.target.value })} placeholder="No cap" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="off-min">Min Order (₹)</Label>
                <Input id="off-min" type="number" min={0} value={form.minOrderAmount} onChange={(e) => setForm({ ...form, minOrderAmount: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Applicable Category</Label>
                <Select value={form.applicableType} onValueChange={(v) => setForm({ ...form, applicableType: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Categories</SelectItem>
                    <SelectItem value="equipment">Equipment</SelectItem>
                    <SelectItem value="fertilizer">Fertilizers</SelectItem>
                    <SelectItem value="seed">Seeds</SelectItem>
                    <SelectItem value="worker">Workers</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="off-limit">Global Limit</Label>
                <Input id="off-limit" type="number" min={1} value={form.usageLimit} onChange={(e) => setForm({ ...form, usageLimit: e.target.value })} placeholder="Unlimited" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="off-user-limit">Per-User Limit</Label>
                <Input id="off-user-limit" type="number" min={1} value={form.perUserLimit} onChange={(e) => setForm({ ...form, perUserLimit: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="off-exp">Expiry Date</Label>
                <Input id="off-exp" type="date" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
              </div>
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium">First Order Only</p>
                <p className="text-xs text-muted-foreground">Restrict to farmers with zero active/completed orders</p>
              </div>
              <Switch checked={form.firstOrderOnly} onCheckedChange={(v) => setForm({ ...form, firstOrderOnly: v })} />
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <p className="text-sm font-medium">Active Status</p>
              <Switch checked={form.isActive} onCheckedChange={(v) => setForm({ ...form, isActive: v })} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editing ? "Update Offer" : "Create Offer"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Delete Offer ${deleteTarget?.code || ""}?`}
        description="This permanently removes the coupon code from the database."
        destructive
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      />
    </DashboardLayout>
  );
};

export default AdminOffersPage;
