"use strict";

const mongoose = require("mongoose");


const datasetFileSchema = new mongoose.Schema(
  {
    gridfsId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    },
    data: {
      type: Buffer,
      select: false,
      default: undefined,
    },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    sheetCount: { type: Number, default: 0 },
    sheetNames: { type: [String], default: [] },
    sheetHeaders: {
      type: Map,
      of: [String],
      default: () => new Map(),
    },
    metadata: {
      rowCount: { type: Number, default: 0 },
      columnCount: { type: Number, default: 0 },
      columns: [String],
      detectedTypes: {
        type: Map,
        of: String,
        default: () => new Map(),
      },
      sampleRows: { type: [Map], default: () => [] },
    },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true },
);


const datasetConfigSchema = new mongoose.Schema(
  {
    version: {
      type: String,
      enum: [
        "standard",
        "educational",
        "precise",
        "approximate",
        "simplified",
        "advanced",
      ],
      default: "standard",
    },

    defaultPrecision: {
      type: Number,
      default: null,
      min: 0,
      max: 15,
    },

    defaultTolerance: {
      type: Number,
      default: 0,
      min: 0,
    },

    defaultAnswerFormat: {
      type: String,
      enum: ["integer", "decimal", "fraction", "scientific"],
      default: "decimal",
    },

    // ✅ NEW
    defaultNumeralSystem: {
      type: String,
      enum: ["latin", "persian"],
      default: "latin",
    },

    generationInstructions: {
      type: String,
      default: "",
    },
  },
  { _id: false },
);


const datasetSchema = new mongoose.Schema(
  {
    testBankId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TestBank",
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: "",
      trim: true,
    },

    // ── تنظیمات Dataset ──────────────────────────────
    config: {
      type: datasetConfigSchema,
      default: () => ({}),
    },

    // ── آمار (کش — برای سرعت) ───────────────────────
    stats: {
      totalQuestions: { type: Number, default: 0 },
      answeredQuestions: { type: Number, default: 0 },
      verifiedQuestions: { type: Number, default: 0 },
      numericalQuestions: { type: Number, default: 0 },
      testQuestions: { type: Number, default: 0 },
      descriptiveQuestions: { type: Number, default: 0 },
      lastUpdated: { type: Date, default: null },
    },

    // ── فایل‌های ضمیمه (بدون تغییر) ─────────────────
    files: {
      type: [datasetFileSchema],
      default: [],
    },

    // ── وضعیت ────────────────────────────────────────
    isPublic: {
      type: Boolean,
      default: true,
    },
    isComplete: {
      type: Boolean,
      default: false,
      // true وقتی همه سؤالات پاسخ دارند
    },
    tags: {
      type: [String],
      default: [],
    },

    // ── متادیتای تولید ───────────────────────────────
    generatedBy: {
      type: String,
      enum: ["ai-agent", "manual", "import", "api"],
      default: "ai-agent",
    },
    generationSessionId: {
      type: String,
      default: null,
    },

    answers: {
      type: mongoose.Schema.Types.Mixed,
      default: undefined,
      select: false, // در query های معمولی نمایش داده نشود
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

// ════════════════════════════════════════════════════════
// Indexes
// ════════════════════════════════════════════════════════

datasetSchema.index({ testBankId: 1 });
datasetSchema.index({ testBankId: 1, createdAt: -1 });
datasetSchema.index({ isComplete: 1 });
datasetSchema.index({ title: "text", description: "text" });

// ════════════════════════════════════════════════════════
// Methods
// ════════════════════════════════════════════════════════

datasetSchema.methods.refreshStats = async function () {
  const DatasetQuestion = mongoose.model("DatasetQuestion");

  const agg = await DatasetQuestion.aggregate([
    { $match: { datasetId: this._id } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        answered: {
          $sum: { $cond: ["$isAnswered", 1, 0] },
        },
        verified: {
          $sum: { $cond: ["$isVerified", 1, 0] },
        },
        numerical: {
          $sum: {
            $cond: [{ $eq: ["$questionType", "numerical"] }, 1, 0],
          },
        },
        test: {
          $sum: {
            $cond: [{ $eq: ["$questionType", "test"] }, 1, 0],
          },
        },
        descriptive: {
          $sum: {
            $cond: [{ $eq: ["$questionType", "descriptive"] }, 1, 0],
          },
        },
      },
    },
  ]);

  const s = agg[0] || {
    total: 0,
    answered: 0,
    verified: 0,
    numerical: 0,
    test: 0,
    descriptive: 0,
  };

  this.stats = {
    totalQuestions: s.total,
    answeredQuestions: s.answered,
    verifiedQuestions: s.verified,
    numericalQuestions: s.numerical,
    testQuestions: s.test,
    descriptiveQuestions: s.descriptive,
    lastUpdated: new Date(),
  };

  this.isComplete = s.total > 0 && s.answered === s.total;

  return this.save();
};

module.exports = mongoose.model("Dataset", datasetSchema);