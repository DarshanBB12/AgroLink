const Offer = require("../models/Offer");

const INITIAL_OFFERS = [
  {
    code: "FERT10",
    title: "10% OFF on Fertilizer Purchases",
    description: "Save 10% on organic, bio, and NPK fertilizers up to ₹500 per order.",
    discountType: "percent",
    discountValue: 10,
    maxDiscountAmount: 500,
    minOrderAmount: 300,
    applicableTypes: ["fertilizer"],
    applicableRoles: ["farmer"],
    firstOrderOnly: false,
    perUserLimit: 5,
    badgeText: "10% OFF FERTILIZER",
    isActive: true,
  },
  {
    code: "FIRST15",
    title: "15% OFF on Your First Order",
    description: "Welcome offer for farmers placing their very first AgroLink order or rental.",
    discountType: "percent",
    discountValue: 15,
    maxDiscountAmount: 750,
    minOrderAmount: 200,
    applicableTypes: ["all"],
    applicableRoles: ["farmer"],
    firstOrderOnly: true,
    perUserLimit: 1,
    badgeText: "FIRST ORDER",
    isActive: true,
  },
  {
    code: "TRACTOR20",
    title: "20% OFF on Equipment Rentals",
    description: "Get 20% instant discount (up to ₹1,500) on tractors, harvesters, and rotavators.",
    discountType: "percent",
    discountValue: 20,
    maxDiscountAmount: 1500,
    minOrderAmount: 1000,
    applicableTypes: ["equipment"],
    applicableRoles: ["farmer"],
    firstOrderOnly: false,
    perUserLimit: 3,
    badgeText: "20% OFF RENTALS",
    isActive: true,
  },
  {
    code: "AGRO100",
    title: "Flat ₹100 OFF Above ₹1,000",
    description: "Flat ₹100 savings on any equipment booking, seed order, fertilizer purchase, or worker hire above ₹1,000.",
    discountType: "fixed",
    discountValue: 100,
    maxDiscountAmount: null,
    minOrderAmount: 1000,
    applicableTypes: ["all"],
    applicableRoles: ["farmer"],
    firstOrderOnly: false,
    perUserLimit: 5,
    badgeText: "FLAT ₹100 OFF",
    isActive: true,
  },
  {
    code: "KHARIF12",
    title: "Seasonal Kharif & Seed Offer (12% OFF)",
    description: "Seasonal agricultural discount of 12% on certified seeds and crop nutrition inputs.",
    discountType: "percent",
    discountValue: 12,
    maxDiscountAmount: 600,
    minOrderAmount: 500,
    applicableTypes: ["seed", "fertilizer"],
    applicableRoles: ["farmer"],
    firstOrderOnly: false,
    perUserLimit: 5,
    badgeText: "SEASONAL OFFER",
    isActive: true,
  },
];

const seedOffers = async () => {
  let created = 0;
  for (const item of INITIAL_OFFERS) {
    const existing = await Offer.findOne({ code: item.code });
    if (!existing) {
      await Offer.create(item);
      created += 1;
    }
  }
  return { offersCreated: created };
};

module.exports = { INITIAL_OFFERS, seedOffers };
