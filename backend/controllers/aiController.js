"use strict";
const mongoose = require("mongoose"); // BUG-006 FIX
const TestBank = require("../models/TestBank"); // BUG-006 FIX

const aiService = require("../services/ai/aiService");
const {
  questionsToExcelBuffer,
  aiQuestionsToDatasetExcelBuffer,
  sendExcelResponse,
} = require("../utils/aiExcelGenerator");
const { sendSuccess, sendError } = require("../utils/response");

// ════════════════════════════════════════════════════════
// Input normalizers
// ════════════════════════════════════════════════════════

function requireString(value, field) {
  if (!value || typeof value !== "string" || !value.trim()) {
    throw Object.assign(new Error(`${field} is required`), { statusCode: 400 });
  }
  return value.trim();
}

function optionalString(value, fallback = "") {
  return value && typeof value === "string" ? value.trim() : fallback;
}

function parseCount(value, fallback = 5) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 500) : fallback;
}

function parseLanguage(value) {
  return value === "fa" ? "fa" : "en";
}

function parseDifficulty(value) {
  return ["easy", "medium", "hard"].includes(value) ? value : "medium";
}

function parseQuestionType(value) {
  const v = String(value || "")
    .trim()
    .toLowerCase();

  if (["numerical", "numberical", "numeric"].includes(v)) return "numerical";

  const valid = ["test", "descriptive", "numerical", "mixed"];
  return valid.includes(v) ? v : "test";
}

function extractGenerateParams(body) {
  return {
    topic: requireString(body.topic, "topic"),
    questionType: parseQuestionType(body.questionType),
    count: parseCount(body.count, 5),
    difficulty: parseDifficulty(body.difficulty),
    language: parseLanguage(body.language),
    context: optionalString(body.context),
    testBankTitle: optionalString(body.testBankTitle),
    testType: optionalString(body.testType),
    model: optionalString(body.model) || undefined,
  };
}

function handleAIError(res, error) {
  console.error("[AIController] ❌ Error:");
  console.error("  message:", error.message);
  console.error("  status :", error.statusCode || error.status || "none");

  const msg = error.message || "";

  if (
    msg.includes("unavailable") ||
    msg.includes("all models failed") ||
    msg.includes("no working model")
  ) {
    return sendError(
      res,
      "مدل هوش مصنوعی در دسترس نیست. لطفاً مدل دیگری انتخاب کنید.",
      502,
    );
  }
  if (
    msg.includes("403") ||
    msg.includes("Access denied") ||
    msg.includes("security policy")
  ) {
    return sendError(res, "دسترسی به هوش مصنوعی رد شد.", 502);
  }
  if (msg.includes("timed out")) {
    return sendError(res, "درخواست زمان‌بر بود. لطفاً دوباره تلاش کنید.", 504);
  }
  if (msg.includes("429") || msg.includes("Rate limited")) {
    return sendError(res, "محدودیت نرخ. لطفاً چند لحظه صبر کنید.", 429);
  }
  if (
    msg.includes("validation") ||
    msg.includes("not valid JSON") ||
    msg.includes("Could not extract")
  ) {
    return sendError(
      res,
      "پاسخ هوش مصنوعی نامعتبر بود. لطفاً دوباره تلاش کنید.",
      502,
    );
  }
  if (msg.includes("not configured") || msg.includes("API_KEY")) {
    return sendError(res, "سرویس هوش مصنوعی پیکربندی نشده است.", 503);
  }
  if (
    msg.includes("not yet implemented") ||
    msg.includes("Not yet implemented")
  ) {
    return sendError(res, "این قابلیت هنوز پیاده‌سازی نشده است.", 501);
  }
  if (msg.includes("هیچ سوال تستی") || msg.includes("فقط تشریحی")) {
    return sendError(res, msg, 400);
  }

  const statusCode = error.statusCode || error.status || 500;
  return sendError(
    res,
    error.statusCode ? error.message : "خطای داخلی سرویس هوش مصنوعی",
    statusCode,
  );
}

async function chat(req, res) {
  try {
    const message = optionalString(req.body.message);
    if (!message) {
      return sendError(res, "message is required", 400);
    }

    const history = Array.isArray(req.body.history) ? req.body.history : [];
    const fileContext = optionalString(req.body.fileContext) || undefined;
    const language = parseLanguage(req.body.language);
    const model = optionalString(req.body.model) || undefined;

    console.log(
      `[AIController] chat — message="${message.slice(0, 60)}..." lang=${language}`,
    );

    const result = await aiService.chat({
      message,
      history,
      fileContext,
      language,
      model,
    });

    return sendSuccess(res, result);
  } catch (err) {
    return handleAIError(res, err);
  }
}

