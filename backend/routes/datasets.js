"use strict";

const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");
const path = require("path");

const Dataset = require("../models/Dataset");
const TestBank = require("../models/TestBank");
const Test = require("../models/Test");
const authMiddleware = require("../middleware/auth");
const adminOnly = require("../middleware/adminOnly");
const {
  sendSuccess,
  sendError,
  getPaginationParams,
  buildPaginationMeta,
} = require("../utils/response");
const {
  uploadBuffer,
  deleteFile: gridfsDeleteFile,
  getFileMeta,
  streamToResponse,
} = require("../utils/gridfs");

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;
const MAX_FILES_PER_DATASET = 20;
const GRIDFS_BUCKET_NAME = "datasetFiles";

// ════════════════════════════════════════════════════════
// Helpers
// ════════════════════════════════════════════════════════

function sanitizeDatasetAnswers(answers = []) {
  return answers.map((a) => {
    const base = {
      questionId: String(a.questionId || ""),
      questionText: String(a.questionText || ""),
      questionType: a.questionType,
    };

    if (a.questionType === "test") {
      base.selectedOption =
        a.selectedOption !== null && a.selectedOption !== undefined
          ? Number(a.selectedOption)
          : null;
      base.numericalAnswer = null;
      base.tolerance = 0;
    } else if (a.questionType === "numerical") {
      base.selectedOption = null;
      base.numericalAnswer =
        a.numericalAnswer !== null && a.numericalAnswer !== undefined
          ? Number(a.numericalAnswer)
          : null;
      base.tolerance =
        a.tolerance !== null && a.tolerance !== undefined
          ? Number(a.tolerance)
          : 0;
    } else {
      base.selectedOption = null;
      base.numericalAnswer = null;
      base.tolerance = 0;
    }

    return base;
  });
}

function buildSearchFilter(query) {
  const filter = {};
  if (query.search?.trim()) {
    const regex = new RegExp(query.search.trim(), "i");
    filter.$or = [{ title: regex }, { description: regex }];
  }
  return filter;
}

function safeFileMeta(f) {
  return {
    _id: f._id,
    originalName: f.originalName,
    mimeType: f.mimeType,
    size: f.size,
    sheetCount: f.sheetCount || 0,
    sheetNames: f.sheetNames || [],
    metadata: f.metadata || {},
    uploadedAt: f.uploadedAt,
    isLegacy: !f.gridfsId,
  };
}

function decorateDatasetQuestion(q) {
  if (!q || typeof q !== "object") return q;
  const out = { ...q };
  if (out.questionType === "numerical") {
    out.answerDisplay =
      out.numericalAnswerText ??
      (out.numericalAnswer !== null && out.numericalAnswer !== undefined
        ? String(out.numericalAnswer)
        : null);
  }
  return out;
}

