"use strict";

const mongoose = require("mongoose");

const aiSessionSchema = new mongoose.Schema(
  {
    sessionId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    userId: {
      type: String,
      default: "admin",
      index: true,
      trim: true,
    },
    currentIntent: {
      type: String,
      default: null,
      enum: [
        null,
        "create_testbank",
        "create_dataset",
        "create_exam",
        "create_testgroup",
        "import_participants",
        "search_knowledge",
        "update_resource",
        "delete_resource",
        "list",
        "chat",
      ],
    },
    currentStep: {
      type: String,
      default: null,
      enum: [
        null,
        "gathering_info",
        "wizard",
        "planning",
        "awaiting_confirmation",
        "executing",
        "done",
      ],
    },
    missingFields: {
      type: [String],
      default: [],
    },
    collectedData: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    pendingConfirmation: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    wizardState: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    lastTestBankId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TestBank",
      default: null,
    },
    lastTestBankTitle: { type: String, default: null },
    lastDatasetId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Dataset",
      default: null,
    },
    lastDatasetTitle: { type: String, default: null },
    lastExamId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Test",
      default: null,
    },
    lastExamTitle: { type: String, default: null },
    lastSurveyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SurveyTemplate",
      default: null,
    },
    lastSurveyTitle: { type: String, default: null },
    lastSurveySlug: { type: String, default: null },
    lastTestGroupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TestGroup",
      default: null,
    },
    lastTestGroupTitle: { type: String, default: null },
    lastParticipantCount: { type: Number, default: 0 },
    activeWorkflowId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AIWorkflow",
      default: null,
    },
    hasUnfinishedTask: { type: Boolean, default: false },
    language: { type: String, enum: ["fa", "en"], default: "fa" },
    lastActivity: { type: Date, default: Date.now },
    messageCount: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

// ─── Indexes ──────────────────────────────────────────────
aiSessionSchema.index(
  { lastActivity: 1 },
  { expireAfterSeconds: 7 * 24 * 60 * 60 },
);
aiSessionSchema.index({ userId: 1, lastActivity: -1 });
aiSessionSchema.index({ hasUnfinishedTask: 1, lastActivity: -1 });

aiSessionSchema.pre("save", function (next) {
  this.lastActivity = new Date();
  next();
});

module.exports = mongoose.model("AISession", aiSessionSchema);
