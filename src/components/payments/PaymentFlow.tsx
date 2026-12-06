import { useState } from "react";
import { Building2, CreditCard, Loader2, ShieldAlert, ShieldCheck, Smartphone, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLanguage } from "@/contexts/LanguageContext";
import { getErrorMessage } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { paymentConfig, reportFailure, startEmiPayment, startOrderPayment, testConfirm, verifyPayment, type CheckoutPayload } from "@/services/payments";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void; on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void };
  }
}

let scriptPromise: Promise<boolean> | null = null;
const loadRazorpay = () => {
  if (window.Razorpay) return Promise.resolve(true);
  scriptPromise ??= new Promise<boolean>((resolve) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true);
    s.onerror = () => {
      scriptPromise = null;
      resolve(false);
    };
    document.body.appendChild(s);
  });
  return scriptPromise;
};

interface Props {
  kind: "order" | "emi";
  id: string;
  label?: string;
  size?: "sm" | "default";
  onDone?: () => void;
}

const RAZORPAY_METHODS = [
  { icon: Smartphone, label: "UPI (GPay, PhonePe, Paytm)" },
  { icon: CreditCard, label: "Credit & Debit Cards" },
  { icon: Building2, label: "Net Banking" },
  { icon: Wallet, label: "Supported Wallets" },
];

