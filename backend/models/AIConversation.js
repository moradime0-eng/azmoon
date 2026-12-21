"use strict";

const mongoose = require("mongoose");

const aiConversationSchema = new mongoose.Schema(
  {
    sessionId: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },
    role: {
      type: String,
      enum: ["user", "assistant", "system"],
      required: true,
    },
    content: {
      type: String,
      required: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    fileContext: {
      type: String,
      default: null,
    },
    intent: {
      type: String,
      default: null,
    },
    tokenCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  },
);

// ─── Indexes ──────────────────────────────────────────────
aiConversationSchema.index({ sessionId: 1, createdAt: 1 });
aiConversationSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 14 * 24 * 60 * 60 },
); // TTL: 14 days

module.exports = mongoose.model("AIConversation", aiConversationSchema);
