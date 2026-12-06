import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Download } from "lucide-react";
import { toast } from "sonner";
import DashboardLayout from "@/components/dashboard/DashboardLayout";
import { Button } from "@/components/ui/button";
import { ErrorState, RowsSkeleton, StatusBadge, TestModeBadge } from "@/components/common/StateViews";
import { useLanguage } from "@/contexts/LanguageContext";
import { getErrorMessage } from "@/lib/api";
import { formatDateTime, formatINR } from "@/lib/format";
import { downloadInvoice, getPayment } from "@/services/payments";

const TransactionDetailPage = () => {
  const { id = "" } = useParams();
  const { t } = useLanguage();
  const query = useQuery({ queryKey: ["payment", id], queryFn: () => getPayment(id) });
  const p = query.data;
  const methodLabel = p
    ? p.isTest
      ? t("app.payments.testMethod")
      : p.mode === "offline"
      ? t("app.payments.offline")
      : `Razorpay${p.paymentMethodDetail ? ` (${p.paymentMethodDetail.toUpperCase()})` : ""}`
    : "";

  const rows: [string, React.ReactNode][] = p ? [
    [t("app.payments.txnId"), <span key="a" className="break-all font-mono text-xs">{p.transactionRef}</span>],
    ...(p.orderId || p.relatedId ? [["Order / Reference ID", <span key="ord" className="break-all font-mono text-xs">{p.orderId || p.relatedId}</span>] as [string, React.ReactNode]] : []),
    ["Gateway Payment ID", <span key="rzp" className="break-all font-mono text-xs">{p.razorpayPaymentId || (p.isTest ? "Simulated (Test Mode)" : "—")}</span>],
    [t("app.payments.receipt"), p.receiptNo || "—"],
    [t("app.common.description"), p.order?.itemName ? `${p.order.itemName} (${p.order.type})` : p.description],
    ...((p.originalAmount != null && p.originalAmount > p.amount) || (p.discountAmount && p.discountAmount > 0)
      ? [
          ["Original Amount", formatINR(p.originalAmount ?? p.amount, { decimals: true })] as [string, React.ReactNode],
          [`Discount${p.couponCode ? ` (${p.couponCode})` : ""}`, <span key="disc" className="text-emerald-600">-{formatINR(p.discountAmount || 0, { decimals: true })}</span>] as [string, React.ReactNode],
        ]
      : []),
    ["Final Payable Amount", <span key="fin" className="font-bold text-primary">{formatINR(p.amount, { decimals: true })}</span>],
    [t("app.payments.method"), methodLabel],
    [t("app.payments.createdOn"), formatDateTime(p.createdAt)],
    [t("app.payments.paidOn"), formatDateTime(p.paidAt)],
    ...(p.status === "refunded" || (p.refundStatus && p.refundStatus !== "none")
      ? [["Refund Status", `${(p.refundStatus || "processed").toUpperCase()}${p.refundedAt ? ` · ${formatDateTime(p.refundedAt)}` : ""}`] as [string, React.ReactNode]]
      : []),
    ...(p.failureReason ? [[t("app.orders.reason"), p.failureReason] as [string, React.ReactNode]] : []),
  ] : [];
  return (
    <DashboardLayout role="farmer">
      <Button variant="ghost" size="sm" asChild className="mb-4 gap-2"><Link to="/dashboard/farmer/payments"><ArrowLeft className="h-4 w-4" />{t("app.common.back")}</Link></Button>
      {query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : !p ? <RowsSkeleton rows={3} /> : (
        <section className="agro-card mx-auto max-w-xl">
          <div className="agro-card-body">
            <div className="flex items-start justify-between"><p className="agro-price text-3xl">{formatINR(p.amount, { decimals: true })}</p><div className="flex flex-col items-end gap-1"><StatusBadge status={p.status} />{p.isTest && <TestModeBadge />}</div></div>
            {p.isTest && <p className="rounded-md bg-yellow-100 p-2 text-sm text-yellow-900 dark:bg-yellow-900/30 dark:text-yellow-100">{t("app.payments.testNotice")}</p>}
            <dl>{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b border-border/50 py-2 text-sm last:border-0"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}</dl>
          </div>
          {p.status === "completed" && <div className="agro-card-footer"><Button className="gap-2" onClick={() => void downloadInvoice(p).catch((e) => toast.error(getErrorMessage(e)))}><Download className="h-4 w-4" />{t("app.payments.invoice")}</Button></div>}
        </section>
      )}
    </DashboardLayout>
  );
};
export default TransactionDetailPage;
