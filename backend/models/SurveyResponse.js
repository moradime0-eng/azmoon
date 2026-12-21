// backend/models/SurveyResponse.js
"use strict";

const mongoose = require("mongoose");

const surveyResponseSchema = new mongoose.Schema(
  {
    templateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SurveyTemplate",
      required: true,
      index: true,
    },

    sessionToken: { type: String, required: true, unique: true, index: true },

    status: {
      type: String,
      enum: ["not_started", "in_progress", "paused", "completed"],
      default: "not_started",
    },

    currentStep: { type: String, default: "landing" },
    currentQuestionIndex: { type: Number, default: 0 },
    currentMTMIndex: { type: Number, default: 0 },

    // ★ NEW: Participant info (for restricted surveys)
    participantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Participant",
      default: null,
    },
    participantInfo: {
      fullName: { type: String, default: "" },
      phoneNumber: { type: String, default: "" },
      nationalCode: { type: String, default: "" },
    },

    // Flexible demographics
    demographics: { type: mongoose.Schema.Types.Mixed, default: {} },

    // questionCode -> response value
    mainResponses: { type: Map, of: mongoose.Schema.Types.Mixed, default: {} },

    mtmResponses: [
      {
        questionCode: String,
        selectedMoment: String,
        impactLevel: { type: Number, default: null },
      },
    ],

    startedAt: { type: Date, default: Date.now },
    lastUpdatedAt: { type: Date, default: Date.now },
    completedAt: Date,

    metadata: {
      userAgent: String,
      screenSize: String,
      totalTimeSeconds: Number,
      resumeCount: { type: Number, default: 0 },
      ipHash: String,
    },
  },
  { timestamps: true },
);

surveyResponseSchema.index({ templateId: 1, status: 1, createdAt: -1 });
// ★ NEW: Index for finding participant responses
surveyResponseSchema.index({ templateId: 1, participantId: 1 });
surveyResponseSchema.index({
  templateId: 1,
  "participantInfo.phoneNumber": 1,
  "participantInfo.nationalCode": 1,
});

module.exports = mongoose.model("SurveyResponse", surveyResponseSchema);