// ── POST /api/ai/generate-questions ──────────────────────
async function generateQuestions(req, res) {
  try {
    const params = extractGenerateParams(req.body);
        
    if (params.count > 20) {
      return sendError(
        res,
        "برای تولید بیش از ۲۰ سوال، لطفاً از دستیار هوشمند استفاده کنید.",
        400,
      );
    }
    console.log(
      `[AIController] generateQuestions — topic="${params.topic}" type=${params.questionType} count=${params.count}`,
    );

    const result = await aiService.generateQuestions(params);

    return sendSuccess(res, {
      questions: result.questions,
      count: result.questions.length,
      warnings: result.warnings,
      meta: {
        topic: params.topic,
        questionType: params.questionType,
        difficulty: params.difficulty,
        language: params.language,
        requestedCount: params.count,
      },
    });
  } catch (err) {
    return handleAIError(res, err);
  }
}

// ── POST /api/ai/generate-questions/excel ────────────────
async function generateQuestionsExcel(req, res) {
  try {
    const params = extractGenerateParams(req.body);
    console.log(
      `[AIController] generateQuestionsExcel — topic="${params.topic}" count=${params.count}`,
    );

    const result = await aiService.generateQuestions(params);

    if (!result?.questions?.length) {
      return sendError(res, "هوش مصنوعی سوالی تولید نکرد.", 502);
    }

    const buffer = await questionsToExcelBuffer(result.questions, {
      topic: params.topic,
      questionType: params.questionType,
      difficulty: params.difficulty,
      language: params.language,
    });

    const filename = `questions_${params.topic.slice(0, 30).replace(/\s+/g, "_")}`;
    sendExcelResponse(res, buffer, filename);
  } catch (err) {
    return handleAIError(res, err);
  }
}

// ── POST /api/ai/generate-questions/dataset-excel ────────
async function generateQuestionsDatasetExcel(req, res) {
  try {
    const params = extractGenerateParams(req.body);
    const datasetTitle =
      optionalString(req.body.datasetTitle) || `پاسخ‌نامه — ${params.topic}`;

    console.log(
      `[AIController] generateQuestionsDatasetExcel — topic="${params.topic}" count=${params.count}`,
    );

    const result = await aiService.generateQuestions(params);

    if (!result?.questions?.length) {
      return sendError(res, "هوش مصنوعی سوالی تولید نکرد.", 502);
    }

    const answerable = result.questions.filter(
      (q) => q.questionType === "test" || q.questionType === "numerical",
    );
    if (answerable.length === 0) {
      return sendError(
        res,
        "سوالات تولید شده فقط تشریحی هستند و dataset ندارند.",
        400,
      );
    }

    const buffer = await aiQuestionsToDatasetExcelBuffer(result.questions, {
      topic: params.topic,
      datasetTitle,
    });

    const filename = `dataset_${params.topic.slice(0, 30).replace(/\s+/g, "_")}`;
    sendExcelResponse(res, buffer, filename);
  } catch (err) {
    return handleAIError(res, err);
  }
}

// ── POST /api/ai/generate-testbank-questions ─────────────
async function generateTestBankQuestions(req, res) {
  try {
    const params = extractGenerateParams(req.body);
    console.log(
      `[AIController] generateTestBankQuestions — topic="${params.topic}" count=${params.count}`,
    );

    const result = await aiService.generateTestBankQuestions(params);

    return sendSuccess(res, {
      questions: result.questions,
      count: result.questions.length,
      warnings: result.warnings,
      meta: {
        topic: params.topic,
        questionType: params.questionType,
        difficulty: params.difficulty,
        language: params.language,
        requestedCount: params.count,
      },
    });
  } catch (err) {
    return handleAIError(res, err);
  }
}

