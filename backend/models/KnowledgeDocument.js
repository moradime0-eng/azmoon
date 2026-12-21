"use strict";

const mongoose = require("mongoose");

const knowledgeDocumentSchema = new mongoose.Schema(
  {
    // ─── Identity ──────────────────────────────────────
    originalName: {
      type: String,
      required: true,
      trim: true,
    },
    fileHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    fileSize: {
      type: Number,
      default: 0,
    },
    mimeType: {
      type: String,
      default: "application/octet-stream",
    },
    source: {
      type: String,
      enum: ["upload", "import", "generated"],
      default: "upload",
    },

    // ─── Content ───────────────────────────────────────
    extractedText: {
      type: String,
      default: "",
    },
    textLength: {
      type: Number,
      default: 0,
    },
    chunkCount: {
      type: Number,
      default: 0,
    },

    // ─── Classification ────────────────────────────────
    topics: {
      type: [String],
      default: [],
    },
    documentType: {
      type: String,
      enum: [
        "book",
        "lecture_notes",
        "slides",
        "research_paper",
        "question_collection",
        "old_exam",
        "policy",
        "participant_list",
        "other",
      ],
      default: "other",
    },
    language: {
      type: String,
      enum: ["fa", "en", "mixed", "unknown"],
      default: "unknown",
    },

    // ─── Ownership ─────────────────────────────────────
    owner: {
      type: String,
      default: "admin",
      index: true,
    },
    sessionId: {
      type: String,
      default: null,
      index: true,
    },

    // ─── Relationships ─────────────────────────────────
    relatedTestBankIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "TestBank",
      },
    ],
    relatedExamIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Test",
      },
    ],
    relatedDatasetIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Dataset",
      },
    ],

    // ─── Status ────────────────────────────────────────
    isProcessed: {
      type: Boolean,
      default: true,
    },
    isIndexed: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  },
);

// ─── Indexes ──────────────────────────────────────────────
knowledgeDocumentSchema.index({ topics: 1 });
knowledgeDocumentSchema.index({ documentType: 1 });
knowledgeDocumentSchema.index({ createdAt: -1 });
knowledgeDocumentSchema.index({ owner: 1, createdAt: -1 });
knowledgeDocumentSchema.index({ fileHash: 1 }, { unique: true });

module.exports = mongoose.model("KnowledgeDocument", knowledgeDocumentSchema);
