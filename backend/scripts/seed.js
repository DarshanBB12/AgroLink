// Adds the shared demo marketplace listings. Idempotent and NON-destructive: existing documents are never modified or removed.
require("dotenv").config();
const mongoose = require("mongoose");
const { seedMarketplace } = require("../src/seed/marketplaceData");
const { seedOffers } = require("../src/seed/offersData");

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const market = await seedMarketplace();
  const offers = await seedOffers();
  console.log("Seed complete:", JSON.stringify({ ...market, ...offers }));
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
