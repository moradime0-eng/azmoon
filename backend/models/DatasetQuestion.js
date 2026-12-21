"use strict";

const mongoose = require("mongoose");

const ANSWER_FORMATS = {
  INTEGER: "integer",
  DECIMAL: "decimal",
  FRACTION: "fraction",
  SCIENTIFIC: "scientific",
  EXPRESSION: "expression",
};

const DATASET_VERSIONS = {
  STANDARD: "standard",
  EDUCATIONAL: "educational",
  PRECISE: "precise",
  APPROXIMATE: "approximate",
  SIMPLIFIED: "simplified",
  ADVANCED: "advanced",
};

const acceptedAnswerSchema = new mongoose.Schema(
  {
    value: { type: mongoose.Schema.Types.Mixed, required: true },
    tolerance: { type: Number, default: 0, min: 0 },
    format: {
      type: String,
      enum: Object.values(ANSWER_FORMATS),
      default: ANSWER_FORMATS.DECIMAL,
    },
    label: { type: String, default: "" },
  },
  { _id: false },
);

const datasetQuestionSchema = new mongoose.Schema(
  {
    datasetId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Dataset",
      required: true,
      index: true,
    },
    questionId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    testBankId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TestBank",
      required: true,
      index: true,
    },

    questionType: {
      type: String,
      enum: ["test", "descriptive", "numerical"],
      required: true,
    },
    questionText: { type: String, default: "" },

    order: { type: Number, default: 0 },
    weight: { type: Number, default: 1, min: 0 },

    selectedOption: { type: Number, default: null, min: 0 },

    numericalAnswer: { type: Number, default: null },

    tolerance: { type: Number, default: 0, min: 0 },
    precision: { type: Number, default: null, min: 0, max: 15 },

    answerFormat: {
      type: String,
      enum: Object.values(ANSWER_FORMATS),
      default: ANSWER_FORMATS.DECIMAL,
    },

    rawAnswer: { type: Number, default: null },
    unit: { type: String, default: "" },

    numericalAnswerText: { type: String, default: null, trim: true },

    acceptedAnswers: { type: [acceptedAnswerSchema], default: [] },

    generationMetadata: {
      version: {
        type: String,
        enum: Object.values(DATASET_VERSIONS),
        default: DATASET_VERSIONS.STANDARD,
      },

      // ✅ FIX: backend_digital_design اضافه شد
      source: {
        type: String,
        enum: [
          "backend_statistical",
          "backend_math",
          "backend_digital_design",  // ✅ جدید
          "ai_verified",
          "ai_domain_checked",
          "manual",
        ],
        default: "ai_domain_checked",
      },

      backendVerified: { type: Boolean, default: false },
      formula: { type: String, default: null },
      attempts: { type: Number, default: 1 },
      rejectionReasons: { type: [String], default: [] },

      debug: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
        select: false,
      },
    },

    answerGuide: { type: String, default: "" },

    isAnswered: { type: Boolean, default: false },
    isVerified: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

// ── Indexes ───────────────────────────────────────────────
datasetQuestionSchema.index(
  { datasetId: 1, questionId: 1 },
  { unique: true },
);
datasetQuestionSchema.index({ testBankId: 1, datasetId: 1 });
datasetQuestionSchema.index({ datasetId: 1, order: 1 });
datasetQuestionSchema.index({ datasetId: 1, questionType: 1 });
datasetQuestionSchema.index({ datasetId: 1, isAnswered: 1 });
datasetQuestionSchema.index({ datasetId: 1, isVerified: 1 });

// ── Pre-save ──────────────────────────────────────────────
datasetQuestionSchema.pre("save", function (next) {
  switch (this.questionType) {
    case "test":
      this.isAnswered = this.selectedOption !== null;
      break;
    case "numerical":
      this.isAnswered =
        this.numericalAnswer !== null && Number.isFinite(this.numericalAnswer);
      break;
    case "descriptive":
      this.isAnswered = !!this.answerGuide?.trim();
      break;
    default:
      this.isAnswered = false;
  }
  next();
});

// ── Virtuals ──────────────────────────────────────────────
datasetQuestionSchema.virtual("answerSummary").get(function () {
  switch (this.questionType) {
    case "test":
      return this.selectedOption !== null ? `Option ${this.selectedOption}` : "—";
    case "numerical": {
      const txt =
        this.numericalAnswerText ||
        (this.numericalAnswer !== null ? String(this.numericalAnswer) : null);
      return txt ? `${txt}${this.unit ? " " + this.unit : ""}` : "—";
    }
    case "descriptive":
      return this.answerGuide ? this.answerGuide.slice(0, 50) + "…" : "—";
    default:
      return "—";
  }
});

datasetQuestionSchema.virtual("answerDisplay").get(function () {
  if (this.questionType !== "numerical") return null;
  return (
    this.numericalAnswerText ||
    (this.numericalAnswer !== null ? String(this.numericalAnswer) : null)
  );
});

module.exports = mongoose.model("DatasetQuestion", datasetQuestionSchema);
module.exports.ANSWER_FORMATS = ANSWER_FORMATS;
module.exports.DATASET_VERSIONS = DATASET_VERSIONS;