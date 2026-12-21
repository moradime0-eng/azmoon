'use strict';

const mongoose = require('mongoose');

const examUploadSchema = new mongoose.Schema(
  {
    sessionToken: {
      type:     String,
      required: true,
      index:    true,
    },
    testId: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      'Test',
      required: true,
      index:    true,
    },
    participantId: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      'Participant',
      required: true,
      index:    true,
    },
    // GridFS file ID
    gridfsFileId: {
      type:     mongoose.Schema.Types.ObjectId,
      required: true,
    },
    originalName: {
      type:     String,
      required: true,
      trim:     true,
    },
    storedName: {
      type:     String,
      required: true,
    },
    mimeType: {
      type:    String,
      default: 'application/octet-stream',
    },
    fileSize: {
      type:    Number,
      default: 0,
    },
    // Logical path returned to client (used as identifier for delete)
    filePath: {
      type:     String,
      required: true,
      unique:   true,
    },
    uploadedAt: {
      type:    Date,
      default: Date.now,
    },
    isDeleted: {
      type:    Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

// Indexes
examUploadSchema.index({ sessionToken: 1, isDeleted: 1 });
examUploadSchema.index({ testId: 1, participantId: 1 });
examUploadSchema.index({ gridfsFileId: 1 });

module.exports = mongoose.model('ExamUpload', examUploadSchema);