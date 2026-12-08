require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });

const connectDB = require("../src/config/db");
const User = require("../src/models/User");
const Equipment = require("../src/models/Equipment");
const Worker = require("../src/models/Worker");
const Booking = require("../src/models/Booking");

const DEMO_PASSWORD = "Demo@12345";

const locations = {
  BengaluruRural: { name: "Devanahalli, Bengaluru Rural", geo: { type: "Point", coordinates: [77.687, 13.247] } },
  Mandya: { name: "Mandya", geo: { type: "Point", coordinates: [76.895, 12.522] } },
  Mysuru: { name: "Mysuru", geo: { type: "Point", coordinates: [76.639, 12.295] } },
  Hassan: { name: "Hassan", geo: { type: "Point", coordinates: [76.101, 13.007] } },
  Tumakuru: { name: "Tumakuru", geo: { type: "Point", coordinates: [77.102, 13.340] } },
};

const userData = [
  // Farmers
  { key: "farmer1", name: "Ravi Kumar", email: "demo.farmer1@example.com", role: "farmer", locationKey: "Mandya", farmSize: "3 acres", cropTypes: ["Paddy", "Sugarcane"] },
  { key: "farmer2", name: "Meena Gowda", email: "demo.farmer2@example.com", role: "farmer", locationKey: "Mysuru", farmSize: "5 acres", cropTypes: ["Ragi", "Vegetables"] },
  { key: "farmer3", name: "Suresh Hegde", email: "demo.farmer3@example.com", role: "farmer", locationKey: "Hassan", farmSize: "4 acres", cropTypes: ["Coffee", "Maize"] },
  { key: "farmer4", name: "Lakshmi Devi", email: "demo.farmer4@example.com", role: "farmer", locationKey: "Tumakuru", farmSize: "2 acres", cropTypes: ["Groundnut", "Ragi"] },
  { key: "farmer5", name: "Manjunath Rao", email: "demo.farmer5@example.com", role: "farmer", locationKey: "BengaluruRural", farmSize: "6 acres", cropTypes: ["Tomato", "Paddy"] },

  // Equipment owners
  { key: "owner1", name: "Prakash Farm Services", email: "demo.owner1@example.com", role: "equipment_owner", locationKey: "Mandya", businessName: "Prakash Farm Services" },
  { key: "owner2", name: "Naveen Agro Rentals", email: "demo.owner2@example.com", role: "equipment_owner", locationKey: "Mysuru", businessName: "Naveen Agro Rentals" },
  { key: "owner3", name: "Shivu Machinery Hub", email: "demo.owner3@example.com", role: "equipment_owner", locationKey: "Hassan", businessName: "Shivu Machinery Hub" },
  { key: "owner4", name: "Kiran Farm Equipment", email: "demo.owner4@example.com", role: "equipment_owner", locationKey: "Tumakuru", businessName: "Kiran Farm Equipment" },
  { key: "owner5", name: "GreenField Rentals", email: "demo.owner5@example.com", role: "equipment_owner", locationKey: "BengaluruRural", businessName: "GreenField Rentals" },

  // Worker accounts
  { key: "worker1", name: "Ramesh", email: "demo.worker1@example.com", role: "worker", locationKey: "Mandya" },
  { key: "worker2", name: "Geetha", email: "demo.worker2@example.com", role: "worker", locationKey: "Mandya" },
  { key: "worker3", name: "Basavaraj", email: "demo.worker3@example.com", role: "worker", locationKey: "Mysuru" },
  { key: "worker4", name: "Savitha", email: "demo.worker4@example.com", role: "worker", locationKey: "Mysuru" },
  { key: "worker5", name: "Mahesh", email: "demo.worker5@example.com", role: "worker", locationKey: "Hassan" },
  { key: "worker6", name: "Anitha", email: "demo.worker6@example.com", role: "worker", locationKey: "Hassan" },
  { key: "worker7", name: "Chandru", email: "demo.worker7@example.com", role: "worker", locationKey: "Tumakuru" },
  { key: "worker8", name: "Roopa", email: "demo.worker8@example.com", role: "worker", locationKey: "Tumakuru" },
  { key: "worker9", name: "Venkatesh", email: "demo.worker9@example.com", role: "worker", locationKey: "BengaluruRural" },
  { key: "worker10", name: "Shilpa", email: "demo.worker10@example.com", role: "worker", locationKey: "BengaluruRural" },
];