// ════════════════════════════════════════════════════════
// GET /api/datasets
// ════════════════════════════════════════════════════════
router.get("/", authMiddleware, async (req, res) => {
  try {
    const { testBankId } = req.query;
    const filter = {};

    if (testBankId) {
      if (!mongoose.Types.ObjectId.isValid(testBankId)) {
        return sendError(res, "شناسه بانک سوال نامعتبر", 400);
      }
      filter.testBankId = new mongoose.Types.ObjectId(testBankId);
    }

    Object.assign(filter, buildSearchFilter(req.query));

    const { page, limit, skip } = getPaginationParams(req.query);
    const allowedSort = ["createdAt", "title", "updatedAt"];
    const sortBy = allowedSort.includes(req.query.sortBy)
      ? req.query.sortBy
      : "createdAt";
    const sortOrder = req.query.sortOrder === "asc" ? 1 : -1;

    const [datasets, total] = await Promise.all([
      Dataset.find(filter)
        .sort({ [sortBy]: sortOrder })
        .skip(skip)
        .limit(limit)
        .lean(),
      Dataset.countDocuments(filter),
    ]);

    return sendSuccess(res, {
      datasets,
      pagination: buildPaginationMeta(total, page, limit),
    });
  } catch (error) {
    console.error("GET /datasets error:", error);
    return sendError(res, "خطای سرور", 500, error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/datasets/:id/questions
// ✅ FIX: +answers برای fallback legacy
// ════════════════════════════════════════════════════════
router.get("/:id/questions", authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, "شناسه نامعتبر", 400);
    }

    
    const dataset = await Dataset.findById(id).select("+answers").lean();
    if (!dataset) return sendError(res, "دیتاست یافت نشد", 404);

    const DatasetQuestion = require("../models/DatasetQuestion");

    let questions = await DatasetQuestion.find({ datasetId: id })
      .sort({ order: 1 })
      .lean();

    if (questions.length > 0) {
      questions = questions.map(decorateDatasetQuestion);
    } else if (dataset.answers && dataset.answers.length > 0) {
      
      const testBank = await TestBank.findById(dataset.testBankId).lean();
      const bankQuestions = testBank ? testBank.questions || [] : [];

      questions = (dataset.answers || []).map((answer, idx) => {
        const bankQ = bankQuestions.find(
          (q) => String(q._id) === String(answer.questionId)
        );

        const isAnswered =
          answer.questionType === "test"
            ? answer.selectedOption !== null && answer.selectedOption !== undefined
            : answer.questionType === "numerical"
            ? answer.numericalAnswer !== null && answer.numericalAnswer !== undefined
            : false;

        return decorateDatasetQuestion({
          _id: answer._id || new mongoose.Types.ObjectId(),
          datasetId: String(id),
          questionId: String(answer.questionId),
          testBankId: String(dataset.testBankId),
          questionType: answer.questionType || "test",
          questionText: answer.questionText || bankQ?.questionText || "",
          options: bankQ?.options || [],
          order: bankQ?.order ?? idx,
          weight: bankQ?.weight ?? 1,
          unit: bankQ?.unit || "",
          selectedOption: answer.selectedOption ?? null,
          numericalAnswer: answer.numericalAnswer ?? null,
          numericalAnswerText: null,
          rawAnswer: answer.numericalAnswer ?? null,
          tolerance: answer.tolerance ?? 0,
          precision: null,
          answerFormat: "decimal",
          isAnswered,
          isVerified: false,
          generationMetadata: {
            version: "standard",
            source: "manual",
            backendVerified: false,
            formula: null,
            attempts: 1,
            rejectionReasons: [],
          },
          answerGuide: bankQ?.answerGuide || "",
          createdAt: dataset.createdAt,
          updatedAt: dataset.updatedAt,
        });
      });
    }

    return res.json({
      success: true,
      data: {
        datasetId: id,
        datasetTitle: dataset.title,
        questions,
        total: questions.length,
      },
    });
  } catch (error) {
    console.error("GET /datasets/:id/questions error:", error);
    return sendError(res, "خطای سرور", 500, error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/datasets/:id/questions/:questionId
// ════════════════════════════════════════════════════════
router.get("/:id/questions/:questionId", authMiddleware, async (req, res) => {
  try {
    const { id, questionId } = req.params;

    if (
      !mongoose.Types.ObjectId.isValid(id) ||
      !mongoose.Types.ObjectId.isValid(questionId)
    ) {
      return sendError(res, "شناسه نامعتبر", 400);
    }

    const DatasetQuestion = require("../models/DatasetQuestion");

    let dq = await DatasetQuestion.findOne({
      _id: questionId,
      datasetId: id,
    }).lean();

    if (!dq) {
      dq = await DatasetQuestion.findOne({
        datasetId: id,
        questionId: questionId,
      }).lean();
    }

    if (dq) {
      return sendSuccess(res, { data: decorateDatasetQuestion(dq) });
    }

  
    const dataset = await Dataset.findById(id).select("+answers").lean();
    if (!dataset) return sendError(res, "دیتاست یافت نشد", 404);

    const answer = (dataset.answers || []).find(
      (a) =>
        String(a._id) === questionId || String(a.questionId) === questionId
    );

    if (!answer) return sendError(res, "سوال یافت نشد", 404);

    return sendSuccess(res, { data: decorateDatasetQuestion(answer) });
  } catch (error) {
    console.error("GET /datasets/:id/questions/:questionId error:", error);
    return sendError(res, "خطای سرور", 500, error);
  }
});

// ════════════════════════════════════════════════════════
// PUT /api/datasets/:id/questions/:questionId
// ════════════════════════════════════════════════════════
router.put(
  "/:id/questions/:questionId",
  authMiddleware,
  adminOnly,
  async (req, res) => {
    try {
      const { id, questionId } = req.params;
      const {
        numericalAnswer,
        numericalAnswerText,
        selectedOption,
        tolerance,
        precision,
        answerFormat,
      } = req.body;

      if (
        !mongoose.Types.ObjectId.isValid(id) ||
        !mongoose.Types.ObjectId.isValid(questionId)
      ) {
        return sendError(res, "شناسه نامعتبر", 400);
      }

      const DatasetQuestion = require("../models/DatasetQuestion");

      let dq = await DatasetQuestion.findOne({ _id: questionId, datasetId: id });

      if (!dq) {
        dq = await DatasetQuestion.findOne({ datasetId: id, questionId });
      }

      if (!dq) {
        return await handleLegacyQuestionUpdate(id, questionId, req.body, res);
      }

      if (dq.questionType === "numerical") {
        if (numericalAnswer !== undefined) {
          const val = parseFloat(numericalAnswer);
          if (!Number.isFinite(val)) {
            return sendError(res, "مقدار عددی نامعتبر", 400);
          }
          dq.numericalAnswer = val;
          dq.rawAnswer = val;

          if (numericalAnswerText !== undefined) {
            dq.numericalAnswerText = numericalAnswerText || String(val);
          } else {
            const fmt = answerFormat || dq.answerFormat || "decimal";
            const prec = precision !== undefined ? precision : dq.precision;
            if (fmt === "integer") {
              dq.numericalAnswerText = String(Math.round(val));
            } else if (fmt === "decimal" && prec !== null && prec !== undefined) {
              dq.numericalAnswerText = val.toFixed(prec);
            } else if (fmt === "scientific") {
              const p = prec !== null && prec !== undefined ? prec : 4;
              dq.numericalAnswerText = val.toExponential(p);
            } else {
              dq.numericalAnswerText = String(val);
            }
          }
        }

        if (tolerance !== undefined) {
          dq.tolerance = Math.max(0, parseFloat(tolerance) || 0);
        }

        if (precision !== undefined) {
          dq.precision = precision === null ? null : parseInt(precision, 10);
          if (numericalAnswerText === undefined && dq.numericalAnswer !== null) {
            const fmt = answerFormat || dq.answerFormat || "decimal";
            const prec = dq.precision;
            if (fmt === "decimal" && prec !== null && prec !== undefined) {
              dq.numericalAnswerText = dq.numericalAnswer.toFixed(prec);
            } else if (fmt === "scientific" && prec !== null) {
              dq.numericalAnswerText = dq.numericalAnswer.toExponential(prec);
            }
          }
        }

        if (answerFormat !== undefined) {
          const validFormats = ["integer", "decimal", "fraction", "scientific"];
          if (!validFormats.includes(answerFormat)) {
            return sendError(res, "فرمت نامعتبر", 400);
          }
          dq.answerFormat = answerFormat;
          if (numericalAnswerText === undefined && dq.numericalAnswer !== null) {
            const val = dq.numericalAnswer;
            const prec = dq.precision;
            if (answerFormat === "integer") {
              dq.numericalAnswerText = String(Math.round(val));
            } else if (answerFormat === "decimal" && prec !== null && prec !== undefined) {
              dq.numericalAnswerText = val.toFixed(prec);
            } else if (answerFormat === "scientific") {
              const p = prec !== null && prec !== undefined ? prec : 4;
              dq.numericalAnswerText = val.toExponential(p);
            } else {
              dq.numericalAnswerText = String(val);
            }
          }
        }

        if (numericalAnswerText !== undefined && numericalAnswer === undefined) {
          dq.numericalAnswerText = numericalAnswerText;
        }
      } else if (dq.questionType === "test") {
        if (selectedOption !== undefined) {
          dq.selectedOption =
            selectedOption === null ? null : parseInt(selectedOption, 10);
        }
      }

      if (dq.questionType === "numerical") {
        dq.isAnswered =
          dq.numericalAnswer !== null && dq.numericalAnswer !== undefined;
      } else if (dq.questionType === "test") {
        dq.isAnswered =
          dq.selectedOption !== null && dq.selectedOption !== undefined;
      }

      if (dq.generationMetadata) {
        dq.generationMetadata.source = "manual";
      }

      await dq.save();

      try {
        const dataset = await Dataset.findById(id);
        if (dataset && dataset.refreshStats) {
          await dataset.refreshStats();
        }
      } catch (statsErr) {
        console.warn("refreshStats error:", statsErr.message);
      }

      return sendSuccess(res, { data: decorateDatasetQuestion(dq.toObject()) });
    } catch (error) {
      console.error("PUT /datasets/:id/questions/:questionId error:", error);
      return sendError(res, "خطای سرور", 500, error);
    }
  }
);

// ════════════════════════════════════════════════════════
// Helper: legacy update
// ════════════════════════════════════════════════════════
async function handleLegacyQuestionUpdate(datasetId, questionId, body, res) {
  try {
    const { numericalAnswer, selectedOption, tolerance } = body;

    
    const dataset = await Dataset.findById(datasetId).select("+answers");
    if (!dataset) {
      return sendError(res, "دیتاست یافت نشد", 404);
    }

    const answers = dataset.answers || [];
    const answerIdx = answers.findIndex(
      (a) =>
        String(a._id) === questionId || String(a.questionId) === questionId
    );

    if (answerIdx === -1) {
      return sendError(res, "سوال در این دیتاست یافت نشد", 404);
    }

    const answer = answers[answerIdx];

    if (answer.questionType === "numerical") {
      if (numericalAnswer !== undefined) {
        const val = parseFloat(numericalAnswer);
        if (!Number.isFinite(val)) {
          return sendError(res, "مقدار عددی نامعتبر", 400);
        }
        answers[answerIdx].numericalAnswer = val;
      }
      if (tolerance !== undefined) {
        answers[answerIdx].tolerance = Math.max(0, parseFloat(tolerance) || 0);
      }
    } else if (answer.questionType === "test") {
      if (selectedOption !== undefined) {
        answers[answerIdx].selectedOption =
          selectedOption === null ? null : parseInt(selectedOption, 10);
      }
    }

    dataset.answers = answers;
    dataset.markModified("answers");
    await dataset.save();

    const updatedAnswer = dataset.answers[answerIdx];
    const isAnswered =
      answer.questionType === "test"
        ? updatedAnswer.selectedOption !== null &&
          updatedAnswer.selectedOption !== undefined
        : answer.questionType === "numerical"
        ? updatedAnswer.numericalAnswer !== null &&
          updatedAnswer.numericalAnswer !== undefined
        : false;

    const responseData = {
      _id: updatedAnswer._id || questionId,
      datasetId: String(datasetId),
      questionId: String(updatedAnswer.questionId),
      questionType: updatedAnswer.questionType,
      questionText: updatedAnswer.questionText || "",
      selectedOption: updatedAnswer.selectedOption ?? null,
      numericalAnswer: updatedAnswer.numericalAnswer ?? null,
      numericalAnswerText:
        updatedAnswer.numericalAnswer != null
          ? String(updatedAnswer.numericalAnswer)
          : null,
      rawAnswer: updatedAnswer.numericalAnswer ?? null,
      tolerance: updatedAnswer.tolerance ?? 0,
      precision: null,
      answerFormat: "decimal",
      isAnswered,
      isVerified: false,
      generationMetadata: {
        version: "standard",
        source: "manual",
        backendVerified: false,
        formula: null,
        attempts: 1,
        rejectionReasons: [],
      },
      updatedAt: new Date().toISOString(),
    };

    return sendSuccess(res, { data: decorateDatasetQuestion(responseData) });
  } catch (error) {
    console.error("handleLegacyQuestionUpdate error:", error);
    return sendError(res, "خطای سرور", 500, error);
  }
}

// ════════════════════════════════════════════════════════
// GET /api/datasets/:id/stats

// ════════════════════════════════════════════════════════
router.get("/:id/stats", authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, "شناسه نامعتبر", 400);
    }

    const dataset = await Dataset.findById(id);
    if (!dataset) return sendError(res, "دیتاست یافت نشد", 404);

    const DatasetQuestion = require("../models/DatasetQuestion");
    const dqCount = await DatasetQuestion.countDocuments({ datasetId: id });

    let stats, bySource, config;

    if (dqCount > 0) {
      try {
        await dataset.refreshStats();
      } catch (e) {
        console.warn("refreshStats warn:", e.message);
      }

      bySource = await DatasetQuestion.aggregate([
        { $match: { datasetId: new mongoose.Types.ObjectId(id) } },
        {
          $group: {
            _id: "$generationMetadata.source",
            count: { $sum: 1 },
            answered: { $sum: { $cond: ["$isAnswered", 1, 0] } },
            verified: { $sum: { $cond: ["$isVerified", 1, 0] } },
          },
        },
      ]);

      stats = dataset.stats;

      config = {
        version: dataset.config?.version || "standard",
        defaultPrecision: dataset.config?.defaultPrecision ?? null,
        defaultTolerance: dataset.config?.defaultTolerance ?? 0,
        defaultAnswerFormat: dataset.config?.defaultAnswerFormat || "decimal",
        defaultNumeralSystem: dataset.config?.defaultNumeralSystem || "latin",
        generationInstructions: dataset.config?.generationInstructions || "",
      };
    } else {
      
      const rawDataset = await Dataset.findById(id).select("+answers").lean();
      const testBank = await TestBank.findById(rawDataset.testBankId).lean();
      const bankQuestions = testBank ? testBank.questions || [] : [];
      const answers = rawDataset.answers || [];

      const numericalQuestions = bankQuestions.filter(
        (q) => q.questionType === "numerical"
      ).length;
      const testQuestions = bankQuestions.filter(
        (q) => q.questionType === "test"
      ).length;
      const descriptiveQuestions = bankQuestions.filter(
        (q) => q.questionType === "descriptive"
      ).length;
      const totalQuestions = bankQuestions.length;

      const answeredQuestions = answers.filter((a) => {
        if (a.questionType === "test") {
          return a.selectedOption !== null && a.selectedOption !== undefined;
        }
        if (a.questionType === "numerical") {
          return a.numericalAnswer !== null && a.numericalAnswer !== undefined;
        }
        return false;
      }).length;

      stats = {
        totalQuestions,
        answeredQuestions,
        verifiedQuestions: 0,
        numericalQuestions,
        testQuestions,
        descriptiveQuestions,
        lastUpdated: rawDataset.updatedAt || null,
      };

      bySource = [
        {
          _id: "manual",
          count: answers.length,
          answered: answeredQuestions,
          verified: 0,
        },
      ];

      config = {
        version: "standard",
        defaultPrecision: 2,
        defaultTolerance: 0,
        defaultAnswerFormat: "decimal",
        defaultNumeralSystem: "latin",
        generationInstructions: "",
      };
    }

    return sendSuccess(res, { datasetId: id, stats, bySource, config });
  } catch (error) {
    console.error("GET /datasets/:id/stats error:", error);
    return sendError(res, "خطای سرور", 500, error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/datasets/:id
// ════════════════════════════════════════════════════════
router.get("/:id", authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, "شناسه نامعتبر", 400);
    }

    const dataset = await Dataset.findById(id).lean();
    if (!dataset) {
      return sendError(res, "دیتاست یافت نشد", 404);
    }

    return sendSuccess(res, { dataset });
  } catch (error) {
    console.error("GET /datasets/:id error:", error);
    return sendError(res, "خطای سرور", 500, error);
  }
});

