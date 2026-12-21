'use strict';

const mongoose = require('mongoose');

const questionBankQuestionSchema = new mongoose.Schema({
  questionText: { type: String, required: true, trim: true },
  questionType: {
    type:    String,
    enum:    ['test', 'descriptive', 'numerical'],
    default: 'test',
  },
  options: [{ 
    text: { type: String, default: '' },
    isCorrect: { type: Boolean, default: false }
  }],
  weight:  { type: Number, default: 1, min: 0 },
  order:   { type: Number, default: 0 },
  unit:    { type: String, default: '' },
});

const testBankSchema = new mongoose.Schema(
  {
    title:        { type: String, required: true, trim: true },
    testType:     { type: String, required: true, trim: true },
    questionMode: {
      type:    String,
      enum:    ['test', 'descriptive', 'numerical', 'mixed'],
      default: 'mixed',
    },
    description: { type: String, default: '', trim: true },
    questions:   [questionBankQuestionSchema],
    isActive:    { type: Boolean, default: true },
    createdBy:   { type: String,  default: 'admin' },
  },
  {
    timestamps: true,
    toJSON:     { virtuals: true },
    toObject:   { virtuals: true },
  }
);

testBankSchema.virtual('questionCount').get(function () {
  return this.questions ? this.questions.length : 0;
});

testBankSchema.index({ testType: 1 });
testBankSchema.index({ createdAt: -1 });

module.exports = mongoose.model('TestBank', testBankSchema);