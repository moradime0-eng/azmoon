"use strict";

const mongoose = require("mongoose");

const aiResourceMemorySchema = new mongoose.Schema(
  {
    sessionId: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },
    userId: {
      type: String,
      default: "admin",
      index: true,
      trim: true,
    },
    resourceType: {
      type: String,
      enum: [
        "testbank",
        "dataset",
        "exam",
        "participant_group",
        "knowledge_document",
      ],
      required: true,
      index: true,
    },
    resourceId: {
      type: String,
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  },
);

// ─── Indexes ──────────────────────────────────────────────
aiResourceMemorySchema.index({ sessionId: 1, resourceType: 1, createdAt: -1 });
aiResourceMemorySchema.index({ userId: 1, resourceType: 1, createdAt: -1 });
aiResourceMemorySchema.index(
  { resourceType: 1, resourceId: 1 },
  { unique: true, sparse: true },
);

module.exports = mongoose.model("AIResourceMemory", aiResourceMemorySchema);
