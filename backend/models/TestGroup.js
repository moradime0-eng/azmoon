'use strict';

const mongoose = require('mongoose');

const testGroupSchema = new mongoose.Schema(
  {
    name:         { type: String, required: [true, 'نام گروه آزمون الزامی است'], trim: true },
    organization: { type: String, required: [true, 'نام سازمان الزامی است'],    trim: true },
    description:  { type: String, default: '', trim: true },
    category:     { type: String, default: 'عمومی', trim: true },
    testIds: [
      { type: mongoose.Schema.Types.ObjectId, ref: 'Test' },
    ],
    exclusiveRegistration: { type: Boolean, default: true },
    isActive:              { type: Boolean, default: true },
    createdBy:             { type: String,  default: 'admin' },
  },
  { timestamps: true }
);

testGroupSchema.index({ organization: 1, category: 1 });
testGroupSchema.index({ testIds: 1 });

module.exports = mongoose.model('TestGroup', testGroupSchema);