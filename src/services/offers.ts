import api from "@/lib/api";
import type { Offer } from "@/types/api";
import { unwrap } from "./http";

export interface CouponPreview {
  code: string;
  title: string;
  discountType: "percent" | "fixed";
  discountValue: number;
  originalAmount: number;
  itemDiscountAmount: number;
  couponDiscount: number;
  totalDiscountAmount: number;
  taxAmount: number;
  serviceCharge: number;
  finalAmount: number;
}

export const getActiveOffers = (type?: string) =>
  unwrap<Offer[]>(api.get("/offers", { params: type ? { type } : {} }));

export const validateCouponApi = (payload: {
  code: string;
  type: string;
  itemId: string;
  quantity?: number;
  duration?: number;
  hours?: number;
  startDate?: string;
  endDate?: string;
}) => unwrap<CouponPreview>(api.post("/offers/validate", payload));

export const adminListOffers = () => unwrap<Offer[]>(api.get("/offers/admin/all"));
export const adminCreateOffer = (payload: Record<string, unknown>) => unwrap<Offer>(api.post("/offers/admin", payload));
export const adminUpdateOffer = (id: string, payload: Record<string, unknown>) => unwrap<Offer>(api.put(`/offers/admin/${id}`, payload));
export const adminDeleteOffer = (id: string) => unwrap<{ id: string }>(api.delete(`/offers/admin/${id}`));
