const express = require("express");
const { body, param } = require("express-validator");
const c = require("../controllers/assistantController");
const { protect } = require("../middleware/auth");
const validate = require("../middleware/validate");

const router = express.Router();
const SUPPORTED_LANGS = ["en", "kn", "hi", "te", "ta"];

router.use(protect);

router.get("/status", c.status);

router.post(
  "/chat",
  [
    body("message").isString().trim().isLength({ min: 1, max: 2000 }).withMessage("Message is required (1-2000 chars)"),
    body("language")
      .optional()
      .isIn(SUPPORTED_LANGS)
      .withMessage("Unsupported language. Supported languages: English (en), Kannada (kn), Hindi (hi), Telugu (te), Tamil (ta)"),
    body("conversationId").optional({ nullable: true }).isMongoId().withMessage("Invalid conversation ID"),
    body("newConversation").optional().isBoolean(),
    body("sessionHistory").optional().isArray({ max: 16 }),
  ],
  validate,
  c.chat
);

router.post(
  "/voice",
  [
    body("transcript").optional().isString().trim().isLength({ min: 1, max: 2000 }),
    body("message").optional().isString().trim().isLength({ min: 1, max: 2000 }),
    body("language")
      .optional()
      .isIn(SUPPORTED_LANGS)
      .withMessage("Unsupported language. Supported languages: English (en), Kannada (kn), Hindi (hi), Telugu (te), Tamil (ta)"),
    body("conversationId").optional({ nullable: true }).isMongoId().withMessage("Invalid conversation ID"),
    body("newConversation").optional().isBoolean(),
    body("sessionHistory").optional().isArray({ max: 16 }),
  ],
  validate,
  c.voice
);

router.get("/conversations", c.listConversations);
router.post(
  "/conversations",
  [
    body("title").optional().isString().trim().isLength({ min: 1, max: 120 }),
    body("language").optional().isIn(SUPPORTED_LANGS),
  ],
  validate,
  c.createConversation
);
router.get(
  "/conversations/:id",
  [param("id").isMongoId().withMessage("Invalid conversation ID")],
  validate,
  c.getConversation
);
router.delete(
  "/conversations/:id",
  [param("id").isMongoId().withMessage("Invalid conversation ID")],
  validate,
  c.deleteConversation
);

router.post(
  "/transcribe",
  [
    body("audioBase64").isString().isLength({ min: 50, max: 950000 }).withMessage("Valid recorded audio is required"),
    body("mimeType").optional().isString().isLength({ max: 80 }),
    body("language").optional().isIn(SUPPORTED_LANGS),
  ],
  validate,
  c.transcribe
);

router.get("/history", c.getHistory);
router.delete("/history", c.clearHistory);
router.put("/preferences", c.updatePreferences);
router.get("/nearby", c.nearby);
router.get("/reverse-geocode", c.reverseGeocode);
router.get("/geocode", c.geocode);
router.post(
  "/search",
  [body("query").isString().trim().isLength({ min: 1, max: 500 }).withMessage("Search query is required")],
  validate,
  c.smartSearch
);

module.exports = router;
