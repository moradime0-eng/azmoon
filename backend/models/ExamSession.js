'use strict';

const mongoose = require('mongoose');

const participantEntrySchema = new mongoose.Schema(
  {
    enteredAt: { type: Date,   default: Date.now },
    ipAddress: { type: String, default: '' },
    userAgent: { type: String, default: '' },
    event:     { type: String, default: 'start' },
  },
  { _id: true }
);

const examSessionSchema = new mongoose.Schema(
  {
    testId: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      'Test',
      required: true,
    },
    participantId: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      'Participant',
      required: true,
    },
    datasetId: {
      type:    mongoose.Schema.Types.ObjectId,
      ref:     'Dataset',
      default: null,
    },
    sessionToken: {
      type:     String,
      required: true,
      unique:   true,
      index:    true,
    },

    // ─── Answer maps ──────────────────────────────────
    answers:            { type: Map, of: mongoose.Schema.Types.Mixed, default: () => new Map() },
    descriptiveAnswers: { type: Map, of: String,                      default: () => new Map() },
    numericalAnswers:  { type: Map, of: mongoose.Schema.Types.Mixed, default: () => new Map() },

    // ─── Snapshot (backup of last saved state) ────────
    answersSnapshot: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },

    flaggedQuestions: { type: [String], default: [] },

    // ─── Server-calculated times ──────────────────────
    startTime: { type: Date, default: Date.now },
    endTime:   { type: Date, default: null },

    lastActivity:   { type: Date,    default: Date.now },
    isActive:       { type: Boolean, default: true },
    allowResume:    { type: Boolean, default: false },
    resumedAt:      { type: Date,    default: null },
    resumedBy: {
      type:    mongoose.Schema.Types.ObjectId,
      ref:     'Admin',
      default: null,
    },

    ipAddress: { type: String, default: '' },
    userAgent: { type: String, default: '' },

    entryLog:       { type: [participantEntrySchema], default: [] },
    reconnectCount: { type: Number, default: 0 },

    // ─── Submission tracking ──────────────────────────
    submittedAt: { type: Date,    default: null },
    isSubmitted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// ─── Indexes ──────────────────────────────────────────────
examSessionSchema.index(
  { testId: 1, participantId: 1 },
  { unique: true }
);

examSessionSchema.index(
  { endTime: 1 },
  { expireAfterSeconds: 7 * 24 * 60 * 60 }
);

examSessionSchema.index({ participantId: 1, isActive: 1 });

module.exports = mongoose.model('ExamSession', examSessionSchema);