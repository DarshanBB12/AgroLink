const mongoose = require("mongoose");

const offerSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      match: [/^[A-Z0-9_-]{3,24}$/, "Coupon code must be 3-24 alphanumeric characters (A-Z, 0-9, -, _)"],
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    description: {
      type: String,
      default: "",
      trim: true,
      maxlength: 400,
    },
    discountType: {
      type: String,
      enum: ["percent", "fixed"],
      required: true,
    },
    discountValue: {
      type: Number,
      required: true,
      min: 1,
    },
    maxDiscountAmount: {
      type: Number,
      default: null,
      min: 0,
    },
    minOrderAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    applicableTypes: {
      type: [String],
      enum: ["all", "equipment", "worker", "seed", "fertilizer"],
      default: ["all"],
    },
    applicableRoles: {
      type: [String],
      enum: ["all", "farmer", "worker", "equipment_owner", "admin"],
      default: ["all"],
    },
    firstOrderOnly: {
      type: Boolean,
      default: false,
    },
    usageLimit: {
      type: Number,
      default: null,
      min: 1,
    },
    perUserLimit: {
      type: Number,
      default: 1,
      min: 1,
    },
    usedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    usedBy: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        count: { type: Number, default: 1, min: 0 },
      },
    ],
    startsAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    badgeText: {
      type: String,
      default: "",
      trim: true,
      maxlength: 40,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

offerSchema.index({ isActive: 1, startsAt: 1, expiresAt: 1 });

offerSchema.pre("validate", function validateDiscount(next) {
  if (this.discountType === "percent" && this.discountValue > 100) {
    return next(new Error("Percentage discount cannot exceed 100%"));
  }
  if (this.expiresAt && this.startsAt && this.expiresAt < this.startsAt) {
    return next(new Error("Expiry date cannot be before start date"));
  }
  next();
});

module.exports = mongoose.model("Offer", offerSchema);
