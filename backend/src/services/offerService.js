const Offer = require("../models/Offer");
const Order = require("../models/Order");
const ApiError = require("../utils/apiError");

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const normalizeCode = (code) => String(code || "").trim().toUpperCase();

const evaluateOffer = async ({ code, user, orderType, subtotal }) => {
  const cleanCode = normalizeCode(code);
  if (!cleanCode) throw new ApiError(400, "Coupon code is required");

  const offer = await Offer.findOne({ code: cleanCode });
  if (!offer) throw new ApiError(404, `Coupon "${cleanCode}" does not exist`);
  if (!offer.isActive) throw new ApiError(400, `Coupon "${cleanCode}" is no longer active`);

  const now = new Date();
  if (offer.startsAt && now < offer.startsAt) {
    throw new ApiError(400, `Coupon "${cleanCode}" is not active yet`);
  }
  if (offer.expiresAt && now > offer.expiresAt) {
    throw new ApiError(400, `Coupon "${cleanCode}" has expired`);
  }

  const role = user?.role || "farmer";
  if (
    Array.isArray(offer.applicableRoles) &&
    offer.applicableRoles.length > 0 &&
    !offer.applicableRoles.includes("all") &&
    !offer.applicableRoles.includes(role)
  ) {
    throw new ApiError(403, `Coupon "${cleanCode}" is not eligible for your account type`);
  }

  if (
    orderType &&
    Array.isArray(offer.applicableTypes) &&
    offer.applicableTypes.length > 0 &&
    !offer.applicableTypes.includes("all") &&
    !offer.applicableTypes.includes(orderType)
  ) {
    throw new ApiError(400, `Coupon "${cleanCode}" only applies to ${offer.applicableTypes.join(", ")} orders`);
  }

  if (offer.usageLimit !== null && offer.usageLimit !== undefined && offer.usedCount >= offer.usageLimit) {
    throw new ApiError(400, `Coupon "${cleanCode}" has reached its maximum usage limit`);
  }

  const userEntry = offer.usedBy?.find((u) => String(u.userId) === String(user._id));
  const userUses = userEntry?.count || 0;
  if (offer.perUserLimit && userUses >= offer.perUserLimit) {
    throw new ApiError(400, `You have already used coupon "${cleanCode}" the maximum number of times`);
  }

  if (offer.firstOrderOnly) {
    const priorOrders = await Order.countDocuments({
      farmerId: user._id,
      status: { $nin: ["cancelled", "rejected"] },
    });
    if (priorOrders > 0) {
      throw new ApiError(400, `Coupon "${cleanCode}" is valid on first orders only`);
    }
  }

  const base = round2(subtotal);
  if (base < offer.minOrderAmount) {
    throw new ApiError(
      400,
      `Minimum order of ₹${Number(offer.minOrderAmount).toLocaleString("en-IN")} required for "${cleanCode}"`
    );
  }

  let discount =
    offer.discountType === "percent"
      ? round2((base * offer.discountValue) / 100)
      : round2(offer.discountValue);

  if (offer.discountType === "percent" && offer.maxDiscountAmount !== null && offer.maxDiscountAmount !== undefined) {
    discount = Math.min(discount, round2(offer.maxDiscountAmount));
  }

  // Keep minimum ₹1 payable when subtotal >= 1 so payment gateways (Razorpay min 100 paise) never fail
  const maxAllowed = base > 1 ? round2(base - 1) : base;
  discount = Math.min(discount, maxAllowed);
  discount = Math.max(0, round2(discount));

  return {
    offer,
    code: offer.code,
    discountAmount: discount,
    finalAmount: round2(base - discount),
  };
};

// Atomically record usage when an order consumes a coupon
const consumeOffer = async (offerId, userId) => {
  const offer = await Offer.findById(offerId);
  if (!offer) return;
  offer.usedCount = (offer.usedCount || 0) + 1;
  const idx = offer.usedBy.findIndex((u) => String(u.userId) === String(userId));
  if (idx >= 0) {
    offer.usedBy[idx].count += 1;
  } else {
    offer.usedBy.push({ userId, count: 1 });
  }
  await offer.save();
};

const releaseOffer = async (couponCode, userId) => {
  if (!couponCode) return;
  const offer = await Offer.findOne({ code: normalizeCode(couponCode) });
  if (!offer) return;
  offer.usedCount = Math.max(0, (offer.usedCount || 0) - 1);
  const idx = offer.usedBy.findIndex((u) => String(u.userId) === String(userId));
  if (idx >= 0) {
    offer.usedBy[idx].count = Math.max(0, offer.usedBy[idx].count - 1);
  }
  await offer.save();
};

const formatOffer = (o) => ({
  id: String(o._id),
  code: o.code,
  title: o.title,
  description: o.description || "",
  discountType: o.discountType,
  discountValue: o.discountValue,
  maxDiscountAmount: o.maxDiscountAmount,
  minOrderAmount: o.minOrderAmount || 0,
  applicableTypes: o.applicableTypes || ["all"],
  applicableRoles: o.applicableRoles || ["all"],
  firstOrderOnly: Boolean(o.firstOrderOnly),
  usageLimit: o.usageLimit,
  perUserLimit: o.perUserLimit || 1,
  usedCount: o.usedCount || 0,
  startsAt: o.startsAt,
  expiresAt: o.expiresAt,
  isActive: Boolean(o.isActive),
  badgeText: o.badgeText || "",
  createdAt: o.createdAt,
});

module.exports = { evaluateOffer, consumeOffer, releaseOffer, formatOffer, normalizeCode };
