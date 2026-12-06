const mongoose = require("mongoose");

const assistantMessageSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AssistantConversation",
      index: true,
      default: null,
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
      default: "gemini",
    },
  },
  { timestamps: true }
);

assistantMessageSchema.index({ userId: 1, conversationId: 1, createdAt: 1 });
assistantMessageSchema.index({ userId: 1, createdAt: 1 });

module.exports = mongoose.model("AssistantMessage", assistantMessageSchema);
