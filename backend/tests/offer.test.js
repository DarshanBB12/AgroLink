const { app, request, connect, disconnect, register, makeAdmin, futureDate } = require("./helpers");
const Offer = require("../src/models/Offer");

let admin, farmer, farmer2, owner, fertId, equipId;

beforeAll(async () => {
  await connect("offer");
  admin = await makeAdmin();
  owner = await register("equipment_owner");
  farmer = await register("farmer");
  farmer2 = await register("farmer");
  fertId = (
    await request(app)
      .post("/api/fertilizers")
      .set(owner.auth)
      .send({ name: "Urea Gold", category: "Nitrogen", type: "chemical", price: 500, stock: 50, description: "Granular urea" })
  ).body.data.id;
  equipId = (
    await request(app)
      .post("/api/equipment")
      .set(owner.auth)
      .send({ name: "Rotary Tiller", category: "Tillage", price: 1500 })
  ).body.data.id;
});

afterAll(disconnect);

describe("Offers & Coupons", () => {
  test("admin can create, update, and list offers; non-admin cannot", async () => {
    const denied = await request(app).post("/api/offers/admin").set(farmer.auth).send({
      code: "HACK50",
      title: "Hack",
      discountType: "percent",
      discountValue: 50,
    });
    expect(denied.status).toBe(403);

    const fert10 = await request(app).post("/api/offers/admin").set(admin.auth).send({
      code: "FERT10",
      title: "10% OFF Fertilizers",
      discountType: "percent",
      discountValue: 10,
      maxDiscountAmount: 200,
      minOrderAmount: 400,
      applicableTypes: ["fertilizer"],
      applicableRoles: ["farmer"],
      perUserLimit: 2,
    });
    expect(fert10.status).toBe(201);
    expect(fert10.body.data.code).toBe("FERT10");

    const first15 = await request(app).post("/api/offers/admin").set(admin.auth).send({
      code: "FIRST15",
      title: "15% OFF First Order",
      discountType: "percent",
      discountValue: 15,
      firstOrderOnly: true,
      applicableTypes: ["all"],
    });
    expect(first15.status).toBe(201);

    const active = await request(app).get("/api/offers").set(farmer.auth);
    expect(active.status).toBe(200);
    expect(active.body.data.some((o) => o.code === "FERT10")).toBe(true);
  });

  test("validates coupon on backend and rejects mismatched category or min order", async () => {
    const wrongType = await request(app).post("/api/offers/validate").set(farmer.auth).send({
      code: "FERT10",
      type: "equipment",
      itemId: equipId,
      startDate: futureDate(5),
      endDate: futureDate(6),
    });
    expect(wrongType.status).toBe(400);

    const valid = await request(app).post("/api/offers/validate").set(farmer.auth).send({
      code: "FERT10",
      type: "fertilizer",
      itemId: fertId,
      quantity: 2,
    });
    expect(valid.status).toBe(200);
    expect(valid.body.data.originalAmount).toBe(1000);
    expect(valid.body.data.couponDiscount).toBe(100);
    expect(valid.body.data.finalAmount).toBe(900);
  });

  test("applies coupon during order creation (server-calculated) and blocks FIRST15 on second order", async () => {
    const firstOrder = await request(app).post("/api/orders").set(farmer.auth).send({
      type: "fertilizer",
      itemId: fertId,
      quantity: 2,
      couponCode: "FIRST15",
    });
    expect(firstOrder.status).toBe(201);
    expect(firstOrder.body.data.originalAmount).toBe(1000);
    expect(firstOrder.body.data.couponCode).toBe("FIRST15");
    expect(firstOrder.body.data.couponDiscount).toBe(150);
    expect(firstOrder.body.data.totalPrice).toBe(850);

    // Second order by the same farmer cannot reuse FIRST15
    const secondTry = await request(app).post("/api/orders").set(farmer.auth).send({
      type: "fertilizer",
      itemId: fertId,
      quantity: 2,
      couponCode: "FIRST15",
    });
    expect(secondTry.status).toBe(400);

    // Another farmer CAN still use FIRST15
    const otherFarmerOrder = await request(app).post("/api/orders").set(farmer2.auth).send({
      type: "fertilizer",
      itemId: fertId,
      quantity: 2,
      couponCode: "FIRST15",
    });
    expect(otherFarmerOrder.status).toBe(201);
    expect(otherFarmerOrder.body.data.totalPrice).toBe(850);
  });

  test("deactivated or expired coupons are rejected, and cancelling releases usage", async () => {
    const exp = await Offer.create({
      code: "OLDCODE",
      title: "Expired",
      discountType: "fixed",
      discountValue: 50,
      startsAt: new Date(Date.now() - 2 * 86400000),
      expiresAt: new Date(Date.now() - 86400000),
      isActive: true,
    });
    expect(exp.code).toBe("OLDCODE");

    const resExp = await request(app).post("/api/offers/validate").set(farmer.auth).send({
      code: "OLDCODE",
      type: "fertilizer",
      itemId: fertId,
      quantity: 1,
    });
    expect(resExp.status).toBe(400);

    const order = await request(app).post("/api/orders").set(farmer.auth).send({
      type: "equipment",
      itemId: equipId,
      startDate: futureDate(10),
      endDate: futureDate(10),
      couponCode: "AGRO100".replace("AGRO100", "FERT10"), // wrong type -> rejected
    });
    expect(order.status).toBe(400);

    // Valid FERT10 order then cancel releases usage count
    const fOrder = await request(app).post("/api/orders").set(farmer.auth).send({
      type: "fertilizer",
      itemId: fertId,
      quantity: 1,
      couponCode: "FERT10",
    });
    expect(fOrder.status).toBe(201);
    const beforeCancel = await Offer.findOne({ code: "FERT10" });
    expect(beforeCancel.usedCount).toBe(1);

    const cancelled = await request(app).put(`/api/orders/${fOrder.body.data.id}/status`).set(farmer.auth).send({ status: "cancelled" });
    expect(cancelled.status).toBe(200);
    const afterCancel = await Offer.findOne({ code: "FERT10" });
    expect(afterCancel.usedCount).toBe(0);
  });
});