// ── POST /api/ai/generate-testbank-questions/excel ───────
async function generateTestBankQuestionsExcel(req, res) {
  try {
    const params = extractGenerateParams(req.body);
    console.log(
      `[AIController] generateTestBankQuestionsExcel — topic="${params.topic}" count=${params.count}`,
    );

    const result = await aiService.generateTestBankQuestions(params);

    if (!result?.questions?.length) {
      return sendError(res, "هوش مصنوعی سوالی تولید نکرد.", 502);
    }

    const buffer = await questionsToExcelBuffer(result.questions, {
      topic: params.topic,
      questionType: params.questionType,
      difficulty: params.difficulty,
      language: params.language,
    });

    const filename = `testbank_${params.topic.slice(0, 30).replace(/\s+/g, "_")}`;
    sendExcelResponse(res, buffer, filename);
  } catch (err) {
    return handleAIError(res, err);
  }
}

// ── POST /api/ai/generate-testbank-questions/dataset-excel
async function generateTestBankQuestionsDatasetExcel(req, res) {
  try {
    const params = extractGenerateParams(req.body);
    const datasetTitle =
      optionalString(req.body.datasetTitle) || `پاسخ‌نامه — ${params.topic}`;

    console.log(
      `[AIController] generateTestBankQuestionsDatasetExcel — topic="${params.topic}" count=${params.count}`,
    );

    const result = await aiService.generateTestBankQuestions(params);

    if (!result?.questions?.length) {
      return sendError(res, "هوش مصنوعی سوالی تولید نکرد.", 502);
    }

    const answerable = result.questions.filter(
      (q) => q.questionType === "test" || q.questionType === "numerical",
    );
    if (answerable.length === 0) {
      return sendError(
        res,
        "سوالات تولید شده فقط تشریحی هستند و dataset ندارند.",
        400,
      );
    }

    const buffer = await aiQuestionsToDatasetExcelBuffer(result.questions, {
      topic: params.topic,
      datasetTitle,
    });

    const filename = `dataset_testbank_${params.topic.slice(0, 25).replace(/\s+/g, "_")}`;
    sendExcelResponse(res, buffer, filename);
  } catch (err) {
    return handleAIError(res, err);
  }
}

// ── POST /api/ai/improve-question ────────────────────────
async function improveQuestion(req, res) {
  try {
    if (!req.body.question || typeof req.body.question !== "object") {
      return sendError(res, "question object is required", 400);
    }

    const language = parseLanguage(req.body.language);
    const improvements = Array.isArray(req.body.improvements)
      ? req.body.improvements.map(String).filter(Boolean)
      : [];

    const result = await aiService.improveQuestion({
      question: req.body.question,
      improvements,
      language,
    });

    return sendSuccess(res, result);
  } catch (err) {
    return handleAIError(res, err);
  }
}

// ── POST /api/ai/translate-question ─────────────────────
async function translateQuestion(req, res) {
  try {
    if (!req.body.question || typeof req.body.question !== "object") {
      return sendError(res, "question object is required", 400);
    }

    const targetLanguage = parseLanguage(req.body.targetLanguage);

    const result = await aiService.translateQuestion({
      question: req.body.question,
      targetLanguage,
    });

    return sendSuccess(res, result);
  } catch (err) {
    return handleAIError(res, err);
  }
}

// ── POST /api/ai/adjust-difficulty ──────────────────────
async function adjustDifficulty(req, res) {
  try {
    if (!req.body.question || typeof req.body.question !== "object") {
      return sendError(res, "question object is required", 400);
    }

    const targetDifficulty = parseDifficulty(req.body.targetDifficulty);
    const language = parseLanguage(req.body.language);

    const result = await aiService.adjustDifficulty({
      question: req.body.question,
      targetDifficulty,
      language,
    });

    return sendSuccess(res, result);
  } catch (err) {
    return handleAIError(res, err);
  }
}

// ── POST /api/ai/explain-question ───────────────────────
async function explainQuestion(req, res) {
  try {
    if (!req.body.question || typeof req.body.question !== "object") {
      return sendError(res, "question object is required", 400);
    }

    const language = parseLanguage(req.body.language);

    const result = await aiService.explainQuestion({
      question: req.body.question,
      language,
    });

    return sendSuccess(res, result);
  } catch (err) {
    return handleAIError(res, err);
  }
}

