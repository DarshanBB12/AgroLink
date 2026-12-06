const mongoose = require("mongoose");

const assistantMessageSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ["user", "assistant"],
      required: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 4000,
    },
    language: {
      type: String,
      enum: ["en", "kn", "hi", "te", "ta", "ml"],
      default: "en",
    },
    intent: {
      type: String,
      enum: ["chat", "voice", "search", "nearby"],
      default: "chat",
    },
    suggestions: [{ type: String }],
    searchResults: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    nearbyResults: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    provider: {
      type: String,
      default: "extension-engine",
    },
  },
  { timestamps: true }
);

assistantMessageSchema.index({ userId: 1, createdAt: 1 });

module.exports = mongoose.model("AssistantMessage", assistantMessageSchema);