const equipmentData = [
  { name: "Mahindra 575 DI Tractor", category: "Tractor", price: 850, unit: "hour", owner: "owner1", loc: "Mandya", power: "45 HP", fuel: "Diesel", capacity: "2 ton", year: 2021 },
  { name: "Rotavator 6 Feet", category: "Rotavator", price: 1200, unit: "day", owner: "owner1", loc: "Mandya", power: "45 HP compatible", fuel: "Tractor mounted", capacity: "6 feet", year: 2022 },
  { name: "Paddy Transplanter", category: "Transplanter", price: 1800, unit: "day", owner: "owner1", loc: "Mandya", power: "Self propelled", fuel: "Petrol", capacity: "8 rows", year: 2023 },
  { name: "Power Tiller", category: "Tiller", price: 700, unit: "hour", owner: "owner2", loc: "Mysuru", power: "12 HP", fuel: "Diesel", capacity: "Small farms", year: 2022 },
  { name: "Mini Harvester", category: "Harvester", price: 4500, unit: "day", owner: "owner2", loc: "Mysuru", power: "35 HP", fuel: "Diesel", capacity: "Paddy", year: 2021 },
  { name: "Boom Sprayer", category: "Sprayer", price: 650, unit: "day", owner: "owner2", loc: "Mysuru", power: "Tractor mounted", fuel: "Tractor powered", capacity: "400 litres", year: 2023 },
  { name: "Seed Drill Machine", category: "Seeder", price: 950, unit: "day", owner: "owner3", loc: "Hassan", power: "Tractor mounted", fuel: "Tractor powered", capacity: "9 rows", year: 2022 },
  { name: "Disc Plough", category: "Plough", price: 800, unit: "day", owner: "owner3", loc: "Hassan", power: "Tractor mounted", fuel: "Tractor powered", capacity: "3 discs", year: 2020 },
  { name: "Coffee Pulper", category: "Processing", price: 1500, unit: "day", owner: "owner3", loc: "Hassan", power: "5 HP", fuel: "Electric", capacity: "500 kg/day", year: 2023 },
  { name: "Mini Tractor  implements", category: "Tractor", price: 750, unit: "hour", owner: "owner4", loc: "Tumakuru", power: "30 HP", fuel: "Diesel", capacity: "1 ton", year: 2021 },
  { name: "Cultivator  nine Tyne", category: "Cultivator", price: 700, unit: "day", owner: "owner4", loc: "Tumakuru", power: "Tractor mounted", fuel: "Tractor powered", capacity: "9 tyne", year: 2022 },
  { name: "Water Pump Set", category: "Irrigation", price: 400, unit: "day", owner: "owner4", loc: "Tumakuru", power: "5 HP", fuel: "Electric", capacity: "High flow", year: 2023 },
  { name: "Combine Harvester", category: "Harvester", price: 6500, unit: "day", owner: "owner5", loc: "BengaluruRural", power: "75 HP", fuel: "Diesel", capacity: "Multi-crop", year: 2022 },
  { name: "Power Weeder", category: "Weeder", price: 550, unit: "hour", owner: "owner5", loc: "BengaluruRural", power: "7 HP", fuel: "Petrol", capacity: "Inter-row", year: 2023 },
  { name: "Fertilizer Spreader", category: "Spreader", price: 500, unit: "day", owner: "owner5", loc: "BengaluruRural", power: "Tractor mounted", fuel: "Tractor powered", capacity: "500 kg", year: 2021 },
];