// ════════════════════════════════════════════════════════
// POST /api/datasets
// ════════════════════════════════════════════════════════
router.post("/", authMiddleware, adminOnly, async (req, res) => {
  try {
    const { testBankId, title, description, answers } = req.body;

    if (!testBankId || !mongoose.Types.ObjectId.isValid(testBankId)) {
      return sendError(res, "شناسه بانک سوال الزامی است", 400);
    }

    const bank = await TestBank.findById(testBankId);
    if (!bank) {
      return sendError(res, "بانک سوال یافت نشد", 404);
    }

    if (!title?.trim()) {
      return sendError(res, "عنوان دیتاست الزامی است", 400);
    }

    const sanitized = sanitizeDatasetAnswers(answers || []);

    const dataset = await Dataset.create({
      testBankId,
      title: title.trim(),
      description: description?.trim() || "",
      answers: sanitized,
      files: [],
    });

    return sendSuccess(res, { dataset }, 201);
  } catch (error) {
    console.error("POST /datasets error:", error);
    if (error.name === "ValidationError") {
      const messages = Object.values(error.errors).map((e) => e.message);
      return sendError(res, messages.join(", "), 400);
    }
    return sendError(res, "خطای سرور", 500, error);
  }
});

// ════════════════════════════════════════════════════════
// PUT /api/datasets/:id
// ════════════════════════════════════════════════════════
router.put("/:id", authMiddleware, adminOnly, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, answers } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, "شناسه نامعتبر", 400);
    }

    if (!title?.trim()) {
      return sendError(res, "عنوان دیتاست الزامی است", 400);
    }

    const sanitized = sanitizeDatasetAnswers(answers || []);

    const dataset = await Dataset.findByIdAndUpdate(
      id,
      {
        title: title.trim(),
        description: description?.trim() || "",
        answers: sanitized,
      },
      { new: true, runValidators: true }
    ).lean();

    if (!dataset) {
      return sendError(res, "دیتاست یافت نشد", 404);
    }

    return sendSuccess(res, { dataset });
  } catch (error) {
    console.error("PUT /datasets/:id error:", error);
    return sendError(res, "خطای سرور", 500, error);
  }
});

