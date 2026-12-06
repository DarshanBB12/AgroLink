const mongoose = require("mongoose");
const Offer = require("../models/Offer");
const Order = require("../models/Order");
const AuditLog = require("../models/AuditLog");
const ApiError = require("../utils/apiError");
const asyncHandler = require("../utils/asyncHandler");
const svc = require("../services/orderService");
const { parseDay, todayUTC, inclusiveDays } = require("../utils/dates");
const settings = require("../services/settingsService");
const { evaluateOffer, formatOffer, normalizeCode } = require("../services/offerService");

// Authenticated users: browse currently active offers eligible for them
const listActiveOffers = asyncHandler(async (req, res) => {
  const now = new Date();
  const filter = {
    isActive: true,
    $or: [{ startsAt: null }, { startsAt: { $lte: now } }],
    $and: [{ $or: [{ expiresAt: null }, { expiresAt: { $gte: now } }] }],
  };
  if (req.query.type && ["equipment", "worker", "seed", "fertilizer"].includes(req.query.type)) {
    filter.applicableTypes = { $in: ["all", req.query.type] };
  }
  const offers = await Offer.find(filter).sort({ createdAt: -1 }).lean();
  const role = req.user.role;
  const visible = offers.filter((o) => {
    const rolesOk = !o.applicableRoles?.length || o.applicableRoles.includes("all") || o.applicableRoles.includes(role);
    const limitOk = o.usageLimit == null || o.usedCount < o.usageLimit;
    const userEntry = o.usedBy?.find((u) => String(u.userId) === String(req.user._id));
    const userOk = !o.perUserLimit || (userEntry?.count || 0) < o.perUserLimit;
    return rolesOk && limitOk && userOk;
  });

  const priorOrders = await Order.countDocuments({
    farmerId: req.user._id,
    status: { $nin: ["cancelled", "rejected"] },
  });

  res.status(200).json({
    success: true,
    data: visible.map((o) => ({
      ...formatOffer(o),
      eligibleForFirstOrder: !o.firstOrderOnly || priorOrders === 0,
    })),
  });
});

// Backend validation of a coupon code against a real DB item or explicit subtotal preview
const validateCoupon = asyncHandler(async (req, res) => {
  const { code, type, itemId, quantity, startDate, endDate, duration, hours } = req.body;
  if (!code) throw new ApiError(400, "Please enter a coupon code");

  let orderType = type ? String(type).toLowerCase() : undefined;
  let originalAmount = 0;
  let itemDiscountPercent = 0;
  let afterItemDiscount = 0;

  if (itemId && orderType) {
    const target = await svc.resolveTarget(orderType, itemId);
    const isProduct = svc.PRODUCT_TYPES.includes(orderType);
    let multiplier = 1;
    if (isProduct) {
      multiplier = Math.max(1, Number(quantity) || 1);
    } else if (target.unit === "hour") {
      multiplier = Math.max(1, Number(duration ?? hours) || 1);
    } else {
      const s = parseDay(startDate) || todayUTC();
      const e = parseDay(endDate) || s;
      const days = e >= s ? inclusiveDays(s, e) : 1;
      const maxDays = await settings.get("marketplace.maxRentalDays");
      multiplier = Math.min(days, maxDays);
    }
    originalAmount = svc.round2(target.unitPrice * multiplier);
    itemDiscountPercent = target.discount || 0;
    afterItemDiscount = svc.round2(originalAmount * (1 - itemDiscountPercent / 100));
  } else {
    throw new ApiError(400, "Listing itemId and type are required to calculate coupon discount");
  }

  const evalResult = await evaluateOffer({
    code,
    user: req.user,
    orderType,
    subtotal: afterItemDiscount,
  });

  const itemDiscountAmount = svc.round2(originalAmount - afterItemDiscount);
  const totalDiscountAmount = svc.round2(itemDiscountAmount + evalResult.discountAmount);

  res.status(200).json({
    success: true,
    message: `Coupon "${evalResult.code}" applied`,
    data: {
      code: evalResult.code,
      title: evalResult.offer.title,
      discountType: evalResult.offer.discountType,
      discountValue: evalResult.offer.discountValue,
      originalAmount,
      itemDiscountAmount,
      couponDiscount: evalResult.discountAmount,
      totalDiscountAmount,
      taxAmount: 0,
      serviceCharge: 0,
      finalAmount: evalResult.finalAmount,
    },
  });
});

// ---------------- Admin Offer Management ----------------

const adminListOffers = asyncHandler(async (req, res) => {
  const offers = await Offer.find().sort({ createdAt: -1 }).lean();
  res.status(200).json({ success: true, data: offers.map(formatOffer) });
});

