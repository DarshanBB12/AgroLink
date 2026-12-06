const express = require("express");
const c = require("../controllers/offerController");
const { protect, authorize } = require("../middleware/auth");

const router = express.Router();

router.get("/", protect, c.listActiveOffers);
router.post("/validate", protect, authorize("farmer"), c.validateCoupon);

router.get("/admin/all", protect, authorize("admin"), c.adminListOffers);
router.post("/admin", protect, authorize("admin"), c.adminCreateOffer);
router.put("/admin/:id", protect, authorize("admin"), c.adminUpdateOffer);
router.delete("/admin/:id", protect, authorize("admin"), c.adminDeleteOffer);

module.exports = router;
