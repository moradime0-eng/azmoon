'use strict';

const mongoose = require('mongoose');

const questionSchema = new mongoose.Schema({
  questionText: { type: String, required: true },
  questionType: {
    type:    String,
    enum:    ['test', 'descriptive', 'numerical'],
    default: 'test',
  },
  options: [
    {
      text:      String,
      isCorrect: Boolean,
    },
  ],
  weight:              { type: Number, default: 1, min: 0 },
  order:               { type: Number, default: 0 },
  unit:                { type: String, default: '' },
  correctAnswer:       { type: Number, default: null },
  numericalTolerance: { type: Number, default: 0, min: 0 },
});

const participantSchema = new mongoose.Schema({
  fullName:     { type: String, required: true },
  phoneNumber:  { type: String, required: true },
  nationalCode: { type: String, required: true },
  datasetId: {
    type:    mongoose.Schema.Types.ObjectId,
    ref:     'Dataset',
    default: null,
  },
});

const testSchema = new mongoose.Schema(
  {
    // ─── Test code (unique, human-readable) ──────────
    testCode: {
      type:      String,
      unique:    true,
      sparse:    true,
      trim:      true,
      uppercase: true,
      default:   null,
    },

    title: {
      type:     String,
      required: true,
      trim:     true,
    },
    description: {
      type:     String,
      required: true,
    },
    publicDescription: {
      type:    String,
      default: null,
      trim:    true,
    },
    organization: {
      type:    String,
      default: '',
      trim:    true,
    },

    // ─── Timing — all calculated server-side ─────────
    startTime: {
      type:     Date,
      required: true,
    },
    delayMinutes: {
      type:    Number,
      default: 0,
      min:     [0, 'تاخیر نمی‌تواند منفی باشد'],
    },
    testDate: {
      type:     String,
      required: true,
    },
    duration: {
      type:     Number,
      required: true,
      min:      1,
    },

    questions:    [questionSchema],
    participants: [participantSchema],

    datasetId: {
      type:    mongoose.Schema.Types.ObjectId,
      ref:     'Dataset',
      default: null,
    },
    testBankId: {
      type:    mongoose.Schema.Types.ObjectId,
      ref:     'TestBank',
      default: null,
    },
    testGroupId: {
      type:    mongoose.Schema.Types.ObjectId,
      ref:     'TestGroup',
      default: null,
    },

    isActive:  { type: Boolean, default: true },
    createdBy: { type: String,  default: 'admin' },

    // ─── Self-registration settings ───────────────────
    isPublic:              { type: Boolean, default: false },
    allowSelfRegistration: { type: Boolean, default: false },
    maxCapacity: {
      type:    Number,
      default: null,
      min:     [1, 'ظرفیت حداقل ۱ نفر'],
    },
    currentEnrolled: { type: Number, default: 0, min: 0 },
    passThreshold: {
      type:    Number,
      default: 60,
      min:     [0,   'نمره قبولی نمی‌تواند منفی باشد'],
      max:     [100, 'نمره قبولی نمی‌تواند بیشتر از ۱۰۰ باشد'],
    },
    registrationStartDate: { type: Date,   default: null },
    registrationEndDate:   { type: Date,   default: null },
    category: {
      type:    String,
      default: 'عمومی',
      trim:    true,
    },
  },
  { timestamps: true }
);

// ─── Indexes ──────────────────────────────────────────────
testSchema.index({ isActive: 1, startTime: 1 });
testSchema.index({ isPublic: 1, isActive: 1, startTime: 1 });
testSchema.index({ testGroupId: 1 });
testSchema.index({ category: 1, isPublic: 1, isActive: 1 });
testSchema.index({ organization: 1, isActive: 1 });
testSchema.index({ testCode: 1 }, { sparse: true });
testSchema.index({ 'participants.phoneNumber': 1, 'participants.nationalCode': 1 });
testSchema.index({ isPublic: 1, isActive: 1, allowSelfRegistration: 1, startTime: 1 });

// ─── Virtual: actual start time (with delay) ─────────────
testSchema.virtual('actualStartTime').get(function () {
  const delay = Number(this.delayMinutes) || 0;
  return new Date(new Date(this.startTime).getTime() + delay * 60_000);
});

// ─── Virtual: global end time ─────────────────────────────
testSchema.virtual('actualEndTime').get(function () {
  const delay      = Number(this.delayMinutes) || 0;
  const actualStart = new Date(new Date(this.startTime).getTime() + delay * 60_000);
  return new Date(actualStart.getTime() + Number(this.duration) * 60_000);
});

module.exports = mongoose.model('Test', testSchema);