// ════════════════════════════════════════════════════════
// DELETE /api/datasets/:id
// ════════════════════════════════════════════════════════
router.delete("/:id", authMiddleware, adminOnly, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, "شناسه نامعتبر", 400);
    }

    const dataset = await Dataset.findByIdAndDelete(id);
    if (!dataset) {
      return sendError(res, "دیتاست یافت نشد", 404);
    }

    if (dataset.files && dataset.files.length > 0) {
      for (const file of dataset.files) {
        if (file.gridfsId) {
          try {
            await gridfsDeleteFile(file.gridfsId);
          } catch (err) {
            console.warn(
              `Failed to delete GridFS file ${file.gridfsId}:`,
              err.message
            );
          }
        }
      }
    }

    try {
      const DatasetQuestion = require("../models/DatasetQuestion");
      const deleted = await DatasetQuestion.deleteMany({
        datasetId: new mongoose.Types.ObjectId(id),
      });
      console.log(
        `[datasets] Deleted ${deleted.deletedCount} DatasetQuestion records for dataset ${id}`
      );
    } catch (dqErr) {
      console.warn(
        "[datasets] Failed to delete DatasetQuestion records:",
        dqErr.message
      );
    }

    return sendSuccess(res, {
      message: "دیتاست، سوالات و فایل‌های مرتبط حذف شدند",
    });
  } catch (error) {
    console.error("DELETE /datasets/:id error:", error);
    return sendError(res, "خطای سرور", 500, error);
  }
});

