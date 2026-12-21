"use strict";

const mongoose = require("mongoose");

// ── Reusable sub-schemas ─────────────────

const optionSchema = new mongoose.Schema(
  {
    value: { type: String, required: true },
    label: { type: String, required: true },
    color: { type: String, default: "" },
    order: { type: Number, default: 0 },
  },
  { _id: false },
);

const scaleItemSchema = new mongoose.Schema(
  {
    value: { type: Number, required: true },
    label: { type: String, required: true },
  },
  { _id: false },
);

// ── Demographic Field ─────────────────────

const demographicFieldSchema = new mongoose.Schema({
  key: { type: String, required: true },
  label: { type: String, required: true },
  section: { type: String, default: "عمومی" },
  required: { type: Boolean, default: true },
  order: { type: Number, default: 0 },
  options: [optionSchema],
  isActive: { type: Boolean, default: true },
});

// ── Stage ──────────────────────────────────

const stageSchema = new mongoose.Schema({
  key: { type: String, required: true },
  label: { type: String, required: true },
  icon: { type: String, default: "📌" },
  color: { type: String, default: "#6366F1" },
  order: { type: Number, default: 0 },
  description: { type: String, default: "" },
});

// ── Main Question ──────────────────────────

const questionSchema = new mongoose.Schema({
  code: { type: String, required: true },
  text: { type: String, required: true },
  stageKey: { type: String, required: true },
  substage: { type: String, default: "" },
  order: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },

  responseType: {
    type: String,
    enum: [
      "likert",
      "single_select",
      "multi_select",
      "text",
      "number",
      "rating",
    ],
    default: "likert",
  },

  options: [optionSchema],
  customScale: [scaleItemSchema],

  minValue: { type: Number, default: 1 },
  maxValue: { type: Number, default: 5 },
  minLabel: { type: String, default: "" },
  maxLabel: { type: String, default: "" },

  required: { type: Boolean, default: true },
  helpText: { type: String, default: "" },
});

// ── MTM Question ───────────────────────────

const mtmQuestionSchema = new mongoose.Schema({
  code: { type: String, required: true },
  order: { type: Number, default: 0 },
  stage: { type: String, default: "" },
  substage: { type: String, default: "" },
  topic: { type: String, default: "" },
  questionText: { type: String, required: true },
  options: [optionSchema],

  impactQuestion: {
    type: String,
    default: "این تجربه تا چه اندازه بر تجربه کلی شما تأثیر داشته است؟",
  },
  impactScale: {
    type: [scaleItemSchema],
    default: () => [
      { value: 1, label: "بسیار کم" },
      { value: 2, label: "کم" },
      { value: 3, label: "متوسط" },
      { value: 4, label: "زیاد" },
      { value: 5, label: "بسیار زیاد" },
    ],
  },

  notExperiencedValue: { type: String, default: "not_experienced" },
  notExperiencedLabel: { type: String, default: "تجربه نکرده‌ام" },

  isActive: { type: Boolean, default: true },
});

// ══════════════════════════════════════════
// ★ Survey Participant (embedded)
// ══════════════════════════════════════════

const surveyParticipantSchema = new mongoose.Schema({
  participantId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Participant",
    default: null,
  },
  fullName: { type: String, required: true, trim: true },
  phoneNumber: { type: String, required: true, trim: true },
  nationalCode: { type: String, required: true, trim: true },
  isActive: { type: Boolean, default: true },
  addedAt: { type: Date, default: Date.now },
});

// ══════════════════════════════════════════
// MAIN TEMPLATE SCHEMA
// ══════════════════════════════════════════

