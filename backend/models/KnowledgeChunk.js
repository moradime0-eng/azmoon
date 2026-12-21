"use strict";

const mongoose = require("mongoose");

const knowledgeChunkSchema = new mongoose.Schema(
  {
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "KnowledgeDocument",
      required: true,
      index: true,
    },
    index: {
      type: Number,
      required: true,
    },
    text: {
      type: String,
      required: true,
    },
    textLength: {
      type: Number,
      default: 0,
    },
    // For future semantic search
    embedding: {
      type: [Number],
      default: undefined,
      select: false, // Not returned by default (large data)
    },
    topics: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

// ─── Indexes ──────────────────────────────────────────────
knowledgeChunkSchema.index({ documentId: 1, index: 1 });
knowledgeChunkSchema.index({ text: "text" }); // For text search

module.exports = mongoose.model("KnowledgeChunk", knowledgeChunkSchema);