// ════════════════════════════════════════════════════════
// POST /api/datasets/:id/upload
// ════════════════════════════════════════════════════════
router.post("/:id/upload", authMiddleware, adminOnly, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, "شناسه دیتاست نامعتبر", 400);
    }

    const dataset = await Dataset.findById(id);
    if (!dataset) {
      return sendError(res, "دیتاست یافت نشد", 404);
    }

    if (dataset.files.length >= MAX_FILES_PER_DATASET) {
      return sendError(
        res,
        `حداکثر ${MAX_FILES_PER_DATASET} فایل برای هر دیتاست مجاز است`,
        400
      );
    }

    const contentType = req.headers["content-type"] || "";
    const boundary = extractBoundary(contentType);

    if (!boundary) {
      return sendError(res, "فرمت درخواست نامعتبر است", 400);
    }

    const rawBody = await readRawBody(req);
    const { files } = parseMultipart(rawBody, boundary);

    if (!files || files.length === 0) {
      return sendError(res, "فایلی ارسال نشده است", 400);
    }

    const uploadedFiles = [];

    for (const file of files) {
      const originalName = Buffer.from(file.originalname, "latin1").toString("utf8");
      const ext = path.extname(originalName).toLowerCase();

      const allowedExts = [".xlsx", ".xls", ".csv", ".pdf", ".txt", ".json", ".md", ".zip"];
      if (!allowedExts.includes(ext)) {
        return sendError(res, `فرمت فایل "${originalName}" پشتیبانی نمی‌شود`, 400);
      }

      if (file.buffer.length > MAX_FILE_SIZE_BYTES) {
        return sendError(res, `حجم فایل "${originalName}" بیشتر از ۵۰ مگابایت است`, 400);
      }

      const gridfsId = await uploadBuffer(
        file.buffer,
        originalName,
        file.mimetype || "application/octet-stream",
        { datasetId: String(id), originalName, uploadedAt: new Date().toISOString() },
        GRIDFS_BUCKET_NAME
      );

      let sheetCount = 0;
      let sheetNames = [];
      let metadata = {};

      if (ext === ".xlsx" || ext === ".xls") {
        try {
          const XLSX = require("xlsx");
          const workbook = XLSX.read(file.buffer, { type: "buffer" });
          sheetCount = workbook.SheetNames.length;
          sheetNames = workbook.SheetNames;
          const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
          const headers = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
          if (headers.length > 0 && Array.isArray(headers[0])) {
            metadata = {
              rowCount: headers.length - 1,
              columnCount: headers[0].length,
              columns: headers[0].map(String),
            };
          }
        } catch (parseErr) {
          console.warn(`Failed to parse Excel metadata for ${originalName}:`, parseErr.message);
        }
      }

      uploadedFiles.push({
        gridfsId,
        originalName,
        mimeType: file.mimetype || "application/octet-stream",
        size: file.buffer.length,
        sheetCount,
        sheetNames,
        metadata,
        uploadedAt: new Date(),
      });
    }

    dataset.files.push(...uploadedFiles);
    await dataset.save();

    return sendSuccess(
      res,
      {
        message: `${uploadedFiles.length} فایل با موفقیت آپلود شد`,
        files: uploadedFiles.map(safeFileMeta),
        dataset,
      },
      201
    );
  } catch (error) {
    console.error("POST /datasets/:id/upload error:", error);
    return sendError(res, "خطای سرور", 500, error);
  }
});

