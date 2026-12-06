const mongoose = require("mongoose");

const assistantConversationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    title: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "New Conversation",
    },
    language: {
      type: String,
      enum: ["en", "kn", "hi", "te", "ta", "ml"],
      default: "en",
    },
    messageCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastMessagePreview: {
      type: String,
      trim: true,
      maxlength: 200,
      default: "",
    },
    lastMessageAt: {
      type: Date,
      default: Date.now,
    },
    retentionConsent: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

assistantConversationSchema.index({ userId: 1, lastMessageAt: -1 });

module.exports = mongoose.model("AssistantConversation", assistantConversationSchema);