// Pays for an order or an EMI instalment. Real mode displays the verified server order summary and opens
// Razorpay Checkout, then asks OUR server to verify the HMAC signature; test mode shows an explicit simulated dialog.
export const PayButton = ({ kind, id, label, size = "sm", onDone }: Props) => {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [testPayload, setTestPayload] = useState<CheckoutPayload | null>(null);
  const [livePayload, setLivePayload] = useState<CheckoutPayload | null>(null);

  const finish = () => onDone?.();

  const start = async () => {
    setBusy(true);
    try {
      const cfg = await paymentConfig();
      const payload = kind === "order" ? await startOrderPayment(id) : await startEmiPayment(id);

      if (cfg.mode === "test") {
        setTestPayload(payload);
        return;
      }
      setLivePayload(payload);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const launchRazorpayCheckout = async () => {
    if (!livePayload) return;
    setBusy(true);
    const payload = livePayload;
    try {
      if (!(await loadRazorpay()) || !window.Razorpay) {
        await reportFailure(payload.transaction.id, "Checkout could not be loaded");
        toast.error(t("app.payments.checkoutLoadFailed"));
        setLivePayload(null);
        return;
      }
      setLivePayload(null);
      const txnId = payload.transaction.id;
      const c = payload.checkout;
      let settled = false;
      const rz = new window.Razorpay({
        key: c.keyId,
        amount: c.amountPaise,
        currency: c.currency,
        name: c.name,
        description: c.description,
        order_id: c.razorpayOrderId,
        prefill: c.prefill,
        method: { upi: true, card: true, netbanking: true, wallet: true },
        theme: { color: "#16803c" },
        handler: async (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          settled = true;
          try {
            await verifyPayment({ transactionId: txnId, ...response });
            toast.success(t("app.payments.success"));
          } catch (e) {
            toast.error(getErrorMessage(e));
          } finally {
            finish();
          }
        },
        modal: {
          ondismiss: async () => {
            if (settled) return;
            settled = true;
            try { await reportFailure(txnId, "Cancelled by user", true); } catch { /* the transaction stays 'created' */ }
            toast.info(t("app.payments.cancelled"));
            finish();
          },
        },
      });
      rz.on("payment.failed", async (r) => {
        if (settled) return;
        settled = true;
        try { await reportFailure(txnId, r.error?.description || "Payment failed"); } catch { /* ignore */ }
        toast.error(r.error?.description || t("app.payments.failed"));
        finish();
      });
      rz.open();
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const cancelLiveSummary = async () => {
    if (!livePayload || busy) return;
    const txnId = livePayload.transaction.id;
    setLivePayload(null);
    try {
      await reportFailure(txnId, "Cancelled before checkout", true);
    } catch {
      // ignore
    }
  };

  const simulate = async (outcome: "success" | "failure" | "cancel") => {
    if (!testPayload) return;
    setBusy(true);
    try {
      await testConfirm(testPayload.transaction.id, outcome);
      if (outcome === "success") toast.success(t("app.payments.testSuccess"));
      else toast.info(outcome === "cancel" ? t("app.payments.cancelled") : t("app.payments.failed"));
      setTestPayload(null);
      finish();
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const renderSummary = (txn: CheckoutPayload["transaction"]) => (
    <div className="space-y-2 rounded-lg bg-secondary p-3.5 text-sm">
      <p className="font-medium text-foreground">{txn.description}</p>
      <p className="text-xs font-mono text-muted-foreground">Txn: {txn.transactionRef}</p>
      {txn.originalAmount != null && txn.originalAmount > txn.amount && (
        <div className="flex justify-between text-xs text-muted-foreground pt-1 border-t border-border/50">
          <span>Original Amount</span>
          <span>{formatINR(txn.originalAmount, { decimals: true })}</span>
        </div>
      )}
      {txn.discountAmount != null && txn.discountAmount > 0 && (
        <div className="flex justify-between text-xs text-emerald-600 font-medium">
          <span>Discount{txn.couponCode ? ` (${txn.couponCode})` : ""}</span>
          <span>-{formatINR(txn.discountAmount, { decimals: true })}</span>
        </div>
      )}
      <div className="flex items-center justify-between pt-1 border-t border-border/50">
        <span className="text-xs font-semibold text-muted-foreground">Payable Amount</span>
        <span className="text-xl font-bold text-primary">{formatINR(txn.amount, { decimals: true })}</span>
      </div>
    </div>
  );

  return (
    <>
      <Button size={size} onClick={start} disabled={busy} className="agro-btn">
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {label || t("app.payments.payNow")}
      </Button>

      {/* Razorpay Live Order Summary & Payment Methods Modal */}
      <Dialog open={Boolean(livePayload)} onOpenChange={(o) => !o && void cancelLiveSummary()}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              Complete Razorpay Payment
            </DialogTitle>
            <DialogDescription>
              Review your verified order summary and proceed to secure Razorpay Checkout.
            </DialogDescription>
          </DialogHeader>
          {livePayload && renderSummary(livePayload.transaction)}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted-foreground">Supported Payment Methods:</p>
            <div className="grid grid-cols-2 gap-2">
              {RAZORPAY_METHODS.map((m) => (
                <div key={m.label} className="flex items-center gap-2 rounded-md border border-border/70 px-2.5 py-2 text-xs text-foreground">
                  <m.icon className="h-3.5 w-3.5 text-primary shrink-0" />
                  <span className="truncate">{m.label}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
            <Button variant="outline" className="w-full sm:w-auto" onClick={() => void cancelLiveSummary()} disabled={busy}>
              Cancel
            </Button>
            <Button className="w-full flex-1" onClick={() => void launchRazorpayCheckout()} disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Proceed to Razorpay Checkout
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Explicit Test Mode Payment Dialog */}
      <Dialog open={Boolean(testPayload)} onOpenChange={(o) => !o && !busy && void simulate("cancel")}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-amber-600" />
              {t("app.payments.testTitle")}
            </DialogTitle>
            <DialogDescription>{t("app.payments.testNotice")}</DialogDescription>
          </DialogHeader>
          {testPayload && renderSummary(testPayload.transaction)}
          <div className="grid gap-2 sm:grid-cols-3">
            <Button onClick={() => simulate("success")} disabled={busy}>{t("app.payments.simulateSuccess")}</Button>
            <Button variant="outline" onClick={() => simulate("failure")} disabled={busy}>{t("app.payments.simulateFailure")}</Button>
            <Button variant="ghost" onClick={() => simulate("cancel")} disabled={busy}>{t("app.payments.simulateCancel")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