// ════════════════════════════════════════════════════════
// DELETE /api/datasets/:id/files/:fileIndex
// ════════════════════════════════════════════════════════
router.delete(
  "/:id/files/:fileIndex",
  authMiddleware,
  adminOnly,
  async (req, res) => {
    try {
      const { id, fileIndex } = req.params;

      if (!mongoose.Types.ObjectId.isValid(id)) {
        return sendError(res, "شناسه دیتاست نامعتبر", 400);
      }

      const idx = parseInt(fileIndex, 10);
      if (isNaN(idx) || idx < 0) {
        return sendError(res, "شناسه فایل نامعتبر", 400);
      }

      const dataset = await Dataset.findById(id);
      if (!dataset) {
        return sendError(res, "دیتاست یافت نشد", 404);
      }

      if (idx >= dataset.files.length) {
        return sendError(res, "فایل یافت نشد", 404);
      }

      const removedFile = dataset.files[idx];

      if (removedFile.gridfsId) {
        try {
          await gridfsDeleteFile(removedFile.gridfsId);
        } catch (err) {
          console.warn(`Failed to delete GridFS file ${removedFile.gridfsId}:`, err.message);
        }
      }

      dataset.files.splice(idx, 1);
      await dataset.save();

      return sendSuccess(res, { message: "فایل حذف شد", file: safeFileMeta(removedFile) });
    } catch (error) {
      console.error("DELETE /datasets/:id/files/:fileIndex error:", error);
      return sendError(res, "خطای سرور", 500, error);
    }
  }
);

