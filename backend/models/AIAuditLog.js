"use strict";

const mongoose = require("mongoose");

const aiAuditLogSchema = new mongoose.Schema(
  {
    sessionId: {
      type: String,
      required: true,
      index: true,
    },
    userId: {
      type: String,
      default: "admin",
      index: true,
    },

    // ─── Request ───────────────────────────────────────
    userMessage: {
      type: String,
      required: true,
    },
    detectedIntent: {
      type: String,
      default: null,
    },

    // ─── Plan ──────────────────────────────────────────
    plan: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },

    // ─── Execution ─────────────────────────────────────
    action: {
      type: String,
      default: null,
    },
    actionStatus: {
      type: String,
      enum: ["success", "failed", "cancelled", "pending"],
      default: "pending",
    },
    actionInput: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    actionOutput: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },

    // ─── Resources ─────────────────────────────────────
    createdResources: [
      {
        type: {
          type: String,
          enum: [
            "testbank",
            "dataset",
            "exam",
            "participant",
            "knowledge_document",
          ],
        },
        id: String,
        title: String,
      },
    ],

    // ─── Performance ──────────────────────────────────
    executionTimeMs: {
      type: Number,
      default: 0,
    },
    modelUsed: {
      type: String,
      default: null,
    },
    tokenCount: {
      type: Number,
      default: 0,
    },

    // ─── Error ─────────────────────────────────────────
    error: {
      type: String,
      default: null,
    },
    errorStack: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

// ─── Indexes ──────────────────────────────────────────────
aiAuditLogSchema.index({ sessionId: 1, createdAt: -1 });
aiAuditLogSchema.index({ userId: 1, createdAt: -1 });
aiAuditLogSchema.index({ actionStatus: 1, createdAt: -1 });
aiAuditLogSchema.index({ createdAt: -1 });
aiAuditLogSchema.index({ detectedIntent: 1, createdAt: -1 });

module.exports = mongoose.model("AIAuditLog", aiAuditLogSchema);