async function generateQuestionsFromDataset(req, res) {
  try {
    const { datasetId } = req.body;
    const topic = optionalString(req.body.topic) || "";
    const questionType = parseQuestionType(req.body.questionType);
    const count = parseCount(req.body.count, 10);
    const difficulty = parseDifficulty(req.body.difficulty);
    const language = parseLanguage(req.body.language);
    const model = optionalString(req.body.model) || undefined;

    if (!datasetId || !mongoose.Types.ObjectId.isValid(datasetId)) {
      return sendError(res, "datasetId الزامی است", 400);
    }

    console.log(
      `[AIController] generateQuestionsFromDataset — dataset=${datasetId} topic="${topic}" count=${count}`,
    );

    const DatasetAction = require("../services/ai-agent/actions/datasetAction");
    const result = await DatasetAction.generateQuestionsFromDataset(datasetId, {
      topic,
      questionType,
      count,
      difficulty,
      language,
      model,
    });

    if (!result?.questions?.length) {
      return sendError(
        res,
        "هوش مصنوعی سوالی از فایل‌های دیتاست تولید نکرد.",
        502,
      );
    }

    return sendSuccess(res, {
      questions: result.questions,
      count: result.questions.length,
      fileContexts:
        result.fileContexts?.map((f) => ({
          fileName: f.fileName,
          sheetCount: f.sheetCount,
          totalRows: f.totalRows,
          totalColumns: f.totalColumns,
        })) || [],
      meta: {
        datasetId,
        topic,
        questionType,
        difficulty,
        language,
        requestedCount: count,
        generatedBy: "ai",
      },
    });
  } catch (err) {
    return handleAIError(res, err);
  }
}

async function generateTestBankQuestionsFromDataset(req, res) {
  try {
    const { datasetId, testBankId } = req.body;
    const topic = optionalString(req.body.topic) || "";
    const questionType = parseQuestionType(req.body.questionType);
    const count = parseCount(req.body.count, 10);
    const difficulty = parseDifficulty(req.body.difficulty);
    const language = parseLanguage(req.body.language);
    const model = optionalString(req.body.model) || undefined;

    if (!datasetId || !mongoose.Types.ObjectId.isValid(datasetId)) {
      return sendError(res, "datasetId الزامی است", 400);
    }

    if (!testBankId || !mongoose.Types.ObjectId.isValid(testBankId)) {
      return sendError(res, "testBankId الزامی است", 400);
    }

    console.log(
      `[AIController] generateTestBankQuestionsFromDataset — dataset=${datasetId} bank=${testBankId}`,
    );

    const DatasetAction = require("../services/ai-agent/actions/datasetAction");
    const result = await DatasetAction.generateQuestionsFromDataset(datasetId, {
      topic,
      questionType,
      count,
      difficulty,
      language,
      model,
    });

    if (!result?.questions?.length) {
      return sendError(res, "هوش مصنوعی سوالی تولید نکرد.", 502);
    }

    // Attach generated questions to the test bank
    const testBank = await TestBank.findById(testBankId);
    if (!testBank) {
      return sendError(res, "بانک سوال یافت نشد", 404);
    }

    const newQuestions = result.questions.map((q) => ({
      questionText: q.questionText,
      questionType: q.questionType || "test",
      options: q.options || [],
      weight: q.weight || 1,
      order: q.order ?? 0,
      unit: q.unit || "",
      correctAnswer: q.correctAnswer ?? null,
      numericalTolerance: q.numericalTolerance || 0,
      answerGuide: q.answerGuide || "",
    }));

    testBank.questions.push(...newQuestions);
    await testBank.save();

    return sendSuccess(res, {
      questions: result.questions,
      count: result.questions.length,
      testBankId,
      testBankTitle: testBank.title,
      fileContexts:
        result.fileContexts?.map((f) => ({
          fileName: f.fileName,
          sheetCount: f.sheetCount,
          totalRows: f.totalRows,
          totalColumns: f.totalColumns,
        })) || [],
      meta: {
        datasetId,
        testBankId,
        topic,
        questionType,
        difficulty,
        language,
        requestedCount: count,
        generatedBy: "ai",
      },
    });
  } catch (err) {
    return handleAIError(res, err);
  }
}

// ── GET /api/ai/health ───────────────────────────────────
async function healthCheck(req, res) {
  try {
    const { getAIConfig } = require("../config/ai");
    const cfg = getAIConfig();

    return sendSuccess(res, {
      status: "ok",
      model: cfg.model,
      fallbackModels: cfg.fallbackModels,
      baseUrl: cfg.baseUrl,
      timeout: cfg.timeout,
      maxTokens: cfg.maxTokens,
    });
  } catch (err) {
    return sendError(res, `AI service not configured: ${err.message}`, 503);
  }
}