// ════════════════════════════════════════════════════════
// GET /api/datasets/:id/files/:fileIndex/download
// ════════════════════════════════════════════════════════
router.get("/:id/files/:fileIndex/download", authMiddleware, async (req, res) => {
  try {
    const { id, fileIndex } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, "شناسه دیتاست نامعتبر", 400);
    }

    const idx = parseInt(fileIndex, 10);
    if (isNaN(idx) || idx < 0) {
      return sendError(res, "شناسه فایل نامعتبر", 400);
    }

    const dataset = await Dataset.findById(id).lean();
    if (!dataset) {
      return sendError(res, "دیتاست یافت نشد", 404);
    }

    if (idx >= dataset.files.length) {
      return sendError(res, "فایل یافت نشد", 404);
    }

    const fileMeta = dataset.files[idx];

    if (!fileMeta.gridfsId) {
      return sendError(res, "فایل در GridFS یافت نشد", 404);
    }

    const disposition = `attachment; filename*=UTF-8''${encodeURIComponent(fileMeta.originalName)}`;
    res.setHeader("Content-Type", fileMeta.mimeType);
    res.setHeader("Content-Disposition", disposition);

    streamToResponse(fileMeta.gridfsId, res, GRIDFS_BUCKET_NAME);
  } catch (error) {
    console.error("GET /datasets/:id/files/:fileIndex/download error:", error);
    return sendError(res, "خطای سرور", 500, error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/datasets/:id/files
// ════════════════════════════════════════════════════════
router.get("/:id/files", authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, "شناسه دیتاست نامعتبر", 400);
    }

    const dataset = await Dataset.findById(id).lean();
    if (!dataset) {
      return sendError(res, "دیتاست یافت نشد", 404);
    }

    const files = (dataset.files || []).map(safeFileMeta);
    return sendSuccess(res, { files, total: files.length });
  } catch (error) {
    console.error("GET /datasets/:id/files error:", error);
    return sendError(res, "خطای سرور", 500, error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/datasets/:id/files/:fileIndex/stream
// ════════════════════════════════════════════════════════
router.get("/:id/files/:fileIndex/stream", authMiddleware, async (req, res) => {
  try {
    const { id, fileIndex } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, "شناسه دیتاست نامعتبر", 400);
    }

    const idx = parseInt(fileIndex, 10);
    if (isNaN(idx) || idx < 0) {
      return sendError(res, "شناسه فایل نامعتبر", 400);
    }

    const dataset = await Dataset.findById(id).lean();
    if (!dataset) {
      return sendError(res, "دیتاست یافت نشد", 404);
    }

    if (idx >= dataset.files.length) {
      return sendError(res, "فایل یافت نشد", 404);
    }

    const fileMeta = dataset.files[idx];

    if (!fileMeta.gridfsId) {
      return sendError(res, "فایل در GridFS یافت نشد", 404);
    }

    const disposition = `inline; filename*=UTF-8''${encodeURIComponent(fileMeta.originalName)}`;
    res.setHeader("Content-Type", fileMeta.mimeType);
    res.setHeader("Content-Disposition", disposition);

    streamToResponse(fileMeta.gridfsId, res, GRIDFS_BUCKET_NAME);
  } catch (error) {
    console.error("GET /datasets/:id/files/:fileIndex/stream error:", error);
    return sendError(res, "خطای سرور", 500, error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/datasets/:id/exams
// ════════════════════════════════════════════════════════
router.get("/:id/exams", authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, "شناسه دیتاست نامعتبر", 400);
    }

    const exams = await Test.find({ datasetId: id })
      .select("title description startTime testDate duration testCode isActive")
      .lean();

    return sendSuccess(res, { exams, total: exams.length });
  } catch (error) {
    console.error("GET /datasets/:id/exams error:", error);
    return sendError(res, "خطای سرور", 500, error);
  }
});

