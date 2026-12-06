const express = require("express");
const { body } = require("express-validator");
const c = require("../controllers/assistantController");
const { protect } = require("../middleware/auth");
const validate = require("../middleware/validate");

const router = express.Router();

router.use(protect);

router.get("/status", c.status);
router.post(
  "/chat",
  [
    body("message").isString().trim().isLength({ min: 1, max: 2000 }).withMessage("Message is required (1-2000 chars)"),
    body("language").optional().isIn(["en", "kn", "hi", "te", "ta", "ml"]).withMessage("Invalid language"),
  ],
  validate,
  c.chat
);
router.post(
  "/voice",
  [
    body("transcript").optional().isString().trim().isLength({ min: 1, max: 2000 }),
    body("message").optional().isString().trim().isLength({ min: 1, max: 2000 }),
    body("language").optional().isIn(["en", "kn", "hi", "te", "ta", "ml"]).withMessage("Invalid language"),
  ],
  validate,
  c.voice
);
router.get("/history", c.getHistory);
router.delete("/history", c.clearHistory);
router.put("/preferences", c.updatePreferences);
router.get("/nearby", c.nearby);
router.post(
  "/search",
  [body("query").isString().trim().isLength({ min: 1, max: 500 }).withMessage("Search query is required")],
  validate,
  c.smartSearch
);

module.exports = router;