const surveyTemplateSchema = new mongoose.Schema(
  {
    // ── Identity ──────────────────────────
    title: { type: String, required: true },
    slug: { type: String, required: true, unique: true, index: true },
    organization: { type: String, default: "" },
    description: { type: String, default: "" },

    // ── Status & Schedule ─────────────────
    isActive: { type: Boolean, default: false },
    isPublic: { type: Boolean, default: false },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },

    estimatedMinutes: { type: Number, default: 30 },

    // ══════════════════════════════════════
    // ★ Access Control
    // ══════════════════════════════════════
    accessMode: {
      type: String,
      enum: ["public", "restricted"],
      default: "public",
    },

    // Embedded participants (only used when accessMode === "restricted")
    participants: [surveyParticipantSchema],

    // Login page config for restricted surveys
    loginConfig: {
      title: {
        type: String,
        default: "ورود به پرسشنامه",
      },
      subtitle: {
        type: String,
        default: "لطفاً اطلاعات خود را وارد کنید",
      },
      phoneLabel: {
        type: String,
        default: "شماره تلفن همراه",
      },
      nationalCodeLabel: {
        type: String,
        default: "کد ملی",
      },
      buttonText: {
        type: String,
        default: "ورود و شروع پرسشنامه",
      },
      errorMessage: {
        type: String,
        default: "شماره تلفن یا کد ملی شما در لیست شرکت‌کنندگان یافت نشد",
      },
    },

// در surveyTemplateSchema — بخش musicConfig جایگزین شود:

    musicConfig: {
      enabled: { type: Boolean, default: false },
      fileUrl: { type: String, default: "" },
      fileName: { type: String, default: "" },
      fileSize: { type: Number, default: 0 },
      gridfsFileId: {
        type: mongoose.Schema.Types.ObjectId,
        default: null,
      },
      volume: { type: Number, default: 0.3, min: 0, max: 1 },
      loop: { type: Boolean, default: true },
      autoPlay: { type: Boolean, default: true },
      showPlayer: { type: Boolean, default: true },
      fadeInDuration: { type: Number, default: 2 },
      playerPosition: {
        type: String,
        enum: ["bottom-left", "bottom-right", "top-left", "top-right"],
        default: "bottom-left",
      },
    },
    
    // ── Default Likert Scale ──────────────
    defaultScale: {
      type: [scaleItemSchema],
      default: () => [
        { value: 1, label: "کاملاً مخالفم" },
        { value: 2, label: "مخالفم" },
        { value: 3, label: "نه مخالفم نه موافق" },
        { value: 4, label: "موافقم" },
        { value: 5, label: "کاملاً موافقم" },
      ],
    },

    hasNotExperienced: { type: Boolean, default: true },
    notExperiencedValue: { type: Number, default: 0 },
    notExperiencedLabel: { type: String, default: "تجربه نکرده‌ام" },
    notExperiencedColor: { type: String, default: "#94A3B8" },

    scaleColors: {
      type: [String],
      default: () => ["#EF4444", "#F97316", "#EAB308", "#84CC16", "#10B981"],
    },

    // ── Landing Page ─────────────────────
    landingConfig: {
      title: { type: String, default: "" },
      subtitle: { type: String, default: "" },
      introText: { type: String, default: "" },
      heroIcon: { type: String, default: "📊" },
      heroColor: { type: String, default: "#6366F1" },
      heroGradient: { type: String, default: "" },
      startButtonText: { type: String, default: "شروع پرسشنامه" },
      badges: [
        {
          icon: String,
          text: String,
        },
      ],
      privacyNote: { type: String, default: "" },
    },

    // ── Demographics Intro ────────────────
    demographicsConfig: {
      title: { type: String, default: "اطلاعات فردی و شغلی" },
      introText: { type: String, default: "" },
      buttonText: { type: String, default: "ادامه به سؤالات" },
    },

    // ── MTM Section ──────────────────────
    hasMTM: { type: Boolean, default: false },

    mtmConfig: {
      introTitle: { type: String, default: "" },
      introText: { type: String, default: "" },
      introIcon: { type: String, default: "💡" },
      introColor: { type: String, default: "#F59E0B" },
      startButtonText: { type: String, default: "شروع بخش لحظات مهم" },
      transitionTitle: { type: String, default: "" },
      transitionText: { type: String, default: "" },
    },

    // ── Completion Page ──────────────────
    completionConfig: {
      title: { type: String, default: "پرسشنامه تکمیل شد" },
      message: { type: String, default: "" },
      submitButtonText: { type: String, default: "ثبت نهایی پاسخ‌ها" },
      saveForLaterText: { type: String, default: "ذخیره و ادامه در آینده" },
      successMessage: {
        type: String,
        default: "پاسخ‌های شما با موفقیت ثبت شد.",
      },
      redirectUrl: { type: String, default: "" },
      redirectSeconds: { type: Number, default: 5 },
    },

    // ── All embedded data ─────────────────
    demographics: [demographicFieldSchema],
    stages: [stageSchema],
    questions: [questionSchema],
    mtmQuestions: [mtmQuestionSchema],

    // ── Meta ──────────────────────────────
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

// Virtual: total question count
surveyTemplateSchema.virtual("totalQuestions").get(function () {
  return (this.questions || []).filter((q) => q.isActive).length;
});

surveyTemplateSchema.virtual("totalMTM").get(function () {
  return (this.mtmQuestions || []).filter((q) => q.isActive).length;
});

surveyTemplateSchema.virtual("totalParticipants").get(function () {
  return (this.participants || []).filter((p) => p.isActive).length;
});

surveyTemplateSchema.set("toJSON", { virtuals: true });
surveyTemplateSchema.set("toObject", { virtuals: true });

module.exports = mongoose.model("SurveyTemplate", surveyTemplateSchema);