// ════════════════════════════════════════════════════════
// Multipart helpers
// ════════════════════════════════════════════════════════

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalSize = 0;

    req.on("data", (chunk) => {
      totalSize += chunk.length;
      if (totalSize > MAX_FILE_SIZE_BYTES + 1024 * 1024) {
        req.destroy();
        return reject(new Error("FILE_TOO_LARGE"));
      }
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });

    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", (err) => reject(err));
  });
}

function parseMultipart(buffer, boundary) {
  const fields = {};
  const files = [];
  const boundaryBuf = Buffer.from(`--${boundary}`);
  let pos = 0;

  function indexOf(haystack, needle, start = 0) {
    for (let i = start; i <= haystack.length - needle.length; i++) {
      let found = true;
      for (let j = 0; j < needle.length; j++) {
        if (haystack[i + j] !== needle[j]) { found = false; break; }
      }
      if (found) return i;
    }
    return -1;
  }

  pos = indexOf(buffer, boundaryBuf, 0);
  if (pos === -1) return { fields, files };

  while (true) {
    pos += boundaryBuf.length;
    if (pos + 2 <= buffer.length && buffer[pos] === 0x2d && buffer[pos + 1] === 0x2d) break;
    if (pos + 2 <= buffer.length && buffer[pos] === 0x0d && buffer[pos + 1] === 0x0a) {
      pos += 2;
    } else { break; }

    const headerEnd = indexOf(buffer, Buffer.from("\r\n\r\n"), pos);
    if (headerEnd === -1) break;

    const headerSection = buffer.slice(pos, headerEnd).toString("utf8");
    pos = headerEnd + 4;

    const nextBoundary = indexOf(buffer, boundaryBuf, pos);
    if (nextBoundary === -1) break;

    const contentEnd = nextBoundary - 2;
    const contentBuffer = buffer.slice(pos, contentEnd);

    const headers = {};
    headerSection.split("\r\n").forEach((line) => {
      const colonIdx = line.indexOf(":");
      if (colonIdx === -1) return;
      headers[line.slice(0, colonIdx).trim().toLowerCase()] = line.slice(colonIdx + 1).trim();
    });

    const disposition = headers["content-disposition"] || "";
    const contentType = headers["content-type"] || "application/octet-stream";
    const nameMatch = disposition.match(/;\s*name="([^"]+)"/);
    const filenameMatch = disposition.match(/;\s*filename="([^"]+)"/);
    const fieldName = nameMatch ? nameMatch[1] : null;
    const fileName = filenameMatch ? filenameMatch[1] : null;

    if (!fieldName) { pos = nextBoundary; continue; }

    if (fileName) {
      files.push({ fieldname: fieldName, originalname: fileName, mimetype: contentType, buffer: contentBuffer });
    } else {
      fields[fieldName] = contentBuffer.toString("utf8");
    }

    pos = nextBoundary;
  }

  return { fields, files };
}

function extractBoundary(contentType) {
  if (!contentType) return null;
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  return match ? (match[1] || match[2]).trim() : null;
}

module.exports = router;