// ── GET /api/ai/models ───────────────────────────────────
async function getModels(req, res) {
  try {
    console.log("[AIController] Fetching models...");

    const models = await aiService.getAvailableModels();

    const simplified = models.map((m) => ({
      id: m.id,
      name: m.name,
      description: m.description || "",
      context_length: m.context_length || 0,
      pricing: {
        prompt: m.pricing?.prompt || "0",
        completion: m.pricing?.completion || "0",
      },
      isFree:
        parseFloat(m.pricing?.prompt || "0") === 0 &&
        parseFloat(m.pricing?.completion || "0") === 0,
    }));

    simplified.sort((a, b) => {
      if (a.isFree && !b.isFree) return -1;
      if (!a.isFree && b.isFree) return 1;
      return a.name.localeCompare(b.name);
    });

    const { getAIConfig } = require("../config/ai");
    const cfg = getAIConfig();

    console.log(
      `[AIController] Models: total=${simplified.length} free=${simplified.filter((m) => m.isFree).length}`,
    );

    return sendSuccess(res, {
      models: simplified,
      total: simplified.length,
      freeCount: simplified.filter((m) => m.isFree).length,
      defaultModel: cfg.model,
    });
  } catch (err) {
    if (
      err.message?.includes("timed out") ||
      err.message?.includes("timeout")
    ) {
      return sendError(
        res,
        "بارگذاری مدل‌ها زمان‌بر بود. اتصال اینترنت را بررسی کنید.",
        504,
      );
    }
    return handleAIError(res, err);
  }
}

// ── POST /api/ai/grade-descriptive ──────────────────────
async function gradeDescriptive(req, res) {
  try {
    if (!req.body.question || typeof req.body.question !== "object") {
      return sendError(res, "question object is required", 400);
    }
    const userAnswer =
      optionalString(req.body.userAnswer) ||
      optionalString(req.body.answer) ||
      optionalString(req.body.studentAnswer);
    if (!userAnswer) return sendError(res, "userAnswer is required", 400);

    const result = await aiService.gradeDescriptiveAnswer({
      question: req.body.question,
      userAnswer,
      maxScore: req.body.maxScore,
      rubric: optionalString(req.body.rubric) || undefined,
      language: parseLanguage(req.body.language),
      model: optionalString(req.body.model) || undefined,
    });
    return sendSuccess(res, result);
  } catch (err) {
    return handleAIError(res, err);
  }
}

// ── POST /api/ai/analyze-results ────────────────────────
async function analyzeResults(req, res) {
  try {
    const results = req.body.results || req.body.testResults;
    if (!Array.isArray(results) || results.length === 0) {
      return sendError(res, "results array is required", 400);
    }
    const result = await aiService.analyzeTestResults({
      results,
      examTitle: optionalString(req.body.examTitle),
      language: parseLanguage(req.body.language),
      model: optionalString(req.body.model) || undefined,
    });
    return sendSuccess(res, result);
  } catch (err) {
    return handleAIError(res, err);
  }
}

// ── POST /api/ai/extract-questions ──────────────────────
// Body: { text, language?, count?, topic?, questionType?, model? }
// For binary files use the agent upload endpoint (PDF/Word/Excel…).
async function extractQuestions(req, res) {
  try {
    const text = optionalString(req.body.text);
    if (!text) return sendError(res, "text is required", 400);
    const result = await aiService.extractQuestionsFromPDF({
      text,
      language: parseLanguage(req.body.language),
      count: parseCount(req.body.count, 10),
      topic: optionalString(req.body.topic),
      questionType: parseQuestionType(req.body.questionType),
      model: optionalString(req.body.model) || undefined,
    });
    return sendSuccess(res, {
      questions: result.questions,
      count: result.questions.length,
      warnings: result.warnings,
      textLength: result.textLength,
    });
  } catch (err) {
    return handleAIError(res, err);
  }
}

module.exports = {
  gradeDescriptive,
  analyzeResults,
  extractQuestions,
  chat, // ✅ ADDED
  generateQuestions,
  generateQuestionsExcel,
  generateQuestionsDatasetExcel,
  generateQuestionsFromDataset, // ✅ ADDED
  generateTestBankQuestions,
  generateTestBankQuestionsExcel,
  generateTestBankQuestionsDatasetExcel,
  generateTestBankQuestionsFromDataset, // ✅ ADDED
  improveQuestion,
  translateQuestion,
  adjustDifficulty,
  explainQuestion,
  healthCheck,
  getModels,
};
