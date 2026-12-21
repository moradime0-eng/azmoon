'use strict';

const mongoose = require('mongoose');

const QUESTION_TYPES = ['test', 'descriptive', 'numerical'];

const testAnswerSchema = new mongoose.Schema(
  {
    questionId:          { type: String,  required: true },
    questionType:        { type: String,  enum: QUESTION_TYPES, default: 'test' },
    selectedOptionIndex: { type: Number,  default: null },
    isCorrect:           { type: Boolean, default: null },
    descriptiveAnswer:   { type: String,  default: '' },
    numericalAnswer:    { type: Number,  default: null },
    numericalIsCorrect: { type: Boolean, default: null },
    descriptiveScore:    { type: Number,  default: null },
    isGraded:            { type: Boolean, default: false },
  },
  { _id: false }
);

const testResultSchema = new mongoose.Schema(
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
    participantInfo: {
      fullName:     { type: String, default: '' },
      phoneNumber:  { type: String, default: '' },
      nationalCode: { type: String, default: '' },
    },

    answers: { type: [testAnswerSchema], default: [] },

    totalQuestions: { type: Number, default: 0 },
    correctAnswers: { type: Number, default: 0 },
    score:          { type: Number, default: 0 },
    maxScore:       { type: Number, default: 0 },
    percentage:     { type: Number, default: 0 },

    // ─── Server-calculated times ──────────────────────
    startTime: { type: Date,   default: Date.now },
    endTime:   { type: Date,   default: null },
    duration:  { type: Number, default: 0 },       // seconds

    isCompleted:   { type: Boolean, default: false },
    isFullyGraded: { type: Boolean, default: false },

    // ─── Participation status — always written ────────
    participationStatus: {
      type:    String,
      enum:    ['completed', 'timed_out', 'in_progress', 'force_submitted'],
      default: 'in_progress',
    },
  },
  { timestamps: true }
);

// ─── Indexes ──────────────────────────────────────────────
testResultSchema.index({ testId: 1, participantId: 1 }, { unique: true });
testResultSchema.index({ testId: 1, isCompleted: 1 });
testResultSchema.index({ testId: 1, percentage: -1 });
testResultSchema.index({ testId: 1, isFullyGraded: 1, isCompleted: 1 });
testResultSchema.index({ participantId: 1, isCompleted: 1 });
testResultSchema.index({ isCompleted: 1, isFullyGraded: 1 });
testResultSchema.index({ 'participantInfo.nationalCode': 1 });
testResultSchema.index({ createdAt: -1 });

module.exports = mongoose.model('TestResult', testResultSchema);