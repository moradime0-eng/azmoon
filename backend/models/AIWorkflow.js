"use strict";

const mongoose = require("mongoose");

const workflowStepSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
    },
    type: {
      type: String,
      enum: [
        "create_testbank",
        "create_dataset",
        "create_exam",
        "import_participants",
        "search_knowledge",
        "analyze_document",
        "generate_questions",
        "assign_participants",
        "publish_exam",
        "custom",
      ],
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "in_progress", "completed", "failed", "skipped"],
      default: "pending",
    },
    input: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    output: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    error: {
      type: String,
      default: null,
    },
    retryCount: {
      type: Number,
      default: 0,
    },
    maxRetries: {
      type: Number,
      default: 3,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: true },
);

const aiWorkflowSchema = new mongoose.Schema(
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
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      enum: [
        "pending",
        "awaiting_confirmation",
        "in_progress",
        "completed",
        "failed",
        "cancelled",
      ],
      default: "pending",
    },
    steps: {
      type: [workflowStepSchema],
      default: [],
    },
    currentStepIndex: {
      type: Number,
      default: 0,
    },
    input: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    output: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    error: {
      type: String,
      default: null,
    },
    createdResources: [
      {
        type: {
          type: String,
          enum: [
            "testbank",
            "dataset",
            "exam",
            "participant_group",
            "knowledge_document",
          ],
        },
        id: String,
        title: String,
      },
    ],
    // For rollback
    undoStack: [
      {
        action: String,
        resourceType: String,
        resourceId: String,
      },
    ],
  },
  {
    timestamps: true,
  },
);

// ─── Indexes ──────────────────────────────────────────────
aiWorkflowSchema.index({ sessionId: 1, createdAt: -1 });
aiWorkflowSchema.index({ status: 1, createdAt: -1 });
aiWorkflowSchema.index({ userId: 1, status: 1 });

module.exports = mongoose.model("AIWorkflow", aiWorkflowSchema);