const equipmentPhotoFiles = {
  "Mahindra 575 DI Tractor": "tractor.jpg",
  "Rotavator 6 Feet": "rotavator.jpg",
  "Paddy Transplanter": "paddy-transplanter.jpg",
  "Power Tiller": "power-tiller.jpg",
  "Mini Harvester": "mini-harvester.jpg",
  "Boom Sprayer": "boom-sprayer.jpg",
  "Seed Drill Machine": "seed-drill.jpg",
  "Disc Plough": "disc-plough.jpg",
  "Coffee Pulper": "coffee-pulper.jpg",
  "Mini Tractor  implements": "mini-tractor.jpg",
  "Cultivator  nine Tyne": "cultivator.jpg",
  "Water Pump Set": "water-pump.jpg",
  "Combine Harvester": "combine-harvester.jpg",
  "Power Weeder": "power-weeder.jpg",
  "Fertilizer Spreader": "fertilizer-spreader.jpg",
};

const workerData = [
  { key: "worker1", skills: ["Paddy harvesting", "Planting"], rate: 650, rating: 4.8 },
  { key: "worker2", skills: ["Weeding", "Vegetable picking"], rate: 550, rating: 4.7 },
  { key: "worker3", skills: ["Tractor operation", "Ploughing"], rate: 900, rating: 4.9 },
  { key: "worker4", skills: ["Seed sowing", "Irrigation"], rate: 600, rating: 4.6 },
  { key: "worker5", skills: ["Coffee picking", "Pruning"], rate: 700, rating: 4.8 },
  { key: "worker6", skills: ["Fertilizer application", "Weeding"], rate: 550, rating: 4.5 },
  { key: "worker7", skills: ["Groundnut harvesting", "Sorting"], rate: 650, rating: 4.7 },
  { key: "worker8", skills: ["Vegetable cultivation", "Planting"], rate: 600, rating: 4.8 },
  { key: "worker9", skills: ["Harvester operation", "Loading"], rate: 850, rating: 4.6 },
  { key: "worker10", skills: ["Spraying", "General farm work"], rate: 550, rating: 4.7 },
];

async function upsertUser(data) {
  const place = locations[data.locationKey];
  let user = await User.findOne({ email: data.email });

  if (!user) {
    user = new User({
      name: data.name,
      email: data.email,
      password: DEMO_PASSWORD,
      role: data.role,
      planCode: data.role === "equipment_owner" ? "equipment_owner" : "farmer_free",
      location: place.name,
      geo: place.geo,
      locationSource: "manual",
      locationUpdatedAt: new Date(),
      businessName: data.businessName || "",
      bio: "AgroLink sample/demo account.",
      farmSize: data.farmSize || "",
      cropTypes: data.cropTypes || [],
      isActive: true,
    });
    await user.save(); // Runs the model's password-hashing middleware.
  } else {
    // Update only demo-owned account fields; never reset an existing account's password.
    user.name = data.name;
    user.role = data.role;
    user.location = place.name;
    user.geo = place.geo;
    user.locationSource = "manual";
    user.businessName = data.businessName || "";
    user.bio = "AgroLink sample/demo account.";
    user.farmSize = data.farmSize || "";
    user.cropTypes = data.cropTypes || [];
    user.isActive = true;
    await user.save();
  }

  return user;
}