const parseOfferPayload = (b, { partial = false } = {}) => {
  const p = {};
  if (b.code !== undefined) p.code = normalizeCode(b.code);
  else if (!partial) throw new ApiError(400, "Coupon code is required");

  if (b.title !== undefined) p.title = String(b.title).trim().slice(0, 120);
  else if (!partial) throw new ApiError(400, "Offer title is required");

  if (b.description !== undefined) p.description = String(b.description).trim().slice(0, 400);
  if (b.discountType !== undefined) {
    if (!["percent", "fixed"].includes(b.discountType)) throw new ApiError(400, "discountType must be percent or fixed");
    p.discountType = b.discountType;
  } else if (!partial) throw new ApiError(400, "discountType is required");

  if (b.discountValue !== undefined) {
    const val = Number(b.discountValue);
    if (!Number.isFinite(val) || val < 1) throw new ApiError(400, "discountValue must be at least 1");
    p.discountValue = val;
  } else if (!partial) throw new ApiError(400, "discountValue is required");

  if (b.maxDiscountAmount !== undefined) {
    p.maxDiscountAmount = b.maxDiscountAmount === null || b.maxDiscountAmount === "" ? null : Number(b.maxDiscountAmount);
  }
  if (b.minOrderAmount !== undefined) p.minOrderAmount = Math.max(0, Number(b.minOrderAmount) || 0);
  if (Array.isArray(b.applicableTypes) && b.applicableTypes.length) p.applicableTypes = b.applicableTypes;
  if (Array.isArray(b.applicableRoles) && b.applicableRoles.length) p.applicableRoles = b.applicableRoles;
  if (b.firstOrderOnly !== undefined) p.firstOrderOnly = Boolean(b.firstOrderOnly);
  if (b.usageLimit !== undefined) {
    p.usageLimit = b.usageLimit === null || b.usageLimit === "" ? null : Math.max(1, Number(b.usageLimit));
  }
  if (b.perUserLimit !== undefined) p.perUserLimit = Math.max(1, Number(b.perUserLimit) || 1);
  if (b.startsAt !== undefined && b.startsAt !== "") p.startsAt = new Date(b.startsAt);
  if (b.expiresAt !== undefined) p.expiresAt = b.expiresAt ? new Date(b.expiresAt) : null;
  if (b.isActive !== undefined) p.isActive = Boolean(b.isActive);
  if (b.badgeText !== undefined) p.badgeText = String(b.badgeText).trim().slice(0, 40);
  return p;
};

const adminCreateOffer = asyncHandler(async (req, res) => {
  const payload = parseOfferPayload(req.body, { partial: false });
  if (await Offer.findOne({ code: payload.code })) {
    throw new ApiError(409, `Coupon code "${payload.code}" already exists`);
  }
  const offer = await Offer.create({ ...payload, createdBy: req.user._id });
  await AuditLog.create({
    action: "OFFER_CREATED",
    actorId: req.user._id,
    actorRole: req.user.role,
    targetType: "offer",
    targetId: String(offer._id),
    details: { code: offer.code, discountType: offer.discountType, discountValue: offer.discountValue },
    severity: "info",
    ipAddress: req.ip,
  }).catch(() => {});
  res.status(201).json({ success: true, message: "Offer created", data: formatOffer(offer) });
});

const adminUpdateOffer = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "Invalid offer id");
  const offer = await Offer.findById(req.params.id);
  if (!offer) throw new ApiError(404, "Offer not found");
  const payload = parseOfferPayload(req.body, { partial: true });
  if (payload.code && payload.code !== offer.code) {
    if (await Offer.findOne({ code: payload.code, _id: { $ne: offer._id } })) {
      throw new ApiError(409, `Coupon code "${payload.code}" already exists`);
    }
  }
  Object.assign(offer, payload);
  await offer.save();
  await AuditLog.create({
    action: "OFFER_UPDATED",
    actorId: req.user._id,
    actorRole: req.user.role,
    targetType: "offer",
    targetId: String(offer._id),
    details: { code: offer.code, isActive: offer.isActive },
    severity: "info",
    ipAddress: req.ip,
  }).catch(() => {});
  res.status(200).json({ success: true, message: "Offer updated", data: formatOffer(offer) });
});

const adminDeleteOffer = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "Invalid offer id");
  const offer = await Offer.findByIdAndDelete(req.params.id);
  if (!offer) throw new ApiError(404, "Offer not found");
  await AuditLog.create({
    action: "OFFER_DELETED",
    actorId: req.user._id,
    actorRole: req.user.role,
    targetType: "offer",
    targetId: String(offer._id),
    details: { code: offer.code },
    severity: "warning",
    ipAddress: req.ip,
  }).catch(() => {});
  res.status(200).json({ success: true, message: "Offer deleted", data: { id: String(offer._id) } });
});

module.exports = { listActiveOffers, validateCoupon, adminListOffers, adminCreateOffer, adminUpdateOffer, adminDeleteOffer };
