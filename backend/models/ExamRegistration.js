'use strict';

const mongoose = require('mongoose');

const examRegistrationSchema = new mongoose.Schema(
  {
    userId: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      'RegisteredUser',
      required: [true, 'شناسه کاربر الزامی است'],
    },
    testId: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      'Test',
      required: [true, 'شناسه آزمون الزامی است'],
    },
    participantId: {
      type:    mongoose.Schema.Types.ObjectId,
      ref:     'Participant',
      default: null,
    },
    testGroupId: {
      type:    mongoose.Schema.Types.ObjectId,
      ref:     'TestGroup',
      default: null,
    },
    status: {
      type: String,
      enum: {
        values:  ['confirmed', 'cancelled'],
        message: 'وضعیت نامعتبر است',
      },
      default: 'confirmed',
    },
    source: {
      type: String,
      enum: {
        values:  ['self_registered', 'admin_added', 'excel_import'],
        message: 'منبع نامعتبر است',
      },
      default: 'self_registered',
    },
    cancellationReason: { type: String, default: '', trim: true },
    cancellationDate:   { type: Date,   default: null },

    // ── Participation tracking ──────────────────────────
    // Whether the participant actually entered and started the exam
    didParticipate: {
      type:    Boolean,
      default: false,
    },
    // Server-set timestamp when participant first started the exam
    examStartedAt: {
      type:    Date,
      default: null,
    },
    // Server-set timestamp when participant submitted / session ended
    examSubmittedAt: {
      type:    Date,
      default: null,
    },
    // All participant answers — always preserved regardless of status or outcome
    answers: {
      type:    mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  { timestamps: true }
);

// ─── Indexes ──────────────────────────────────────────────
examRegistrationSchema.index({ userId: 1, testId: 1 }, { unique: true });
examRegistrationSchema.index({ testId: 1, status: 1 });
examRegistrationSchema.index({ userId: 1, status: 1 });
examRegistrationSchema.index({ userId: 1, testGroupId: 1, status: 1 });
examRegistrationSchema.index({ testId: 1, didParticipate: 1 });

module.exports = mongoose.model('ExamRegistration', examRegistrationSchema);