async function run() {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is missing. Check backend/.env; do not paste the URI into chat.");
  }

  await connectDB();

  const users = {};
  for (const data of userData) users[data.key] = await upsertUser(data);

  let equipmentCount = 0;
  const equipmentDocs = [];
  for (const item of equipmentData) {
    const owner = users[item.owner];
    const place = locations[item.loc];
    const doc = await Equipment.findOneAndUpdate(
      { ownerId: owner._id, name: item.name },
      {
        $set: {
          ownerId: owner._id,
          owner: owner._id,
          type: item.category,
          name: item.name,
          category: item.category,
          price: item.price,
          pricing: { amount: item.price, unit: item.unit },
          rating: 4.5,
          location: place.name,
          geo: place.geo,
          availability: true,
          available: true,
          discount: 0,
          description: "DEMO LISTING — sample equipment for AgroLink demonstration only.",
          fine: 0,
          specs: { power: item.power, fuel: item.fuel, capacity: item.capacity, year: item.year },
          imageUrl: `/images/equipment/${equipmentPhotoFiles[item.name] || "tractor.jpg"}`,
        },
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    );
    equipmentDocs.push(doc);
    equipmentCount++;
  }

  let workerCount = 0;
  const workerDocs = {};
  for (const item of workerData) {
    const user = users[item.key];
    const place = locations[userData.find((u) => u.key === item.key).locationKey];
    const doc = await Worker.findOneAndUpdate(
      { userId: user._id },
      {
        $set: {
          userId: user._id,
          user: user._id,
          skills: item.skills,
          location: place.name,
          geo: place.geo,
          availability: true,
          available: true,
          pricing: { amount: item.rate, unit: "day" },
          rating: item.rating,
          notes: "DEMO PROFILE — sample worker profile for AgroLink demonstration only.",
        },
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    );
    workerDocs[item.key] = doc;
    workerCount++;
  }

  const bookingSpecs = [
    { farmer: "farmer1", item: equipmentDocs[0], type: "equipment", itemModel: "Equipment", amount: 1700, days: 2, status: "Completed" },
    { farmer: "farmer2", item: equipmentDocs[4], type: "equipment", itemModel: "Equipment", amount: 4500, days: 1, status: "Active" },
    { farmer: "farmer3", item: equipmentDocs[6], type: "equipment", itemModel: "Equipment", amount: 1900, days: 2, status: "Pending" },
    { farmer: "farmer4", item: equipmentDocs[11], type: "equipment", itemModel: "Equipment", amount: 800, days: 2, status: "Completed" },
    { farmer: "farmer5", item: equipmentDocs[12], type: "equipment", itemModel: "Equipment", amount: 6500, days: 1, status: "Active" },
    { farmer: "farmer1", item: workerDocs.worker1, type: "worker", itemModel: "Worker", amount: 1300, days: 2, status: "Completed" },
    { farmer: "farmer2", item: workerDocs.worker3, type: "worker", itemModel: "Worker", amount: 900, days: 1, status: "Active" },
    { farmer: "farmer3", item: workerDocs.worker5, type: "worker", itemModel: "Worker", amount: 1400, days: 2, status: "Pending" },
    { farmer: "farmer4", item: workerDocs.worker7, type: "worker", itemModel: "Worker", amount: 650, days: 1, status: "Completed" },
    { farmer: "farmer5", item: workerDocs.worker9, type: "worker", itemModel: "Worker", amount: 1700, days: 2, status: "Active" },
  ];

  let bookingCount = 0;
  for (const spec of bookingSpecs) {
    const farmer = users[spec.farmer];
    const providerId = spec.itemModel === "Equipment" ? spec.item.ownerId : spec.item.userId;
    await Booking.findOneAndUpdate(
      { farmerId: farmer._id, itemId: spec.item._id, type: spec.type },
      {
        $set: {
          farmerId: farmer._id,
          farmer: farmer._id,
          providerId,
          provider: providerId,
          type: spec.type,
          itemType: spec.itemModel,
          itemModel: spec.itemModel,
          itemId: spec.item._id,
          itemName: spec.item.name || (await User.findById(providerId).select("name")).name,
          amount: spec.amount,
          days: spec.days,
          quantity: 1,
          status: spec.status,
          category: spec.item.category || "Farm Labour",
          location: spec.item.location,
          fine: 0,
        },
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    );
    bookingCount++;
  }

  console.log("\nAgroLink demo data seed completed.");
  console.log(`Demo users checked/created: ${userData.length} (5 farmers, 5 equipment owners, 10 workers)`);
  console.log(`Equipment listings upserted: ${equipmentCount}`);
  console.log(`Worker profiles upserted: ${workerCount}`);
  console.log(`Bookings upserted: ${bookingCount}`);
  console.log("\nDemo login password for newly created demo accounts:", DEMO_PASSWORD);
  console.log("Demo account emails: demo.farmer1@example.com through demo.farmer5@example.com");
  console.log("Owner emails: demo.owner1@example.com through demo.owner5@example.com");
  console.log("Worker emails: demo.worker1@example.com through demo.worker10@example.com");
  console.log("\nThese are sample records only, not real users or real transactions.");
}

run()
  .catch((err) => {
    console.error("Demo data seeding failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    const mongoose = require("mongoose");
    await mongoose.disconnect().catch(() => {});
  });
